

## Tela KANBAM baseada no workbook (07/12/2026)
- [x] Importar os quatro separadores do workbook, normalizando acentos nos cabeçalhos; catálogo final com 121 códigos únicos: elétrica (44), montagem final (24), cesto aéreo (37) e 3 eixo (16).
- [x] Manter o catálogo estático cadastrado uma única vez em `data/kanban-catalog.json`; stock, pedidos e risco são associados em tempo de execução aos artigos de `DATA.items` da Explosão activa.
- [x] Reutilizar a classificação de risco e pedidos existente (`risk`, `configuredMinimum`); o mínimo da planilha é o padrão e as alterações locais deste navegador prevalecem.
- [x] Criar menu e tela KANBAM com colunas por estado, cartões com stock, pedido, risco e mínimo, pesquisa e filtros por categoria, situação, pedido e mínimo; layout responsivo, incluindo viewport móvel.
- [x] Assinalar sem stock presumido os dois códigos ausentes na Explosão deste snapshot: `01.02.11.0000000052` e `01.02.10.0000000014`.
- [x] Incluir módulo e catálogo no cache offline e invalidar a versão anterior do service worker.
- [x] Verificar a importação e a lógica com 44 testes Kanban; smoke test no Chromium confirmou 121 cartões, 44 artigos na categoria elétrica e 2 pendentes.
- [x] Executar todas as 24 suites de regressão JavaScript/Python: 24 passaram, 0 falharam; sintaxe JS e compilação Python verificadas.
- Nota de operação: após carregar/recarregar uma Explosão actualizada no dashboard, a tela associa novamente stock e pedidos ao mesmo catálogo; não é necessário importar o workbook outra vez.
