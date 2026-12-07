const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8');
const start = app.indexOf('const LOCAL_EXPLOSION_DB');
const end = app.indexOf('// Aplica o tema escolhido', start);
assert(start >= 0 && end > start, 'Funções de dados locais não encontradas');
const persistenceCode = app.slice(start, end);
const loadStart = app.indexOf('async function load()');
const loadEnd = app.indexOf('function bindLocalExplosionUpload()', loadStart);
assert(loadStart >= 0 && loadEnd > loadStart, 'Função load() não encontrada');
const loadCode = app.slice(loadStart, loadEnd);

function makeIndexedDb() {
  const stored = new Map();
  const database = {
    objectStoreNames: { contains: name => name === 'snapshots' },
    close() {},
    transaction() {
      const transaction = { objectStore() {
        return {
          get(key) {
            const request = {};
            setImmediate(() => { request.result = stored.get(key); request.onsuccess?.(); });
            return request;
          },
          put(value, key) { stored.set(key, value); },
          delete(key) { stored.delete(key); }
        };
      } };
      setImmediate(() => transaction.oncomplete?.());
      return transaction;
    }
  };
  return { open() {
    const request = {};
    setImmediate(() => {
      request.result = database;
      request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  } };
}

const nodes = new Map();
function node() { return { textContent: '', hidden: false }; }
const context = {
  window: { indexedDB: makeIndexedDb() },
  console,
  setTimeout,
  setImmediate,
  Date,
  Number,
  String,
  Object,
  Array,
  JSON,
  Error,
  Promise,
  $: selector => nodes.get(selector) || (nodes.set(selector, node()), nodes.get(selector)),
  render() {},
  syncPlanMonthDemands() {},
  loadCalferTransactions() {},
  fetch: async url => ({
    ok: true,
    async json() {
      if (url === 'data/explosao.json') return context.officialPayload;
      if (url === 'data/plano-mes.json') return { models: ['MÊS AUXILIAR'], months: ['12/2026'] };
      if (url === 'data/plano-anual.json') return { models: { annual: true }, rows: [{ pedido: 'EN-AUX' }] };
      if (url === 'data/programacao-modelos.json') return { models: ['PROGRAMA AUXILIAR'] };
      if (url === 'data/historico-estoque.json') return { records: [] };
      if (url === 'data/consumiveis.json') return { items: [], months: [] };
      if (url === 'data/mapa-produtivo.json') return { records: [], summary: {} };
      if (['data/pinos.json', 'data/cilindros.json', 'data/cabines.json', 'data/chaparias.json'].includes(url)) return { items: [], models: [] };
      if (url === 'data/calfer.json') return { nextModels: [], calferModels: [], items: [], transactions: [] };
      if (url === 'data/kanban-catalog.json') return { items: [], categories: [] };
      throw new Error(`Recurso inesperado: ${url}`);
    }
  }),
  officialPayload: {
    sourceFile: 'oficial.xlsx', generatedAt: 'oficial',
    items: [{ code: 'OFICIAL', stock: 1 }], models: { '10S': [] }
  },
  LOCAL_EXPLOSION_OVERRIDE_ACTIVE: false,
  STOCK_HISTORY: {}, CONSUMABLES: {}, PRODUCTION_MAP: {}, PINS: {}, CYLINDERS: {}, CABINS: {}, SHEET_METAL: {}, CALFER: {}
};
vm.createContext(context);

(async () => {
  vm.runInContext(persistenceCode + loadCode, context);
  const localPayload = {
    sourceFile: 'analista.xlsx', generatedAt: 'local',
    items: [{ code: 'LOCAL', stock: 4 }], models: { '10S': [{ code: 'LOCAL', quantity: 1 }] }
  };
  assert.strictEqual(vm.runInContext('validateLocalExplosionData', context)(localPayload), localPayload);
  assert.throws(() => vm.runInContext('validateLocalExplosionData', context)({ items: [], models: {} }), /lista de materiais/);
  await vm.runInContext('saveLocalExplosionOverride', context)({ payload: localPayload, fileName: 'explosao-analista.json', importedAt: 'agora' });
  const saved = await vm.runInContext('readLocalExplosionOverride', context)();
  assert.strictEqual(saved.payload.items[0].code, 'LOCAL', 'A gravação local deve ser persistente e recuperável');

  await vm.runInContext('load', context)();
  assert.strictEqual(context.DATA.items[0].code, 'LOCAL', 'load() deve preferir a Explosão deste navegador');
  assert.strictEqual(context.DATA.sourceFile, 'analista.xlsx');
  assert.deepStrictEqual(Array.from(context.DATA.planMonth.models), ['MÊS AUXILIAR'], 'O snapshot Plano Mês deve continuar a vir do ficheiro auxiliar');
  assert.deepStrictEqual(Array.from(context.DATA.planAnnual.rows, row => row.pedido), ['EN-AUX'], 'O snapshot Plano Anual deve continuar a vir do ficheiro auxiliar');
  assert.deepStrictEqual(Array.from(context.DATA.programacaoModels.models), ['PROGRAMA AUXILIAR'], 'O snapshot de programação deve continuar a vir do ficheiro auxiliar');
  assert.strictEqual(vm.runInContext('LOCAL_EXPLOSION_OVERRIDE_ACTIVE', context), true);
  assert.strictEqual(nodes.get('#restore-official-data').hidden, false, 'O botão Base oficial deve ficar visível quando há override');

  await vm.runInContext('removeLocalExplosionOverride', context)();
  assert.strictEqual(await vm.runInContext('readLocalExplosionOverride', context)(), null, 'A reposição deve apagar a cópia local');
  await vm.runInContext('load', context)();
  assert.strictEqual(context.DATA.items[0].code, 'OFICIAL', 'Depois da reposição, load() deve usar a base oficial');
  assert.strictEqual(vm.runInContext('LOCAL_EXPLOSION_OVERRIDE_ACTIVE', context), false);
  assert.strictEqual(nodes.get('#restore-official-data').hidden, true, 'O botão Base oficial deve ocultar-se após a reposição');
  console.log('LOCAL_EXPLOSION_OK: schema, IndexedDB, load local, snapshots auxiliares, base oficial e remoção');
})().catch(error => { console.error(error); process.exitCode = 1; });
