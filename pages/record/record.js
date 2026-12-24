const store = require('../../utils/store');
const {
  formatInputAmount,
  parseYuanToCents,
  todayString
} = require('../../utils/format');

function withSelection(categories, selectedKey) {
  const exists = categories.some((item) => item.key === selectedKey);
  const targetKey = exists ? selectedKey : categories[0].key;
  return categories.map((item) => ({
    ...item,
    selected: item.key === targetKey
  }));
}

Page({
  data: {
    isEditing: false,
    recordId: '',
    transactionType: 'expense',
    categories: [],
    selectedCategory: '',
    amount: '',
    date: '',
    note: '',
    createdAt: 0,
    saving: false
  },

  onLoad(options) {
    const existing = options.id ? store.getTransaction(options.id) : null;
    const type = existing
      ? existing.type
      : options.type === 'income'
        ? 'income'
        : 'expense';
    const sourceCategories = type === 'income'
      ? store.INCOME_CATEGORIES
      : store.EXPENSE_CATEGORIES;
    const requestedCategory = existing ? existing.category : options.category || sourceCategories[0].key;
    const categories = withSelection(sourceCategories, requestedCategory);
    const selectedCategory = categories.find((item) => item.selected).key;

    this.setData({
      isEditing: Boolean(existing),
      recordId: existing ? existing.id : '',
      transactionType: type,
      categories,
      selectedCategory,
      amount: existing ? formatInputAmount(existing.amount) : '',
      date: existing ? existing.date : todayString(),
      note: existing ? existing.note : '',
      createdAt: existing ? existing.createdAt : 0
    });

    wx.setNavigationBarTitle({
      title: existing ? '编辑记录' : '记一笔'
    });
  },

  changeType(event) {
    const type = event.currentTarget.dataset.type;
    if (type === this.data.transactionType) return;

    const sourceCategories = type === 'income'
      ? store.INCOME_CATEGORIES
      : store.EXPENSE_CATEGORIES;
    const categories = withSelection(sourceCategories, sourceCategories[0].key);
    this.setData({
      transactionType: type,
      categories,
      selectedCategory: categories[0].key
    });
  },

  chooseCategory(event) {
    const key = event.currentTarget.dataset.key;
    this.setData({
      selectedCategory: key,
      categories: withSelection(this.data.categories, key)
    });
  },

  onAmountInput(event) {
    this.setData({ amount: event.detail.value });
  },

  onDateChange(event) {
    this.setData({ date: event.detail.value });
  },

  onNoteInput(event) {
    this.setData({ note: event.detail.value });
  },

  saveRecord() {
    if (this.data.saving) return;
    const cents = parseYuanToCents(this.data.amount);
    if (cents == null || cents <= 0) {
      wx.showToast({
        title: '请输入正确金额',
        icon: 'none'
      });
      return;
    }

    this.setData({ saving: true });
    store.saveTransaction({
      id: this.data.recordId || undefined,
      type: this.data.transactionType,
      category: this.data.selectedCategory,
      amount: cents,
      date: this.data.date,
      note: this.data.note,
      createdAt: this.data.createdAt || undefined
    });

    wx.showToast({
      title: this.data.isEditing ? '修改已保存' : '已记账',
      icon: 'success',
      duration: 1000
    });
    setTimeout(() => {
      wx.navigateBack();
    }, 350);
  },

  deleteRecord() {
    if (!this.data.recordId) return;
    wx.showModal({
      title: '删除这笔记录？',
      content: '删除后，对应板块的已用额度和结余会同步恢复。',
      confirmText: '删除',
      confirmColor: '#D85D42',
      success: (result) => {
        if (!result.confirm) return;
        store.deleteTransaction(this.data.recordId);
        wx.showToast({
          title: '已删除',
          icon: 'success',
          duration: 800
        });
        setTimeout(() => {
          wx.navigateBack();
        }, 300);
      }
    });
  }
});
