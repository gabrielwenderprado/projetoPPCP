(function attachExplosionWorkbookImporter(global) {
  'use strict';

  const MODEL_SHEETS = [
    '10S', '13ldi-46kv', '13-69kv', '13AT', '15LDDI', '18lddi',
    'guin-16T', 'guin-25T', 'guin-45', 'replica-helio-base', '10L', '10HDOC',
    '8paletes', '30-T', '21T', '12-T', '7T', 'carroceriaAberta'
  ];
  const REQUIRED_SHEETS = ['Estoque', 'Obtencao', 'Programacao', 'familia', 'estoque segurança'];

  function valueAt(sheet, rowNumber, columnNumber) {
    const cell = sheet.getRow(rowNumber).getCell(columnNumber);
    let value = cell.value;
    let depth = 0;
    while (value && typeof value === 'object' && depth < 4) {
      depth += 1;
      if (Object.prototype.hasOwnProperty.call(value, 'error')) value = value.error;
      else if (Object.prototype.hasOwnProperty.call(value, 'formula') || Object.prototype.hasOwnProperty.call(value, 'sharedFormula')) value = value.result ?? null;
      else if (Object.prototype.hasOwnProperty.call(value, 'result')) value = value.result;
      else if (Array.isArray(value.richText)) value = value.richText.map(part => part.text || '').join('');
      else if (Object.prototype.hasOwnProperty.call(value, 'text')) value = value.text;
      else break;
    }
    return value;
  }

  function rowValues(sheet, rowNumber, maxColumn) {
    const width = maxColumn || sheet.columnCount || 0;
    return Array.from({ length: width }, (_, index) => valueAt(sheet, rowNumber, index + 1));
  }

  function text(value) {
    if (value === null || value === undefined) return '';
    return String(value).trim();
  }

  function normalize(value) {
    return text(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function number(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value === 'boolean') return value ? 1 : 0;
    const raw = text(value).replace(/\./g, '').replace(',', '.');
    const parsed = Number(raw);
    return raw && Number.isFinite(parsed) ? parsed : 0;
  }

  function compact(value) {
    const parsed = Number(value) || 0;
    if (Number.isInteger(parsed)) return parsed;
    const bytes = new ArrayBuffer(8);
    const view = new DataView(bytes);
    view.setFloat64(0, Math.abs(parsed), false);
    const high = view.getUint32(0, false);
    const low = view.getUint32(4, false);
    const exponentBits = (high >>> 20) & 0x7ff;
    const fraction = (BigInt(high & 0xfffff) << 32n) | BigInt(low);
    let numerator = exponentBits === 0 ? fraction : (1n << 52n) | fraction;
    const binaryExponent = exponentBits === 0 ? -1074 : exponentBits - 1023 - 52;
    let denominator = 1n;
    if (binaryExponent >= 0) numerator <<= BigInt(binaryExponent);
    else denominator <<= BigInt(-binaryExponent);
    numerator *= 10000n;
    let rounded = numerator / denominator;
    const remainder = numerator % denominator;
    const doubledRemainder = remainder * 2n;
    if (doubledRemainder > denominator || (doubledRemainder === denominator && rounded % 2n === 1n)) rounded += 1n;
    const result = Number(rounded) / 10000;
    return parsed < 0 ? -result : result;
  }

  function dateIso(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`;
    }
    return text(value);
  }

  function codeLike(value) {
    return /^\d{2}(?:\.\d+)+$/.test(text(value));
  }

  function descriptionKey(value) {
    return normalize(value).replace(/[^a-z0-9]+/g, '');
  }

  async function convertExplosionWorkbook(file, onProgress = () => {}) {
    if (!global.ExcelJS?.Workbook) throw new Error('A biblioteca de leitura Excel não foi carregada. Actualize a página e tente novamente.');
    if (!file || typeof file.arrayBuffer !== 'function') throw new Error('Não foi possível ler o ficheiro Excel seleccionado.');
    const fileName = file.name || 'explosao.xlsx';
    const extension = fileName.split('.').pop().toLowerCase();
    if (!['xlsx', 'xlsm'].includes(extension)) throw new Error('Seleccione um ficheiro .xlsx ou .xlsm.');

    onProgress('A abrir o Excel…');
    const workbook = new global.ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    const missing = REQUIRED_SHEETS.filter(name => !workbook.getWorksheet(name));
    if (missing.length) throw new Error(`O Excel não tem as abas obrigatórias: ${missing.join(', ')}.`);
    await new Promise(resolve => global.setTimeout(resolve, 0));
    onProgress('A converter a aba Programacao…');

    const stock = new Map();
    const stockSheet = workbook.getWorksheet('Estoque');
    for (let rowNumber = 1; rowNumber <= Math.min(stockSheet.rowCount, 40000); rowNumber += 1) {
      const row = rowValues(stockSheet, rowNumber, 6);
      if (row.length >= 5 && text(row[1]) && text(row[1]) !== 'Código Item Ref.') {
        stock.set(text(row[1]), { description: text(row[2]), unit: text(row[3]), stock: compact(number(row[4])) });
      }
    }

    const safety = new Map();
    const safetySheet = workbook.getWorksheet('estoque segurança');
    for (let rowNumber = 1; rowNumber <= Math.min(safetySheet.rowCount, 10000); rowNumber += 1) {
      const row = rowValues(safetySheet, rowNumber, 2);
      if (text(row[0]) && normalize(row[0]) !== 'codigo') safety.set(text(row[0]), compact(number(row[1])));
    }

    const programSheet = workbook.getWorksheet('Programacao');
    const headers = rowValues(programSheet, 1, 60).map(text);
    const indexAny = (...names) => {
      const wanted = new Set(names.map(normalize));
      return headers.findIndex(value => wanted.has(normalize(value)));
    };
    const codeIndex = indexAny('Código Item');
    const descriptionIndex = indexAny('Descrição Item');
    const analystIndex = indexAny('analista');
    const stockIndex = indexAny(' estoque', 'estoque');
    const stockMaxIndex = indexAny('estoque maximo', 'estoque máximo', 'estoque max', 'estoque máximo');
    const stockValueIndex = indexAny('valor de estoque', 'valor estoque');
    const safetyIndex = indexAny('estoq.segurança', 'estoque segurança');
    const familyIndex = indexAny('familia', 'família');
    const obtentionTypeIndex = indexAny('Tipo de obtenção', 'Tipo obtenção', 'Tipo de obtencao');
    if (analystIndex < 0) throw new Error('A coluna analista é obrigatória na aba Programacao.');

    const orderColumns = [];
    const demandColumns = [];
    headers.forEach((headerValue, index) => {
      const normalizedHeader = headerValue.toUpperCase().replace(/\s+/g, ' ').trim();
      const orderMatch = normalizedHeader.match(/PED\s+(\d{2}(?:\/\d{4})?)/);
      if (orderMatch) orderColumns.push([index, `PED ${orderMatch[1]}`]);
      const demandMatch = normalizedHeader.match(/DEM(?:ANDA)?\s+(\d{2}\/\d{4})/);
      if (demandMatch) demandColumns.push([index, `DEM ${demandMatch[1]}`]);
    });
    const uniqueLabels = pairs => [...new Set(pairs.map(([, label]) => label))];
    const months = uniqueLabels(orderColumns);
    const demandMonths = uniqueLabels(demandColumns);
    const scColumns = [];
    headers.forEach((headerValue, index) => {
      if (normalize(headerValue) === 'colocar sc') {
        const previous = [...demandColumns].reverse().find(([columnIndex]) => columnIndex < index);
        scColumns.push([index, previous?.[1] || '']);
      }
    });

    const obtentionByCode = new Map();
    const obtentionSheet = workbook.getWorksheet('Obtencao');
    const obtentionHeaders = rowValues(obtentionSheet, 1, 60).map(text);
    const obtentionIndexAny = (...names) => {
      const wanted = new Set(names.map(normalize));
      return obtentionHeaders.findIndex(value => wanted.has(normalize(value)));
    };
    const obtentionCodeIndex = obtentionIndexAny('Código Item');
    const obtentionQtyIndex = obtentionIndexAny('Quantidade', 'Qtde Solicitada');
    const obtentionStatusIndex = obtentionIndexAny('Status', 'Situação Item');
    const obtentionDateIndex = obtentionIndexAny('Dt. Entrega (PC. Item)', 'Dt. Necessidade');
    const obtentionRequestIndex = obtentionIndexAny('Nro. Solicitação');
    const obtentionOrderIndex = obtentionIndexAny('Pedido Compra');
    for (let rowNumber = 1; rowNumber <= Math.min(obtentionSheet.rowCount, 10000); rowNumber += 1) {
      const row = rowValues(obtentionSheet, rowNumber, 60);
      const code = obtentionCodeIndex >= 0 ? text(row[obtentionCodeIndex]) : '';
      if (!code || normalize(code) === 'codigo item') continue;
      const status = obtentionStatusIndex >= 0 ? text(row[obtentionStatusIndex]) : '';
      if (['fechado', 'encerrado', 'cancelado'].includes(normalize(status))) continue;
      const planned = obtentionDateIndex >= 0 ? row[obtentionDateIndex] : null;
      const plannedDate = dateIso(planned);
      const quantity = obtentionQtyIndex >= 0 ? compact(number(row[obtentionQtyIndex])) : 0;
      if (quantity <= 0 || !plannedDate) continue;
      if (!obtentionByCode.has(code)) obtentionByCode.set(code, []);
      obtentionByCode.get(code).push({
        request: obtentionRequestIndex >= 0 ? text(row[obtentionRequestIndex]) : '',
        quantity,
        plannedDate,
        status,
        purchaseOrder: obtentionOrderIndex >= 0 ? text(row[obtentionOrderIndex]) : ''
      });
    }

    const items = [];
    const seen = new Set();
    const analysts = new Set();
    const families = new Set();
    const obtentionTypes = new Set();
    for (let rowNumber = 1; rowNumber <= Math.min(programSheet.rowCount, 30000); rowNumber += 1) {
      const row = rowValues(programSheet, rowNumber, 60);
      const code = codeIndex >= 0 ? text(row[codeIndex]) : '';
      if (!code || normalize(code) === 'codigo item' || code.startsWith('=')) continue;
      const desc = descriptionIndex >= 0 ? text(row[descriptionIndex]) : (stock.get(code)?.description || '');
      let analyst = analystIndex >= 0 ? text(row[analystIndex]) : '';
      if (['analista', 'responsavel'].includes(normalize(analyst))) analyst = '';
      const family = familyIndex >= 0 ? text(row[familyIndex]) : '';
      const obtentionType = obtentionTypeIndex >= 0 ? text(row[obtentionTypeIndex]) : '';
      const orders = Object.fromEntries(orderColumns.filter(([index]) => index < row.length).map(([index, label]) => [label, compact(number(row[index]))]));
      const demands = Object.fromEntries(demandColumns.filter(([index]) => index < row.length).map(([index, label]) => [label, compact(number(row[index]))]));
      const colocarSC = Object.fromEntries(scColumns.filter(([index, label]) => label && index < row.length).map(([index, label]) => [label, compact(number(row[index]))]));
      const stockAmount = stockIndex >= 0 ? compact(number(row[stockIndex])) : (stock.get(code)?.stock || 0);
      const item = {
        code,
        description: desc,
        analyst,
        family,
        obtentionType,
        unit: stock.get(code)?.unit || 'UN',
        stock: stockAmount,
        stockMax: stockMaxIndex >= 0 ? compact(number(row[stockMaxIndex])) : 0,
        stockValue: stockValueIndex >= 0 ? compact(number(row[stockValueIndex])) : 0,
        safety: safetyIndex >= 0 ? compact(number(row[safetyIndex])) : (safety.get(code) || 0),
        orders,
        demands,
        colocarSC,
        obtention: obtentionByCode.get(code) || []
      };
      if (!seen.has(code)) { items.push(item); seen.add(code); }
      if (analyst) analysts.add(analyst);
      if (family) families.add(family);
      if (obtentionType) obtentionTypes.add(obtentionType);
    }

    onProgress('A converter as estruturas dos modelos…');
    await new Promise(resolve => global.setTimeout(resolve, 0));
    const models = {};
    for (const modelName of MODEL_SHEETS) {
      const sheet = workbook.getWorksheet(modelName);
      if (!sheet) continue;
      const maxRow = Math.min(sheet.rowCount, 6000);
      const maxColumn = Math.min(sheet.columnCount, 12);
      if (!maxRow || !maxColumn) continue;
      const modelHeader = rowValues(sheet, 1, maxColumn).map(normalize);
      const modelCodeIndex = modelHeader.findIndex(value => ['codigo', 'codigo item'].includes(value));
      const codeColumn = modelCodeIndex >= 0 ? modelCodeIndex : 1;
      const descriptionColumn = modelHeader.findIndex(value => value.startsWith('descricao'));
      const descColumn = descriptionColumn >= 0 ? descriptionColumn : codeColumn + 1;
      const quantityColumn = modelHeader.findIndex(value => value.startsWith('quantidade'));
      const qtyColumn = quantityColumn >= 0 ? quantityColumn : codeColumn + 2;
      const stockColumn = modelHeader.findIndex(value => value.includes('estoque'));
      const demandIndexes = modelHeader.map((value, index) => ({ value, index }))
        .filter(({ value, index }) => (value.includes('mês') || value.includes('mes ') || value.startsWith('demanda') || value.startsWith('pedido mês')) && index !== qtyColumn)
        .map(({ index }) => index);
      const modelItems = [];
      const modelCodes = new Set();
      for (let rowNumber = 2; rowNumber <= maxRow; rowNumber += 1) {
        const row = rowValues(sheet, rowNumber, maxColumn);
        const code = text(row[codeColumn]);
        if (!code || ['codigo', 'codigo item'].includes(normalize(code)) || code.startsWith('=') || modelCodes.has(code)) continue;
        modelItems.push({
          code,
          description: descColumn < row.length ? text(row[descColumn]) : '',
          quantity: qtyColumn < row.length ? compact(number(row[qtyColumn])) : 0,
          stock: stockColumn >= 0 && stockColumn < row.length ? compact(number(row[stockColumn])) : 0,
          demand: compact(demandIndexes.reduce((sum, index) => sum + (index < row.length ? number(row[index]) : 0), 0))
        });
        modelCodes.add(code);
      }
      if (modelItems.length) models[modelName] = modelItems;
    }

    const itemByDescription = new Map();
    for (const item of items) if (item.description) itemByDescription.set(descriptionKey(item.description), item);
    const referenceByDescription = new Map();
    for (const [modelName, modelRows] of Object.entries(models)) {
      if (modelName === '13ldi-46kv') continue;
      for (const component of modelRows) {
        if (codeLike(component.code) && component.description) {
          const key = descriptionKey(component.description);
          if (!referenceByDescription.has(key)) referenceByDescription.set(key, component.code);
        }
      }
    }
    const known13ldi = {
      'CESTA AEREA SKYRITZ 13 LDI 46 KV': '03.06.01.0000000026',
      'FIBRA BRACO SUPERIOR ISOLADO SKYRITZ 13': '02.01.03.0000082542',
      'TEE FEMEA CENTRAL M10': '01.01.01.0000000466',
      'KIT DE ADESIVOS POLICARBONATO SKYCITY 13 LDI': '02.02.03.0000000008'
    };
    for (const [modelName, modelRows] of Object.entries(models)) {
      const malformed = modelName === '13ldi-46kv' && modelRows.some(component => text(component.code).toLowerCase() === 'descrição');
      models[modelName] = modelRows.flatMap(component => {
        if (malformed && text(component.code).toLowerCase() === 'descrição') return [];
        let current = component;
        let rawDescription = text(component.code);
        if (malformed) current = { ...component, description: rawDescription, _shifted_quantity: component.description };
        if (malformed || (!codeLike(current.code) && current.code && number(current.description) > 0 && number(current.quantity) === 0)) {
          const key = descriptionKey(rawDescription);
          const catalogItem = itemByDescription.get(key);
          let code = catalogItem?.code || referenceByDescription.get(key) || '';
          if (!code && modelName === '13ldi-46kv') {
            const upper = normalize(rawDescription).toUpperCase();
            const known = Object.entries(known13ldi).find(([fragment]) => upper.includes(normalize(fragment).toUpperCase()));
            if (known) code = known[1];
          }
          if (code) {
            const catalog = items.find(candidate => candidate.code === code);
            current = {
              ...current,
              code,
              description: catalog?.description || rawDescription,
              quantity: compact(number(current._shifted_quantity !== undefined ? current._shifted_quantity : current.description)),
              stock: catalog ? catalog.stock : current.stock
            };
          }
        }
        return [current];
      });
    }

    const today = new Date();
    const generatedAt = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    let openRequests = 0;
    let openQuantity = 0;
    for (let rowNumber = 1; rowNumber <= Math.min(obtentionSheet.rowCount, 10000); rowNumber += 1) {
      const row = rowValues(obtentionSheet, rowNumber, 60);
      if (row.length > 5 && text(row[0]) && text(row[0]) !== 'Nro. Solicitação' && !['fechado', 'encerrado', 'cancelado'].includes(normalize(row[5]))) {
        openRequests += 1;
        openQuantity += number(row.length > 10 ? row[10] : 0);
      }
    }

    const payload = {
      sourceFile: fileName,
      generatedAt,
      items,
      models,
      analysts: [...analysts].sort(),
      families: [...families].sort(),
      obtentionTypes: [...obtentionTypes].sort(),
      months,
      demandMonths,
      openRequests,
      openQuantity: compact(openQuantity),
      meta: {
        sheets: workbook.worksheets.map(sheet => sheet.name),
        requiredSheets: REQUIRED_SHEETS,
        limits: { programacaoRows: 30000, modelRows: 6000 }
      }
    };
    onProgress('A validar a Explosão…');
    if (!payload.items.length || !Object.keys(payload.models).length) throw new Error('O Excel não gerou materiais e modelos válidos para a Explosão.');
    return payload;
  }

  global.convertExplosionWorkbook = convertExplosionWorkbook;
  if (typeof module !== 'undefined' && module.exports) module.exports = { convertExplosionWorkbook };
})(typeof window !== 'undefined' ? window : globalThis);
