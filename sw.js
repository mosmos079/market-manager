const C="market-manager-v3";
const SHELL=["./","./index.html","./manifest.webmanifest"];

self.addEventListener("install",e=>e.waitUntil((async()=>{
  const c=await caches.open(C);
  await c.addAll(SHELL);
  await self.skipWaiting();
})()));

self.addEventListener("activate",e=>e.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(k=>k!==C).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener("fetch",e=>{
  const req=e.request;
  if(req.method!=="GET") return;

  const url=new URL(req.url);
  if(url.origin!==self.location.origin) return;

  const basePath=new URL(self.registration.scope).pathname;
  const isShell=url.pathname===basePath || url.pathname===basePath+"index.html" || url.pathname===basePath+"manifest.webmanifest";
  const isStaticAsset=["script","style","image","font"].includes(req.destination);
  if(!isShell && !isStaticAsset) return;

  e.respondWith((async()=>{
    const cache=await caches.open(C);
    const cached=await cache.match(req);
    try{
      const response=await fetch(req);
      if(response.ok && response.type==="basic"){
        await cache.put(req,response.clone());
      }
      return response;
    }catch(err){
      if(cached) return cached;
      if(req.mode==="navigate"){
        return (await cache.match(new URL("./index.html",self.registration.scope).href)) || Response.error();
      }
      return Response.error();
    }
  })());
});
