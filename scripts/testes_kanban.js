'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Kanban = require('../assets/kanban.js');
const root = path.resolve(__dirname, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'data/kanban-catalog.json'), 'utf8'));
const explosion = JSON.parse(fs.readFileSync(path.join(root, 'data/explosao.json'), 'utf8'));
let checks = 0;
function check(condition, message) { assert.ok(condition, message); checks += 1; }
function equal(actual, expected, message) { assert.equal(actual, expected, message); checks += 1; }
function simulatedRisk(item) {
  const demand = Object.values(item.demands || {}).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const hasOrder = Object.values(item.orders || {}).some(value => Number(value) > 0);
  if (demand <= 0) return ['Regular', 'green'];
  if (Number(item.stock) <= 0) return ['Crítico', 'red'];
  if (hasOrder) return ['Em atenção', 'amber'];
  if (Number(item.stock) < demand) return ['Crítico', 'red'];
  return ['Regular', 'green'];
}

// O catálogo deve conter os 121 códigos distintos distribuídos conforme as quatro abas.
equal(catalog.categories.length, 4, 'O workbook deve ter quatro categorias.');
equal(catalog.items.length, 121, 'O workbook deve ter 121 artigos.');
equal(new Set(catalog.items.map(item => item.code)).size, 121, 'Os artigos devem estar cadastrados uma única vez.');
const categoryCounts = Object.fromEntries(catalog.categories.map(category => [category, catalog.items.filter(item => item.categories.includes(category)).length]));
assert.deepEqual(categoryCounts, { eletrica: 44, 'montagem final': 24, 'cesto aereo': 37, '3 eixo': 16 });
checks += 4;
check(catalog.items.every(item => item.code && item.description && item.categories.length && Number.isFinite(item.minimum) && item.minimum >= 0), 'Cada código deve ter descrição, categoria e mínimo válidos.');

// A versão actual da Explosão tem 119 dos 121 códigos do catálogo; dois ficam pendentes sem estoque fictício.
const explosionCodes = new Set(explosion.items.map(item => item.code));
const absent = catalog.items.filter(item => !explosionCodes.has(item.code));
equal(absent.length, 2, 'Devem existir exactamente dois códigos não encontrados na Explosão actual.');
assert.deepEqual(absent.map(item => item.code).sort(), ['01.02.10.0000000014', '01.02.11.0000000052']);
checks += 1;

const sampleCatalog = [
  { code: 'A', description: 'Item crítico', unit: 'UN', minimum: 5, categories: ['eletrica'] },
  { code: 'B', description: 'Item regular', unit: 'UN', minimum: 5, categories: ['3 eixo'] },
  { code: 'C', description: 'Pedido em atenção', unit: 'UN', minimum: 12, categories: ['eletrica', 'cesto aereo'] },
  { code: 'D', description: 'Sem Explosão', unit: 'UN', minimum: 100, categories: ['montagem final'] },
  { code: 'E', description: 'Stock inválido', unit: 'UN', minimum: 3, categories: ['montagem final'] }
];
const initialExplosion = [
  { code: 'A', stock: 0, demands: { 'DEM 12/2026': 10 }, orders: { 'PED 12/2026': 4 } },
  { code: 'B', stock: 5, demands: { 'DEM 12/2026': 2 }, orders: { 'PED 12/2026': 0 } },
  { code: 'C', stock: 8, demands: { 'DEM 12/2026': 20 }, orders: { 'PED 12/2026': 7 } },
  { code: 'E', stock: null, demands: {}, orders: { 'PED 12/2026': 99 } }
];
let overrides = {};
const options = {
  getRisk: simulatedRisk,
  getMinimum: item => Object.prototype.hasOwnProperty.call(overrides, item.code) ? overrides[item.code] : item.safety
};
const initial = Kanban.buildRows(sampleCatalog, initialExplosion, options);
const byCode = Object.fromEntries(initial.map(item => [item.code, item]));
equal(byCode.A.risk, 'Crítico', 'Risco deve vir da callback da lógica de cobertura.');
equal(byCode.A.hasOrder, true, 'Detectar pedido em aberto.');
equal(byCode.A.orderTotal, 4, 'Somar pedidos positivos da Explosão.');
equal(byCode.A.belowMinimum, true, 'Detectar estoque abaixo do mínimo do workbook.');
equal(byCode.B.risk, 'Regular', 'Item com cobertura suficiente permanece regular.');
equal(byCode.B.belowMinimum, false, 'Estoque igual ao mínimo não fica abaixo.');
equal(byCode.C.risk, 'Em atenção', 'Pedido em aberto aplica o estado de atenção da lógica do dashboard.');
equal(byCode.C.hasOrder, true, 'Item em atenção mantém o indicador de pedido.');
equal(byCode.C.belowMinimum, true, 'Abaixo do mínimo é avaliado separadamente do risco.');
equal(byCode.D.risk, 'Cadastro pendente', 'Código ausente não é tratado como stock zero.');
equal(byCode.D.stock, null, 'Código ausente não recebe quantidade fictícia.');
equal(byCode.D.hasOrder, null, 'Código ausente não recebe estado fictício de pedido.');
equal(byCode.D.belowMinimum, null, 'Código ausente não é classificado como abaixo do mínimo.');
equal(byCode.E.risk, 'Cadastro pendente', 'Stock inválido também não é inventado.');
equal(byCode.E.hasOrder, null, 'Pedidos não devem ser assumidos sem stock válido.');

// Mínimos editados localmente prevalecem e os valores se actualizam quando a Explosão muda.
overrides.A = 11;
const updatedExplosion = initialExplosion.map(item => item.code === 'A' ? { ...item, stock: 20, orders: { 'PED 12/2026': 0 } } : item);
const updated = Object.fromEntries(Kanban.buildRows(sampleCatalog, updatedExplosion, options).map(item => [item.code, item]));
equal(updated.A.stock, 20, 'Nova Explosão actualiza o stock sem recadastrar o catálogo.');
equal(updated.A.hasOrder, false, 'Nova Explosão actualiza o estado do pedido.');
equal(updated.A.risk, 'Regular', 'Nova Explosão actualiza o risco.');
equal(updated.A.minimum, 11, 'Mínimo local prevalece sobre o padrão.');
equal(updated.A.belowMinimum, false, 'Stock actualizado é comparado com o mínimo local.');

const testRows = Kanban.buildRows(sampleCatalog, initialExplosion, options);
equal(Kanban.filterRows(testRows, { category: 'eletrica' }).length, 2, 'Filtro de categoria inclui artigos associados à categoria.');
equal(Kanban.filterRows(testRows, { risk: 'Crítico' }).length, 1, 'Filtro por criticidade.');
equal(Kanban.filterRows(testRows, { orders: 'yes' }).length, 2, 'Filtro de itens com pedido.');
equal(Kanban.filterRows(testRows, { orders: 'no' }).length, 1, 'Filtro de itens sem pedido exclui cadastro pendente.');
equal(Kanban.filterRows(testRows, { minimum: 'yes' }).length, 2, 'Filtro abaixo do mínimo.');
equal(Kanban.filterRows(testRows, { minimum: 'no' }).length, 1, 'Filtro no mínimo/acima exclui pendentes.');
equal(Kanban.filterRows(testRows, { search: 'crítico' }).length, 1, 'Pesquisa por descrição acentuada.');
equal(Kanban.filterRows(testRows, { search: 'B' }).length, 1, 'Pesquisa por código.');

// Verificação de integração entre HTML, app, versão PWA e catálogo em cache.
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
check(html.includes('data-view="kanban"'), 'Menu precisa expor a tela KANBAM.');
check(html.indexOf('<script src="assets/kanban.js') < html.indexOf('<script src="assets/app.js'), 'Módulo Kanban deve carregar antes do app.');
check(app.includes("kanban: kanbanView") && app.includes("fetch('data/kanban-catalog.json')"), 'App deve carregar e renderizar o catálogo.');
check(app.includes('getRisk: item => risk(item)') && app.includes('getMinimum: item => configuredMinimum(item)'), 'Integração deve reutilizar as regras e mínimos existentes.');
check(worker.includes('dashboard-estoque-v32-next-ai-weekly-report') && worker.includes('./data/kanban-catalog.json'), 'PWA deve invalidar o cache atual e incluir o catálogo.');
check(fs.existsSync(path.join(root, 'assets/styles.css')), 'Folha de estilos deve existir.');

console.log(`KANBAN_TESTS_OK checks=${checks} catalog=${catalog.items.length} matched=${catalog.items.length - absent.length} pending=${absent.length}`);
