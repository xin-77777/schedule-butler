/**
 * 多來源網路商品圖片選擇器彈窗
 * - 支援 Google Custom Search 圖片搜尋（已設定 API Key 與 CX 時優先顯示 Google 台灣結果，含台灣網購平台圖片）
 * - 支援「僅 Google 圖片」／「全部來源」切換
 * - 支援自訂關鍵字重新搜尋（例如輸入英文品牌名或簡短品名）
 * - 自動依相關度排序並預選最高分候選（標示「推薦」）
 * - 自動過濾／隱藏載入失敗的圖片，點選即可套用
 */

import { store } from '../store.js';
import { searchProductImageCandidates } from '../product-search.js';
import { escapeHtml } from '../image-utils.js';
import { ICONS } from './icons.js';
import { showToast } from './modal.js';

/**
 * 開啟「選擇網路圖片」彈窗（獨立疊層，可直接疊在編輯表單上方而不遺失輸入）
 * @param {{ query: string, title?: string, onSelect: (url: string, meta?: { source?: string, title?: string }) => void }} options
 */
export function openWebImagePicker({ query = '', title = '選擇網路圖片', onSelect }) {
  let activeController = null;
  let candidates = [];
  let selectedIdx = -1;

  const googleConfig = store.getGoogleSearchConfig();
  let googleOnly = googleConfig.configured; // 已設定 Google 時預設先只看 Google 圖片，結果更精準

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
        <div class="img-picker-search-row">
          <input type="text" id="img-picker-query" class="form-input" value="${escapeHtml(query)}" placeholder="輸入品牌或品名關鍵字" />
          <button type="button" class="btn btn-primary btn-sm" id="img-picker-search-btn">搜尋</button>
        </div>
        ${
          googleConfig.configured
            ? `
              <div class="img-picker-mode-row" role="tablist" aria-label="圖片來源模式">
                <button type="button" class="badge ${googleOnly ? 'badge-sage' : 'badge-neutral'}" style="cursor:pointer;border:none;" data-picker-mode="google">
                  🔍 僅 Google 圖片
                </button>
                <button type="button" class="badge ${!googleOnly ? 'badge-sage' : 'badge-neutral'}" style="cursor:pointer;border:none;" data-picker-mode="all">
                  🌐 Google ＋ 開放圖庫
                </button>
              </div>
            `
            : `
              <div class="img-picker-setup-tip">
                <span>💡 尚未設定 Google 圖片搜尋，目前僅查開放圖庫。至「設定備份」填入 Google API Key 與 CX 即可直接顯示 Google 圖片（含台灣網購商品照）。</span>
              </div>
            `
        }
        <div id="img-picker-status" class="img-picker-status"></div>
        <div id="img-picker-grid" class="img-picker-grid" role="listbox" aria-label="網路圖片候選清單"></div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-outline" style="flex:1;" id="img-picker-cancel">取消</button>
        <button type="button" class="btn btn-primary" style="flex:2;" id="img-picker-confirm" disabled>套用已選圖片</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const modal = {
    element: overlay,
    close: () => {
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

  const queryInput = modal.element.querySelector('#img-picker-query');
  const searchBtn = modal.element.querySelector('#img-picker-search-btn');
  const statusEl = modal.element.querySelector('#img-picker-status');
  const gridEl = modal.element.querySelector('#img-picker-grid');
  const cancelBtn = modal.element.querySelector('#img-picker-cancel');
  const confirmBtn = modal.element.querySelector('#img-picker-confirm');

  // Bind Google vs All mode switch when configured
  modal.element.querySelectorAll('[data-picker-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      googleOnly = btn.dataset.pickerMode === 'google';
      modal.element.querySelectorAll('[data-picker-mode]').forEach((b) => {
        const active = (b.dataset.pickerMode === 'google') === googleOnly;
        b.className = `badge ${active ? 'badge-sage' : 'badge-neutral'}`;
      });
      if (queryInput.value.trim()) runSearch();
    });
  });

  function updateSelectionUI() {
    gridEl.querySelectorAll('.img-picker-card').forEach((card) => {
      const idx = Number(card.dataset.idx);
      const isSelected = idx === selectedIdx;
      card.classList.toggle('is-selected', isSelected);
      card.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    });
    confirmBtn.disabled = selectedIdx < 0 || !candidates[selectedIdx];
    confirmBtn.textContent = selectedIdx >= 0 && candidates[selectedIdx] ? '套用已選圖片' : '請點選圖片';
  }

  function renderCandidates() {
    if (!candidates.length) {
      gridEl.innerHTML = `
        <div class="img-picker-empty">
          找不到符合的圖片。${
            googleConfig.configured
              ? '可嘗試微調關鍵字，或切換為「Google ＋ 開放圖庫」重新搜尋。'
              : '建議精簡為英文品牌名重搜，或至「設定備份」設定 Google 圖片搜尋金鑰。'
          }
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
              <div class="img-picker-sub">${safeSource}${!item.isGoogle && pct > 0 ? `・符合度 ${pct}%` : ''}</div>
            </div>
          </button>
        `;
      })
      .join('');

    // 隱藏載入失敗的圖片，若原選中圖載入失敗則自動改選下一張可用圖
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
            statusEl.textContent = '候選圖片皆無法載入，請嘗試調整關鍵字重新搜尋。';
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
    const modeLabel = googleConfig.configured
      ? googleOnly
        ? 'Google 圖片'
        : 'Google 與開放圖庫'
      : '開放圖庫';
    statusEl.innerHTML = `<span class="img-picker-loading">🔍 正在搜尋 ${modeLabel}：「${escapeHtml(q)}」…</span>`;
    gridEl.innerHTML = '';

    try {
      const results = await searchProductImageCandidates(q, {
        signal,
        limit: 18,
        sequential: false,
        googleConfig: googleConfig.configured ? googleConfig : null,
        googleOnly: googleConfig.configured && googleOnly
      });
      if (signal.aborted) return;
      candidates = results;
      if (results.length) {
        const googleCount = results.filter((r) => r.isGoogle).length;
        statusEl.textContent = googleCount
          ? `找到 ${results.length} 張候選圖片（含 ${googleCount} 張 Google 圖片，已自動預選最佳結果）`
          : `找到 ${results.length} 張候選圖片（已依品名相關度排序，請點選確認）`;
      } else {
        statusEl.textContent = `查無「${q}」的圖片結果`;
      }
      renderCandidates();
    } catch (err) {
      if (err?.name === 'AbortError' || signal.aborted) return;
      statusEl.textContent = '搜尋時發生網路錯誤，請稍後再試或改用本機上傳。';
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
      // 優先使用原圖 link，若選中卡片已確認可載入則套用
      onSelect(picked.url, { source: picked.source, title: picked.title });
    }
    modal.close();
  });

  if (query.trim()) {
    runSearch();
  } else {
    statusEl.textContent = '請輸入商品名稱或品牌後點擊「搜尋」。';
    setTimeout(() => queryInput.focus(), 80);
  }
}
