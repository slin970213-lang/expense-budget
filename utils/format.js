function pad(value) {
  return String(value).padStart(2, '0');
}

function localDateParts(date) {
  return {
    year: date.getFullYear(),
    month: pad(date.getMonth() + 1),
    day: pad(date.getDate())
  };
}

function todayString(date = new Date()) {
  const parts = localDateParts(date);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function currentMonth(date = new Date()) {
  return todayString(date).slice(0, 7);
}

function shiftMonth(month, offset) {
  const [year, monthNumber] = month.split('-').map(Number);
  const shifted = new Date(year, monthNumber - 1 + offset, 1);
  return `${shifted.getFullYear()}-${pad(shifted.getMonth() + 1)}`;
}

function monthLabel(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return `${year}年${monthNumber}月`;
}

function shortMonthLabel(month) {
  const [, monthNumber] = month.split('-').map(Number);
  return `${monthNumber}月`;
}

function formatDate(dateString) {
  const [, month, day] = dateString.split('-').map(Number);
  return `${month}月${day}日`;
}

function formatNumber(cents) {
  const value = Math.abs(Number(cents) || 0) / 100;
  const hasFraction = Math.round(value * 100) % 100 !== 0;
  return value.toLocaleString('zh-CN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2
  });
}

function formatMoney(cents) {
  const number = Number(cents) || 0;
  const sign = number < 0 ? '-' : '';
  return `${sign}¥${formatNumber(number)}`;
}

function formatPlainMoney(cents) {
  const number = Number(cents) || 0;
  const sign = number < 0 ? '-' : '';
  return `${sign}${formatNumber(number)}`;
}

function formatInputAmount(cents) {
  if (!cents) return '';
  const value = Number(cents) / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function parseYuanToCents(value) {
  const normalized = String(value == null ? '' : value).trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const parts = normalized.split('.');
  const yuan = Number(parts[0]);
  const cents = Number(((parts[1] || '') + '00').slice(0, 2));
  const total = yuan * 100 + cents;
  if (!Number.isSafeInteger(total)) return null;
  return total;
}

module.exports = {
  currentMonth,
  formatDate,
  formatInputAmount,
  formatMoney,
  formatNumber,
  formatPlainMoney,
  monthLabel,
  parseYuanToCents,
  shiftMonth,
  shortMonthLabel,
  todayString
};
