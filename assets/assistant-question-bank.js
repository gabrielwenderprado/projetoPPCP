(function installAssistantQuestionBank(global) {
  'use strict';

  const tabs = [
    { key: 'productionMap', label: 'Mapa produtivo', aliases: ['mapa produtivo', 'mapa de produção', 'programação produtiva'], description: 'Consulta EN, pedido de venda, cliente, modelo, data/semanas, status e etapas. Ao abrir uma EN, mostra componentes comprados em falta considerando o encadeamento dos carros.', sources: 'Mapa Produtivo + Plano Anual + estruturas e estoque da Explosão.', examples: ['Qual a programação da EN 123?', 'O que falta para a EN 123?'] },
    { key: 'overview', label: 'Visão geral', aliases: ['visão geral', 'visao geral', 'painel inicial', 'resumo geral'], description: 'Apresenta os indicadores gerais de estoque, risco, pedidos e planejamento mensal disponíveis no dashboard.', sources: 'Explosão + Plano Mês.', examples: ['Quais materiais estão críticos?', 'Como está o estoque?'] },
    { key: 'criticalItems', label: 'Itens críticos semanais', aliases: ['itens críticos semanais', 'itens criticos semanais', 'críticos semanais', 'faltas semanais', 'relatório semanal de críticos'], description: 'Lista faltas projetadas de materiais comprados por EN e semana de produção; permite preencher informações manuais e exportar a semana para Excel.', sources: 'Mapa Produtivo + datas do Plano Anual + estruturas e pedidos da Explosão.', examples: ['Itens críticos da semana 53', 'Quantas ENs têm itens críticos na semana 53?'] },
    { key: 'assistantChat', label: 'NEXT AI', aliases: ['next ai', 'chat', 'assistente'], description: 'Consulta local por linguagem natural. Filtra materiais, riscos, pedidos, analistas, Kanban, semanas e estruturas sem enviar perguntas a uma API externa.', sources: 'Dados locais carregados nas demais telas.', examples: ['Itens críticos do Kanban', 'Componentes da estrutura 10S'] },
    { key: 'stock', label: 'Estoque', aliases: ['estoque', 'materiais do estoque', 'aba estoque'], description: 'Exibe materiais, estoque, demanda calculada por modelo/mês, pedidos, risco, analista e tipo de obtenção; permite localizar materiais e abrir detalhes.', sources: 'Explosão + cálculo de demanda do Plano Mês.', examples: ['Parafusos com demanda', 'Itens do analista Gabriel sem pedido'] },
    { key: 'kanban', label: 'Kanban', aliases: ['kanban', 'kanbam', 'kanban geral', 'kanbam geral', 'kanban de materiais'], description: 'Acompanha o catálogo Kanban por código/categoria e mostra estoque, mínimo, pedidos em aberto, criticidade e itens abaixo do mínimo. A consulta de críticos usa o mesmo cálculo e o mesmo catálogo desta tela.', sources: 'Catálogo local do Kanban associado ao estoque, demanda e pedidos da Explosão.', examples: ['Itens críticos do Kanban', 'Itens em atenção do Kanbam sem pedido', 'O que está abaixo do mínimo no Kanban'] },
    { key: 'pins', label: 'Pinos por modelo', aliases: ['pinos', 'pinos por modelo', 'aba pinos'], description: 'Consulta a necessidade de pinos por modelo, estoque e pedidos, com projeção semanal conforme os dados carregados.', sources: 'Aba Pinos/PinosAnual da Explosão, estoque e programação anual.', examples: ['Quais pinos são usados no 10S?', 'Qual a falta de pinos do 15LDDI?'] },
    { key: 'modelNiguri', label: 'NIGURI dos modelos', aliases: ['niguri', 'niguri dos modelos', 'niguiri', 'niguiri dos modelos'], description: 'Projeta o saldo e as necessidades semanais das estruturas de modelos, considerando a programação e os recebimentos cadastrados.', sources: 'Estruturas da Explosão + Plano Anual + pedidos/estoque.', examples: ['Como funciona o NIGURI?', 'Quais componentes usa a estrutura 10S?'] },
    { key: 'cylinders', label: 'Cilindros por modelo', aliases: ['cilindros', 'cilindro por modelo', 'cilindros por modelo', 'aba cilindros'], description: 'Simula a necessidade de cilindros por modelo e quantidade de máquinas, comparando com estoque e pedidos.', sources: 'Aba Cilindros da Explosão + estoque e pedidos.', examples: ['Quais cilindros são usados no modelo 10S?'] },
    { key: 'cabins', label: 'Cabines por modelo', aliases: ['cabines', 'cabine', 'cabines por modelo', 'aba cabines'], description: 'Simula componentes de cabine por configuração e quantidade de máquinas, com estoque, pedidos e saldo.', sources: 'Aba Cabines da Explosão + estoque e pedidos.', examples: ['Quais itens entram na cabine 4 lugares?'] },
    { key: 'sheetMetal', label: 'Chaparias', aliases: ['chaparias', 'chaparia', 'aba chaparias'], description: 'Consulta chaparias por estrutura, estoque, necessidade, saldo e situação de compra.', sources: 'Aba Chaparias da Explosão + estoque e pedidos.', examples: ['Como estão as chaparias?', 'Quais chaparias faltam?'] },
    { key: 'calfer', label: 'Estoque Calfer', aliases: ['calfer', 'estoque calfer', 'aba calfer'], description: 'Compara componentes enviados e disponíveis na Calfer por modelo, calcula capacidade de máquinas e componentes insuficientes.', sources: 'Aba Calfer e saldos informados na Explosão.', examples: ['O que falta na Calfer?', 'Quantas máquinas o estoque Calfer atende?'] },
    { key: 'simulation', label: 'Simulação', aliases: ['simulação', 'simulacao', 'simular produção', 'simulador'], description: 'Calcula necessidade de componentes para modelos e quantidades selecionadas em um período definido.', sources: 'Estruturas da Explosão + estoque, mínimos e pedidos.', examples: ['Como simular necessidade de um modelo?'] },
    { key: 'history', label: 'Evolução do estoque', aliases: ['evolução do estoque', 'evolucao do estoque', 'histórico de estoque', 'historico de estoque'], description: 'Mostra o histórico disponível de valor total e quantidade de materiais ao longo das atualizações registradas.', sources: 'Histórico local do estoque.', examples: ['Qual foi a evolução do estoque?'] },
    { key: 'consumables', label: 'Consumíveis', aliases: ['consumíveis', 'consumiveis', 'aba consumíveis'], description: 'Acompanha estoque, mínimos/máximos, sugestão e pedidos dos materiais consumíveis.', sources: 'Base específica de Consumíveis.', examples: ['Quais consumíveis preciso comprar?', 'Quais consumíveis estão abaixo do mínimo?'] },
    { key: 'purchaseProcess', label: 'Processo de compra', aliases: ['processo de compra', 'lista de compra', 'compras selecionadas'], description: 'Reúne itens adicionados pelo usuário, mantém a seleção local do navegador e permite exportar a lista.', sources: 'Seleções locais feitas nas telas do dashboard.', examples: ['Como exportar o processo de compra?'] },
    { key: 'excess', label: 'Pedidos em excesso', aliases: ['pedidos em excesso', 'excesso de pedidos', 'pedido acima da demanda'], description: 'Compara, mês a mês, quantidades PED com a demanda DEM correspondente e destaca excedentes.', sources: 'Pedidos e demanda da Explosão/Plano Mês.', examples: ['Quais pedidos estão acima da demanda?'] },
    { key: 'followup', label: 'Follow-up', aliases: ['follow-up', 'follow up', 'acompanhamento', 'pedidos vencidos'], description: 'Lista pedidos positivos em mês anterior ao atual que precisam de acompanhamento.', sources: 'Pedidos mensais da Explosão.', examples: ['Quais pedidos estão atrasados?'] }
  ];

  global.PCPAssistantQuestionBank = Object.freeze({
    responseDelayMs: 5000,
    preparingMessage: 'Claro, já vou preparar a lista. Isso deve levar cerca de 5 segundos.',
    tabs: Object.freeze(tabs.map(tab => Object.freeze({ ...tab, aliases: Object.freeze(tab.aliases), examples: Object.freeze(tab.examples) }))),
    synonyms: Object.freeze({
      help: ['como funciona', 'o que voce consegue responder', 'quais perguntas reconhece', 'exemplos de perguntas', 'o que posso perguntar'],
      allTabs: ['todas as abas', 'quais abas', 'abas do sistema', 'telas do sistema', 'todas as telas', 'areas do sistema', 'estrutura do sistema', 'o que tem em cada aba'],
      tabInfo: ['o que tem na aba', 'o que tem dentro da aba', 'conteudo da aba', 'conteudo da tela', 'como funciona a aba', 'como funciona a tela', 'me explique a aba', 'me explica a aba', 'informacoes da aba', 'quais dados tem na aba', 'o que mostra a aba'],
      structure: ['estrutura', 'estruturas', 'estrutura do modelo', 'componentes do modelo', 'itens do modelo', 'materiais do modelo', 'explosao do modelo', 'composicao do modelo', 'pecas do modelo', 'quais componentes usa', 'quais itens usa'],
      allMaterials: ['todos os materiais', 'todos os itens', 'lista completa', 'listar tudo', 'lista geral', 'base completa', 'todos os produtos'],
      shortage: ['falta', 'faltas', 'faltante', 'faltantes', 'faltando', 'vai faltar', 'vao faltar', 'em ruptura', 'insuficiente', 'insuficiencia', 'falta prevista', 'itens em falta', 'saldo negativo', 'abaixo da necessidade', 'risco de falta', 'risco de ruptura', 'desabastecimento', 'desabastecido', 'sem cobertura', 'descoberto', 'pode faltar', 'podem faltar', 'parar a fabrica', 'parada de producao', 'parada de produção', 'comprometer a producao', 'comprometer a produção', 'impactar a producao', 'impactar a produção', 'impacto na producao', 'impacto na produção', 'gargalo', 'gargalos', 'repor', 'reposicao', 'reposição', 'regularizar', 'regularização'],
      overdue: ['atraso', 'atrasado', 'atrasada', 'atrasados', 'atrasadas', 'em atraso', 'atrasou', 'vencido', 'vencida', 'vencidos', 'vencidas', 'fora do prazo', 'prazo vencido', 'follow up', 'followup'],
      noOrder: ['sem pedido', 'sem pedidos', 'sem mais pedido', 'sem mais pedidos', 'sem pedido em aberto', 'nao tem pedido', 'nao tem pedidos', 'nao tem mais pedido', 'nao tem mais pedidos', 'nao ha pedido', 'nao ha pedidos', 'nao possui pedido', 'nao possui pedidos', 'nao possui mais pedido', 'nao possui mais pedidos', 'nao possuem pedido', 'nao possuem pedidos', 'nao existe pedido', 'nenhum pedido', 'sem ordem de compra', 'sem oc', 'sem compra', 'sem compras', 'nao tem compra'],
      withOrder: ['com pedido', 'com pedidos', 'pedido aberto', 'pedidos abertos', 'tem pedido', 'tem pedidos', 'possui pedido', 'possui pedidos', 'possuem pedido', 'possuem pedidos', 'com ordem de compra', 'com oc', 'com compra', 'com compras', 'pedido registrado', 'pedido existente'],
      demand: ['demanda', 'consumo', 'consumos', 'necessidade', 'necessario', 'necessaria', 'necessarios', 'necessarias', 'uso planejado', 'tem demanda', 'tenham demanda', 'precisa', 'precisam', 'que usam', 'com necessidade'],
      noDemand: ['sem demanda', 'sem consumo', 'nao tem demanda', 'nao possui demanda', 'nao possuem demanda', 'sem necessidade', 'nao consome'],
      critical: ['critico', 'criticos', 'critica', 'criticas', 'risco critico', 'em risco', 'risco de falta', 'maior risco', 'risco elevado', 'alto risco', 'preocupante', 'preocupantes', 'risco de parada'],
      attention: ['em atencao', 'em alerta', 'itens em atencao', 'materiais em atencao', 'estado de atencao', 'sob atencao'],
      newCritical: ['novos itens criticos', 'novos materiais criticos', 'novos materiais em critica', 'itens novos na critica', 'materiais novos na critica', 'materiais que entraram na critica', 'itens que entraram na critica', 'entraram na critica', 'entrou na critica', 'novos itens na critica', 'novas entradas na critica', 'novos criticos', 'novas criticidades'],
      belowMinimum: ['abaixo do minimo', 'abaixo do estoque minimo', 'menor que o minimo', 'menor que o estoque minimo', 'abaixo do estoque de seguranca', 'estoque baixo', 'estoque abaixo do minimo', 'quantidade inferior ao minimo', 'inferior ao estoque minimo', 'proximo do minimo', 'próximo do mínimo', 'saldo baixo', 'estoque insuficiente', 'estoque reduzido'],
      aboveMaximum: ['acima do maximo', 'acima do estoque maximo', 'maior que o maximo', 'maior que o estoque maximo', 'estoque elevado', 'estoque alto', 'estoque parado', 'excesso de estoque', 'estoque excedente', 'saldo alto', 'possui estoque sobrando'],
      sufficientStock: ['estoque suficiente', 'saldo suficiente', 'atende a demanda', 'atende à demanda', 'cobre a demanda', 'cobertura de estoque', 'com cobertura', 'estoque para atender', 'estoque para mais de', 'sem falta hoje'],
      needsPurchase: ['precisa de compra', 'precisam de compra', 'necessidade de compra', 'necessidade de reposicao', 'necessidade de reposição', 'precisa comprar', 'precisam comprar', 'compra urgente', 'comprar urgente', 'pendente de compra', 'pendentes de compra', 'acao do comprador', 'ação do comprador'],
      impactProduction: ['impacta a producao', 'impacta a produção', 'impactar a producao', 'impactar a produção', 'compromete a producao', 'compromete a produção', 'comprometer a producao', 'comprometer a produção', 'comprometer a programação', 'comprometer a programacao', 'não comprometer a produção', 'nao comprometer a producao', 'não comprometa a produção', 'nao comprometa a producao', 'sem comprometer a produção', 'sem comprometer a producao', 'pode parar a fabrica', 'pode parar a fábrica', 'parar a montagem', 'atrasar a montagem', 'risco de producao', 'risco de produção', 'gargalo de producao', 'gargalo de produção'],
      comparison: ['compare', 'comparar', 'comparação', 'comparacao', 'diferença', 'diferenca', 'maior demanda', 'maior risco', 'maior necessidade', 'ranking', 'ordene', 'ordenar', 'top', 'mais críticos', 'mais criticos'],
      summary: ['resumo da carteira', 'resuma a carteira', 'analise a carteira', 'analisa a carteira', 'analise minha carteira', 'analisa minha carteira', 'minha carteira', 'visao da carteira', 'visão da carteira', 'panorama da carteira'],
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
      'excel', 'planilha', 'sistema', 'dashboard', 'gabriel', 'bruno', 'kelen', 'pedro', 'kanban', 'kanbam', 'aba', 'abas', 'tela', 'telas',
      'estrutura', 'estruturas', 'modelo', 'modelos', 'componente', 'componentes'
    ],
    examples: Object.freeze([
      { label: 'Gabriel com demanda e sem pedido', question: 'Traga os itens do analista Gabriel que têm demanda e estão sem pedido' },
      { label: 'Parafusos com demanda', question: 'Quero somente os parafusos com demanda' },
      { label: 'Atrasados com demanda', question: 'Liste os itens em atraso que têm demanda para Compras' },
      { label: 'Faltas da semana', question: 'O que vai faltar na semana 50?' },
      { label: 'Críticos da semana', question: 'Traga os itens críticos da semana 50' },
      { label: 'Críticos do Kanban', question: 'Me traga os itens críticos que estão no Kanban' },
      { label: 'Estrutura de um modelo', question: 'Quais materiais fazem parte da estrutura 10S?' },
      { label: 'Conhecer as telas', question: 'Quais são as abas do sistema e o que tem em cada uma?' },
      { label: 'Novos na crítica', question: 'Quais materiais novos entraram na crítica na semana 50?' },
      { label: 'Em atenção sem demanda', question: 'Itens em atenção que não têm demanda' },
      { label: 'Em atenção sem pedido', question: 'Itens em atenção que não têm mais pedido' },
      { label: 'Críticos sem pedido', question: 'Liste os itens críticos sem pedido' },
      { label: 'Estoque abaixo do mínimo', question: 'Quais materiais estão abaixo do estoque mínimo?' },
      { label: 'Estoque zerado', question: 'Quais materiais estão sem estoque?' },
      { label: 'Risco de produção', question: 'Quais materiais podem comprometer a produção na semana 50?' },
      { label: 'Compra urgente', question: 'Quais itens precisam de compra para evitar ruptura?' },
      { label: 'Cobertura insuficiente', question: 'Quais materiais não possuem cobertura para a programação?' },
      { label: 'Pedidos para cobrar', question: 'Quais pedidos estão atrasados e precisam de cobrança?' },
      { label: 'Resumo da carteira', question: 'Faça um resumo da carteira do Gabriel' },
      { label: 'Mais urgentes', question: 'Ordene os materiais pela maior urgência' }
    ])
  });

  // Gera combinações naturais a partir das intenções base, mantendo tudo local,
  // determinístico e auditável. Isto amplia o vocabulário sem depender de API.
  const bank = global.PCPAssistantQuestionBank;
  const conversationalPrefixes = [
    'pode', 'podes', 'consegue', 'conseguem', 'tem como', 'será que consegue',
    'por favor', 'preciso que mostre', 'gostaria de ver', 'quero saber',
    'me ajude a encontrar', 'me informe', 'me diga', 'me mostre', 'me traga'
  ];
  const conversationalSuffixes = [
    'por favor', 'para mim', 'para compras', 'para a produção', 'no sistema',
    'na base atual', 'com os dados atuais', 'em detalhes', 'agora'
  ];
  Object.values(bank.synonyms || {}).forEach(list => {
    if (!Array.isArray(list)) return;
    const originals = [...list];
    const expanded = new Set(list);
    originals.forEach(phrase => {
      conversationalPrefixes.forEach(prefix => expanded.add(`${prefix} ${phrase}`));
      conversationalSuffixes.forEach(suffix => expanded.add(`${phrase} ${suffix}`));
      conversationalPrefixes.forEach(prefix => conversationalSuffixes.forEach(suffix => expanded.add(`${prefix} ${phrase} ${suffix}`)));
    });
    Object.defineProperty(list, 'basePhrases', { value: originals, enumerable: false, configurable: false });
    list.splice(0, list.length, ...expanded);
  });
  const extraNaturalTerms = {
    demand: ['tem consumo', 'gera consumo', 'possui consumo', 'tem utilização', 'tem utilizacao', 'entra no plano', 'está planejado', 'esta planejado', 'vai ser usado', 'será usado', 'necessidade de produção', 'consumo previsto', 'quantidade necessária'],
    noOrder: ['não foi comprado', 'nao foi comprado', 'ainda não comprei', 'ainda nao comprei', 'sem solicitação', 'sem solicitacao', 'sem requisição', 'sem requisicao', 'não tem oc aberta', 'nao tem oc aberta', 'compra inexistente', 'não comprado', 'nao comprado'],
    withOrder: ['com oc aberta', 'ordem aberta', 'pedido em aberto', 'pedido parcialmente recebido', 'compra já feita', 'compra ja feita'],
    overdue: ['pedido antigo', 'pedido pendente', 'pedido vencido', 'compra atrasada', 'compras atrasadas', 'está pendente', 'esta pendente', 'fora da data', 'entrega não recebida', 'entrega nao recebida', 'precisa cobrar fornecedor'],
    critical: ['faltando no estoque', 'falta de material', 'risco alto', 'risco vermelho', 'precisa comprar urgente', 'urgente para compras', 'pode comprometer a programação', 'pode comprometer a programacao', 'pode impedir a fabricação', 'pode impedir a fabricacao'],
    attention: ['precisa acompanhar', 'em acompanhamento', 'com acompanhamento', 'risco amarelo', 'atenção de compras', 'atencao de compras', 'monitorar recebimento'],
    belowMinimum: ['abaixo da segurança', 'abaixo da seguranca', 'não atinge o mínimo', 'nao atinge o minimo', 'saldo menor que segurança', 'saldo menor que seguranca', 'próximo do limite mínimo', 'proximo do limite minimo'],
    needsPurchase: ['evitar ruptura', 'evitar falta', 'ação do comprador', 'acao do comprador', 'precisa de reposição', 'precisa de reposicao', 'antecipar compra', 'antecipação de entrega', 'antecipacao de entrega']
  };
  Object.entries(extraNaturalTerms).forEach(([key, values]) => {
    if (Array.isArray(bank.synonyms?.[key])) {
      bank.synonyms[key].push(...values);
      bank.synonyms[key].basePhrases.push(...values);
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
