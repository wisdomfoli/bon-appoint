// Garde l'application sur l'appareil pour qu'elle s'ouvre sans connexion. Les données passent par src/offline.ts.
// FILES est rempli par vite.config.ts. Le nom des fichiers change avec leur contenu : une nouvelle version remplace le tout.
const FILES = []
const CACHE = `application-${FILES.join().split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0)}`

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/index.html', ...FILES])).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  const old = (keys) => keys.filter((k) => k !== CACHE && k !== 'photos')
  e.waitUntil(caches.keys().then((keys) => Promise.all(old(keys).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  if (/^\/api\/commerces\/[\w-]+\/photos\/\d+$/.test(url.pathname)) e.respondWith(photo(e.request))
  else if (url.pathname.startsWith('/api/')) return
  else if (e.request.mode === 'navigate') e.respondWith(page(e.request))
  else e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request)))
})

/** La page à jour si le serveur répond vite, sinon celle gardée ici. */
async function page(request) {
  try {
    const late = new Promise((_, reject) => setTimeout(reject, 5000))
    const res = await Promise.race([fetch(request), late])
    if (res.status < 502 || res.status > 504) return res
  } catch {
    // Pas de connexion.
  }
  return (await caches.match('/index.html')) ?? Response.error()
}

async function photo(request) {
  const cache = await caches.open('photos')
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok) await cache.put(request, res.clone())
  return res
}
