// Prime Life Diagnostics – Bookings app service worker (staff).
// Only shows new-booking alerts. Nothing is cached: booking data always comes live from Supabase.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});   // network only (keeps the app installable)

self.addEventListener("push", e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) {}
  e.waitUntil(self.registration.showNotification(d.title || "New booking", {
    body: d.body || "Open PLD Bookings to see it.",
    icon: "/portal/icons/icon-192.png",
    badge: "/portal/icons/badge-96.png",       // white logo silhouette for the Android status bar
    tag: d.tag || "pld-booking",
    data: { url: d.url || "/bookings/" }
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || "/bookings/", self.location.origin).href;
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) { if (c.url.startsWith(self.registration.scope) && "focus" in c) { c.navigate(target); return c.focus(); } }
    return clients.openWindow(target);
  }));
});
