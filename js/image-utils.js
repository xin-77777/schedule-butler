/**
 * 前端 Canvas 圖片自動壓縮（寬度 <= 1024px、JPEG 品質 0.8）與分類防破圖 SVG 工具
 */

export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 將使用者上傳或拍攝的圖片壓縮至寬度 1024px 以內、JPEG 品質 0.8
 * @param {File|Blob} file
 * @param {{ maxWidth?: number, quality?: number }} options
 * @returns {Promise<{ dataUrl: string, width: number, height: number, sizeKB: number }>}
 */
export function compressImageFile(file, options = {}) {
  const maxWidth = options.maxWidth || 1024;
  const quality = options.quality ?? 0.8;

  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('未選擇圖片檔案'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('讀取圖片失敗'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('無法解析此圖片格式'));
      img.onload = () => {
        let targetW = img.naturalWidth || img.width;
        let targetH = img.naturalHeight || img.height;

        if (targetW > maxWidth) {
          const ratio = maxWidth / targetW;
          targetW = maxWidth;
          targetH = Math.max(1, Math.round(targetH * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        // Fill cream-white background for transparent PNGs before JPEG encoding
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const approxBytes = Math.round((dataUrl.length * 3) / 4);
        resolve({
          dataUrl,
          width: targetW,
          height: targetH,
          sizeKB: Math.max(1, Math.round(approxBytes / 1024))
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * 解析 DataURL 取得 Gemini inlineData 所需之 mimeType 與純 base64 字串
 */
export function dataUrlToBase64(dataUrl) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl || '');
  if (!match) {
    throw new Error('圖片資料格式不正確');
  }
  return {
    mimeType: match[1],
    base64: match[2]
  };
}

/**
 * 各分類專屬莫蘭迪色系防破圖 SVG Data URL
 */
const CATEGORY_SVG_MAP = {
  '日用品': {
    bg: '#E8EFEA',
    accent: '#6C8E78',
    secondary: '#A5C0AE',
    glyph: '<rect x="34" y="22" width="32" height="54" rx="10" fill="#6C8E78" opacity="0.22"/><path d="M42 36h16M42 48h16M42 60h10" stroke="#4D6E59" stroke-width="4" stroke-linecap="round"/><circle cx="50" cy="24" r="6" fill="#6C8E78"/>'
  },
  '清潔': {
    bg: '#E8EFF2',
    accent: '#698A9C',
    secondary: '#A6C0CE',
    glyph: '<rect x="35" y="34" width="30" height="44" rx="11" fill="#698A9C" opacity="0.24"/><path d="M44 34V24h12v10M50 24v-6h12" stroke="#476677" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="67" cy="28" r="3" fill="#698A9C"/><circle cx="72" cy="36" r="2.2" fill="#89A9B9"/>'
  },
  '化妝水棉片': {
    bg: '#EFECE6',
    accent: '#9C8A6D',
    secondary: '#C7B8A1',
    glyph: '<ellipse cx="50" cy="58" rx="22" ry="11" fill="#9C8A6D" opacity="0.28"/><ellipse cx="50" cy="48" rx="22" ry="11" fill="#9C8A6D" opacity="0.45"/><ellipse cx="50" cy="38" rx="22" ry="11" fill="#FFFFFF" stroke="#857357" stroke-width="3"/><circle cx="43" cy="37" r="2" fill="#9C8A6D"/><circle cx="55" cy="39" r="2" fill="#9C8A6D"/>'
  },
  '精華液': {
    bg: '#E6F0EC',
    accent: '#5E8875',
    secondary: '#9BC1AE',
    glyph: '<path d="M45 20h10v10l4 5v37a8 8 0 0 1-8 8h-2a8 8 0 0 1-8-8V35l4-5V20z" fill="#5E8875" opacity="0.25" stroke="#466E5C" stroke-width="3.5" stroke-linejoin="round"/><path d="M50 45c5 6 7 10 7 14a7 7 0 0 1-14 0c0-4 2-8 7-14z" fill="#5E8875"/><rect x="46" y="15" width="8" height="7" rx="3" fill="#466E5C"/>'
  },
  '乳液': {
    bg: '#F3ECE8',
    accent: '#B08577',
    secondary: '#D4B5AA',
    glyph: '<rect x="33" y="34" width="34" height="44" rx="14" fill="#B08577" opacity="0.24" stroke="#8D6356" stroke-width="3.5"/><path d="M44 34v-9h12v9M50 25v-6h11" stroke="#8D6356" stroke-width="3.5" stroke-linecap="round" fill="none"/><path d="M42 54h16" stroke="#8D6356" stroke-width="3.5" stroke-linecap="round"/>'
  },
  '其他': {
    bg: '#ECECE8',
    accent: '#7D877E',
    secondary: '#B2BCB3',
    glyph: '<rect x="28" y="30" width="44" height="42" rx="10" fill="#7D877E" opacity="0.22" stroke="#5E685F" stroke-width="3.5"/><path d="M28 44h44M44 54h12" stroke="#5E685F" stroke-width="3.5" stroke-linecap="round"/>'
  }
};

export function getCategoryFallbackSvgDataUrl(category = '其他') {
  const cfg = CATEGORY_SVG_MAP[category] || CATEGORY_SVG_MAP['其他'];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="18" fill="${cfg.bg}"/>${cfg.glyph}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * 建立帶防破圖保護的 <img> 屬性字串，供模板渲染使用
 */
export function buildSafeImgHtml({ src, category, alt, className = 'inv-thumb', extraAttrs = '' }) {
  const fallback = getCategoryFallbackSvgDataUrl(category);
  const safeSrc = src && src.trim() ? escapeHtml(src.trim()) : fallback;
  const safeFallback = escapeHtml(fallback);
  const safeAlt = escapeHtml(alt || category || '商品縮圖');
  return `<img src="${safeSrc}" alt="${safeAlt}" class="${className}" loading="lazy" data-fallback="${safeFallback}" onerror="if(this.dataset.fallbackApplied!=='1'){this.dataset.fallbackApplied='1';this.src=this.dataset.fallback;}" ${extraAttrs} />`;
}
