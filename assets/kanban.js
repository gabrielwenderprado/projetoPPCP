(function (root) {
  'use strict';

  function numeric(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function validStock(value) {
    return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  }

  function normalizeCode(value) {
    return String(value ?? '').trim();
  }

  function buildRows(catalogItems, explosionItems, options = {}) {
    const getRisk = typeof options.getRisk === 'function' ? options.getRisk : null;
    const getMinimum = typeof options.getMinimum === 'function' ? options.getMinimum : null;
    const explosionByCode = new Map();
    (Array.isArray(explosionItems) ? explosionItems : []).forEach(item => {
      const code = normalizeCode(item?.code);
      if (code) explosionByCode.set(code, item);
    });

    return (Array.isArray(catalogItems) ? catalogItems : []).map(definition => {
      const code = normalizeCode(definition?.code);
      const source = explosionByCode.get(code) || null;
      const stockKnown = Boolean(source && validStock(source.stock));
      const minimumSource = source ? { ...source, safety: definition.minimum } : { code, safety: definition?.minimum };
      const minimum = Math.max(0, numeric(getMinimum ? getMinimum(minimumSource, definition) : definition?.minimum));
      const stock = stockKnown ? numeric(source.stock) : null;
      const orders = source && source.orders && typeof source.orders === 'object' ? source.orders : {};
      const openOrders = Object.entries(orders)
        .map(([period, quantity]) => ({ period, quantity: numeric(quantity) }))
        .filter(order => order.quantity > 0);
      const orderTotal = openOrders.reduce((total, order) => total + order.quantity, 0);
      const riskResult = stockKnown && getRisk ? getRisk(source) : null;

      return {
        code,
        description: String(definition?.description || source?.description || ''),
        unit: String(definition?.unit || source?.unit || 'UN'),
        categories: Array.isArray(definition?.categories) ? definition.categories.slice() : [],
        minimum,
        maximum: Math.max(0, numeric(definition?.maximum)),
        source,
        stock,
        stockKnown,
        openOrders,
        orderTotal,
        hasOrder: stockKnown ? openOrders.length > 0 : null,
        risk: stockKnown ? String(riskResult?.[0] || 'Regular') : 'Cadastro pendente',
        riskColor: stockKnown ? String(riskResult?.[1] || 'green') : 'gray',
        belowMinimum: stockKnown ? stock < minimum : null
      };
    });
  }

  function filterRows(rows, filters = {}) {
    const query = String(filters.search || '').trim().toLocaleLowerCase('pt-BR');
    const category = filters.category || 'all';
    const risk = filters.risk || 'all';
    const orders = filters.orders || 'all';
    const minimum = filters.minimum || 'all';
    return (Array.isArray(rows) ? rows : []).filter(row => {
      const text = `${row.code || ''} ${row.description || ''} ${(row.categories || []).join(' ')}`.toLocaleLowerCase('pt-BR');
      if (query && !text.includes(query)) return false;
      if (category !== 'all' && !(row.categories || []).includes(category)) return false;
      if (risk !== 'all' && row.risk !== risk) return false;
      if (orders === 'yes' && row.hasOrder !== true) return false;
      if (orders === 'no' && row.hasOrder !== false) return false;
      if (minimum === 'yes' && row.belowMinimum !== true) return false;
      if (minimum === 'no' && row.belowMinimum !== false) return false;
      return true;
    });
  }

  const api = { buildRows, filterRows, normalizeCode };
  root.KanbanCatalog = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
