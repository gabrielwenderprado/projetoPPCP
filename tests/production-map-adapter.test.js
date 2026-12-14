const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const map = JSON.parse(fs.readFileSync(path.join(root, 'data/mapa-produtivo-modelo-planilha2.json'), 'utf8'));
const app = fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8');

assert.deepEqual(map.selectedColumns, [...'ABCDEFGHIJKLMNOPQRSTUVWX', 'AC']);
assert.deepEqual(map.ignoredColumns, ['Y', 'Z', 'AA', 'AB', 'AD']);
assert.equal(map.sourceSheet, 'Planilha2');
assert.ok(map.records.length > 0);
assert.ok(map.records.every(row => row.en && 'processStatus' in row && 'productionStatus' in row));
assert.ok(map.records.some(row => row.processStatus === 'FINALIZADO'));
assert.ok(map.records.some(row => row.processStatus === 'FALTA MAQUINA'));
assert.ok(map.records.some(row => row.processStatus === 'ACUSTICO REPROVADO 4'));
assert.ok(map.records.some(row => row.productionStatus === 'EM PRODUÇÃO'));
assert.ok(map.records.some(row => row.stages.some(stage => stage.name === 'Montagem final')));

// The app must prefer the new source but retain the legacy JSON fallback.
assert.match(app, /fetch\('data\/mapa-produtivo-modelo-planilha2\.json'\)/);
assert.match(app, /fetch\('data\/mapa-produtivo\.json'\)/);
assert.match(app, /row\.processStatus \|\| 'SEM STATUS DO PROCESSO'/);
assert.match(app, /production-map-search/);
assert.match(app, /openProductionMapDetail/);

console.log(`production-map-adapter PASS (${map.records.length} records)`);
