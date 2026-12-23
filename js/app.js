/**
 * 日程管家 v1.2.0 — 應用程式主進入點
 * 負責分頁路由、Header/Bottom Tab Bar 狀態同步、離線偵測與 Service Worker 註冊（./ 相對路徑）
 */

import { store, APP_VERSION } from './store.js';
import { diffDays } from './date-utils.js';
import { ICONS } from './ui/icons.js';
import { showToast } from './ui/modal.js';
import { renderDashboardView } from './ui/dashboard-view.js';
import { renderScheduleView } from './ui/schedule-view.js';
import { renderInventoryView, openReceiptScannerModal } from './ui/inventory-view.js';
import { renderSettingsView } from './ui/settings-view.js';

const TAB_META = {
  dashboard: {
    title: '日程管家',
    subtitle: `v${APP_VERSION}・今日生活節奏總覽`
  },
  schedule: {
    title: '定期行事曆',
    subtitle: '週期提醒、行事曆匯出與歷史時間軸'
  },
  inventory: {
    title: '日用與保養庫存',
    subtitle: 'PAO 效期倒數、精華液管理與 AI 辨識'
  },
  settings: {
    title: '設定與備份',
    subtitle: `版本 v${APP_VERSION}・本機離線優先`
  }
};

let currentTab = 'dashboard';

function initStaticIcons() {
  document.querySelectorAll('[data-nav-icon]').forEach((el) => {
    const key = el.dataset.navIcon;
    if (ICONS[key]) el.innerHTML = ICONS[key];
  });
  updateThemeButtonIcon();
}

function updateThemeButtonIcon() {
  const btn = document.getElementById('btn-theme-toggle');
  if (!btn) return;
  const isDark = store.getTheme() === 'dark';
  btn.innerHTML = isDark ? ICONS.sun : ICONS.moon;
  btn.setAttribute('aria-label', isDark ? '切換為淺色模式' : '切換為深色模式');
  btn.setAttribute('title', isDark ? '切換為淺色模式' : '切換為深色模式');
}

function updateDashboardAlertDot() {
  const dot = document.getElementById('nav-dot-dashboard');
  if (!dot) return;
  const state = store.getState();
  const hasOverdue =
    state.schedules.some((s) => {
      const d = diffDays(s.nextDueDate);
      return d !== null && d < 0;
    }) ||
    state.inventory.some((i) => {
      if (i.status !== 'in_use' || !i.nextDueDate) return false;
      const d = diffDays(i.nextDueDate);
      return d !== null && d < 0;
    });
  dot.classList.toggle('hidden', !hasOverdue);
}

function updateOfflineIndicator() {
  const pill = document.getElementById('offline-pill');
  if (!pill) return;
  pill.classList.toggle('hidden', navigator.onLine);
}

function navigateTab(tab) {
  if (!TAB_META[tab]) return;
  currentTab = tab;

  // Update header titles
  const titleEl = document.getElementById('page-title');
  const subEl = document.getElementById('page-subtitle');
  if (titleEl) titleEl.textContent = TAB_META[tab].title;
  if (subEl) subEl.textContent = TAB_META[tab].subtitle;

  // Update bottom nav active state
  document.querySelectorAll('.nav-item').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderCurrentView() {
  const main = document.getElementById('app-main');
  if (!main) return;

  updateThemeButtonIcon();
  updateDashboardAlertDot();

  switch (currentTab) {
    case 'dashboard':
      renderDashboardView(main, {
        onOpenReceiptScanner: openReceiptScannerModal,
        onNavigateTab: navigateTab
      });
      break;
    case 'schedule':
      renderScheduleView(main);
      break;
    case 'inventory':
      renderInventoryView(main);
      break;
    case 'settings':
      renderSettingsView(main);
      break;
    default:
      renderDashboardView(main, {
        onOpenReceiptScanner: openReceiptScannerModal,
        onNavigateTab: navigateTab
      });
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./service-worker.js', { scope: './' });
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            showToast('偵測到新版介面，可至「設定備份」點擊更新介面');
          }
        });
      });
    } catch (err) {
      console.warn('Service Worker 註冊失敗（可能於非安全環境執行）：', err);
    }
  });
}

function bootstrap() {
  // Sync theme
  store.setTheme(store.getTheme());
  initStaticIcons();
  updateOfflineIndicator();

  // Header theme toggle
  document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
    const next = store.toggleTheme();
    showToast(next === 'dark' ? '已切換為深色模式' : '已切換為淺色模式');
  });

  // Bottom navigation bar clicks
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      navigateTab(btn.dataset.tab);
    });
  });

  // Online / Offline listeners
  window.addEventListener('online', () => {
    updateOfflineIndicator();
    showToast('已恢復網路連線');
  });
  window.addEventListener('offline', () => {
    updateOfflineIndicator();
    showToast('目前已進入離線模式，所有本機紀錄仍可正常使用');
  });

  // Re-render current view on store changes
  store.subscribe(() => {
    renderCurrentView();
  });

  navigateTab('dashboard');
  registerServiceWorker();
}

bootstrap();
