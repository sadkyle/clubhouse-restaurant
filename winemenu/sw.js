// Keeps the app shell on the device so it opens without signal. Network first, saved copy as the fallback.
const NAME = "wm-shell-v5";
const SHELL = ["./", "index.html", "share.html", "css/app.css", "css/preview.css", "js/addwines.js", "js/arrange.js", "js/config.js", "js/db.js", "js/drag.js", "js/dragdlg.js", "js/headings.js", "js/highlight.js", "js/history.js", "js/layout.js", "js/linker.js", "js/main.js", "js/notes.js", "js/offline.js", "js/order.js", "js/pages.js", "js/place.js", "js/preview.js", "js/publish.js", "js/secpick.js", "js/share.js", "js/store.js", "js/styles.js", "js/toast.js", "js/tree.js", "js/unlisted.js", "js/warnings.js", "js/hubexit.js", "fonts/WatersTitlingPro-Regular.woff2"];
const HOSTS = ["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(NAME).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)).concat(
    ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js"].map((u) => c.add(new Request(u, { mode: "cors" })).catch(() => null))
  ))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (!(u.origin === location.origin || HOSTS.includes(u.hostname))) return;
  e.respondWith(
    fetch(r).then((res) => {
      if (res && (res.ok || res.type === "opaque")) { const copy = res.clone(); caches.open(NAME).then((c) => c.put(r, copy)); }
      return res;
    }).catch(() => caches.match(r, { ignoreSearch: false }).then((hit) => hit || (r.mode === "navigate" ? caches.match("index.html") : undefined) || Response.error()))
  );
});
