/**
 * 免 CORS 限制商品圖自動搜尋模組
 * 順序：Open Beauty Facts -> Open Food Facts -> Wikimedia Commons API
 */

async function fetchJsonWithTimeout(url, timeoutMs = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchOpenProducts(baseDomain, query) {
  const url = `https://${baseDomain}/cgi/search.pl?search_terms=${encodeURIComponent(
    query
  )}&search_simple=1&action=process&json=1&page_size=6&fields=product_name,image_front_small_url,image_front_url,image_url`;
  const data = await fetchJsonWithTimeout(url);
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

async function searchWikimediaCommons(query) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=6&prop=imageinfo&iiprop=url|mime&iiurlwidth=480&format=json&origin=*`;
  const data = await fetchJsonWithTimeout(url);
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

/**
 * 依據商品名稱自動上網搜尋商品縮圖
 * @param {string} rawName
 * @returns {Promise<{ url: string, source: string, title: string } | null>}
 */
export async function searchProductImage(rawName) {
  const query = (rawName || '').trim();
  if (!query) return null;

  // Clean parenthesis notes for cleaner API matching if needed
  const cleaned = query.replace(/[（(][^）)]*[）)]/g, ' ').replace(/\s+/g, ' ').trim();
  const candidates = cleaned && cleaned !== query ? [query, cleaned] : [query];

  for (const q of candidates) {
    try {
      const beauty = await searchOpenProducts('world.openbeautyfacts.org', q);
      if (beauty) return beauty;
    } catch {
      // Fallback to next source
    }

    try {
      const food = await searchOpenProducts('world.openfoodfacts.org', q);
      if (food) return food;
    } catch {
      // Fallback to next source
    }

    try {
      const wiki = await searchWikimediaCommons(q);
      if (wiki) return wiki;
    } catch {
      // Continue
    }
  }

  return null;
}
