/**
 * 網路商品圖片選擇器彈窗（方案 A：快速外部找圖 ＋ 一鍵貼上圖片／網址並自動壓縮轉存本機 ＋ 開放圖庫候選）
 * - 快捷外部搜尋按鈕：Google 圖片、momo、PChome、蝦皮、康是美、屈臣氏（自動帶入當前商品關鍵字）
 * - 「📋 貼上圖片／網址」：支援剪貼簿圖片直接壓縮（≤1024px JPEG 0.8 存本機，離線不破圖）或貼上圖片網址，
 *   若瀏覽器阻擋剪貼簿權限則自動展開手動貼上框，亦支援相簿選圖與 Ctrl/Cmd+V 貼上
 * - 下方保留開放圖庫候選清單（自動依相關度排序並預選「推薦」首圖，自動隱藏載入失敗的破圖）
 */

import { searchProductImageCandidates, verifyImageLoadable } from '../product-search.js';
import { compressImageFile, escapeHtml } from '../image-utils.js';
import { ICONS } from './icons.js';
import { showToast } from './modal.js';

const EXTERNAL_SEARCH_PROVIDERS = [
  {
    id: 'google',
    label: '🔍 Google 圖片',
    buildUrl: (q) => `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(q)}`
  },
  {
    id: 'momo',
    label: '🛍️ momo',
    buildUrl: (q) => `https://m.momoshop.com.tw/search.momo?searchKeyword=${encodeURIComponent(q)}`
  },
  {
    id: 'pchome',
    label: '📦 PChome',
    buildUrl: (q) => `https://24h.pchome.com.tw/search/?q=${encodeURIComponent(q)}`
  },
  {
    id: 'shopee',
    label: '🧡 蝦皮',
    buildUrl: (q) => `https://shopee.tw/search?keyword=${encodeURIComponent(q)}`
  },
  {
    id: 'cosmed',
    label: '💊 康是美',
    buildUrl: (q) => `https://shop.cosmed.com.tw/v2/Search?q=${encodeURIComponent(q)}`
  },
  {
    id: 'watsons',
    label: '💚 屈臣氏',
    buildUrl: (q) => `https://www.watsons.com.tw/search?text=${encodeURIComponent(q)}`
  }
];

function extractHttpUrl(text) {
  const trimmed = (text || '').trim();
  if (!trimmed) return '';
  if (/^data:image\//i.test(trimmed)) return trimmed;
  const match = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
  return match ? match[0] : '';
}

async function tryFetchAndCompressUrl(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { mode: 'cors', signal: controller.signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || !blob.type.startsWith('image/')) return null;
    const file = new File([blob], 'pasted-image.jpg', { type: blob.type || 'image/jpeg' });
    return await compressImageFile(file, { maxWidth: 1024, quality: 0.8 });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 開啟「選擇網路圖片」彈窗（獨立疊層，可直接疊在編輯表單上方而不遺失輸入）
 * @param {{ query: string, title?: string, onSelect: (url: string, meta?: { source?: string, title?: string }) => void }} options
 */
export function openWebImagePicker({ query = '', title = '選擇網路圖片', onSelect }) {
  let activeController = null;
  let candidates = [];
  let selectedIdx = -1;

  const overlay = document.createElement('div');
  overlay.className = 'modal-backdrop img-picker-overlay';
  overlay.innerHTML = `
    <div class="modal-sheet img-picker-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <h2 class="modal-title">🌐 ${escapeHtml(title)}</h2>
        <button type="button" class="icon-btn" id="img-picker-close" aria-label="關閉視窗">${ICONS.close}</button>
      </div>
      <div class="modal-body">
        <!-- Keyword Search Row -->
        <div class="img-picker-search-row">
          <input type="text" id="img-picker-query" class="form-input" value="${escapeHtml(query)}" placeholder="輸入商品名稱或品牌關鍵字" />
          <button type="button" class="btn btn-primary btn-sm" id="img-picker-search-btn">搜尋圖庫</button>
        </div>

        <!-- Quick External Search + One-Tap Paste (Plan A) -->
        <div class="img-picker-ext-box" aria-label="快速外部找圖與貼上圖片">
          <div class="img-picker-ext-head">
            <span>🚀 快速到台灣網購／Google 找圖</span>
          </div>
          <div class="img-picker-ext-chips">
            ${EXTERNAL_SEARCH_PROVIDERS.map(
              (p) => `
                <button type="button" class="ext-search-chip" data-ext-provider="${p.id}">
                  ${p.label}
                </button>
              `
            ).join('')}
          </div>
          <p class="img-picker-ext-hint">
            點上方平台找到正確商品照後，長按圖片選「<strong>複製圖片</strong>」或「<strong>複製圖片連結</strong>」，切回點下方按鈕即可自動壓縮存本機（離線不破圖）。
          </p>
          <div class="img-picker-paste-actions">
            <button type="button" class="btn btn-primary btn-sm" id="img-picker-paste-btn" style="flex:1;">
              📋 貼上圖片／網址
            </button>
            <label class="btn btn-outline btn-sm" style="cursor:pointer;" title="從手機相簿選擇已存好的商品照">
              ${ICONS.image} 相簿選圖
              <input type="file" id="img-picker-file-input" accept="image/*" class="hidden" />
            </label>
          </div>
          <div id="img-picker-manual-paste-box" class="img-picker-manual-paste hidden">
            <div class="img-picker-search-row">
              <input
                type="text"
                id="img-picker-manual-input"
                class="form-input"
                placeholder="在此長按「貼上」圖片或圖片網址（https://...）"
              />
              <button type="button" class="btn btn-secondary btn-sm" id="img-picker-manual-apply">套用</button>
            </div>
          </div>
          <div id="img-picker-paste-status" class="form-hint"></div>
        </div>

        <!-- Open Library Candidates -->
        <div id="img-picker-status" class="img-picker-status"></div>
        <div id="img-picker-grid" class="img-picker-grid" role="listbox" aria-label="開放圖庫候選清單"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" style="flex:1;" id="img-picker-cancel">取消</button>
        <button type="button" class="btn btn-primary" style="flex:2;" id="img-picker-confirm" disabled>套用已選圖庫圖片</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const queryInput = overlay.querySelector('#img-picker-query');
  const searchBtn = overlay.querySelector('#img-picker-search-btn');
  const pasteBtn = overlay.querySelector('#img-picker-paste-btn');
  const fileInput = overlay.querySelector('#img-picker-file-input');
  const manualBox = overlay.querySelector('#img-picker-manual-paste-box');
  const manualInput = overlay.querySelector('#img-picker-manual-input');
  const manualApplyBtn = overlay.querySelector('#img-picker-manual-apply');
  const pasteStatusEl = overlay.querySelector('#img-picker-paste-status');
  const statusEl = overlay.querySelector('#img-picker-status');
  const gridEl = overlay.querySelector('#img-picker-grid');
  const cancelBtn = overlay.querySelector('#img-picker-cancel');
  const confirmBtn = overlay.querySelector('#img-picker-confirm');

  async function applyCompressedFile(file, sourceLabel = '本機壓縮圖片') {
    pasteStatusEl.textContent = '⏳ 正在自動壓縮圖片（≤1024px）並存入本機…';
    try {
      const compressed = await compressImageFile(file, { maxWidth: 1024, quality: 0.8 });
      if (typeof onSelect === 'function') {
        onSelect(compressed.dataUrl, { source: `${sourceLabel}・${compressed.sizeKB} KB` });
      }
      modal.close();
    } catch (err) {
      pasteStatusEl.textContent = `圖片處理失敗：${err.message || '不支援的圖片格式'}`;
      showToast(err.message || '圖片壓縮失敗', 'danger');
    }
  }

  async function applyPastedUrlOrData(rawText) {
    const candidateUrl = extractHttpUrl(rawText);
    if (!candidateUrl) {
      pasteStatusEl.textContent = '剪貼簿內沒有偵測到圖片或有效網址（請複製圖片或以 https:// 開頭的圖片連結）。';
      manualBox.classList.remove('hidden');
      manualInput.focus();
      showToast('剪貼簿未偵測到圖片或網址', 'danger');
      return;
    }

    if (candidateUrl.startsWith('data:image/')) {
      if (typeof onSelect === 'function') {
        onSelect(candidateUrl, { source: '本機貼上圖片' });
      }
      modal.close();
      return;
    }

    pasteStatusEl.textContent = '⏳ 正在嘗試下載並壓縮圖片以支援離線顯示…';
    const compressed = await tryFetchAndCompressUrl(candidateUrl);
    if (compressed?.dataUrl) {
      if (typeof onSelect === 'function') {
        onSelect(compressed.dataUrl, { source: `貼上並離線壓縮・${compressed.sizeKB} KB` });
      }
      modal.close();
      return;
    }

    // 網站阻擋 CORS fetch 時，改驗證 <img> 可直接載入後套用網址
    pasteStatusEl.textContent = '⏳ 正在驗證圖片連結是否可正常顯示…';
    const loadable = await verifyImageLoadable(candidateUrl, 5000);
    if (loadable) {
      if (typeof onSelect === 'function') {
        onSelect(candidateUrl, { source: '貼上圖片連結' });
      }
      modal.close();
    } else {
      pasteStatusEl.textContent =
        '此網址不是直接的圖片檔或網站禁止外連。建議長按商品照改選「複製圖片」或存到相簿後點「相簿選圖」。';
      manualBox.classList.remove('hidden');
      showToast('網址無法載入圖片，建議改「複製圖片」或「相簿選圖」', 'danger');
    }
  }

  // Global paste listener while modal is open (supports Ctrl+V / Cmd+V / mobile paste into manual box)
  const handleWindowPaste = async (e) => {
    const dt = e.clipboardData;
    if (!dt) return;

    // 1. Check image files/items in clipboard event first
    const items = Array.from(dt.items || []);
    const imgItem = items.find((it) => it.type && it.type.startsWith('image/'));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        await applyCompressedFile(file, '剪貼簿圖片');
        return;
      }
    }

    // 2. If user pasted into the manual paste input, handle URL automatically
    if (document.activeElement === manualInput) {
      const text = dt.getData('text/plain');
      if (extractHttpUrl(text)) {
        e.preventDefault();
        manualInput.value = text.trim();
        await applyPastedUrlOrData(text);
      }
    }
  };

  window.addEventListener('paste', handleWindowPaste);

  const modal = {
    element: overlay,
    close: () => {
      window.removeEventListener('paste', handleWindowPaste);
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
      overlay.remove();
    }
  };

  overlay.querySelector('#img-picker-close')?.addEventListener('click', () => modal.close());
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) modal.close();
  });

  // External quick search buttons
  overlay.querySelectorAll('[data-ext-provider]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const provider = EXTERNAL_SEARCH_PROVIDERS.find((p) => p.id === btn.dataset.extProvider);
      if (!provider) return;
      const q = (queryInput.value || query || '').trim();
      if (!q) {
        showToast('請先輸入商品名稱再開啟搜尋', 'danger');
        queryInput.focus();
        return;
      }
      const url = provider.buildUrl(q);
      window.open(url, '_blank', 'noopener,noreferrer');
    });
  });

  function withTimeout(promise, ms = 1800) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CLIPBOARD_TIMEOUT')), ms);
      Promise.resolve(promise).then(
        (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  // One-tap Clipboard Paste button
  pasteBtn?.addEventListener('click', async () => {
    const origText = pasteBtn.textContent;
    pasteBtn.disabled = true;
    pasteBtn.textContent = '⏳ 讀取剪貼簿…';
    pasteStatusEl.textContent = '';

    try {
      // 1. Prefer reading binary image from clipboard (best for offline storage!)
      if (navigator.clipboard && typeof navigator.clipboard.read === 'function') {
        try {
          const clipItems = await withTimeout(navigator.clipboard.read(), 1800);
          for (const clipItem of clipItems) {
            const imgType = clipItem.types.find((t) => t.startsWith('image/'));
            if (imgType) {
              const blob = await clipItem.getType(imgType);
              const file = new File([blob], 'clipboard-image.png', { type: imgType });
              await applyCompressedFile(file, '剪貼簿圖片');
              return;
            }
          }
        } catch {
          // Fall through to readText or manual paste box
        }
      }

      // 2. Fallback to reading text URL from clipboard
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        try {
          const text = await withTimeout(navigator.clipboard.readText(), 1500);
          if (text && text.trim()) {
            await applyPastedUrlOrData(text);
            return;
          }
        } catch {
          // Permission denied, timed out, or unsupported -> reveal manual paste box
        }
      }

      // 3. Reveal manual paste box for iOS Safari / restricted browsers
      manualBox.classList.remove('hidden');
      manualInput.focus();
      pasteStatusEl.textContent = '請直接點擊上方輸入框並長按「貼上」圖片或圖片網址（支援直接貼上圖片自動壓縮）！';
    } finally {
      pasteBtn.disabled = false;
      pasteBtn.textContent = origText;
    }
  });

  // Manual paste apply button
  manualApplyBtn?.addEventListener('click', async () => {
    const val = (manualInput.value || '').trim();
    if (!val) {
      showToast('請先貼上圖片網址', 'danger');
      manualInput.focus();
      return;
    }
    manualApplyBtn.disabled = true;
    try {
      await applyPastedUrlOrData(val);
    } finally {
      manualApplyBtn.disabled = false;
    }
  });

  manualInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      manualApplyBtn?.click();
    }
  });

  // Local gallery file input fallback
  fileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await applyCompressedFile(file, '相簿圖片');
  });

  function updateSelectionUI() {
    gridEl.querySelectorAll('.img-picker-card').forEach((card) => {
      const idx = Number(card.dataset.idx);
      const isSelected = idx === selectedIdx;
      card.classList.toggle('is-selected', isSelected);
      card.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    });
    confirmBtn.disabled = selectedIdx < 0 || !candidates[selectedIdx];
    confirmBtn.textContent = selectedIdx >= 0 && candidates[selectedIdx] ? '套用已選圖庫圖片' : '請點選圖庫圖片';
  }

  function renderCandidates() {
    if (!candidates.length) {
      gridEl.innerHTML = `
        <div class="img-picker-empty">
          開放圖庫暫無符合的公開圖片。建議直接點上方「Google 圖片／momo／蝦皮」找圖後複製貼上！
        </div>
      `;
      selectedIdx = -1;
      updateSelectionUI();
      return;
    }

    selectedIdx = 0;
    const topScore = candidates[0]?.score ?? 0;

    gridEl.innerHTML = candidates
      .map((item, idx) => {
        const isRecommended = idx === 0 && topScore >= 0.45;
        const pct = Math.round((item.score || 0) * 100);
        const safeUrl = escapeHtml(item.thumb || item.url);
        const safeTitle = escapeHtml(item.title || '候選圖片');
        const safeSource = escapeHtml(item.source || '網路');
        return `
          <button type="button" class="img-picker-card ${idx === selectedIdx ? 'is-selected' : ''}" data-idx="${idx}" role="option" aria-selected="${idx === selectedIdx ? 'true' : 'false'}">
            <div class="img-picker-thumb-box">
              <img src="${safeUrl}" alt="${safeTitle}" loading="lazy" decoding="async" />
              ${isRecommended ? '<span class="img-picker-badge-rec">推薦</span>' : ''}
              <span class="img-picker-check" aria-hidden="true">✓</span>
            </div>
            <div class="img-picker-meta">
              <div class="img-picker-title" title="${safeTitle}">${safeTitle}</div>
              <div class="img-picker-sub">${safeSource}${pct > 0 ? `・符合度 ${pct}%` : ''}</div>
            </div>
          </button>
        `;
      })
      .join('');

    gridEl.querySelectorAll('.img-picker-card').forEach((card) => {
      const idx = Number(card.dataset.idx);
      const img = card.querySelector('img');
      if (img) {
        img.addEventListener('error', () => {
          card.classList.add('is-broken');
          card.dataset.broken = '1';
          if (selectedIdx === idx) {
            const nextCard = gridEl.querySelector('.img-picker-card:not([data-broken="1"])');
            selectedIdx = nextCard ? Number(nextCard.dataset.idx) : -1;
            updateSelectionUI();
          }
          const aliveCount = gridEl.querySelectorAll('.img-picker-card:not([data-broken="1"])').length;
          if (aliveCount === 0) {
            statusEl.textContent = '開放圖庫候選皆無法載入，建議使用上方台灣網購／Google 快搜並貼上圖片。';
          }
        });
      }

      card.addEventListener('click', () => {
        selectedIdx = idx;
        updateSelectionUI();
      });
    });

    updateSelectionUI();
  }

  async function runSearch() {
    const q = (queryInput.value || '').trim();
    if (!q) {
      showToast('請輸入要搜尋的商品名稱或關鍵字', 'danger');
      queryInput.focus();
      return;
    }

    if (activeController) activeController.abort();
    activeController = new AbortController();
    const { signal } = activeController;

    searchBtn.disabled = true;
    confirmBtn.disabled = true;
    statusEl.innerHTML = `<span class="img-picker-loading">🔍 正在搜尋開放圖庫：「${escapeHtml(q)}」…</span>`;
    gridEl.innerHTML = '';

    try {
      const results = await searchProductImageCandidates(q, { signal, limit: 12, sequential: false });
      if (signal.aborted) return;
      candidates = results;
      statusEl.textContent = results.length
        ? `開放圖庫找到 ${results.length} 張候選圖（若不符可直接用上方快搜＋貼上）`
        : `開放圖庫查無「${q}」，建議點上方平台找圖後一鍵貼上`;
      renderCandidates();
    } catch (err) {
      if (err?.name === 'AbortError' || signal.aborted) return;
      statusEl.textContent = '開放圖庫暫時無法連線，您仍可使用上方快搜與貼上圖片功能。';
    } finally {
      searchBtn.disabled = false;
    }
  }

  searchBtn.addEventListener('click', runSearch);
  queryInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSearch();
    }
  });
  cancelBtn.addEventListener('click', () => modal.close());
  confirmBtn.addEventListener('click', () => {
    const picked = candidates[selectedIdx];
    if (!picked) return;
    if (typeof onSelect === 'function') {
      onSelect(picked.url, { source: picked.source, title: picked.title });
    }
    modal.close();
  });

  if (query.trim()) {
    runSearch();
  } else {
    statusEl.textContent = '請輸入商品名稱，或點上方按鈕貼上圖片／從相簿選取。';
    setTimeout(() => queryInput.focus(), 80);
  }
}
