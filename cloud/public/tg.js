globalThis.vthTg = (data) => {
  const chats = data.messages ? [data] : (data.chats?.list || []);
  if (!chats.length) throw new Error("result.json មិនត្រូវទម្រង់");
  const txt = (t) => Array.isArray(t) ? t.map((x) => typeof x === "string" ? x : x.text || "").join("") : (t || "");
  return chats.map((c) => {
    const cid = String(c.id ?? c.name ?? "chat");
    const out = (c.messages || []).filter((m) => m.type === "message" && (txt(m.text) || m.photo || m.file)).map((m) => ({
      app: "telegram", conversation_id: cid, conversation_name: c.name || "ឆាត",
      message_id: m.id, from: m.from || "?", text: txt(m.text), timestamp: m.date || "",
      type: m.photo ? "image" : m.file ? "file" : "text",
      media_files: [m.photo, m.file].filter(Boolean),
      reply_to: m.reply_to_message_id ?? null, metadata: { edited: m.edited ?? null },
    }));
    return { cid, out };
  });
};
