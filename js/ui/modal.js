/**
 * 共用互動元件：Toast、底部抽屜、確認彈窗、精華液防呆警示、圖片放大燈箱與歷史時間軸抽屜
 */

import { ICONS } from './icons.js';
import { store } from '../store.js';
import { todayStr, formatCurrency } from '../date-utils.js';
import { compressImageFile, escapeHtml } from '../image-utils.js';

const ACTION_LABELS = {
  complete: '完成打卡',
  open: '開封啟用',
  replace: '空瓶／更換',
  restock: '補貨入庫',
  purchase: '購買入庫'
};

export function showToast(message, variant = 'default', duration = 2600) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${variant === 'danger' ? 'danger' : ''}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms ease';
    setTimeout(() => el.remove(), 200);
  }, duration);
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

export function closeLightbox() {
  const root = document.getElementById('lightbox-root');
  if (root) root.innerHTML = '';
}

export function openLightbox(imageSrc, caption = '憑證圖片檢視') {
  const root = document.getElementById('lightbox-root');
  if (!root || !imageSrc) return;
  root.innerHTML = `
    <div class="lightbox-backdrop" id="lightbox-backdrop">
      <img src="${escapeHtml(imageSrc)}" alt="${escapeHtml(caption)}" class="lightbox-img" />
      <div style="display:flex;align-items:center;gap:12px;">
        <span style="color:#EAEFEA;font-size:0.84rem;">${escapeHtml(caption)}</span>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-close-lightbox">關閉預覽</button>
      </div>
    </div>
  `;
  root.querySelector('#btn-close-lightbox')?.addEventListener('click', closeLightbox);
  root.querySelector('#lightbox-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'lightbox-backdrop') closeLightbox();
  });
}

/**
 * 開啟底部抽屜式表單或內容
 */
export function openSheet({ title, bodyHtml, footerHtml = '', onMount }) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="modal-handle"></div>
        <div class="modal-header">
          <h2 class="modal-title">${escapeHtml(title)}</h2>
          <button type="button" class="icon-btn" id="btn-modal-close" aria-label="關閉視窗">${ICONS.close}</button>
        </div>
        <div class="modal-body" id="modal-body-content">
          ${bodyHtml}
        </div>
        ${footerHtml ? `<div class="modal-footer" id="modal-footer-content">${footerHtml}</div>` : ''}
      </div>
    </div>
  `;

  root.querySelector('#btn-modal-close')?.addEventListener('click', closeModal);
  root.querySelector('#modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  if (typeof onMount === 'function') {
    onMount(root);
  }
}

/**
 * 通用對話彈窗
 */
export function openConfirmDialog({
  title,
  messageHtml,
  confirmText = '確認',
  cancelText = '取消',
  confirmVariant = 'btn-primary',
  onConfirm,
  onCancel
}) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop" style="align-items:center;">
      <div class="modal-dialog" role="alertdialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="modal-header">
          <h2 class="modal-title">${escapeHtml(title)}</h2>
          <button type="button" class="icon-btn" id="btn-dialog-close" aria-label="關閉">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          ${messageHtml}
        </div>
        <div class="modal-footer" style="flex-direction:column;gap:8px;padding-bottom:16px;">
          <button type="button" class="btn ${confirmVariant} btn-block" id="btn-dialog-confirm">${escapeHtml(confirmText)}</button>
          <button type="button" class="btn btn-outline btn-block" id="btn-dialog-cancel">${escapeHtml(cancelText)}</button>
        </div>
      </div>
    </div>
  `;

  const dismiss = () => {
    closeModal();
    if (typeof onCancel === 'function') onCancel();
  };

  root.querySelector('#btn-dialog-close')?.addEventListener('click', dismiss);
  root.querySelector('#btn-dialog-cancel')?.addEventListener('click', dismiss);
  root.querySelector('#modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') dismiss();
  });
  root.querySelector('#btn-dialog-confirm')?.addEventListener('click', () => {
    closeModal();
    if (typeof onConfirm === 'function') onConfirm();
  });
}

/**
 * 「同時最多兩瓶精華液」專屬防呆提醒彈窗
 */
export function openSerumLimitWarning({ activeSerums, targetItemName, onProceed }) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  const listHtml = activeSerums
    .map(
      (s, i) => `
        <div class="serum-warn-item">
          <span>${i + 1}.</span>
          <span>${escapeHtml(s.name)}</span>
        </div>
      `
    )
    .join('');

  root.innerHTML = `
    <div class="modal-backdrop" id="modal-backdrop" style="align-items:center;">
      <div class="modal-dialog" role="alertdialog" aria-modal="true" aria-label="精華液開封上限提醒" id="serum-limit-modal">
        <div class="modal-header">
          <h2 class="modal-title" style="display:flex;align-items:center;gap:7px;color:var(--warning-text);">
            <span style="display:inline-flex;color:var(--warning);">${ICONS.alert}</span>
            精華液開封防呆提醒
          </h2>
          <button type="button" class="icon-btn" id="btn-serum-close" aria-label="關閉">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          <p style="font-size:0.9rem;line-height:1.55;">
            目前已有 <strong>${activeSerums.length} 瓶精華液使用中</strong>，建議用完一瓶再開新的「${escapeHtml(targetItemName)}」喔！
          </p>
          <div class="serum-warn-list">
            ${listHtml}
          </div>
          <p class="form-hint">同時開封過多精華液容易忘記使用、導致超過 PAO 開封效期而變質浪費。</p>
        </div>
        <div class="modal-footer" style="flex-direction:column;gap:8px;padding-bottom:16px;">
          <button type="button" class="btn btn-primary btn-block" id="btn-serum-keep-unopened">先不開封（保留未拆封）</button>
          <button type="button" class="btn btn-warning-soft btn-block" id="btn-serum-force-open">我知道了，仍要開封</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#btn-serum-close')?.addEventListener('click', closeModal);
  root.querySelector('#btn-serum-keep-unopened')?.addEventListener('click', () => {
    closeModal();
    showToast('已保留為未拆封狀態，好習慣＋1！');
  });
  root.querySelector('#btn-serum-force-open')?.addEventListener('click', () => {
    closeModal();
    if (typeof onProceed === 'function') onProceed();
  });
  root.querySelector('#modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
}

/**
 * 項目歷史紀錄垂直時間軸抽屜（支援定期行事曆與庫存品項，含手動補登／編輯／刪除與憑證縮圖放大）
 */
export function openHistoryTimelineDrawer({ targetType, targetId, targetName }) {
  const renderDrawer = (editingRecord = null, showAddForm = false) => {
    const records = store.getHistoryForTarget(targetType, targetId);
    const totalSpent = records.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

    const formHtml = showAddForm || editingRecord
      ? `
        <form id="history-record-form" class="card card-compact" style="background:var(--bg-sage-tint);display:flex;flex-direction:column;gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <strong style="font-size:0.88rem;color:var(--sage-deep);">
              ${editingRecord ? '編輯歷史紀錄' : '手動補登紀錄'}
            </strong>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-cancel-his-form">取消</button>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label class="form-label" for="his-date">日期</label>
              <input type="date" id="his-date" class="form-input" value="${escapeHtml(editingRecord?.date || todayStr())}" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="his-amount">花費金額 (NT$)</label>
              <input type="number" id="his-amount" class="form-input" min="0" step="1" placeholder="0" value="${editingRecord?.amount ?? ''}" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="his-store">店家／地點（選填）</label>
            <input type="text" id="his-store" class="form-input" placeholder="例如：屈臣氏、森悅牙醫" value="${escapeHtml(editingRecord?.storeName || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="his-notes">當次備註</label>
            <input type="text" id="his-notes" class="form-input" placeholder="記錄消費細節或使用心得" value="${escapeHtml(editingRecord?.notes || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">發票／憑證縮圖（選填，自動壓縮）</label>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <label class="btn btn-outline btn-sm" style="cursor:pointer;">
                ${ICONS.camera} 上傳／拍照憑證
                <input type="file" id="his-receipt-file" accept="image/*" capture="environment" class="hidden" />
              </label>
              <span id="his-receipt-status" class="form-hint">${editingRecord?.receiptImage ? '已附憑證縮圖' : '尚未附加圖片'}</span>
              ${editingRecord?.receiptImage ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-clear-his-img">移除圖片</button>` : ''}
            </div>
            <input type="hidden" id="his-receipt-data" value="${escapeHtml(editingRecord?.receiptImage || '')}" />
          </div>
          <button type="submit" class="btn btn-primary btn-sm btn-block">
            ${ICONS.check} ${editingRecord ? '儲存變更' : '新增這筆紀錄'}
          </button>
        </form>
      `
      : '';

    const timelineHtml = records.length
      ? `
        <div class="timeline" id="history-timeline-list">
          ${records
            .map((rec) => {
              const label = ACTION_LABELS[rec.actionType] || '紀錄';
              const amountHtml = rec.amount > 0
                ? `<span class="timeline-amount">${formatCurrency(rec.amount)}</span>`
                : `<span class="badge badge-neutral">NT$ 0</span>`;
              const receiptHtml = rec.receiptImage
                ? `
                  <div style="margin-top:4px;">
                    <img
                      src="${escapeHtml(rec.receiptImage)}"
                      alt="發票憑證縮圖"
                      class="timeline-receipt-thumb"
                      data-zoom-receipt="${escapeHtml(rec.id)}"
                    />
                  </div>
                `
                : '';

              return `
                <div class="timeline-item" data-his-id="${escapeHtml(rec.id)}">
                  <span class="timeline-dot"></span>
                  <div class="timeline-head">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <span class="timeline-date">${escapeHtml(rec.date)}</span>
                      <span class="badge badge-sage">${escapeHtml(label)}</span>
                    </div>
                    ${amountHtml}
                  </div>
                  <div class="timeline-body">
                    ${rec.storeName ? `<div>店家：<strong>${escapeHtml(rec.storeName)}</strong></div>` : ''}
                    ${rec.notes ? `<div>${escapeHtml(rec.notes)}</div>` : ''}
                    ${receiptHtml}
                  </div>
                  <div class="timeline-actions">
                    <button type="button" class="btn btn-ghost btn-sm" data-edit-his="${escapeHtml(rec.id)}">${ICONS.edit} 編輯</button>
                    <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger-text);" data-del-his="${escapeHtml(rec.id)}">${ICONS.trash} 刪除</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `
      : `
        <div class="empty-state">
          <strong>尚無歷史紀錄</strong>
          點擊上方「手動補登紀錄」或進行完成／更換操作後，時間軸會自動累積紀錄。
        </div>
      `;

    const bodyHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <div>
          <span class="badge badge-sage">共 ${records.length} 筆紀錄</span>
          <span class="badge badge-neutral" style="margin-left:4px;">累計 ${formatCurrency(totalSpent)}</span>
        </div>
        ${!showAddForm && !editingRecord
          ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-show-add-his">${ICONS.plus} 手動補登紀錄</button>`
          : ''}
      </div>
      ${formHtml}
      ${timelineHtml}
    `;

    openSheet({
      title: `${targetName} — 歷史時間軸`,
      bodyHtml,
      onMount(root) {
        root.querySelector('#btn-show-add-his')?.addEventListener('click', () => {
          renderDrawer(null, true);
        });
        root.querySelector('#btn-cancel-his-form')?.addEventListener('click', () => {
          renderDrawer(null, false);
        });

        // Receipt file compression inside history form
        const fileInput = root.querySelector('#his-receipt-file');
        const dataInput = root.querySelector('#his-receipt-data');
        const statusEl = root.querySelector('#his-receipt-status');
        fileInput?.addEventListener('change', async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            statusEl.textContent = '圖片壓縮中…';
            const compressed = await compressImageFile(file, { maxWidth: 1024, quality: 0.8 });
            dataInput.value = compressed.dataUrl;
            statusEl.textContent = `已壓縮（${compressed.width}×${compressed.height}，約 ${compressed.sizeKB} KB）`;
          } catch (err) {
            showToast(err.message || '圖片處理失敗', 'danger');
            statusEl.textContent = '圖片處理失敗';
          }
        });

        root.querySelector('#btn-clear-his-img')?.addEventListener('click', () => {
          if (dataInput) dataInput.value = '';
          if (statusEl) statusEl.textContent = '已移除圖片';
        });

        // Submit add/edit history record
        root.querySelector('#history-record-form')?.addEventListener('submit', (e) => {
          e.preventDefault();
          const date = root.querySelector('#his-date').value || todayStr();
          const amount = Number(root.querySelector('#his-amount').value) || 0;
          const storeName = root.querySelector('#his-store').value || '';
          const notes = root.querySelector('#his-notes').value || '';
          const receiptImage = root.querySelector('#his-receipt-data').value || '';

          try {
            if (editingRecord) {
              store.updateHistoryRecord(editingRecord.id, { date, amount, storeName, notes, receiptImage });
              showToast('已更新歷史紀錄');
            } else {
              store.addHistoryRecord({
                targetType,
                targetId,
                targetName,
                actionType: targetType === 'schedule' ? 'complete' : 'purchase',
                date,
                amount,
                storeName,
                notes: notes || '手動補登紀錄',
                receiptImage
              });
              showToast('已補登一筆歷史紀錄');
            }
            renderDrawer(null, false);
          } catch (err) {
            showToast(err.message || '儲存失敗', 'danger');
          }
        });

        // Edit single record
        root.querySelectorAll('[data-edit-his]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.dataset.editHis;
            const found = records.find((r) => r.id === id);
            if (found) renderDrawer(found, false);
          });
        });

        // Delete single record
        root.querySelectorAll('[data-del-his]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.dataset.delHis;
            store.deleteHistoryRecord(id);
            showToast('已刪除該筆歷史紀錄');
            renderDrawer(null, false);
          });
        });

        // Zoom receipt image
        root.querySelectorAll('[data-zoom-receipt]').forEach((img) => {
          img.addEventListener('click', () => {
            const id = img.dataset.zoomReceipt;
            const found = records.find((r) => r.id === id);
            if (found?.receiptImage) {
              openLightbox(found.receiptImage, `${found.date} ${found.storeName || targetName} 憑證`);
            }
          });
        });
      }
    });
  };

  renderDrawer(null, false);
}
