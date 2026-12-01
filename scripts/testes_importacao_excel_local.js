const assert = require('assert');
const ExcelJS = require('../assets/exceljs.min.js');
global.ExcelJS = ExcelJS;
const { convertExplosionWorkbook } = require('../assets/explosion-import.js');

function asFile(name, buffer) {
  return {
    name,
    size: buffer.byteLength,
    arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  };
}

(async () => {
  const workbook = new ExcelJS.Workbook();
  const code = '02.01.01.0000000001';
  const stock = workbook.addWorksheet('Estoque');
  stock.addRow(['Item', 'Código Item Ref.', 'Descrição', 'Unidade', 'Estoque']);
  stock.addRow(['', code, 'Porca sextavada', 'UN', 10]);
  const safety = workbook.addWorksheet('estoque segurança');
  safety.addRow(['Código', 'Segurança']);
  safety.addRow([code, 2]);
  workbook.addWorksheet('familia').addRow(['Família']);

  const program = workbook.addWorksheet('Programacao');
  program.addRow(['Código Item', 'Descrição Item', 'analista', 'estoque', 'Estoque maximo', 'Valor de estoque', 'Estoque segurança', 'familia', 'Tipo de obtenção', 'PED 12/2026', 'DEM 12/2026', 'Colocar SC']);
  program.addRow([code, 'Porca sextavada', 'ANA', 10, 20, 100, 2, 'Mecânica', 'Comprado', 4, 3, 1]);

  const requests = workbook.addWorksheet('Obtencao');
  requests.addRow(['Nro. Solicitação', 'Código Item', 'Quantidade', 'Dt. Entrega (PC. Item)', 'Pedido Compra', 'Status', 'Auxiliar A', 'Auxiliar B', 'Auxiliar C', 'Auxiliar D', 'Quantidade Total']);
  requests.addRow(['SOL-1', code, 5, new Date('2026-12-15T00:00:00.000Z'), 'PC-1', 'Aberto', '', '', '', '', 5]);

  const model = workbook.addWorksheet('10S');
  model.addRow(['Código', 'Descrição', 'Quantidade', 'Estoque']);
  model.addRow([code, 'Porca sextavada', 2, 10]);

  const buffer = await workbook.xlsx.writeBuffer();
  const progress = [];
  const payload = await convertExplosionWorkbook(asFile('fixture-explosao.xlsx', buffer), message => progress.push(message));
  const item = payload.items.find(row => row.code === code);

  assert(item, 'O item da aba Programacao deve ser convertido');
  assert.strictEqual(item.analyst, 'ANA');
  assert.strictEqual(item.stock, 10);
  assert.strictEqual(item.safety, 2);
  assert.strictEqual(item.orders['PED 12/2026'], 4);
  assert.strictEqual(item.demands['DEM 12/2026'], 3);
  assert.strictEqual(item.colocarSC['DEM 12/2026'], 1);
  assert.strictEqual(item.obtention[0].plannedDate, '2026-12-15');
  assert.strictEqual(payload.models['10S'][0].quantity, 2);
  assert.strictEqual(payload.openRequests, 1);
  assert.strictEqual(payload.openQuantity, 5);
  assert.deepStrictEqual(progress, ['A abrir o Excel…', 'A converter a aba Programacao…', 'A converter as estruturas dos modelos…', 'A validar a Explosão…']);

  await assert.rejects(convertExplosionWorkbook(asFile('fixture.xls', buffer)), /Seleccione um ficheiro \.xlsx ou \.xlsm/);
  const incomplete = new ExcelJS.Workbook();
  const incompleteBuffer = await incomplete.xlsx.writeBuffer();
  await assert.rejects(convertExplosionWorkbook(asFile('sem-abas.xlsx', incompleteBuffer)), /abas obrigatórias/);

  console.log('EXCEL_IMPORT_OK: schema, valores, pedidos, demanda, obtenção, modelos e rejeições');
})().catch(error => { console.error(error); process.exitCode = 1; });
