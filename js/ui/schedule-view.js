/**
 * 【分頁 2】定期行事曆（週期任務 ＋ 歷史時間軸 ＋ .ics 匯出）
 */

import { store, SCHEDULE_CATEGORIES } from '../store.js';
import {
  todayStr,
  addPeriod,
  diffDays,
  formatDueLabel,
  formatPeriodLabel
} from '../date-utils.js';
import { escapeHtml } from '../image-utils.js';
import { downloadScheduleIcs } from '../ics-export.js';
import { ICONS } from './icons.js';
import {
  showToast,
  openSheet,
  closeModal,
  openConfirmDialog,
  openHistoryTimelineDrawer
} from './modal.js';

let activeCategory = '全部';

export function renderScheduleView(container) {
  const state = store.getState();
  const categories = ['全部', ...SCHEDULE_CATEGORIES];

  const list = state.schedules
    .filter((s) => activeCategory === '全部' || s.category === activeCategory)
    .sort((a, b) => {
      const da = diffDays(a.nextDueDate) ?? 9999;
      const db = diffDays(b.nextDueDate) ?? 9999;
      return da - db;
    });

  container.innerHTML = `
    <div class="view-enter" style="display:flex;flex-direction:column;gap:14px;">
      <div class="toolbar-row">
        <div>
          <span class="badge badge-sage">共 ${state.schedules.length} 項定期事項</span>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="btn-add-schedule">
          ${ICONS.plus} 新增定期事項
        </button>
      </div>

      <div class="chip-scroll" role="tablist" aria-label="定期事項分類篩選">
        ${categories
          .map(
            (cat) => `
              <button
                type="button"
                class="filter-chip ${activeCategory === cat ? 'active' : ''}"
                data-sch-cat="${escapeHtml(cat)}"
              >${escapeHtml(cat)}</button>
            `
          )
          .join('')}
      </div>

      ${
        list.length
          ? `
            <div class="item-stack">
              ${list
                .map((sch) => {
                  const days = diffDays(sch.nextDueDate);
                  let light = 'green';
                  let badgeCls = 'badge-success';
                  if (days !== null && days < 0) {
                    light = 'red';
                    badgeCls = 'badge-danger';
                  } else if (days !== null && days <= 7) {
                    light = 'yellow';
                    badgeCls = 'badge-warning';
                  }
                  const hisCount = store.getHistoryForTarget('schedule', sch.id).length;

                  return `
                    <article class="schedule-card" data-sch-id="${escapeHtml(sch.id)}">
                      <div class="schedule-top">
                        <div>
                          <div class="schedule-title">
                            <span class="status-light ${light}"></span>
                            <span>${escapeHtml(sch.name)}</span>
                          </div>
                          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">
                            <span class="badge badge-neutral">${escapeHtml(sch.category)}</span>
                            <span class="badge badge-sage">${escapeHtml(formatPeriodLabel(sch.intervalValue, sch.intervalUnit))}</span>
                          </div>
                        </div>
                        <span class="badge ${badgeCls}">${escapeHtml(formatDueLabel(days))}</span>
                      </div>

                      <div class="schedule-dates">
                        <div>
                          <div class="date-cell-label">上次完成日</div>
                          <div class="date-cell-val">${escapeHtml(sch.lastCompletedDate || '未記錄')}</div>
                        </div>
                        <div>
                          <div class="date-cell-label">下次預計日</div>
                          <div class="date-cell-val">${escapeHtml(sch.nextDueDate || '未設定')}</div>
                        </div>
                      </div>

                      ${sch.notes ? `<p class="card-notes">${escapeHtml(sch.notes)}</p>` : ''}

                      <div class="card-actions">
                        <button type="button" class="btn btn-primary btn-sm" data-sch-complete="${escapeHtml(sch.id)}">
                          ${ICONS.check} 完成
                        </button>
                        <button type="button" class="btn btn-secondary btn-sm" data-sch-ics="${escapeHtml(sch.id)}">
                          ${ICONS.calendarPlus} 加入行事曆 (.ics)
                        </button>
                        <button type="button" class="btn btn-outline btn-sm" data-sch-history="${escapeHtml(sch.id)}">
                          ${ICONS.history} 歷史 (${hisCount})
                        </button>
                        <button type="button" class="btn btn-ghost btn-sm" data-sch-edit="${escapeHtml(sch.id)}" aria-label="編輯">
                          ${ICONS.edit}
                        </button>
                        <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger-text);" data-sch-del="${escapeHtml(sch.id)}" aria-label="刪除">
                          ${ICONS.trash}
                        </button>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>
          `
          : `
            <div class="empty-state">
              <strong>此分類尚無定期事項</strong>
              點擊右上角「新增定期事項」建立您的週期提醒。
            </div>
          `
      }
    </div>
  `;

  // Category filter
  container.querySelectorAll('[data-sch-cat]').forEach((chip) => {
    chip.addEventListener('click', () => {
      activeCategory = chip.dataset.schCat;
      renderScheduleView(container);
    });
  });

  // Add new schedule
  container.querySelector('#btn-add-schedule')?.addEventListener('click', () => {
    openScheduleFormSheet(null);
  });

  // Complete schedule quick action
  container.querySelectorAll('[data-sch-complete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const updated = store.completeSchedule(btn.dataset.schComplete);
      if (updated) {
        showToast(`已完成「${updated.name}」，下次預計：${updated.nextDueDate}`);
      }
    });
  });

  // Export .ics calendar reminder
  container.querySelectorAll('[data-sch-ics]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sch = state.schedules.find((s) => s.id === btn.dataset.schIcs);
      if (!sch) return;
      try {
        downloadScheduleIcs(sch);
        showToast(`已下載「${sch.name}」行事曆提醒檔（.ics）`);
      } catch (err) {
        showToast(err.message || '匯出失敗', 'danger');
      }
    });
  });

  // Open history timeline drawer
  container.querySelectorAll('[data-sch-history]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sch = state.schedules.find((s) => s.id === btn.dataset.schHistory);
      if (!sch) return;
      openHistoryTimelineDrawer({
        targetType: 'schedule',
        targetId: sch.id,
        targetName: sch.name
      });
    });
  });

  // Edit schedule
  container.querySelectorAll('[data-sch-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sch = state.schedules.find((s) => s.id === btn.dataset.schEdit);
      if (sch) openScheduleFormSheet(sch);
    });
  });

  // Delete schedule
  container.querySelectorAll('[data-sch-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sch = state.schedules.find((s) => s.id === btn.dataset.schDel);
      if (!sch) return;
      openConfirmDialog({
        title: '刪除定期事項',
        messageHtml: `<p>確定要刪除「<strong>${escapeHtml(sch.name)}</strong>」嗎？（既有消費歷史金額仍會保留在統計中）</p>`,
        confirmText: '確定刪除',
        confirmVariant: 'btn-danger',
        onConfirm() {
          store.deleteSchedule(sch.id);
          showToast(`已刪除「${sch.name}」`);
        }
      });
    });
  });
}

function openScheduleFormSheet(existing) {
  const isEdit = Boolean(existing);
  const initLast = existing?.lastCompletedDate || todayStr();
  const initVal = existing?.intervalValue || 6;
  const initUnit = existing?.intervalUnit || 'month';
  const initNext = existing?.nextDueDate || addPeriod(initLast, initVal, initUnit);

  const bodyHtml = `
    <form id="schedule-form" style="display:flex;flex-direction:column;gap:12px;">
      <div class="form-group">
        <label class="form-label" for="sch-name">事項名稱 *</label>
        <input type="text" id="sch-name" class="form-input" placeholder="例如：洗牙、剪頭髮、更換冷氣濾網" value="${escapeHtml(existing?.name || '')}" required />
      </div>

      <div class="form-group">
        <label class="form-label" for="sch-category">分類</label>
        <select id="sch-category" class="form-select">
          ${SCHEDULE_CATEGORIES.map(
            (c) => `<option value="${escapeHtml(c)}" ${existing?.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
          ).join('')}
        </select>
      </div>

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label" for="sch-interval-val">週期數值 *</label>
          <input type="number" id="sch-interval-val" class="form-input" min="1" max="999" value="${initVal}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="sch-interval-unit">週期單位</label>
          <select id="sch-interval-unit" class="form-select">
            <option value="day" ${initUnit === 'day' ? 'selected' : ''}>天</option>
            <option value="week" ${initUnit === 'week' ? 'selected' : ''}>週</option>
            <option value="month" ${initUnit === 'month' ? 'selected' : ''}>月</option>
          </select>
        </div>
      </div>

      <div class="form-row-2">
        <div class="form-group">
          <label class="form-label" for="sch-last-date">上次完成日</label>
          <input type="date" id="sch-last-date" class="form-input" value="${escapeHtml(initLast)}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="sch-next-date">下次預計日</label>
          <input type="date" id="sch-next-date" class="form-input" value="${escapeHtml(initNext)}" required />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" for="sch-notes">備註</label>
        <textarea id="sch-notes" class="form-textarea" placeholder="診所名稱、注意事項或習慣偏好…">${escapeHtml(existing?.notes || '')}</textarea>
      </div>
    </form>
  `;

  const footerHtml = `
    <button type="button" class="btn btn-outline" style="flex:1;" id="btn-sch-cancel">取消</button>
    <button type="submit" form="schedule-form" class="btn btn-primary" style="flex:2;" id="btn-sch-submit">
      ${ICONS.check} ${isEdit ? '儲存變更' : '新增事項'}
    </button>
  `;

  openSheet({
    title: isEdit ? '編輯定期事項' : '新增定期事項',
    bodyHtml,
    footerHtml,
    onMount(root) {
      root.querySelector('#btn-sch-cancel')?.addEventListener('click', closeModal);

      const valEl = root.querySelector('#sch-interval-val');
      const unitEl = root.querySelector('#sch-interval-unit');
      const lastEl = root.querySelector('#sch-last-date');
      const nextEl = root.querySelector('#sch-next-date');

      const recalc = () => {
        const calc = addPeriod(lastEl.value, Number(valEl.value), unitEl.value);
        if (calc) nextEl.value = calc;
      };

      valEl.addEventListener('input', recalc);
      unitEl.addEventListener('change', recalc);
      lastEl.addEventListener('change', recalc);

      root.querySelector('#schedule-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = root.querySelector('#sch-name').value.trim();
        if (!name) return;

        store.saveSchedule({
          id: existing?.id,
          name,
          category: root.querySelector('#sch-category').value,
          intervalValue: Number(valEl.value) || 1,
          intervalUnit: unitEl.value,
          lastCompletedDate: lastEl.value,
          nextDueDate: nextEl.value,
          notes: root.querySelector('#sch-notes').value
        });
        closeModal();
        showToast(isEdit ? `已更新「${name}」` : `已新增定期事項「${name}」`);
      });
    }
  });
}
