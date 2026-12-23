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

  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeFileName = (schedule.name || 'reminder').replace(/[\\/:*?"<>|]/g, '_');
  a.href = url;
  a.download = `日程管家-${safeFileName}-${schedule.nextDueDate}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
