const C="market-manager-v2";
self.addEventListener("install",e=>e.waitUntil((async()=>{const c=await caches.open(C);await c.addAll(["./","./index.html","./manifest.webmanifest"]);await self.skipWaiting()})()));
self.addEventListener("activate",e=>e.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k!==C).map(k=>caches.delete(k)));await self.clients.claim()})()));
self.addEventListener("fetch",e=>{if(e.request.method==="GET")e.respondWith(fetch(e.request).then(r=>{const copy=r.clone();caches.open(C).then(c=>c.put(e.request,copy));return r}).catch(()=>caches.match(e.request)))});
