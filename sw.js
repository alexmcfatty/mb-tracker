// Pages stopped installing this in November 2026, but phones that opened the app before then still run it. Don't delete it.
const CACHE = 'mb-tracker-v1';
const SHELL = [
  '/',
  '/index.html',
  '/icon-192.png',
  '/icon-512.png',
  'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(SHELL).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Always pass API requests directly to network — never cache these
  if (url.hostname.includes('supabase.co')) return;
  if (url.hostname.includes('anthropic.com')) return;

  if (e.request.method !== 'GET') return;

  // The newest version first. The saved copy is only for when there is no signal, or the signal is very slow.
  // (It used to be the other way round, so a phone ran the old app once more after every update.)
  const slow = new Promise(r => setTimeout(r, 6000));
  let keep = Promise.resolve();
  const fresh = fetch(e.request).then(response => {
    if (response.ok) {
      const copy = response.clone();
      keep = caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
    }
    return response;
  });
  e.waitUntil(fresh.then(() => keep, () => {}));
  const saved = () => caches.match(e.request).then(c => c || (e.request.mode === 'navigate' ? caches.match('/index.html') : undefined));
  e.respondWith(
    Promise.race([fresh, slow.then(() => caches.match(e.request))])
      .then(r => r || fresh)
      .catch(() => saved().then(c => c || Response.error()))
  );
});
