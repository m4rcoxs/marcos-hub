// Service worker del HUB: SOLO recibe los avisos (Web Push) y abre la app al
// tocarlos. No guarda nada en caché ni intercepta peticiones: así, tras cada
// despliegue, la app sigue cargando la versión nueva como siempre.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "HUB", {
      body: data.body || "",
      tag: data.tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url || "/" },
    }),
  );
});

// Tocar el aviso: si la app ya está abierta, se trae al frente y abre el panel
// de avisos; si no, se abre en él.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const open = clients.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) {
        open.postMessage({ type: "open-notices" });
        return open.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
