const {
  currentMonth,
  formatInputAmount,
  formatMoney,
  monthLabel,
  parseYuanToCents
} = require('./format');

const STORAGE_KEY = 'income_expense_budget_state_v1';
const STATE_VERSION = 1;

const EXPENSE_CATEGORIES = [
  {
    key: 'daily',
    label: '日常支出',
    shortLabel: '日常',
    description: '餐饮、交通、购物与生活开销',
    icon: '日',
    tone: 'mint'
  },
  {
    key: 'repayment',
    label: '房贷/还款',
    shortLabel: '还款',
    description: '房贷、信用卡及其他固定还款',
    icon: '贷',
    tone: 'sky'
  },
  {
    key: 'travel',
    label: '出差',
    shortLabel: '出差',
    description: '差旅交通、住宿与外出补助',
    icon: '差',
    tone: 'sand'
  }
];

const INCOME_CATEGORIES = [
  {
    key: 'salary',
    label: '工资薪酬',
    shortLabel: '工资',
    description: '工资、津贴与绩效',
    icon: '薪',
    tone: 'green'
  },
  {
    key: 'bonus',
    label: '奖金',
    shortLabel: '奖金',
    description: '年终奖与项目奖金',
    icon: '奖',
    tone: 'amber'
  },
  {
    key: 'sidejob',
    label: '副业/兼职',
    shortLabel: '副业',
    description: '兼职、外包与副业所得',
    icon: '副',
    tone: 'violet'
  },
  {
    key: 'other_income',
    label: '其他收入',
    shortLabel: '其他',
    description: '报销、利息及其他入账',
    icon: '收',
    tone: 'blue'
  }
];

const ALL_CATEGORIES = EXPENSE_CATEGORIES.concat(INCOME_CATEGORIES);

function emptyBudgets() {
  return EXPENSE_CATEGORIES.reduce((result, category) => {
    result[category.key] = 0;
    return result;
  }, {});
}

function createInitialState() {
  return {
    version: STATE_VERSION,
    budgetsByMonth: {},
    transactions: []
  };
}

function getWx() {
  if (typeof wx === 'undefined') {
    throw new Error('微信运行时不可用');
  }
  return wx;
}

function normalizeState(raw) {
  const initial = createInitialState();
  if (!raw || typeof raw !== 'object') return initial;

  const budgetsByMonth = {};
  const sourceBudgets = raw.budgetsByMonth && typeof raw.budgetsByMonth === 'object'
    ? raw.budgetsByMonth
    : {};
  Object.keys(sourceBudgets).forEach((month) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
    const source = sourceBudgets[month];
    if (!source || typeof source !== 'object') return;
    const monthBudgets = emptyBudgets();
    EXPENSE_CATEGORIES.forEach((category) => {
      const value = Number(source[category.key]);
      monthBudgets[category.key] =
        Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
    });
    budgetsByMonth[month] = monthBudgets;
  });

  const validCategoryKeys = new Set(ALL_CATEGORIES.map((category) => category.key));
  const transactions = Array.isArray(raw.transactions)
    ? raw.transactions
        .filter((item) => {
          if (!item || !validCategoryKeys.has(item.category)) return false;
          if (!['expense', 'income'].includes(item.type)) return false;
          if (!Number.isSafeInteger(Number(item.amount)) || Number(item.amount) <= 0) return false;
          return /^\d{4}-\d{2}-\d{2}$/.test(String(item.date || ''));
        })
        .map((item) => ({
          id: String(item.id || createId()),
          type: item.type,
          category: item.category,
          amount: Number(item.amount),
          date: item.date,
          note: String(item.note || '').slice(0, 80),
          createdAt: Number(item.createdAt) || Date.now()
        }))
    : [];

  return {
    version: STATE_VERSION,
    budgetsByMonth,
    transactions
  };
}

function getState() {
  const runtime = getWx();
  try {
    const raw = runtime.getStorageSync(STORAGE_KEY);
    return normalizeState(raw);
  } catch (error) {
    return createInitialState();
  }
}

function saveState(state) {
  const normalized = normalizeState(state);
  getWx().setStorageSync(STORAGE_KEY, normalized);
  return normalized;
}

function createId() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function getCategory(type, key) {
  const collection = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  return collection.find((item) => item.key === key) || collection[0];
}

function categoryByKey(key) {
  return ALL_CATEGORIES.find((item) => item.key === key) || null;
}

function getTransactions(filters = {}) {
  const month = filters.month || currentMonth();
  const type = filters.type || 'all';

  return getState()
    .transactions.filter((item) => {
      const inMonth = item.date.slice(0, 7) === month;
      const matchType = type === 'all' || item.type === type;
      return inMonth && matchType;
    })
    .sort((a, b) => {
      const dateCompare = b.date.localeCompare(a.date);
      return dateCompare !== 0 ? dateCompare : b.createdAt - a.createdAt;
    });
}

function getTransaction(id) {
  return getState().transactions.find((item) => item.id === id) || null;
}

function saveTransaction(input) {
  const state = getState();
  const category = getCategory(input.type, input.category);
  const record = {
    id: input.id || createId(),
    type: input.type === 'income' ? 'income' : 'expense',
    category: category.key,
    amount: Math.round(Number(input.amount)),
    date: input.date,
    note: String(input.note || '').trim().slice(0, 80),
    createdAt: Number(input.createdAt) || Date.now()
  };

  const index = state.transactions.findIndex((item) => item.id === record.id);
  if (index >= 0) {
    state.transactions[index] = {
      ...state.transactions[index],
      ...record,
      createdAt: state.transactions[index].createdAt
    };
  } else {
    state.transactions.push(record);
  }
  saveState(state);
  return record;
}

function deleteTransaction(id) {
  const state = getState();
  const before = state.transactions.length;
  state.transactions = state.transactions.filter((item) => item.id !== id);
  if (state.transactions.length !== before) saveState(state);
  return state.transactions.length !== before;
}

function getBudgetsForMonth(state, month) {
  const budgets = state.budgetsByMonth[month];
  if (!budgets) return emptyBudgets();
  return {
    daily: budgets.daily || 0,
    repayment: budgets.repayment || 0,
    travel: budgets.travel || 0
  };
}

function getBudgetInputs(month = currentMonth()) {
  const budgets = getBudgetsForMonth(getState(), month);
  return EXPENSE_CATEGORIES.map((category) => ({
    ...category,
    budgetCents: budgets[category.key],
    budgetInput: formatInputAmount(budgets[category.key])
  }));
}

function saveBudgets(month, inputs) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ''))) {
    return {
      ok: false,
      field: '',
      message: '月份格式不正确'
    };
  }
  const state = getState();
  const budgets = emptyBudgets();

  for (const category of EXPENSE_CATEGORIES) {
    const rawValue = String(inputs[category.key] == null ? '' : inputs[category.key]).trim();
    const cents = rawValue ? parseYuanToCents(rawValue) : 0;
    if (cents == null) {
      return {
        ok: false,
        field: category.key,
        message: `${category.label}的额度格式不正确`
      };
    }
    budgets[category.key] = cents;
  }

  state.budgetsByMonth[month] = budgets;
  saveState(state);
  return { ok: true };
}

function getMonthlySummary(month = currentMonth()) {
  const state = getState();
  const budgets = getBudgetsForMonth(state, month);
  const transactions = state.transactions.filter((item) => item.date.slice(0, 7) === month);
  const incomeCents = transactions
    .filter((item) => item.type === 'income')
    .reduce((sum, item) => sum + item.amount, 0);
  const expenseCents = transactions
    .filter((item) => item.type === 'expense')
    .reduce((sum, item) => sum + item.amount, 0);
  const balanceCents = incomeCents - expenseCents;

  const totalBudgetCents = EXPENSE_CATEGORIES.reduce(
    (sum, category) => sum + budgets[category.key],
    0
  );
  const budgetSetCount = EXPENSE_CATEGORIES.filter(
    (category) => budgets[category.key] > 0
  ).length;
  const totalRemainingCents = EXPENSE_CATEGORIES.reduce((sum, category) => {
    const spent = transactions
      .filter((item) => item.type === 'expense' && item.category === category.key)
      .reduce((amount, item) => amount + item.amount, 0);
    return sum + budgets[category.key] - spent;
  }, 0);

  return {
    month,
    monthLabel: monthLabel(month),
    incomeCents,
    expenseCents,
    balanceCents,
    totalBudgetCents,
    budgetSetCount,
    totalRemainingCents,
    incomeText: formatMoney(incomeCents),
    expenseText: formatMoney(expenseCents),
    balanceText: formatMoney(balanceCents),
    totalBudgetText: formatMoney(totalBudgetCents),
    totalRemainingText: formatMoney(totalRemainingCents),
    hasBudget: budgetSetCount > 0,
    isOverBudget: totalRemainingCents < 0
  };
}

function getBudgetModules(month = currentMonth()) {
  const state = getState();
  const budgets = getBudgetsForMonth(state, month);
  return EXPENSE_CATEGORIES.map((category) => {
    const budgetCents = budgets[category.key];
    const spentCents = state.transactions
      .filter(
        (item) =>
          item.type === 'expense' &&
          item.category === category.key &&
          item.date.slice(0, 7) === month
      )
      .reduce((sum, item) => sum + item.amount, 0);
    const remainingCents = budgetCents - spentCents;
    const rawProgress = budgetCents > 0 ? Math.round((spentCents / budgetCents) * 100) : 0;
    const isOver = remainingCents < 0;
    const hasBudget = budgetCents > 0;

    let stateText = '待设置额度';
    if (hasBudget && isOver) {
      stateText = `超支 ${formatMoney(Math.abs(remainingCents))}`;
    } else if (hasBudget) {
      stateText = `还剩 ${formatMoney(remainingCents)}`;
    } else if (spentCents > 0) {
      stateText = `已支出 ${formatMoney(spentCents)}`;
    }

    return {
      ...category,
      budgetCents,
      spentCents,
      remainingCents,
      budgetText: hasBudget ? formatMoney(budgetCents) : '未设置',
      spentText: formatMoney(spentCents),
      remainingText: formatMoney(remainingCents),
      stateText,
      progress: Math.min(Math.max(rawProgress, 0), 100),
      progressText: hasBudget ? `已用 ${rawProgress}%` : '尚未设置',
      hasBudget,
      isOver
    };
  });
}

function decorateTransactions(transactions) {
  return transactions.map((item) => {
    const category = categoryByKey(item.category) || {};
    return {
      ...item,
      categoryLabel: category.label || '其他',
      categoryIcon: category.icon || '其',
      categoryTone: category.tone || 'mint',
      noteText: item.note || '无备注',
      dateText: item.date.slice(5).replace('-', '月') + '日',
      amountText: `${item.type === 'income' ? '+' : '-'}${formatMoney(item.amount)}`
    };
  });
}

module.exports = {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  STORAGE_KEY,
  categoryByKey,
  decorateTransactions,
  deleteTransaction,
  getBudgetInputs,
  getBudgetModules,
  getCategory,
  getMonthlySummary,
  getState,
  getTransaction,
  getTransactions,
  normalizeState,
  saveBudgets,
  saveState,
  saveTransaction
};
