(() => {
  const P = {
    app: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
    msg: '<path d="M4 5h16v11H9l-5 4z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    sms: '<path d="M4 5h16v11H9l-5 4zM8 10h.01M12 10h.01M16 10h.01"/>',
    call: '<path d="M5 4h4l2 5-3 2a12 12 0 006 6l2-3 5 2v4a2 2 0 01-2 2A17 17 0 013 6a2 2 0 012-2z"/>',
    mic: '<path d="M9 5a3 3 0 016 0v6a3 3 0 01-6 0zM5 11a7 7 0 0014 0M12 18v3"/>',
    img: '<path d="M3 5h18v14H3zM21 16l-5-5-8 8M8 9h.01"/>',
    send: '<path d="M21 3L3 10l7 3 3 7z"/>',
    clip: '<path d="M8 12l7-7a4 4 0 016 6l-9 9a5 5 0 01-7-7l8-8"/>',
    time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
  };
  const PICK = [["Media", "clip"], ["Telegram", "send"], ["WhatsApp", "msg"], ["SMS", "sms"], ["ប្រវត្តិខល", "call"], ["ការថតខល", "mic"], ["ទំនាក់ទំនង", "user"], ["វីដេអូ", "img"], ["ជ្រើសកម្មវិធី", "app"], ["ប្រវត្តិ", "time"], ["សារ", "msg"]];
  const add = () => document.querySelectorAll("button, label").forEach(b => {
    if (b.querySelector(".vi")) return;
    const hit = PICK.find(x => b.textContent.includes(x[0]));
    if (!hit) return;
    b.insertAdjacentHTML("afterbegin", '<svg class="vi" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-5px;margin-right:8px" aria-hidden="true">' + P[hit[1]] + '</svg>');
  });
  new MutationObserver(add).observe(document.body, { childList: true, subtree: true });
  add();
})();
