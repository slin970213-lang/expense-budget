const store = require('../../utils/store');
const {
  currentMonth,
  formatMoney,
  monthLabel,
  parseYuanToCents
} = require('../../utils/format');

function preview(item, input) {
  const budgetCents = parseYuanToCents(input);
  const invalid = input !== '' && budgetCents == null;
  const budget = budgetCents == null ? 0 : budgetCents;
  const remaining = budget - item.spentCents;
  const hasBudget = budget > 0;
  const isOver = hasBudget && remaining < 0;

  let remainingText = '待设置额度';
  if (invalid) {
    remainingText = '金额格式不正确';
  } else if (hasBudget && isOver) {
    remainingText = `将超支 ${formatMoney(Math.abs(remaining))}`;
  } else if (hasBudget) {
    remainingText = `还剩 ${formatMoney(remaining)}`;
  } else if (item.spentCents > 0) {
    remainingText = `已支出 ${formatMoney(item.spentCents)}`;
  }

  return {
    ...item,
    budgetInput: input,
    hasBudget,
    invalid,
    isOver,
    budgetCents: budget,
    remainingCents: remaining,
    remainingText,
    progress: hasBudget ? Math.min(Math.round((item.spentCents / budget) * 100), 100) : 0
  };
}

function totals(items) {
  const valid = items.every((item) => !item.invalid);
  const totalBudget = valid
    ? items.reduce((sum, item) => sum + item.budgetCents, 0)
    : 0;
  const setCount = valid
    ? items.filter((item) => item.budgetCents > 0).length
    : 0;
  return {
    totalBudgetText: formatMoney(totalBudget),
    setCountText: `${setCount}/${items.length} 个板块已设置`
  };
}

Page({
  data: {
    monthLabel: '',
    items: [],
    totalBudgetText: '¥0',
    setCountText: ''
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    const month = currentMonth();
    const modules = store.getBudgetModules(month);
    const moduleMap = modules.reduce((result, item) => {
      result[item.key] = item;
      return result;
    }, {});
    const items = store.getBudgetInputs(month).map((item) => {
      const module = moduleMap[item.key] || {};
      return preview(
        {
          ...item,
          spentCents: module.spentCents || 0,
          spentText: module.spentText || formatMoney(0)
        },
        item.budgetInput
      );
    });

    this.setData({
      monthLabel: monthLabel(month),
      items,
      ...totals(items)
    });
  },

  onBudgetInput(event) {
    const index = Number(event.currentTarget.dataset.index);
    const items = this.data.items.slice();
    items[index] = preview(items[index], event.detail.value);
    this.setData({
      items,
      ...totals(items)
    });
  },

  save(event) {
    const inputs = this.data.items.reduce((result, item) => {
      result[item.key] = item.budgetInput;
      return result;
    }, {});
    const month = currentMonth();
    const result = store.saveBudgets(month, inputs);

    if (!result.ok) {
      wx.showToast({
        title: result.message,
        icon: 'none'
      });
      return;
    }

    this.refresh();
    wx.showToast({
      title: '额度已保存',
      icon: 'success',
      duration: 1000
    });
    setTimeout(() => {
      wx.switchTab({ url: '/pages/home/home' });
    }, 500);
  }
});
