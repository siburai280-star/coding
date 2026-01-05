const CACHE = 'chemlab-v1';
const ASSETS = ['/', '/index.html', '/styles.css', '/script.js', '/favicon.svg', '/store.html', '/manifest.json'];

self.addEventListener('install', (ev)=>{
  ev.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (ev)=>{
  ev.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (ev)=>{
  const url = new URL(ev.request.url);
  // let API calls go to network
  if(url.pathname.startsWith('/api/')) return;
  ev.respondWith(caches.match(ev.request).then(res => res || fetch(ev.request).then(fetchRes => {
    if(ev.request.method === 'GET' && fetchRes && fetchRes.status === 200){
      caches.open(CACHE).then(c => c.put(ev.request, fetchRes.clone()));
    }
    return fetchRes;
  }).catch(()=> caches.match('/index.html'))));
});