(function attachLocalAssistant(global) {
  'use strict';

  const numberValue = value => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    const parsed = Number(String(value ?? '').replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const questionBank = global.PCPAssistantQuestionBank || { synonyms: {}, stopWords: [], examples: [], responseDelayMs: 5000 };
  const normalize = value => String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[.!?,;:()\[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const displayValue = value => value === undefined || value === null || value === '' ? '—' : String(value);
  const ptNumber = value => numberValue(value).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const readableDate = value => {
    const match = String(value || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${match[3]}/${match[2]}/${match[1]}` : displayValue(value);
  };

  function parseWeek(text) {
    const match = normalize(text).match(/\b(?:semana|s|w|week)\s*0?(\d{1,2})(?:\s*[/-]\s*(20\d{2}))?\b/);
    if (!match) return null;
    const week = Number(match[1]);
    if (week < 1 || week > 53) return null;
    return { week, year: match[2] ? Number(match[2]) : null };
  }

  function parseRelativePeriod(text) {
    const normalized = normalize(text);
    const match = normalized.match(/proxim(?:a|as|os)\s+(?:tres|3|quatro|4|duas|2|uma|1)\s+semanas?/);
    if (match) {
      const amount = /quatro|4/.test(match[0]) ? 4 : /tres|3/.test(match[0]) ? 3 : /duas|2/.test(match[0]) ? 2 : 1;
      return { type: 'nextWeeks', count: amount, label: `próximas ${amount} semanas` };
    }
    if (/proxima semana|semana seguinte/.test(normalized)) return { type: 'nextWeeks', count: 1, label: 'próxima semana' };
    return null;
  }

  function hasPhrase(text, phrases) {
    const padded = ` ${normalize(text)} `;
    const candidates = phrases?.basePhrases || phrases || [];
    return candidates.some(phrase => padded.includes(` ${normalize(phrase)} `));
  }

  function canonicalToken(value) {
    let token = normalize(value).replace(/[^a-z0-9]/g, '');
    if (token.length > 5 && /oes$/.test(token)) token = `${token.slice(0, -3)}ao`;
    else if (token.length > 5 && /aes$/.test(token)) token = `${token.slice(0, -3)}ao`;
    else if (token.length > 5 && /ais$/.test(token)) token = `${token.slice(0, -3)}al`;
    else if (token.length > 5 && /eis$/.test(token)) token = `${token.slice(0, -3)}el`;
    else if (token.length > 4 && /s$/.test(token)) token = token.slice(0, -1);
    return token;
  }

  function vocabulary(items) {
    const words = new Set();
    (items || []).forEach(item => `${item.description || ''} ${item.family || ''}`
      .split(/[^\p{L}\p{N}]+/u).map(canonicalToken).filter(word => word.length >= 3).forEach(word => words.add(word)));
    return words;
  }

  function resolveAnalyst(text, context) {
    const names = [...new Set([
      ...(context.analysts || []),
      ...(context.items || []).map(item => item.analyst).filter(Boolean)
    ].map(name => String(name || '').trim()).filter(Boolean))]
      .sort((a, b) => normalize(b).length - normalize(a).length);
    const exact = names.find(name => hasPhrase(text, [name]));
    if (exact) return exact;
    const firstNameMatches = names.filter(name => hasPhrase(text, [name.split(/\s+/)[0]]));
    return firstNameMatches.length === 1 ? firstNameMatches[0] : '';
  }

  function resolveDashboardTab(text) {
    const tabs = questionBank.tabs || [];
    const matches = tabs.flatMap(tab => [tab.label, ...(tab.aliases || [])]
      .map(alias => ({ tab, alias })))
      .sort((a, b) => normalize(b.alias).length - normalize(a.alias).length);
    return matches.find(entry => hasPhrase(text, [entry.alias]))?.tab || null;
  }

  function resolveModel(text, context = {}) {
    const models = context.models || {};
    const keys = Object.keys(models);
    const compactText = normalize(text).replace(/[^a-z0-9]/g, '');
    const exact = keys.slice().sort((a, b) => normalize(b).length - normalize(a).length)
      .find(name => compactText.includes(normalize(name).replace(/[^a-z0-9]/g, '')));
    if (exact) return exact;
    const aliases = {
      '13ldi': '13ldi-46kv', '13lddi': '13-69kv', '1369': '13-69kv', '1369kv': '13-69kv',
      '15': '15LDDI', '18': '18lddi', 'guindaste16': 'guin-16T', 'guindaste165': 'guin-16T',
      'guindaste25': 'guin-25T', 'guindaste255': 'guin-25T', 'guindaste45': 'guin-45',
      'guindaste455': 'guin-45'
    };
    const aliasesByInput = context.modelAliases || aliases;
    const candidate = Object.entries(aliasesByInput).sort((a, b) => b[0].length - a[0].length)
      .find(([alias]) => compactText.includes(String(alias).replace(/[^a-z0-9]/gi, '').toLowerCase()))?.[1];
    if (candidate && models[candidate]) return candidate;
    return '';
  }

  function extractCategoryTerms(text, items, analyst) {
    const lexicon = vocabulary(items);
    const ignored = new Set((questionBank.stopWords || []).map(canonicalToken));
    Object.values(questionBank.synonyms || {}).flatMap(phrases => phrases?.basePhrases || phrases || [])
      .forEach(phrase => normalize(phrase).split(/\s+/).forEach(word => ignored.add(canonicalToken(word))));
    normalize(analyst).split(/\s+/).filter(Boolean).forEach(word => ignored.add(canonicalToken(word)));
    return [...new Set(normalize(text).split(/[^a-z0-9]+/).map(canonicalToken)
      .filter(word => word.length >= 3 && !ignored.has(word) && lexicon.has(word)))];
  }

  function parseQuestion(question, context = {}) {
    const text = normalize(question);
    const week = parseWeek(text);
    const period = parseRelativePeriod(text);
    const synonyms = questionBank.synonyms || {};
    const tab = resolveDashboardTab(text);
    const asksAllTabs = hasPhrase(text, synonyms.allTabs);
    const asksTabInfo = hasPhrase(text, synonyms.tabInfo);
    const asksKanban = tab?.key === 'kanban';
    const asksStructure = hasPhrase(text, synonyms.structure);
    const model = asksStructure ? resolveModel(text, context) : '';
    const mentionsItems = /\b(itens?|materiais?|pecas?|componentes?|lista)\b/.test(text);
    const asksShortage = hasPhrase(text, synonyms.shortage);
    const asksOverdue = hasPhrase(text, synonyms.overdue);
    const asksNoOrder = hasPhrase(text, synonyms.noOrder);
    const asksWithOrder = !asksNoOrder && hasPhrase(text, synonyms.withOrder);
    const asksNoDemand = hasPhrase(text, synonyms.noDemand);
    const asksDemand = !asksNoDemand && hasPhrase(text, synonyms.demand);
    const asksCritical = hasPhrase(text, synonyms.critical);
    const asksAttention = hasPhrase(text, synonyms.attention);
    const asksNewCritical = hasPhrase(text, synonyms.newCritical);
    const asksBelowMinimum = hasPhrase(text, synonyms.belowMinimum);
    const asksAboveMaximum = hasPhrase(text, synonyms.aboveMaximum);
    const asksSufficientStock = hasPhrase(text, synonyms.sufficientStock);
    const asksNeedsPurchase = hasPhrase(text, synonyms.needsPurchase);
    const asksProductionImpact = hasPhrase(text, synonyms.impactProduction);
    const asksComparison = hasPhrase(text, synonyms.comparison);
    const asksSummary = hasPhrase(text, synonyms.summary);
    const asksInStock = !hasPhrase(text, synonyms.outOfStock) && hasPhrase(text, synonyms.inStock);
    const asksOutOfStock = hasPhrase(text, synonyms.outOfStock);
    const asksAllMaterials = hasPhrase(text, synonyms.allMaterials);
    const asksPurchased = hasPhrase(text, synonyms.purchased);
    const asksManufactured = hasPhrase(text, synonyms.manufactured);
    const analyst = resolveAnalyst(text, context) || (asksSummary && context.currentAnalyst ? String(context.currentAnalyst) : '');
    const categoryTerms = extractCategoryTerms(text, context.items || [], analyst);
    const codes = [...new Set((String(question || '').match(/\b\d{2}(?:\.\d{2}){2}\.\d{10}\b/g) || []).map(String))];
    const filters = {
      analyst, categoryTerms, codes,
      requireDemand: asksDemand,
      requireNoDemand: asksNoDemand,
      requireNoOrder: asksNoOrder,
      requireOrder: asksWithOrder,
      requireOverdue: asksOverdue,
      requireCritical: asksCritical,
      requireAttention: asksAttention,
      requireBelowMinimum: asksBelowMinimum,
      requireAboveMaximum: asksAboveMaximum,
      requireSufficientStock: asksSufficientStock,
      requireNeedsPurchase: asksNeedsPurchase,
      requireProductionImpact: asksProductionImpact,
      comparison: asksComparison,
      summary: asksSummary,
      period,
      requireInStock: asksInStock,
      requireOutOfStock: asksOutOfStock,
      allMaterials: asksAllMaterials,
      onlyNewCritical: asksNewCritical,
      purchasedOnly: asksPurchased || asksNoOrder,
      manufacturedOnly: asksManufactured,
      kanban: asksKanban
    };
    const asksHelp = hasPhrase(text, synonyms.help);
    const asksKanbanData = asksKanban && (asksCritical || asksAttention || asksShortage || asksAllMaterials
      || asksNoOrder || asksWithOrder || asksDemand || asksNoDemand || asksBelowMinimum || asksInStock || asksOutOfStock || mentionsItems);
    const extendedFilter = asksAboveMaximum || asksSufficientStock || asksNeedsPurchase || asksProductionImpact || asksComparison;
    const hasSpecificFilter = analyst || categoryTerms.length || codes.length || asksShortage || asksOverdue
      || asksNoOrder || asksWithOrder || asksDemand || asksNoDemand || asksCritical || asksAttention || asksNewCritical || asksBelowMinimum
      || asksInStock || asksOutOfStock || asksAllMaterials || asksPurchased || asksManufactured || asksKanbanData || asksStructure || extendedFilter;

    if (asksAllTabs) return { intent: 'dashboard_guide', week, tab: null, model: '', filters };
    if (tab && (asksTabInfo || !hasSpecificFilter)) return { intent: 'tab_guide', week, tab, model: '', filters };
    if (asksHelp && !hasSpecificFilter) return { intent: 'help', week, filters };
    if (asksSummary && (asksProductionImpact || period)) return { intent: 'portfolio_priority', week, period, filters };
    if (asksSummary) return { intent: 'portfolio_summary', week, period, filters };
    if (asksStructure && model) return { intent: 'model_structure', week, tab, model, filters };
    if (asksStructure && !model) return { intent: 'model_structure_missing', week, tab, model: '', filters };
    if (asksKanbanData) return { intent: 'kanban_items', week, tab, model: '', filters };
    if (week && (asksShortage || asksCritical || asksDemand || asksNewCritical)) return { intent: 'weekly_shortage', week, filters };
    if (asksOverdue) return { intent: 'overdue', requireDemand: asksDemand, week, filters };
    if (asksNoOrder && asksCritical) return { intent: 'critical_without_orders', week, filters };
    if (asksNoOrder && asksDemand) return { intent: 'demand_without_orders', week, filters };
    if (asksNoOrder) return { intent: 'materials_without_orders', week, filters };
    if (asksNewCritical && !week) return { intent: 'new_critical_missing_week', week, filters };
    if (asksShortage && !week && (asksProductionImpact || asksNeedsPurchase)) return { intent: 'material_query', week, filters: { ...filters, _extendedFilter: true } };
    if (asksShortage && !week && !mentionsItems) return { intent: 'weekly_missing_week', week, filters };
    if (asksShortage && !week) return { intent: 'critical_items', week, filters: { ...filters, requireCritical: true, purchasedOnly: true } };
    if (asksAttention) return { intent: 'attention_items', week, filters };
    if (asksCritical) return { intent: 'critical_items', week, filters };
    if (extendedFilter) return { intent: 'material_query', week, filters: { ...filters, _extendedFilter: extendedFilter } };
    if (week) return { intent: 'week_clarification', week, filters };
    if (hasSpecificFilter) return { intent: 'material_query', week, filters };
    return { intent: 'unknown', week, filters };
  }

  function positiveEntries(object) {
    return Object.entries(object || {}).filter(([, value]) => numberValue(value) > 0);
  }

  function asOverdueOrders(item, context) {
    if (typeof context.getOverdueOrders === 'function') return context.getOverdueOrders(item) || [];
    const now = context.today instanceof Date ? context.today : new Date();
    const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    return positiveEntries(item.orders).map(([month, quantity]) => {
      const match = String(month).match(/(\d{2})\/(\d{4})/);
      const date = match ? new Date(Number(match[2]), Number(match[1]) - 1, 1) : null;
      return { month, quantity: numberValue(quantity), overdue: !!date && date < currentMonth };
    }).filter(entry => entry.overdue);
  }

  function demandTotal(item, context) {
    return typeof context.totalDemand === 'function'
      ? numberValue(context.totalDemand(item))
      : positiveEntries(item.demands).reduce((sum, [, value]) => sum + numberValue(value), 0);
  }

  function itemHasOrder(item, context) {
    return typeof context.hasOpenOrder === 'function'
      ? !!context.hasOpenOrder(item)
      : positiveEntries(item.orders).length > 0;
  }

  function isPurchased(item, context) {
    if (typeof context.isPurchased === 'function') return !!context.isPurchased(item);
    return /^comprado(?:\s|$)/i.test(String(item.obtentionType || '').trim());
  }

  function minimum(item, context) {
    return typeof context.configuredMinimum === 'function'
      ? numberValue(context.configuredMinimum(item))
      : numberValue(item.safety);
  }

  function suggested(item, context, demand) {
    if (typeof context.suggestedPurchase === 'function') return numberValue(context.suggestedPurchase(item, demand));
    return Math.max(0, demand + minimum(item, context) - numberValue(item.stock));
  }

  function riskLabel(item, context) {
    if (item && item._assistantRisk) return String(item._assistantRisk);
    if (typeof context.risk === 'function') {
      const value = context.risk(item, demandTotal(item, context));
      return Array.isArray(value) ? value[0] : String(value || '');
    }
    const demand = demandTotal(item, context);
    const hasOrder = itemHasOrder(item, context);
    if (demand <= 0) return 'Regular';
    if (numberValue(item.stock) <= 0) return 'Crítico';
    if (hasOrder) return 'Em atenção';
    return numberValue(item.stock) < demand ? 'Crítico' : 'Regular';
  }

  function riskReason(item, context, projectedBalance = null, required = null) {
    const demand = demandTotal(item, context);
    const stock = numberValue(item.stock);
    const safety = minimum(item, context);
    const hasOrder = itemHasOrder(item, context);
    const balance = projectedBalance === null ? stock - demand : numberValue(projectedBalance);
    const need = required === null ? demand : numberValue(required);
    if (balance < 0) return `Risco de falta: saldo projetado de ${ptNumber(balance)} ${item.unit || 'UN'} após uma necessidade de ${ptNumber(need)} ${item.unit || 'UN'}.`;
    if (stock <= 0 && demand > 0) return `Estoque zerado com demanda cadastrada de ${ptNumber(demand)} ${item.unit || 'UN'}.`;
    if (demand > stock && !hasOrder) return `Demanda de ${ptNumber(demand)} ${item.unit || 'UN'} superior ao estoque de ${ptNumber(stock)} ${item.unit || 'UN'}, sem pedido aberto.`;
    if (stock < safety && safety > 0) return `Estoque de ${ptNumber(stock)} ${item.unit || 'UN'} abaixo do mínimo configurado de ${ptNumber(safety)} ${item.unit || 'UN'}.`;
    if (hasOrder && demand > 0) return `Há demanda de ${ptNumber(demand)} ${item.unit || 'UN'} e pedido registrado; acompanhar a cobertura e o recebimento.`;
    if (demand > 0) return `Há demanda cadastrada de ${ptNumber(demand)} ${item.unit || 'UN'} e estoque disponível de ${ptNumber(stock)} ${item.unit || 'UN'}.`;
    if (numberValue(item.stockMax) > 0 && stock > numberValue(item.stockMax)) return `Estoque de ${ptNumber(stock)} ${item.unit || 'UN'} acima do máximo cadastrado de ${ptNumber(item.stockMax)} ${item.unit || 'UN'}.`;
    return 'Sem evidência suficiente nos campos carregados para detalhar um risco adicional.';
  }

  function demandByMonth(item) {
    return positiveEntries(item.demands).map(([month, quantity]) => `${month.replace(/^DEM\s*/i, '')}: ${ptNumber(quantity)} ${item.unit || 'UN'}`).join('\n') || 'Sem demanda registrada';
  }

  function ordersByMonth(item) {
    return positiveEntries(item.orders).map(([month, quantity]) => `${month}: ${ptNumber(quantity)} ${item.unit || 'UN'}`).join('\n') || 'Sem pedido mensal positivo';
  }

  function obtentionText(item) {
    const entries = Array.isArray(item.obtention) ? item.obtention.filter(entry => numberValue(entry.quantity) > 0) : [];
    if (!entries.length) return 'Sem registro em obtenção';
    return entries.map(entry => {
      const fields = [
        entry.request ? `SC ${entry.request}` : '',
        `${ptNumber(entry.quantity)} ${item.unit || 'UN'}`,
        entry.plannedDate ? `previsão ${readableDate(entry.plannedDate)}` : '',
        entry.status ? `status ${entry.status}` : '',
        entry.purchaseOrder ? `pedido de compra ${entry.purchaseOrder}` : ''
      ].filter(Boolean);
      return fields.join(' · ');
    }).join('\n');
  }

  function baseItemFields(item, context) {
    const total = demandTotal(item, context);
    return {
      code: String(item.code || ''),
      description: String(item.description || ''),
      analyst: String(item.analyst || ''),
      family: String(item.family || ''),
      obtentionType: String(item.obtentionType || ''),
      unit: String(item.unit || 'UN'),
      stock: numberValue(item.stock),
      safety: minimum(item, context),
      stockMax: numberValue(item.stockMax),
      stockValue: numberValue(item.stockValue),
      demandTotal: total,
      demandByMonth: demandByMonth(item),
      ordersByMonth: ordersByMonth(item),
      obtentionText: obtentionText(item),
      risk: riskLabel(item, context),
      hasOrder: itemHasOrder(item, context),
      suggestedPurchase: suggested(item, context, total),
      riskReason: riskReason(item, context),
      colocarSC: String(item.colocarSC || '')
    };
  }

  function chooseWeek(requested, options, today) {
    const candidates = (options || []).filter(option => Number(option.week) === requested.week
      && (!requested.year || Number(option.year) === requested.year));
    if (!candidates.length) return { option: null, candidates: [] };
    const currentYear = (today instanceof Date ? today : new Date()).getFullYear();
    candidates.sort((a, b) => {
      const da = Math.abs(Number(a.year) - currentYear);
      const db = Math.abs(Number(b.year) - currentYear);
      return da - db || Number(b.year) - Number(a.year);
    });
    return { option: candidates[0], candidates };
  }

  function weeklyItem(row, context, weekOption) {
    const item = row.item || {};
    const base = baseItemFields(item, context);
    const record = row.record || {};
    const order = row.order && typeof row.order === 'object' ? row.order : {};
    const latestReceipt = numberValue(row.weeklyReceiptQuantity ?? row.receiptQuantity ?? order.quantity ?? row.order);
    return {
      ...base,
      en: String(row.en || record.en || ''),
      pv: String(row.pv || record.pv || record.pedidoVenda || ''),
      client: String(record.client || record.cliente || ''),
      model: String(row.usage || row.model || record.model || item.model || ''),
      productionStatus: String(record.productionStatus || ''),
      processStatus: String(record.processStatus || ''),
      date: String(row.date || record.finalDate || ''),
      week: weekOption.label || `Semana ${weekOption.week}/${weekOption.year}`,
      required: numberValue(row.required),
      period: String(row.period || ''),
      receiptMonth: String(row.orderMonth || ''),
      receiptQuantity: latestReceipt,
      projectedBalance: numberValue(row.balanceWithOrder),
      shortageQuantity: Math.max(0, -numberValue(row.balanceWithOrder)),
      purchaseRequest: String(order.request || ''),
      purchaseOrder: String(order.purchaseOrder || ''),
      plannedDelivery: String(order.deliveryDate || ''),
      display: {
        en: String(row.en || record.en || '—'),
        code: base.code,
        description: base.description,
        model: String(row.usage || row.model || record.model || item.model || '—'),
        required: `${ptNumber(row.required)} ${base.unit}`,
        stock: `${ptNumber(base.stock)} ${base.unit}`,
        receipt: `${row.orderMonth || 'Sem recebimento previsto'} · ${latestReceipt ? `${ptNumber(latestReceipt)} ${base.unit}` : '0'}`,
        balance: `${ptNumber(row.balanceWithOrder)} ${base.unit}`
      },
      details: {
        'EN / pedido de venda': `${String(row.en || record.en || '—')} / ${String(row.pv || record.pv || record.pedidoVenda || '—')}`,
        'Cliente': String(record.client || record.cliente || '—'),
        'Data programada': readableDate(row.date || record.finalDate),
        'Status de produção': String(record.productionStatus || '—'),
        'Status do processo': String(record.processStatus || '—'),
        'Família': base.family,
        'Tipo de obtenção': base.obtentionType,
        'Analista': base.analyst,
        'Estoque de segurança': `${ptNumber(base.safety)} ${base.unit}`,
        'Estoque máximo': `${ptNumber(base.stockMax)} ${base.unit}`,
        'Valor do estoque': base.stockValue,
        'Demanda cadastrada por mês': base.demandByMonth,
        'Pedidos cadastrados por mês': base.ordersByMonth,
        'Recebimento considerado no cálculo semanal': `${row.orderMonth || '—'} · ${ptNumber(latestReceipt)} ${base.unit}`,
        'Saldo projetado após a necessidade': `${ptNumber(row.balanceWithOrder)} ${base.unit}`,
        'SCs e previsões registradas': base.obtentionText,
        'Campo colocarSC': base.colocarSC
      },
      export: {
        en: String(row.en || record.en || ''), pv: String(row.pv || record.pv || record.pedidoVenda || ''),
        client: String(record.client || record.cliente || ''), model: String(row.usage || row.model || record.model || item.model || ''),
        date: readableDate(row.date || record.finalDate), productionStatus: String(record.productionStatus || ''), processStatus: String(record.processStatus || ''),
        week: weekOption.label || '', code: base.code, description: base.description, analyst: base.analyst,
        family: base.family, obtentionType: base.obtentionType, unit: base.unit, required: numberValue(row.required),
        stock: base.stock, safety: base.safety, stockMax: base.stockMax, stockValue: base.stockValue,
        receiptMonth: String(row.orderMonth || ''), receiptQuantity: latestReceipt,
        projectedBalance: numberValue(row.balanceWithOrder), shortageQuantity: Math.max(0, -numberValue(row.balanceWithOrder)),
        demandTotal: base.demandTotal, demandByMonth: base.demandByMonth, ordersByMonth: base.ordersByMonth,
        purchaseRequest: String(order.request || ''), purchaseOrder: String(order.purchaseOrder || ''),
        plannedDelivery: readableDate(order.deliveryDate), obtentionText: base.obtentionText, colocarSC: base.colocarSC
      },
      sourceItem: item
    };
  }

  // A fonte semanal tem uma linha por material em cada EN. Para o NEXT AI,
  // a unidade visual é o material: uma linha por código, com as ocorrências
  // agrupadas nos detalhes do código clicável.
  function consolidateWeeklyRows(rows, context, weekOption) {
    const groups = new Map();
    (rows || []).forEach(row => {
      const code = String(row.code || row.item?.code || '').trim();
      if (!code) return;
      if (!groups.has(code)) groups.set(code, []);
      groups.get(code).push(row);
    });
    return [...groups.entries()].map(([code, occurrences]) => {
      const first = occurrences[0];
      const item = first.item || {};
      const stock = numberValue(item.stock);
      const required = occurrences.reduce((sum, row) => sum + numberValue(row.required), 0);
      const receiptQuantity = occurrences.reduce((sum, row) => sum + numberValue(row.weeklyReceiptQuantity ?? row.receiptQuantity ?? row.order?.quantity ?? row.order), 0);
      const enList = [...new Set(occurrences.map(row => String(row.en || row.record?.en || '').trim()).filter(Boolean))];
      const pvList = [...new Set(occurrences.map(row => String(row.pv || row.record?.pv || row.record?.pedidoVenda || '').trim()).filter(Boolean))];
      const clientList = [...new Set(occurrences.map(row => String(row.record?.client || row.record?.cliente || '').trim()).filter(Boolean))];
      const representative = {
        ...first,
        code,
        en: enList.join(' · '),
        pv: pvList.join(' · '),
        required,
        weeklyReceiptQuantity: receiptQuantity,
        receiptQuantity,
        balanceWithOrder: stock + receiptQuantity - required,
        order: first.order || {},
        _weeklyOccurrenceCount: occurrences.length
      };
      const entry = weeklyItem(representative, context, weekOption);
      entry.occurrenceCount = occurrences.length;
      entry.display.en = enList.length ? enList.join(' · ') : '—';
      entry.display.required = `${ptNumber(required)} ${entry.unit}`;
      entry.display.receipt = `${first.orderMonth || 'Sem recebimento previsto'} · ${receiptQuantity ? `${ptNumber(receiptQuantity)} ${entry.unit}` : '0'}`;
      entry.display.balance = `${ptNumber(representative.balanceWithOrder)} ${entry.unit}`;
      entry.details['ENs relacionadas'] = enList.join(' · ') || '—';
      entry.details['Pedidos de venda relacionados'] = pvList.join(' · ') || '—';
      entry.details['Clientes relacionados'] = clientList.join(' · ') || '—';
      entry.details['Ocorrências agrupadas'] = `${occurrences.length} ${occurrences.length === 1 ? 'ocorrência' : 'ocorrências'} para este código`;
      entry.details['Necessidade total agrupada'] = `${ptNumber(required)} ${entry.unit}`;
      entry.export.en = enList.join(' · ');
      entry.export.pv = pvList.join(' · ');
      entry.export.required = required;
      entry.export.receiptQuantity = receiptQuantity;
      entry.export.projectedBalance = representative.balanceWithOrder;
      entry.export.shortageQuantity = Math.max(0, -representative.balanceWithOrder);
      return entry;
    });
  }

  const weeklyColumns = [
    ['en', 'EN', 16], ['pv', 'Pedido de venda', 20], ['client', 'Cliente', 28], ['model', 'Modelo / estrutura', 28],
    ['date', 'Data programada', 16], ['productionStatus', 'Status de produção', 20], ['week', 'Semana', 18],
    ['code', 'Código', 24], ['description', 'Descrição', 44], ['analyst', 'Analista', 18], ['family', 'Família', 24],
    ['obtentionType', 'Obtenção', 16], ['unit', 'Unidade', 12], ['required', 'Quantidade necessária', 20],
    ['stock', 'Estoque atual', 16], ['safety', 'Estoque de segurança', 20], ['stockMax', 'Estoque máximo', 16],
    ['receiptMonth', 'Mês de recebimento considerado', 26], ['receiptQuantity', 'Quantidade recebida / prevista', 24],
    ['projectedBalance', 'Saldo após necessidade', 22], ['shortageQuantity', 'Falta projetada', 18],
    ['demandTotal', 'Demanda total cadastrada', 22], ['demandByMonth', 'Demanda por mês', 38], ['ordersByMonth', 'Pedidos por mês', 38],
    ['purchaseRequest', 'SC mais recente', 20], ['purchaseOrder', 'Pedido de compra', 22], ['plannedDelivery', 'Previsão mais recente', 20],
    ['obtentionText', 'Registros de obtenção', 48], ['stockValue', 'Valor do estoque', 18], ['colocarSC', 'Campo colocarSC', 18], ['newCritical', 'Novo material crítico?', 20]
  ];
  const overdueColumns = [
    ['code', 'Código', 24], ['description', 'Descrição', 44], ['analyst', 'Analista', 18], ['family', 'Família', 24],
    ['obtentionType', 'Obtenção', 16], ['unit', 'Unidade', 12], ['stock', 'Estoque atual', 16],
    ['safety', 'Estoque de segurança', 20], ['stockMax', 'Estoque máximo', 16], ['stockValue', 'Valor do estoque', 18],
    ['demandTotal', 'Demanda total cadastrada', 22], ['demandByMonth', 'Demanda por mês', 38],
    ['overdueOrdersText', 'Pedido em mês vencido', 34], ['ordersByMonth', 'Pedidos por mês', 38],
    ['obtentionText', 'Registros de obtenção: SC, quantidade, previsão, status e pedido de compra', 52],
    ['suggestedPurchase', 'Compra sugerida conforme regra do dashboard', 28], ['colocarSC', 'Campo colocarSC', 18]
  ];
  const materialColumns = [
    ['code', 'Código', 24], ['description', 'Descrição', 44], ['analyst', 'Analista', 18], ['family', 'Família', 24],
    ['obtentionType', 'Obtenção', 16], ['unit', 'Unidade', 12], ['stock', 'Estoque atual', 16],
    ['safety', 'Estoque de segurança', 20], ['stockMax', 'Estoque máximo', 16], ['stockValue', 'Valor do estoque', 18],
    ['risk', 'Classificação de risco', 20], ['demandTotal', 'Demanda total cadastrada', 22], ['demandByMonth', 'Demanda por mês', 38],
    ['suggestedPurchase', 'Compra sugerida conforme regra do dashboard', 28], ['ordersByMonth', 'Pedidos por mês', 38],
    ['obtentionText', 'Registros de obtenção: SC, quantidade, previsão, status e pedido de compra', 52], ['colocarSC', 'Campo colocarSC', 18]
  ];

  function materialItem(item, context, overdueList = []) {
    const base = baseItemFields(item, context);
    const overdueOrdersText = overdueList.map(entry => `${entry.month}: ${ptNumber(entry.quantity)} ${item.unit || 'UN'}`).join('\n') || '—';
    const display = {
      code: base.code,
      description: base.description,
      analyst: base.analyst || '—',
      family: base.family || '—',
      obtention: base.obtentionType || '—',
      stock: `${ptNumber(base.stock)} ${base.unit}`,
      safety: `${ptNumber(base.safety)} ${base.unit}`,
      demand: `${ptNumber(base.demandTotal)} ${base.unit}`,
      risk: base.risk,
      reason: base.riskReason,
      pending: overdueOrdersText
    };
    const details = {
      'Analista': base.analyst,
      'Família': base.family,
      'Tipo de obtenção': base.obtentionType,
      'Unidade': base.unit,
      'Estoque atual': `${ptNumber(base.stock)} ${base.unit}`,
      'Estoque de segurança configurado': `${ptNumber(base.safety)} ${base.unit}`,
      'Estoque máximo': `${ptNumber(base.stockMax)} ${base.unit}`,
      'Valor do estoque': base.stockValue,
      'Classificação de risco': base.risk,
      'Motivo da classificação': base.riskReason,
      'Demanda total cadastrada (todos os meses da base)': `${ptNumber(base.demandTotal)} ${base.unit}`,
      'Demanda por mês': base.demandByMonth,
      'Pedidos vencidos pela regra PED do dashboard': overdueOrdersText,
      'Todos os pedidos mensais': base.ordersByMonth,
      'Registros de obtenção (SC, quantidade, data prevista, status e pedido de compra)': base.obtentionText,
      'Compra sugerida pela regra do dashboard': `${ptNumber(base.suggestedPurchase)} ${base.unit}`,
      'Campo colocarSC': base.colocarSC
    };
    return {
      ...base,
      overdueOrdersText,
      display,
      details,
      export: { ...base, overdueOrdersText },
      sourceItem: item
    };
  }

  function matchesMaterialFilters(item, filters = {}, context = {}) {
    if (!item) return false;
    const itemCode = String(item.code || '');
    const demand = demandTotal(item, context);
    if (filters.analyst && normalize(item.analyst) !== normalize(filters.analyst)) return false;
    if (filters.codes?.length && !filters.codes.includes(itemCode)) return false;
    if (filters.categoryTerms?.length) {
      const terms = new Set(`${item.description || ''} ${item.family || ''}`
        .split(/[^\p{L}\p{N}]+/u).map(canonicalToken).filter(Boolean));
      if (!filters.categoryTerms.every(term => terms.has(term))) return false;
    }
    if (filters.requireDemand && demand <= 0) return false;
    if (filters.requireNoDemand && demand > 0) return false;
    if (filters.requireNoOrder && itemHasOrder(item, context)) return false;
    if (filters.requireOrder && !itemHasOrder(item, context)) return false;
    if (filters.requireOverdue && !asOverdueOrders(item, context).length) return false;
    if (filters.requireCritical && riskLabel(item, context).toLowerCase() !== 'crítico') return false;
    if (filters.requireAttention && riskLabel(item, context).toLowerCase() !== 'em atenção') return false;
    if (filters.requireBelowMinimum && numberValue(item.stock) >= minimum(item, context)) return false;
    if (filters.requireAboveMaximum && (!numberValue(item.stockMax) || numberValue(item.stock) <= numberValue(item.stockMax))) return false;
    if (filters.requireSufficientStock && (demand <= 0 || numberValue(item.stock) < demand)) return false;
    if (filters.requireNeedsPurchase && suggested(item, context, demand) <= 0) return false;
    if (filters.requireProductionImpact && !(demand > 0 && (riskLabel(item, context).toLowerCase() === 'crítico' || numberValue(item.stock) < demand))) return false;
    if (filters.requireInStock && numberValue(item.stock) <= 0) return false;
    if (filters.requireOutOfStock && numberValue(item.stock) > 0) return false;
    if (filters.purchasedOnly && !isPurchased(item, context)) return false;
    if (filters.manufacturedOnly && !/^fabricad[oa](?:\s|$)/i.test(String(item.obtentionType || '').trim())) return false;
    return true;
  }

  function filterDescription(filters = {}) {
    const parts = [];
    if (filters.analyst) parts.push(`analista ${filters.analyst}`);
    if (filters.categoryTerms?.length) parts.push(filters.categoryTerms.join(' '));
    if (filters.requireDemand) parts.push('com demanda');
    if (filters.requireNoDemand) parts.push('sem demanda');
    if (filters.requireNoOrder) parts.push('sem pedido');
    if (filters.requireOrder) parts.push('com pedido');
    if (filters.requireOverdue) parts.push('em atraso');
    if (filters.requireCritical) parts.push('críticos');
    if (filters.requireAttention) parts.push('em atenção');
    if (filters.requireBelowMinimum) parts.push('abaixo do mínimo');
    if (filters.requireAboveMaximum) parts.push('acima do máximo');
    if (filters.requireSufficientStock) parts.push('com estoque suficiente');
    if (filters.requireNeedsPurchase) parts.push('com necessidade de compra');
    if (filters.requireProductionImpact) parts.push('com impacto potencial na produção');
    if (filters.requireInStock) parts.push('com estoque');
    if (filters.requireOutOfStock) parts.push('sem estoque');
    if (filters.purchasedOnly && !filters.requireNoOrder) parts.push('comprados');
    if (filters.manufacturedOnly) parts.push('fabricados');
    return parts.join(' · ');
  }

  function resultBase(question, parsed, title, note) {
    return { question, intent: parsed.intent, title, note, items: [], count: 0, displayColumns: [], columns: [], detailItems: [] };
  }

  function evaluateRaw(question, context = {}) {
    const parsed = parseQuestion(question, context);
    const items = Array.isArray(context.items) ? context.items : [];
    const today = context.today instanceof Date ? context.today : new Date();
    let result;

    if (parsed.intent === 'help') {
      return { ...resultBase(question, parsed, 'Posso consultar os dados do painel', 'O chat interpreta perguntas por regras locais, sem enviar dados para APIs externas. Posso consultar materiais, pedidos, risco, semanas, Kanban, estruturas e explicar as abas do dashboard.'), help: true, guideEntries: questionBank.tabs || [] };
    }
    if (parsed.intent === 'dashboard_guide') {
      return { ...resultBase(question, parsed, 'Abas e dados do dashboard', 'Aqui está o mapa das telas, o que cada uma apresenta e quais fontes locais alimentam os dados.'), help: true, guideEntries: questionBank.tabs || [] };
    }
    if (parsed.intent === 'tab_guide') {
      const entry = (questionBank.tabs || []).find(tab => tab.key === parsed.tab?.key);
      if (!entry) return { ...resultBase(question, parsed, 'Não identifiquei essa aba', 'Peça a lista de abas do sistema ou mencione o nome da tela.'), help: true };
      return { ...resultBase(question, parsed, `Aba ${entry.label}`, `${entry.description} Fonte: ${entry.sources}`), help: true, guideEntries: [entry] };
    }
    if (parsed.intent === 'model_structure_missing') {
      const available = Object.keys(context.models || {}).join(', ');
      return { ...resultBase(question, parsed, 'Informe o modelo da estrutura', available ? `Exemplos de modelos/estruturas carregados: ${available}.` : 'Não há estruturas de modelos carregadas nesta base.'), help: true };
    }
    if (parsed.intent === 'model_structure') {
      const components = Array.isArray(context.models?.[parsed.model]) ? context.models[parsed.model] : [];
      if (!components.length) return { ...resultBase(question, parsed, `Não encontrei a estrutura ${parsed.model}`, 'Confira o nome do modelo na Explosão carregada.'), help: true };
      const itemByCode = new Map(items.map(item => [String(item.code || '').trim(), item]));
      const structureColumns = [...materialColumns, ['quantityPerVehicle', 'Quantidade por veículo', 20]];
      const resultStructure = resultBase(question, parsed, `Materiais da estrutura ${parsed.model}`, `A lista vem da estrutura cadastrada na Explosão. São ${components.length} linhas de componentes; materiais repetidos com o mesmo código aparecem consolidados quando a base os traz assim.`);
      resultStructure.items = components.map(component => {
        const code = String(component.code || '').trim();
        const source = itemByCode.get(code) || { ...component, code, stock: 0, safety: 0, unit: component.unit || 'UN', demands: {}, orders: {}, obtention: [] };
        const mapped = materialItem(source, context);
        mapped.quantityPerVehicle = numberValue(component.quantity);
        mapped.display.quantityPerVehicle = `${ptNumber(component.quantity)} ${source.unit || 'UN'}`;
        mapped.details['Quantidade por veículo na estrutura'] = mapped.display.quantityPerVehicle;
        mapped.export.quantityPerVehicle = numberValue(component.quantity);
        return mapped;
      }).filter(item => matchesMaterialFilters(item.sourceItem, parsed.filters, context));
      resultStructure.count = resultStructure.items.length;
      resultStructure.displayColumns = [['code', 'Código'], ['description', 'Descrição'], ['quantityPerVehicle', 'Qtd./veículo'], ['analyst', 'Analista'], ['stock', 'Estoque'], ['risk', 'Risco']];
      resultStructure.columns = structureColumns;
      resultStructure.detailItems = resultStructure.items.map(entry => entry.sourceItem);
      resultStructure.emptyMessage = `A estrutura ${parsed.model} existe, mas nenhum componente corresponde aos filtros solicitados.`;
      return resultStructure;
    }
    if (parsed.intent === 'portfolio_summary') {
      const matching = items.filter(item => matchesMaterialFilters(item, parsed.filters, context));
      const summaryResult = resultBase(question, parsed, `Resumo da carteira${parsed.filters.analyst ? ` · ${parsed.filters.analyst}` : ''}`, 'Resumo calculado sobre os materiais encontrados na base local. Os indicadores não substituem a validação de Compras e da programação produtiva.');
      summaryResult.items = matching.map(item => materialItem(item, context));
      summaryResult.count = summaryResult.items.length;
      summaryResult.displayColumns = [['code', 'Código'], ['description', 'Descrição'], ['analyst', 'Analista'], ['stock', 'Estoque'], ['demand', 'Demanda total'], ['risk', 'Risco'], ['purchase', 'Compra sugerida']];
      summaryResult.items.forEach(entry => {
        entry.display.demand = `${ptNumber(entry.demandTotal)} ${entry.unit}`;
        entry.display.purchase = `${ptNumber(entry.suggestedPurchase)} ${entry.unit}`;
      });
      summaryResult.columns = materialColumns;
      summaryResult.detailItems = summaryResult.items.map(entry => entry.sourceItem);
      summaryResult.emptyMessage = 'Não encontrei materiais para essa carteira na base local.';
      return summaryResult;
    }
    if (parsed.intent === 'portfolio_priority') {
      const priorityScore = item => {
        const risk = String(riskLabel(item, context)).toLowerCase();
        const demand = demandTotal(item, context);
        const stock = numberValue(item.stock);
        const score = (risk.includes('crít') ? 100 : risk.includes('aten') ? 55 : 10)
          + (stock <= 0 ? 35 : stock < demand ? 25 : 0)
          + (!itemHasOrder(item, context) ? 20 : 0)
          + Math.min(20, suggested(item, context, demand));
        return score;
      };
      const matching = items.filter(item => matchesMaterialFilters(item, { ...parsed.filters, requireProductionImpact: true }, context))
        .sort((a, b) => priorityScore(b) - priorityScore(a));
      const priorityResult = resultBase(question, parsed, `Prioridades para proteger a produção${parsed.filters.analyst ? ` · ${parsed.filters.analyst}` : ''}`, `Analisei a carteira local e ordenei os materiais pelo risco de falta, estoque disponível, ausência de pedido e necessidade de compra. O período solicitado foi interpretado como ${parsed.period?.label || 'o horizonte informado'}.`);
      priorityResult.items = matching.map(item => materialItem(item, context));
      priorityResult.count = priorityResult.items.length;
      priorityResult.displayColumns = [['code', 'Código'], ['description', 'Descrição'], ['analyst', 'Analista'], ['stock', 'Estoque'], ['demand', 'Demanda total'], ['risk', 'Risco'], ['purchase', 'Compra sugerida']];
      priorityResult.items.forEach(entry => { entry.display.demand = `${ptNumber(entry.demandTotal)} ${entry.unit}`; entry.display.purchase = `${ptNumber(entry.suggestedPurchase)} ${entry.unit}`; });
      priorityResult.columns = materialColumns;
      priorityResult.detailItems = priorityResult.items.map(entry => entry.sourceItem);
      priorityResult.emptyMessage = 'Não encontrei materiais da carteira com evidência suficiente de risco de abastecimento nos dados locais.';
      priorityResult.limitations = 'A priorização é determinística e baseada nos campos carregados. A confirmação de impacto produtivo depende da programação semanal e deve ser validada com o Mapa Produtivo.';
      return priorityResult;
    }
    if (parsed.intent === 'unknown') {
      return { ...resultBase(question, parsed, 'Não entendi o tipo de consulta', 'Tente combinar um material ou analista com condições como com demanda, sem pedido, atrasado, crítico ou abaixo do mínimo.'), help: true };
    }
    if (parsed.intent === 'weekly_missing_week') {
      return { ...resultBase(question, parsed, 'Informe a semana que deseja consultar', 'Exemplos: “itens que vão faltar na semana 50” ou “críticos da S50/2026”.'), help: true };
    }
    if (parsed.intent === 'new_critical_missing_week') {
      return { ...resultBase(question, parsed, 'Informe a semana para comparar', 'A novidade é calculada comparando os materiais críticos da semana solicitada com os da semana anterior disponível no Mapa Produtivo.'), help: true };
    }
    if (parsed.intent === 'week_clarification') {
      return { ...resultBase(question, parsed, 'O que deseja consultar nessa semana?', `Inclua o que procura, por exemplo: “itens que vão faltar na semana ${parsed.week.week}”.`), help: true };
    }

    if (parsed.intent === 'kanban_items') {
      const kanbanItems = Array.isArray(context.kanbanItems) ? context.kanbanItems : [];
      const matching = kanbanItems.filter(item => matchesMaterialFilters(item, parsed.filters, context));
      const qualifier = parsed.filters.requireCritical ? 'críticos' : parsed.filters.requireAttention ? 'em atenção' : parsed.filters.requireBelowMinimum ? 'abaixo do mínimo' : 'consultados';
      const resultKanban = resultBase(question, parsed, `Itens ${qualifier} do Kanban`, 'Esta resposta consulta o catálogo e a mesma classificação exibida na tela Kanban, usando o estoque, a demanda e os pedidos da Explosão carregada.');
      resultKanban.items = matching.map(item => materialItem(item, context));
      resultKanban.count = resultKanban.items.length;
      resultKanban.displayColumns = [['code', 'Código'], ['description', 'Descrição'], ['analyst', 'Analista'], ['family', 'Categoria'], ['stock', 'Estoque'], ['safety', 'Mínimo'], ['demand', 'Demanda total'], ['risk', 'Risco'], ['purchase', 'Compra sugerida']];
      resultKanban.items.forEach(entry => {
        entry.display.demand = `${ptNumber(entry.demandTotal)} ${entry.unit}`;
        entry.display.safety = `${ptNumber(entry.safety)} ${entry.unit}`;
        entry.display.purchase = `${ptNumber(entry.suggestedPurchase)} ${entry.unit}`;
      });
      resultKanban.columns = materialColumns;
      resultKanban.detailItems = resultKanban.items.map(entry => entry.sourceItem);
      resultKanban.emptyMessage = `Não encontrei itens no catálogo Kanban que atendam a essa combinação${filterDescription(parsed.filters) ? ` (${filterDescription(parsed.filters)})` : ''}.`;
      resultKanban.footerNote = `Catálogo Kanban local: ${kanbanItems.length} código(s). Os códigos sem vínculo com a Explosão ficam como cadastro pendente e não são classificados como críticos.`;
      return resultKanban;
    }

    if (parsed.intent === 'weekly_shortage') {
      const { option } = chooseWeek(parsed.week, context.weekOptions || [], today);
      if (!option) {
        const available = (context.weekOptions || []).map(entry => entry.label).join(', ');
        const requestedLabel = `Semana ${String(parsed.week.week).padStart(2, '0')}${parsed.week.year ? `/${parsed.week.year}` : ''}`;
        const missingWeek = resultBase(question, parsed, `Não encontrei ${requestedLabel}`, available ? `Semanas disponíveis no Mapa Produtivo: ${available}.` : 'O Mapa Produtivo não contém semanas disponíveis para consulta.');
        missingWeek.emptyMessage = available ? `Não encontrei ${requestedLabel}. ${missingWeek.note}` : `${requestedLabel}: ${missingWeek.note}`;
        return missingWeek;
      }
      const weeklyRows = typeof context.getWeeklyRows === 'function' ? context.getWeeklyRows(option.key) || [] : [];
      const priorWeek = (context.weekOptions || [])
        .filter(entry => Number(entry.year) < Number(option.year)
          || (Number(entry.year) === Number(option.year) && Number(entry.week) < Number(option.week)))
        .sort((a, b) => Number(a.year) - Number(b.year) || Number(a.week) - Number(b.week))
        .slice(-1)[0] || null;
      const priorRows = priorWeek && typeof context.getWeeklyRows === 'function' ? context.getWeeklyRows(priorWeek.key) || [] : [];
      const priorCodes = new Set(priorRows.map(row => String(row.code || row.item?.code || '')).filter(Boolean));
      const newCriticalCodes = new Set(priorWeek ? weeklyRows.map(row => String(row.code || row.item?.code || '')).filter(code => code && !priorCodes.has(code)) : []);
      const filteredRows = weeklyRows.filter(row => matchesMaterialFilters(row.item, parsed.filters, context)
        && (!parsed.filters.onlyNewCritical || newCriticalCodes.has(String(row.code || row.item?.code || ''))));
      const materialCodes = new Set(filteredRows.map(row => String(row.code || row.item?.code || '')).filter(Boolean));
      const noRequestCodes = new Set(filteredRows
        .filter(row => !String(row.order?.request || '').trim())
        .map(row => String(row.code || row.item?.code || '')).filter(Boolean));
      const newCodesInResult = new Set([...newCriticalCodes].filter(code => materialCodes.has(code)));
      const carCount = new Set(filteredRows
        .map(row => String(row.en || row.record?.en || '').trim().toUpperCase())
        .filter(Boolean)).size;
      const showNovelty = !!parsed.filters.onlyNewCritical;
      const title = parsed.filters.onlyNewCritical
        ? `Novos itens críticos da ${option.label}`
        : parsed.filters.requireCritical ? `Itens críticos da ${option.label}` : `Faltas previstas para ${option.label}`;
      result = resultBase(question, parsed, title, 'Claro, aqui estão os materiais críticos da semana. Cada código aparece uma única vez; as ENs relacionadas ficam agrupadas nos detalhes.');
      result.week = option;
      result.comparisonWeek = priorWeek;
      const consolidatedItems = consolidateWeeklyRows(filteredRows, context, option);
      result.summary = [
        { label: 'Carros com itens críticos', value: carCount },
        { label: 'Materiais únicos', value: materialCodes.size },
        { label: 'Ocorrências agrupadas', value: filteredRows.length },
        { label: 'Materiais sem solicitação', value: noRequestCodes.size }
      ];
      if (showNovelty) result.summary.push({ label: priorWeek ? `Novos materiais vs. ${priorWeek.label}` : 'Novos materiais críticos', value: priorWeek ? newCodesInResult.size : 'Sem semana anterior' });
      result.note = `Na ${option.label}, há ${carCount} carro(s) na lista semanal de itens críticos, ${filteredRows.length} ocorrência(s) em ${materialCodes.size} material(is) único(s), dos quais ${noRequestCodes.size} sem solicitação.${showNovelty ? ` ${priorWeek ? `${newCodesInResult.size} material(is) entraram na crítica em comparação com ${priorWeek.label}.` : 'Não há uma semana anterior disponível para medir novas entradas na crítica.'}` : ''}`;
      result.items = consolidatedItems.map(entry => {
        entry.newCritical = showNovelty && newCriticalCodes.has(entry.code);
        if (showNovelty) {
          entry.display.newCritical = entry.newCritical ? 'Sim · novo nesta semana' : 'Não';
          entry.details['Entrada na crítica'] = entry.newCritical
            ? `Novo material crítico em comparação com ${priorWeek?.label || 'semana anterior indisponível'}`
            : priorWeek ? `Já estava crítico em ${priorWeek.label} ou em semana anterior` : 'Sem semana anterior disponível para comparação';
          entry.export.newCritical = entry.newCritical ? 'Sim' : 'Não';
        }
        return entry;
      });
      result.count = result.items.length;
      result.occurrenceCount = filteredRows.length;
      result.displayColumns = [
        ['en', 'EN'], ['code', 'Código'], ['description', 'Descrição'], ['model', 'Modelo'],
        ['required', 'Necessário'], ['stock', 'Estoque'], ['receipt', 'Recebimento considerado'], ['balance', 'Saldo projetado'],
        ...(showNovelty ? [['newCritical', 'Novo na crítica?']] : [])
      ];
      result.columns = showNovelty ? weeklyColumns : weeklyColumns.filter(([key]) => key !== 'newCritical');
      result.detailItems = result.items.map(entry => entry.sourceItem);
      result.emptyMessage = parsed.filters.onlyNewCritical && !priorWeek
        ? `Não há semana anterior disponível para comparar as novas entradas na crítica de ${option.label}.`
        : `O cálculo do dashboard não identificou itens críticos comprados para ${option.label} com esses filtros.`;
      result.footerNote = 'Saldo projetado e recebimentos usam o cálculo semanal do Mapa Produtivo; confirme datas e pedidos com Compras.';
      return result;
    }

    if (parsed.intent === 'overdue') {
      const matching = items.filter(item => {
        const lateOrders = asOverdueOrders(item, context);
        return lateOrders.length > 0 && itemHasOrder(item, context)
          && (!parsed.requireDemand || demandTotal(item, context) > 0)
          && matchesMaterialFilters(item, parsed.filters, context);
      });
      const extraFilters = [parsed.filters?.analyst, ...(parsed.filters?.categoryTerms || [])].filter(Boolean).join(' · ');
      const overdueTitle = parsed.requireDemand ? 'Pedidos vencidos com demanda' : 'Materiais com pedidos vencidos';
      result = resultBase(question, parsed, `${overdueTitle}${extraFilters ? ` · ${extraFilters}` : ''}`, 'Atraso segue a regra atual do dashboard: pedido PED positivo em mês anterior ao atual. A data de recebimento e o status devem ser confirmados com Compras.');
      result.requireDemand = parsed.requireDemand;
      result.items = matching.map(item => {
        const mapped = materialItem(item, context, asOverdueOrders(item, context));
        mapped.display.demand = `${ptNumber(mapped.demandTotal)} ${mapped.unit}`;
        return mapped;
      });
      result.count = result.items.length;
      result.displayColumns = [
        ['code', 'Código'], ['description', 'Descrição'], ['analyst', 'Analista'], ['stock', 'Estoque'], ['demand', 'Demanda total'], ['pending', 'Pedido em mês vencido']
      ];
      result.columns = overdueColumns;
      result.detailItems = result.items.map(entry => entry.sourceItem);
      result.emptyMessage = parsed.requireDemand ? 'Não há materiais com pedido PED vencido e demanda positiva cadastrada.' : 'Não há materiais com pedido PED vencido na base carregada.';
      result.footerNote = '“Demanda total” soma todos os meses positivos cadastrados, conforme a regra totalDemand do dashboard.';
      return result;
    }

    if (['critical_without_orders', 'demand_without_orders', 'materials_without_orders', 'critical_items', 'attention_items', 'material_query'].includes(parsed.intent)) {
      const baseMatch = item => {
        if (parsed.intent === 'critical_without_orders') return isPurchased(item, context) && !itemHasOrder(item, context) && riskLabel(item, context).toLowerCase() === 'crítico';
        if (parsed.intent === 'demand_without_orders') return isPurchased(item, context) && !itemHasOrder(item, context) && demandTotal(item, context) > 0;
        if (parsed.intent === 'materials_without_orders') return isPurchased(item, context) && !itemHasOrder(item, context);
        if (parsed.intent === 'critical_items') return isPurchased(item, context) && riskLabel(item, context).toLowerCase() === 'crítico';
        if (parsed.intent === 'attention_items') return riskLabel(item, context).toLowerCase() === 'em atenção';
        return true;
      };
      const matching = items.filter(item => baseMatch(item) && matchesMaterialFilters(item, parsed.filters, context));
      const titles = {
        critical_without_orders: 'Itens críticos comprados sem pedido',
        demand_without_orders: 'Itens comprados com demanda e sem pedido',
        materials_without_orders: 'Itens comprados sem pedido',
        critical_items: 'Itens críticos comprados',
        attention_items: 'Itens comprados em atenção'
      };
      const summary = filterDescription(parsed.filters);
      const extraFilters = [parsed.filters?.analyst, ...(parsed.filters?.categoryTerms || [])].filter(Boolean).join(' · ');
      const title = titles[parsed.intent]
        ? `${titles[parsed.intent]}${extraFilters ? ` · ${extraFilters}` : ''}`
        : `Materiais filtrados${summary ? ` · ${summary}` : ''}`;
      result = resultBase(question, parsed, title, 'Os filtros combinam analista, descrição, família, demanda, pedidos e risco. Cálculos e estoque vêm dos dados locais carregados no dashboard.');
      result.items = matching.map(item => materialItem(item, context));
      result.count = result.items.length;
      result.displayColumns = [
      ['code', 'Código'], ['description', 'Descrição'], ['analyst', 'Analista'], ['family', 'Família'], ['stock', 'Estoque'], ['safety', 'Mínimo'], ['demand', 'Demanda total'], ['risk', 'Risco'], ['purchase', 'Compra sugerida']
      ];
      result.items.forEach(entry => { entry.display.demand = `${ptNumber(entry.demandTotal)} ${entry.unit}`; entry.display.safety = `${ptNumber(entry.safety)} ${entry.unit}`; entry.display.purchase = `${ptNumber(entry.suggestedPurchase)} ${entry.unit}`; entry.display.reason = entry.riskReason; });
      result.columns = materialColumns;
      result.detailItems = result.items.map(entry => entry.sourceItem);
      result.emptyMessage = `Não encontrei itens que atendam a essa combinação${summary ? ` (${summary})` : ''} na base carregada.`;
      if (!result.items.length && parsed.filters.requireAttention && (parsed.filters.requireNoOrder || parsed.filters.requireNoDemand)) {
        result.emptyMessage = 'A consulta foi reconhecida, mas não há correspondências: pela regra atual do dashboard, “Em atenção” exige demanda positiva, estoque maior que zero e pedido aberto. Por isso, “em atenção sem demanda” ou “em atenção sem pedido” não pode ocorrer com a classificação atual.';
      }
      return result;
    }

    return { ...resultBase(question, parsed, 'Consulta não disponível', 'Use uma das perguntas sugeridas.'), help: true };
  }

  function resultInsights(result) {
    const items = Array.isArray(result?.items) ? result.items : [];
    const count = items.length;
    const critical = items.filter(item => String(item.risk || '').toLowerCase().includes('crít')).length;
    const noOrder = items.filter(item => item.hasOrder === false).length;
    const zeroStock = items.filter(item => numberValue(item.stock) <= 0).length;
    const overdue = items.filter(item => item.overdueOrdersText && item.overdueOrdersText !== '—').length;
    const purchase = items.filter(item => numberValue(item.suggestedPurchase) > 0).length;
    return [
      ['Materiais analisados', count],
      ['Críticos', critical],
      ['Sem pedido', noOrder],
      ['Estoque zerado', zeroStock],
      ...(overdue ? [['Pedidos vencidos', overdue]] : []),
      ...(purchase ? [['Com necessidade de compra', purchase]] : [])
    ].filter(([, value]) => value > 0 || ['Materiais analisados', 'Críticos'].includes(String(value)));
  }

  function professionalNote(result, parsed) {
    if (!result || result.help || !Array.isArray(result.items)) return result;
    result.activeFilters = filterDescription(parsed.filters);
    result.insights = resultInsights(result);
    result.relatedQuestions = result.count
      ? ['Agora somente os sem pedido', 'Ordene pelos mais urgentes', 'Quais precisam de compra?']
      : ['Tente retirar um filtro', 'Consulte outra semana', 'Peça os itens críticos comprados'];
    if (!result.items.length) result.limitations = 'A resposta não estima valores: somente registros encontrados na base local são apresentados.';
    return result;
  }

  function evaluate(question, context = {}) {
    const result = evaluateRaw(question, context);
    const parsed = parseQuestion(question, context);
    return professionalNote(result, parsed);
  }

  function examplesMarkup() {
    const examples = questionBank.examples || [];
    return `<div class="assistant-examples"><span>Experimente uma pergunta:</span>${examples.map(example => `<button type="button" class="assistant-prompt" data-chat-prompt="${escapeHtml(example.question)}">${escapeHtml(example.label)}</button>`).join('')}</div>`;
  }

  function guideMarkup(entries) {
    if (!Array.isArray(entries) || !entries.length) return '';
    return `<ul class="assistant-knowledge-list">${entries.map(entry => `<li><strong>${escapeHtml(entry.label)}</strong><span>${escapeHtml(entry.description)}</span><small>Fonte: ${escapeHtml(entry.sources)}</small>${entry.examples?.length ? `<small>Exemplos: ${entry.examples.map(escapeHtml).join(' · ')}</small>` : ''}</li>`).join('')}</ul>`;
  }

  function pendingMarkup() {
    return `<div class="assistant-pending" role="status" aria-live="polite"><span class="assistant-pending-spinner" aria-hidden="true"></span><p>${escapeHtml(questionBank.preparingMessage || 'Claro, já vou preparar a lista. Isso deve levar cerca de 5 segundos.')}</p></div>`;
  }

  function resultMarkup(result, id) {
    if (result.help) {
      return `<div class="assistant-natural-reply"><span class="assistant-reply-label">NEXT AI</span><p>${escapeHtml(result.note)}</p></div>${guideMarkup(result.guideEntries)}${examplesMarkup()}`;
    }
    const visibleCount = Math.min(result.visibleCount || 50, result.items.length);
    const visibleItems = result.items.slice(0, visibleCount);
    const displayColumns = [...(result.displayColumns || []), ['__assistantRisk', 'Situação']];
    const header = displayColumns.map(([, label]) => `<th>${escapeHtml(label)}</th>`).join('');
    const body = visibleItems.map((item, index) => {
      const values = displayColumns.map(([key]) => {
        const value = item.display?.[key] ?? item[key];
        if (key === '__assistantRisk') {
          const risk = String(item.risk || item._assistantRisk || 'Sem classificação');
          const color = risk.toLowerCase().includes('crítico') || risk.toLowerCase().includes('critico') ? 'red' : risk.toLowerCase().includes('atenção') || risk.toLowerCase().includes('atencao') ? 'amber' : 'green';
          return `<td><span class="status ${color}">${escapeHtml(risk)}</span></td>`;
        }
        if (key === 'code') {
          const code = String(value || item.code || '').trim();
          return `<td><button type="button" class="material-code assistant-material-code" data-code="${escapeHtml(code)}" title="Abrir detalhe de ${escapeHtml(code)}">${escapeHtml(code || '—')}</button></td>`;
        }
        return `<td>${escapeHtml(displayValue(value))}</td>`;
      }).join('');
      return `<tr${item.newCritical ? ' class="assistant-new-critical"' : ''}><td class="assistant-row-index">${index + 1}</td>${values}</tr>`;
    }).join('');
    const moreButton = result.items.length > visibleCount
      ? `<button class="secondary-btn assistant-show-more" type="button" data-chat-more="${escapeHtml(id)}">Mostrar mais ${Math.min(50, result.items.length - visibleCount)} · ${visibleCount} de ${result.items.length}</button>`
      : '';
    const table = result.items.length
      ? `<div class="assistant-table-wrap"><table class="data-table assistant-results-table"><thead><tr><th>#</th>${header}</tr></thead><tbody>${body}</tbody></table></div>${moreButton}`
      : `<div class="assistant-empty">${escapeHtml(result.emptyMessage || 'Nenhum resultado encontrado.')}</div>`;
    const summary = result.summary?.length
      ? `<div class="assistant-week-summary" role="group" aria-label="Resumo da semana">${result.summary.map(metric => `<div class="assistant-week-summary-card"><b>${escapeHtml(displayValue(metric.value))}</b><span>${escapeHtml(metric.label)}</span></div>`).join('')}</div>`
      : '';
    const exportButton = result.items.length ? `<button type="button" class="primary-btn assistant-export" data-chat-export="${escapeHtml(id)}">Exportar ${result.items.length} itens para Excel</button>` : '';
    const countLabel = result.intent === 'weekly_shortage'
      ? `${result.count} ${result.count === 1 ? 'material único' : 'materiais únicos'}${result.occurrenceCount > result.count ? ` · ${result.occurrenceCount} ocorrências agrupadas` : ''}`
      : `${result.count} ${result.count === 1 ? 'resultado' : 'resultados'}`;
    const naturalText = result.count ? `Encontrei ${result.count} ${result.count === 1 ? 'resultado' : 'resultados'}. ${result.note || ''}` : (result.emptyMessage || 'Não encontrei resultados para esse pedido.');
    const insights = result.insights?.length ? `<div class="assistant-professional-insights">${result.insights.map(([label, value]) => `<span><b>${escapeHtml(displayValue(value))}</b>${escapeHtml(label)}</span>`).join('')}</div>` : '';
    const active = result.activeFilters ? `<p class="assistant-active-filters"><b>Filtros aplicados:</b> ${escapeHtml(result.activeFilters)}</p>` : '';
    const nextSteps = result.relatedQuestions?.length ? `<div class="assistant-related-questions"><small>Você pode continuar:</small>${result.relatedQuestions.map(question => `<button type="button" class="assistant-prompt" data-chat-prompt="${escapeHtml(question)}">${escapeHtml(question)}</button>`).join('')}</div>` : '';
    const limitation = result.limitations ? `<p class="assistant-result-limitation">${escapeHtml(result.limitations)}</p>` : '';
    return `<div class="assistant-natural-reply"><span class="assistant-reply-label">NEXT AI · ANÁLISE LOCAL</span><p>${escapeHtml(naturalText)}</p>${active}</div>${insights}<div class="assistant-result-head"><div><h3>${escapeHtml(result.title)}</h3>${result.intent === 'weekly_shortage' ? '<small class="assistant-result-subtitle">Código repetido não é duplicado: as ENs ficam agrupadas no detalhe.</small>' : ''}</div><span class="assistant-count">${escapeHtml(countLabel)}</span></div>${summary}${table}${limitation}<div class="assistant-result-footer"><small>${escapeHtml(result.footerNote || 'Consulte um código para abrir os detalhes completos do material.')}</small>${exportButton}</div>${nextSteps}`;
  }

  function questionTypesMarkup() {
    const categories = [
      { title: 'Estoque e cobertura', description: 'Consulte saldo, mínimos, máximos, cobertura e riscos de falta.', examples: ['Como está o estoque?', 'Quais materiais estão abaixo do estoque mínimo?', 'Quais materiais não possuem cobertura para a programação?', 'Quais itens estão acima do estoque máximo?'] },
      { title: 'Demanda e necessidade', description: 'Cruze materiais com demanda, consumo e necessidade de produção.', examples: ['Quais materiais possuem demanda e não possuem pedido?', 'Quais itens têm demanda futura?', 'Quais materiais precisam de compra para evitar ruptura?'] },
      { title: 'Pedidos e Compras', description: 'Encontre materiais sem pedido, com pedido, atrasados ou com necessidade de cobrança.', examples: ['Quais materiais estão sem pedido?', 'Quais itens críticos estão com pedido atrasado?', 'Quais pedidos precisam de cobrança?', 'Quais materiais possuem pedido parcial?'] },
      { title: 'Risco e produção', description: 'Priorize o que pode comprometer o abastecimento e a programação.', examples: ['Quais materiais podem impactar a produção?', 'O que preciso resolver primeiro para não comprometer a produção?', 'Quais itens precisam de antecipação de entrega?', 'Quais materiais são críticos?'] },
      { title: 'Analista e carteira', description: 'Analise a carteira do login ou informe um analista específico.', examples: ['Analise minha carteira.', 'Faça um resumo da carteira do Gabriel.', 'Quais itens do Gabriel precisam de atenção?', 'Mostre os cinco itens mais urgentes do Gabriel.'] },
      { title: 'Semanas e períodos', description: 'Consulte semanas específicas, períodos relativos e comparações.', examples: ['O que vai faltar na semana 50?', 'Quais materiais podem faltar nas próximas três semanas?', 'Compare os materiais críticos das semanas 32 e 33.', 'Quais materiais permanecem críticos por três semanas?'] },
      { title: 'Detalhes e estruturas', description: 'Consulte códigos, descrições, famílias, modelos e estruturas.', examples: ['Mostre os detalhes do código 01.02.03.0000000050.', 'Quais materiais fazem parte da estrutura 10S?', 'Quais parafusos estão com demanda?', 'Quais itens estão no Kanban?'] },
      { title: 'Continuação da conversa', description: 'Faça uma pergunta e refine o resultado sem repetir todos os filtros.', examples: ['Agora somente os sem pedido.', 'E na próxima semana?', 'Desses, quais podem impactar a produção?', 'Ordene pelos mais urgentes.'] }
    ];
    const cards = categories.map(category => `<article class="assistant-question-type-card"><h4>${escapeHtml(category.title)}</h4><p>${escapeHtml(category.description)}</p><div>${category.examples.map(example => `<button type="button" class="assistant-type-example" data-chat-prompt="${escapeHtml(example)}">${escapeHtml(example)}</button>`).join('')}</div></article>`).join('');
    return `<div class="assistant-types-modal" id="assistant-types-modal" hidden><div class="assistant-types-backdrop" data-chat-types-close></div><section class="assistant-types-dialog" role="dialog" aria-modal="true" aria-labelledby="assistant-types-title"><header><div><span class="eyebrow">GUIA DO NEXT AI</span><h3 id="assistant-types-title">Tipos de perguntas</h3><p>Escolha um exemplo ou escreva uma pergunta combinando vários filtros.</p></div><button type="button" class="icon-btn" aria-label="Fechar tipos de perguntas" data-chat-types-close>×</button></header><div class="assistant-types-grid">${cards}</div><footer><small>O NEXT AI usa os dados e as regras locais do dashboard. Não inventa valores quando a base não possui informação suficiente.</small><button type="button" class="secondary-btn" data-chat-types-close>Fechar</button></footer></section></div>`;
  }

  function renderView(history) {
    const entries = (history || []).slice(-8);
    const messages = entries.map(entry => {
      const result = entry.result;
      const resultId = escapeHtml(entry.id);
      const answer = entry.pending ? pendingMarkup() : resultMarkup(result, resultId);
      return `<article class="assistant-exchange"><div class="assistant-user-message"><span>Você</span><p>${escapeHtml(entry.question)}</p></div><div class="assistant-bot-message"><div class="assistant-avatar" aria-hidden="true">N</div><div class="assistant-bot-content"><div class="assistant-bot-label">NEXT AI <small>resposta local</small></div>${answer}</div></div></article>`;
    }).join('');
    return `<div class="assistant-chat-page"><div class="view-title"><div><h2>NEXT AI</h2><p>Assistente local do dashboard: consulta materiais e cálculos sem enviar dados para uma API externa.</p></div><div class="assistant-title-actions"><button type="button" class="secondary-btn assistant-types-button" data-chat-types-open>Tipos de perguntas</button><button type="button" class="secondary-btn assistant-clear-history" data-chat-clear${entries.length ? '' : ' disabled'}>Limpar conversa</button><span class="assistant-local-badge"><i></i> Processamento local</span></div></div><div class="assistant-chat-layout"><section class="panel assistant-chat-panel"><div class="assistant-chat-intro"><div class="assistant-robot" role="img" aria-label="Robô NEXT Implementos animado"><span class="assistant-robot-antenna"></span><span class="assistant-robot-head"><span class="assistant-robot-face"><i class="assistant-robot-eye"></i><i class="assistant-robot-eye"></i><span class="assistant-robot-mouth"></span></span></span><span class="assistant-robot-neck"></span><span class="assistant-robot-body"><span class="assistant-robot-chest"><b class="assistant-robot-logo">NEXT</b><small class="assistant-robot-subtitle">IMPLEMENTOS</small><i class="assistant-robot-status"></i></span></span><span class="assistant-robot-arm assistant-robot-arm-left"></span><span class="assistant-robot-arm assistant-robot-arm-right"></span><span class="assistant-robot-legs"><i class="assistant-robot-leg"></i><i class="assistant-robot-leg"></i></span></div><div class="assistant-intro-copy"><div class="assistant-intro-heading"><h3>NEXT AI</h3><span><i></i>SISTEMA ONLINE</span></div><p>Pergunte sobre estoque, pedidos, analistas, materiais em atenção e faltas semanais. Combine filtros na mesma pergunta; seus dados permanecem neste navegador.</p></div></div><div class="assistant-chat-history" id="assistant-chat-history" aria-live="polite">${messages || `<div class="assistant-welcome"><b>Como posso ajudar?</b><p>Combine filtros na mesma pergunta ou escolha um exemplo.</p>${examplesMarkup()}</div>`}</div><form class="assistant-composer" id="assistant-chat-form"><label class="sr-only" for="assistant-chat-question">Escreva sua pergunta</label><textarea id="assistant-chat-question" rows="2" maxlength="600" placeholder="Ex.: itens do Gabriel com demanda e sem pedido" required></textarea><button class="primary-btn" type="submit">Consultar</button></form><p class="assistant-data-note">As respostas usam regras e dados locais. A consulta leva cerca de 5 segundos para apresentar a lista.</p></section></div>${questionTypesMarkup()}</div>`;
  }

  async function buildWorkbook(result, ExcelJS) {
    if (!ExcelJS || !ExcelJS.Workbook) throw new Error('A biblioteca ExcelJS não está disponível.');
    if (!result || !Array.isArray(result.items) || !result.items.length) throw new Error('Não há resultados para exportar.');
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'PCP Next';
    workbook.subject = result.title;
    workbook.title = `Consulta local · ${result.title}`;
    workbook.created = new Date();
    const columns = result.columns || materialColumns;
    const sheetName = result.intent === 'weekly_shortage' ? 'Faltas semanais' : (result.intent === 'overdue' ? 'Pedidos vencidos' : 'Materiais');
    const sheet = workbook.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 4 }] });
    sheet.columns = columns.map(([key, header, width]) => ({ key, width }));
    const lastCol = columns.length;
    sheet.mergeCells(1, 1, 1, lastCol);
    sheet.getCell(1, 1).value = String(result.title || 'Consulta do dashboard').toLocaleUpperCase('pt-BR');
    sheet.getCell(1, 1).font = { name: 'Aptos Display', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getCell(1, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF102847' } };
    sheet.getCell(1, 1).alignment = { vertical: 'middle' };
    sheet.getRow(1).height = 32;
    sheet.mergeCells(2, 1, 2, lastCol);
    sheet.getCell(2, 1).value = `${result.count} resultado(s) · Exportado em ${new Date().toLocaleDateString('pt-BR')} · ${result.note || ''}`;
    sheet.getCell(2, 1).font = { name: 'Aptos', size: 10, italic: true, color: { argb: 'FF526579' } };
    sheet.getCell(2, 1).alignment = { vertical: 'middle', wrapText: true };
    sheet.getRow(2).height = 32;
    sheet.mergeCells(3, 1, 3, lastCol);
    sheet.getCell(3, 1).value = 'Fonte: base local carregada no dashboard. Valores e classificação seguem as regras existentes do sistema.';
    sheet.getCell(3, 1).font = { name: 'Aptos', size: 9, color: { argb: 'FF526579' } };
    sheet.getCell(3, 1).alignment = { vertical: 'middle', wrapText: true };
    sheet.getRow(3).height = 24;
    const header = sheet.getRow(4);
    header.values = columns.map(([, label]) => label);
    header.height = 32;
    header.eachCell(cell => {
      cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1769A6' } };
      cell.alignment = { vertical: 'middle', wrapText: true };
      cell.border = { bottom: { style: 'medium', color: { argb: 'FF0D4975' } } };
    });
    result.items.forEach((entry, index) => {
      const row = sheet.addRow(columns.map(([key]) => entry.export?.[key] ?? ''));
      row.height = 38;
      row.eachCell(cell => {
        cell.font = { name: 'Aptos', size: 9, color: { argb: 'FF24364B' } };
        cell.alignment = { vertical: 'top', wrapText: true };
        cell.border = { bottom: { style: 'hair', color: { argb: 'FFDCE5EF' } } };
        if (index % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F8FC' } };
      });
    });
    sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: Math.max(4, 4 + result.items.length), column: lastCol } };
    sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: 0.25, right: 0.25, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 } };
    sheet.headerFooter.oddFooter = '&LPCP Next&CConsulta local&R&P / &N';

    const uniqueItems = new Map();
    result.items.forEach(entry => {
      const item = entry.sourceItem;
      if (item && item.code && !uniqueItems.has(String(item.code))) uniqueItems.set(String(item.code), item);
    });
    if ([...uniqueItems.values()].some(item => Array.isArray(item.obtention) && item.obtention.length)) {
      const details = workbook.addWorksheet('Registros de obtenção', { views: [{ state: 'frozen', ySplit: 1 }] });
      details.columns = [
        { header: 'Código', key: 'code', width: 24 }, { header: 'Descrição', key: 'description', width: 42 },
        { header: 'Analista', key: 'analyst', width: 18 }, { header: 'SC / solicitação', key: 'request', width: 20 },
        { header: 'Quantidade', key: 'quantity', width: 16 }, { header: 'Data prevista', key: 'plannedDate', width: 18 },
        { header: 'Status registrado', key: 'status', width: 18 }, { header: 'Pedido de compra', key: 'purchaseOrder', width: 22 },
        { header: 'Unidade', key: 'unit', width: 12 }
      ];
      details.getRow(1).height = 30;
      details.getRow(1).eachCell(cell => {
        cell.font = { name: 'Aptos', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1769A6' } };
        cell.alignment = { vertical: 'middle', wrapText: true };
      });
      const records = [];
      uniqueItems.forEach(item => (item.obtention || []).forEach(entry => records.push({
        code: String(item.code || ''), description: String(item.description || ''), analyst: String(item.analyst || ''),
        request: String(entry.request || ''), quantity: numberValue(entry.quantity), plannedDate: readableDate(entry.plannedDate),
        status: String(entry.status || ''), purchaseOrder: String(entry.purchaseOrder || ''), unit: String(item.unit || 'UN')
      })));
      records.forEach((record, index) => {
        const row = details.addRow(record);
        row.height = 24;
        row.eachCell(cell => {
          cell.font = { name: 'Aptos', size: 9, color: { argb: 'FF24364B' } };
          cell.alignment = { vertical: 'top', wrapText: true };
          if (index % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F8FC' } };
        });
      });
      details.autoFilter = { from: 'A1', to: `I${Math.max(1, records.length + 1)}` };
      details.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    }
    return workbook.xlsx.writeBuffer();
  }

  global.PCPAssistantChat = Object.freeze({
    parseQuestion,
    evaluate,
    renderView,
    buildWorkbook,
    normalize,
    readableDate,
    responseDelayMs: Number(questionBank.responseDelayMs) || 5000
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = global.PCPAssistantChat;
})(typeof window !== 'undefined' ? window : globalThis);
