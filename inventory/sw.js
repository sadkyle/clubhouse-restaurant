// Applebrook Inventory — offline cache
// Network-first, with a short timeout: tries the network so you get the latest
// version when online (and keeps the cache fresh as a side effect), but races
// it against a short timer so a truly offline device doesn't sit through the
// browser's own long connection-retry process before falling back to cache.
const CACHE_NAME = "agc-inventory-v10";
const APP_SHELL = [
  "./",
  "index.html",
  "manifest.json",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-512-maskable.png",
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"
];
const NETWORK_TIMEOUT_MS = 3000;

self.addEventListener("install", function(event){
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache){
      // Cache each file on its own, rather than cache.addAll (all-or-nothing) —
      // one slow/failed CDN request shouldn't sink caching everything else,
      // including index.html itself.
      return Promise.all(APP_SHELL.map(function(url){
        return cache.add(url).catch(function(err){
          console.warn("Failed to cache during install:", url, err);
        });
      }));
    })
  );
});

self.addEventListener("activate", function(event){
  event.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.filter(function(k){ return k !== CACHE_NAME; }).map(function(k){ return caches.delete(k); }));
    })
  );
  self.clients.claim();
});

function fromCache(request){
  return caches.match(request).then(function(cached){
    return cached || caches.match("index.html");
  });
}

self.addEventListener("fetch", function(event){
  if(event.request.method !== "GET") return;
  // Only the app itself and the Supabase library are cached. Database and storage requests always go straight to the network.
  var u = new URL(event.request.url);
  if(u.origin !== self.location.origin && u.hostname !== "cdn.jsdelivr.net") return;
  event.respondWith(
    new Promise(function(resolve){
      var settled = false;
      var timer = setTimeout(function(){
        if(settled) return;
        settled = true;
        resolve(fromCache(event.request));
      }, NETWORK_TIMEOUT_MS);

      fetch(event.request).then(function(response){
        clearTimeout(timer);
        if(response && response.status === 200){
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function(cache){ cache.put(event.request, copy); });
        }
        if(!settled){ settled = true; resolve(response); }
      }).catch(function(){
        clearTimeout(timer);
        if(!settled){ settled = true; resolve(fromCache(event.request)); }
      });
    })
  );
});

