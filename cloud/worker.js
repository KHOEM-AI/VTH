const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY, salt TEXT, hash TEXT)",
  "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, name TEXT, exp INTEGER)",
  "CREATE TABLE IF NOT EXISTS msgs(id INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT, text TEXT, type TEXT, data BLOB)",
  "CREATE TABLE IF NOT EXISTS signals(id INTEGER PRIMARY KEY AUTOINCREMENT, dest TEXT, sender TEXT, data TEXT)",
  "CREATE TABLE IF NOT EXISTS seen(name TEXT PRIMARY KEY, t INTEGER)",
  "CREATE TABLE IF NOT EXISTS limits(k TEXT PRIMARY KEY, n INTEGER, reset INTEGER)",
];
const TYPES = /^(audio\/(webm|ogg|mp4)|image\/(jpeg|png|gif|webp)|video\/(mp4|webm))$/;
const MAX_FILE = 1024 * 1024, KEEP = 300;
let ready = false;

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const random = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
async function hash(pw, salt, pepper) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  // low iteration count to fit the free plan CPU limit; INVITE is mixed in as a server secret
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt + pepper), iterations: 10000 }, key, 256));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname, now = Date.now();
    const db = (sql, ...a) => env.DB.prepare(sql).bind(...a);
    const INVITE = env.INVITE || (await env.DB.prepare("SELECT v FROM config WHERE k=?").bind("INVITE").first().catch(() => null))?.v;
    if (!INVITE) return json({ error: "INVITE secret is not set" }, 503);
    if (!ready) { await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))); ready = true; }
    const limited = async (k, max, ms) => {
      const r = await db("INSERT INTO limits VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN reset<?3 THEN 1 ELSE n+1 END, reset=CASE WHEN reset<?3 THEN ?2 ELSE reset END RETURNING n", k, now + ms, now).first();
      return r.n > max;
    };
    if (req.method === "POST" && req.headers.get("origin") && req.headers.get("origin") !== url.origin) return json({}, 403);
    const token = /(?:^|; )s=([a-f0-9]+)/.exec(req.headers.get("cookie") || "")?.[1] || "";
    const name = (await db("SELECT name FROM sessions WHERE token=? AND exp>?", token, now).first())?.name;

    if (req.method === "POST" && (path === "/login" || path === "/register")) {
      const b = await req.json().catch(() => ({}));
      const user = String(b.name || "").trim(), pw = String(b.password || "").slice(0, 200);
      const ip = req.headers.get("cf-connecting-ip") || "";
      if (await limited("auth:" + ip, 30, 6e5) || await limited("user:" + user, 10, 6e5)) return json({ error: "សាកច្រើនពេក រង់ចាំ 10 នាទី" }, 429);
      const u = await db("SELECT salt,hash FROM users WHERE name=?", user).first();
      if (path === "/register") {
        if (b.invite !== INVITE) return json({ error: "លេខកូដអញ្ជើញខុស" }, 403);
        if (!/^[\p{L}\p{M}\p{N}_ -]{2,30}$/u.test(user) || pw.length < 8) return json({ error: "ឈ្មោះ 2-30 តួ, password យ៉ាងតិច 8 តួ" }, 400);
        if (u) return json({ error: "ឈ្មោះនេះមានគេប្រើហើយ" }, 409);
        const salt = random(16);
        await db("INSERT INTO users VALUES(?,?,?)", user, salt, await hash(pw, salt, env.INVITE_PEPPER || "")).run();
      } else if (!u || u.hash !== await hash(pw, u.salt, env.INVITE_PEPPER || "")) return json({ error: "ឈ្មោះ ឬ password ខុស" }, 401);
      const t = random(24);
      await db("INSERT INTO sessions VALUES(?,?,?)", t, user, now + 7 * 864e5).run();
      return json({ name: user }, 200, { "Set-Cookie": `s=${t}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800` });
    }
    if (!name) return json({}, 401);

    if (path === "/poll") {
      await db("INSERT INTO seen VALUES(?1,?2) ON CONFLICT(name) DO UPDATE SET t=?2 WHERE t<?3", name, now, now - 20000).run();
      const after = Number(url.searchParams.get("after")) || 0;
      const [messages, signals, online] = await env.DB.batch([
        db("SELECT id, sender AS \"from\", text, type FROM msgs WHERE id>? ORDER BY id", after),
        db("DELETE FROM signals WHERE dest=? RETURNING id, sender, data", name),
        db("SELECT name FROM seen WHERE t>?", now - 45000),
      ]);
      return json({
        name, messages: messages.results, online: online.results.map((r) => r.name),
        signals: signals.results.sort((a, b) => a.id - b.id).map((s) => ({ from: s.sender, data: JSON.parse(s.data) })),
      });
    }
    const media = /^\/media\/(\d+)$/.exec(path);
    if (media) {
      const m = await db("SELECT type,data FROM msgs WHERE id=?", Number(media[1])).first();
      if (!m?.type) return json({}, 404);
      return new Response(new Uint8Array(m.data), { headers: { "Content-Type": m.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400" } });
    }
    if (path === "/ice") return json([{ urls: "stun:stun.l.google.com:19302" }, ...JSON.parse(env.TURN || "[]")]);
    if (req.method !== "POST") return json({}, 404);

    if (path === "/logout") {
      await env.DB.batch([db("DELETE FROM sessions WHERE name=?", name), db("DELETE FROM seen WHERE name=?", name)]);
      return json({}, 200, { "Set-Cookie": "s=; Path=/; Max-Age=0" });
    }
    if (path === "/signal") {
      const raw = await req.text();
      if (raw.length > 20000) return json({}, 413);
      const b = JSON.parse(raw);
      await db("INSERT INTO signals(dest,sender,data) SELECT name,?,? FROM users WHERE name=?", name, JSON.stringify(b.data), String(b.to)).run();
      return json({});
    }
    if (path === "/send" || path === "/upload") {
      if (await limited("send:" + name, 30, 6e4)) return json({ error: "ផ្ញើញឹកពេក" }, 429);
      let text = "", type = null, data = null;
      if (path === "/upload") {
        type = (req.headers.get("content-type") || "").split(";")[0];
        if (!TYPES.test(type) || Number(req.headers.get("content-length")) > MAX_FILE) return json({ error: "ប្រភេទ ឬទំហំមិនត្រឹមត្រូវ (≤1 MB)" }, 400);
        data = await req.arrayBuffer();
        if (data.byteLength > MAX_FILE) return json({ error: "ធំពេក" }, 413);
      } else text = String((await req.json()).text || "").slice(0, 4000);
      if (!text && !data) return json({ error: "សារទទេ" }, 400);
      await env.DB.batch([
        db("INSERT INTO msgs(sender,text,type,data) VALUES(?,?,?,?)", name, text, type, data),
        db("DELETE FROM msgs WHERE id <= (SELECT MAX(id) FROM msgs) - ?", KEEP),
      ]);
      return json({});
    }
    return json({}, 404);
  },
};
