/**
 * 免 CORS 限制商品圖自動搜尋模組
 * 順序：Open Beauty Facts -> Open Food Facts -> Wikimedia Commons API
 * 支援外部 AbortSignal 即時中斷、中英文品牌關鍵字提取與圖片可載入驗證
 */

function createAbortError() {
  const err = new Error('已中止搜尋');
  err.name = 'AbortError';
  return err;
}

async function fetchJsonWithTimeout(url, timeoutMs = 5500, externalSignal = null) {
  if (externalSignal?.aborted) throw createAbortError();

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (externalSignal?.aborted) throw createAbortError();
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function searchOpenProducts(baseDomain, query, signal) {
  const url = `https://${baseDomain}/cgi/search.pl?search_terms=${encodeURIComponent(
    query
  )}&search_simple=1&action=process&json=1&page_size=6&fields=product_name,image_front_small_url,image_front_url,image_url`;
  const data = await fetchJsonWithTimeout(url, 5500, signal);
  const products = Array.isArray(data?.products) ? data.products : [];
  for (const p of products) {
    const img = p.image_front_small_url || p.image_front_url || p.image_url;
    if (img && img.startsWith('http')) {
      return {
        url: img,
        source: baseDomain.includes('beauty') ? 'Open Beauty Facts' : 'Open Food Facts',
        title: p.product_name || query
      };
    }
  }
  return null;
}

async function searchWikimediaCommons(query, signal) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=480&format=json&origin=*`;
  const data = await fetchJsonWithTimeout(url, 5500, signal);
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  for (const page of pages) {
    const info = page?.imageinfo?.[0];
    if (!info) continue;
    const mime = info.mime || '';
    if (!mime.startsWith('image/') || mime.includes('svg')) continue;
    const img = info.thumburl || info.url;
    if (img && img.startsWith('http')) {
      return {
        url: img,
        source: 'Wikimedia Commons',
        title: page.title || query
      };
    }
  }
  return null;
}

function buildSearchCandidates(rawName) {
  const query = (rawName || '').trim();
  if (!query) return [];

  const cleaned = query
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/\b\d+\s*(ml|g|mg|l|oz|p|入|貼|組|瓶)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const candidates = [];
  if (cleaned) candidates.push(cleaned);
  else candidates.push(query);

  // Extract Latin brand / product model keywords for international databases (e.g. Torriden Dive In, ILLIYOON, SKIN1004)
  const latinTokens = (cleaned || query)
    .match(/[A-Za-z][A-Za-z0-9-]{1,}/g)
    ?.filter((tok) => !/^(ml|mg|oz|spf|pa|set|refill)$/i.test(tok));

  if (latinTokens && latinTokens.length > 0) {
    const latinQuery = latinTokens.slice(0, 3).join(' ').trim();
    if (latinQuery.length >= 3 && !candidates.includes(latinQuery)) {
      candidates.push(latinQuery);
    }
  }

  return candidates.slice(0, 2);
}

/**
 * 驗證遠端圖片網址確實可載入（避免將失連圖片寫入 localStorage）
 * @param {string} url
 * @param {number} timeoutMs
 * @param {AbortSignal|null} signal
 * @returns {Promise<boolean>}
 */
export function verifyImageLoadable(url, timeoutMs = 4500, signal = null) {
  return new Promise((resolve, reject) => {
    if (!url || !url.startsWith('http')) {
      resolve(false);
      return;
    }
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const img = new Image();
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      img.onload = null;
      img.onerror = null;
    };

    const finish = (ok) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ok);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      img.src = '';
      reject(createAbortError());
    };

    const timer = setTimeout(() => finish(false), timeoutMs);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    img.onload = () => finish(img.naturalWidth > 0);
    img.onerror = () => finish(false);
    img.src = url;
  });
}

/**
 * 依據商品名稱自動上網搜尋商品縮圖
 * @param {string} rawName
 * @param {{ signal?: AbortSignal }} options
 * @returns {Promise<{ url: string, source: string, title: string } | null>}
 */
export async function searchProductImage(rawName, { signal = null } = {}) {
  if (signal?.aborted) throw createAbortError();
  const candidates = buildSearchCandidates(rawName);
  if (!candidates.length) return null;

  for (const q of candidates) {
    if (signal?.aborted) throw createAbortError();

    try {
      const beauty = await searchOpenProducts('world.openbeautyfacts.org', q, signal);
      if (beauty) return beauty;
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw createAbortError();
    }

    try {
      const food = await searchOpenProducts('world.openfoodfacts.org', q, signal);
      if (food) return food;
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw createAbortError();
    }

    try {
      const wiki = await searchWikimediaCommons(q, signal);
      if (wiki) return wiki;
    } catch (err) {
      if (err?.name === 'AbortError' || signal?.aborted) throw createAbortError();
    }
  }

  return null;
}
