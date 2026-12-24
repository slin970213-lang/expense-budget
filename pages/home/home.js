const store = require('../../utils/store');
const {
  currentMonth,
  monthLabel,
  shiftMonth
} = require('../../utils/format');

Page({
  data: {
    month: '',
    monthLabel: '',
    currentMonth: '',
    summary: {},
    modules: [],
    canGoNext: false
  },

  onLoad() {
    const month = currentMonth();
    this.setData({
      month,
      monthLabel: monthLabel(month),
      currentMonth: month,
      canGoNext: false
    });
  },

  onShow() {
    if (!this.data.month) {
      const month = currentMonth();
      this.setData({
        month,
        monthLabel: monthLabel(month),
        currentMonth: month,
        canGoNext: false
      });
    }
    this.refresh();
  },

  refresh() {
    const month = this.data.month || currentMonth();
    const summary = store.getMonthlySummary(month);
    const modules = store.getBudgetModules(month).map((item) => ({
      ...item,
      actionText: item.isOver ? '调整额度' : '记一笔'
    }));

    this.setData({
      monthLabel: monthLabel(month),
      currentMonth: currentMonth(),
      canGoNext: month < currentMonth(),
      summary,
      modules
    });
  },

  changeMonth(event) {
    const offset = Number(event.currentTarget.dataset.offset);
    if (offset > 0 && !this.data.canGoNext) return;
    const month = shiftMonth(this.data.month, offset);
    this.setData({ month });
    this.refresh();
  },

  goBudgets() {
    wx.switchTab({ url: '/pages/budgets/budgets' });
  },

  goRecords() {
    wx.switchTab({ url: '/pages/records/records' });
  },

  addRecord(event) {
    const type = event.currentTarget.dataset.type || 'expense';
    const category = event.currentTarget.dataset.category || '';
    const query = [`type=${type}`, category ? `category=${category}` : '']
      .filter(Boolean)
      .join('&');
    wx.navigateTo({ url: `/pages/record/record?${query}` });
  }
});
