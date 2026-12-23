/**
 * 【分頁 1】首頁總覽（儀表板）
 * - 已過期（紅燈）、7天內即將到期（黃燈）、低庫存補貨警示卡片
 * - 精華液服役中狀態列（使用中 N / 2 瓶）
 * - 本月／年度生活維護總花費統計卡片
 * - 拍發票／明細記帳快捷入口
 * - 每張待辦／庫存卡片一鍵「完成 / 更換」快捷操作
 */

import { store, SERUM_MAX_ACTIVE } from '../store.js';
import {
  diffDays,
  formatDueLabel,
  formatCurrency,
  calculateSpending,
  formatTodayChinese
} from '../date-utils.js';
import { escapeHtml } from '../image-utils.js';
import { ICONS } from './icons.js';
import { showToast, openSheet, openLightbox } from './modal.js';

export function renderDashboardView(container, { onOpenReceiptScanner, onNavigateTab }) {
  const state = store.getState();
  const activeSerums = store.getActiveSerums();
  const spending = calculateSpending(state.history);

  // Collect due items across schedules and active inventory items
  const overdueItems = [];
  const soonItems = [];

  for (const sch of state.schedules) {
    const days = diffDays(sch.nextDueDate);
    if (days === null) continue;
    const entry = {
      type: 'schedule',
      id: sch.id,
      name: sch.name,
      category: sch.category,
      dueDate: sch.nextDueDate,
      days,
      subLabel: `定期事項・${sch.nextDueDate}`
    };
    if (days < 0) overdueItems.push(entry);
    else if (days <= 7) soonItems.push(entry);
  }

  for (const inv of state.inventory) {
    if (!inv.nextDueDate) continue;
    // Unopened items only alert if EXP is already expired or within 7 days
    if (inv.status !== 'in_use' && !inv.expiryDate) continue;
    const days = diffDays(inv.nextDueDate);
    if (days === null) continue;
    const entry = {
      type: 'inventory',
      id: inv.id,
      name: inv.name,
      category: inv.category,
      dueDate: inv.nextDueDate,
      days,
      stock: inv.stock,
      subLabel: `${inv.category}・庫存 ${inv.stock}・${inv.nextDueDate}`
    };
    if (days < 0) overdueItems.push(entry);
    else if (days <= 7) soonItems.push(entry);
  }

  overdueItems.sort((a, b) => a.days - b.days);
  soonItems.sort((a, b) => a.days - b.days);

  const lowStockItems = state.inventory
    .filter((inv) => Number(inv.stock) <= Number(inv.lowStockThreshold))
    .sort((a, b) => a.stock - b.stock);

  // Build Serum Slots (show at least 2 slots, or more if user forced open >2)
  const slotCount = Math.max(SERUM_MAX_ACTIVE, activeSerums.length);
  const serumSlotsHtml = Array.from({ length: slotCount }, (_, idx) => {
    const serum = activeSerums[idx];
    if (serum) {
      const over = idx >= SERUM_MAX_ACTIVE;
      return `
        <div class="serum-slot ${over ? 'overlimit' : ''}" title="${escapeHtml(serum.name)}">
          <span class="serum-slot-num">${idx + 1}</span>
          <span class="serum-slot-name">${escapeHtml(serum.name)}</span>
        </div>
      `;
    }
    return `
      <div class="serum-slot empty">
        <span class="serum-slot-num">${idx + 1}</span>
        <span class="serum-slot-name">空閒槽位（可開封）</span>
      </div>
    `;
  }).join('');

  const serumBadgeClass =
    activeSerums.length > SERUM_MAX_ACTIVE
      ? 'badge-warning'
      : activeSerums.length === SERUM_MAX_ACTIVE
      ? 'badge-sage'
      : 'badge-success';

  const renderAlertCard = (item, lightClass, badgeClass) => `
    <article class="alert-card" data-alert-type="${item.type}" data-alert-id="${escapeHtml(item.id)}">
      <div class="alert-card-main">
        <div class="alert-card-title">
          <span class="status-light ${lightClass}"></span>
          <span>${escapeHtml(item.name)}</span>
        </div>
        <div class="alert-card-meta">
          <span class="badge ${badgeClass}">${escapeHtml(formatDueLabel(item.days))}</span>
          <span>${escapeHtml(item.subLabel)}</span>
        </div>
      </div>
      <div class="alert-card-actions">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          data-quick-complete="${escapeHtml(item.id)}"
          data-quick-type="${item.type}"
        >
          ${ICONS.check} 完成 / 更換
        </button>
      </div>
    </article>
  `;

  container.innerHTML = `
    <div class="view-enter" style="display:flex;flex-direction:column;gap:16px;">
      <!-- Date Greeting + Receipt Scanner Quick Entry -->
      <section aria-label="快速記帳入口">
        <div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:8px;font-weight:600;">
          ${escapeHtml(formatTodayChinese())}
        </div>
        <button type="button" class="receipt-cta-btn" id="btn-dashboard-receipt">
          <div class="receipt-cta-left">
            <span class="receipt-cta-icon">${ICONS.receipt}</span>
            <div>
              <div class="receipt-cta-title">拍發票／明細記帳</div>
              <div class="receipt-cta-desc">AI 自動辨識品項金額、批量入庫並保存發票縮圖</div>
            </div>
          </div>
          <span style="display:inline-flex;opacity:0.9;">${ICONS.chevronRight}</span>
        </button>
      </section>

      <!-- Serum Active Status Bar -->
      <section class="serum-card" id="dashboard-serum-bar" aria-label="精華液服役中狀態">
        <div class="serum-card-top">
          <div class="serum-title-group">
            <span class="serum-icon-wrap">${ICONS.droplet}</span>
            <span>精華液服役中狀態</span>
          </div>
          <span class="badge ${serumBadgeClass}" id="serum-active-badge">
            使用中 ${activeSerums.length} / ${SERUM_MAX_ACTIVE} 瓶
          </span>
        </div>
        <div class="serum-slots">
          ${serumSlotsHtml}
        </div>
      </section>

      <!-- Monthly / Yearly Spending Statistics Card -->
      <section class="spending-card" id="dashboard-spending-card" aria-label="本月與年度生活維護總花費">
        <div class="section-head" style="margin-bottom:0;">
          <h2 class="section-title">生活維護總花費</h2>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-view-recent-spending">
            近期明細 ${ICONS.chevronRight}
          </button>
        </div>
        <div class="spending-grid">
          <div class="spending-box">
            <div class="spending-label">本月花費（${spending.curMonth} 月）</div>
            <div class="spending-amount" id="spending-month-total">${formatCurrency(spending.monthTotal)}</div>
            <div class="spending-sub">定期 ${formatCurrency(spending.monthSchedule)}・日用 ${formatCurrency(spending.monthInventory)}</div>
          </div>
          <div class="spending-box">
            <div class="spending-label">年度花費（${spending.curYear} 年）</div>
            <div class="spending-amount" id="spending-year-total">${formatCurrency(spending.yearTotal)}</div>
            <div class="spending-sub">定期 ${formatCurrency(spending.yearSchedule)}・日用 ${formatCurrency(spending.yearInventory)}</div>
          </div>
        </div>
      </section>

      <!-- Overdue Alerts (Red Light) -->
      <section aria-label="已過期項目">
        <div class="section-head">
          <h2 class="section-title">
            <span class="status-light red"></span>
            已過期提醒
          </h2>
          <span class="section-count danger">${overdueItems.length}</span>
        </div>
        ${
          overdueItems.length
            ? `<div class="alert-list">${overdueItems.map((it) => renderAlertCard(it, 'red', 'badge-danger')).join('')}</div>`
            : `<div class="empty-state"><strong>太棒了！目前沒有過期項目</strong>所有定期事項與效期都在掌控之中。</div>`
        }
      </section>

      <!-- Upcoming 7 Days Alerts (Yellow Light) -->
      <section aria-label="7天內即將到期項目">
        <div class="section-head">
          <h2 class="section-title">
            <span class="status-light yellow"></span>
            7 天內即將到期
          </h2>
          <span class="section-count warning">${soonItems.length}</span>
        </div>
        ${
          soonItems.length
            ? `<div class="alert-list">${soonItems.map((it) => renderAlertCard(it, 'yellow', 'badge-warning')).join('')}</div>`
            : `<div class="empty-state">未來 7 天內暫無到期項目</div>`
        }
      </section>

      <!-- Low Stock Restock Alerts -->
      <section aria-label="低庫存補貨警示">
        <div class="section-head">
          <h2 class="section-title">
            <span class="status-light blue"></span>
            低庫存補貨警示
          </h2>
          <span class="section-count info">${lowStockItems.length}</span>
        </div>
        ${
          lowStockItems.length
            ? `
              <div class="alert-list">
                ${lowStockItems
                  .map(
                    (inv) => `
                      <article class="alert-card" data-lowstock-id="${escapeHtml(inv.id)}">
                        <div class="alert-card-main">
                          <div class="alert-card-title">
                            <span class="status-light blue"></span>
                            <span>${escapeHtml(inv.name)}</span>
                          </div>
                          <div class="alert-card-meta">
                            <span class="badge badge-info">庫存 ${inv.stock}（門檻 ${inv.lowStockThreshold}）</span>
                            <span>${escapeHtml(inv.category)}・${inv.status === 'in_use' ? '使用中' : '未拆封'}</span>
                          </div>
                        </div>
                        <div class="alert-card-actions">
                          <button type="button" class="btn btn-secondary btn-sm" data-quick-restock="${escapeHtml(inv.id)}">
                            +1
                          </button>
                          <button type="button" class="btn btn-primary btn-sm" data-quick-complete="${escapeHtml(inv.id)}" data-quick-type="inventory">
                            更換
                          </button>
                        </div>
                      </article>
                    `
                  )
                  .join('')}
              </div>
            `
            : `<div class="empty-state">所有日用品與保養品庫存皆充足</div>`
        }
      </section>
    </div>
  `;

  // Bind receipt scanner quick button
  container.querySelector('#btn-dashboard-receipt')?.addEventListener('click', () => {
    if (typeof onOpenReceiptScanner === 'function') onOpenReceiptScanner();
  });

  // Bind quick "完成 / 更換" buttons
  container.querySelectorAll('[data-quick-complete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.quickComplete;
      const type = btn.dataset.quickType;
      if (type === 'schedule') {
        const updated = store.completeSchedule(id);
        if (updated) {
          showToast(`已完成「${updated.name}」，下次預計：${updated.nextDueDate}`);
        }
      } else {
        const updated = store.replaceInventoryItem(id, { openNewOne: true });
        if (updated) {
          showToast(`已更換「${updated.name}」，剩餘未拆封庫存：${updated.stock}`);
        }
      }
    });
  });

  // Bind quick restock +1 on low stock alerts
  container.querySelectorAll('[data-quick-restock]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.quickRestock;
      const updated = store.restockInventory(id, 1);
      if (updated) {
        showToast(`「${updated.name}」補貨 +1（目前庫存 ${updated.stock}）`);
      }
    });
  });

  // Bind serum card tap -> jump to inventory filtered to serums
  container.querySelector('#dashboard-serum-bar')?.addEventListener('click', () => {
    if (typeof onNavigateTab === 'function') onNavigateTab('inventory');
  });

  // Bind recent spending sheet
  container.querySelector('#btn-view-recent-spending')?.addEventListener('click', () => {
    const paidRecords = state.history
      .filter((h) => Number(h.amount) > 0)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, 30);

    const bodyHtml = paidRecords.length
      ? `
        <div class="timeline">
          ${paidRecords
            .map(
              (rec) => `
                <div class="timeline-item">
                  <span class="timeline-dot"></span>
                  <div class="timeline-head">
                    <div>
                      <div class="timeline-date">${escapeHtml(rec.date)}・${escapeHtml(rec.targetName)}</div>
                      <span class="badge badge-neutral" style="margin-top:4px;">
                        ${rec.targetType === 'schedule' ? '定期服務' : '日用／保養補貨'}
                      </span>
                    </div>
                    <span class="timeline-amount">${formatCurrency(rec.amount)}</span>
                  </div>
                  <div class="timeline-body">
                    ${rec.storeName ? `<div>店家：${escapeHtml(rec.storeName)}</div>` : ''}
                    ${rec.notes ? `<div>${escapeHtml(rec.notes)}</div>` : ''}
                    ${
                      rec.receiptImage
                        ? `<img src="${escapeHtml(rec.receiptImage)}" alt="發票縮圖" class="timeline-receipt-thumb" data-recent-zoom="${escapeHtml(rec.id)}" />`
                        : ''
                    }
                  </div>
                </div>
              `
            )
            .join('')}
        </div>
      `
      : `<div class="empty-state">尚無含金額的消費紀錄</div>`;

    openSheet({
      title: '近期生活維護花費明細',
      bodyHtml,
      onMount(root) {
        root.querySelectorAll('[data-recent-zoom]').forEach((img) => {
          img.addEventListener('click', () => {
            const rec = paidRecords.find((r) => r.id === img.dataset.recentZoom);
            if (rec?.receiptImage) openLightbox(rec.receiptImage, `${rec.date} ${rec.targetName}`);
          });
        });
      }
    });
  });
}
