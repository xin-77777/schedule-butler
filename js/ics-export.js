/**
 * RFC 5545 .ics 單筆提醒事件產生與下載器
 */

import { addDaysOffset, formatPeriodLabel } from './date-utils.js';

function escapeIcsText(text = '') {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function toIcsDate(dateStr) {
  return (dateStr || '').replace(/-/g, '');
}

function toUtcTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`
  );
}

/**
 * 將定期事項的下次預計日匯出為單一 .ics 行事曆提醒檔並下載
 */
export function downloadScheduleIcs(schedule) {
  if (!schedule || !schedule.nextDueDate) {
    throw new Error('此項目尚未設定下次預計日期');
  }

  const startDate = toIcsDate(schedule.nextDueDate);
  const endDate = toIcsDate(addDaysOffset(1, schedule.nextDueDate));
  const uid = `${schedule.id || 'schedule'}-${startDate}@schedule-butler.local`;
  const summary = `【日程管家】${schedule.name}`;
  const descParts = [
    `分類：${schedule.category || '一般'}`,
    `週期：${formatPeriodLabel(schedule.intervalValue, schedule.intervalUnit)}`,
    schedule.lastCompletedDate ? `上次完成日：${schedule.lastCompletedDate}` : '',
    schedule.notes ? `備註：${schedule.notes}` : ''
  ].filter(Boolean);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Schedule Butler//v1.2.0//ZH-TW',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toUtcTimestamp()}`,
    `DTSTART;VALUE=DATE:${startDate}`,
    `DTEND;VALUE=DATE:${endDate}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`提醒：明天預定「${schedule.name}」`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR'
  ];

  const safeFileName = (schedule.name || 'reminder').replace(/[\\/:*?"<>|]/g, '_');
  triggerIcsDownload(lines, `日程管家-${safeFileName}-${schedule.nextDueDate}.ics`);
}

function triggerIcsDownload(lines, fileName) {
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildInventoryVEvent(item, dueDate, reminderDays) {
  const startDate = toIcsDate(dueDate);
  const endDate = toIcsDate(addDaysOffset(1, dueDate));
  const uid = `${item.id || 'inv'}-${startDate}@schedule-butler.local`;
  const statusLabel = item.status === 'in_use' ? '開封效期／更換日' : '有效日期（EXP）';
  const summary = `【日程管家・到期提醒】${item.name}`;
  const descParts = [
    `分類：${item.category || '其他'}`,
    `提醒依據：${statusLabel}（${dueDate}）`,
    `目前未拆封庫存：${item.stock ?? 0}`,
    item.openedDate ? `開封日：${item.openedDate}` : '',
    item.notes ? `備註：${item.notes}` : ''
  ].filter(Boolean);
  const days = Math.max(0, Math.round(Number(reminderDays) || 0));
  const trigger = days > 0 ? `-P${days}D` : '-PT15H';
  const alarmDesc =
    days > 0
      ? `提醒：「${item.name}」將於 ${days} 天後到期（${dueDate}）`
      : `提醒：「${item.name}」於今日到期（${dueDate}）`;

  return [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toUtcTimestamp()}`,
    `DTSTART;VALUE=DATE:${startDate}`,
    `DTEND;VALUE=DATE:${endDate}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
    'BEGIN:VALARM',
    `TRIGGER:${trigger}`,
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(alarmDesc)}`,
    'END:VALARM',
    'END:VEVENT'
  ];
}

/**
 * 將單筆庫存項目的到期／更換日匯出為 .ics 行事曆提醒檔
 */
export function downloadInventoryIcs(item, reminderInfo = null) {
  const dueDate = reminderInfo?.dueDate || (item?.status === 'in_use' ? item?.nextDueDate : item?.expiryDate);
  if (!item || !dueDate) {
    throw new Error('此商品尚未設定有效日期或開封效期');
  }
  const reminderDays = reminderInfo?.reminderDays ?? item.reminderDays ?? 7;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Schedule Butler//v1.2.0//ZH-TW',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...buildInventoryVEvent(item, dueDate, reminderDays),
    'END:VCALENDAR'
  ];
  const safeFileName = (item.name || 'inventory').replace(/[\\/:*?"<>|]/g, '_');
  triggerIcsDownload(lines, `日程管家-庫存提醒-${safeFileName}-${dueDate}.ics`);
}

/**
 * 一次匯出多筆庫存到期提醒為單一 .ics 檔
 * @param {Array<{ item: object, reminder: { dueDate: string, reminderDays: number } }>} entries
 */
export function downloadInventoryRemindersIcs(entries = []) {
  const valid = entries.filter((e) => e?.item && e?.reminder?.dueDate);
  if (!valid.length) {
    throw new Error('目前沒有可匯出的庫存到期提醒');
  }
  const events = valid.flatMap(({ item, reminder }) =>
    buildInventoryVEvent(item, reminder.dueDate, reminder.reminderDays)
  );
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Schedule Butler//v1.2.0//ZH-TW',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events,
    'END:VCALENDAR'
  ];
  triggerIcsDownload(lines, `日程管家-日用庫存到期提醒-${valid.length}筆.ics`);
}

