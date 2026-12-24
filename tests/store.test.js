const assert = require('node:assert/strict');

const memory = {};
global.wx = {
  getStorageSync(key) {
    return memory[key];
  },
  setStorageSync(key, value) {
    memory[key] = JSON.parse(JSON.stringify(value));
  }
};

const format = require('../utils/format');
const store = require('../utils/store');

function reset() {
  Object.keys(memory).forEach((key) => delete memory[key]);
}

function run(name, test) {
  reset();
  test();
  console.log(`✓ ${name}`);
}

run('金额文本会准确转换为分', () => {
  assert.equal(format.parseYuanToCents('123.45'), 12345);
  assert.equal(format.parseYuanToCents('0.1'), 10);
  assert.equal(format.parseYuanToCents('88'), 8800);
  assert.equal(format.parseYuanToCents('12.345'), null);
  assert.equal(format.parseYuanToCents('-5'), null);
  assert.equal(format.formatMoney(123456), '¥1,234.56');
});

run('首次打开时生成空白账本', () => {
  const state = store.getState();
  assert.deepEqual(state.budgetsByMonth, {});
  assert.deepEqual(state.transactions, []);
});

run('额度设置会拒绝错误金额并保存正确额度', () => {
  const invalid = store.saveBudgets('2026-12', {
    daily: '12.999',
    repayment: '5000',
    travel: ''
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.field, 'daily');

  const saved = store.saveBudgets('2026-12', {
    daily: '3000',
    repayment: '5000.50',
    travel: '1000'
  });
  assert.equal(saved.ok, true);
  assert.deepEqual(store.getState().budgetsByMonth['2026-12'], {
    daily: 300000,
    repayment: 500050,
    travel: 100000
  });
  assert.equal(store.getMonthlySummary('2026-11').totalBudgetCents, 0);
});

run('收支记录会汇总到对应月份和预算模块', () => {
  store.saveBudgets('2026-12', {
    daily: '3000',
    repayment: '5000',
    travel: '1000'
  });
  store.saveTransaction({
    type: 'expense',
    category: 'daily',
    amount: 12050,
    date: '2026-12-24',
    note: '午餐和日用品'
  });
  store.saveTransaction({
    type: 'expense',
    category: 'repayment',
    amount: 500000,
    date: '2026-12-20',
    note: '本月房贷'
  });
  store.saveTransaction({
    type: 'expense',
    category: 'travel',
    amount: 20000,
    date: '2026-12-12',
    note: '高铁票'
  });
  store.saveTransaction({
    type: 'income',
    category: 'salary',
    amount: 800000,
    date: '2026-12-10',
    note: '工资'
  });
  store.saveTransaction({
    type: 'income',
    category: 'sidejob',
    amount: 50000,
    date: '2026-12-18',
    note: '设计稿'
  });
  store.saveTransaction({
    type: 'expense',
    category: 'daily',
    amount: 99900,
    date: '2026-11-30',
    note: '上个月消费'
  });

  const summary = store.getMonthlySummary('2026-12');
  assert.equal(summary.incomeCents, 850000);
  assert.equal(summary.expenseCents, 532050);
  assert.equal(summary.balanceCents, 317950);
  assert.equal(summary.totalBudgetCents, 900000);
  assert.equal(summary.totalRemainingCents, 367950);

  const modules = store.getBudgetModules('2026-12');
  const daily = modules.find((item) => item.key === 'daily');
  assert.equal(daily.spentCents, 12050);
  assert.equal(daily.remainingCents, 287950);
  assert.equal(daily.progress, 4);
});

run('超额支出会明确标记为超支', () => {
  store.saveBudgets('2026-12', {
    daily: '100',
    repayment: '0',
    travel: '0'
  });
  store.saveTransaction({
    type: 'expense',
    category: 'daily',
    amount: 12850,
    date: '2026-12-24'
  });

  const daily = store.getBudgetModules('2026-12').find((item) => item.key === 'daily');
  assert.equal(daily.isOver, true);
  assert.equal(daily.remainingCents, -2850);
  assert.equal(daily.progress, 100);
  assert.equal(daily.stateText, '超支 ¥28.50');
});

run('编辑和删除记录会同步更新预算', () => {
  store.saveBudgets('2026-12', {
    daily: '1000',
    repayment: '0',
    travel: '0'
  });
  const record = store.saveTransaction({
    type: 'expense',
    category: 'daily',
    amount: 20000,
    date: '2026-12-24',
    note: '购物'
  });
  store.saveTransaction({
    ...record,
    amount: 35000,
    category: 'travel',
    note: '出差购物'
  });

  assert.equal(store.getMonthlySummary('2026-12').expenseCents, 35000);
  assert.equal(store.getBudgetModules('2026-12')[0].spentCents, 0);
  assert.equal(store.getBudgetModules('2026-12')[2].spentCents, 35000);

  assert.equal(store.deleteTransaction(record.id), true);
  assert.equal(store.getMonthlySummary('2026-12').expenseCents, 0);
  assert.equal(store.deleteTransaction(record.id), false);
});

run('月份切换工具正确处理跨年', () => {
  assert.equal(format.shiftMonth('2026-12', 1), '2027-01');
  assert.equal(format.shiftMonth('2026-01', -1), '2025-12');
  assert.equal(format.monthLabel('2026-12'), '2026年12月');
});

run('不同月份的预算互不影响', () => {
  store.saveBudgets('2026-11', {
    daily: '1200',
    repayment: '5000',
    travel: '0'
  });
  store.saveBudgets('2026-12', {
    daily: '2000',
    repayment: '5100',
    travel: '800'
  });

  assert.equal(store.getMonthlySummary('2026-11').totalBudgetCents, 620000);
  assert.equal(store.getMonthlySummary('2026-12').totalBudgetCents, 790000);
  assert.equal(store.getBudgetInputs('2026-11')[0].budgetInput, '1200');
});

console.log('\n全部测试通过');
