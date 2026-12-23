/**
 * 免 CORS 限制商品圖多來源搜尋模組（v1.2.0-b4）
 * 來源：Open Beauty Facts / Open Food Facts / Wikimedia Commons / 維基百科（中、英）/ Openverse
 * - searchProductImageCandidates：回傳多張候選圖並依「品名相關度」排序，供圖片選擇器使用
 * - searchProductImage：僅在最佳候選達到信心門檻時回傳（寧缺勿錯），供一鍵批次補圖使用
 * 支援外部 AbortSignal 即時中斷與圖片可載入驗證
 */

function createAbortError() {
  const err = new Error('已中止搜尋');
  err.name = 'AbortError';
  return err;
}

async function fetchJsonWithTimeout(url, timeoutMs = 6000, externalSignal = null) {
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

/* ---------------- 關鍵字解析與相關度評分 ---------------- */

const LATIN_STOPWORDS = new Set([
  'ml', 'mg', 'oz', 'spf', 'pa', 'set', 'refill', 'in', 'the', 'of', 'and', 'for', 'with',
  'x', 'pcs', 'pc', 'new', 'jpg', 'jpeg', 'png', 'file', 'image', 'photo'
]);

// 通用的包裝描述詞，對比對沒有幫助
const CJK_NOISE = /(超值|組合|雙入|大容量|補充|套組|限定|加大|贈品|入組|特惠|新品)/g;

const TYPE_HINTS = [
  ['精華', ['serum', 'essence', 'ampoule']],
  ['安瓶', ['ampoule']],
  ['乳液', ['lotion', 'emulsion']],
  ['乳霜', ['cream']],
  ['面霜', ['cream']],
  ['化妝水', ['toner', 'skin']],
  ['噴霧', ['mist', 'spray']],
  ['棉片', ['pad']],
  ['防曬', ['sun', 'spf']],
  ['潔顏', ['cleans', 'foam', 'wash']],
  ['洗面', ['cleans', 'foam', 'wash']],
  ['慕斯', ['foam', 'mousse']],
  ['痘痘貼', ['patch', 'pimple', 'acne']],
  ['洗髮', ['shampoo']],
  ['牙膏', ['toothpaste']],
  ['牙刷', ['toothbrush']]
];

function cleanName(raw) {
  return (raw || '')
    .replace(/[（(][^）)]*[）)]/g, ' ')
    .replace(/\d+(\.\d+)?\s*(ml|g|mg|l|oz|p|入|貼|組|瓶|片|包)/gi, ' ')
    .replace(/[+*×x]\s*\d+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getLatinTokens(text) {
  return (text.match(/[A-Za-z][A-Za-z0-9'-]*/g) || [])
    .map((t) => t.toLowerCase().replace(/'/g, ''))
    .filter((t) => t.length >= 2 && !LATIN_STOPWORDS.has(t));
}

function getCjkBigrams(text) {
  const runs = (text.replace(CJK_NOISE, ' ').match(/[\u3400-\u9fff]+/g) || []);
  const grams = new Set();
  for (const run of runs) {
    if (run.length === 1) grams.add(run);
    for (let i = 0; i < run.length - 1; i++) grams.add(run.slice(i, i + 2));
  }
  return grams;
}

/**
 * 解析商品名稱，產生各來源適用的查詢字串與評分用關鍵字
 * @param {string} rawName
 */
export function analyzeQuery(rawName) {
  const query = (rawName || '').trim();
  const cleaned = cleanName(query) || query;
  const latin = getLatinTokens(cleaned);
  const cjk = getCjkBigrams(cleaned);
  const latinQuery = latin.slice(0, 4).join(' ');
  const cjkCore = (cleaned.replace(CJK_NOISE, ' ').match(/[\u3400-\u9fff]+/g) || []).join(' ');
  return {
    raw: query,
    cleaned,
    latin,
    cjk,
    latinQuery,
    zhQuery: [latin[0] || '', cjkCore].join(' ').trim() || cleaned
  };
}

/**
 * 相關度分數 0~1：拉丁品牌字（第一個字權重最高）+ 中文雙字詞重疊比例
 * @param {ReturnType<typeof analyzeQuery>} info
 * @param {string} title
 */
export function scoreCandidate(info, title) {
  const t = (title || '').toLowerCase();
  if (!t) return 0;
  const titleLatin = new Set(getLatinTokens(t));
  const titleCjk = getCjkBigrams(title || '');

  let total = 0;
  let got = 0;
  info.latin.slice(0, 5).forEach((tok, idx) => {
    const w = idx === 0 ? 4 : 2;
    total += w;
    if (titleLatin.has(tok) || (tok.length >= 4 && t.includes(tok))) got += w;
  });

  if (info.cjk.size > 0) {
    const w = info.latin.length ? 3 : 6;
    total += w;
    let hit = 0;
    info.cjk.forEach((g) => {
      if (titleCjk.has(g)) hit += 1;
    });
    got += w * (hit / info.cjk.size);
  }

  if (total === 0) return 0;
  let score = got / total;
  // 品類詞中英對照加分（例：乳液 → lotion），讓同品牌中正確品項排在前面
  for (const [zh, en] of TYPE_HINTS) {
    if (info.raw.includes(zh) && en.some((w) => t.includes(w))) {
      score = Math.min(1, score + 0.15);
      break;
    }
  }
  // 有品牌英文字但候選完全沒命中品牌，大幅降分（避免同類不同牌的錯圖）
  if (info.latin.length && !(titleLatin.has(info.latin[0]) || t.includes(info.latin[0]))) {
    score *= 0.45;
  }
  return Math.round(score * 100) / 100;
}

/* ---------------- 各資料來源 ---------------- */

async function searchOpenProducts(baseDomain, query, signal) {
  if (!query) return [];
  const url = `https://${baseDomain}/cgi/search.pl?search_terms=${encodeURIComponent(
    query
  )}&search_simple=1&action=process&json=1&page_size=10&fields=product_name,brands,image_front_small_url,image_front_url,image_url`;
  const data = await fetchJsonWithTimeout(url, 6500, signal);
  const products = Array.isArray(data?.products) ? data.products : [];
  const source = baseDomain.includes('beauty') ? 'Open Beauty Facts' : 'Open Food Facts';
  return products
    .map((p) => ({
      url: p.image_front_url || p.image_front_small_url || p.image_url || '',
      thumb: p.image_front_small_url || p.image_front_url || p.image_url || '',
      source,
      title: [p.brands, p.product_name].filter(Boolean).join(' ') || query
    }))
    .filter((c) => c.url.startsWith('http'));
}

async function searchWikimediaCommons(query, signal) {
  if (!query) return [];
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=10&prop=imageinfo&iiprop=url|mime&iiurlwidth=480&format=json&origin=*`;
  const data = await fetchJsonWithTimeout(url, 6000, signal);
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  return pages
    .map((page) => {
      const info = page?.imageinfo?.[0];
      const mime = info?.mime || '';
      if (!info || !mime.startsWith('image/') || mime.includes('svg')) return null;
      const img = info.thumburl || info.url;
      return {
        url: img,
        thumb: img,
        source: 'Wikimedia Commons',
        title: (page.title || '').replace(/^File:/i, '').replace(/\.[a-z]+$/i, '').replace(/[_-]/g, ' ')
      };
    })
    .filter((c) => c && c.url?.startsWith('http'));
}

async function searchWikipedia(lang, query, signal) {
  if (!query) return [];
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=6&prop=pageimages&piprop=thumbnail&pithumbsize=480&format=json&origin=*`;
  const data = await fetchJsonWithTimeout(url, 6000, signal);
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  return pages
    .filter((p) => p?.thumbnail?.source && !/\.svg/i.test(p.thumbnail.source))
    .map((p) => ({
      url: p.thumbnail.source,
      thumb: p.thumbnail.source,
      source: lang === 'zh' ? '中文維基百科' : 'Wikipedia',
      title: p.title || query
    }));
}

async function searchOpenverse(query, signal) {
  if (!query) return [];
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=12&mature=false`;
  const data = await fetchJsonWithTimeout(url, 7000, signal);
  const results = Array.isArray(data?.results) ? data.results : [];
  return results
    .map((r) => ({
      url: r.url || r.thumbnail || '',
      thumb: r.thumbnail || r.url || '',
      source: 'Openverse',
      title: [r.title, ...(Array.isArray(r.tags) ? r.tags.slice(0, 6).map((t) => t.name) : [])].join(' ')
    }))
    .filter((c) => c.url.startsWith('http') && !/\.svg/i.test(c.url));
}

async function searchGoogleImages(query, { apiKey, cx, signal, num = 10 } = {}) {
  if (!query || !apiKey || !cx) return [];
  const params = new URLSearchParams({
    key: apiKey.trim(),
    cx: cx.trim(),
    searchType: 'image',
    num: String(Math.min(10, Math.max(1, num))),
    hl: 'zh-TW',
    gl: 'tw',
    safe: 'active',
    q: query
  });
  const url = `https://www.googleapis.com/customsearch/v1?${params.toString()}`;
  const data = await fetchJsonWithTimeout(url, 8000, signal);
  const items = Array.isArray(data?.items) ? data.items : [];
  return items
    .map((it) => {
      const link = it.link || '';
      const thumb = it.image?.thumbnailLink || link;
      const domain = (it.displayLink || '').replace(/^www\./i, '');
      return {
        url: link,
        thumb,
        source: domain ? `Google・${domain}` : 'Google 圖片',
        isGoogle: true,
        domain,
        title: it.title || query
      };
    })
    .filter((c) => c.url.startsWith('http') && !/\.svg(\?|$)/i.test(c.url));
}

/**
 * 測試 Google Custom Search API Key 與搜尋引擎 ID（CX）是否有效
 * @param {{ apiKey: string, cx: string }} config
 * @returns {Promise<{ count: number, sampleTitle: string }>}
 */
export async function testGoogleSearchConnection({ apiKey, cx }) {
  const key = (apiKey || '').trim();
  const engineId = (cx || '').trim();
  if (!key || !engineId) {
    throw new Error('請同時填入 Google API Key 與搜尋引擎 ID（CX）');
  }
  const params = new URLSearchParams({
    key,
    cx: engineId,
    searchType: 'image',
    num: '2',
    hl: 'zh-TW',
    gl: 'tw',
    safe: 'active',
    q: 'Torriden 精華液'
  });
  const res = await fetch(`https://www.googleapis.com/customsearch/v1?${params.toString()}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  const items = Array.isArray(data?.items) ? data.items : [];
  if (!items.length) {
    throw new Error('連線成功但沒有回傳圖片，請確認搜尋引擎已開啟「圖片搜尋」與「搜尋整個網路」');
  }
  return {
    count: items.length,
    sampleTitle: items[0].title || '圖片結果'
  };
}

/**
 * 多來源搜尋候選商品圖，依相關度由高至低排序
 * 若有設定 Google Custom Search API Key 與 CX，優先納入 Google 台灣圖片結果
 * @param {string} rawName
 * @param {{ signal?: AbortSignal, limit?: number, sequential?: boolean, googleConfig?: { apiKey?: string, cx?: string }|null, googleOnly?: boolean }} options
 * @returns {Promise<Array<{url:string, thumb:string, source:string, title:string, score:number, isGoogle?:boolean}>>}
 */
export async function searchProductImageCandidates(
  rawName,
  { signal = null, limit = 18, sequential = false, googleConfig = null, googleOnly = false } = {}
) {
  if (signal?.aborted) throw createAbortError();
  const info = analyzeQuery(rawName);
  if (!info.cleaned) return [];

  const hasGoogle = Boolean(googleConfig?.apiKey?.trim() && googleConfig?.cx?.trim());
  const runners = buildSourceTasksWithSignal(info, signal, {
    googleConfig: hasGoogle ? googleConfig : null,
    googleOnly: hasGoogle && googleOnly
  });

  let lists = [];
  if (sequential) {
    for (const run of runners) {
      if (signal?.aborted) throw createAbortError();
      try {
        lists.push(await run());
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) throw createAbortError();
        lists.push([]);
      }
    }
  } else {
    const settled = await Promise.allSettled(runners.map((run) => run()));
    if (signal?.aborted) throw createAbortError();
    lists = settled.map((s) => (s.status === 'fulfilled' ? s.value : []));
  }

  const seen = new Set();
  const merged = [];
  for (const list of lists) {
    for (const c of list) {
      if (!c?.url || seen.has(c.url)) continue;
      seen.add(c.url);
      let score = scoreCandidate(info, c.title);
      // Google 台灣搜尋結果本身已高度語意相關，給予合理基準分與優先權
      if (c.isGoogle) {
        score = Math.min(1, Math.max(score, 0.72) + 0.12);
        score = Math.round(score * 100) / 100;
      }
      merged.push({ ...c, score });
    }
  }
  merged.sort((a, b) => {
    if (Boolean(a.isGoogle) !== Boolean(b.isGoogle)) return a.isGoogle ? -1 : 1;
    return b.score - a.score;
  });
  return merged.slice(0, limit);
}

function buildSourceTasksWithSignal(info, signal, { googleConfig = null, googleOnly = false } = {}) {
  const runners = [];
  if (googleConfig?.apiKey && googleConfig?.cx) {
    // Google 支援完整中英文商品名（含台灣通路關鍵字），直接用清理後的完整品名效果最好
    runners.push(() =>
      searchGoogleImages(info.cleaned, {
        apiKey: googleConfig.apiKey,
        cx: googleConfig.cx,
        signal,
        num: 10
      })
    );
    if (googleOnly) return runners;
  }

  const primary = info.latinQuery || info.cleaned;
  runners.push(
    () => searchOpenProducts('world.openbeautyfacts.org', primary, signal),
    () => searchOpenProducts('world.openfoodfacts.org', primary, signal),
    () => searchWikimediaCommons(primary, signal),
    () => searchOpenverse(primary, signal)
  );
  if (info.cjk.size) runners.push(() => searchWikipedia('zh', info.zhQuery, signal));
  if (info.latinQuery) runners.push(() => searchWikipedia('en', info.latinQuery, signal));
  return runners;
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

/** 批次自動補圖的最低信心門檻（寧缺勿錯） */
export const AUTO_IMAGE_MIN_SCORE = 0.6;

/**
 * 依據商品名稱自動搜尋「高信心」商品縮圖；相關度不足時回傳 null（維持預設圖示）
 * @param {string} rawName
 * @param {{ signal?: AbortSignal, minScore?: number, googleConfig?: { apiKey?: string, cx?: string }|null }} options
 * @returns {Promise<{ url: string, source: string, title: string, score: number } | null>}
 */
export async function searchProductImage(
  rawName,
  { signal = null, minScore = AUTO_IMAGE_MIN_SCORE, googleConfig = null } = {}
) {
  const list = await searchProductImageCandidates(rawName, {
    signal,
    limit: 10,
    sequential: true,
    googleConfig
  });
  const confident = list.filter((c) => c.score >= minScore);
  // 依分數順序找出第一張實際可載入的圖片（Google 來源會優先嘗試）
  for (const c of confident.slice(0, 4)) {
    if (signal?.aborted) throw createAbortError();
    if (await verifyImageLoadable(c.url, 4500, signal)) return c;
  }
  return null;
}
