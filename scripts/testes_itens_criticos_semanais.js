'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const { buildCriticalWeekRows } = require('../assets/critical-items.js');
const app = fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const serviceWorker = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
let checks = 0;
function check(condition, message) { checks += 1; assert.ok(condition, `Falha ${checks}: ${message}`); }
function weekMonday(value) {
  const date = new Date(`${value}T12:00:00Z`);
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - weekday + 1);
  return date.toISOString().slice(0, 10);
}
function advanceTwoWeeks(value) { const date = new Date(`${weekMonday(value)}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + 14); return weekMonday(date.toISOString().slice(0, 10)); }
const components = {
  M: [
    { code: 'BUY-1', quantity: 1, description: 'Peça comprada' },
    { code: 'MAKE-1', quantity: 1, description: 'Peça fabricada' }
  ]
};
const items = new Map([
  ['BUY-1', { code: 'BUY-1', description: 'Peça comprada', stock: 2, obtentionType: 'Comprado', orders: {}, unit: 'UN' }],
  ['MAKE-1', { code: 'MAKE-1', description: 'Peça fabricada', stock: 0, obtentionType: 'Fabricado', orders: {}, unit: 'UN' }]
]);
const records = [
  { en: 'P47', week: 'S47', productionStatus: 'EM PRODUÇÃO', date: '2026-11-16' },
  { en: 'P49-A', week: 'S49', productionStatus: 'EM PRODUÇÃO', date: '2026-11-30' },
  { en: 'P49-B', week: 'S49', productionStatus: 'EM PRODUÇÃO', date: '2026-12-02' },
  { en: 'DONE', week: 'S49', productionStatus: 'EM PRODUÇÃO', date: '2026-12-03', stages: [{ name: 'Montagem Final', completed: true }, { name: 'Máquina', completed: true }, { name: 'Integração', completed: true }] },
  { en: 'DELIVERED', week: 'S49', productionStatus: 'ENTREGUE', date: '2026-12-04' },
  { en: 'P50', week: 'S50', productionStatus: 'EM PRODUÇÃO', date: '2026-12-07' }
];
const calculate = (weekKey, monthlyOrder = () => ({ quantity: 0, key: '' })) => buildCriticalWeekRows({
  records,
  weekKey,
  getScheduleDate: row => row.date,
  getWeekKey: date => weekMonday(date),
  getModel: () => 'M',
  getComponents: model => components[model],
  getItem: code => items.get(code),
  isPurchased: item => String(item.obtentionType).startsWith('Comprado'),
  orderForMonth: monthlyOrder,
  isExcluded: row => ['ENTREGUE', 'VITRINE', 'VITRINI'].includes(String(row.productionStatus).toUpperCase()),
  isStagesComplete: row => Array.isArray(row.stages) && row.stages.length > 0 && row.stages.every(stage => stage.completed === true),
  isDismissed: () => false
});
const week49 = calculate(weekMonday('2026-11-30'));
check(advanceTwoWeeks('2026-11-16') === weekMonday('2026-11-30') && advanceTwoWeeks('2026-11-23') === weekMonday('2026-12-07'), 'o calendário da produção confirma S47→S49 e S48→S50 após avanço de duas semanas');
check(week49.length === 1 && week49[0].record.en === 'P49-B', 'o saldo acumulado deve apontar a segunda EN em falta e não a primeira EN coberta');
check(week49.every(row => row.item.obtentionType === 'Comprado'), 'o relatório deve excluir todos os itens fabricados');
check(!week49.some(row => ['DONE', 'DELIVERED'].includes(row.record.en)), 'etapas completas e estados entregues não devem consumir saldo nem entrar no relatório');
const coveredByMonthlyOrder = calculate(weekMonday('2026-11-30'), item => item.code === 'BUY-1' ? { quantity: 4, key: 'PED 11/2026' } : { quantity: 0, key: '' });
check(coveredByMonthlyOrder.length === 0, 'o pedido mensal deve ser creditado uma única vez e pode cobrir o consumo semanal');
const laterWeek = calculate(weekMonday('2026-12-07'));
check(laterWeek.every(row => row.record.en === 'P50'), 'a selecção da semana seguinte não deve misturar ENs da semana anterior');
const orderCode = app.slice(app.indexOf('function criticalLatestOpenOrder'), app.indexOf('function criticalItemsDateLabel'));
const orderContext = {};
vm.runInNewContext(`${orderCode}\nthis.testLatest = criticalLatestOpenOrder;`, orderContext);
const latest = orderContext.testLatest({ obtention: [
  { request: '000001', quantity: 50, plannedDate: '2026-11-01' },
  { request: '000002', quantity: 3, plannedDate: '2026-12-10', purchaseOrder: 'PO-2' },
  { request: '000002', quantity: 4, plannedDate: '2026-12-20', purchaseOrder: 'PO-2' }
] });
check(latest.request === '000002' && latest.quantity === 7 && latest.deliveryDate === '2026-12-10', 'a quantidade deve agregar linhas da SC de maior número e recuperar a primeira entrega prevista');
const DATA = JSON.parse(fs.readFileSync(path.join(root, 'data/explosao.json'), 'utf8'));
DATA.planAnnual = JSON.parse(fs.readFileSync(path.join(root, 'data/plano-anual.json'), 'utf8'));
const PRODUCTION_MAP = JSON.parse(fs.readFileSync(path.join(root, 'data/mapa-produtivo.json'), 'utf8'));
const cut = (start, end) => {
  const from = app.indexOf(start); const to = app.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error(`função não encontrada: ${start}`);
  return app.slice(from, to);
};
const realContext = {
  DATA, PRODUCTION_MAP, window: { buildCriticalWeekRows }, n: value => Number(value) || 0,
  itemByCode: code => DATA.items.find(item => String(item.code || '').trim() === String(code || '').trim()),
  isProductionItemDismissed: () => false,
  localStorage: { getItem: () => null, setItem: () => {} },
  Date, Map, Set, Number, String, Object, Array, Math
};
realContext.pinsNiguriWeekKey = value => weekMonday(value);
realContext.getWeekNumber = date => {
  const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = target.getUTCDay() || 7; target.setUTCDate(target.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  return Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
};
vm.createContext(realContext);
vm.runInContext(`${cut('function annualWeekInfo', 'function releaseRowsForWeek')}\n${cut('function isPurchasedMaterial', 'function matchesGlobalFilters')}\n${cut('function productionStatusExcluded', 'function openProductionMapDetail')}\nthis.api = { criticalItemsWeekOptions, criticalItemsRowsForWeek, productionMapMissingItems, productionMapScheduleDate };`, realContext);
const realOptions = realContext.api.criticalItemsWeekOptions();
const realWeek49 = realOptions.find(option => option.week === 49 && option.year === 2026);
check(!!realWeek49, 'o Mapa Produtivo real deve disponibilizar a semana 49 de 2026');
const realRows = realContext.api.criticalItemsRowsForWeek(realWeek49.key);
check(realRows.length > 0 && realRows.every(row => row.item.obtentionType === 'Comprado'), 'o snapshot real deve gerar itens apenas comprados para a semana seleccionada');
const rowsByEN = new Map();
realRows.forEach(row => { if (!rowsByEN.has(row.record.en)) rowsByEN.set(row.record.en, new Set()); rowsByEN.get(row.record.en).add(row.code); });
const realWeekMismatches = PRODUCTION_MAP.records.filter(row => {
  const date = realContext.api.productionMapScheduleDate(row);
  if (!date || weekMonday(date) !== realWeek49.key) return false;
  const expected = realContext.api.productionMapMissingItems(row).map(item => item.code);
  const actual = [...(rowsByEN.get(row.en) || [])];
  return expected.length !== actual.length || expected.some(code => !actual.includes(code));
});
check(realWeekMismatches.length === 0, 'os códigos semanais reais devem coincidir com a lista existente de faltas do detalhe do Mapa Produtivo por EN');
for (const header of ['PEDIDO DE VENDA', 'CODIGO', 'DESCRIÇÃO', 'Estoque', 'USO', 'QUANTIDADE DO PEDIDO', 'DATA ABERTURA SC', 'DATA NECESSIDADE PCP', 'DATA DA ENTREGA COMPRAS', '1 ° DATA', '2° DATA', '3 DATA', 'OBSERVAÇÕES', 'MOTIVO DA FALTA']) check(app.includes(`'${header}'`), `o XLSX deve conservar a coluna “${header}”`);
  check(index.includes('data-view="criticalItems"') && index.indexOf('<script src="assets/critical-items.js') < index.indexOf('<script src="assets/app.js'), 'a nova vista e o módulo de cálculo devem carregar antes da aplicação');
  check(serviceWorker.includes('dashboard-estoque-v32-next-ai-weekly-report') && serviceWorker.includes('critical-items.js') && serviceWorker.includes('kanban.js') && serviceWorker.includes('kanban-catalog.json'), 'a cache offline deve usar a versão atual e incluir os módulos Kanban');
  check(app.includes('CRITICAL_ITEMS_MANUAL_STORAGE_KEY') && app.includes('saveCriticalItemsManual()'), 'campos manuais devem ser guardados localmente');
  check(app.includes('sheet.addRow(values)') && app.includes('sheet.autoFilter') && app.includes('sheet.pageSetup'), 'a exportação deve criar uma folha Excel formatada com filtro e impressão horizontal');
async function verifyActualWorkbookExport() {
  const ExcelJS = require('../assets/exceljs.min.js');
  const fixtureData = {
    items: [{ code: 'BUY-1', description: 'Peça de teste comprada', stock: 0, obtentionType: 'Comprado', unit: 'UN', orders: {}, obtention: [
      { request: '000001', quantity: 50, plannedDate: '2026-11-20' },
      { request: '000002', quantity: 3, plannedDate: '2026-12-10', purchaseOrder: 'PO-2' },
      { request: '000002', quantity: 4, plannedDate: '2026-12-20', purchaseOrder: 'PO-2' }
    ] }],
    models: { M: [{ code: 'BUY-1', quantity: 1, description: 'Peça de teste comprada' }] },
    planAnnual: { rows: [{ pedido: 'EN-TESTE', modelo: 'M', data: '2026-11-30' }] }
  };
  const fixtureMap = { records: [{ en: 'EN-TESTE', pv: 'PV-TESTE', model: 'MODELO-TESTE', week: 'S49', productionStatus: 'EM PRODUÇÃO' }] };
  let capturedBlob = null;
  let generatedWorkbook = null;
  const OriginalWorkbook = ExcelJS.Workbook;
  const exportExcelJS = { Workbook: class extends OriginalWorkbook { constructor(...args) { super(...args); generatedWorkbook = this; } } };
  const manualValues = {};
  const exportFactory = new Function(
    'DATA', 'PRODUCTION_MAP', 'window', 'n', 'fmt', 'esc', 'itemByCode', 'isProductionItemDismissed',
    'localStorage', 'CRITICAL_ITEMS_MANUAL', 'CRITICAL_ITEMS_MANUAL_STORAGE_KEY', 'criticalItemsWeekFilter',
    'pinsNiguriWeekKey', 'getWeekNumber', 'Blob', 'URL', 'document', 'setTimeout', 'alert', 'console',
    `${cut('function annualWeekInfo', 'function releaseRowsForWeek')}\n${cut('function isPurchasedMaterial', 'function matchesGlobalFilters')}\n${cut('function productionStatusExcluded', 'function openProductionMapDetail')}\nreturn { criticalItemsView, exportCriticalItemsWeekXlsx, criticalItemsWeekOptions, setWeekFilter(value) { criticalItemsWeekFilter = value; } };`
  );
  const api = exportFactory(
    fixtureData, fixtureMap, { buildCriticalWeekRows, ExcelJS: exportExcelJS }, value => Number(value) || 0,
    value => new Intl.NumberFormat('pt-BR').format(Number(value) || 0),
    value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])),
    code => fixtureData.items.find(item => String(item.code) === String(code)), () => false,
    { getItem: () => null, setItem: () => {} }, manualValues, 'test', '',
    value => weekMonday(value), realContext.getWeekNumber, Blob,
    { createObjectURL: blob => { capturedBlob = blob; return 'blob:test'; }, revokeObjectURL: () => {} },
    { createElement: () => ({ click: () => {} }) }, () => 0, message => { throw new Error(message); }, console
  );
  const selected = api.criticalItemsWeekOptions().find(option => option.week === 49 && option.year === 2026);
  check(!!selected, 'o fixture deve disponibilizar a semana 49 para exportação');
  api.setWeekFilter(selected.key);
  const inputKey = `${selected.key}::EN-TESTE::BUY-1`;
  manualValues[inputKey] = { date1: '2026-12-01', observations: 'Confirmação do fornecedor', reason: 'Atraso fornecedor' };
  const preview = api.criticalItemsView();
  check(preview.includes('Peça de teste comprada') && preview.includes('PV-TESTE') && preview.includes('BUY-1'), 'o preview deve apresentar os dados da EN de teste');
  check(preview.includes('1 ° DATA') && preview.includes('OBSERVAÇÕES') && preview.includes('MOTIVO DA FALTA'), 'o preview deve conter as colunas manuais requeridas');
  await api.exportCriticalItemsWeekXlsx();
  check(!!capturedBlob, 'a função do dashboard deve gerar um ficheiro XLSX em memória');
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(Buffer.from(await capturedBlob.arrayBuffer()));
  const sheet = reloaded.getWorksheet('SEMANA 49');
  check(!!sheet && sheet.columnCount === 14, 'o XLSX exportado deve conter a folha SEMANA 49 e exactamente 14 colunas');
  const exportedHeaders = sheet.getRow(4).values.slice(1).map(value => String(value || '').trim());
  const expectedHeaders = ['PEDIDO DE VENDA', 'CODIGO', 'DESCRIÇÃO', 'Estoque', 'USO', 'QUANTIDADE DO PEDIDO', 'DATA ABERTURA SC', 'DATA NECESSIDADE PCP', 'DATA DA ENTREGA COMPRAS', '1 ° DATA', '2° DATA', '3 DATA', 'OBSERVAÇÕES', 'MOTIVO DA FALTA'];
  check(JSON.stringify(exportedHeaders) === JSON.stringify(expectedHeaders), 'os 14 cabeçalhos exportados devem coincidir com o modelo semanal');
  check(sheet.getCell('A5').value === 'PV-TESTE' && sheet.getCell('B5').value === 'BUY-1' && sheet.getCell('F5').value === 7, 'PV, código e quantidade agregada da SC mais recente devem chegar às colunas correctas');
  check((sheet.getCell('G5').value === null || sheet.getCell('G5').value === '') && sheet.getCell('H5').value instanceof Date && sheet.getCell('I5').value instanceof Date, 'data abertura SC deve ficar vazia e datas PCP/entrega devem ser datas Excel');
  check(sheet.getCell('J5').value instanceof Date && sheet.getCell('M5').value === 'Confirmação do fornecedor' && sheet.getCell('N5').value === 'Atraso fornecedor', 'os campos manuais locais devem ser preservados no Excel');
  check(!!sheet.autoFilter && sheet.pageSetup.orientation === 'landscape', 'a folha Excel deve conservar filtro automático e impressão horizontal');
}
verifyActualWorkbookExport().then(() => {
  console.log(`ITENS_CRITICOS_SEMANAIS_OK checks=${checks} week49_fixture=${week49.length} week50_fixture=${laterWeek.length} week49_real=${realRows.length} ENs=${rowsByEN.size} bought-only=true XLSX=verified`);
}).catch(error => { console.error(error); process.exitCode = 1; });
