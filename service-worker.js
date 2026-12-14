const CACHE_NAME = 'dashboard-estoque-v41-production-map-planilha2';
const APP_FILES = [
  './', './index.html', './assets/exceljs.min.js?v=4.4.0', './assets/explosion-import.js?v=20261201-excel-import-v1', './assets/critical-items.js?v=20261202-critical-weeks-v1', './assets/kanban.js?v=20261207-kanban-v1', './assets/plan-month-demand.js?v=20261211-plan-demand-v1', './assets/assistant-question-bank.js?v=20261214-next-ai-v8', './assets/assistant-chat.js?v=20261214-next-ai-v12', './assets/app.js?v=20261214-production-map-v11', './assets/styles.css',
  './manifest.webmanifest', './NEXT%20-%20Logo_edited.avif', './icons/icon-192.png', './icons/icon-512.png',
  './data/explosao.json', './data/mapa-produtivo-modelo-planilha2.json', './data/mapa-produtivo.json', './data/plano-mes.json', './data/programacao-modelos.json', './data/chaparias.json',
  './data/cabines.json', './data/pinos.json', './data/cilindros.json', './data/plano-anual.json',
  './data/historico-estoque.json', './data/consumiveis.json', './data/kanban-catalog.json'
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request).then(response => {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      return response;
    }).catch(() => caches.match(event.request))
  );
});
