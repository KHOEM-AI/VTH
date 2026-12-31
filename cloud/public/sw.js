self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then((w) => (w[0] ? w[0].focus() : clients.openWindow("/"))));
});
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    const c = await fetch("/caller", { credentials: "same-origin" }).then((r) => r.json()).catch(() => null);
    const calling = !c || c.from;
    await self.registration.showNotification(calling ? "📞 មានគេកំពុងខល" : "ខលដែលមិនបានទទួល", {
      body: c?.from ? c.from + (c.video ? " ខលវីដេអូ" : " ខលសំឡេង") + " — ចុចដើម្បីទទួល" : "ចុចដើម្បីបើកឆាត",
      tag: "call", renotify: true, requireInteraction: !!calling,
      vibrate: calling ? [500, 300, 500, 300, 500, 300, 500] : [200],
    });
  })());
});
