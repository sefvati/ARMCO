const C="armco-v17";
const F=["./","./index.html","./style.css","./app.js","./manifest.webmanifest","./icons/radiator.svg","./icons/radiator-192.svg","./icons/radiator-192.png","./icons/radiator-512.svg","./icons/radiator-maskable.svg","./assets/automotive-radiator.webp","./ai/web/radiator-inference.js","./ai/web/radiator-zero-shot.js","./ai/web/line-counter.js","./ai/web/backup.js"];
const CDN_HOST="cdn.jsdelivr.net";
self.addEventListener("install",event=>{event.waitUntil(caches.open(C).then(cache=>cache.addAll(F)).then(()=>self.skipWaiting()));});
self.addEventListener("activate",event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>(key.startsWith("radiator-counter-")||key.startsWith("armco-"))&&key!==C).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));});
self.addEventListener("fetch",event=>{
 const request=event.request;if(request.method!=="GET")return;const url=new URL(request.url);
 if(url.hostname===CDN_HOST){event.respondWith((async()=>{const cache=await caches.open(C);const cached=await cache.match(request);if(cached)return cached;try{const response=await fetch(request);if(response.ok&&response.type!=="opaque"){try{await cache.put(request,response.clone());}catch(_){}}return response;}catch(error){const fallback=await cache.match(request);if(fallback)return fallback;throw error;}})());return;}
 if(url.origin===self.location.origin){event.respondWith((async()=>{const cache=await caches.open(C);
  if(url.pathname.endsWith("/ai/artifacts/radiator_detector.onnx")){try{const response=await fetch(request);if(response.ok){try{await cache.put(request,response.clone());}catch(_){}}return response;}catch(error){const cached=await cache.match(request);if(cached)return cached;throw error;}}
  if(request.mode==="navigate"){try{const response=await fetch(request);if(response.ok){try{await cache.put(request,response.clone());}catch(_){}}return response;}catch(_){return(await cache.match(request))||(await cache.match("./index.html"))||(await cache.match("./"));}}
  const cached=await cache.match(request);if(cached)return cached;return fetch(request);
 })());}
});