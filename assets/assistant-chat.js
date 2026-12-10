(function attachLocalAssistant(global) {
  'use strict';

  const numberValue = value => {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    const parsed = Number(String(value ?? '').replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const normalize = value => String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[?!,;:()\[\]{}]/g, ' ').replace(/\s+/g, ' ').trim();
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
    const match = normalize(text).match(/\b(?:semana|s)\s*0?(\d{1,2})(?:\s*[/-]\s*(20\d{2}))?\b/);
    if (!match) return null;
    const week = Number(match[1]);
    if (week < 1 || week > 53) return null;
    return { week, year: match[2] ? Number(match[2]) : null };
  }

  function parseQuestion(question) {
    const text = normalize(question);
    const week = parseWeek(text);
    const asksShortage = /\b(falta|faltas|faltam|faltando|faltar|faltara|faltarao|faltante|faltantes|ruptura|vai faltar|vao faltar)\b/.test(text);
    const asksOverdue = /\b(atraso|atrasad[oa]s?|vencid[oa]s?|vencimento|follow\s*up|followup)\b/.test(text);
    const asksNoOrder = /\b(sem pedido|sem pedidos|nao tem pedido|nao tem pedidos|nao possui pedido|nao possui pedidos|nao existe pedido|nao existem pedidos|sem compra|sem compras)\b/.test(text);
    const asksDemand = /\b(demanda|consumo|necessidade|precisa|precisam)\b/.test(text);
    const asksCritical = /\b(critico|criticos|critica|criticas)\b/.test(text);
    const asksHelp = /\b(ajuda|exemplos|o que voce faz|como perguntar|como funciona)\b/.test(text);

    if (asksHelp) return { intent: 'help' };
    if (asksOverdue) return { intent: 'overdue', requireDemand: asksDemand, week };
    if (week && (asksShortage || asksCritical || asksDemand)) return { intent: 'weekly_shortage', week };
    if (asksNoOrder && asksCritical) return { intent: 'critical_without_orders' };
    if (asksNoOrder && asksDemand) return { intent: 'demand_without_orders' };
    if (asksNoOrder) return { intent: 'materials_without_orders' };
    if (asksShortage && !week) return { intent: 'weekly_missing_week' };
    if (asksCritical) return { intent: 'critical_items' };
    if (week) return { intent: 'week_clarification', week };
    return { intent: 'unknown' };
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
      hasOrder: itemHasOrder(item, context),
      suggestedPurchase: suggested(item, context, total),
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
        date: readableDate(row.date || record.finalDate), productionStatus: String(record.productionStatus || ''),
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
    ['obtentionText', 'Registros de obtenção', 48], ['stockValue', 'Valor do estoque', 18], ['colocarSC', 'Campo colocarSC', 18]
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
    ['demandTotal', 'Demanda total cadastrada', 22], ['demandByMonth', 'Demanda por mês', 38],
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
      stock: `${ptNumber(base.stock)} ${base.unit}`,
      demand: `${ptNumber(base.demandTotal)} ${base.unit}`,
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

  function resultBase(question, parsed, title, note) {
    return { question, intent: parsed.intent, title, note, items: [], count: 0, displayColumns: [], columns: [], detailItems: [] };
  }

  function evaluate(question, context = {}) {
    const parsed = parseQuestion(question);
    const items = Array.isArray(context.items) ? context.items : [];
    const today = context.today instanceof Date ? context.today : new Date();
    let result;

    if (parsed.intent === 'help') {
      return { ...resultBase(question, parsed, 'Posso consultar os dados do painel', 'O chat interpreta perguntas por regras locais, sem enviar dados para APIs externas. Os resultados usam os dados carregados no dashboard.'), help: true };
    }
    if (parsed.intent === 'unknown') {
      return { ...resultBase(question, parsed, 'Não entendi o tipo de consulta', 'Tente uma das perguntas sugeridas abaixo. O chat reconhece consultas sobre falta semanal, pedidos vencidos e materiais sem pedido.'), help: true };
    }
    if (parsed.intent === 'weekly_missing_week') {
      return { ...resultBase(question, parsed, 'Informe a semana que deseja consultar', 'Exemplos: “itens que vão faltar na semana 50” ou “críticos da S50/2026”.'), help: true };
    }
    if (parsed.intent === 'week_clarification') {
      return { ...resultBase(question, parsed, 'O que deseja consultar nessa semana?', `Inclua o que procura, por exemplo: “itens que vão faltar na semana ${parsed.week.week}”.`), help: true };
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
      result = resultBase(question, parsed, `Faltas previstas para ${option.label}`, 'Cálculo do Mapa Produtivo para a semana selecionada. A lista segue os filtros e a regra semanal do dashboard para itens comprados.');
      result.week = option;
      result.items = weeklyRows.map(row => weeklyItem(row, context, option));
      result.count = result.items.length;
      result.displayColumns = [
        ['en', 'EN'], ['code', 'Código'], ['description', 'Descrição'], ['model', 'Modelo'],
        ['required', 'Necessário'], ['stock', 'Estoque'], ['receipt', 'Recebimento considerado'], ['balance', 'Saldo projetado']
      ];
      result.columns = weeklyColumns;
      result.detailItems = result.items.map(entry => entry.sourceItem);
      result.emptyMessage = `O cálculo do dashboard não identificou itens críticos comprados para ${option.label}.`;
      result.footerNote = 'Saldo projetado e recebimentos usam o cálculo semanal do Mapa Produtivo; confirme datas e pedidos com Compras.';
      return result;
    }

    if (parsed.intent === 'overdue') {
      const matching = items.filter(item => {
        const lateOrders = asOverdueOrders(item, context);
        return lateOrders.length > 0 && itemHasOrder(item, context)
          && (!parsed.requireDemand || demandTotal(item, context) > 0);
      });
      result = resultBase(question, parsed, parsed.requireDemand ? 'Pedidos vencidos com demanda' : 'Materiais com pedidos vencidos', 'Atraso segue a regra atual do dashboard: pedido PED positivo em mês anterior ao atual. A data de recebimento e o status devem ser confirmados com Compras.');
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

    if (parsed.intent === 'critical_without_orders' || parsed.intent === 'demand_without_orders' || parsed.intent === 'materials_without_orders' || parsed.intent === 'critical_items') {
      let matching;
      if (parsed.intent === 'critical_without_orders') {
        matching = items.filter(item => isPurchased(item, context) && !itemHasOrder(item, context)
          && riskLabel(item, context).toLowerCase() === 'crítico'.toLowerCase());
      } else if (parsed.intent === 'demand_without_orders') {
        matching = items.filter(item => isPurchased(item, context) && !itemHasOrder(item, context) && demandTotal(item, context) > 0);
      } else if (parsed.intent === 'materials_without_orders') {
        matching = items.filter(item => isPurchased(item, context) && !itemHasOrder(item, context));
      } else {
        matching = items.filter(item => isPurchased(item, context) && riskLabel(item, context).toLowerCase() === 'crítico'.toLowerCase());
      }
      const titles = {
        critical_without_orders: 'Itens críticos comprados sem pedido',
        demand_without_orders: 'Itens comprados com demanda e sem pedido',
        materials_without_orders: 'Itens comprados sem pedido',
        critical_items: 'Itens críticos comprados'
      };
      result = resultBase(question, parsed, titles[parsed.intent], 'Classificação de risco e compra sugerida reaproveitam as regras do dashboard. A consulta considera todos os materiais da base, sem depender dos filtros globais da tela.');
      result.items = matching.map(item => materialItem(item, context));
      result.count = result.items.length;
      result.displayColumns = [
        ['code', 'Código'], ['description', 'Descrição'], ['analyst', 'Analista'], ['stock', 'Estoque'], ['safety', 'Mínimo'], ['demand', 'Demanda total'], ['purchase', 'Compra sugerida']
      ];
      result.items.forEach(entry => { entry.display.demand = `${ptNumber(entry.demandTotal)} ${entry.unit}`; entry.display.safety = `${ptNumber(entry.safety)} ${entry.unit}`; entry.display.purchase = `${ptNumber(entry.suggestedPurchase)} ${entry.unit}`; });
      result.columns = materialColumns;
      result.detailItems = result.items.map(entry => entry.sourceItem);
      result.emptyMessage = 'Não encontrei itens que atendam a essa condição na base carregada.';
      return result;
    }

    return { ...resultBase(question, parsed, 'Consulta não disponível', 'Use uma das perguntas sugeridas.'), help: true };
  }

  function resultMarkup(result, id) {
    if (result.help) {
      return `<p class="assistant-help-answer">${escapeHtml(result.note)}</p><div class="assistant-examples"><span>Você pode perguntar:</span><button type="button" class="assistant-prompt" data-chat-prompt="Me liste os itens que vão faltar na semana 50">Itens que vão faltar na semana 50</button><button type="button" class="assistant-prompt" data-chat-prompt="Quais itens estão em atraso e têm demanda para Compras?">Atrasados com demanda para Compras</button><button type="button" class="assistant-prompt" data-chat-prompt="Liste os itens críticos sem pedido">Itens críticos sem pedido</button></div>`;
    }
    const visibleCount = Math.min(result.visibleCount || 50, result.items.length);
    const visibleItems = result.items.slice(0, visibleCount);
    const header = result.displayColumns.map(([, label]) => `<th>${escapeHtml(label)}</th>`).join('');
    const body = visibleItems.map((item, index) => {
      const values = result.displayColumns.map(([key]) => {
        const value = item.display?.[key] ?? item[key];
        return `<td>${escapeHtml(displayValue(value))}</td>`;
      }).join('');
      const details = Object.entries(item.details || {}).map(([label, value]) => `<div class="assistant-detail-field"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(displayValue(value))}</dd></div>`).join('');
      return `<tr><td class="assistant-row-index">${index + 1}</td>${values}<td class="assistant-details-cell"><details><summary>Detalhes</summary><dl>${details}</dl></details></td></tr>`;
    }).join('');
    const moreButton = result.items.length > visibleCount
      ? `<button class="secondary-btn assistant-show-more" type="button" data-chat-more="${escapeHtml(id)}">Mostrar mais ${Math.min(50, result.items.length - visibleCount)} · ${visibleCount} de ${result.items.length}</button>`
      : '';
    const table = result.items.length
      ? `<div class="assistant-table-wrap"><table class="data-table assistant-results-table"><thead><tr><th>#</th>${header}<th>Informações disponíveis</th></tr></thead><tbody>${body}</tbody></table></div>${moreButton}`
      : `<div class="assistant-empty">${escapeHtml(result.emptyMessage || 'Nenhum resultado encontrado.')}</div>`;
    const exportButton = result.items.length ? `<button type="button" class="primary-btn assistant-export" data-chat-export="${escapeHtml(id)}">Exportar ${result.items.length} itens para Excel</button>` : '';
    return `<div class="assistant-result-head"><div><h3>${escapeHtml(result.title)}</h3><p>${escapeHtml(result.note)}</p></div><span class="assistant-count">${result.count} ${result.count === 1 ? 'resultado' : 'resultados'}</span></div>${table}<div class="assistant-result-footer"><small>${escapeHtml(result.footerNote || 'A planilha inclui dados do material, demanda, pedidos, estoque e registros de obtenção disponíveis.')}</small>${exportButton}</div>`;
  }

  function renderView(history) {
    const messages = (history || []).slice(-8).map(entry => {
      const result = entry.result;
      const resultId = escapeHtml(entry.id);
      return `<article class="assistant-exchange"><div class="assistant-user-message"><span>Você</span><p>${escapeHtml(entry.question)}</p></div><div class="assistant-bot-message"><div class="assistant-avatar" aria-hidden="true">C</div><div class="assistant-bot-content"><div class="assistant-bot-label">Chat local</div>${resultMarkup(result, resultId)}</div></div></article>`;
    }).join('');
    return `<div class="assistant-chat-page"><div class="view-title"><div><h2>Chat local do dashboard</h2><p>Consulte materiais e cálculos existentes sem enviar dados para uma API externa.</p></div><span class="assistant-local-badge"><i></i> Processamento local</span></div><div class="assistant-chat-layout"><section class="panel assistant-chat-panel"><div class="assistant-chat-intro"><div class="assistant-intro-icon" aria-hidden="true">⌕</div><div><h3>Pergunte sobre estoque, pedidos e faltas</h3><p>O chat interpreta intenções conhecidas e consulta a base carregada. Não inventa dados nem refaz as regras do painel.</p></div></div><div class="assistant-chat-history" id="assistant-chat-history" aria-live="polite">${messages || `<div class="assistant-welcome"><b>Como posso ajudar?</b><p>Experimente uma pergunta sugerida ou escreva sua própria consulta.</p><div class="assistant-examples"><button type="button" class="assistant-prompt" data-chat-prompt="Me liste os itens que vão faltar na semana 50">O que vai faltar na semana 50?</button><button type="button" class="assistant-prompt" data-chat-prompt="Quais itens estão em atraso e têm demanda para Compras?">Quais atrasados têm demanda?</button><button type="button" class="assistant-prompt" data-chat-prompt="Liste os itens críticos sem pedido">Quais críticos estão sem pedido?</button></div></div>`}</div><form class="assistant-composer" id="assistant-chat-form"><label class="sr-only" for="assistant-chat-question">Escreva sua pergunta</label><textarea id="assistant-chat-question" rows="2" maxlength="600" placeholder="Ex.: o que vai faltar na semana 50?" required></textarea><button class="primary-btn" type="submit">Consultar</button></form><p class="assistant-data-note">Atraso segue a regra da aba Follow-up: pedido PED positivo em mês anterior. Confirme com Compras se a previsão foi recebida.</p></section><aside class="assistant-guide-panel"><div class="panel"><div class="panel-header"><h3>Consultas reconhecidas</h3></div><div class="panel-body"><ul><li>Itens que vão faltar em uma semana (S50 ou semana 50/2026).</li><li>Pedidos vencidos, com opção de filtrar os que têm demanda.</li><li>Itens críticos comprados sem pedido.</li><li>Itens comprados com demanda e sem pedido.</li></ul><p>O Excel traz os resultados completos, os meses de demanda e pedidos e uma segunda aba com todos os registros de obtenção disponíveis.</p></div></div></aside></div></div>`;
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
    readableDate
  });
  if (typeof module !== 'undefined' && module.exports) module.exports = global.PCPAssistantChat;
})(typeof window !== 'undefined' ? window : globalThis);
