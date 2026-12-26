// Abre o Forná sem internet. A página vem sempre da internet quando há; a cópia do aparelho só entra quando não há.
// Por isso uma versão nova nunca fica presa: não há nada para "limpar" quando o site muda.
// ASSETS e VERSION são preenchidos na publicação (vite.config.js).
const VERSION = 'dev';
const ASSETS = [];
const NAME = `fornada-${VERSION}`;
const HOME = new URL('./', self.registration.scope).href;

const good = (r, page) => r.ok && r.type === 'basic' && (page || !(r.headers.get('content-type') || '').includes('text/html')); // arquivo que não existe mais responde com a página

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(NAME);
    const page = await fetch(HOME, { cache: 'no-store' });
    if (page.ok) await cache.put(HOME, page);
    await Promise.all(ASSETS.map(async (a) => { const r = await fetch(a); if (good(r)) await cache.put(new URL(a, HOME).href, r); }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // fica a versão anterior também: uma aba aberta antes da atualização ainda pode pedir arquivos dela
    const old = (await caches.keys()).filter((k) => k.startsWith('fornada-') && k !== NAME);
    await Promise.all(old.slice(0, -1).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // banco, Google e fotos: direto, sem cópia aqui
  if (e.request.mode === 'navigate') {
    if (url.origin + url.pathname !== HOME) return; // privacidade e termos não abrem sem internet
    e.respondWith((async () => {
      try {
        const page = await fetch(e.request, { signal: AbortSignal.timeout(6000) });
        if (good(page, true) && !url.search) { const copy = page.clone(); e.waitUntil(caches.open(NAME).then((c) => c.put(HOME, copy))); }
        return page;
      } catch (err) {
        const saved = await (await caches.open(NAME)).match(HOME) || await caches.match(HOME);
        if (saved) return saved;
        throw err;
      }
    })());
    return;
  }
  if (!url.pathname.includes('/assets/')) return;
  // o nome destes arquivos muda quando o conteúdo muda: a cópia guardada é sempre a certa
  e.respondWith((async () => {
    const saved = await caches.match(e.request);
    if (saved) return saved;
    const r = await fetch(e.request);
    if (good(r)) { const copy = r.clone(); e.waitUntil(caches.open(NAME).then((c) => c.put(e.request, copy))); }
    return r;
  })());
});

// lembretes de publicação (função "lembretes")
self.addEventListener('push', (e) => {
  const r = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(r.titulo || 'Forná', { body: r.texto || '', icon: './icon-256.png', tag: r.chave }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (open) return open.focus();
    return self.clients.openWindow(HOME);
  })());
});
