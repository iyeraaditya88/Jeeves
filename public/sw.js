// Alfred's app shell: opens instantly from cache, then refreshes in the background.
// API calls are never cached. When a newer app.js / index.html / app.css arrives, open pages are told.
const CACHE = 'alfred-shell-v10';
const SHELL = ['/index.html', '/md.js', '/viz.js', '/app.js', '/app.css', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/apple-touch-icon.png', '/login.html', '/console.html'];
const WATCH = ['/index.html', '/md.js', '/app.js', '/app.css'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const keyFor = url => (url.pathname === '/' ? '/index.html' : url.pathname);
const isShell = url => url.origin === location.origin && !url.pathname.startsWith('/api/') && url.pathname !== '/sw.js'
  && (url.pathname === '/' || /\.(html|js|css|svg|png|webmanifest)$/.test(url.pathname));

async function tellClients(msg) { for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage(msg); }

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!isShell(url)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), key = keyFor(url);
    const cached = await cache.match(key);
    const fresh = fetch(req, { cache: 'no-cache' }).then(async res => {
      if (res.ok && res.type === 'basic' && !res.redirected) {
        if (cached && WATCH.includes(key)) {
          const [a, b] = await Promise.all([cached.clone().text(), res.clone().text()]);
          if (a !== b) await tellClients({ type: 'update' });
        }
        await cache.put(key, res.clone());
      }
      return res;
    }).catch(() => null);
    if (cached) { e.waitUntil(fresh); return cached; }
    return (await fresh) || new Response('Alfred is offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const chat = e.notification.data?.chat;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins[0];
    if (w) { await w.focus(); w.postMessage({ type: 'open', chat }); }
    else await self.clients.openWindow('/');
  })());
});
