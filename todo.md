

## Actualização móvel, liberação semanal e equivalências do NIGURI (09/11/2026)
- [x] Dashboard adaptável em celular: cabeçalho/menu, filtros, controles, cartões, formulários, detalhes e tabelas; validado a 320px e 390px em oito vistas sem alargar o viewport.
- [x] “Carros a liberar” usa ENs, modelos, clientes e datas da aba PLANO ANUAL; mostra só a semana seleccionada e oferece filtro semanal.
- [x] Cada EN mostra modelo, cliente, semana, itens críticos, itens em atenção e previsão se há pedido registado para os materiais em risco.
- [x] Exportação `.xlsx` formatada para apresentação contendo todas as ENs da semana, lista apenas os materiais críticos e assinala “Sem crítico” quando não houver; omite itens em atenção e conserva previsão, auto-filtro, linhas congeladas e orientação horizontal.
- [x] NIGURI agrupa a procura mensal do PLANO MES por capacidade-base do guindaste e distribui-a por semanas dinâmicas; aliases 16,5→16, 25,5→25, 45,5→45 e 7,5→7 cobertos pelos testes.
- [x] 7T projecta as sete unidades de Novembro disponíveis no PLANO MES; 45 resolve para a estrutura `guin-45` e mostra zero quando o Plano Mês tem zero para Novembro.
- [x] Se existir quantidade planeada para um modelo-base sem BOM/estrutura no Excel — actualmente guindaste 35 — o sistema identifica o modelo sem inventar componentes ou necessidades.


## Relatório de itens críticos por semana (02/12/2026)
- [x] Adicionar uma aba de acompanhamento semanal no dashboard que reproduza o modelo de 14 colunas da aba “semana 47” do ficheiro de referência, incluindo código, descrição, estoque e uso.
- [x] Permitir escolher a semana de produção a visualizar/exportar; o valor inicial deve seguir o horizonte padrão de duas semanas (ex.: semana 47 → itens da semana 49; semana 48 → semana 50).
- [x] Calcular a lista a partir das ENs programadas no Mapa Produtivo para a semana escolhida, usando a necessidade acumulada por material, pedidos mensais e saldo do cálculo existente, e manter apenas itens classificados como Comprado.
- [x] Preencher PV, código, descrição, estoque, uso/modelo, quantidade do pedido, data de necessidade PCP e data prevista disponível; não inventar a data de abertura SC que não existe no snapshot.
- [x] Manter 1 ° DATA, 2° DATA, 3 DATA, OBSERVAÇÕES e MOTIVO DA FALTA editáveis manualmente e guardados apenas no navegador local.
- [x] Exportar uma folha Excel da semana escolhida, com cabeçalhos A:N e estilo legível inspirado no workbook fornecido; testar semanas, filtro comprado, quantidade de pedido, campos manuais e cache offline.
- Limitação dos dados: o snapshot não contém a data de abertura da SC, por isso “DATA ABERTURA SC” permanece vazia. A quantidade do pedido e a data prevista são obtidas da SC aberta com maior número disponível (soma das respectivas linhas), uma aproximação de recência — não há data de abertura que permita confirmar qual é cronologicamente a última SC.
- Validação concluída: 38 verificações do relatório semanal e workbook exportado/reaberto; 23 verificações da liberação semanal; 640 verificações do Mapa Produtivo; sintaxe JS aprovada.
