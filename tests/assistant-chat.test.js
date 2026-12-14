'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../assets/assistant-question-bank.js');
const chat = require('../assets/assistant-chat.js');
const ExcelJS = require('../assets/exceljs.min.js');
const { buildCriticalWeekRows } = require('../assets/critical-items.js');
const KanbanCatalog = require('../assets/kanban.js');
const { syncPlanMonthDemands } = require('../assets/plan-month-demand.js');

const root = path.resolve(__dirname, '..');
const numeric = value => {
  const out = Number(value || 0);
  return Number.isFinite(out) ? out : 0;
};

function makeFixtureContext() {
  const items = [
    {
      code: 'MAT-ATRASADO', description: 'Material atrasado com demanda', analyst: 'ANA', family: 'Mecânica',
      obtentionType: 'Comprado', unit: 'UN', stock: 4, safety: 2, stockMax: 20, stockValue: 80,
      demands: { 'DEM 12/2026': 9 }, orders: { 'PED 11/2026': 3 }, colocarSC: 'SIM',
      obtention: [{ request: '0000001234', quantity: 3, plannedDate: '2026-11-25', status: 'AP', purchaseOrder: 'PC-44' }]
    },
    {
      code: 'MAT-ATRASADO-SEM-DEMANDA', description: 'Pedido antigo sem demanda', analyst: 'BIA',
      obtentionType: 'Comprado', unit: 'UN', stock: 5, safety: 0, demands: {}, orders: { 'PED 10/2026': 7 }, obtention: []
    },
    {
      code: 'MAT-PEDIDO-FUTURO', description: 'Pedido futuro com demanda', analyst: 'CAIO',
      obtentionType: 'Comprado', unit: 'UN', stock: 0, safety: 0, demands: { 'DEM 12/2026': 4 }, orders: { 'PED 12/2026': 5 }, obtention: []
    },
    {
      code: 'MAT-CRITICO-SEM-PEDIDO', description: 'Crítico comprado sem pedido', analyst: 'DANI',
      obtentionType: 'Comprado', unit: 'UN', stock: 1, safety: 0, stockMax: 10, stockValue: 10,
      demands: { 'DEM 12/2026': 6 }, orders: {}, obtention: []
    },
    {
      code: 'MAT-REGULAR-SEM-PEDIDO', description: 'Regular sem pedido', analyst: 'ELI',
      obtentionType: 'Comprado', unit: 'UN', stock: 30, safety: 1, demands: { 'DEM 12/2026': 2 }, orders: {}, obtention: []
    },
    {
      code: 'MAT-PEDIDO-ZERO', description: 'Pedido antigo zerado', analyst: 'ISA',
      obtentionType: 'Comprado', unit: 'UN', stock: 20, safety: 0, demands: { 'DEM 12/2026': 1 }, orders: { 'PED 11/2026': 0 }, obtention: []
    },
    {
      code: 'MAT-FABRICADO-CRITICO', description: 'Fabricado não vai para compras', analyst: 'FAB',
      obtentionType: 'Fabricado', unit: 'UN', stock: 0, safety: 0, demands: { 'DEM 12/2026': 5 }, orders: {}, obtention: []
    },
    {
      code: 'MAT-GABRIEL-PARAFUSO', description: 'Parafuso sextavado galvanizado', analyst: 'GABRIEL WENDER DO PRADO', family: 'Fixação',
      obtentionType: 'Comprado', unit: 'UN', stock: 0, safety: 2, demands: { 'DEM 12/2026': 8 }, orders: {}, obtention: []
    },
    {
      code: 'MAT-PARAFUSO-COM-PEDIDO', description: 'Parafuso allen', analyst: 'BRUNO', family: 'Fixação',
      obtentionType: 'Comprado', unit: 'UN', stock: 10, safety: 0, demands: { 'DEM 12/2026': 3 }, orders: { 'PED 12/2026': 2 }, obtention: []
    },
    {
      code: 'MAT-PARAFUSO-SEM-DEMANDA', description: 'Parafuso arruela', analyst: 'GABRIEL WENDER DO PRADO', family: 'Fixação',
      obtentionType: 'Comprado', unit: 'UN', stock: 10, safety: 0, demands: {}, orders: {}, obtention: []
    },
    {
      code: 'MAT-FABRICADO-ATENCAO', description: 'Peça fabricada em atenção', analyst: 'FAB',
      obtentionType: 'Fabricado', unit: 'UN', stock: 2, safety: 0, demands: { 'DEM 12/2026': 8 }, orders: { 'PED 12/2026': 2 }, obtention: []
    }
  ];
  return {
    items,
    today: new Date(2026, 11, 10, 12),
    totalDemand: item => Object.values(item.demands || {}).reduce((sum, value) => sum + numeric(value), 0),
    hasOpenOrder: item => Object.values(item.orders || {}).some(value => numeric(value) > 0),
    getOverdueOrders: item => Object.entries(item.orders || {}).filter(([label, value]) => {
      const match = String(label).match(/(\d{2})\/(\d{4})/);
      return numeric(value) > 0 && match && new Date(Number(match[2]), Number(match[1]) - 1, 1) < new Date(2026, 11, 1);
    }).map(([month, quantity]) => ({ month, quantity: numeric(quantity), overdue: true })),
    isPurchased: item => /^comprado/i.test(String(item.obtentionType || '')),
    configuredMinimum: item => numeric(item.safety),
    suggestedPurchase: (item, demand) => Math.max(0, numeric(demand) + numeric(item.safety) - numeric(item.stock)),
    risk: (item, demand) => {
      const order = Object.values(item.orders || {}).some(value => numeric(value) > 0);
      if (numeric(demand) <= 0) return ['Regular', 'green'];
      if (numeric(item.stock) <= 0) return ['Crítico', 'red'];
      if (order) return ['Em atenção', 'amber'];
      return numeric(item.stock) < numeric(demand) ? ['Crítico', 'red'] : ['Regular', 'green'];
    },
    weekOptions: [
      { key: 'week-49-2026', week: 49, year: 2026, label: 'Semana 49 · 2026' },
      { key: 'week-50-2026', week: 50, year: 2026, label: 'Semana 50 · 2026' }
    ],
    getWeeklyRows: key => key === 'week-49-2026' ? [] : [{
      record: { en: 'EN000050', pv: 'PV-50', client: 'Cliente teste', model: 'Modelo 10S', productionStatus: 'EM PRODUÇÃO' },
      en: 'EN000050', pv: 'PV-50', usage: 'Modelo 10S', model: 'Modelo 10S', date: '2026-12-08',
      item: items[3], code: items[3].code, required: 4, stock: 1, orderMonth: 'PED 12/2026',
      weeklyReceiptQuantity: 1, balanceWithOrder: -2,
      order: { request: '', quantity: 0, purchaseOrder: '', deliveryDate: '' }
    }],
    getWeeklyCars: key => key === 'week-50-2026' ? ['EN000050'] : []
  };
}

function assertIntent(question, intent, expected = {}) {
  const parsed = chat.parseQuestion(question);
  assert.equal(parsed.intent, intent, `Pergunta: ${question}`);
  Object.entries(expected).forEach(([key, value]) => assert.equal(parsed[key], value, `${key} na pergunta: ${question}`));
  return parsed;
}

function weekKey(date) {
  const d = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  const weekday = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - weekday + 1);
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
}

function weekInfo(date) {
  const d = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  const day = d.getUTCDay() || 7;
  const thursday = new Date(d);
  thursday.setUTCDate(thursday.getUTCDate() + (4 - day));
  const year = thursday.getUTCFullYear();
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil((((thursday - jan1) / 86400000) + 1) / 7);
  return { key: weekKey(date), week, year, label: `Semana ${String(week).padStart(2, '0')} · ${year}` };
}

function applyRuntimePlanMonthDemands(data, planMonth, cabins) {
  const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const structureNames = Object.keys(data.models || {});
  const aliases = {
    '13': '13ldi-46kv', '13ldi': '13ldi-46kv', '1369': '13-69kv', '1369kv': '13-69kv',
    '13lddi': '13-69kv', '18': '18lddi', 'guindaste16': 'guin-16T', 'guindaste25': 'guin-25T',
    'guindate25': 'guin-25T', 'guindaste45': 'guin-45', 'guindaste21': '21T',
    'guindaste30t': '30-T', 'guindaste12': '12-T', 'guindaste75': '7T'
  };
  const craneAliases = { '7': '7T', '12': '12-T', '16': 'guin-16T', '21': '21T', '25': 'guin-25T', '30': '30-T', '35': 'guin-35T', '45': 'guin-45' };
  const cabinAliases = {
    'cabine4lugar': '4 LUGAR', 'cabine6lugar': '6 LUGAR',
    'cabine6lugarcombanheiro': '6 LUGAR C/ BANHEIRO', 'cabine8lugar': '8 LUGAR'
  };
  const structureFor = model => {
    const normalized = normalize(model);
    const crane = normalized.match(/^(?:guindaste|guindate)(\d+)/);
    const craneBase = crane ? Object.keys(craneAliases).sort((a, b) => b.length - a.length).find(prefix => crane[1].startsWith(prefix)) : '';
    const preferred = aliases[normalized] || (craneBase ? craneAliases[craneBase] : model);
    if (data.models?.[preferred]) return data.models[preferred];
    const exact = structureNames.find(name => normalize(name) === normalize(preferred));
    const fuzzy = exact || structureNames.find(name => normalize(name).includes(normalized))
      || structureNames.find(name => normalized && normalized.includes(normalize(name)));
    if (fuzzy) return data.models[fuzzy];
    const cabinName = cabinAliases[normalized] || (cabins.models || []).find(name => normalize(name) === normalized);
    return cabinName ? (cabins.items || []).map(item => ({
      ...item, quantity: numeric(item.modelNeeds?.[cabinName])
    })).filter(item => item.quantity > 0) : [];
  };

  syncPlanMonthDemands({ items: data.items, planMonth, resolveStructure: structureFor });
}

function createRealDataContext() {
  const data = JSON.parse(fs.readFileSync(path.join(root, 'data/explosao.json'), 'utf8'));
  const planMonth = JSON.parse(fs.readFileSync(path.join(root, 'data/plano-mes.json'), 'utf8'));
  const cabins = JSON.parse(fs.readFileSync(path.join(root, 'data/cabines.json'), 'utf8'));
  const kanbanCatalog = JSON.parse(fs.readFileSync(path.join(root, 'data/kanban-catalog.json'), 'utf8'));
  applyRuntimePlanMonthDemands(data, planMonth, cabins);
  const map = JSON.parse(fs.readFileSync(path.join(root, 'data/mapa-produtivo.json'), 'utf8'));
  const plan = JSON.parse(fs.readFileSync(path.join(root, 'data/plano-anual.json'), 'utf8'));
  const planByEN = new Map((plan.rows || []).map(row => [String(row.pedido || '').trim().toUpperCase(), row]));
  const itemByCode = new Map((data.items || []).map(item => [String(item.code || '').trim(), item]));
  const scheduleDate = row => {
    const annual = planByEN.get(String(row.en || '').trim().toUpperCase());
    return String(annual?.data || row.finalDate || row.date || '').slice(0, 10);
  };
  const modelFor = row => {
    const annual = planByEN.get(String(row.en || '').trim().toUpperCase());
    if (annual?.modelo && data.models?.[annual.modelo]) return annual.modelo;
    const raw = String(annual?.modelo || row.model || '').trim();
    const candidate = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
    const exact = Object.keys(data.models || {}).find(key => key.toLowerCase().replace(/[^a-z0-9]/g, '') === candidate);
    if (exact) return exact;
    const sky = raw.match(/(?:skycity|skyritz)?\s*(\d{1,2})\s*([a-z]{1,4})/i);
    if (sky) {
      const compact = `${sky[1]}${sky[2]}`.toLowerCase();
      return Object.keys(data.models || {}).find(key => {
        const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
        return normalized === compact || normalized.startsWith(compact);
      }) || '';
    }
    return annual?.modelo || '';
  };
  const excluded = value => ['ENTREGUE', 'VITRINI', 'VITRINE'].includes(String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim());
  const stagesComplete = row => {
    const stages = Array.isArray(row?.stages) ? row.stages : [];
    const required = ['montagem final', 'maquina', 'integracao'];
    if (!stages.length || !stages.every(stage => stage.completed === true)) return false;
    return required.every(name => stages.some(stage => String(stage.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(name) && stage.completed === true));
  };
  const orderForMonth = (item, row) => {
    const date = String(row.finalDate || row.date || '').slice(0, 10);
    const month = date.slice(5, 7); const year = date.slice(0, 4);
    const exact = `PED ${month}/${year}`; const monthly = `PED ${month}`;
    const key = Object.keys(item.orders || {}).find(value => value.trim().toUpperCase() === exact)
      || Object.keys(item.orders || {}).find(value => value.trim().toUpperCase() === monthly);
    return { key: key || exact, quantity: numeric(item.orders?.[key]) };
  };
  const weekOptionsMap = new Map();
  (map.records || []).forEach(row => {
    const date = scheduleDate(row);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) weekOptionsMap.set(weekInfo(date).key, weekInfo(date));
  });
  const weekOptions = [...weekOptionsMap.values()].sort((a, b) => a.key.localeCompare(b.key));
  const fixedToday = new Date(2026, 11, 10, 12);
  const context = makeFixtureContext();
  context.items = data.items;
  context.today = fixedToday;
  context.totalDemand = item => Object.values(item.demands || {}).reduce((sum, value) => sum + numeric(value), 0);
  context.hasOpenOrder = item => Object.values(item.orders || {}).some(value => numeric(value) > 0);
  context.getOverdueOrders = item => Object.entries(item.orders || {}).filter(([label, value]) => {
    const match = String(label).match(/(\d{2})\/(\d{4})/);
    return numeric(value) > 0 && match && new Date(Number(match[2]), Number(match[1]) - 1, 1) < new Date(2026, 11, 1);
  }).map(([month, quantity]) => ({ month, quantity: numeric(quantity), overdue: true }));
  context.isPurchased = item => /^comprado(?:\s|$)/i.test(String(item.obtentionType || '').trim());
  context.configuredMinimum = item => numeric(item.safety);
  context.suggestedPurchase = (item, demand) => Math.max(0, numeric(demand) + numeric(item.safety) - numeric(item.stock));
  context.risk = (item, demand) => {
    const hasOrder = Object.values(item.orders || {}).some(value => numeric(value) > 0);
    if (numeric(demand) <= 0) return ['Regular', 'green'];
    if (numeric(item.stock) <= 0) return ['Crítico', 'red'];
    if (hasOrder) return ['Em atenção', 'amber'];
    return numeric(item.stock) < numeric(demand) ? ['Crítico', 'red'] : ['Regular', 'green'];
  };
  context.kanbanItems = KanbanCatalog.buildRows(kanbanCatalog.items || [], data.items || [], {
    getRisk: item => context.risk(item, context.totalDemand(item)),
    getMinimum: item => context.configuredMinimum(item)
  }).map(row => ({
    ...(row.source || {}),
    code: String(row.code || ''),
    description: String(row.description || row.source?.description || ''),
    unit: String(row.unit || row.source?.unit || 'UN'),
    stock: row.stockKnown ? numeric(row.stock) : null,
    safety: numeric(row.minimum),
    family: row.source?.family || (row.categories || []).join(' · '),
    obtentionType: row.source?.obtentionType || 'Comprado',
    _assistantRisk: String(row.risk || 'Cadastro pendente'),
    categories: Array.isArray(row.categories) ? row.categories.slice() : [],
    stockKnown: Boolean(row.stockKnown)
  }));
  context.weekOptions = weekOptions;
  context.getWeeklyRows = key => buildCriticalWeekRows({
    records: map.records || [], weekKey: key, getScheduleDate: scheduleDate, getWeekKey: weekKey,
    getModel: modelFor, getComponents: model => data.models?.[model] || [],
    getItem: code => itemByCode.get(String(code || '').trim()),
    isPurchased: context.isPurchased,
    orderForMonth,
    isExcluded: row => excluded(row.productionStatusNormalized || row.productionStatus),
    isStagesComplete: stagesComplete,
    isDismissed: () => false
  }).map(row => ({
    ...row,
    en: String(row.record?.en || '').trim().toUpperCase(),
    pv: String(row.record?.pv || row.record?.pedidoVenda || row.record?.en || '').trim(),
    usage: String(row.record?.model || row.model || '').trim(),
    weeklyReceiptQuantity: numeric(row.order),
    weeklyReceiptMonth: String(row.orderMonth || ''),
    order: { request: '', quantity: 0, purchaseOrder: '', deliveryDate: '' }
  }));
  context.getWeeklyCars = key => [...new Set(context.getWeeklyRows(key)
    .map(row => String(row.en || row.record?.en || '').trim().toUpperCase()).filter(Boolean))];
  return context;
}

async function run() {
  assertIntent('Me liste os itens que vão faltar pra semana 50', 'weekly_shortage');
  assertIntent('O que vai faltar na S50/2026?', 'weekly_shortage');
  assertIntent('Quais peças vão faltar na semana S50?', 'weekly_shortage');
  assertIntent('Quais materiais críticos da semana 50?', 'weekly_shortage');
  assertIntent('Quais materiais novos entraram na crítica na semana 50?', 'weekly_shortage');
  assertIntent('Novos materiais em crítica na S50', 'weekly_shortage');
  assertIntent('Itens que estão em atraso e têm demanda para mandar ao time de compras', 'overdue', { requireDemand: true });
  assertIntent('Materiais com previsão vencida e consumo', 'overdue', { requireDemand: true });
  assertIntent('Liste pedidos vencidos', 'overdue', { requireDemand: false });
  assertIntent('Quais itens críticos estão sem pedidos?', 'critical_without_orders');
  assertIntent('Críticos sem pedidos', 'critical_without_orders');
  assertIntent('Materiais com demanda e sem pedido', 'demand_without_orders');
  assertIntent('O que falta na semana 52?', 'weekly_shortage');
  assertIntent('Quais materiais podem faltar na W32?', 'weekly_shortage');
  assertIntent('Qual semana 50?', 'week_clarification');
  assertIntent('Itens críticos', 'critical_items');
  assertIntent('Quais materiais estão acima do estoque máximo?', 'material_query');
  assertIntent('Quais itens possuem estoque suficiente para atender à demanda?', 'material_query');
  assertIntent('Quais materiais precisam de compra urgente?', 'material_query');
  assertIntent('Quais materiais podem impactar a produção?', 'material_query');
  assertIntent('Itens em atenção que têm demanda', 'attention_items');
  assertIntent('Itens em atenção que não têm demanda', 'attention_items');
  assertIntent('Itens em atenção que não têm mais pedido', 'materials_without_orders');
  assertIntent('Me mostre o estoque', 'tab_guide');

  const fixture = makeFixtureContext();
  const allTabGuide = chat.evaluate('Quais são as abas do sistema e o que tem em cada uma?', fixture);
  assert.equal(allTabGuide.intent, 'dashboard_guide');
  assert.equal(allTabGuide.guideEntries.length, 18, 'O guia deve explicar todas as abas do sistema.');
  const kanbanGuide = chat.evaluate('Como funciona a aba KANBAM?', fixture);
  assert.equal(kanbanGuide.intent, 'tab_guide');
  assert.equal(kanbanGuide.guideEntries[0].key, 'kanban');
  const kanbanFixture = {
    ...fixture,
    kanbanItems: [{ ...fixture.items[3], _assistantRisk: 'Crítico', categories: ['Hidráulica'] }]
  };
  const kanbanQuestion = 'Me traga os itens críticos que estão no Kanbam';
  assertIntent(kanbanQuestion, 'kanban_items');
  const kanbanCritical = chat.evaluate(kanbanQuestion, kanbanFixture);
  assert.deepEqual(kanbanCritical.items.map(item => item.code), ['MAT-CRITICO-SEM-PEDIDO']);
  const structureFixture = {
    ...fixture,
    models: { '10S': [{ code: fixture.items[0].code, quantity: 2 }] }
  };
  const structureResult = chat.evaluate('Quais materiais fazem parte da estrutura 10S?', structureFixture);
  assert.equal(structureResult.intent, 'model_structure');
  assert.equal(structureResult.count, 1);
  assert.equal(structureResult.items[0].quantityPerVehicle, 2);
  const gabrielQuestion = 'Traga os itens do analista Gabriel que têm demanda e estão sem pedido';
  const gabrielParsed = chat.parseQuestion(gabrielQuestion, fixture);
  assert.equal(gabrielParsed.intent, 'demand_without_orders');
  assert.equal(gabrielParsed.filters.analyst, 'GABRIEL WENDER DO PRADO');
  const gabrielItems = chat.evaluate(gabrielQuestion, fixture);
  assert.deepEqual(gabrielItems.items.map(item => item.code), ['MAT-GABRIEL-PARAFUSO']);
  const screws = chat.evaluate('Quero somente os parafusos com demanda', fixture);
  assert.deepEqual(screws.items.map(item => item.code).sort(), ['MAT-GABRIEL-PARAFUSO', 'MAT-PARAFUSO-COM-PEDIDO']);
  const crossFilter = chat.evaluate('Somente parafusos do analista Gabriel com demanda e sem pedido', fixture);
  assert.deepEqual(crossFilter.items.map(item => item.code), ['MAT-GABRIEL-PARAFUSO']);
  const attentionDemand = chat.evaluate('Itens em atenção que têm demanda', fixture);
  assert.deepEqual(attentionDemand.items.map(item => item.code).sort(), ['MAT-ATRASADO', 'MAT-FABRICADO-ATENCAO', 'MAT-PARAFUSO-COM-PEDIDO']);
  const attentionAnalyst = chat.evaluate('Itens em atenção com demanda e pedido do analista Bruno', fixture);
  assert.deepEqual(attentionAnalyst.items.map(item => item.code), ['MAT-PARAFUSO-COM-PEDIDO']);
  const attentionNoDemand = chat.evaluate('Itens em atenção que não têm demanda', fixture);
  assert.equal(attentionNoDemand.count, 0, 'Pela regra de risco atual, um item sem demanda não pode estar em atenção.');
  assert.match(attentionNoDemand.emptyMessage, /consulta foi reconhecida/i);
  const attentionNoOrder = chat.evaluate('Itens em atenção que não têm mais pedido', fixture);
  assert.equal(attentionNoOrder.count, 0, 'Pela regra de risco atual, um item em atenção tem pedido aberto; o filtro não deve inventar resultados.');
  assert.match(attentionNoOrder.emptyMessage, /pedido aberto/i);
  const gabrielAttentionNoOrder = chat.evaluate('Itens em atenção do analista Gabriel sem pedido', fixture);
  assert.equal(gabrielAttentionNoOrder.count, 0);
  const generalMaterials = chat.evaluate('Liste todos os materiais', fixture);
  assert.equal(generalMaterials.count, fixture.items.length);
  const inStock = chat.evaluate('Quais materiais têm estoque?', fixture);
  assert.ok(inStock.items.length > 0 && inStock.items.every(item => item.stock > 0));
  const outOfStock = chat.evaluate('Liste os itens sem estoque', fixture);
  assert.ok(outOfStock.items.length > 0 && outOfStock.items.every(item => item.stock <= 0));
  const phraseVariant = chat.evaluate('Quais parafusos do Gabriel precisam de compra e não possuem pedidos?', fixture);
  assert.deepEqual(phraseVariant.items.map(item => item.code), ['MAT-GABRIEL-PARAFUSO']);
  assert.equal(chat.responseDelayMs, 5000, 'O tempo de preparação da resposta deve ser de 5 segundos.');
  const pendingView = chat.renderView([{ id: 'pending-1', question: gabrielQuestion, pending: true }]);
  assert.match(pendingView, /Claro, já vou preparar a lista/);
  assert.match(pendingView, /data-chat-clear/);
  assert.doesNotMatch(pendingView, /Consultas reconhecidas|assistant-guide-panel/);
  assert.match(chat.renderView([]), /Limpar conversa/);
  assert.match(chat.renderView([]), /disabled/);
  assert.match(chat.renderView([]), /assistant-robot/);
  assert.match(chat.renderView([]), /assistant-robot-logo">NEXT/);
  assert.match(chat.renderView([]), /SISTEMA ONLINE/);
  assert.match(chat.renderView([]), /<h2>NEXT AI<\/h2>/);
  assert.doesNotMatch(chat.renderView([]), /assistant-intro-icon|⌕|Chat local do dashboard/);

  const overdue = chat.evaluate('Quais itens atrasados têm demanda?', fixture);
  assert.equal(overdue.count, 1);
  assert.equal(overdue.items[0].code, 'MAT-ATRASADO');
  assert.match(overdue.items[0].display.pending, /PED 11\/2026/);
  assert.match(overdue.items[0].details['Registros de obtenção (SC, quantidade, data prevista, status e pedido de compra)'], /PC-44/);

  const allOverdue = chat.evaluate('Liste os materiais em atraso', fixture);
  assert.equal(allOverdue.count, 2, 'Pedidos antigos sem demanda ainda aparecem quando a pergunta não exige demanda.');
  assert.equal(allOverdue.items.some(item => item.code === 'MAT-PEDIDO-FUTURO'), false, 'Pedido futuro não deve aparecer como vencido.');

  const noOrders = chat.evaluate('Liste os itens críticos sem pedidos', fixture);
  assert.deepEqual(noOrders.items.map(item => item.code).sort(), ['MAT-CRITICO-SEM-PEDIDO', 'MAT-GABRIEL-PARAFUSO']);
  assert.equal(noOrders.items.some(item => item.code === 'MAT-FABRICADO-CRITICO'), false, 'Material fabricado não deve entrar na lista de compras.');
  const demandNoOrder = chat.evaluate('Materiais com demanda e sem pedido', fixture);
  assert.ok(demandNoOrder.items.some(item => item.code === 'MAT-PEDIDO-ZERO'), 'Pedido de quantidade zero não deve contar como pedido aberto.');
  assert.equal(chat.evaluate('Itens críticos sem pedido', { ...fixture, items: [] }).count, 0);

  const weekly = chat.evaluate('Me liste o que vai faltar na semana 50', fixture);
  assert.equal(weekly.week.year, 2026);
  assert.equal(weekly.count, 1);
  assert.equal(weekly.items[0].en, 'EN000050');
  assert.equal(weekly.items[0].receiptQuantity, 1);
  assert.equal(weekly.items[0].shortageQuantity, 2);
  assert.equal(weekly.summary[0].value, 1);
  assert.equal(weekly.summary[2].value, 1);
  assert.equal(weekly.summary.length, 4, 'A resposta padrão deve separar materiais únicos de ocorrências agrupadas.');
  assert.equal(weekly.items[0].newCritical, false);
  assert.doesNotMatch(weekly.displayColumns.map(([, label]) => label).join(' '), /novo na crítica/i);
  assert.doesNotMatch(weekly.columns.map(([, label]) => label).join(' '), /novo material crítico/i);
  assert.doesNotMatch(weekly.note, /entraram na crítica|novos materiais/i);
  assert.match(weekly.note, /1 carro/);
  assert.match(weekly.note, /1 sem solicitação/);
  const weeklyView = chat.renderView([{ id: 'weekly', question: 'Críticos da semana 50', result: weekly }]);
  assert.match(weeklyView, /assistant-week-summary/);
  assert.doesNotMatch(weeklyView, /assistant-new-critical|Novo material crítico\?/);
  const onlyNewCritical = chat.evaluate('Quais materiais novos entraram na crítica na semana 50?', fixture);
  assert.equal(onlyNewCritical.count, 1);
  assert.equal(onlyNewCritical.items[0].newCritical, true);
  assert.equal(onlyNewCritical.summary.length, 5);
  assert.ok(onlyNewCritical.displayColumns.some(([, label]) => /novo na crítica/i.test(label)));
  assert.ok(onlyNewCritical.columns.some(([, label]) => /novo material crítico/i.test(label)));
  assert.equal(chat.evaluate('Quais materiais novos entraram na crítica?', fixture).intent, 'new_critical_missing_week');

  const emptyWeek = chat.evaluate('Faltas da semana 52', { ...fixture, weekOptions: fixture.weekOptions, getWeeklyRows: () => [] });
  assert.equal(emptyWeek.count, 0);
  assert.match(emptyWeek.emptyMessage, /Semana 52/);
  assert.equal(chat.evaluate('O que vai faltar?', fixture).intent, 'weekly_missing_week');

  const actualContext = createRealDataContext();
  const actualGabriel = chat.evaluate('Traga os itens do analista Gabriel que têm demanda e estão sem pedido', actualContext);
  assert.ok(actualGabriel.count > 0, 'A base real deve retornar materiais do Gabriel com demanda e sem pedido.');
  assert.ok(actualGabriel.items.every(item => /^gabriel\b/i.test(item.analyst) && item.demandTotal > 0 && !item.hasOrder));
  const actualScrews = chat.evaluate('Quero somente os parafusos com demanda', actualContext);
  assert.ok(actualScrews.count > 0, 'A base real deve retornar parafusos com demanda.');
  assert.ok(actualScrews.items.every(item => /parafus/i.test(`${item.description} ${item.family}`) && item.demandTotal > 0));
  const actualAttention = chat.evaluate('Liste os materiais em atenção que têm demanda', actualContext);
  assert.ok(actualAttention.count > 0, 'A base real deve retornar materiais em atenção com demanda.');
  assert.ok(actualAttention.items.every(item => item.risk === 'Em atenção' && item.demandTotal > 0));
  const actualGabrielAttention = chat.evaluate('Materiais em atenção com demanda do analista Gabriel', actualContext);
  assert.ok(actualGabrielAttention.items.every(item => /^gabriel\b/i.test(item.analyst) && item.risk === 'Em atenção'));
  const actualOverdue = chat.evaluate('Me liste os itens em atraso que têm demanda para Compras', actualContext);
  assert.ok(actualOverdue.count > 0, 'A base real deve conter pelo menos um pedido de mês anterior com demanda.');
  const expectedOverdueWithDemand = actualContext.items.filter(item => {
    const hasDemand = actualContext.totalDemand(item) > 0;
    const hasOverdueOrder = actualContext.getOverdueOrders(item).length > 0;
    return hasDemand && hasOverdueOrder && actualContext.hasOpenOrder(item);
  });
  assert.equal(actualOverdue.count, expectedOverdueWithDemand.length, 'A consulta deve refletir a demanda sincronizada do Plano Mês.');
  assert.ok(actualOverdue.items.every(item => item.demandTotal > 0 && item.overdueOrdersText !== '—'));
  const conversationalView = chat.renderView([{ id: 'ui-check', question: 'Quais itens estão em atraso?', result: actualOverdue }]);
  assert.match(conversationalView, /assistant-material-code/, 'Os códigos do NEXT AI devem ser clicáveis.');
  assert.doesNotMatch(conversationalView, /Informações disponíveis|assistant-details-list/, 'A tabela do NEXT AI não deve exibir a coluna de informações disponíveis.');
  assert.doesNotMatch(conversationalView, /<details open>/, 'A tabela não deve ficar dentro de uma caixa expansível.');
  assert.match(conversationalView, /Situação/, 'A resposta deve mostrar a situação operacional do material.');
  assert.match(conversationalView, /assistant-chat-history/, 'A conversa deve conter a área com a marca d’água da NEXT Implementos.');
  const actualNoOrder = chat.evaluate('Itens críticos sem pedido', actualContext);
  const expectedCriticalWithoutOrders = actualContext.items.filter(item => actualContext.isPurchased(item)
    && !actualContext.hasOpenOrder(item) && actualContext.risk(item, actualContext.totalDemand(item))[0] === 'Crítico');
  assert.equal(actualNoOrder.count, expectedCriticalWithoutOrders.length, 'A consulta crítica deve refletir a demanda sincronizada do Plano Mês.');
  assert.ok(actualNoOrder.items.every(item => item.hasOrder === false && item.obtentionType.toLowerCase().startsWith('comprado')));
  const actualKanbanCritical = chat.evaluate('Me traga os itens críticos que estão no Kanbam', actualContext);
  const expectedKanbanCritical = actualContext.kanbanItems.filter(item => item._assistantRisk === 'Crítico');
  assert.equal(actualKanbanCritical.intent, 'kanban_items');
  assert.deepEqual(actualKanbanCritical.items.map(item => item.code).sort(), expectedKanbanCritical.map(item => item.code).sort(),
    'A consulta do chat deve refletir a classificação crítica do catálogo Kanban empacotado.');
  const option50 = actualContext.weekOptions.find(option => option.week === 50 && option.year === 2026);
  assert.ok(option50, 'O Mapa Produtivo deve oferecer a semana 50 de 2026.');
  const actualWeekly = chat.evaluate('O que vai faltar na semana 50?', actualContext);
  assert.equal(actualWeekly.week.key, option50.key);
  assert.equal(actualWeekly.count, new Set(actualContext.getWeeklyRows(option50.key).map(row => row.code)).size,
    'A tabela semanal deve mostrar cada código de material uma única vez.');
  assert.equal(actualWeekly.occurrenceCount, actualContext.getWeeklyRows(option50.key).length,
    'A resposta deve preservar a quantidade original de ocorrências para conferência.');
  assert.ok(actualWeekly.items.every(item => item.code && item.en && item.required > 0));
  assert.equal(actualWeekly.summary[0].value, actualContext.getWeeklyCars(option50.key).length);
  assert.equal(actualWeekly.summary[0].value, new Set(actualContext.getWeeklyRows(option50.key).map(row => row.en)).size,
    'O resumo deve contar as ENs únicas presentes nas ocorrências semanais.');
  assert.equal(actualWeekly.summary.length, 4, 'A resposta semanal padrão deve mostrar materiais e ocorrências sem novidades.');
  const actualNewCritical = chat.evaluate('Quantos materiais novos entraram na crítica da semana 50?', actualContext);
  assert.equal(actualNewCritical.week.key, option50.key);
  assert.ok(actualNewCritical.items.every(item => item.newCritical));
  assert.equal(actualNewCritical.summary.at(-1).value,
    new Set(actualNewCritical.items.map(item => item.code)).size,
    'A comparação de novos materiais só deve aparecer quando solicitada.');
  const option53 = actualContext.weekOptions.find(option => option.week === 53 && option.year === 2026);
  let actualWeek53 = null;
  if (option53) {
    actualWeek53 = chat.evaluate('Traga os itens críticos da semana 53', actualContext);
    assert.equal(actualWeek53.week.key, option53.key);
    assert.equal(actualWeek53.summary[0].value, new Set(actualContext.getWeeklyRows(option53.key).map(row => row.en)).size,
      'A semana 53 deve contar ENs distintas das ocorrências críticas apresentadas.');
    assert.equal(actualWeek53.summary.length, 4, 'A novidade não deve aparecer na crítica semanal sem solicitação.');
  }

  const buffer = await chat.buildWorkbook(overdue, ExcelJS);
  const reopened = new ExcelJS.Workbook();
  await reopened.xlsx.load(buffer);
  assert.equal(reopened.worksheets[0].name, 'Pedidos vencidos');
  assert.equal(reopened.worksheets[0].getCell('A4').value, 'Código');
  assert.equal(reopened.worksheets[0].getCell('A5').value, 'MAT-ATRASADO');
  assert.ok(reopened.getWorksheet('Registros de obtenção'), 'O Excel deve incluir a aba de solicitações/recebimentos detalhados.');
  assert.equal(reopened.getWorksheet('Registros de obtenção').getCell('A2').value, 'MAT-ATRASADO');

  const weeklyBuffer = await chat.buildWorkbook(actualWeekly, ExcelJS);
  const weeklyBook = new ExcelJS.Workbook();
  await weeklyBook.xlsx.load(weeklyBuffer);
  assert.equal(weeklyBook.worksheets[0].name, 'Faltas semanais');
  assert.equal(weeklyBook.worksheets[0].getCell('A4').value, 'EN');
  assert.equal(weeklyBook.worksheets[0].getRow(4).values.includes('Novo material crítico?'), false,
    'A exportação padrão também deve omitir a coluna de novidades.');
  assert.equal(weeklyBook.worksheets[0].rowCount, actualWeekly.count + 4);

  const appSource = fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8');
  assert.match(appSource, /\.filter\(item => item\.overdueOrders\.length > 0 && hasOpenOrder\(item\)\)/, 'Follow-up deve filtrar pedido vencido e pedido existente.');
  assert.match(appSource, /syncPlanMonthDemands\(\);/, 'A demanda consultada deve ser sincronizada com o Plano Mês antes da renderização.');
  assert.match(appSource, /assistantChat: \(\) => window\.PCPAssistantChat\.renderView/, 'A navegação deve apontar para a vista do chat.');
  assert.match(appSource, /querySelectorAll\('\.assistant-material-code'\)[\s\S]*openMaterialDetail/, 'Os códigos do NEXT AI devem abrir a mesma janela de detalhes do dashboard.');
  assert.match(appSource, /showWeeklyCriticalNotice/, 'O login deve disparar o aviso semanal de itens críticos.');
  assert.match(appSource, /scheduleWeeklyCriticalNotice/, 'O aviso semanal deve ser agendado depois do carregamento do dashboard.');
  assert.match(appSource, /criticalNoticeRowsForAnalyst/, 'O aviso deve filtrar os itens críticos pelo analista.');
  assert.match(appSource, /weekly-critical-show/, 'O administrador deve ter a ação de mostrar itens por analista.');
  assert.match(appSource, /openCriticalItemsInAssistant/, 'O botão do aviso deve encaminhar a lista para o NEXT AI.');
  assert.match(appSource, /function criticalItemsCarsForWeek\(weekKey\)[\s\S]*criticalItemsReportRows\(weekKey\)/, 'A contagem semanal deve partir das mesmas linhas do relatório de itens críticos.');
  assert.match(appSource, /kanbanItems: assistantKanbanItems\(\)/, 'O chat deve receber o catálogo Kanban local.');
  assert.match(appSource, /models: DATA\?\.models \|\| \{\}/, 'O chat deve receber as estruturas carregadas da Explosão.');
  assert.doesNotMatch(appSource, /return `\$\{filterBar\(\)\}\$\{metrics\(\)\}[\s\S]*programacaoAlertPanel\(\)/, 'O painel carros a liberar deve sair da visão geral.');
  assert.doesNotMatch(appSource, /if \(view === 'overview'\) \{\s*const releaseWeek/, 'Os eventos do painel removido não devem ser ligados.');
  const htmlSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(htmlSource, /data-view="assistantChat"><span>◌<\/span> NEXT AI/, 'A navegação deve exibir NEXT AI.');
  assert.match(htmlSource, /assistant-question-bank\.js[\s\S]*assistant-chat\.js[\s\S]*assets\/app\.js/, 'O catálogo deve carregar antes do chat e do app.js.');
  assert.match(htmlSource, /assistant-question-bank\.js\?v=20261214-next-ai-v8[\s\S]*assistant-chat\.js\?v=20261214-next-ai-v12[\s\S]*assets\/app\.js\?v=20261214-production-map-v11/, 'O HTML deve carregar a versão interativa atualizada do app.');
  const workerSource = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  assert.match(workerSource, /CACHE_NAME = 'dashboard-estoque-v41-production-map-planilha2'/, 'O cache PWA deve avançar para a revisão interativa.');
  assert.match(workerSource, /assistant-question-bank\.js\?v=20261214-next-ai-v8/, 'O service worker deve armazenar o catálogo offline atualizado.');
  assert.match(workerSource, /assistant-chat\.js\?v=20261214-next-ai-v12/, 'O service worker deve armazenar o módulo do chat offline atualizado.');
  assert.match(workerSource, /app\.js\?v=20261214-production-map-v11/, 'O service worker deve armazenar o app atualizado.');
  assert.match(fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8'), /setTimeout\(\(\) => \{[\s\S]*chat\.evaluate\(evaluationQuestion, makeContext\(\)\)/, 'A resposta só deve ser entregue depois da preparação.');
  const chatSource = fs.readFileSync(path.join(root, 'assets/assistant-chat.js'), 'utf8');
  assert.match(chatSource, /<table class="data-table assistant-results-table"/, 'A resposta deve usar o modelo original de tabela.');
  assert.doesNotMatch(chatSource, /\b(fetch|XMLHttpRequest|WebSocket)\b/, 'O chat não deve enviar consultas para serviços externos.');

  console.log(JSON.stringify({
    status: 'PASS',
    parserCases: 21,
    fixtureQueries: { overdueWithDemand: overdue.count, overdueAnyDemand: allOverdue.count, criticalWithoutOrders: noOrders.count, weeklyShortage: weekly.count, attentionWithDemand: attentionDemand.count, attentionNoDemand: attentionNoDemand.count, attentionNoOrder: attentionNoOrder.count, newCriticalMaterials: onlyNewCritical.count },
    realDataQueries: { gabrielDemandNoOrder: actualGabriel.count, screwsWithDemand: actualScrews.count, overdueWithDemand: actualOverdue.count, criticalWithoutOrders: actualNoOrder.count, kanbanCriticalItems: actualKanbanCritical.count, week50Shortages: actualWeekly.count, week50Summary: actualWeekly.summary, week53CriticalENs: actualWeek53?.summary[0].value ?? null },
    workbookSheets: reopened.worksheets.map(sheet => sheet.name),
    weeklyWorkbookSheets: weeklyBook.worksheets.map(sheet => sheet.name)
  }, null, 2));
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
