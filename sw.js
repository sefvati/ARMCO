const C="radiator-counter-v16";
const F=["./","./index.html","./style.css","./app.js","./manifest.webmanifest","./icons/radiator.svg","./icons/radiator-192.svg","./icons/radiator-512.svg","./icons/radiator-maskable.svg","./ai/web/radiator-inference.js","./ai/web/line-counter.js"];
const CDN_HOST="cdn.jsdelivr.net";

self.addEventListener("install",event=>{
  event.waitUntil(caches.open(C).then(cache=>cache.addAll(F)).then(()=>self.skipWaiting()));
});

self.addEventListener("activate",event=>{
  event.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(key=>key.startsWith("radiator-counter-")&&key!==C).map(key=>caches.delete(key))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener("fetch",event=>{
  const request=event.request;
  if(request.method!=="GET")return;

  const url=new URL(request.url);
  if(url.hostname===CDN_HOST){
    event.respondWith((async()=>{
      const cache=await caches.open(C);
      const cached=await cache.match(request);
      if(cached)return cached;
      try{
        const response=await fetch(request);
        if(response.ok && response.type!=="opaque"){
          try{await cache.put(request,response.clone());}catch(_){/* Some CDN responses are not cacheable; keep the live response. */}
        }
        return response;
      }catch(error){
        const fallback=await cache.match(request);
        if(fallback)return fallback;
        throw error;
      }
    })());
    return;
  }

  if(url.origin===self.location.origin){
    event.respondWith((async()=>{
      const cache=await caches.open(C);
      // The trained detector can be large: cache it after the first
      // successful download so subsequent launches can run fully offline.
      if(url.pathname.endsWith("/ai/artifacts/radiator_detector.onnx")){
        try{
          const response=await fetch(request);
          if(response.ok){
            // Storage can be full on mobile; never discard a successful model download
            // just because the browser cannot persist another cache entry.
            try{await cache.put(request,response.clone());}catch(_){/* Keep the successful network response. */}
          }
          return response;
        }catch(error){
          const cached=await cache.match(request);
          if(cached)return cached;
          throw error;
        }
      }
      // Refresh navigations from the network so installed PWAs receive
      // the latest app shell after a GitHub Pages deployment.
      if(request.mode==="navigate"){
        try{
          const response=await fetch(request);
          if(response.ok)await cache.put(request,response.clone());
          return response;
        }catch(_){
          return (await cache.match(request))
            || (await cache.match("./index.html"))
            || (await cache.match("./"));
        }
      }
      const cached=await cache.match(request);
      if(cached)return cached;
      return fetch(request);
    })());
  }
});