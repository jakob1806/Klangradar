// Service Worker der Liess-Web-App: Push-Mitteilungen anzeigen und beim Antippen die App öffnen.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const urgent = d.kind === "robot_prep";
  e.waitUntil(self.registration.showNotification(d.title || "Liess", {
    body: d.body || "", icon: "/liess/icon-192.png", badge: "/liess/icon-192.png", image: d.image || undefined,
    tag: d.post_id || undefined, data: d, requireInteraction: urgent, renotify: urgent,
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = all.find((c) => c.url.includes("/liess"));
    if (open) { await open.focus(); open.postMessage({ type: "push-open", data: e.notification.data }); }
    else await self.clients.openWindow("/liess");
  })());
});
