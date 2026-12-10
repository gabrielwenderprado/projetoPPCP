(function installAssistantQuestionBank(global) {
  'use strict';

  global.PCPAssistantQuestionBank = Object.freeze({
    responseDelayMs: 5000,
    preparingMessage: 'Claro, já vou preparar a lista. Isso deve levar cerca de 5 segundos.',
    synonyms: Object.freeze({
      help: ['como funciona', 'o que voce consegue responder', 'quais perguntas reconhece', 'exemplos de perguntas'],
      allMaterials: ['todos os materiais', 'todos os itens', 'lista completa', 'listar tudo', 'lista geral', 'base completa', 'todos os produtos'],
      shortage: ['falta', 'faltas', 'faltante', 'faltantes', 'faltando', 'vai faltar', 'vao faltar', 'em ruptura', 'insuficiente', 'insuficiencia', 'falta prevista', 'itens em falta', 'saldo negativo', 'abaixo da necessidade'],
      overdue: ['atraso', 'atrasado', 'atrasada', 'atrasados', 'atrasadas', 'em atraso', 'atrasou', 'vencido', 'vencida', 'vencidos', 'vencidas', 'fora do prazo', 'prazo vencido', 'follow up', 'followup'],
      noOrder: ['sem pedido', 'sem pedidos', 'nao tem pedido', 'nao tem pedidos', 'nao ha pedido', 'nao ha pedidos', 'nao possui pedido', 'nao possui pedidos', 'nao possuem pedido', 'nao possuem pedidos', 'nao existe pedido', 'nenhum pedido', 'sem ordem de compra', 'sem oc', 'sem compra', 'sem compras', 'nao tem compra'],
      withOrder: ['com pedido', 'com pedidos', 'pedido aberto', 'pedidos abertos', 'tem pedido', 'tem pedidos', 'possui pedido', 'possui pedidos', 'possuem pedido', 'possuem pedidos', 'com ordem de compra', 'com oc', 'com compra', 'com compras', 'pedido registrado', 'pedido existente'],
      demand: ['demanda', 'consumo', 'consumos', 'necessidade', 'necessario', 'necessaria', 'necessarios', 'necessarias', 'uso planejado', 'tem demanda', 'tenham demanda', 'precisa', 'precisam', 'que usam', 'com necessidade'],
      noDemand: ['sem demanda', 'sem consumo', 'nao tem demanda', 'nao possui demanda', 'nao possuem demanda', 'sem necessidade', 'nao consome'],
      critical: ['critico', 'criticos', 'critica', 'criticas', 'risco critico', 'em risco', 'risco de falta'],
      belowMinimum: ['abaixo do minimo', 'abaixo do estoque minimo', 'menor que o minimo', 'menor que o estoque minimo', 'abaixo do estoque de seguranca', 'estoque baixo', 'estoque abaixo do minimo', 'quantidade inferior ao minimo', 'inferior ao estoque minimo'],
      inStock: ['com estoque', 'tem estoque', 'possui estoque', 'estoque positivo', 'estoque disponivel', 'com saldo disponivel'],
      outOfStock: ['sem estoque', 'estoque zerado', 'estoque zero', 'sem saldo', 'saldo zerado', 'estoque igual a zero'],
      purchased: ['comprado', 'comprados', 'comprada', 'compradas', 'item de compra', 'itens de compra'],
      manufactured: ['fabricado', 'fabricados', 'fabricada', 'fabricadas', 'manufaturado', 'manufaturados', 'producao interna']
    }),
    stopWords: [
      'me', 'traga', 'traz', 'liste', 'listar', 'lista', 'mostre', 'mostra', 'quero', 'quais', 'qual', 'quero ver',
      'os', 'as', 'o', 'a', 'um', 'uma', 'uns', 'umas', 'de', 'do', 'da', 'dos', 'das', 'com', 'sem', 'que', 'tem',
      'tenham', 'tenha', 'estao', 'esta', 'está', 'para', 'pra', 'pro', 'por', 'favor', 'somente', 'apenas', 'todos',
      'todas', 'todo', 'toda', 'item', 'itens', 'material', 'materiais', 'produto', 'produtos', 'analista', 'responsavel',
      'carteira', 'demanda', 'consumo', 'necessidade', 'precisa', 'precisam', 'pedido', 'pedidos', 'compra', 'compras',
      'atraso', 'atrasado', 'atrasada', 'atrasados', 'atrasadas', 'vencido', 'vencida', 'vencidos', 'vencidas', 'prazo',
      'semana', 'semanas', 'falta', 'faltas', 'faltando', 'critico', 'criticos', 'critica', 'criticas', 'estoque', 'minimo',
      'seguranca', 'comprado', 'comprados', 'comprada', 'compradas', 'fabricado', 'fabricados', 'fabricada', 'fabricadas',
      'excel', 'planilha', 'sistema', 'dashboard', 'gabriel', 'bruno', 'kelen', 'pedro'
    ],
    examples: Object.freeze([
      { label: 'Gabriel com demanda e sem pedido', question: 'Traga os itens do analista Gabriel que têm demanda e estão sem pedido' },
      { label: 'Parafusos com demanda', question: 'Quero somente os parafusos com demanda' },
      { label: 'Atrasados com demanda', question: 'Liste os itens em atraso que têm demanda para Compras' },
      { label: 'Faltas da semana', question: 'O que vai faltar na semana 50?' },
      { label: 'Críticos sem pedido', question: 'Liste os itens críticos sem pedido' },
      { label: 'Estoque abaixo do mínimo', question: 'Quais materiais estão abaixo do estoque mínimo?' },
      { label: 'Estoque zerado', question: 'Quais materiais estão sem estoque?' }
    ])
  });
})(typeof window !== 'undefined' ? window : globalThis);
