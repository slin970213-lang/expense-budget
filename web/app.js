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
    draft: null,
    importDraft: null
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

  function normalizeHeader(value) {
    return String(value == null ? '' : value)
      .replace(/^\uFEFF/, '')
      .replace(/[\s_（）()：:]/g, '')
      .toLowerCase();
  }

  function hashText(value) {
    let hash = 2166136261;
    const text = String(value || '');
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16);
  }

  function decodeImportBuffer(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes).replace(/^\uFEFF/, '');
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes).replace(/^\uFEFF/, '');
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
    } catch (error) {
      try {
        return new TextDecoder('gb18030').decode(bytes).replace(/^\uFEFF/, '');
      } catch (fallbackError) {
        return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
      }
    }
  }

  function detectDelimiter(text) {
    const sample = text.split(/\r?\n/).slice(0, 60).join('\n');
    const candidates = [',', '\t', ';'];
    return candidates
      .map((delimiter) => ({
        delimiter,
        count: sample.split(delimiter).length - 1
      }))
      .sort((a, b) => b.count - a.count)[0].delimiter;
  }

  function parseDelimited(text, delimiter) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (character === '"') {
        if (inQuotes && text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (character === delimiter && !inQuotes) {
        row.push(field.trim());
        field = '';
      } else if ((character === '\n' || character === '\r') && !inQuotes) {
        if (character === '\r' && text[index + 1] === '\n') index += 1;
        row.push(field.trim());
        if (row.some((cell) => cell !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += character;
      }
    }
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) rows.push(row);
    return rows;
  }

  function findHeaderRow(rows) {
    const dateHints = [
      '交易时间', '付款时间', '支付时间', '交易创建时间', '交易日期', '记账日期', '日期', 'date', 'time'
    ];
    const amountHints = ['金额', 'amount', '借方发生额', '贷方发生额'];
    const contextHints = ['收/支', '收支', '交易对方', '商品', '备注', '交易单号', '交易号'];

    for (let index = 0; index < Math.min(rows.length, 100); index += 1) {
      const headers = rows[index].map(normalizeHeader);
      const hasDate = headers.some((cell) => dateHints.some((hint) => cell === normalizeHeader(hint)));
      const hasAmount = headers.some((cell) => amountHints.some((hint) => cell.includes(normalizeHeader(hint))));
      const contextScore = headers.filter((cell) =>
        contextHints.some((hint) => cell.includes(normalizeHeader(hint)))
      ).length;
      if (hasDate && hasAmount && contextScore >= 1) return index;
    }
    return -1;
  }

  function findColumnIndex(headers, candidates) {
    const normalized = headers.map(normalizeHeader);
    const wanted = candidates.map(normalizeHeader);
    for (const candidate of wanted) {
      const exact = normalized.indexOf(candidate);
      if (exact >= 0) return exact;
    }
    for (const candidate of wanted) {
      if (candidate.length < 3) continue;
      const partial = normalized.findIndex((header) => header.includes(candidate));
      if (partial >= 0) return partial;
    }
    return -1;
  }

  function parseImportAmount(value) {
    let text = String(value == null ? '' : value).trim();
    if (!text || /^[-—/]+$/.test(text)) return null;
    const negative = /^\(.*\)$/.test(text) || text.startsWith('-');
    text = text.replace(/[¥￥,，\s元]/g, '').replace(/^[+-]/, '').replace(/[()]/g, '');
    const cents = parseYuanToCents(text);
    if (cents == null) return null;
    return negative ? -cents : cents;
  }

  function normalizeImportDate(value) {
    const text = String(value == null ? '' : value).trim();
    let match = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
    if (!match) match = text.match(/^(\d{4})(\d{2})(\d{2})/);
    if (!match) return '';
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return '';
    }
    return `${year}-${pad(month)}-${pad(day)}`;
  }

  function classifyImportDirection(value, signedAmount) {
    const text = String(value == null ? '' : value).replace(/\s/g, '');
    if (/不计收支|中性|非收支/.test(text)) return null;
    if (/^[\/—\-]+$/.test(text)) return null;
    if (/^(支|支取|借|借方)$/.test(text)) return 'expense';
    if (/^(收|存入|贷|贷方)$/.test(text)) return 'income';
    if (/支出|付款|消费|扣款|转出|借方|debit|expense|out/i.test(text)) return 'expense';
    if (/收入|退款|收款|转入|入账|贷方|credit|income/i.test(text)) return 'income';
    if (signedAmount < 0) return 'expense';
    if (signedAmount > 0) return 'income';
    return null;
  }

  function inferImportedCategory(type, context) {
    const text = String(context || '');
    if (type === 'expense') {
      if (/房贷|贷款|还款|信用卡|花呗|借呗|白条|房租|租金/.test(text)) return 'repayment';
      if (/12306|铁路|火车|高铁|机票|航空|酒店|宾馆|民宿|住宿|携程|飞猪|去哪儿|差旅|出差/.test(text)) {
        return 'travel';
      }
      return 'daily';
    }
    if (/工资|薪酬|薪资|津贴|绩效/.test(text)) return 'salary';
    if (/奖金|年终奖|奖励/.test(text)) return 'bonus';
    if (/兼职|副业|稿费|外包|劳务/.test(text)) return 'sidejob';
    return 'other_income';
  }

  function parseImportText(rawText) {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    if (!text.trim()) throw new Error('文件内容是空的');
    const delimiter = detectDelimiter(text);
    const table = parseDelimited(text, delimiter);
    const headerRowIndex = findHeaderRow(table);
    if (headerRowIndex < 0) {
      throw new Error('没有识别到包含日期、金额和收支信息的表头');
    }

    const headers = table[headerRowIndex];
    const dateIndex = findColumnIndex(headers, [
      '付款时间', '交易时间', '支付时间', '交易创建时间', '交易日期', '记账日期', '日期', 'date', 'time'
    ]);
    const directionIndex = findColumnIndex(headers, [
      '收/支', '收支', '收支类型', '借贷标志', '借贷方向', '资金方向', '方向', 'direction'
    ]);
    const amountIndex = findColumnIndex(headers, [
      '金额(元)', '金额（元）', '交易金额(元)', '交易金额（元）', '交易金额',
      '支付金额', '金额', 'amount', '人民币金额'
    ]);
    const debitIndex = findColumnIndex(headers, [
      '支出金额', '借方发生额', '借方金额', '付款金额', 'debit'
    ]);
    const creditIndex = findColumnIndex(headers, [
      '收入金额', '贷方发生额', '贷方金额', '收款金额', 'credit'
    ]);
    const statusIndex = findColumnIndex(headers, ['当前状态', '交易状态', '状态', 'status']);
    const orderIndex = findColumnIndex(headers, [
      '交易单号', '交易号', '商户单号', '商家订单号', '订单号', '流水号', 'orderid', 'transactionid'
    ]);
    const descriptionIndexes = [
      '交易对方', '对方户名', '商户名称', '商品', '商品名称', '商品说明',
      '摘要', '用途', '附言', '备注', 'merchant', 'description'
    ]
      .map((candidate) => findColumnIndex(headers, [candidate]))
      .filter((index, position, list) => index >= 0 && list.indexOf(index) === position);

    if (dateIndex < 0) throw new Error('账单中找不到日期列');
    if (amountIndex < 0 && debitIndex < 0 && creditIndex < 0) {
      throw new Error('账单中找不到金额列');
    }

    const existingHashes = new Set(
      state.transactions.map((item) => item.importHash).filter(Boolean)
    );
    const seenHashes = new Set(existingHashes);
    const rows = [];
    let duplicateCount = 0;
    let skippedCount = 0;

    table.slice(headerRowIndex + 1).forEach((cells) => {
      if (!cells.some((cell) => cell !== '')) return;
      const date = normalizeImportDate(cells[dateIndex]);
      if (!date) {
        skippedCount += 1;
        return;
      }

      const status = statusIndex >= 0 ? String(cells[statusIndex] || '') : '';
      if (/交易关闭|已关闭|未支付|支付失败|交易失败|已撤销|已取消|处理中/.test(status)) {
        skippedCount += 1;
        return;
      }

      let signedAmount = amountIndex >= 0 ? parseImportAmount(cells[amountIndex]) : null;
      let rawDirection = directionIndex >= 0 ? cells[directionIndex] : '';
      let amount = signedAmount;
      let type = signedAmount != null ? classifyImportDirection(rawDirection, signedAmount) : null;

      if ((amount == null || amount === 0) && debitIndex >= 0) {
        const debit = parseImportAmount(cells[debitIndex]);
        if (debit) {
          amount = Math.abs(debit);
          type = 'expense';
          rawDirection = '支出';
          signedAmount = -amount;
        }
      }
      if ((amount == null || amount === 0) && creditIndex >= 0) {
        const credit = parseImportAmount(cells[creditIndex]);
        if (credit) {
          amount = Math.abs(credit);
          type = 'income';
          rawDirection = '收入';
          signedAmount = amount;
        }
      }

      const cents = amount == null ? null : Math.abs(amount);
      if (!type || !cents) {
        skippedCount += 1;
        return;
      }

      const descriptions = descriptionIndexes
        .map((index) => String(cells[index] || '').trim())
        .filter((value, index, list) => value && value !== '/' && list.indexOf(value) === index);
      const description = descriptions.join(' · ').slice(0, 80);
      const context = `${rawDirection} ${description} ${status}`;
      const category = inferImportedCategory(type, context);
      const orderId = orderIndex >= 0 ? String(cells[orderIndex] || '').trim() : '';
      const importHash = hashText(
        [date, type, cents, orderId || description].join('|')
      );

      if (seenHashes.has(importHash)) {
        duplicateCount += 1;
        return;
      }
      seenHashes.add(importHash);

      rows.push({
        include: true,
        date,
        type,
        category,
        amount: cents,
        note: description,
        title: descriptions[0] || (type === 'income' ? '导入收入' : '导入支出'),
        importHash
      });
    });

    return {
      rows,
      duplicateCount,
      skippedCount
    };
  }

  function summarizeImportRows(rows) {
    const included = rows.filter((row) => row.include);
    return {
      count: included.length,
      expenseCents: included
        .filter((row) => row.type === 'expense')
        .reduce((sum, row) => sum + row.amount, 0),
      incomeCents: included
        .filter((row) => row.type === 'income')
        .reduce((sum, row) => sum + row.amount, 0)
    };
  }

  function updateImportDomSummary() {
    if (!ui.importDraft) return;
    const summary = summarizeImportRows(ui.importDraft.rows);
    const count = document.querySelector('[data-import-included]');
    const expense = document.querySelector('[data-import-expense]');
    const income = document.querySelector('[data-import-income]');
    const confirm = document.querySelector('[data-import-confirm]');
    if (count) count.textContent = `${summary.count} 笔`;
    if (expense) expense.textContent = formatMoney(summary.expenseCents);
    if (income) income.textContent = formatMoney(summary.incomeCents);
    if (confirm) {
      confirm.disabled = summary.count === 0;
      confirm.textContent = `确认导入 ${summary.count} 笔`;
    }
  }

  async function importImportFile(file) {
    try {
      showToast('正在读取并识别账单…');
      const buffer = await file.arrayBuffer();
      const text = decodeImportBuffer(buffer);
      const parsed = parseImportText(text);
      if (!parsed.rows.length) {
        const details = [];
        if (parsed.duplicateCount) details.push(`重复 ${parsed.duplicateCount} 笔`);
        if (parsed.skippedCount) details.push(`跳过 ${parsed.skippedCount} 行`);
        showToast(`没有可导入的新记录${details.length ? `（${details.join('，')}）` : ''}`);
        return;
      }
      ui.importDraft = {
        fileName: file.name || '账单文件',
        rows: parsed.rows,
        duplicateCount: parsed.duplicateCount,
        skippedCount: parsed.skippedCount
      };
      ui.sheet = 'import';
      render();
    } catch (error) {
      showToast(error.message || '账单识别失败，请检查文件格式');
    }
  }

  function downloadImportTemplate() {
    const csv = [
      '交易时间,收/支,金额(元),交易对方,商品,备注',
      '2026-12-24 12:30:00,支出,28.50,餐厅,午餐,与同事午餐',
      '2026-12-20 09:00:00,收入,8000,公司,工资,本月工资'
    ].join('\r\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = '收支预算本_导入模板.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast('已生成 CSV 导入模板');
  }

  function confirmImport() {
    if (!ui.importDraft) return;
    const rows = ui.importDraft.rows.filter((row) => row.include);
    if (!rows.length) {
      showToast('请至少选择一笔记录');
      return;
    }
    const now = Date.now();
    rows.forEach((row, index) => {
      state.transactions.push({
        id: `${createId()}_${index}`,
        type: row.type,
        category: categoryFor(row.type, row.category).key,
        amount: row.amount,
        date: row.date,
        note: row.note,
        importHash: row.importHash,
        createdAt: now + index
      });
    });
    saveState();
    const latestMonth = rows
      .map((row) => row.date.slice(0, 7))
      .sort()
      .slice(-1)[0];
    ui.month = latestMonth;
    ui.tab = 'records';
    ui.filter = 'all';
    ui.sheet = null;
    ui.importDraft = null;
    render({ scrollTop: true });
    showToast(`已导入 ${rows.length} 笔，预算和结余已更新`);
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
          importHash: item.importHash ? String(item.importHash).slice(0, 32) : '',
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

        <div class="records-import-bar">
          <button class="import-bill-button" data-action="pick-import">
            <span class="import-bill-icon">↑</span>
            <span>
              <strong>导入账单</strong>
              <small>微信 / 支付宝 / 银行 CSV</small>
            </span>
          </button>
          <button class="template-download-button" data-action="download-template">
            下载模板
          </button>
          <input
            id="import-file-input"
            class="file-input-hidden"
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            aria-label="选择账单文件"
          >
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

  function renderImportSheet() {
    const draft = ui.importDraft;
    if (!draft) return '';
    const summary = summarizeImportRows(draft.rows);
    const allIncluded = draft.rows.length > 0 && draft.rows.every((row) => row.include);
    const ignored = [];
    if (draft.duplicateCount) ignored.push(`重复 ${draft.duplicateCount} 笔`);
    if (draft.skippedCount) ignored.push(`无效 ${draft.skippedCount} 行`);

    return `
      <div class="sheet-backdrop">
        <section class="record-sheet import-sheet" role="dialog" aria-modal="true" aria-labelledby="import-sheet-title">
          <div class="sheet-handle"></div>
          <div class="sheet-heading">
            <div>
              <div class="eyebrow">IMPORT STATEMENT</div>
              <h2 id="import-sheet-title">检查导入账单</h2>
            </div>
            <button class="sheet-close" data-action="close-sheet" aria-label="关闭">×</button>
          </div>

          <div class="import-file-name">${escapeHtml(draft.fileName)}</div>

          <section class="import-summary">
            <div class="import-summary-item">
              <span>已选记录</span>
              <strong data-import-included>${summary.count} 笔</strong>
            </div>
            <div class="import-summary-item">
              <span>支出合计</span>
              <strong class="is-expense" data-import-expense>${formatMoney(summary.expenseCents)}</strong>
            </div>
            <div class="import-summary-item">
              <span>收入合计</span>
              <strong class="is-income" data-import-income>${formatMoney(summary.incomeCents)}</strong>
            </div>
          </section>

          <div class="import-note">
            <span>已自动识别日期、金额和收支方向，并默认归类。请检查后再导入。</span>
            ${ignored.length ? `<b>${ignored.join('，')}</b>` : ''}
          </div>

          <div class="import-toolbar">
            <button class="import-select-all" data-action="import-toggle-all">
              ${allIncluded ? '取消全选' : '全部选中'}
            </button>
            <span>共 ${draft.rows.length} 条可导入</span>
          </div>

          <div class="import-row-list">
            ${draft.rows.map((row, index) => {
              const categories = row.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
              const selectedCategory = categoryFor(row.type, row.category).key;
              return `
                <article class="import-row ${row.include ? '' : 'is-excluded'}" data-import-row="${index}">
                  <label class="import-check">
                    <input
                      type="checkbox"
                      data-import-toggle="${index}"
                      ${row.include ? 'checked' : ''}
                      aria-label="导入第 ${index + 1} 笔"
                    >
                    <span>${row.include ? '✓' : ''}</span>
                  </label>
                  <div class="import-row-content">
                    <div class="import-row-head">
                      <strong>${escapeHtml(row.title)}</strong>
                      <b class="${row.type === 'income' ? 'is-income' : 'is-expense'}">
                        ${row.type === 'income' ? '+' : '-'}${formatMoney(row.amount)}
                      </b>
                    </div>
                    <div class="import-row-meta">
                      <span>${row.date}</span>
                      ${row.note && row.note !== row.title ? `<span>${escapeHtml(row.note)}</span>` : ''}
                    </div>
                    <div class="import-row-controls">
                      <label>
                        <span>类型</span>
                        <select data-import-type="${index}" aria-label="第 ${index + 1} 笔收支类型">
                          <option value="expense" ${row.type === 'expense' ? 'selected' : ''}>支出</option>
                          <option value="income" ${row.type === 'income' ? 'selected' : ''}>收入</option>
                        </select>
                      </label>
                      <label>
                        <span>归类</span>
                        <select data-import-category="${index}" aria-label="第 ${index + 1} 笔分类">
                          ${categories.map((category) => `
                            <option value="${category.key}" ${selectedCategory === category.key ? 'selected' : ''}>
                              ${category.label}
                            </option>
                          `).join('')}
                        </select>
                      </label>
                    </div>
                  </div>
                </article>
              `;
            }).join('')}
          </div>

          <div class="import-actions">
            <button class="import-cancel-button" data-action="close-sheet">取消</button>
            <button
              class="import-confirm-button"
              data-action="confirm-import"
              data-import-confirm
              ${summary.count === 0 ? 'disabled' : ''}
            >确认导入 ${summary.count} 笔</button>
          </div>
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
        ${ui.sheet === 'import' ? renderImportSheet() : ''}
      </div>
    `;
    document.body.classList.toggle('sheet-open', Boolean(ui.sheet));

    if (options.scrollTop) {
      window.scrollTo(0, 0);
    } else if (!options.scrollTop) {
      requestAnimationFrame(() => window.scrollTo(0, scrollY));
    }
  }

  function renderSheetKeepingScroll() {
    const sheet = document.querySelector('.record-sheet');
    const scrollTop = sheet ? sheet.scrollTop : 0;
    render();
    requestAnimationFrame(() => {
      const nextSheet = document.querySelector('.record-sheet');
      if (nextSheet) nextSheet.scrollTop = scrollTop;
    });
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
      importHash: existing ? existing.importHash || '' : '',
      createdAt: existing ? existing.createdAt : 0
    };
    ui.sheet = 'record';
    ui.importDraft = null;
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
    ui.importDraft = null;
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
    const existing = state.transactions.find((item) => item.id === draft.id);
    const record = {
      id: draft.id || createId(),
      type: draft.type,
      category: category.key,
      amount: cents,
      date: draft.date,
      note: String(draft.note || '').trim().slice(0, 80),
      importHash: existing ? existing.importHash || '' : draft.importHash || '',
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
      ui.importDraft = null;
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
    } else if (action === 'pick-import') {
      const input = document.querySelector('#import-file-input');
      if (input) input.click();
    } else if (action === 'download-template') {
      downloadImportTemplate();
    } else if (action === 'import-toggle-all') {
      if (!ui.importDraft) return;
      const shouldInclude = !ui.importDraft.rows.every((row) => row.include);
      ui.importDraft.rows.forEach((row) => {
        row.include = shouldInclude;
      });
      renderSheetKeepingScroll();
    } else if (action === 'confirm-import') {
      confirmImport();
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
    const target = event.target;
    if (target.id === 'record-date' && ui.draft) {
      ui.draft.date = target.value;
      return;
    }
    if (target.id === 'import-file-input') {
      const file = target.files && target.files[0];
      target.value = '';
      if (file) importImportFile(file);
      return;
    }
    if (!ui.importDraft) return;

    if ('importToggle' in target.dataset) {
      const index = Number(target.dataset.importToggle);
      const row = ui.importDraft.rows[index];
      if (!row) return;
      row.include = target.checked;
      const rowNode = target.closest('.import-row');
      if (rowNode) {
        rowNode.classList.toggle('is-excluded', !row.include);
        const mark = rowNode.querySelector('.import-check span');
        if (mark) mark.textContent = row.include ? '✓' : '';
      }
      updateImportDomSummary();
      return;
    }
    if ('importType' in target.dataset) {
      const index = Number(target.dataset.importType);
      const row = ui.importDraft.rows[index];
      if (!row) return;
      row.type = target.value === 'income' ? 'income' : 'expense';
      row.category = (row.type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES)[0].key;
      renderSheetKeepingScroll();
      return;
    }
    if ('importCategory' in target.dataset) {
      const index = Number(target.dataset.importCategory);
      const row = ui.importDraft.rows[index];
      if (!row) return;
      row.category = categoryFor(row.type, target.value).key;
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
