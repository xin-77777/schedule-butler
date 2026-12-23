/**
 * 【分頁 4】設定與備份
 * - 顯示版本號（v1.2.0）與儲存空間用量
 * - 深色模式切換
 * - Gemini AI 智慧辨識設定（localStorage 儲存 API Key、測試連線、申請提示）
 * - JSON 匯出（含勾選「排除 Gemini API Key」）與智慧雙格式匯入（完整備份 ＋ 保養品明細範本）
 * - 內建「Olive Young 2026 AWARDS 保養品庫存明細範本」一鍵匯入與下載
 * - 「檢查並更新介面（清除快取）」：僅清 Service Worker 快取並重載，完整保留 localStorage 個人資料
 */

import { store, APP_VERSION, FONT_SCALE_OPTIONS } from '../store.js';
import { testGeminiConnection } from '../gemini-api.js';
import { testGoogleSearchConnection } from '../product-search.js';
import { todayStr, formatCurrency, getInventoryReminder } from '../date-utils.js';
import { downloadInventoryRemindersIcs } from '../ics-export.js';
import {
  isNotificationSupported,
  getNotificationPermission,
  enableExpiryNotifications,
  sendTestExpiryNotification
} from '../expiry-notify.js';
import { escapeHtml } from '../image-utils.js';
import { ICONS } from './icons.js';
import { showToast, openConfirmDialog } from './modal.js';
import { startBatchImageFill, isBatchImageFillRunning } from './batch-image-fill.js';

export function renderSettingsView(container) {
  const isDark = store.getTheme() === 'dark';
  const fontScale = store.getFontScale();
  const notifyEnabled = store.getNotifyEnabled();
  const notifyPerm = getNotificationPermission();
  const notifySupported = isNotificationSupported();
  const apiKey = store.getApiKey();
  const gsearch = store.getGoogleSearchConfig();
  const usage = store.getStorageUsage();
  const state = store.getState();
  const missingImgCount = store.getMissingImageInventoryItems().length;
  const batchRunning = isBatchImageFillRunning();
  const expiringCount = store.getExpiryReminders().length;

  container.innerHTML = `
    <div class="view-enter" style="display:flex;flex-direction:column;gap:14px;">
      <!-- App Version & Storage Card -->
      <section class="card">
        <div class="setting-row">
          <div class="setting-info">
            <h2 style="font-size:1.02rem;font-weight:800;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              日程管家
              <span class="badge badge-sage" id="app-version-badge">v${APP_VERSION}</span>
            </h2>
            <p>繁體中文離線優先 PWA・資料僅儲存在本機瀏覽器</p>
          </div>
          <img src="./icons/icon.svg" alt="日程管家圖示" width="44" height="44" style="border-radius:12px;flex-shrink:0;" />
        </div>

        <div style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border-subtle);">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:0.78rem;color:var(--text-secondary);margin-bottom:6px;">
            <span>本機儲存空間（localStorage）</span>
            <strong>${usage.kb} KB / ${usage.limitKB} KB（${usage.pct}%）</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${usage.pct > 80 ? 'danger' : usage.pct > 60 ? 'warning' : ''}" style="width:${Math.max(3, usage.pct)}%;"></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:9px;">
            <span class="badge badge-neutral">定期事項 ${state.schedules.length}</span>
            <span class="badge badge-neutral">庫存品項 ${state.inventory.length}</span>
            <span class="badge badge-neutral">歷史紀錄 ${state.history.length}</span>
          </div>
        </div>
      </section>

      <!-- Appearance & Font Size -->
      <section class="card" style="display:flex;flex-direction:column;gap:14px;">
        <div class="setting-row">
          <div class="setting-info">
            <h3>深色模式</h3>
            <p>柔和暖焙深橘夜間配色，保護眼睛不刺眼</p>
          </div>
          <label class="switch" aria-label="切換深色模式">
            <input type="checkbox" id="settings-dark-toggle" ${isDark ? 'checked' : ''} />
            <span class="switch-slider"></span>
          </label>
        </div>

        <div style="padding-top:12px;border-top:1px solid var(--border-subtle);">
          <div class="setting-info" style="margin-bottom:9px;">
            <h3>字體大小</h3>
            <p>放大閱讀字級並自動保持行動端排版整齊，不重疊、不破版</p>
          </div>
          <div class="font-scale-group" role="radiogroup" aria-label="字體大小選擇" id="settings-font-scale-group">
            ${FONT_SCALE_OPTIONS.map(
              (opt) => `
                <button
                  type="button"
                  role="radio"
                  aria-checked="${fontScale === opt.key ? 'true' : 'false'}"
                  class="font-scale-btn ${fontScale === opt.key ? 'active' : ''}"
                  data-set-font-scale="${opt.key}"
                >
                  <span class="font-scale-sample" data-sample="${opt.key}">${opt.shortLabel}</span>
                  <span>${opt.label}（${opt.percent}）</span>
                </button>
              `
            ).join('')}
          </div>
        </div>
      </section>

      <!-- Expiry Reminder Notification Settings -->
      <section class="card" id="expiry-notify-settings-card" style="display:flex;flex-direction:column;gap:12px;">
        <div class="setting-row">
          <div class="setting-info">
            <h3>⏰ 日用庫存到期提醒通知</h3>
            <p>
              開啟後於每日開啟 App 時自動推播已過期／即將到期品項（目前提醒中：${expiringCount} 項）
            </p>
          </div>
          <label class="switch" aria-label="開啟日用庫存到期提醒通知">
            <input
              type="checkbox"
              id="settings-notify-toggle"
              ${notifyEnabled && notifyPerm === 'granted' ? 'checked' : ''}
              ${!notifySupported ? 'disabled' : ''}
            />
            <span class="switch-slider"></span>
          </label>
        </div>
        <div class="form-hint">
          通知權限狀態：<strong>${
            !notifySupported
              ? '此瀏覽器不支援系統通知'
              : notifyPerm === 'granted'
              ? '已授權'
              : notifyPerm === 'denied'
              ? '已封鎖（請至瀏覽器網站設定開啟）'
              : '尚未授權（打開開關即可請求）'
          }</strong>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" style="flex:1;" id="btn-test-expiry-notify" ${!notifySupported ? 'disabled' : ''}>
            🔔 發送測試通知
          </button>
          <button type="button" class="btn btn-outline btn-sm" style="flex:1;" id="btn-export-all-inv-ics">
            ${ICONS.calendarPlus} 匯出全部庫存提醒 .ics
          </button>
        </div>
      </section>

      <!-- Gemini AI Settings -->
      <section class="card" id="gemini-settings-card">
        <div class="section-head" style="margin-bottom:8px;">
          <h3 class="section-title">${ICONS.key} Gemini AI 智慧辨識設定</h3>
          <span class="badge ${apiKey ? 'badge-success' : 'badge-neutral'}" id="gemini-key-status">
            ${apiKey ? '已設定金鑰' : '尚未設定'}
          </span>
        </div>
        <p class="form-hint" style="margin-bottom:10px;">
          用於「拍包裝自動辨識效期」與「拍發票／明細記帳」（模型：<code>gemini-2.5-flash</code>）。金鑰僅儲存在您的瀏覽器本機 <code>localStorage</code>，絕不會寫死於程式碼或上傳至第三方伺服器。
        </p>

        <div class="form-group">
          <label class="form-label" for="gemini-api-key-input">
            <span>Gemini API Key</span>
            <button type="button" class="btn btn-ghost btn-sm" style="min-height:24px;padding:0 6px;font-size:0.74rem;" id="btn-toggle-key-vis">顯示／隱藏</button>
          </label>
          <input
            type="password"
            id="gemini-api-key-input"
            class="form-input"
            placeholder="貼上您的 AIza... 金鑰"
            value="${escapeHtml(apiKey)}"
            autocomplete="off"
          />
        </div>

        <div style="display:flex;gap:8px;margin-top:10px;">
          <button type="button" class="btn btn-primary btn-sm" style="flex:1;" id="btn-save-gemini-key">
            ${ICONS.check} 儲存金鑰
          </button>
          <button type="button" class="btn btn-secondary btn-sm" style="flex:1;" id="btn-test-gemini-key">
            ${ICONS.sparkles} 測試連線
          </button>
        </div>
        <div id="gemini-test-result" class="form-hint" style="margin-top:8px;"></div>

        <div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:var(--bg-sage-tint);font-size:0.76rem;color:var(--text-secondary);line-height:1.5;">
          <strong>如何免費申請？</strong><br/>
          前往 <strong>Google AI Studio</strong>（aistudio.google.com/apikey）登入 Google 帳號，點擊「Create API key」複製貼上即可免費使用額度。
        </div>
      </section>

      <!-- Google Custom Search Image Settings -->
      <section class="card" id="gsearch-settings-card">
        <div class="section-head" style="margin-bottom:8px;">
          <h3 class="section-title">${ICONS.search} Google 圖片搜尋設定（選填）</h3>
          <span class="badge ${gsearch.configured ? 'badge-success' : 'badge-neutral'}" id="gsearch-status">
            ${gsearch.configured ? '已設定' : '尚未設定'}
          </span>
        </div>
        <p class="form-hint" style="margin-bottom:10px;">
          設定後，「🌐 選擇網路圖片」與「✨ 批次補圖」會直接顯示 <strong>Google 台灣圖片搜尋</strong> 結果（包含 momo、PChome、蝦皮、康是美等台灣網購商品照）。金鑰僅儲存在本機 <code>localStorage</code>。
        </p>

        <div class="form-group">
          <label class="form-label" for="gsearch-api-key-input">
            <span>Google API Key</span>
            <button type="button" class="btn btn-ghost btn-sm" style="min-height:24px;padding:0 6px;font-size:0.74rem;" id="btn-toggle-gsearch-vis">顯示／隱藏</button>
          </label>
          <input
            type="password"
            id="gsearch-api-key-input"
            class="form-input"
            placeholder="貼上已啟用 Custom Search API 的 AIza... 金鑰"
            value="${escapeHtml(gsearch.apiKey)}"
            autocomplete="off"
          />
        </div>

        <div class="form-group" style="margin-top:10px;">
          <label class="form-label" for="gsearch-cx-input">
            <span>搜尋引擎 ID（CX）</span>
          </label>
          <input
            type="text"
            id="gsearch-cx-input"
            class="form-input"
            placeholder="例如：a1b2c3d4e5f6g7h8i"
            value="${escapeHtml(gsearch.cx)}"
            autocomplete="off"
          />
        </div>

        <div style="display:flex;gap:8px;margin-top:10px;">
          <button type="button" class="btn btn-primary btn-sm" style="flex:1;" id="btn-save-gsearch">
            ${ICONS.check} 儲存設定
          </button>
          <button type="button" class="btn btn-secondary btn-sm" style="flex:1;" id="btn-test-gsearch">
            ${ICONS.search} 測試連線
          </button>
        </div>
        <div id="gsearch-test-result" class="form-hint" style="margin-top:8px;"></div>

        <div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:var(--bg-sage-tint);font-size:0.76rem;color:var(--text-secondary);line-height:1.55;">
          <strong>如何申請？（每日免費 100 次查詢）</strong><br/>
          1. 前往 <strong>programmablesearchengine.google.com</strong> 新增搜尋引擎，開啟「搜尋整個網路」與「圖片搜尋」，複製 <strong>搜尋引擎 ID（CX）</strong>。<br/>
          2. 前往 Google Cloud Console 啟用 <strong>Custom Search API</strong> 並建立 API Key 貼上即可。
        </div>
      </section>

      <!-- JSON Backup, Restore & Skincare Template -->
      <section class="card" id="backup-settings-card">
        <h3 class="section-title" style="margin-bottom:8px;">${ICONS.download} JSON 資料備份與匯入</h3>
        <p class="form-hint" style="margin-bottom:10px;">
          完整備份所有定期行事曆、庫存、歷史時間軸、商品縮圖、發票憑證與消費金額。匯入功能同時自動支援「完整系統備份」與「保養品庫存明細範本（如 Olive Young 清單）」。
        </p>

        <label class="checkbox-row" style="margin-bottom:12px;">
          <input type="checkbox" id="chk-exclude-api-key" checked />
          <span>匯出時排除 API Key（Gemini 與 Google 搜尋金鑰，建議勾選）</span>
        </label>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button type="button" class="btn btn-primary btn-sm" id="btn-export-json">
            ${ICONS.download} 匯出 JSON 備份
          </button>
          <label class="btn btn-outline btn-sm" style="cursor:pointer;">
            ${ICONS.upload} 匯入 JSON 檔案
            <input type="file" id="input-import-json" accept="application/json,.json" class="hidden" />
          </label>
        </div>

        <!-- Built-in Olive Young 2026 AWARDS Skincare Template -->
        <div style="margin-top:12px;padding:12px;border-radius:14px;background:var(--bg-sage-tint);border:1px solid var(--border-subtle);">
          <div style="font-size:0.84rem;font-weight:700;color:var(--sage-deep);margin-bottom:4px;">
            保養品庫存明細範本（Olive Young 2026 AWARDS）
          </div>
          <p class="form-hint" style="margin-bottom:9px;">
            內建 6 筆保養品清單（總計 NT$ 3,078 / US$ 94.32），支援非破壞性合併入庫並自動加總至首頁花費統計。
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-import-oy-template">
              ${ICONS.packagePlus} 一鍵匯入此明細範本
            </button>
            <a href="./data/skincare-template.json" download="skincare-template-olive-young.json" class="btn btn-outline btn-sm" style="text-decoration:none;">
              ${ICONS.download} 下載範本檔
            </a>
          </div>
        </div>
      </section>

      <!-- PWA Cache Update & Reset -->
      <section class="card">
        <h3 class="section-title" style="margin-bottom:8px;">${ICONS.refresh} 系統維護與離線快取</h3>
        <p class="form-hint" style="margin-bottom:12px;">
          當網站發佈新版本時，可點擊下方按鈕清除 Service Worker 介面快取並重新載入；您的所有個人紀錄、歷史時間軸、發票縮圖與庫存資料皆會<strong>完整保留</strong>。
        </p>
        <div style="display:flex;flex-direction:column;gap:8px;">
          <button
            type="button"
            class="btn btn-secondary btn-block"
            id="btn-settings-batch-fill-images"
            ${batchRunning ? 'disabled' : ''}
          >
            ✨ ${
              batchRunning
                ? '正在執行批次補圖…'
                : missingImgCount > 0
                ? `幫缺圖商品一鍵補圖（目前缺 ${missingImgCount} 項）`
                : '幫缺圖商品一鍵補圖（皆已有圖）'
            }
          </button>
          <button type="button" class="btn btn-secondary btn-block" id="btn-clear-sw-cache">
            ${ICONS.refresh} 檢查並更新介面（清除快取）
          </button>
          <button type="button" class="btn btn-danger-soft btn-block" id="btn-reset-seed">
            ${ICONS.trash} 重置為初始範例資料
          </button>
        </div>
      </section>
    </div>
  `;

  // Dark mode switch
  container.querySelector('#settings-dark-toggle')?.addEventListener('change', (e) => {
    store.setTheme(e.target.checked ? 'dark' : 'light');
    showToast(e.target.checked ? '已切換為深色模式' : '已切換為淺色模式');
  });

  // Font scale selector (標準 / 偏大 / 特大)
  container.querySelectorAll('[data-set-font-scale]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.setFontScale;
      store.setFontScale(key);
      const opt = FONT_SCALE_OPTIONS.find((o) => o.key === key);
      if (opt) {
        showToast(`字體大小已切換為：${opt.label}（${opt.percent}）`);
      }
    });
  });

  // Expiry reminder notification toggle
  container.querySelector('#settings-notify-toggle')?.addEventListener('change', async (e) => {
    const input = e.target;
    if (input.checked) {
      const res = await enableExpiryNotifications();
      if (res.ok) {
        showToast('已開啟日用庫存到期提醒通知！');
      } else {
        input.checked = false;
        showToast(res.reason || '無法開啟通知', 'danger');
      }
    } else {
      store.setNotifyEnabled(false);
      showToast('已關閉系統通知（頁面提醒與 .ics 匯出仍可正常使用）');
    }
  });

  // Test expiry notification
  container.querySelector('#btn-test-expiry-notify')?.addEventListener('click', async () => {
    if (getNotificationPermission() !== 'granted') {
      const res = await enableExpiryNotifications();
      if (!res.ok) {
        showToast(res.reason || '請先允許通知權限', 'danger');
        return;
      }
    }
    const ok = await sendTestExpiryNotification();
    showToast(ok ? '已發送測試通知！' : '無法發送系統通知，請確認瀏覽器通知設定');
  });

  // Export all inventory items with due dates to .ics
  container.querySelector('#btn-export-all-inv-ics')?.addEventListener('click', () => {
    const entries = store
      .getState()
      .inventory.map((item) => ({ item, reminder: getInventoryReminder(item) }))
      .filter(({ reminder }) => Boolean(reminder.dueDate));
    if (!entries.length) {
      showToast('目前尚無設定效期或有效日期的庫存品項', 'danger');
      return;
    }
    try {
      downloadInventoryRemindersIcs(entries);
      showToast(`已匯出 ${entries.length} 筆庫存到期提醒至行事曆（.ics）`);
    } catch (err) {
      showToast(err.message || '匯出失敗', 'danger');
    }
  });

  // Toggle API key visibility
  const keyInput = container.querySelector('#gemini-api-key-input');
  container.querySelector('#btn-toggle-key-vis')?.addEventListener('click', () => {
    if (!keyInput) return;
    keyInput.type = keyInput.type === 'password' ? 'text' : 'password';
  });

  // Save Gemini API Key
  container.querySelector('#btn-save-gemini-key')?.addEventListener('click', () => {
    const val = keyInput?.value.trim() || '';
    store.setApiKey(val);
    showToast(val ? 'Gemini API Key 已儲存至本機' : '已清除本機 Gemini API Key');
  });

  // Test Gemini API connection
  container.querySelector('#btn-test-gemini-key')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const resultEl = container.querySelector('#gemini-test-result');
    const val = keyInput?.value.trim() || store.getApiKey();
    if (!val) {
      resultEl.style.color = 'var(--danger-text)';
      resultEl.textContent = '請先輸入 Gemini API Key 再測試連線。';
      showToast('請先輸入 API Key', 'danger');
      return;
    }
    store.setApiKey(val);
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> 測試中…`;
    resultEl.style.color = 'var(--text-secondary)';
    resultEl.textContent = '正在連線至 Gemini 2.5 Flash 驗證金鑰…';
    try {
      const res = await testGeminiConnection(val);
      resultEl.style.color = 'var(--success-text)';
      resultEl.textContent = `連線成功！Gemini 2.5 Flash 回覆：${res.reply}`;
      showToast('Gemini API 連線驗證成功！');
    } catch (err) {
      resultEl.style.color = 'var(--danger-text)';
      resultEl.textContent = `連線失敗：${err.message}`;
      showToast('API 連線測試失敗', 'danger');
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  });

  // Google Custom Search Settings
  const gsearchKeyInput = container.querySelector('#gsearch-api-key-input');
  const gsearchCxInput = container.querySelector('#gsearch-cx-input');

  container.querySelector('#btn-toggle-gsearch-vis')?.addEventListener('click', () => {
    if (!gsearchKeyInput) return;
    gsearchKeyInput.type = gsearchKeyInput.type === 'password' ? 'text' : 'password';
  });

  container.querySelector('#btn-save-gsearch')?.addEventListener('click', () => {
    const apiKeyVal = gsearchKeyInput?.value.trim() || '';
    const cxVal = gsearchCxInput?.value.trim() || '';
    store.setGoogleSearchConfig({ apiKey: apiKeyVal, cx: cxVal });
    if (apiKeyVal && cxVal) {
      showToast('Google 圖片搜尋設定已儲存至本機！');
    } else if (!apiKeyVal && !cxVal) {
      showToast('已清除 Google 圖片搜尋設定');
    } else {
      showToast('已儲存（需同時填入 API Key 與 CX 才會啟用 Google 圖片搜尋）');
    }
  });

  container.querySelector('#btn-test-gsearch')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const resultEl = container.querySelector('#gsearch-test-result');
    const apiKeyVal = gsearchKeyInput?.value.trim() || store.getGoogleSearchConfig().apiKey;
    const cxVal = gsearchCxInput?.value.trim() || store.getGoogleSearchConfig().cx;
    if (!apiKeyVal || !cxVal) {
      resultEl.style.color = 'var(--danger-text)';
      resultEl.textContent = '請同時填入 Google API Key 與搜尋引擎 ID（CX）再測試連線。';
      showToast('請填入 Google API Key 與 CX', 'danger');
      return;
    }
    store.setGoogleSearchConfig({ apiKey: apiKeyVal, cx: cxVal });
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner"></span> 測試中…`;
    resultEl.style.color = 'var(--text-secondary)';
    resultEl.textContent = '正在連線至 Google Custom Search API 測試圖片搜尋…';
    try {
      const res = await testGoogleSearchConnection({ apiKey: apiKeyVal, cx: cxVal });
      resultEl.style.color = 'var(--success-text)';
      resultEl.textContent = `連線成功！已取得 Google 圖片結果（範例：${res.sampleTitle}）`;
      showToast('Google 圖片搜尋連線成功！');
    } catch (err) {
      resultEl.style.color = 'var(--danger-text)';
      resultEl.textContent = `連線失敗：${err.message}`;
      showToast('Google 圖片搜尋測試失敗', 'danger');
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  });

  // Export JSON
  container.querySelector('#btn-export-json')?.addEventListener('click', () => {
    const excludeApiKey = container.querySelector('#chk-exclude-api-key')?.checked ?? true;
    const jsonStr = store.exportBackupJson({ excludeApiKey });
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `日程管家-備份-v${APP_VERSION}-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(excludeApiKey ? '已匯出完整 JSON 備份（已排除 API Key）' : '已匯出完整 JSON 備份（含 API Key）');
  });

  // Dual-format JSON import handler
  const handleParsedJsonImport = (parsed) => {
    const fmt = store.detectImportFormat(parsed);
    if (fmt === 'invalid') {
      showToast('無法辨識此 JSON 格式，請確認為日程管家備份檔或明細範本', 'danger');
      return;
    }

    if (fmt === 'skincare_template') {
      const count = parsed.items.length;
      const storeLabel = parsed.storeName || '明細清單';
      const totalTwd = parsed.totalAmountTWD
        ? formatCurrency(parsed.totalAmountTWD)
        : formatCurrency(parsed.items.reduce((s, it) => s + (Number(it.priceTWD) || 0), 0));

      openConfirmDialog({
        title: '匯入保養品庫存明細',
        messageHtml: `
          <p style="font-size:0.9rem;line-height:1.55;">
            偵測到「<strong>${escapeHtml(storeLabel)}</strong>」購物明細格式（共 <strong>${count}</strong> 筆品項，金額合計 <strong>${totalTwd}</strong>）。<br/>
            將以<strong>合併模式</strong>加入庫存，並同步計入首頁消費統計，不會清除您原有的定期事項與使用中保養品。
          </p>
        `,
        confirmText: '確認合併匯入',
        confirmVariant: 'btn-primary',
        onConfirm() {
          const res = store.importSkincareTemplate(parsed);
          showToast(`已匯入 ${res.storeName}（新增 ${res.added}、更新 ${res.updated}，記帳 ${formatCurrency(res.totalAddedTWD)}）`);
        }
      });
      return;
    }

    // Full backup format
    const core = parsed.data || parsed;
    openConfirmDialog({
      title: '還原完整 JSON 備份',
      messageHtml: `
        <p style="font-size:0.9rem;line-height:1.55;">
          備份檔內含定期事項 <strong>${core.schedules.length}</strong> 筆、庫存 <strong>${core.inventory.length}</strong> 筆、歷史紀錄 <strong>${(core.history || []).length}</strong> 筆。<br/>
          還原將會覆蓋目前本機的資料，確定要繼續嗎？
        </p>
      `,
      confirmText: '確定還原覆蓋',
      confirmVariant: 'btn-primary',
      onConfirm() {
        const res = store.importFullBackup(parsed);
        showToast(`還原完成！定期 ${res.schedules}、庫存 ${res.inventory}、歷史 ${res.history}`);
      }
    });
  };

  container.querySelector('#input-import-json')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        handleParsedJsonImport(parsed);
      } catch {
        showToast('JSON 檔案格式錯誤，無法解析', 'danger');
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file, 'utf-8');
  });

  // One-click import built-in Olive Young template
  container.querySelector('#btn-import-oy-template')?.addEventListener('click', async () => {
    try {
      const res = await fetch('./data/skincare-template.json');
      if (!res.ok) throw new Error('無法讀取內建範本檔');
      const parsed = await res.json();
      handleParsedJsonImport(parsed);
    } catch (err) {
      showToast(err.message || '載入範本失敗', 'danger');
    }
  });

  // Batch auto-fill missing product images
  container.querySelector('#btn-settings-batch-fill-images')?.addEventListener('click', () => {
    startBatchImageFill();
  });

  // Clear Service Worker caches WITHOUT touching localStorage
  container.querySelector('#btn-clear-sw-cache')?.addEventListener('click', async () => {
    try {
      let cleared = 0;
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
        cleared = keys.length;
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      showToast(`已清除 ${cleared} 組介面快取，個人資料完整保留！即將重新整理…`);
      setTimeout(() => {
        window.location.reload();
      }, 900);
    } catch (err) {
      showToast(`清除快取時發生錯誤：${err.message}`, 'danger');
    }
  });

  // Reset to default seed data
  container.querySelector('#btn-reset-seed')?.addEventListener('click', () => {
    openConfirmDialog({
      title: '重置為初始範例資料',
      messageHtml: `<p style="font-size:0.9rem;line-height:1.55;">確定要清除目前所有定期事項、庫存與歷史紀錄，並恢復為「日程管家 v${APP_VERSION}」預設範例資料嗎？（Gemini API Key 會保留）</p>`,
      confirmText: '確認重置',
      confirmVariant: 'btn-danger',
      onConfirm() {
        store.resetToSeedData();
        showToast('已恢復為初始範例資料');
      }
    });
  });
}
