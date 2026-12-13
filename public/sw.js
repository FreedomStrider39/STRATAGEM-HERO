// One-time cleanup worker.
//
// An earlier build registered a service worker that cached its assets. This
// worker replaces it, deletes every cache, then unregisters itself so the app
// always loads fresh files from the network. It is not registered by the app.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.registration.unregister();

      const clients = await self.clients.matchAll({ type: "window" });
      clients.forEach((client) => client.navigate(client.url));
    })()
  );
});
