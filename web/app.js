(() => {
  'use strict';

  const STORAGE_KEY = 'income_expense_budget_web_v1';
  const EXPENSE_CATEGORIES = [
    {
      key: 'daily',
      label: '日常支出',
      description: '餐饮、交通、购物与生活开销',
      icon: '日',
      tone: 'mint'
    },
    {
      key: 'repayment',
      label: '房贷/还款',
      description: '房贷、信用卡及其他固定还款',
      icon: '贷',
      tone: 'sky'
    },
    {
      key: 'travel',
      label: '出差',
      description: '差旅交通、住宿与外出补助',
      icon: '差',
      tone: 'sand'
    }
  ];
  const INCOME_CATEGORIES = [
    {
      key: 'salary',
      label: '工资薪酬',
      description: '工资、津贴与绩效',
      icon: '薪',
      tone: 'green'
    },
    {
      key: 'bonus',
      label: '奖金',
      description: '年终奖与项目奖金',
      icon: '奖',
      tone: 'amber'
    },
    {
      key: 'sidejob',
      label: '副业/兼职',
      description: '兼职、外包与副业所得',
      icon: '副',
      tone: 'violet'
    },
    {
      key: 'other_income',
      label: '其他收入',
      description: '报销、利息及其他入账',
      icon: '收',
      tone: 'blue'
    }
  ];
  const ALL_CATEGORIES = EXPENSE_CATEGORIES.concat(INCOME_CATEGORIES);
  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const app = document.querySelector('#app');
  const toast = document.querySelector('#toast');
  let toastTimer = 0;

  const ui = {
    tab: 'home',
    month: currentMonth(),
    filter: 'all',
    sheet: null,
    draft: null
  };

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function todayString(date = new Date()) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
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

  function formatNumber(cents) {
    const value = Math.abs(Number(cents) || 0) / 100;
    const hasFraction = Math.round(value * 100) % 100 !== 0;
    return value.toLocaleString('zh-CN', {
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: 2
    });
  }

  function formatMoney(cents) {
    const value = Number(cents) || 0;
    return `${value < 0 ? '-' : ''}¥${formatNumber(value)}`;
  }

  function formatInputAmount(cents) {
    if (!cents) return '';
    const value = Number(cents) / 100;
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }

  function parseYuanToCents(value) {
    const normalized = String(value == null ? '' : value).trim().replace(/,/g, '');
    if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
    const [yuan, fraction = ''] = normalized.split('.');
    const total = Number(yuan) * 100 + Number((fraction + '00').slice(0, 2));
    return Number.isSafeInteger(total) ? total : null;
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    })[character]);
  }

  function emptyBudgets() {
    return EXPENSE_CATEGORIES.reduce((result, category) => {
      result[category.key] = 0;
      return result;
    }, {});
  }

  function createId() {
    return `${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function normalizeState(raw) {
    const state = {
      version: 1,
      budgetsByMonth: {},
      transactions: []
    };
    if (!raw || typeof raw !== 'object') return state;

    const validCategories = new Set(ALL_CATEGORIES.map((item) => item.key));
    const sourceBudgets = raw.budgetsByMonth && typeof raw.budgetsByMonth === 'object'
      ? raw.budgetsByMonth
      : {};
    Object.keys(sourceBudgets).forEach((month) => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return;
      const source = sourceBudgets[month];
      if (!source || typeof source !== 'object') return;
      const budgets = emptyBudgets();
      EXPENSE_CATEGORIES.forEach((category) => {
        const value = Number(source[category.key]);
        budgets[category.key] = Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
      });
      state.budgetsByMonth[month] = budgets;
    });

    if (Array.isArray(raw.transactions)) {
      state.transactions = raw.transactions
        .filter((item) => {
          if (!item || !validCategories.has(item.category)) return false;
          if (!['income', 'expense'].includes(item.type)) return false;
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
        }));
    }
    return state;
  }

  function loadState() {
    try {
      return normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    } catch (error) {
      return normalizeState(null);
    }
  }

  const state = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      showToast('手机存储空间不可用，请检查浏览器设置');
    }
  }

  function categoryByKey(key) {
    return ALL_CATEGORIES.find((item) => item.key === key) || null;
  }

  function categoryFor(type, key) {
    const collection = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    return collection.find((item) => item.key === key) || collection[0];
  }

  function budgetsForMonth(month) {
    return state.budgetsByMonth[month] || emptyBudgets();
  }

  function getMonthlySummary(month) {
    const budgets = budgetsForMonth(month);
    const transactions = state.transactions.filter((item) => item.date.slice(0, 7) === month);
    const incomeCents = transactions
      .filter((item) => item.type === 'income')
      .reduce((sum, item) => sum + item.amount, 0);
    const expenseCents = transactions
      .filter((item) => item.type === 'expense')
      .reduce((sum, item) => sum + item.amount, 0);
    const budgetSetCount = EXPENSE_CATEGORIES.filter((category) => budgets[category.key] > 0).length;
    const totalBudgetCents = EXPENSE_CATEGORIES.reduce((sum, category) => sum + budgets[category.key], 0);
    const totalRemainingCents = EXPENSE_CATEGORIES.reduce((sum, category) => {
      const spent = transactions
        .filter((item) => item.type === 'expense' && item.category === category.key)
        .reduce((amount, item) => amount + item.amount, 0);
      return sum + budgets[category.key] - spent;
    }, 0);

    return {
      incomeCents,
      expenseCents,
      balanceCents: incomeCents - expenseCents,
      totalBudgetCents,
      totalRemainingCents,
      budgetSetCount,
      hasBudget: budgetSetCount > 0,
      isOverBudget: totalRemainingCents < 0
    };
  }

  function getBudgetModules(month) {
    const budgets = budgetsForMonth(month);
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
      const hasBudget = budgetCents > 0;
      const isOver = hasBudget && remainingCents < 0;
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
        hasBudget,
        isOver,
        progress: Math.max(0, Math.min(100, rawProgress)),
        progressText: hasBudget ? `已用 ${rawProgress}%` : '尚未设置',
        stateText,
        budgetText: hasBudget ? formatMoney(budgetCents) : '未设置',
        spentText: formatMoney(spentCents)
      };
    });
  }

  function monthSwitcher() {
    const canGoNext = ui.month < currentMonth();
    return `
      <div class="month-switcher" aria-label="月份切换">
        <button class="month-arrow" data-action="shift-month" data-offset="-1" aria-label="上个月">‹</button>
        <span class="month-text">${monthLabel(ui.month)}</span>
        <button
          class="month-arrow ${canGoNext ? '' : 'is-disabled'}"
          data-action="shift-month"
          data-offset="1"
          aria-label="下个月"
          ${canGoNext ? '' : 'disabled'}
        >›</button>
      </div>
    `;
  }

  function renderHome() {
    const summary = getMonthlySummary(ui.month);
    const modules = getBudgetModules(ui.month);
    return `
      <main class="page page-home">
        <header class="topline">
          <div>
            <div class="eyebrow">PERSONAL BUDGET</div>
            <h1 class="page-title">我的收支预算</h1>
          </div>
          ${monthSwitcher()}
        </header>

        <section class="hero-card">
          <div class="hero-orb hero-orb-one"></div>
          <div class="hero-orb hero-orb-two"></div>
          <div class="hero-content">
            <div class="hero-label">本月结余</div>
            <div class="hero-amount money-number">${formatMoney(summary.balanceCents)}</div>
            <div class="hero-stats">
              <div class="hero-stat">
                <span class="stat-dot income-dot"></span>
                <div>
                  <div class="hero-stat-label">本月收入</div>
                  <div class="hero-stat-value money-number">${formatMoney(summary.incomeCents)}</div>
                </div>
              </div>
              <div class="hero-stat">
                <span class="stat-dot expense-dot"></span>
                <div>
                  <div class="hero-stat-label">本月支出</div>
                  <div class="hero-stat-value money-number">${formatMoney(summary.expenseCents)}</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="budget-overview surface-card ${summary.isOverBudget ? 'overview-over' : ''}">
          <div>
            <div class="overview-label">总预算剩余</div>
            ${
              summary.hasBudget
                ? `<div class="overview-value money-number">${formatMoney(summary.totalRemainingCents)}</div>`
                : '<div class="overview-empty">还没有设置支出额度</div>'
            }
          </div>
          <button class="pill-button" data-action="switch-tab" data-tab="budgets">
            ${summary.hasBudget ? '调整额度' : '去设置'}
          </button>
        </section>

        <div class="section-heading">
          <div>
            <h2 class="section-title">支出板块</h2>
            <div class="section-caption">每一块额度，都清楚还剩多少</div>
          </div>
          <button class="section-link" data-action="switch-tab" data-tab="budgets">管理额度</button>
        </div>

        <div class="module-list">
          ${modules.map((item) => `
            <button
              class="module-card surface-card tone-${item.tone} ${item.isOver ? 'module-over' : ''}"
              data-action="open-record"
              data-type="expense"
              data-category="${item.key}"
            >
              <span class="module-accent"></span>
              <span class="module-top">
                <span class="module-identity">
                  <span class="module-icon">${item.icon}</span>
                  <span>
                    <span class="module-name">${item.label}</span>
                    <span class="module-caption">${item.description}</span>
                  </span>
                </span>
                <span class="module-rate">${item.progressText}</span>
              </span>
              <span class="module-main">
                <span>
                  <span class="module-state-label">${item.hasBudget ? '额度状态' : '当前额度'}</span>
                  <span class="module-state-value money-number">${item.stateText}</span>
                </span>
                <span class="module-add">${item.isOver ? '调整额度' : '记一笔'} <b>→</b></span>
              </span>
              <span class="progress-track">
                <span class="progress-fill" style="width:${item.progress}%"></span>
              </span>
              <span class="module-meta">
                <span>已用 ${item.spentText}</span>
                <span>额度 ${item.budgetText}</span>
              </span>
            </button>
          `).join('')}
        </div>

        <div class="section-heading">
          <div>
            <h2 class="section-title">快捷记录</h2>
            <div class="section-caption">收入、支出，随手记清楚</div>
          </div>
          <button class="section-link" data-action="switch-tab" data-tab="records">看明细</button>
        </div>

        <div class="quick-grid">
          <button class="quick-card expense-quick" data-action="open-record" data-type="expense">
            <span class="quick-icon">−</span>
            <span>
              <span class="quick-title">记一笔支出</span>
              <span class="quick-caption">同步扣减模块额度</span>
            </span>
          </button>
          <button class="quick-card income-quick" data-action="open-record" data-type="income">
            <span class="quick-icon">＋</span>
            <span>
              <span class="quick-title">记一笔收入</span>
              <span class="quick-caption">汇总本月实际收入</span>
            </span>
          </button>
        </div>

        <p class="local-note">数据只保存在当前手机的浏览器中，不会自动上传到网络。</p>
      </main>
    `;
  }

  function dateHeading(dateString) {
    const [year, month, day] = dateString.split('-').map(Number);
    const weekday = WEEKDAYS[new Date(year, month - 1, day).getDay()];
    return `${month}月${day}日 · ${weekday}`;
  }

  function renderRecords() {
    const summary = getMonthlySummary(ui.month);
    const transactions = state.transactions
      .filter(
        (item) =>
          item.date.slice(0, 7) === ui.month &&
          (ui.filter === 'all' || item.type === ui.filter)
      )
      .sort((a, b) => {
        const dateCompare = b.date.localeCompare(a.date);
        return dateCompare !== 0 ? dateCompare : b.createdAt - a.createdAt;
      });

    const groups = [];
    transactions.forEach((item) => {
      const last = groups[groups.length - 1];
      if (!last || last.date !== item.date) {
        groups.push({ date: item.date, heading: dateHeading(item.date), items: [item] });
      } else {
        last.items.push(item);
      }
    });

    const filters = [
      ['all', '全部'],
      ['expense', '支出'],
      ['income', '收入']
    ];
    return `
      <main class="page page-records">
        <header class="topline records-topline">
          <div>
            <div class="eyebrow">TRANSACTIONS</div>
            <h1 class="page-title">每一笔都有迹可循</h1>
          </div>
          ${monthSwitcher()}
        </header>

        <section class="summary-card surface-card">
          <div>
            <div class="summary-label">本月收入</div>
            <div class="summary-value income-value money-number">${formatMoney(summary.incomeCents)}</div>
          </div>
          <div class="summary-divider"></div>
          <div>
            <div class="summary-label">本月支出</div>
            <div class="summary-value expense-value money-number">${formatMoney(summary.expenseCents)}</div>
          </div>
        </section>

        <div class="filter-row">
          <div class="filter-tabs">
            ${filters.map(([key, label]) => `
              <button
                class="filter-tab ${ui.filter === key ? 'is-active' : ''}"
                data-action="set-filter"
                data-filter="${key}"
              >${label}</button>
            `).join('')}
          </div>
          <span class="count-text">共 ${transactions.length} 笔</span>
        </div>

        ${
          groups.length
            ? `<div class="record-groups">
                ${groups.map((group) => `
                  <section class="record-group">
                    <div class="date-heading">
                      <span>${group.heading}</span>
                      <span class="date-line"></span>
                    </div>
                    <div class="group-card surface-card">
                      ${group.items.map((item) => {
                        const category = categoryByKey(item.category) || {
                          label: '其他',
                          icon: '其',
                          tone: 'mint'
                        };
                        return `
                          <button
                            class="record-row"
                            data-action="open-record"
                            data-id="${escapeHtml(item.id)}"
                          >
                            <span class="record-icon tone-${category.tone}">${category.icon}</span>
                            <span class="record-main">
                              <span class="record-category">${category.label}</span>
                              <span class="record-note">${escapeHtml(item.note || '无备注')}</span>
                            </span>
                            <span class="record-side">
                              <span class="record-amount money-number ${item.type === 'income' ? 'is-income' : 'is-expense'}">
                                ${item.type === 'income' ? '+' : '-'}${formatMoney(item.amount)}
                              </span>
                              <span class="record-edit">编辑 ›</span>
                            </span>
                          </button>
                        `;
                      }).join('')}
                    </div>
                  </section>
                `).join('')}
              </div>`
            : `<section class="empty-state">
                <div class="empty-illustration"><div class="empty-paper">
                  <span class="empty-line line-long"></span>
                  <span class="empty-line line-medium"></span>
                  <span class="empty-line line-short"></span>
                </div></div>
                <h2>这个月还没有相关记录</h2>
                <p>记下第一笔，预算和结余会自动更新</p>
                <button class="empty-button" data-action="open-record" data-type="expense">记一笔</button>
              </section>`
        }
      </main>
    `;
  }

  function budgetPreviewValues(input, spentCents) {
    const budgetCents = parseYuanToCents(input);
    const invalid = input !== '' && budgetCents == null;
    const budget = budgetCents == null ? 0 : budgetCents;
    const remaining = budget - spentCents;
    const hasBudget = budget > 0;
    const isOver = hasBudget && remaining < 0;
    let text = '待设置额度';
    if (invalid) {
      text = '金额格式不正确';
    } else if (hasBudget && isOver) {
      text = `将超支 ${formatMoney(Math.abs(remaining))}`;
    } else if (hasBudget) {
      text = `还剩 ${formatMoney(remaining)}`;
    } else if (spentCents > 0) {
      text = `已支出 ${formatMoney(spentCents)}`;
    }
    return {
      budgetCents: budget,
      invalid,
      hasBudget,
      isOver,
      text,
      progress: hasBudget ? Math.min(100, Math.round((spentCents / budget) * 100)) : 0
    };
  }

  function renderBudgets() {
    const month = ui.month;
    const summary = getMonthlySummary(month);
    const modules = getBudgetModules(month);
    const budgets = budgetsForMonth(month);
    return `
      <main class="page page-budgets">
        <header class="budget-header">
          <div class="eyebrow">MONTHLY LIMITS</div>
          <h1 class="page-title">给每类支出划一条线</h1>
          <p>额度按自然月生效，未用完不会自动结转到下个月。</p>
        </header>

        <section class="rule-card">
          <span class="rule-icon">额</span>
          <div>
            <strong>${monthLabel(month)} · 额度预览</strong>
            <p>这里设置的是展示和预警额度，不会阻止继续记账。</p>
          </div>
        </section>

        <div class="total-row">
          <div>
            <div class="total-label">本月支出总预算</div>
            <div class="total-value money-number" id="budget-total">${formatMoney(summary.totalBudgetCents)}</div>
          </div>
          <span class="set-count" id="budget-count">${summary.budgetSetCount}/${EXPENSE_CATEGORIES.length} 个板块已设置</span>
        </div>

        <form id="budget-form" novalidate>
          <div class="budget-list">
            ${modules.map((item) => {
              const preview = budgetPreviewValues(formatInputAmount(budgets[item.key]), item.spentCents);
              return `
                <section class="budget-card surface-card tone-${item.tone} ${preview.isOver || preview.invalid ? 'is-warning' : ''}" data-budget-card="${item.key}">
                  <div class="budget-top">
                    <div class="budget-identity">
                      <span class="budget-icon">${item.icon}</span>
                      <div>
                        <div class="budget-name">${item.label}</div>
                        <div class="budget-description">${item.description}</div>
                      </div>
                    </div>
                    <span class="spent-pill">本月已用 ${item.spentText}</span>
                  </div>
                  <label class="input-wrap">
                    <span class="input-currency">¥</span>
                    <input
                      class="budget-input money-number"
                      name="${item.key}"
                      data-budget-key="${item.key}"
                      data-spent-cents="${item.spentCents}"
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      maxlength="10"
                      placeholder="0"
                      value="${formatInputAmount(budgets[item.key])}"
                      aria-label="${item.label}月度额度"
                    >
                    <span class="input-unit">元 / 月</span>
                  </label>
                  <div class="preview-row">
                    <span class="preview-copy ${preview.isOver || preview.invalid ? 'is-warning-text' : ''}" data-preview-text="${item.key}">${preview.text}</span>
                    <span class="preview-track"><span class="preview-fill" data-preview-fill="${item.key}" style="width:${preview.progress}%"></span></span>
                  </div>
                </section>
              `;
            }).join('')}
          </div>
          <button class="primary-save-button" type="submit">保存本月额度</button>
        </form>
        <p class="save-hint">保存后，预算看板会立即更新剩余额度。</p>
      </main>
    `;
  }

  function renderRecordSheet() {
    const draft = ui.draft;
    const editing = Boolean(draft.id);
    const categories = draft.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    return `
      <div class="sheet-backdrop">
        <section class="record-sheet" role="dialog" aria-modal="true" aria-labelledby="record-sheet-title">
          <div class="sheet-handle"></div>
          <div class="sheet-heading">
            <div>
              <div class="eyebrow">${draft.type === 'income' ? 'INCOME' : 'EXPENSE'}</div>
              <h2 id="record-sheet-title">${editing ? '编辑记录' : '记一笔'}</h2>
            </div>
            <button class="sheet-close" data-action="close-sheet" aria-label="关闭">×</button>
          </div>

          <form id="record-form" novalidate>
            <div class="type-switch">
              <button
                type="button"
                class="type-option ${draft.type === 'expense' ? 'is-active is-expense' : ''}"
                data-action="set-type"
                data-type="expense"
              >支出</button>
              <button
                type="button"
                class="type-option ${draft.type === 'income' ? 'is-active is-income' : ''}"
                data-action="set-type"
                data-type="income"
              >收入</button>
            </div>

            <label class="amount-field">
              <span>金额</span>
              <span class="amount-entry">
                <b>¥</b>
                <input
                  id="record-amount"
                  name="amount"
                  type="text"
                  inputmode="decimal"
                  autocomplete="off"
                  maxlength="12"
                  placeholder="0.00"
                  value="${escapeHtml(draft.amount)}"
                  autofocus
                >
              </span>
              <small>${draft.type === 'expense' ? '保存后自动计入所选支出板块' : '保存后计入本月实际收入'}</small>
            </label>

            <div class="sheet-section-title">
              <strong>${draft.type === 'expense' ? '支出板块' : '收入类型'}</strong>
              <span>${draft.type === 'expense' ? '这笔钱属于哪一项预算' : '这笔收入来自哪里'}</span>
            </div>

            <div class="category-grid">
              ${categories.map((item) => `
                <button
                  type="button"
                  class="category-card tone-${item.tone} ${draft.category === item.key ? 'is-selected' : ''}"
                  data-action="set-category"
                  data-key="${item.key}"
                >
                  <span class="category-icon">${item.icon}</span>
                  <span class="category-info">
                    <strong>${item.label}</strong>
                    <small>${item.description}</small>
                  </span>
                  ${draft.category === item.key ? '<span class="category-check">✓</span>' : ''}
                </button>
              `).join('')}
            </div>

            <div class="details-card surface-card">
              <label class="detail-row">
                <span class="detail-label"><i>历</i>日期</span>
                <input id="record-date" name="date" type="date" value="${draft.date}">
              </label>
              <div class="detail-divider"></div>
              <label class="note-row">
                <span class="detail-label"><i>注</i>备注</span>
                <textarea
                  id="record-note"
                  name="note"
                  maxlength="80"
                  rows="2"
                  placeholder="写点什么，方便以后回忆"
                >${escapeHtml(draft.note)}</textarea>
              </label>
            </div>

            <button class="save-record-button ${draft.type === 'income' ? 'save-income' : ''}" type="submit">
              ${editing ? '保存修改' : draft.type === 'income' ? '记下这笔收入' : '记下这笔支出'}
            </button>
            ${editing ? '<button class="delete-button" type="button" data-action="delete-record">删除这笔记录</button>' : ''}
          </form>
        </section>
      </div>
    `;
  }

  function renderBottomNav() {
    const link = (tab, icon, label) => `
      <button class="nav-item ${ui.tab === tab ? 'is-active' : ''}" data-action="switch-tab" data-tab="${tab}">
        <span class="nav-icon">${icon}</span>
        <span>${label}</span>
      </button>
    `;
    return `
      <nav class="bottom-nav" aria-label="主导航">
        ${link('home', '⌂', '预算')}
        ${link('records', '≡', '明细')}
        <button class="nav-add" data-action="open-record" data-type="expense" aria-label="记一笔">
          <span>＋</span>
        </button>
        ${link('budgets', '◉', '额度')}
      </nav>
    `;
  }

  function render(options = {}) {
    const scrollY = window.scrollY;
    let content;
    if (ui.tab === 'records') content = renderRecords();
    else if (ui.tab === 'budgets') content = renderBudgets();
    else content = renderHome();

    app.innerHTML = `
      <div class="app-frame">
        ${content}
        ${renderBottomNav()}
        ${ui.sheet === 'record' ? renderRecordSheet() : ''}
      </div>
    `;
    document.body.classList.toggle('sheet-open', ui.sheet === 'record');

    if (options.scrollTop) {
      window.scrollTo(0, 0);
    } else if (!options.scrollTop) {
      requestAnimationFrame(() => window.scrollTo(0, scrollY));
    }
  }

  function showToast(message) {
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('is-visible');
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 2200);
  }

  function openRecord({ id, type, category }) {
    const existing = id ? state.transactions.find((item) => item.id === id) : null;
    const recordType = existing ? existing.type : type === 'income' ? 'income' : 'expense';
    const chosenCategory = existing
      ? existing.category
      : categoryFor(recordType, category).key;
    ui.draft = {
      id: existing ? existing.id : '',
      type: recordType,
      category: chosenCategory,
      amount: existing ? formatInputAmount(existing.amount) : '',
      date: existing
        ? existing.date
        : ui.month === currentMonth()
          ? todayString()
          : `${ui.month}-01`,
      note: existing ? existing.note : '',
      createdAt: existing ? existing.createdAt : 0
    };
    ui.sheet = 'record';
    render();
    if (!existing) {
      requestAnimationFrame(() => {
        const input = document.querySelector('#record-amount');
        if (input) input.focus();
      });
    }
  }

  function closeSheet() {
    ui.sheet = null;
    ui.draft = null;
    render();
  }

  function saveRecord() {
    const draft = ui.draft;
    const cents = parseYuanToCents(draft.amount);
    if (cents == null || cents <= 0) {
      showToast('请输入正确金额');
      document.querySelector('#record-amount')?.focus();
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) {
      showToast('请选择正确日期');
      return;
    }
    const category = categoryFor(draft.type, draft.category);
    const record = {
      id: draft.id || createId(),
      type: draft.type,
      category: category.key,
      amount: cents,
      date: draft.date,
      note: String(draft.note || '').trim().slice(0, 80),
      createdAt: draft.createdAt || Date.now()
    };
    const index = state.transactions.findIndex((item) => item.id === record.id);
    if (index >= 0) state.transactions[index] = record;
    else state.transactions.push(record);
    saveState();
    const editing = Boolean(draft.id);
    ui.sheet = null;
    ui.draft = null;
    render();
    showToast(editing ? '修改已保存' : '已记账');
  }

  function deleteRecord() {
    const id = ui.draft && ui.draft.id;
    if (!id) return;
    if (!window.confirm('删除这笔记录？删除后，对应板块的已用额度和结余会同步恢复。')) return;
    state.transactions = state.transactions.filter((item) => item.id !== id);
    saveState();
    ui.sheet = null;
    ui.draft = null;
    render();
    showToast('已删除');
  }

  function updateBudgetPreview() {
    const inputs = Array.from(document.querySelectorAll('[data-budget-key]'));
    let total = 0;
    let setCount = 0;
    inputs.forEach((input) => {
      const key = input.dataset.budgetKey;
      const spentCents = Number(input.dataset.spentCents) || 0;
      const preview = budgetPreviewValues(input.value, spentCents);
      const card = document.querySelector(`[data-budget-card="${key}"]`);
      const text = document.querySelector(`[data-preview-text="${key}"]`);
      const fill = document.querySelector(`[data-preview-fill="${key}"]`);
      if (card) card.classList.toggle('is-warning', preview.isOver || preview.invalid);
      if (text) {
        text.textContent = preview.text;
        text.classList.toggle('is-warning-text', preview.isOver || preview.invalid);
      }
      if (fill) {
        fill.style.width = `${preview.progress}%`;
        fill.classList.toggle('is-warning-fill', preview.isOver || preview.invalid);
      }
      if (!preview.invalid) {
        total += preview.budgetCents;
        if (preview.budgetCents > 0) setCount += 1;
      }
    });
    const totalNode = document.querySelector('#budget-total');
    const countNode = document.querySelector('#budget-count');
    if (totalNode) totalNode.textContent = formatMoney(total);
    if (countNode) countNode.textContent = `${setCount}/${EXPENSE_CATEGORIES.length} 个板块已设置`;
  }

  function saveBudgets(form) {
    const formData = new FormData(form);
    const budgets = emptyBudgets();
    let firstInvalid = null;
    EXPENSE_CATEGORIES.forEach((category) => {
      const raw = String(formData.get(category.key) || '').trim();
      const cents = raw === '' ? 0 : parseYuanToCents(raw);
      if (cents == null) {
        firstInvalid = firstInvalid || category;
      } else {
        budgets[category.key] = cents;
      }
    });
    if (firstInvalid) {
      showToast(`${firstInvalid.label}的额度格式不正确`);
      const input = form.querySelector(`[name="${firstInvalid.key}"]`);
      if (input) input.focus();
      return;
    }
    state.budgetsByMonth[ui.month] = budgets;
    saveState();
    render();
    showToast('本月额度已保存');
  }

  document.addEventListener('click', (event) => {
    if (event.target.classList.contains('sheet-backdrop')) {
      closeSheet();
      return;
    }
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    if (action === 'shift-month') {
      const offset = Number(target.dataset.offset);
      if (offset > 0 && ui.month >= currentMonth()) return;
      ui.month = shiftMonth(ui.month, offset);
      render();
    } else if (action === 'switch-tab') {
      ui.tab = target.dataset.tab;
      ui.sheet = null;
      ui.draft = null;
      render({ scrollTop: true });
    } else if (action === 'open-record') {
      openRecord({
        id: target.dataset.id || '',
        type: target.dataset.type || 'expense',
        category: target.dataset.category || ''
      });
    } else if (action === 'close-sheet') {
      closeSheet();
    } else if (action === 'set-type') {
      if (!ui.draft || ui.draft.type === target.dataset.type) return;
      ui.draft.type = target.dataset.type;
      ui.draft.category = (ui.draft.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES)[0].key;
      render();
    } else if (action === 'set-category') {
      if (!ui.draft) return;
      ui.draft.category = target.dataset.key;
      render();
    } else if (action === 'delete-record') {
      deleteRecord();
    } else if (action === 'set-filter') {
      ui.filter = target.dataset.filter;
      render();
    }
  });

  document.addEventListener('input', (event) => {
    const target = event.target;
    if (target.dataset.budgetKey) {
      updateBudgetPreview();
      return;
    }
    if (!ui.draft) return;
    if (target.id === 'record-amount') ui.draft.amount = target.value;
    else if (target.id === 'record-note') ui.draft.note = target.value;
    else if (target.id === 'record-date') ui.draft.date = target.value;
  });

  document.addEventListener('change', (event) => {
    if (event.target.id === 'record-date' && ui.draft) {
      ui.draft.date = event.target.value;
    }
  });

  document.addEventListener('submit', (event) => {
    event.preventDefault();
    if (event.target.id === 'record-form') saveRecord();
    else if (event.target.id === 'budget-form') saveBudgets(event.target);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && ui.sheet) closeSheet();
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  render({ scrollTop: true });
})();
