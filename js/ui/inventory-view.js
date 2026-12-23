/**
 * 【分頁 3】日用品與保養品庫存
 * - PAO 效期倒數（開封第 X 天 / 剩餘 Y 天，14天內黃燈、過期紅燈）
 * - 「同時最多兩瓶精華液」防呆限制彈窗
 * - 快捷按鈕：補貨 +1、開封、空瓶／更換、歷史時間軸
 * - AI 拍照辨識效期與品名（Gemini 2.5 Flash）
 * - 自動上網抓商品圖（Open Beauty/Food Facts + Wikimedia）＋ 手動上傳壓縮 ＋ 貼網址 ＋ onerror 防破圖
 * - 拍照存發票／明細與批量入庫記帳
 */

import { store, INVENTORY_CATEGORIES, SERUM_MAX_ACTIVE } from '../store.js';
import {
  todayStr,
  computeInventoryDueDate,
  getPaoStats,
  getInventoryReminder,
  DEFAULT_REMINDER_DAYS,
  formatDueLabel,
  formatPaoLabel,
  formatCurrency
} from '../date-utils.js';
import {
  compressImageFile,
  buildSafeImgHtml,
  getCategoryFallbackSvgDataUrl,
  escapeHtml
} from '../image-utils.js';
import { downloadInventoryIcs, downloadInventoryRemindersIcs } from '../ics-export.js';
import { analyzePackagingImage, analyzeReceiptImage } from '../gemini-api.js';
import { ICONS } from './icons.js';
import {
  showToast,
  openSheet,
  closeModal,
  openConfirmDialog,
  openSerumLimitWarning,
  openHistoryTimelineDrawer,
  openLightbox
} from './modal.js';
import { startBatchImageFill, isBatchImageFillRunning } from './batch-image-fill.js';
import { openWebImagePicker } from './image-picker.js';

let activeCategory = '全部';
let activeStatusFilter = 'all'; // 'all' | 'in_use' | 'unopened' | 'expiring' | 'low'
let searchQuery = '';

export function renderInventoryView(container) {
  const state = store.getState();
  const categories = ['全部', ...INVENTORY_CATEGORIES];
  const activeSerums = store.getActiveSerums();
  const missingImgCount = store.getMissingImageInventoryItems().length;
  const batchRunning = isBatchImageFillRunning();
  const expiryReminders = store.getExpiryReminders();
  const expiredCount = expiryReminders.filter((e) => e.reminder.level === 'expired').length;
  const soonCount = expiryReminders.length - expiredCount;
  const allWithDue = state.inventory
    .map((item) => ({ item, reminder: getInventoryReminder(item) }))
    .filter(({ reminder }) => Boolean(reminder.dueDate));

  const filtered = state.inventory.filter((item) => {
    if (activeCategory !== '全部' && item.category !== activeCategory) return false;
    if (activeStatusFilter === 'in_use' && item.status !== 'in_use') return false;
    if (activeStatusFilter === 'unopened' && item.status !== 'unopened') return false;
    if (activeStatusFilter === 'low' && Number(item.stock) > Number(item.lowStockThreshold)) return false;
    if (activeStatusFilter === 'expiring') {
      const rem = getInventoryReminder(item);
      if (rem.level !== 'expired' && rem.level !== 'soon') return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const hay = `${item.name} ${item.category} ${item.notes || ''} ${item.storeName || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Sort: in_use urgent first, then in_use, then unopened
  filtered.sort((a, b) => {
    if (activeStatusFilter === 'expiring') {
      const ra = getInventoryReminder(a);
      const rb = getInventoryReminder(b);
      return (ra.days ?? 99999) - (rb.days ?? 99999);
    }
    if (a.status !== b.status) return a.status === 'in_use' ? -1 : 1;
    const da = a.nextDueDate || a.expiryDate || '9999-12-31';
    const db = b.nextDueDate || b.expiryDate || '9999-12-31';
    return da.localeCompare(db);
  });

  const reminderCardHtml = `
    <section class="expiry-reminder-card ${expiredCount > 0 ? 'is-danger' : soonCount > 0 ? 'is-warning' : 'is-ok'}" aria-label="日用庫存到期提醒">
      <div class="expiry-reminder-head">
        <div class="expiry-reminder-title">
          <span>⏰ 到期提醒</span>
          ${
            expiryReminders.length > 0
              ? `
                ${expiredCount > 0 ? `<span class="badge badge-danger">已過期 ${expiredCount}</span>` : ''}
                ${soonCount > 0 ? `<span class="badge badge-warning">即將到期 ${soonCount}</span>` : ''}
              `
              : `<span class="badge badge-success">全部效期正常</span>`
          }
        </div>
        <div class="expiry-reminder-actions">
          ${
            expiryReminders.length > 0
              ? `<button type="button" class="btn btn-outline btn-sm" id="btn-filter-expiring">
                   ${activeStatusFilter === 'expiring' ? '顯示全部' : '篩選檢視'}
                 </button>`
              : ''
          }
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            id="btn-export-inv-reminders"
            title="將有設定效期的庫存匯出至手機行事曆（.ics）"
            ${allWithDue.length === 0 ? 'disabled' : ''}
          >
            ${ICONS.calendarPlus} 匯出提醒 .ics
          </button>
        </div>
      </div>
      ${
        expiryReminders.length > 0
          ? `
            <div class="expiry-reminder-list">
              ${expiryReminders
                .slice(0, 3)
                .map(({ item, reminder }) => {
                  const isExp = reminder.level === 'expired';
                  return `
                    <div class="expiry-reminder-row">
                      <span class="status-light ${isExp ? 'red' : 'yellow'}"></span>
                      <span class="expiry-reminder-name">${escapeHtml(item.name)}</span>
                      <span class="badge ${isExp ? 'badge-danger' : 'badge-warning'}">${escapeHtml(formatDueLabel(reminder.days))}</span>
                    </div>
                  `;
                })
                .join('')}
              ${
                expiryReminders.length > 3
                  ? `<div class="expiry-reminder-more">另有 ${expiryReminders.length - 3} 項提醒中，可點擊「篩選檢視」查看全部</div>`
                  : ''
              }
            </div>
          `
          : `<p class="expiry-reminder-sub">可於各商品編輯中自訂「提前提醒天數」（預設 7 天），並可一鍵匯出至手機行事曆。</p>`
      }
    </section>
  `;

  container.innerHTML = `
    <div class="view-enter" style="display:flex;flex-direction:column;gap:12px;">
      <!-- Top Action Bar -->
      <div class="toolbar-row">
        <div class="search-box">
          ${ICONS.search}
          <input
            type="search"
            id="inv-search-input"
            class="search-input"
            placeholder="搜尋品名、分類或備註…"
            value="${escapeHtml(searchQuery)}"
          />
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-inv-receipt" title="拍發票／明細記帳">
          ${ICONS.receipt} 拍發票
        </button>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-inventory">
          ${ICONS.plus} 新增
        </button>
      </div>

      <!-- Quick Utility Row: Batch Fill Pill + Serum Indicator -->
      <div class="inv-utility-row">
        <button
          type="button"
          class="batch-pill-btn"
          id="btn-batch-fill-images"
          title="為所有尚未設定圖片的商品自動搜尋高相關度公開縮圖"
          ${batchRunning ? 'disabled' : ''}
        >
          <span>✨ ${batchRunning ? '補圖中…' : '批次補圖'}</span>
          ${!batchRunning && missingImgCount > 0 ? `<span class="batch-pill-count">${missingImgCount}</span>` : ''}
        </button>
        <span class="badge ${activeSerums.length >= SERUM_MAX_ACTIVE ? 'badge-warning' : 'badge-sage'}">
          精華液服役 ${activeSerums.length}/${SERUM_MAX_ACTIVE}
        </span>
      </div>

      <!-- Expiry Reminder Summary Card -->
      ${reminderCardHtml}

      <!-- Category Chips -->
      <div class="chip-scroll" role="tablist" aria-label="庫存分類篩選">
        ${categories
          .map(
            (cat) => `
              <button
                type="button"
                class="filter-chip ${activeCategory === cat ? 'active' : ''}"
                data-inv-cat="${escapeHtml(cat)}"
              >${escapeHtml(cat)}</button>
            `
          )
          .join('')}
      </div>

      <!-- Status Sub-filter -->
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
        ${[
          ['all', '全部'],
          ['expiring', `即將到期${expiryReminders.length ? ` (${expiryReminders.length})` : ''}`],
          ['in_use', '使用中'],
          ['unopened', '未拆封'],
          ['low', '低庫存']
        ]
          .map(
            ([key, label]) => `
              <button
                type="button"
                class="badge ${
                  activeStatusFilter === key
                    ? key === 'expiring'
                      ? 'badge-warning'
                      : 'badge-sage'
                    : 'badge-neutral'
                }"
                style="cursor:pointer;border:none;"
                data-inv-status="${key}"
              >${label}</button>
            `
          )
          .join('')}
      </div>

      <!-- Inventory Card List -->
      ${
        filtered.length
          ? `
            <div class="item-stack">
              ${filtered.map((item) => renderInventoryCard(item)).join('')}
            </div>
          `
          : `
            <div class="empty-state">
              <strong>找不到符合條件的庫存品項</strong>
              可切換篩選條件、點擊右上角「新增」品項，或至「設定備份」匯入保養品明細範本。
            </div>
          `
      }
    </div>
  `;

  // Bind search
  const searchInput = container.querySelector('#inv-search-input');
  searchInput?.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderInventoryView(container);
    // Keep cursor focus smoothly
    const nextInput = container.querySelector('#inv-search-input');
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
    }
  });

  // Bind filters
  container.querySelectorAll('[data-inv-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.invCat;
      renderInventoryView(container);
    });
  });

  container.querySelectorAll('[data-inv-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeStatusFilter = btn.dataset.invStatus;
      renderInventoryView(container);
    });
  });

  // Bind add, receipt scanner & batch image fill
  container.querySelector('#btn-add-inventory')?.addEventListener('click', () => {
    openInventoryFormSheet(null);
  });

  container.querySelector('#btn-inv-receipt')?.addEventListener('click', () => {
    openReceiptScannerModal();
  });

  container.querySelector('#btn-batch-fill-images')?.addEventListener('click', () => {
    startBatchImageFill();
  });

  container.querySelector('#btn-filter-expiring')?.addEventListener('click', () => {
    activeStatusFilter = activeStatusFilter === 'expiring' ? 'all' : 'expiring';
    renderInventoryView(container);
  });

  container.querySelector('#btn-export-inv-reminders')?.addEventListener('click', () => {
    const targets = expiryReminders.length ? expiryReminders : allWithDue;
    if (!targets.length) {
      showToast('目前尚無可匯出的效期項目', 'danger');
      return;
    }
    try {
      downloadInventoryRemindersIcs(targets);
      showToast(`已匯出 ${targets.length} 筆庫存到期提醒（.ics）`);
    } catch (err) {
      showToast(err.message || '匯出失敗', 'danger');
    }
  });

  // Bind card actions
  container.querySelectorAll('[data-inv-restock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const updated = store.restockInventory(btn.dataset.invRestock, 1);
      if (updated) {
        showToast(`「${updated.name}」補貨 +1（未拆封庫存：${updated.stock}）`);
      }
    });
  });

  container.querySelectorAll('[data-inv-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.inventory.find((i) => i.id === btn.dataset.invOpen);
      if (!item) return;

      const doOpen = () => {
        const updated = store.openInventoryBottle(item.id);
        if (updated) {
          showToast(`已開封「${updated.name}」，開始 PAO 效期倒數！`);
        }
      };

      // 【防呆限制】同時最多兩瓶精華液
      if (item.category === '精華液') {
        const currentSerums = store.getActiveSerums();
        if (currentSerums.length >= SERUM_MAX_ACTIVE) {
          openSerumLimitWarning({
            activeSerums: currentSerums,
            targetItemName: item.name,
            onProceed: doOpen
          });
          return;
        }
      }

      doOpen();
    });
  });

  container.querySelectorAll('[data-inv-replace]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.inventory.find((i) => i.id === btn.dataset.invReplace);
      if (!item) return;

      if (item.stock > 0) {
        openConfirmDialog({
          title: '空瓶／更換確認',
          messageHtml: `
            <p style="font-size:0.9rem;line-height:1.55;">
              「<strong>${escapeHtml(item.name)}</strong>」目前還有 <strong>${item.stock}</strong> 份未拆封備貨。<br/>
              請問要直接開封新的一份，還是先標記空瓶就好？
            </p>
          `,
          confirmText: '空瓶並直接開新的一瓶（庫存 -1）',
          cancelText: '僅標記空瓶（暫不開封新品）',
          confirmVariant: 'btn-primary',
          onConfirm() {
            const updated = store.replaceInventoryItem(item.id, { openNewOne: true });
            showToast(`已更換「${updated.name}」並重啟倒數，剩餘庫存：${updated.stock}`);
          },
          onCancel() {
            const updated = store.replaceInventoryItem(item.id, { openNewOne: false });
            showToast(`已記錄「${updated.name}」空瓶，轉為未拆封狀態`);
          }
        });
      } else {
        openConfirmDialog({
          title: '空瓶／用完確認',
          messageHtml: `
            <p style="font-size:0.9rem;line-height:1.55;">
              「<strong>${escapeHtml(item.name)}</strong>」目前已無未拆封備貨（庫存 0）。<br/>
              確認記錄此次空瓶並結束目前使用倒數嗎？
            </p>
          `,
          confirmText: '記錄空瓶（結束使用中）',
          cancelText: '取消',
          confirmVariant: 'btn-primary',
          onConfirm() {
            const updated = store.replaceInventoryItem(item.id, { openNewOne: false });
            showToast(`已記錄「${updated.name}」空瓶！可至首頁查看補貨提醒`);
          }
        });
      }
    });
  });

  container.querySelectorAll('[data-inv-history]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.inventory.find((i) => i.id === btn.dataset.invHistory);
      if (!item) return;
      openHistoryTimelineDrawer({
        targetType: 'inventory',
        targetId: item.id,
        targetName: item.name
      });
    });
  });

  container.querySelectorAll('[data-inv-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.inventory.find((i) => i.id === btn.dataset.invEdit);
      if (item) openInventoryFormSheet(item);
    });
  });

  container.querySelectorAll('[data-inv-pick-img]').forEach((el) => {
    el.addEventListener('click', () => {
      const item = state.inventory.find((i) => i.id === el.dataset.invPickImg);
      if (!item) return;
      openWebImagePicker({
        query: item.name,
        title: `選擇網路圖片・${item.name}`,
        onSelect: (url, meta) => {
          store.updateInventoryImage(item.id, url);
          showToast(`已更新「${item.name}」商品圖片${meta?.source ? `（${meta.source}）` : ''}`);
        }
      });
    });
  });

  container.querySelectorAll('[data-inv-ics]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.inventory.find((i) => i.id === btn.dataset.invIcs);
      if (!item) return;
      const rem = getInventoryReminder(item);
      try {
        downloadInventoryIcs(item, rem);
        showToast(`已下載「${item.name}」到期提醒（提前 ${rem.reminderDays} 天）`);
      } catch (err) {
        showToast(err.message || '無法匯出行事曆提醒', 'danger');
      }
    });
  });

  container.querySelectorAll('[data-inv-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.inventory.find((i) => i.id === btn.dataset.invDel);
      if (!item) return;
      openConfirmDialog({
        title: '刪除庫存品項',
        messageHtml: `<p>確定要刪除「<strong>${escapeHtml(item.name)}</strong>」嗎？</p>`,
        confirmText: '確定刪除',
        confirmVariant: 'btn-danger',
        onConfirm() {
          store.deleteInventory(item.id);
          showToast(`已刪除「${item.name}」`);
        }
      });
    });
  });
}

function renderInventoryCard(item) {
  const isInUse = item.status === 'in_use';
  const isLowStock = Number(item.stock) <= Number(item.lowStockThreshold);
  const pao = getPaoStats(item);
  const reminder = getInventoryReminder(item);
  const hisCount = store.getHistoryForTarget('inventory', item.id).length;

  let paoHtml = '';
  if (isInUse && pao) {
    const levelClass = pao.level === 'danger' ? 'danger' : pao.level === 'warning' ? 'warning' : '';
    const lightClass = pao.level === 'danger' ? 'red' : pao.level === 'warning' ? 'yellow' : 'green';
    const remText =
      pao.remainingDays === null
        ? '未設效期'
        : pao.remainingDays < 0
        ? `已過期 ${Math.abs(pao.remainingDays)} 天`
        : `剩餘 ${pao.remainingDays} 天`;

    paoHtml = `
      <div class="pao-box ${levelClass}">
        <div class="pao-text-row">
          <span style="display:inline-flex;align-items:center;gap:6px;">
            <span class="status-light ${lightClass}"></span>
            開封第 ${pao.daysOpened} 天 / ${remText}
          </span>
          <span style="font-size:0.72rem;opacity:0.85;">預計 ${escapeHtml(pao.dueDate || '-')}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill ${levelClass}" style="width:${pao.progressPct}%;"></div>
        </div>
      </div>
    `;
  }

  const reminderBadge =
    reminder.level === 'expired'
      ? `<span class="badge badge-danger">⏰ ${escapeHtml(formatDueLabel(reminder.days))}</span>`
      : reminder.level === 'soon'
      ? `<span class="badge badge-warning">⏰ ${escapeHtml(formatDueLabel(reminder.days))}</span>`
      : '';

  const priceTag = item.priceTWD > 0 ? `<span class="badge badge-neutral">${formatCurrency(item.priceTWD)}</span>` : '';

  return `
    <article class="inv-card" data-inv-id="${escapeHtml(item.id)}">
      <div class="inv-head">
        <button
          type="button"
          class="inv-thumb-wrap inv-thumb-btn"
          data-inv-pick-img="${escapeHtml(item.id)}"
          title="點擊選擇網路商品圖"
          aria-label="為「${escapeHtml(item.name)}」選擇網路圖片"
        >
          ${buildSafeImgHtml({
            src: item.imageUrl,
            category: item.category,
            alt: item.name,
            className: 'inv-thumb'
          })}
          <span class="inv-thumb-edit-tag" aria-hidden="true">🌐</span>
        </button>
        <div class="inv-info">
          <div class="inv-title-row">
            <h3 class="inv-name">${escapeHtml(item.name)}</h3>
          </div>
          <div class="inv-badges">
            <span class="badge badge-sage">${escapeHtml(item.category)}</span>
            <span class="badge ${isInUse ? 'badge-success' : 'badge-neutral'}">
              ${isInUse ? '使用中' : '未拆封'}
            </span>
            <span class="badge ${isLowStock ? 'badge-info' : 'badge-neutral'}">
              未拆封庫存 ${item.stock}
            </span>
            ${reminderBadge}
            ${priceTag}
          </div>
          <div class="inv-meta-row">
            <span>效期／週期：${escapeHtml(formatPaoLabel(item.paoValue, item.paoUnit))}</span>
            ${item.expiryDate ? `<span>EXP：${escapeHtml(item.expiryDate)}</span>` : ''}
            ${reminder.dueDate ? `<span>提前 ${reminder.reminderDays} 天提醒</span>` : ''}
            ${item.storeName ? `<span>來源：${escapeHtml(item.storeName)}</span>` : ''}
          </div>
        </div>
      </div>

      ${paoHtml}

      ${item.notes ? `<p class="card-notes">${escapeHtml(item.notes)}</p>` : ''}

      <div class="card-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-inv-restock="${escapeHtml(item.id)}">
          ${ICONS.plus} 補貨 +1
        </button>
        ${
          isInUse
            ? `<button type="button" class="btn btn-primary btn-sm" data-inv-replace="${escapeHtml(item.id)}">
                 ${ICONS.refresh} 空瓶／更換
               </button>`
            : `<button type="button" class="btn btn-primary btn-sm" data-inv-open="${escapeHtml(item.id)}">
                 ${ICONS.droplet} 開封
               </button>`
        }
        <button type="button" class="btn btn-outline btn-sm" data-inv-pick-img="${escapeHtml(item.id)}" title="從網路候選圖中挑選商品圖片">
          🌐 選網路圖
        </button>
        ${
          reminder.dueDate
            ? `<button type="button" class="btn btn-outline btn-sm" data-inv-ics="${escapeHtml(item.id)}" title="加入手機行事曆到期提醒（提前 ${reminder.reminderDays} 天）">
                 ${ICONS.calendarPlus} 提醒
               </button>`
            : ''
        }
        <button type="button" class="btn btn-outline btn-sm" data-inv-history="${escapeHtml(item.id)}">
          ${ICONS.history} 歷史 (${hisCount})
        </button>
        <button type="button" class="btn btn-ghost btn-sm" data-inv-edit="${escapeHtml(item.id)}" aria-label="編輯">
          ${ICONS.edit}
        </button>
        <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger-text);" data-inv-del="${escapeHtml(item.id)}" aria-label="刪除">
          ${ICONS.trash}
        </button>
      </div>
    </article>
  `;
}

/**
 * 新增／編輯庫存品項表單（含 AI 拍包裝辨識效期 + 自動上網找商品圖 + 手動上傳壓縮 + 防破圖預覽）
 */
function openInventoryFormSheet(existing) {
  const isEdit = Boolean(existing);
  const initCategory = existing?.category || '精華液';
  const initStatus = existing?.status || 'unopened';
  const initPaoVal = existing?.paoValue ?? 12;
  const initPaoUnit = existing?.paoUnit || 'month';
  const initImg = existing?.imageUrl || '';
  const fallbackPreview = getCategoryFallbackSvgDataUrl(initCategory);

  const bodyHtml = `
    <!-- AI Packaging Recognition Banner -->
    <div class="ai-banner" id="ai-packaging-banner">
      <div class="ai-banner-head">
        ${ICONS.sparkles}
        <span>AI 拍包裝自動辨識效期與品名（Gemini 2.5 Flash）</span>
      </div>
      <div class="ai-banner-actions">
        <label class="btn btn-primary btn-sm" style="cursor:pointer;" id="lbl-ai-camera">
          ${ICONS.camera} 拍包裝自動辨識效期
          <input type="file" id="ai-pack-camera" accept="image/*" capture="environment" class="hidden" />
        </label>
        <label class="btn btn-outline btn-sm" style="cursor:pointer;">
          ${ICONS.image} 從相簿選取
          <input type="file" id="ai-pack-album" accept="image/*" class="hidden" />
        </label>
      </div>
      <div id="ai-pack-status" class="form-hint">拍攝瓶身或背面效期標示，AI 會自動擷取品名、換算有效日期並推薦分類。</div>
    </div>

    <form id="inventory-form" style="display:flex;flex-direction:column;gap:12px;">
      <!-- Name + Pick Web Image -->
      <div class="form-group">
        <label class="form-label" for="inv-name">商品名稱 *</label>
        <div class="form-row-inline">
          <input
            type="text"
            id="inv-name"
            class="form-input"
            style="flex:1;"
            placeholder="例如：Torriden 玻尿酸精華液"
            value="${escapeHtml(existing?.name || '')}"
            required
          />
          <button type="button" class="btn btn-secondary btn-sm" id="btn-auto-find-img">
            🌐 選擇網路圖片
          </button>
        </div>
      </div>

      <!-- Product Image Preview + Manual Upload / URL -->
      <div class="form-group">
        <label class="form-label">商品圖片（含防破圖保護）</label>
        <div class="img-preview-box">
          <img
            id="inv-img-preview"
            src="${escapeHtml(initImg || fallbackPreview)}"
            alt="商品圖片預覽"
            class="img-preview-thumb"
          />
          <div class="img-preview-actions">
            <label class="btn btn-outline btn-sm" style="cursor:pointer;">
              ${ICONS.upload} 手動上傳商品照
              <input type="file" id="inv-img-upload" accept="image/*" class="hidden" />
            </label>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-clear-inv-img">恢復預設圖示</button>
          </div>
        </div>
        <input
          type="url"
          id="inv-image-url"
          class="form-input"
          placeholder="或直接貼上商品圖片網址（載入失敗將自動切換莫蘭迪預設圖示）"
          value="${escapeHtml(initImg.startsWith('data:') ? '' : initImg)}"
        />
        <input type="hidden" id="inv-image-dataurl" value="${escapeHtml(initImg.startsWith('data:') ? initImg : '')}" />
        <div id="inv-img-hint" class="form-hint">可點擊「選擇網路圖片」從多張候選圖挑選，或手動上傳照片（自動壓縮至 1024px）。</div>
      </div>

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label" for="inv-category">分類</label>
          <select id="inv-category" class="form-select">
            ${INVENTORY_CATEGORIES.map(
              (c) => `<option value="${escapeHtml(c)}" ${initCategory === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
            ).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="inv-status">目前狀態</label>
          <select id="inv-status" class="form-select">
            <option value="unopened" ${initStatus === 'unopened' ? 'selected' : ''}>未拆封</option>
            <option value="in_use" ${initStatus === 'in_use' ? 'selected' : ''}>使用中</option>
          </select>
        </div>
      </div>

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label" for="inv-stock">未拆封庫存數</label>
          <input type="number" id="inv-stock" class="form-input" min="0" value="${existing?.stock ?? 1}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="inv-threshold">低庫存警示門檻</label>
          <input type="number" id="inv-threshold" class="form-input" min="0" value="${existing?.lowStockThreshold ?? 1}" required />
        </div>
      </div>

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label" for="inv-pao-val">更換週期 / PAO 效期</label>
          <input type="number" id="inv-pao-val" class="form-input" min="1" value="${initPaoVal}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="inv-pao-unit">效期單位</label>
          <select id="inv-pao-unit" class="form-select">
            <option value="month" ${initPaoUnit === 'month' ? 'selected' : ''}>個月（如 PAO 6M/12M）</option>
            <option value="day" ${initPaoUnit === 'day' ? 'selected' : ''}>天（如刷頭 90 天）</option>
          </select>
        </div>
      </div>

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label" for="inv-opened">開封日（使用中）</label>
          <input type="date" id="inv-opened" class="form-input" value="${escapeHtml(existing?.openedDate || (initStatus === 'in_use' ? todayStr() : ''))}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="inv-expiry">有效日期 EXP</label>
          <input type="date" id="inv-expiry" class="form-input" value="${escapeHtml(existing?.expiryDate || '')}" />
        </div>
      </div>

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label" for="inv-next-due">預計到期／更換日</label>
          <input type="date" id="inv-next-due" class="form-input" value="${escapeHtml(existing?.nextDueDate || '')}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="inv-reminder-days">提前提醒天數（天）</label>
          <input type="number" id="inv-reminder-days" class="form-input" min="0" max="365" value="${existing?.reminderDays ?? DEFAULT_REMINDER_DAYS}" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" for="inv-notes">購買備註</label>
        <textarea id="inv-notes" class="form-textarea" placeholder="容量、購買通路、使用膚感或贈品明細…">${escapeHtml(existing?.notes || '')}</textarea>
      </div>
    </form>
  `;

  const footerHtml = `
    <button type="button" class="btn btn-outline" style="flex:1;" id="btn-inv-cancel">取消</button>
    <button type="submit" form="inventory-form" class="btn btn-primary" style="flex:2;" id="btn-inv-submit">
      ${ICONS.check} ${isEdit ? '儲存變更' : '新增品項'}
    </button>
  `;

  openSheet({
    title: isEdit ? '編輯庫存品項' : '新增日用品／保養品',
    bodyHtml,
    footerHtml,
    onMount(root) {
      root.querySelector('#btn-inv-cancel')?.addEventListener('click', closeModal);

      const nameEl = root.querySelector('#inv-name');
      const catEl = root.querySelector('#inv-category');
      const statusEl = root.querySelector('#inv-status');
      const paoValEl = root.querySelector('#inv-pao-val');
      const paoUnitEl = root.querySelector('#inv-pao-unit');
      const openedEl = root.querySelector('#inv-opened');
      const expiryEl = root.querySelector('#inv-expiry');
      const nextDueEl = root.querySelector('#inv-next-due');
      const urlEl = root.querySelector('#inv-image-url');
      const dataUrlEl = root.querySelector('#inv-image-dataurl');
      const previewImg = root.querySelector('#inv-img-preview');
      const imgHintEl = root.querySelector('#inv-img-hint');
      const aiStatusEl = root.querySelector('#ai-pack-status');

      const updatePreviewImage = () => {
        const fallback = getCategoryFallbackSvgDataUrl(catEl.value);
        const candidate = dataUrlEl.value || urlEl.value.trim();
        previewImg.dataset.fallbackApplied = '0';
        previewImg.onerror = () => {
          if (previewImg.dataset.fallbackApplied !== '1') {
            previewImg.dataset.fallbackApplied = '1';
            previewImg.src = fallback;
            imgHintEl.textContent = '圖片網址無法載入，已自動切換為莫蘭迪分類預設圖示（防破圖保護生效）。';
          }
        };
        previewImg.src = candidate || fallback;
      };

      const recalcDue = () => {
        if (statusEl.value === 'in_use' && !openedEl.value) {
          openedEl.value = todayStr();
        }
        const computed = computeInventoryDueDate({
          status: statusEl.value,
          openedDate: openedEl.value,
          paoValue: Number(paoValEl.value) || 0,
          paoUnit: paoUnitEl.value,
          expiryDate: expiryEl.value
        });
        nextDueEl.value = computed;
      };

      const highlightField = (el) => {
        el.classList.remove('ai-autofilled');
        void el.offsetWidth;
        el.classList.add('ai-autofilled');
      };

      catEl.addEventListener('change', updatePreviewImage);
      urlEl.addEventListener('input', () => {
        dataUrlEl.value = '';
        imgHintEl.textContent = urlEl.value.trim() ? '已套用外部圖片網址（含防破圖保護）。' : '未設定圖片，將顯示分類預設圖示。';
        updatePreviewImage();
      });

      [statusEl, paoValEl, paoUnitEl, openedEl, expiryEl].forEach((el) => {
        el.addEventListener('change', recalcDue);
        el.addEventListener('input', recalcDue);
      });

      // Manual product photo upload (Canvas compressed)
      root.querySelector('#inv-img-upload')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          imgHintEl.textContent = '正在透過 Canvas 壓縮圖片…';
          const compressed = await compressImageFile(file, { maxWidth: 1024, quality: 0.8 });
          dataUrlEl.value = compressed.dataUrl;
          urlEl.value = '';
          imgHintEl.textContent = `已壓縮為 ${compressed.width}×${compressed.height} JPEG（約 ${compressed.sizeKB} KB）`;
          updatePreviewImage();
          showToast('商品照片已壓縮並載入預覽');
        } catch (err) {
          showToast(err.message || '圖片壓縮失敗', 'danger');
        }
      });

      root.querySelector('#btn-clear-inv-img')?.addEventListener('click', () => {
        dataUrlEl.value = '';
        urlEl.value = '';
        imgHintEl.textContent = '已恢復為分類莫蘭迪預設圖示。';
        updatePreviewImage();
      });

      // Pick web product image (multi-source candidates with auto-recommended selection)
      root.querySelector('#btn-auto-find-img')?.addEventListener('click', () => {
        const q = nameEl.value.trim();
        openWebImagePicker({
          query: q,
          title: '選擇網路圖片',
          onSelect: (url, meta) => {
            dataUrlEl.value = '';
            urlEl.value = url;
            imgHintEl.textContent = `已套用網路圖片${meta?.source ? `（來源：${meta.source}）` : ''}，若無法載入會自動防破圖。`;
            updatePreviewImage();
            showToast(`已套用網路圖片${meta?.source ? `（${meta.source}）` : ''}`);
          }
        });
      });

      // AI Packaging Recognition Handler
      const handleAiPackagingFile = async (file) => {
        if (!file) return;
        try {
          aiStatusEl.innerHTML = `<span class="spinner" style="width:12px;height:12px;vertical-align:middle;margin-right:6px;"></span>正在壓縮照片並呼叫 Gemini 2.5 Flash 分析效期…`;
          const compressed = await compressImageFile(file, { maxWidth: 1024, quality: 0.8 });

          const apiKey = store.getApiKey();
          if (!apiKey) {
            // Still offer helpful feedback & use compressed photo if no image set yet
            if (!dataUrlEl.value && !urlEl.value.trim()) {
              dataUrlEl.value = compressed.dataUrl;
              updatePreviewImage();
            }
            aiStatusEl.textContent = `照片已壓縮（約 ${compressed.sizeKB} KB）。尚未設定 Gemini API Key，請至「設定備份」貼上金鑰即可啟用 AI 自動辨識。`;
            showToast('尚未設定 Gemini API Key，已先幫您保留壓縮預覽照');
            return;
          }

          const result = await analyzePackagingImage(apiKey, compressed.dataUrl);
          const filledFields = [];

          if (result.productName && !nameEl.value.trim()) {
            nameEl.value = result.productName;
            highlightField(nameEl);
            filledFields.push('品名');
          }
          if (result.expiryDate) {
            expiryEl.value = result.expiryDate;
            highlightField(expiryEl);
            filledFields.push(`有效日 ${result.expiryDate}`);
          }
          if (result.suggestedCategory && INVENTORY_CATEGORIES.includes(result.suggestedCategory)) {
            catEl.value = result.suggestedCategory;
            highlightField(catEl);
            updatePreviewImage();
            filledFields.push(`分類「${result.suggestedCategory}」`);
          }

          recalcDue();
          aiStatusEl.textContent = filledFields.length
            ? `AI 辨識完成！已自動填入：${filledFields.join('、')}`
            : 'AI 已分析照片，但未偵測到明確效期標示，請手動確認。';
          showToast(filledFields.length ? `AI 已自動填入：${filledFields.join('、')}` : 'AI 辨識完成，請核對欄位');
        } catch (err) {
          aiStatusEl.textContent = `AI 辨識失敗：${err.message}`;
          showToast(err.message || 'AI 辨識失敗', 'danger');
        }
      };

      root.querySelector('#ai-pack-camera')?.addEventListener('change', (e) => {
        handleAiPackagingFile(e.target.files?.[0]);
      });
      root.querySelector('#ai-pack-album')?.addEventListener('change', (e) => {
        handleAiPackagingFile(e.target.files?.[0]);
      });

      // Form Submit
      root.querySelector('#inventory-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = nameEl.value.trim();
        if (!name) return;

        const saveNow = () => {
          try {
            const reminderDaysRaw = root.querySelector('#inv-reminder-days')?.value;
            store.saveInventory({
              id: existing?.id,
              name,
              category: catEl.value,
              imageUrl: dataUrlEl.value || urlEl.value.trim(),
              stock: Number(root.querySelector('#inv-stock').value) || 0,
              lowStockThreshold: Number(root.querySelector('#inv-threshold').value) || 0,
              paoValue: Number(paoValEl.value) || 12,
              paoUnit: paoUnitEl.value,
              status: statusEl.value,
              openedDate: statusEl.value === 'in_use' ? openedEl.value || todayStr() : '',
              expiryDate: expiryEl.value || '',
              nextDueDate: nextDueEl.value || '',
              reminderDays: reminderDaysRaw === '' ? DEFAULT_REMINDER_DAYS : Number(reminderDaysRaw),
              notes: root.querySelector('#inv-notes').value
            });
            closeModal();
            showToast(isEdit ? `已更新「${name}」` : `已新增「${name}」`);
          } catch (err) {
            showToast(err.message || '儲存失敗', 'danger');
          }
        };

        // Also guard if switching a serum to in_use via edit form
        const wasInUse = existing?.status === 'in_use' && existing?.category === '精華液';
        if (catEl.value === '精華液' && statusEl.value === 'in_use' && !wasInUse) {
          const activeSerums = store.getActiveSerums().filter((s) => s.id !== existing?.id);
          if (activeSerums.length >= SERUM_MAX_ACTIVE) {
            openSerumLimitWarning({
              activeSerums,
              targetItemName: name,
              onProceed: saveNow
            });
            return;
          }
        }

        saveNow();
      });

      updatePreviewImage();
    }
  });
}

/**
 * 拍發票／明細記帳與批量入庫 Modal（同時供首頁與庫存頁呼叫）
 */
export function openReceiptScannerModal() {
  const state = store.getState();

  let receiptDataUrl = '';
  let purchaseDate = todayStr();
  let storeName = '';
  let rows = [
    {
      name: '',
      quantity: 1,
      amount: 0,
      mode: 'new_inventory',
      targetId: '',
      category: '日用品'
    }
  ];

  const autoMatchTarget = (itemName) => {
    const lower = (itemName || '').toLowerCase();
    if (!lower) return { mode: 'new_inventory', targetId: '' };
    const invHit = state.inventory.find(
      (i) => lower.includes(i.name.toLowerCase()) || i.name.toLowerCase().includes(lower)
    );
    if (invHit) return { mode: 'existing_inventory', targetId: invHit.id };
    const schHit = state.schedules.find(
      (s) => lower.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(lower)
    );
    if (schHit) return { mode: 'existing_schedule', targetId: schHit.id };
    return { mode: 'new_inventory', targetId: '' };
  };

  const renderModal = (aiStatusMsg = '拍照或上傳發票／購物明細後，會自動壓縮保存憑證並呼叫 Gemini 2.5 Flash 解析品項與金額；離線時亦可直接手動填寫入庫。', isLoading = false) => {
    const totalSum = rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

    const invOptions = state.inventory
      .map((i) => `<option value="${escapeHtml(i.id)}">${escapeHtml(i.name)}（現有庫存 ${i.stock}）</option>`)
      .join('');
    const schOptions = state.schedules
      .map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`)
      .join('');

    const rowsHtml = rows
      .map((row, idx) => {
        const modeTargetHtml =
          row.mode === 'existing_inventory'
            ? `
              <div class="form-group">
                <label class="form-label">選擇對應現有庫存（自動 +${row.quantity}）</label>
                <select class="form-select" data-row-field="targetId" data-row-idx="${idx}">
                  <option value="">請選擇庫存品項…</option>
                  ${state.inventory
                    .map(
                      (i) => `<option value="${escapeHtml(i.id)}" ${row.targetId === i.id ? 'selected' : ''}>${escapeHtml(i.name)}（庫存 ${i.stock}）</option>`
                    )
                    .join('')}
                </select>
              </div>
            `
            : row.mode === 'existing_schedule'
            ? `
              <div class="form-group">
                <label class="form-label">選擇對應定期事項</label>
                <select class="form-select" data-row-field="targetId" data-row-idx="${idx}">
                  <option value="">請選擇定期事項…</option>
                  ${state.schedules
                    .map(
                      (s) => `<option value="${escapeHtml(s.id)}" ${row.targetId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
                    )
                    .join('')}
                </select>
              </div>
            `
            : `
              <div class="form-group">
                <label class="form-label">新庫存分類</label>
                <select class="form-select" data-row-field="category" data-row-idx="${idx}">
                  ${INVENTORY_CATEGORIES.map(
                    (c) => `<option value="${escapeHtml(c)}" ${row.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
                  ).join('')}
                </select>
              </div>
            `;

        return `
          <div class="receipt-item-card" data-receipt-row="${idx}">
            <div class="receipt-item-head">
              <span>品項 #${idx + 1}</span>
              ${
                rows.length > 1
                  ? `<button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger-text);min-height:28px;" data-del-row="${idx}">移除</button>`
                  : ''
              }
            </div>
            <div class="form-group">
              <label class="form-label">品名</label>
              <input type="text" class="form-input" placeholder="例如：電動牙刷刷頭" value="${escapeHtml(row.name)}" data-row-field="name" data-row-idx="${idx}" />
            </div>
            <div class="form-row-2">
              <div class="form-group">
                <label class="form-label">數量</label>
                <input type="number" class="form-input" min="1" value="${row.quantity}" data-row-field="quantity" data-row-idx="${idx}" />
              </div>
              <div class="form-group">
                <label class="form-label">金額 (NT$)</label>
                <input type="number" class="form-input" min="0" value="${row.amount}" data-row-field="amount" data-row-idx="${idx}" />
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">入庫／記帳方式</label>
              <select class="form-select" data-row-field="mode" data-row-idx="${idx}">
                <option value="existing_inventory" ${row.mode === 'existing_inventory' ? 'selected' : ''}>對應現有庫存項目（自動將庫存 +N）</option>
                <option value="new_inventory" ${row.mode === 'new_inventory' ? 'selected' : ''}>建立為新庫存項目</option>
                <option value="existing_schedule" ${row.mode === 'existing_schedule' ? 'selected' : ''}>對應定期服務花費</option>
              </select>
            </div>
            ${modeTargetHtml}
          </div>
        `;
      })
      .join('');

    const bodyHtml = `
      <!-- Camera / Upload Banner -->
      <div class="ai-banner" id="receipt-upload-zone">
        <div class="ai-banner-head">
          ${ICONS.receipt}
          <span>拍攝台灣電子發票／購物明細</span>
        </div>
        <div class="ai-banner-actions">
          <label class="btn btn-primary btn-sm" style="cursor:pointer;" id="lbl-receipt-camera">
            ${ICONS.camera} 相機拍發票
            <input type="file" id="receipt-camera-input" accept="image/*" capture="environment" class="hidden" />
          </label>
          <label class="btn btn-outline btn-sm" style="cursor:pointer;">
            ${ICONS.image} 從相簿選擇
            <input type="file" id="receipt-album-input" accept="image/*" class="hidden" />
          </label>
          ${
            receiptDataUrl
              ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-zoom-receipt-preview">放大看憑證</button>`
              : ''
          }
        </div>
        ${
          receiptDataUrl
            ? `
              <div style="display:flex;align-items:center;gap:10px;">
                <img src="${escapeHtml(receiptDataUrl)}" alt="發票縮圖預覽" class="timeline-receipt-thumb" id="receipt-preview-img" />
                <div class="form-hint">${isLoading ? `<span class="spinner" style="width:12px;height:12px;vertical-align:middle;margin-right:6px;"></span>` : ''}${escapeHtml(aiStatusMsg)}</div>
              </div>
            `
            : `<div class="form-hint">${isLoading ? `<span class="spinner" style="width:12px;height:12px;vertical-align:middle;margin-right:6px;"></span>` : ''}${escapeHtml(aiStatusMsg)}</div>`
        }
      </div>

      <!-- Receipt Meta -->
      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label" for="rcpt-date">消費日期</label>
          <input type="date" id="rcpt-date" class="form-input" value="${escapeHtml(purchaseDate)}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="rcpt-store">店家名稱</label>
          <input type="text" id="rcpt-store" class="form-input" placeholder="例如：屈臣氏、康是美" value="${escapeHtml(storeName)}" />
        </div>
      </div>

      <!-- Confirmation List Header -->
      <div class="section-head" style="margin-bottom:0;">
        <h3 class="section-title" style="font-size:0.88rem;">發票辨識確認清單</h3>
        <span class="badge badge-sage" id="rcpt-total-badge">合計 ${formatCurrency(totalSum)}</span>
      </div>

      <div id="receipt-rows-container" style="display:flex;flex-direction:column;gap:10px;">
        ${rowsHtml}
      </div>

      <button type="button" class="btn btn-outline btn-sm btn-block" id="btn-add-receipt-row">
        ${ICONS.plus} 新增一列品項
      </button>
    `;

    const footerHtml = `
      <button type="button" class="btn btn-outline" style="flex:1;" id="btn-rcpt-cancel">取消</button>
      <button type="button" class="btn btn-primary" style="flex:2;" id="btn-rcpt-commit" ${isLoading ? 'disabled' : ''}>
        ${ICONS.check} 確認入庫並記帳
      </button>
    `;

    openSheet({
      title: '拍發票／明細記帳與批量入庫',
      bodyHtml,
      footerHtml,
      onMount(root) {
        root.querySelector('#btn-rcpt-cancel')?.addEventListener('click', closeModal);

        root.querySelector('#rcpt-date')?.addEventListener('change', (e) => {
          purchaseDate = e.target.value;
        });
        root.querySelector('#rcpt-store')?.addEventListener('input', (e) => {
          storeName = e.target.value;
        });

        const handleReceiptFile = async (file) => {
          if (!file) return;
          try {
            renderModal('正在壓縮發票照片（≤1024px, JPEG 0.8）…', true);
            const compressed = await compressImageFile(file, { maxWidth: 1024, quality: 0.8 });
            receiptDataUrl = compressed.dataUrl;

            const apiKey = store.getApiKey();
            if (!apiKey) {
              renderModal(
                `發票縮圖已壓縮保存（約 ${compressed.sizeKB} KB）。尚未設定 Gemini API Key，請直接在下方手動核對或填入品項金額即可完成入庫記帳。`,
                false
              );
              showToast('發票已壓縮保存，可手動填寫品項入庫');
              return;
            }

            renderModal(`發票已壓縮（約 ${compressed.sizeKB} KB），正在透過 Gemini 2.5 Flash 辨識明細…`, true);
            const parsed = await analyzeReceiptImage(apiKey, receiptDataUrl);
            if (parsed.purchaseDate) purchaseDate = parsed.purchaseDate;
            if (parsed.storeName) storeName = parsed.storeName;
            if (parsed.items.length > 0) {
              rows = parsed.items.map((it) => {
                const match = autoMatchTarget(it.name);
                return {
                  name: it.name,
                  quantity: it.quantity,
                  amount: it.amount,
                  mode: match.mode,
                  targetId: match.targetId,
                  category: '日用品'
                };
              });
            }
            renderModal(`AI 解析完成！共擷取 ${parsed.items.length} 項品名，請核對後點擊「確認入庫並記帳」。`, false);
            showToast(`已解析出 ${parsed.items.length} 筆發票品項`);
          } catch (err) {
            renderModal(`AI 解析未成功（${err.message}），發票縮圖已保留，您仍可手動填寫品項入庫。`, false);
            showToast(err.message || '發票解析失敗', 'danger');
          }
        };

        root.querySelector('#receipt-camera-input')?.addEventListener('change', (e) => {
          handleReceiptFile(e.target.files?.[0]);
        });
        root.querySelector('#receipt-album-input')?.addEventListener('change', (e) => {
          handleReceiptFile(e.target.files?.[0]);
        });

        root.querySelector('#btn-zoom-receipt-preview')?.addEventListener('click', () => {
          if (receiptDataUrl) openLightbox(receiptDataUrl, '發票憑證縮圖預覽');
        });
        root.querySelector('#receipt-preview-img')?.addEventListener('click', () => {
          if (receiptDataUrl) openLightbox(receiptDataUrl, '發票憑證縮圖預覽');
        });

        // Row field updates
        const updateTotalBadge = () => {
          const sum = rows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);
          const badge = root.querySelector('#rcpt-total-badge');
          if (badge) badge.textContent = `合計 ${formatCurrency(sum)}`;
        };

        root.querySelectorAll('[data-row-field]').forEach((el) => {
          const idx = Number(el.dataset.rowIdx);
          const field = el.dataset.rowField;
          const evtName = el.tagName === 'SELECT' ? 'change' : 'input';
          el.addEventListener(evtName, (e) => {
            if (!rows[idx]) return;
            const val = e.target.value;
            if (field === 'quantity' || field === 'amount') {
              rows[idx][field] = Number(val) || 0;
              updateTotalBadge();
            } else if (field === 'mode') {
              rows[idx].mode = val;
              rows[idx].targetId = '';
              renderModal(aiStatusMsg, false);
            } else {
              rows[idx][field] = val;
            }
          });
        });

        root.querySelectorAll('[data-del-row]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.delRow);
            rows.splice(idx, 1);
            renderModal(aiStatusMsg, false);
          });
        });

        root.querySelector('#btn-add-receipt-row')?.addEventListener('click', () => {
          rows.push({
            name: '',
            quantity: 1,
            amount: 0,
            mode: 'new_inventory',
            targetId: '',
            category: '日用品'
          });
          renderModal(aiStatusMsg, false);
        });

        // Commit batch
        root.querySelector('#btn-rcpt-commit')?.addEventListener('click', () => {
          const validRows = rows.filter((r) => r.name.trim());
          if (!validRows.length) {
            showToast('請至少填寫一筆有效的商品品名', 'danger');
            return;
          }
          try {
            const res = store.commitReceiptBatch({
              purchaseDate,
              storeName,
              receiptImage: receiptDataUrl,
              rows: validRows
            });
            closeModal();
            showToast(`發票入庫完成！更新 ${res.updatedCount} 項、新建 ${res.createdCount} 項`);
          } catch (err) {
            showToast(err.message || '發票入庫失敗', 'danger');
          }
        });
      }
    });
  };

  renderModal();
}
