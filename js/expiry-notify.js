/**
 * 日用庫存到期提醒通知模組（瀏覽器 / PWA 本機通知，每日最多推播一次）
 */

import { store, NOTIFY_LAST_STORAGE } from './store.js';
import { todayStr, formatDueLabel } from './date-utils.js';

export function isNotificationSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission() {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

async function dispatchSystemNotification(title, body) {
  const options = {
    body,
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: 'schedule-butler-expiry-daily'
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // fallback to window.Notification
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

/**
 * 請求系統通知權限並開啟每日提醒開關
 * @returns {Promise<{ ok: boolean, reason?: string }>}
 */
export async function enableExpiryNotifications() {
  if (!isNotificationSupported()) {
    return { ok: false, reason: '此瀏覽器不支援系統通知，仍可使用頁面提醒卡片與 .ics 行事曆匯出' };
  }
  let perm = Notification.permission;
  if (perm === 'default') {
    try {
      perm = await Notification.requestPermission();
    } catch {
      return { ok: false, reason: '無法請求通知權限' };
    }
  }
  if (perm !== 'granted') {
    store.setNotifyEnabled(false);
    return { ok: false, reason: '通知權限已被封鎖，請至瀏覽器網站設定開啟通知' };
  }
  store.setNotifyEnabled(true);
  return { ok: true };
}

/**
 * 發送一則立即測試／現況通知
 */
export async function sendTestExpiryNotification() {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }
  const alerts = store.getExpiryReminders();
  if (!alerts.length) {
    return dispatchSystemNotification(
      '日程管家・到期提醒已啟用',
      '目前所有日用與保養品都在效期內，有項目即將到期時會提醒您。'
    );
  }
  const preview = alerts
    .slice(0, 3)
    .map(({ item, reminder }) => `${item.name}（${formatDueLabel(reminder.days)}）`)
    .join('、');
  const more = alerts.length > 3 ? ` 等共 ${alerts.length} 項` : '';
  return dispatchSystemNotification(`日程管家・${alerts.length} 項庫存到期提醒`, `${preview}${more}`);
}

/**
 * 啟動或回到前景時檢查庫存到期提醒（若已開啟通知且今日尚未推播）
 */
export async function checkAndNotify() {
  if (!store.getNotifyEnabled()) return false;
  if (!isNotificationSupported() || Notification.permission !== 'granted') return false;

  const today = todayStr();
  if (localStorage.getItem(NOTIFY_LAST_STORAGE) === today) return false;

  const alerts = store.getExpiryReminders();
  if (!alerts.length) return false;

  const expiredCount = alerts.filter((a) => a.reminder.level === 'expired').length;
  const soonCount = alerts.length - expiredCount;
  const parts = [];
  if (expiredCount) parts.push(`${expiredCount} 項已過期`);
  if (soonCount) parts.push(`${soonCount} 項即將到期`);

  const topNames = alerts
    .slice(0, 3)
    .map(({ item, reminder }) => `${item.name}（${formatDueLabel(reminder.days)}）`)
    .join('、');

  const ok = await dispatchSystemNotification(
    `日程管家・日用庫存到期提醒（${parts.join('、')}）`,
    topNames
  );
  if (ok) {
    localStorage.setItem(NOTIFY_LAST_STORAGE, today);
  }
  return ok;
}
