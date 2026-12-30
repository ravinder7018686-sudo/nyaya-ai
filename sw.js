/* NyayaAI offline support. Fresh files are used when online; the saved copy only when there is no connection.
   Only files of this website are kept. Questions, answers and judgment PDFs are never cached here. */
const CACHE = "nyayaai-shell-10";
const SHELL = ["./", "index.html", "styles.css?v=10", "data.js?v=10", "docx.js?v=10", "cases.js?v=10", "legal.js?v=10", "assistant.js?v=10", "app.js?v=10", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("nyayaai-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      })
      .catch(() => caches.match(request).then((hit) => hit || (request.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});
