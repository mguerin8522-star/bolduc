/**
 * Garde l'application sur l'appareil pour qu'elle s'ouvre sans réseau, et reçoit les notifications. Les listes, elles,
 * sont gardées par src/copies.ts. vite.config.ts y inscrit la version et la liste des fichiers.
 */
const CACHE = 'chutcadeau-__VERSION__';
const FILES = __FILES__;

async function prepare() {
  const cache = await caches.open(CACHE);
  await Promise.all(FILES.map(async (path) => {
    const response = await fetch(path, { cache: 'reload' });
    const isPage = (response.headers.get('content-type') ?? '').startsWith('text/html');
    // Pendant une mise en ligne, un fichier peut encore manquer : on abandonne, le navigateur réessaiera.
    if (!response.ok || isPage !== (path === '/')) throw new Error(`Fichier indisponible : ${path}`);
    if (isPage) {
      const page = await response.clone().text();
      if (!FILES.some((file) => file.endsWith('.js') && page.includes(file))) throw new Error('Page d\'une autre version');
    }
    await cache.put(path, response);
  }));
}

self.addEventListener('install', (event) => event.waitUntil(prepare().then(() => self.skipWaiting())));

self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('chutcadeau-') && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

/** Le réseau d'abord, pour avoir la dernière version ; la copie s'il manque ou tarde trop. */
async function openPage(request) {
  const network = fetch(request).then((response) => {
    if (!response.ok) throw new Error('Page indisponible');
    return response;
  });
  const late = new Promise((_, reject) => setTimeout(() => reject(new Error('Trop lent')), 3000));
  try {
    return await Promise.race([network, late]);
  } catch {
    return (await caches.match('/', { cacheName: CACHE })) ?? network;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') event.respondWith(openPage(request));
  else if (url.pathname !== '/' && FILES.includes(url.pathname)) {
    event.respondWith(caches.match(url.pathname, { cacheName: CACHE }).then((kept) => kept ?? fetch(request)));
  }
});

// --- Notifications ------------------------------------------------------------------

self.addEventListener('push', (event) => {
  const message = event.data?.json() ?? {};
  event.waitUntil((async () => {
    await self.registration.showNotification(message.title ?? 'Chut Cadeau', {
      body: message.body, icon: '/icone-192.png', tag: message.tag, lang: 'fr', data: { url: message.url ?? '/' },
    });
    // Une page déjà ouverte se met à jour toute seule.
    for (const page of await self.clients.matchAll({ type: 'window' })) page.postMessage({});
  })());
});

self.addEventListener('notificationclick', (event) => {
  const { url } = event.notification.data;
  event.notification.close();
  event.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window' });
    if (!page) return self.clients.openWindow(url);
    await page.focus().catch(() => {});
    page.postMessage({ open: url });
  })());
});
