/**
 * 日程管家 v1.2.0 — 核心狀態管理、localStorage 持久化、預設範例資料與雙格式 JSON 匯出入
 */

import {
  todayStr,
  addPeriod,
  addDaysOffset,
  computeInventoryDueDate,
  getInventoryReminder,
  DEFAULT_REMINDER_DAYS
} from './date-utils.js';

export const APP_VERSION = '1.2.0';
export const STORAGE_KEY = 'schedule_butler_data_v1';
export const API_KEY_STORAGE = 'schedule_butler_gemini_key';
export const THEME_STORAGE = 'schedule_butler_theme';
export const FONT_SCALE_STORAGE = 'schedule_butler_font_scale';
export const NOTIFY_ENABLED_STORAGE = 'schedule_butler_notify_enabled';
export const NOTIFY_LAST_STORAGE = 'schedule_butler_notify_last';
export const GOOGLE_SEARCH_KEY_STORAGE = 'schedule_butler_gsearch_key';
export const GOOGLE_SEARCH_CX_STORAGE = 'schedule_butler_gsearch_cx';

export const FONT_SCALE_OPTIONS = [
  { key: 'normal', label: '標準', shortLabel: 'A', percent: '100%' },
  { key: 'large', label: '偏大', shortLabel: 'A+', percent: '112%' },
  { key: 'xlarge', label: '特大', shortLabel: 'A++', percent: '125%' }
];

export const INVENTORY_CATEGORIES = [
  '日用品',
  '清潔',
  '化妝水棉片',
  '精華液',
  '乳液',
  '其他'
];

export const SCHEDULE_CATEGORIES = [
  '醫療保健',
  '個人護理',
  '居家維護',
  '財務帳單',
  '寵物照護',
  '其他'
];

export const SERUM_MAX_ACTIVE = 2;

export function createId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * 首次開啟自動建立之完整預設範例資料（日期相對於今天動態計算）
 */
export function createDefaultSeedData() {
  const nowIso = new Date().toISOString();

  // 定期行事曆預設範例：洗牙（6個月）、剪頭髮（45天）、眼科檢查（6個月）
  const schTeethLast = addDaysOffset(-179); // 4天後到期（黃燈）
  const schHairLast = addDaysOffset(-47);   // 已過期 2 天（紅燈）
  const schEyeLast = addDaysOffset(-75);    // 狀態正常

  const schedules = [
    {
      id: 'sch_teeth_cleaning',
      name: '洗牙',
      category: '醫療保健',
      intervalValue: 6,
      intervalUnit: 'month',
      lastCompletedDate: schTeethLast,
      nextDueDate: addPeriod(schTeethLast, 6, 'month'),
      notes: '每半年健保給付洗牙與牙周檢查',
      createdAt: nowIso
    },
    {
      id: 'sch_haircut',
      name: '剪頭髮',
      category: '個人護理',
      intervalValue: 45,
      intervalUnit: 'day',
      lastCompletedDate: schHairLast,
      nextDueDate: addPeriod(schHairLast, 45, 'day'),
      notes: '修剪瀏海與層次，順便做基礎護髮',
      createdAt: nowIso
    },
    {
      id: 'sch_eye_exam',
      name: '眼科檢查',
      category: '醫療保健',
      intervalValue: 6,
      intervalUnit: 'month',
      lastCompletedDate: schEyeLast,
      nextDueDate: addPeriod(schEyeLast, 6, 'month'),
      notes: '眼壓、視力與隱形眼鏡度數例行檢查',
      createdAt: nowIso
    }
  ];

  // 日用品與保養品庫存預設範例（5 筆）
  const toothbrushOpened = addDaysOffset(-85); // 90天週期 -> 剩5天（黃燈）
  const filterOpened = addDaysOffset(-32);     // 60天週期 -> 剩28天（正常）
  const torridenOpened = addDaysOffset(-110);  // PAO 12M -> 正常使用中
  const sungboonOpened = addDaysOffset(-355);  // PAO 12M -> 剩約 10 天（14天內 PAO 黃燈）

  const rawInventory = [
    {
      id: 'inv_toothbrush_head',
      name: '電動牙刷刷頭',
      category: '日用品',
      imageUrl: '',
      stock: 3,
      lowStockThreshold: 1,
      paoValue: 90,
      paoUnit: 'day',
      status: 'in_use',
      openedDate: toothbrushOpened,
      expiryDate: '',
      notes: '每 3 個月更換一次維持清潔力',
      createdAt: nowIso
    },
    {
      id: 'inv_water_filter',
      name: '濾水壺濾心',
      category: '日用品',
      imageUrl: '',
      stock: 2,
      lowStockThreshold: 1,
      paoValue: 60,
      paoUnit: 'day',
      status: 'in_use',
      openedDate: filterOpened,
      expiryDate: '',
      notes: 'BRITA 通用型濾心，每 60 天更換',
      createdAt: nowIso
    },
    {
      id: 'inv_torriden_serum',
      name: 'Torriden 玻尿酸精華液',
      category: '精華液',
      imageUrl: '',
      stock: 0,
      lowStockThreshold: 1,
      paoValue: 12,
      paoUnit: 'month',
      status: 'in_use',
      openedDate: torridenOpened,
      expiryDate: addDaysOffset(420),
      notes: '早晚補水打底，清爽好吸收',
      createdAt: nowIso
    },
    {
      id: 'inv_sungboon_ampoule',
      name: 'SUNGBOON EDITOR 綠番茄安瓶',
      category: '精華液',
      imageUrl: '',
      stock: 0,
      lowStockThreshold: 1,
      paoValue: 12,
      paoUnit: 'month',
      status: 'in_use',
      openedDate: sungboonOpened,
      expiryDate: addDaysOffset(300),
      notes: '毛孔緊緻保養，開封效期即將滿 12 個月',
      createdAt: nowIso
    },
    {
      id: 'inv_backup_serum',
      name: '備用精華液範例',
      category: '精華液',
      imageUrl: '',
      stock: 1,
      lowStockThreshold: 1,
      paoValue: 12,
      paoUnit: 'month',
      status: 'unopened',
      openedDate: '',
      expiryDate: addDaysOffset(540),
      notes: '未拆封備品，點擊「開封」即可體驗同時最多兩瓶精華液防呆提醒',
      createdAt: nowIso
    }
  ];

  const inventory = rawInventory.map((item) => ({
    ...item,
    nextDueDate: computeInventoryDueDate(item)
  }));

  // 示範歷史消費紀錄（確保本月與本年度花費卡片、時間軸有豐富初始資料）
  const thisMonthDate1 = addDaysOffset(-2);
  const thisMonthDate2 = addDaysOffset(-6);

  const history = [
    {
      id: 'his_seed_01',
      targetType: 'schedule',
      targetId: 'sch_teeth_cleaning',
      targetName: '洗牙',
      actionType: 'complete',
      date: schTeethLast,
      amount: 200,
      quantity: 1,
      storeName: '森悅牙醫診所',
      receiptImage: '',
      notes: '健保定期洗牙與牙結石清潔掛號費',
      createdAt: nowIso
    },
    {
      id: 'his_seed_02',
      targetType: 'schedule',
      targetId: 'sch_haircut',
      targetName: '剪頭髮',
      actionType: 'complete',
      date: thisMonthDate2,
      amount: 650,
      quantity: 1,
      storeName: '日和髮廊',
      receiptImage: '',
      notes: '洗剪含基礎順髮護理',
      createdAt: nowIso
    },
    {
      id: 'his_seed_03',
      targetType: 'schedule',
      targetId: 'sch_eye_exam',
      targetName: '眼科檢查',
      actionType: 'complete',
      date: schEyeLast,
      amount: 250,
      quantity: 1,
      storeName: '明采眼科',
      receiptImage: '',
      notes: '例行視力與眼壓檢查',
      createdAt: nowIso
    },
    {
      id: 'his_seed_04',
      targetType: 'inventory',
      targetId: 'inv_toothbrush_head',
      targetName: '電動牙刷刷頭',
      actionType: 'purchase',
      date: thisMonthDate1,
      amount: 490,
      quantity: 3,
      storeName: '屈臣氏',
      receiptImage: '',
      notes: '補貨 3 入裝敏感護齦刷頭',
      createdAt: nowIso
    },
    {
      id: 'his_seed_05',
      targetType: 'inventory',
      targetId: 'inv_torriden_serum',
      targetName: 'Torriden 玻尿酸精華液',
      actionType: 'open',
      date: torridenOpened,
      amount: 580,
      quantity: 1,
      storeName: '康是美',
      receiptImage: '',
      notes: '開封第一瓶 50ml 正貨',
      createdAt: nowIso
    }
  ];

  return {
    version: APP_VERSION,
    updatedAt: nowIso,
    schedules,
    inventory,
    history
  };
}

class AppStore {
  constructor() {
    this.listeners = new Set();
    this.data = this.load();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) {
      try {
        fn(this.data);
      } catch (err) {
        console.error('Store listener error:', err);
      }
    }
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = createDefaultSeedData();
        this.persist(seed);
        return seed;
      }
      const parsed = JSON.parse(raw);
      return {
        version: APP_VERSION,
        updatedAt: parsed.updatedAt || new Date().toISOString(),
        schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
        inventory: Array.isArray(parsed.inventory)
          ? parsed.inventory.map((it) => ({
              ...it,
              nextDueDate: it.nextDueDate || computeInventoryDueDate(it)
            }))
          : [],
        history: Array.isArray(parsed.history) ? parsed.history : []
      };
    } catch (err) {
      console.warn('讀取 localStorage 失敗，將載入預設資料：', err);
      const seed = createDefaultSeedData();
      this.persist(seed);
      return seed;
    }
  }

  persist(nextData = this.data) {
    nextData.version = APP_VERSION;
    nextData.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextData));
    } catch (err) {
      if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
        throw new Error('瀏覽器儲存空間不足！建議先匯出 JSON 備份，並清理部分較早的發票照片。');
      }
      throw err;
    }
  }

  save() {
    this.persist(this.data);
    this.emit();
  }

  getState() {
    return this.data;
  }

  /* ========================= Theme & API Key ========================= */

  getTheme() {
    return localStorage.getItem(THEME_STORAGE) === 'dark' ? 'dark' : 'light';
  }

  setTheme(theme) {
    const mode = theme === 'dark' ? 'dark' : 'light';
    localStorage.setItem(THEME_STORAGE, mode);
    if (mode === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    const meta = document.getElementById('meta-theme-color');
    if (meta) {
      meta.setAttribute('content', mode === 'dark' ? '#1D1510' : '#D4763B');
    }
    this.emit();
  }

  toggleTheme() {
    const next = this.getTheme() === 'dark' ? 'light' : 'dark';
    this.setTheme(next);
    return next;
  }

  getFontScale() {
    const saved = localStorage.getItem(FONT_SCALE_STORAGE);
    return FONT_SCALE_OPTIONS.some((o) => o.key === saved) ? saved : 'normal';
  }

  setFontScale(scale) {
    const valid = FONT_SCALE_OPTIONS.some((o) => o.key === scale) ? scale : 'normal';
    localStorage.setItem(FONT_SCALE_STORAGE, valid);
    if (valid === 'normal') {
      document.documentElement.removeAttribute('data-font-scale');
    } else {
      document.documentElement.setAttribute('data-font-scale', valid);
    }
    this.emit();
    return valid;
  }

  cycleFontScale() {
    const current = this.getFontScale();
    const idx = FONT_SCALE_OPTIONS.findIndex((o) => o.key === current);
    const nextOpt = FONT_SCALE_OPTIONS[(idx + 1) % FONT_SCALE_OPTIONS.length];
    this.setFontScale(nextOpt.key);
    return nextOpt;
  }

  getNotifyEnabled() {
    return localStorage.getItem(NOTIFY_ENABLED_STORAGE) === '1';
  }

  setNotifyEnabled(enabled) {
    if (enabled) {
      localStorage.setItem(NOTIFY_ENABLED_STORAGE, '1');
    } else {
      localStorage.removeItem(NOTIFY_ENABLED_STORAGE);
    }
    this.emit();
    return Boolean(enabled);
  }

  getApiKey() {
    return (localStorage.getItem(API_KEY_STORAGE) || '').trim();
  }

  setApiKey(key) {
    const trimmed = (key || '').trim();
    if (trimmed) {
      localStorage.setItem(API_KEY_STORAGE, trimmed);
    } else {
      localStorage.removeItem(API_KEY_STORAGE);
    }
    this.emit();
  }

  getGoogleSearchConfig() {
    const apiKey = (localStorage.getItem(GOOGLE_SEARCH_KEY_STORAGE) || '').trim();
    const cx = (localStorage.getItem(GOOGLE_SEARCH_CX_STORAGE) || '').trim();
    return {
      apiKey,
      cx,
      configured: Boolean(apiKey && cx)
    };
  }

  setGoogleSearchConfig({ apiKey = '', cx = '' } = {}) {
    const k = (apiKey || '').trim();
    const c = (cx || '').trim();
    if (k) localStorage.setItem(GOOGLE_SEARCH_KEY_STORAGE, k);
    else localStorage.removeItem(GOOGLE_SEARCH_KEY_STORAGE);
    if (c) localStorage.setItem(GOOGLE_SEARCH_CX_STORAGE, c);
    else localStorage.removeItem(GOOGLE_SEARCH_CX_STORAGE);
    this.emit();
  }

  /* ========================= Schedule CRUD ========================= */

  saveSchedule(payload) {
    const intervalValue = Math.max(1, Number(payload.intervalValue) || 1);
    const intervalUnit = payload.intervalUnit || 'month';
    const lastCompletedDate = payload.lastCompletedDate || todayStr();
    const nextDueDate =
      payload.nextDueDate || addPeriod(lastCompletedDate, intervalValue, intervalUnit);

    if (payload.id) {
      const idx = this.data.schedules.findIndex((s) => s.id === payload.id);
      if (idx !== -1) {
        this.data.schedules[idx] = {
          ...this.data.schedules[idx],
          name: payload.name.trim(),
          category: payload.category || '其他',
          intervalValue,
          intervalUnit,
          lastCompletedDate,
          nextDueDate,
          notes: (payload.notes || '').trim()
        };
        this.save();
        return this.data.schedules[idx];
      }
    }

    const item = {
      id: createId('sch'),
      name: payload.name.trim(),
      category: payload.category || '其他',
      intervalValue,
      intervalUnit,
      lastCompletedDate,
      nextDueDate,
      notes: (payload.notes || '').trim(),
      createdAt: new Date().toISOString()
    };
    this.data.schedules.unshift(item);
    this.save();
    return item;
  }

  deleteSchedule(id) {
    this.data.schedules = this.data.schedules.filter((s) => s.id !== id);
    this.save();
  }

  completeSchedule(id, { amount = 0, notes = '快速打卡完成', date = todayStr() } = {}) {
    const item = this.data.schedules.find((s) => s.id === id);
    if (!item) return null;

    item.lastCompletedDate = date;
    item.nextDueDate = addPeriod(date, item.intervalValue, item.intervalUnit);

    this.addHistoryRecord({
      targetType: 'schedule',
      targetId: item.id,
      targetName: item.name,
      actionType: 'complete',
      date,
      amount,
      quantity: 1,
      notes
    });
    return item;
  }

  /* ========================= Inventory CRUD ========================= */

  getActiveSerums() {
    return this.data.inventory.filter(
      (item) => item.category === '精華液' && item.status === 'in_use'
    );
  }

  saveInventory(payload) {
    const paoValue = Math.max(0, Number(payload.paoValue) || 0);
    const paoUnit = payload.paoUnit || 'month';
    const status = payload.status === 'in_use' ? 'in_use' : 'unopened';
    const openedDate = status === 'in_use' ? payload.openedDate || todayStr() : '';
    const stock = Math.max(0, Math.round(Number(payload.stock) || 0));
    const lowStockThreshold = Math.max(0, Math.round(Number(payload.lowStockThreshold) || 0));

    const baseObj = {
      name: payload.name.trim(),
      category: INVENTORY_CATEGORIES.includes(payload.category) ? payload.category : '其他',
      imageUrl: (payload.imageUrl || '').trim(),
      stock,
      lowStockThreshold,
      paoValue,
      paoUnit,
      status,
      openedDate,
      expiryDate: payload.expiryDate || '',
      purchaseDate: payload.purchaseDate || '',
      priceTWD: Number(payload.priceTWD) || 0,
      priceUSD: Number(payload.priceUSD) || 0,
      storeName: (payload.storeName || '').trim(),
      notes: (payload.notes || '').trim(),
      reminderDays:
        payload.reminderDays === '' || payload.reminderDays === undefined || payload.reminderDays === null
          ? DEFAULT_REMINDER_DAYS
          : Math.min(365, Math.max(0, Math.round(Number(payload.reminderDays) || 0)))
    };

    baseObj.nextDueDate = payload.nextDueDate || computeInventoryDueDate(baseObj);

    if (payload.id) {
      const idx = this.data.inventory.findIndex((i) => i.id === payload.id);
      if (idx !== -1) {
        this.data.inventory[idx] = {
          ...this.data.inventory[idx],
          ...baseObj
        };
        this.save();
        return this.data.inventory[idx];
      }
    }

    const item = {
      id: createId('inv'),
      ...baseObj,
      createdAt: new Date().toISOString()
    };
    this.data.inventory.unshift(item);
    this.save();
    return item;
  }

  deleteInventory(id) {
    this.data.inventory = this.data.inventory.filter((i) => i.id !== id);
    this.save();
  }

  getMissingImageInventoryItems() {
    return this.data.inventory.filter((item) => {
      const url = (item.imageUrl || '').trim();
      return !url || url.startsWith('data:image/svg+xml');
    });
  }

  /**
   * 取得已過期／進入提醒期的庫存品（依剩餘天數由少到多排序）
   * @returns {Array<{ item: object, reminder: ReturnType<typeof getInventoryReminder> }>}
   */
  getExpiryReminders() {
    return this.data.inventory
      .map((item) => ({ item, reminder: getInventoryReminder(item) }))
      .filter(({ reminder }) => reminder.level === 'expired' || reminder.level === 'soon')
      .sort((a, b) => a.reminder.days - b.reminder.days);
  }

  updateInventoryImage(id, imageUrl) {
    const item = this.data.inventory.find((i) => i.id === id);
    if (!item) return null;
    item.imageUrl = (imageUrl || '').trim();
    this.save();
    return item;
  }

  restockInventory(id, qty = 1, { amount = 0, storeName = '', receiptImage = '', date = todayStr(), notes = '', logHistory = false } = {}) {
    const item = this.data.inventory.find((i) => i.id === id);
    if (!item) return null;
    const addQty = Math.max(1, Math.round(Number(qty) || 1));
    item.stock = Math.max(0, (Number(item.stock) || 0) + addQty);

    if (logHistory || amount > 0 || receiptImage) {
      this.addHistoryRecord({
        targetType: 'inventory',
        targetId: item.id,
        targetName: item.name,
        actionType: 'purchase',
        date,
        amount,
        quantity: addQty,
        storeName,
        receiptImage,
        notes: notes || `補貨 +${addQty}`
      });
    } else {
      this.save();
    }
    return item;
  }

  openInventoryBottle(id, date = todayStr()) {
    const item = this.data.inventory.find((i) => i.id === id);
    if (!item) return null;

    if (item.stock > 0) {
      item.stock = Math.max(0, item.stock - 1);
    }
    item.status = 'in_use';
    item.openedDate = date;
    item.nextDueDate = computeInventoryDueDate(item);

    this.addHistoryRecord({
      targetType: 'inventory',
      targetId: item.id,
      targetName: item.name,
      actionType: 'open',
      date,
      amount: 0,
      quantity: 1,
      notes: '開封啟用，開始 PAO 效期倒數'
    });
    return item;
  }

  /**
   * 首頁快捷「完成 / 更換」或庫存「空瓶 / 更換」
   */
  replaceInventoryItem(id, { openNewOne = true, amount = 0, notes = '', date = todayStr() } = {}) {
    const item = this.data.inventory.find((i) => i.id === id);
    if (!item) return null;

    const hadStock = item.stock > 0;
    if (openNewOne) {
      item.stock = Math.max(0, (Number(item.stock) || 0) - 1);
      item.status = 'in_use';
      item.openedDate = date;
      item.nextDueDate = computeInventoryDueDate(item);
    } else {
      item.status = 'unopened';
      item.openedDate = '';
      item.nextDueDate = computeInventoryDueDate(item);
    }

    const defaultNote = openNewOne
      ? hadStock
        ? '更換／開封新的一份（未拆封庫存 -1）'
        : '完成更換並重啟週期（目前無未拆封備貨，庫存維持 0）'
      : '已用完空瓶（尚未拆封新品）';

    this.addHistoryRecord({
      targetType: 'inventory',
      targetId: item.id,
      targetName: item.name,
      actionType: 'replace',
      date,
      amount,
      quantity: 1,
      notes: notes || defaultNote
    });
    return item;
  }

  /* ========================= History CRUD ========================= */

  getHistoryForTarget(targetType, targetId) {
    return this.data.history
      .filter((h) => h.targetType === targetType && h.targetId === targetId)
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  addHistoryRecord(payload) {
    const rec = {
      id: createId('his'),
      targetType: payload.targetType || 'inventory',
      targetId: payload.targetId || '',
      targetName: (payload.targetName || '').trim(),
      actionType: payload.actionType || 'complete',
      date: payload.date || todayStr(),
      amount: Math.max(0, Math.round(Number(payload.amount) || 0)),
      quantity: Math.max(1, Math.round(Number(payload.quantity) || 1)),
      storeName: (payload.storeName || '').trim(),
      receiptImage: payload.receiptImage || '',
      notes: (payload.notes || '').trim(),
      createdAt: new Date().toISOString()
    };
    this.data.history.unshift(rec);
    this.save();
    return rec;
  }

  updateHistoryRecord(id, updates) {
    const idx = this.data.history.findIndex((h) => h.id === id);
    if (idx === -1) return null;
    this.data.history[idx] = {
      ...this.data.history[idx],
      date: updates.date || this.data.history[idx].date,
      amount: Math.max(0, Math.round(Number(updates.amount) || 0)),
      storeName: updates.storeName !== undefined ? updates.storeName.trim() : this.data.history[idx].storeName,
      notes: updates.notes !== undefined ? updates.notes.trim() : this.data.history[idx].notes,
      receiptImage: updates.receiptImage !== undefined ? updates.receiptImage : this.data.history[idx].receiptImage
    };
    this.save();
    return this.data.history[idx];
  }

  deleteHistoryRecord(id) {
    this.data.history = this.data.history.filter((h) => h.id !== id);
    this.save();
  }

  /* ========================= Receipt Batch Import ========================= */

  commitReceiptBatch({ purchaseDate, storeName, receiptImage, rows }) {
    const date = purchaseDate || todayStr();
    const store = (storeName || '').trim();
    let updatedCount = 0;
    let createdCount = 0;

    for (const row of rows) {
      const name = (row.name || '').trim();
      if (!name) continue;
      const qty = Math.max(1, Math.round(Number(row.quantity) || 1));
      const amount = Math.max(0, Math.round(Number(row.amount) || 0));

      if (row.mode === 'existing_inventory' && row.targetId) {
        const target = this.data.inventory.find((i) => i.id === row.targetId);
        if (target) {
          target.stock = Math.max(0, (Number(target.stock) || 0) + qty);
          this.data.history.unshift({
            id: createId('his'),
            targetType: 'inventory',
            targetId: target.id,
            targetName: target.name,
            actionType: 'purchase',
            date,
            amount,
            quantity: qty,
            storeName: store,
            receiptImage: receiptImage || '',
            notes: `發票入庫：${name} ×${qty}${store ? `（${store}）` : ''}`,
            createdAt: new Date().toISOString()
          });
          updatedCount += 1;
          continue;
        }
      }

      if (row.mode === 'existing_schedule' && row.targetId) {
        const sch = this.data.schedules.find((s) => s.id === row.targetId);
        if (sch) {
          this.data.history.unshift({
            id: createId('his'),
            targetType: 'schedule',
            targetId: sch.id,
            targetName: sch.name,
            actionType: 'complete',
            date,
            amount,
            quantity: qty,
            storeName: store,
            receiptImage: receiptImage || '',
            notes: `發票記帳：${name}${store ? `（${store}）` : ''}`,
            createdAt: new Date().toISOString()
          });
          updatedCount += 1;
          continue;
        }
      }

      // Create new inventory item
      const newInv = {
        id: createId('inv'),
        name,
        category: INVENTORY_CATEGORIES.includes(row.category) ? row.category : '日用品',
        imageUrl: '',
        stock: qty,
        lowStockThreshold: 1,
        paoValue: 12,
        paoUnit: 'month',
        status: 'unopened',
        openedDate: '',
        expiryDate: '',
        purchaseDate: date,
        priceTWD: amount,
        storeName: store,
        notes: store ? `購自 ${store}` : '透過發票記帳建立',
        createdAt: new Date().toISOString()
      };
      newInv.nextDueDate = computeInventoryDueDate(newInv);
      this.data.inventory.unshift(newInv);

      this.data.history.unshift({
        id: createId('his'),
        targetType: 'inventory',
        targetId: newInv.id,
        targetName: newInv.name,
        actionType: 'purchase',
        date,
        amount,
        quantity: qty,
        storeName: store,
        receiptImage: receiptImage || '',
        notes: `發票新建入庫 ×${qty}${store ? `（${store}）` : ''}`,
        createdAt: new Date().toISOString()
      });
      createdCount += 1;
    }

    this.save();
    return { updatedCount, createdCount };
  }

  /* ========================= Backup Export & Dual-Format Import ========================= */

  exportBackupJson({ excludeApiKey = true } = {}) {
    const payload = {
      appName: '日程管家',
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      theme: this.getTheme(),
      fontScale: this.getFontScale(),
      data: this.data
    };
    if (!excludeApiKey) {
      const key = this.getApiKey();
      if (key) payload.geminiApiKey = key;
      const gsearch = this.getGoogleSearchConfig();
      if (gsearch.apiKey) payload.googleSearchApiKey = gsearch.apiKey;
      if (gsearch.cx) payload.googleSearchCx = gsearch.cx;
    }
    return JSON.stringify(payload, null, 2);
  }

  detectImportFormat(parsed) {
    if (!parsed || typeof parsed !== 'object') return 'invalid';
    // Full backup format
    const core = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (Array.isArray(core.schedules) && Array.isArray(core.inventory)) {
      return 'full_backup';
    }
    // Skincare / shopping haul template format (e.g. Olive Young 2026 AWARDS)
    if (Array.isArray(parsed.items) && parsed.items.length > 0 && parsed.items[0]?.name) {
      return 'skincare_template';
    }
    return 'invalid';
  }

  importFullBackup(parsed) {
    const core = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    this.data = {
      version: APP_VERSION,
      updatedAt: new Date().toISOString(),
      schedules: Array.isArray(core.schedules) ? core.schedules : [],
      inventory: Array.isArray(core.inventory)
        ? core.inventory.map((it) => ({
            ...it,
            nextDueDate: it.nextDueDate || computeInventoryDueDate(it)
          }))
        : [],
      history: Array.isArray(core.history) ? core.history : []
    };

    if (typeof parsed.geminiApiKey === 'string' && parsed.geminiApiKey.trim()) {
      localStorage.setItem(API_KEY_STORAGE, parsed.geminiApiKey.trim());
    }
    if (typeof parsed.googleSearchApiKey === 'string' && parsed.googleSearchApiKey.trim()) {
      localStorage.setItem(GOOGLE_SEARCH_KEY_STORAGE, parsed.googleSearchApiKey.trim());
    }
    if (typeof parsed.googleSearchCx === 'string' && parsed.googleSearchCx.trim()) {
      localStorage.setItem(GOOGLE_SEARCH_CX_STORAGE, parsed.googleSearchCx.trim());
    }
    if (parsed.fontScale && FONT_SCALE_OPTIONS.some((o) => o.key === parsed.fontScale)) {
      this.setFontScale(parsed.fontScale);
    }
    if (parsed.theme === 'dark' || parsed.theme === 'light') {
      this.setTheme(parsed.theme);
    } else {
      this.save();
    }
    return {
      schedules: this.data.schedules.length,
      inventory: this.data.inventory.length,
      history: this.data.history.length
    };
  }

  /**
   * 合併匯入「保養品庫存明細範本 JSON」（支援 Olive Young 2026 AWARDS 格式）
   */
  importSkincareTemplate(parsed) {
    const storeName = (parsed.storeName || '明細匯入').trim();
    const defaultDate = parsed.exportDate || todayStr();
    let added = 0;
    let updated = 0;
    let totalAddedTWD = 0;

    for (const raw of parsed.items || []) {
      const id = raw.id || createId('tpl');
      const category = INVENTORY_CATEGORIES.includes(raw.category) ? raw.category : '其他';
      const paoValue = Number(raw.paoMonths ?? raw.paoValue ?? 12);
      const paoUnit = raw.paoUnit || 'month';
      const status = raw.status === 'in_use' ? 'in_use' : 'unopened';
      const purchaseDate = raw.purchaseDate || defaultDate;
      const priceTWD = Math.max(0, Math.round(Number(raw.priceTWD) || 0));
      const priceUSD = Number(raw.priceUSD) || 0;
      const stock = Math.max(0, Math.round(Number(raw.stock) || 1));
      const lowStockThreshold = Math.max(0, Math.round(Number(raw.lowStockThreshold ?? 0)));

      const mapped = {
        id,
        name: String(raw.name || '').trim(),
        category,
        imageUrl: (raw.imageUrl || '').trim(),
        stock,
        lowStockThreshold,
        paoValue,
        paoUnit,
        status,
        openedDate: status === 'in_use' ? raw.openedDate || purchaseDate : '',
        expiryDate: raw.expiryDate || '',
        purchaseDate,
        priceTWD,
        priceUSD,
        storeName,
        notes: (raw.notes || '').trim(),
        createdAt: new Date().toISOString()
      };
      mapped.nextDueDate = computeInventoryDueDate(mapped);

      const existingIdx = this.data.inventory.findIndex((i) => i.id === id);
      if (existingIdx !== -1) {
        this.data.inventory[existingIdx] = {
          ...this.data.inventory[existingIdx],
          ...mapped,
          imageUrl: this.data.inventory[existingIdx].imageUrl || mapped.imageUrl
        };
        updated += 1;
      } else {
        this.data.inventory.unshift(mapped);
        added += 1;
      }

      // Sync purchase record to history (dedupe by template history ID)
      const hisId = `his_tpl_${id}_${purchaseDate}`;
      const existingHis = this.data.history.find((h) => h.id === hisId);
      if (!existingHis && priceTWD > 0) {
        const usdNote = priceUSD ? `（約 US$ ${priceUSD.toFixed(2)}）` : '';
        this.data.history.unshift({
          id: hisId,
          targetType: 'inventory',
          targetId: id,
          targetName: mapped.name,
          actionType: 'purchase',
          date: purchaseDate,
          amount: priceTWD,
          quantity: stock,
          storeName,
          receiptImage: '',
          notes: `${storeName} 明細匯入${usdNote}${mapped.notes ? `・${mapped.notes}` : ''}`,
          createdAt: new Date().toISOString()
        });
        totalAddedTWD += priceTWD;
      }
    }

    this.save();
    return {
      storeName,
      added,
      updated,
      totalAddedTWD
    };
  }

  resetToSeedData() {
    this.data = createDefaultSeedData();
    this.save();
  }

  getStorageUsage() {
    let bytes = 0;
    for (const key of [STORAGE_KEY, API_KEY_STORAGE, THEME_STORAGE]) {
      const val = localStorage.getItem(key);
      if (val) bytes += (key.length + val.length) * 2; // UTF-16 approx
    }
    const kb = Math.round((bytes / 1024) * 10) / 10;
    const limitKB = 5120; // ~5MB typical browser quota
    const pct = Math.min(100, Math.round((kb / limitKB) * 100));
    return { kb, limitKB, pct };
  }
}

export const store = new AppStore();
