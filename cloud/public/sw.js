self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then((w) => (w[0] ? w[0].focus() : clients.openWindow("/"))));
});
// a new version must replace the old one at once, or the old one (no push handler) stays
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(clients.claim()));
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    const c = await fetch("/caller", { credentials: "same-origin" }).then((r) => r.json()).catch(() => null);
    if (c?.test) return self.registration.showNotification("✔ ការជូនដំណឹងដំណើរការ", { tag: "call", vibrate: [300] });
    if (c && !c.from && !c.missed) {
      return self.registration.showNotification(c.react ? "មានគេផ្ញើអារម្មណ៍" : "មានសារថ្មី", {
        body: "ចុចដើម្បីបើកឆាត", tag: "msg", renotify: true, vibrate: [200, 100, 200],
      });
    }
    const calling = !c || c.from;
    await self.registration.showNotification(calling ? "📞 មានគេកំពុងខល" : "ខលដែលមិនបានទទួល", {
      body: c?.from ? c.from + (c.video ? " ខលវីដេអូ" : " ខលសំឡេង") + " — ចុចដើម្បីទទួល" : "ចុចដើម្បីបើកឆាត",
      tag: "call", renotify: true, requireInteraction: !!calling,
      vibrate: calling ? [500, 300, 500, 300, 500, 300, 500] : [200],
    });
    // tell the caller that this phone is now ringing
    if (c?.id) await fetch("/signal", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: c.id, data: { ringing: true } }) }).catch(() => {});
  })());
});
