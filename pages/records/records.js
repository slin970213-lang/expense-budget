const store = require('../../utils/store');
const {
  currentMonth,
  monthLabel,
  shiftMonth
} = require('../../utils/format');

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function dateHeading(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()];
  return `${month}月${day}日 · ${weekday}`;
}

function groupByDate(items) {
  const groups = [];
  items.forEach((item) => {
    const last = groups[groups.length - 1];
    if (!last || last.date !== item.date) {
      groups.push({
        date: item.date,
        heading: dateHeading(item.date),
        items: [item]
      });
    } else {
      last.items.push(item);
    }
  });
  return groups;
}

Page({
  data: {
    month: '',
    monthLabel: '',
    canGoNext: false,
    filter: 'all',
    filters: [
      { key: 'all', label: '全部' },
      { key: 'expense', label: '支出' },
      { key: 'income', label: '收入' }
    ],
    summary: {},
    groups: [],
    countText: '共 0 笔'
  },

  onLoad() {
    const month = currentMonth();
    this.setData({
      month,
      monthLabel: monthLabel(month)
    });
  },

  onShow() {
    if (!this.data.month) {
      this.setData({
        month: currentMonth(),
        monthLabel: monthLabel(currentMonth())
      });
    }
    this.refresh();
  },

  refresh() {
    const month = this.data.month;
    const summary = store.getMonthlySummary(month);
    const transactions = store.decorateTransactions(
      store.getTransactions({
        month,
        type: this.data.filter
      })
    );

    this.setData({
      monthLabel: monthLabel(month),
      canGoNext: month < currentMonth(),
      summary,
      groups: groupByDate(transactions),
      countText: `共 ${transactions.length} 笔`
    });
  },

  changeMonth(event) {
    const offset = Number(event.currentTarget.dataset.offset);
    if (offset > 0 && !this.data.canGoNext) return;
    this.setData({ month: shiftMonth(this.data.month, offset) });
    this.refresh();
  },

  changeFilter(event) {
    const filter = event.currentTarget.dataset.filter;
    if (filter === this.data.filter) return;
    this.setData({ filter });
    this.refresh();
  },

  addRecord() {
    wx.navigateTo({ url: '/pages/record/record?type=expense' });
  },

  editRecord(event) {
    const id = event.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/record/record?id=${encodeURIComponent(id)}` });
  }
});
