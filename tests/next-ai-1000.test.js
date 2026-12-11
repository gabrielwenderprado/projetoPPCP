'use strict';

const assert = require('node:assert/strict');
require('../assets/assistant-question-bank.js');
const chat = require('../assets/assistant-chat.js');

const bank = global.PCPAssistantQuestionBank;
const context = {
  today: new Date(2026, 11, 10, 12),
  analysts: ['GABRIEL WENDER DO PRADO'],
  items: [
    { code: 'MAT-1', description: 'Parafuso sextavado', family: 'Fixação', analyst: 'GABRIEL WENDER DO PRADO', obtentionType: 'Comprado', stock: 0, safety: 2, demands: { 'DEM 12/2026': 8 }, orders: {} },
    { code: 'MAT-2', description: 'Chapa crítica', family: 'Chapas', analyst: 'ANA', obtentionType: 'Comprado', stock: 2, safety: 0, demands: { 'DEM 12/2026': 8 }, orders: {} },
    { code: 'MAT-3', description: 'Parafuso com pedido', family: 'Fixação', analyst: 'BRUNO', obtentionType: 'Comprado', stock: 10, safety: 0, demands: { 'DEM 12/2026': 3 }, orders: { 'PED 12/2026': 2 } }
  ],
  totalDemand: item => Object.values(item.demands || {}).reduce((sum, value) => sum + Number(value || 0), 0),
  hasOpenOrder: item => Object.values(item.orders || {}).some(value => Number(value || 0) > 0),
  getOverdueOrders: item => Object.entries(item.orders || {}).filter(([month, value]) => Number(value || 0) > 0 && month === 'PED 11/2026'),
  isPurchased: item => /^comprado/i.test(item.obtentionType),
  configuredMinimum: item => Number(item.safety || 0),
  suggestedPurchase: (item, demand) => Math.max(0, demand + Number(item.safety || 0) - Number(item.stock || 0)),
  risk: (item, demand) => [Number(item.stock || 0) <= 0 || Number(item.stock || 0) < demand ? 'Crítico' : 'Regular', 'red']
};

const prefixes = ['', 'Pode ', 'Por favor, ', 'Tem como ', 'Consegue ', 'Me mostre ', 'Gostaria de ver ', 'Preciso que liste ', 'Quero saber '];
const suffixes = ['', ' por favor', ' para mim', ' para Compras', ' no sistema', ' na base atual', ' em detalhes', ' agora'];
const cases = [text => text, text => text.toLowerCase(), text => text.toUpperCase(), text => `${text}.`];
const patterns = [
  ['itens críticos sem pedido', 'critical_without_orders'],
  ['materiais com demanda e sem pedido', 'demand_without_orders'],
  ['materiais críticos', 'critical_items'],
  ['materiais em atenção', 'attention_items'],
  ['materiais sem estoque', 'material_query'],
  ['parafusos com demanda', 'material_query'],
  ['itens em atraso que têm demanda', 'overdue'],
  ['itens do analista Gabriel com demanda e sem pedido', 'demand_without_orders'],
  ['o que vai faltar na semana 50', 'weekly_shortage'],
  ['componentes da estrutura 10S', 'model_structure_missing']
];

let executed = 0;
for (const [phrase, expectedIntent] of patterns) {
  for (const prefix of prefixes) {
    for (const suffix of suffixes) {
      for (const format of cases) {
        const question = format(`${prefix}${phrase}${suffix}`);
        const parsed = chat.parseQuestion(question, context);
        if (expectedIntent === 'model_structure_missing') {
          assert.equal(parsed.intent, 'model_structure_missing', question);
        } else {
          assert.equal(parsed.intent, expectedIntent, question);
        }
        chat.evaluate(question, context);
        executed += 1;
      }
    }
  }
}

const registeredPatterns = Object.values(bank.synonyms).reduce((total, list) => total + list.length, 0);
assert.ok(executed >= 1_000, `A bateria deve executar pelo menos 1.000 perguntas; executou ${executed}.`);
assert.ok(registeredPatterns >= 1_000, `O banco expandido deve conter pelo menos 1.000 padrões; contém ${registeredPatterns}.`);
console.log(JSON.stringify({ status: 'PASS', executed, registeredPatterns }, null, 2));
