globalThis.vthWa = (text, chat) => {
  const head = /^\[?(\d{1,4}[\/.-]\d{1,2}[\/.-]\d{1,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s*[AaPp]\.?\s?[Mm]\.?)?)(?:\]\s*|\s+-\s+)(.*)$/;
  const list = [];
  let cur = null;
  for (const line of text.replace(/[\u200e\u200f\ufeff]/g, "").split(/\r?\n/)) {
    const h = line.match(head);
    if (!h) { if (cur) cur.text += "\n" + line; continue; }
    const i = h[2].indexOf(": ");
    if (i < 0) { cur = null; continue; }
    cur = { timestamp: h[1], from: h[2].slice(0, i), text: h[2].slice(i + 2) };
    list.push(cur);
  }
  if (!list.length) throw new Error("ឯកសារ WhatsApp មិនត្រូវទម្រង់");
  const seen = new Map();
  return list.map((m) => {
    const body = m.text.trimEnd();
    const a = body.match(/<attached: ([^>]+)>/) || body.match(/^(.+\.\w{2,5}) \(file attached\)/);
    const file = a ? a[1] : null;
    const type = !file ? "text" : /\.(jpe?g|png|webp|gif)$/i.test(file) ? "image" : /\.(mp4|3gp|mov)$/i.test(file) ? "video" : /\.(opus|ogg|m4a|mp3|aac)$/i.test(file) ? "audio" : "file";
    const k = JSON.stringify([m.timestamp, m.from, body]);
    seen.set(k, (seen.get(k) || 0) + 1);
    return { app: "whatsapp", conversation_id: chat, conversation_name: chat, message_id: k + "#" + seen.get(k),
      from: m.from, text: body, timestamp: m.timestamp, type, media_files: file ? [file] : [] };
  });
};
