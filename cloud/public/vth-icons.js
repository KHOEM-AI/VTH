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
    time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    login: '<path d="M10 17l5-5-5-5M15 12H3M13 4h7v16h-7"/>',
    add: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M19 8v6M16 11h6"/>',
    swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
    flag: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/>',
    cam: '<path d="M3 7h12v10H3zM15 10l6-3v10l-6-3"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    reply: '<path d="M10 7L4 12l6 5v-3c5 0 8 1 10 4 0-6-4-9-10-9z"/>',
    copy: '<path d="M9 9h11v11H9zM5 15H4V4h11v1"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    open: '<path d="M6 11h12v10H6zM8 11V7a4 4 0 018 0"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
    down: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'
  };
  const PICK = [["Media", "clip"], ["Telegram", "send"], ["WhatsApp", "msg"], ["SMS", "sms"], ["ប្រវត្តិខល", "call"], ["ការថតខល", "mic"], ["ទំនាក់ទំនង", "user"], ["វីដេអូ", "img"], ["ជ្រើសកម្មវិធី", "app"], ["ប្រវត្តិ", "time"], ["សារ", "msg"]];
  const ID = { reg: "add", swap: "swap", report: "flag", block: "ban", mute: "mic", camoff: "cam", decline: "x", accept: "call", editcancel: "x", editsend: "send", replyx: "x", answer: "reply", copy: "copy", del: "trash", open: "open", forgot: "key" };
  // តាមអក្សរ ប្រើតែលើ Backup Center ដើម្បីកុំឱ្យឈ្មោះអ្នកឆាតទទួល icon ខុស
  const WORD = [["ស្ដារ", "down"], ["លុប", "trash"], ["បង្ហាញ password", "eye"], ["លាក់ password", "eye"]];
  const pick = b => {
    if (ID[b.id]) return ID[b.id];
    if (b.matches("#auth button:not([id])")) return "login";
    if (!document.getElementById("phone")) return "";
    const hit = PICK.find(x => b.textContent.includes(x[0])) || WORD.find(x => b.textContent === x[0]);
    return hit ? hit[1] : "";
  };
  // រូបតំណាងកម្មវិធីផ្ញើសារ៖ ឯកសារ SVG ក្នុង icons/ (មកពី Simple Icons)
  const APPS = ["Telegram", "WhatsApp", "Messenger", "Instagram", "LINE", "Viber", "WeChat", "Signal", "Zalo"];
  const logo = (app, gap) => {
    const i = new Image();
    i.className = "vi"; i.alt = i.title = app; i.src = "icons/" + app.toLowerCase() + ".svg";
    i.width = i.height = 22; i.style.cssText = "filter:invert(1);vertical-align:-5px;" + gap;
    i.onerror = () => i.replaceWith(app === "Zalo" ? "Zalo" : "");
    return i;
  };
  const row = () => {
    const pickBtn = document.querySelector('[data-k="notifsetup"]');
    if (!pickBtn || document.getElementById("apps")) return;
    const d = document.createElement("div");
    d.id = "apps"; d.style.cssText = "display:flex;flex-wrap:wrap;gap:14px;justify-content:center;align-items:center;margin:10px 0";
    d.append(...APPS.concat("Discord", "Snapchat", "TikTok", "X", "KakaoTalk").map(a => logo(a, "")));
    // ទូរសព្ទ និងសារ SMS របស់ម៉ាស៊ីន៖ ចុចរូបដើម្បី backup
    for (const [kind, icon, label] of [["calls", "call", "ទូរសព្ទ (ប្រវត្តិខល)"], ["sms", "sms", "សារ SMS"]]) {
      const b = document.createElement("button");
      b.type = "button"; b.title = label; b.setAttribute("aria-label", label);
      b.style.cssText = "width:40px;height:40px;margin:0;padding:0;border-radius:50%;background:#3b82f6;display:flex;align-items:center;justify-content:center";
      b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + P[icon] + '</svg>';
      b.onclick = () => document.querySelector('[data-k="' + kind + '"]').click();
      d.append(b);
    }
    pickBtn.after(d);
  };
  const add = () => document.querySelectorAll("button, label").forEach(b => {
    if (b.querySelector("svg, img.vi")) return;
    const app = document.getElementById("phone") && APPS.find(x => b.textContent.includes(x));
    if (app) return b.prepend(logo(app, "margin-right:8px"));
    const name = pick(b);
    if (!name) return;
    if (b.id === "replyx") b.textContent = "";
    const gap = b.textContent ? "margin-right:8px" : "";
    b.insertAdjacentHTML("afterbegin", '<svg class="vi" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-5px;' + gap + '" aria-hidden="true">' + P[name] + '</svg>');
  });
  new MutationObserver(add).observe(document.body, { childList: true, subtree: true });
  row();
  add();
})();
