/**
 * 「幫所有缺圖商品一鍵補圖」批次處理協調與進度橫幅模組
 * - 自動篩選無自訂圖片／僅用預設圖示的庫存品項
 * - 逐筆依序查詢（每筆之間間隔 500ms 防限流）
 * - 成功抓到並驗證可載入後立即寫入 localStorage 並即時更新畫面卡片縮圖
 * - 支援隨時「中止」且即時取消進行中的請求與等待間隔
 */

import { store } from '../store.js';
import { searchProductImage, verifyImageLoadable } from '../product-search.js';
import { escapeHtml } from '../image-utils.js';
import { showToast } from './modal.js';

const REQUEST_INTERVAL_MS = 500;

let activeController = null;
let runningState = null;

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('已中止');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('已中止');
      err.name = 'AbortError';
      reject(err);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function isBatchImageFillRunning() {
  return Boolean(activeController);
}

export function abortBatchImageFill() {
  if (activeController && !activeController.signal.aborted) {
    activeController.abort();
    renderProgressBanner();
  }
}

function renderProgressBanner() {
  const root = document.getElementById('batch-progress-root');
  if (!root) return;

  if (!runningState) {
    root.innerHTML = '';
    root.classList.add('hidden');
    return;
  }

  const { currentIndex, total, currentName, succeeded, failed, stopping } = runningState;
  const pct = total > 0 ? Math.min(100, Math.max(8, Math.round(((currentIndex) / total) * 100))) : 0;
  const displayStep = Math.min(total, currentIndex + 1);

  root.classList.remove('hidden');
  root.innerHTML = `
    <div class="batch-progress-banner" id="batch-progress-banner" role="status" aria-live="polite">
      <div class="batch-progress-top">
        <div class="batch-progress-text">
          <span class="spinner batch-spinner" aria-hidden="true"></span>
          <span class="batch-progress-title" id="batch-progress-title">
            ${
              stopping
                ? '正在中止批次補圖…'
                : `正在搜尋第 ${displayStep} / ${total} 項：${escapeHtml(currentName)}…`
            }
          </span>
        </div>
        <button
          type="button"
          class="btn btn-danger-soft btn-sm batch-abort-btn"
          id="btn-batch-abort"
          ${stopping ? 'disabled' : ''}
        >中止</button>
      </div>
      <div class="progress-track">
        <div class="progress-fill" id="batch-progress-bar" style="width:${pct}%;"></div>
      </div>
      <div class="batch-progress-meta" id="batch-progress-meta">
        <span>成功補上 ${succeeded} 項・未找到 ${failed} 項</span>
        <span>防限流間隔 ${REQUEST_INTERVAL_MS}ms</span>
      </div>
    </div>
  `;

  root.querySelector('#btn-batch-abort')?.addEventListener('click', () => {
    if (runningState) {
      runningState.stopping = true;
    }
    abortBatchImageFill();
  });
}

/**
 * 執行「幫所有缺圖商品一鍵補圖」
 */
export async function startBatchImageFill() {
  if (activeController) {
    showToast('批次補圖正在進行中，請稍候或點擊橫幅「中止」');
    return;
  }

  const missingItems = store.getMissingImageInventoryItems();
  if (missingItems.length === 0) {
    showToast('所有商品都已經有圖片囉！');
    return;
  }

  const controller = new AbortController();
  activeController = controller;
  const { signal } = controller;

  const total = missingItems.length;
  let succeeded = 0;
  let failed = 0;
  let processed = 0;
  let aborted = false;

  runningState = {
    currentIndex: 0,
    total,
    currentName: missingItems[0].name,
    succeeded: 0,
    failed: 0,
    stopping: false
  };
  renderProgressBanner();
  // Notify views so pill buttons reflect running state
  store.emit();

  try {
    for (let i = 0; i < total; i++) {
      if (signal.aborted) {
        aborted = true;
        break;
      }

      const item = missingItems[i];
      runningState = {
        currentIndex: i,
        total,
        currentName: item.name,
        succeeded,
        failed,
        stopping: signal.aborted
      };
      renderProgressBanner();

      try {
        const googleConfig = store.getGoogleSearchConfig();
        const found = await searchProductImage(item.name, { signal, googleConfig });
        if (signal.aborted) {
          aborted = true;
          break;
        }

        if (found?.url) {
          const loadable = await verifyImageLoadable(found.url, 4500, signal);
          if (signal.aborted) {
            aborted = true;
            break;
          }
          if (loadable) {
            store.updateInventoryImage(item.id, found.url);
            succeeded += 1;
          } else {
            failed += 1;
          }
        } else {
          failed += 1;
        }
      } catch (err) {
        if (err?.name === 'AbortError' || signal.aborted) {
          aborted = true;
          break;
        }
        // Network or parse failure on a single item: skip without stopping the batch
        failed += 1;
      }

      processed += 1;
      runningState = {
        currentIndex: processed,
        total,
        currentName: item.name,
        succeeded,
        failed,
        stopping: signal.aborted
      };
      renderProgressBanner();

      // Throttle 500ms between items to avoid API rate limits
      if (i < total - 1 && !signal.aborted) {
        try {
          await sleepAbortable(REQUEST_INTERVAL_MS, signal);
        } catch (err) {
          if (err?.name === 'AbortError' || signal.aborted) {
            aborted = true;
            break;
          }
        }
      }
    }
  } finally {
    activeController = null;
    runningState = null;
    renderProgressBanner();
    store.emit();
  }

  if (aborted) {
    showToast(
      `已中止批次補圖（已處理 ${processed} / ${total} 項：成功補上 ${succeeded} 項，${failed} 項維持預設圖）`,
      'default',
      4000
    );
  } else {
    showToast(
      `批次補圖完成！成功補上 ${succeeded} 項，${failed} 項未找到公開圖片（維持預設圖）`,
      'default',
      4500
    );
  }
}
