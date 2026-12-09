self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  if (!data || typeof data !== "object" || Array.isArray(data)) data = {};
  const title = String(data.title || "Monitoreo El Niño · Santo Domingo");
  const url = (typeof data.url === "string" && data.url.startsWith("/?alert=")) ? data.url : "/";
  event.waitUntil(self.registration.showNotification(title, {
    body: String(data.body || "Existe una notificación preventiva."),
    icon: "/icon-192.png",
    badge: "/icon.svg",
    ...(data.image === "/uv-proteccion.png" ? {image: "/uv-proteccion.png"} : {}),
    tag: String(data.tag || "vigilancia-sd"),
    renotify: false,
    data: { url }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const route = event.notification.data && event.notification.data.url || "/";
  const destination = new URL(route, self.location.origin);
  if (destination.origin !== self.location.origin ||
      (destination.pathname !== "/" && destination.pathname !== "/index.html")) return;
  const alertId = destination.searchParams.get("alert");
  event.waitUntil((async () => {
    const clientsList = await clients.matchAll({type: "window", includeUncontrolled: true});
    for (const client of clientsList) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      try {
        // Navegar con ID persistido en la URL, incluso si iOS suspende el mensaje.
        const next = client.url === destination.href ? client : await client.navigate(destination.href);
        if (next) {
          await next.focus();
          if (alertId) next.postMessage({type: "OPEN_ALERT", alertId});
          return;
        }
      } catch (err) {
        // Algunos clientes iOS no admiten navigate sobre una PWA suspendida.
        console.warn("No se pudo navegar a la alerta", String(err));
      }
      try {
        await client.focus();
        if (alertId) client.postMessage({type: "OPEN_ALERT", alertId});
        return;
      } catch (err) {
        console.warn("No se pudo reabrir la aplicación", String(err));
      }
    }
    // Si no existía una pestaña utilizable, abrir directamente el enlace al reporte.
    await clients.openWindow(destination.href);
  })());
});
