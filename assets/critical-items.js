(function attachCriticalWeekBuilder(global) {
  'use strict';

  function buildCriticalWeekRows(options) {
    const {
      records = [], weekKey, getScheduleDate, getWeekKey, getModel,
      getComponents, getItem, isPurchased, orderForMonth, isExcluded = () => false,
      isStagesComplete = () => false, isDismissed = () => false
    } = options || {};
    if (!weekKey) return [];

    const schedule = records
      .filter(record => record && !isExcluded(record) && !isStagesComplete(record))
      .map(record => ({ record, date: String(getScheduleDate(record) || '').slice(0, 10) }))
      .sort((a, b) => (a.date || '9999-12-31').localeCompare(b.date || '9999-12-31')
        || String(a.record.week || '').localeCompare(String(b.record.week || ''), 'pt-BR')
        || String(a.record.en || '').localeCompare(String(b.record.en || '')));

    const balances = new Map();
    const seenReceipts = new Set();
    const result = [];

    schedule.forEach(({ record, date }) => {
      const model = getModel(record);
      const components = getComponents(model) || [];
      const needs = new Map();
      components.forEach(component => {
        const code = String(component?.code || '').trim();
        if (code) needs.set(code, (needs.get(code) || 0) + (Number(component.quantity) || 0));
      });
      const week = date ? getWeekKey(date) : '';
      const period = date ? `${date.slice(5, 7)}/${date.slice(0, 4)}` : `S${String(record.week || '').match(/\d+/)?.[0] || ''}/${new Date().getFullYear()}`;
      const currentNeeds = [];

      needs.forEach((required, code) => {
        const item = getItem(code) || { code, description: components.find(component => String(component.code) === code)?.description || '', stock: 0, orders: {}, obtentionType: '', unit: 'UN' };
        if (!balances.has(code)) balances.set(code, Number(item.stock) || 0);
        const receiptKey = `${code}::${period}`;
        let order = 0;
        let orderMonth = 'pedidos abertos';
        if (!seenReceipts.has(receiptKey)) {
          const info = orderForMonth(item, { ...record, finalDate: date, month: date ? Number(date.slice(5, 7)) : record.month }) || {};
          order = Number(info.quantity) || 0;
          orderMonth = info.key || orderMonth;
          balances.set(code, balances.get(code) + order);
          seenReceipts.add(receiptKey);
        }
        currentNeeds.push({ item, code, required, order, orderMonth, before: balances.get(code), period });
      });

      currentNeeds.forEach(entry => {
        const balanceWithOrder = entry.before - entry.required;
        const en = String(record.en || '').trim().toUpperCase();
        if (week === weekKey && entry.before < entry.required && isPurchased(entry.item) && !isDismissed(en, entry.code)) {
          result.push({
            record,
            model,
            item: entry.item,
            code: entry.code,
            required: entry.required,
            stock: Number(entry.item.stock) || 0,
            order: entry.order,
            orderMonth: entry.orderMonth,
            balanceWithOrder,
            covered: balanceWithOrder >= 0,
            period,
            date
          });
        }
        balances.set(entry.code, balanceWithOrder);
      });
    });
    return result;
  }

  global.buildCriticalWeekRows = buildCriticalWeekRows;
  if (typeof module !== 'undefined' && module.exports) module.exports = { buildCriticalWeekRows };
})(typeof window !== 'undefined' ? window : globalThis);
