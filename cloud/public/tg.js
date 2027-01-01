globalThis.vthTg = (data) => {
  const chats = data.messages ? [data] : (data.chats?.list || []);
  if (!chats.length) throw new Error("result.json មិនត្រូវទម្រង់");
  const txt = (t) => Array.isArray(t) ? t.map((x) => typeof x === "string" ? x : x.text || "").join("") : (t || "");
  const seen = new Map();
  const noId = (cid, m) => { const k = JSON.stringify([cid, m.date, m.from_id ?? m.from, m.text, m.photo, m.file]); seen.set(k, (seen.get(k) || 0) + 1); return "noid-" + k + "#" + seen.get(k); };
  const kind = { voice_message: "audio", audio_file: "audio", video_file: "video", video_message: "video", animation: "video" };
  const paths = (m) => [m.photo, m.file].filter((p) => p && !p.startsWith("(File "));
  return chats.map((c) => {
    const cid = String(c.id ?? c.name ?? "chat");
    const out = (c.messages || []).filter((m) => m.type === "message" && (txt(m.text) || m.photo || m.file)).map((m) => ({
      app: "telegram", conversation_id: cid, conversation_name: c.name || "ឆាត",
      message_id: m.id ?? noId(cid, m),
      from: m.from || "?", text: txt(m.text), timestamp: m.date || "",
      type: m.photo ? "image" : m.file ? kind[m.media_type] || "file" : "text",
      media_files: paths(m),
      reply_to: m.reply_to_message_id ?? null,
      metadata: { edited: m.edited ?? null, from_id: m.from_id ?? null, forwarded_from: m.forwarded_from ?? null, reactions: m.reactions ?? [] },
    }));
    return { cid, out };
  });
};
