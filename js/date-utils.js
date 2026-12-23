/**
 * 日期運算、PAO 效期倒數與花費統計工具
 */

export function todayStr() {
  const now = new Date();
  return formatDate(now);
}

export function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDate(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

export function addPeriod(dateStr, value, unit) {
  const base = parseDate(dateStr);
  const num = Number(value);
  if (!base || !Number.isFinite(num) || num <= 0) return '';

  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  if (unit === 'day') {
    d.setDate(d.getDate() + num);
  } else if (unit === 'week') {
    d.setDate(d.getDate() + num * 7);
  } else if (unit === 'month') {
    const origDay = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + num);
    const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(origDay, maxDay));
  }
  return formatDate(d);
}

export function addDaysOffset(daysOffset, baseDateStr = todayStr()) {
  const base = parseDate(baseDateStr) || new Date();
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + daysOffset);
  return formatDate(d);
}

/**
 * 計算 targetDateStr - baseDateStr 的整數天數差
 * 正數代表剩餘天數，0 代表今日到期，負數代表已過期天數
 */
export function diffDays(targetDateStr, baseDateStr = todayStr()) {
  const target = parseDate(targetDateStr);
  const base = parseDate(baseDateStr);
  if (!target || !base) return null;
  const msPerDay = 24 * 60 * 60 * 1000;
  const utcTarget = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  const utcBase = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
  return Math.round((utcTarget - utcBase) / msPerDay);
}

export function computeInventoryDueDate(item) {
  if (!item) return '';
  if (item.status === 'in_use' && item.openedDate) {
    const paoVal = Number(item.paoValue || 0);
    const paoUnit = item.paoUnit || 'month';
    const paoDue = paoVal > 0 ? addPeriod(item.openedDate, paoVal, paoUnit) : '';
    const exp = item.expiryDate || '';
    if (paoDue && exp) {
      return paoDue <= exp ? paoDue : exp;
    }
    return paoDue || exp || '';
  }
  return item.expiryDate || '';
}

export function getPaoStats(item) {
  if (!item || item.status !== 'in_use' || !item.openedDate) {
    return null;
  }
  const today = todayStr();
  const openedDiff = diffDays(today, item.openedDate);
  const daysOpened = Math.max(1, (openedDiff ?? 0) + 1);
  const dueDate = item.nextDueDate || computeInventoryDueDate(item);
  const remainingDays = dueDate ? diffDays(dueDate, today) : null;
  const totalSpan = dueDate ? Math.max(1, diffDays(dueDate, item.openedDate) || 1) : null;

  let progressPct = 0;
  if (totalSpan !== null && remainingDays !== null) {
    const elapsed = totalSpan - remainingDays;
    progressPct = Math.min(100, Math.max(4, Math.round((elapsed / totalSpan) * 100)));
  }

  let level = 'normal';
  if (remainingDays !== null) {
    if (remainingDays < 0) level = 'danger';
    else if (remainingDays <= 14) level = 'warning';
  }

  return {
    daysOpened,
    dueDate,
    remainingDays,
    progressPct,
    level
  };
}

export function formatDueLabel(days) {
  if (days === null || days === undefined) return '尚未設定';
  if (days < 0) return `已過期 ${Math.abs(days)} 天`;
  if (days === 0) return '今天到期';
  return `剩餘 ${days} 天`;
}

export function formatPeriodLabel(value, unit) {
  const unitMap = { day: '天', week: '週', month: '個月' };
  return `每 ${value} ${unitMap[unit] || unit}`;
}

export function formatPaoLabel(value, unit) {
  if (!value) return '未設效期';
  return unit === 'day' ? `${value} 天` : `${value} 個月`;
}

export function formatCurrency(amount) {
  const num = Math.round(Number(amount) || 0);
  return `NT$ ${num.toLocaleString('zh-TW')}`;
}

export function calculateSpending(historyList = []) {
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;

  let monthTotal = 0;
  let monthSchedule = 0;
  let monthInventory = 0;
  let yearTotal = 0;
  let yearSchedule = 0;
  let yearInventory = 0;

  for (const record of historyList) {
    const amt = Number(record.amount) || 0;
    if (amt <= 0 || !record.date) continue;
    const d = parseDate(record.date);
    if (!d) continue;

    if (d.getFullYear() === curYear) {
      yearTotal += amt;
      if (record.targetType === 'schedule') yearSchedule += amt;
      else yearInventory += amt;

      if (d.getMonth() + 1 === curMonth) {
        monthTotal += amt;
        if (record.targetType === 'schedule') monthSchedule += amt;
        else monthInventory += amt;
      }
    }
  }

  return {
    curYear,
    curMonth,
    monthTotal,
    monthSchedule,
    monthInventory,
    yearTotal,
    yearSchedule,
    yearInventory
  };
}

export function formatTodayChinese() {
  const now = new Date();
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  return `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日（週${weekdays[now.getDay()]}）`;
}

/** 庫存品預設提前提醒天數 */
export const DEFAULT_REMINDER_DAYS = 7;

/**
 * 計算庫存品的到期提醒狀態
 * 使用中：以「預計到期/更換日」（PAO 與 EXP 取早者）為準；未拆封：以有效日期 EXP 為準
 * @param {object} item
 * @returns {{ dueDate: string, days: number|null, level: 'expired'|'soon'|'ok'|'none', reminderDays: number, basis: string }}
 */
export function getInventoryReminder(item) {
  const reminderDays = Number.isFinite(Number(item?.reminderDays)) && item?.reminderDays !== ''
    ? Math.max(0, Number(item.reminderDays))
    : DEFAULT_REMINDER_DAYS;
  if (!item) return { dueDate: '', days: null, level: 'none', reminderDays, basis: '' };

  let dueDate = '';
  let basis = '';
  if (item.status === 'in_use') {
    dueDate = item.nextDueDate || computeInventoryDueDate(item);
    basis = '開封效期';
  } else {
    dueDate = item.expiryDate || '';
    basis = '有效日期';
  }
  if (!dueDate) return { dueDate: '', days: null, level: 'none', reminderDays, basis };

  const days = diffDays(dueDate);
  let level = 'ok';
  if (days < 0) level = 'expired';
  else if (days <= reminderDays) level = 'soon';
  return { dueDate, days, level, reminderDays, basis };
}
