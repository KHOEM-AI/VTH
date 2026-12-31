import http from "node:http";
import fs from "node:fs";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL(".", import.meta.url));
const p = (n) => dir + n;
const read = (n, d) => { try { return fs.readFileSync(p(n), "utf8"); } catch { return d; } };
const INVITE = read("pass.txt", "").trim();
const PORT = Number(process.env.PORT || 8600);
const MAX_MEDIA = 200 * 1024 * 1024, MAX_MSG = 500;
const TYPES = { "audio/webm": "weba", "audio/ogg": "ogg", "audio/mp4": "m4a", "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "video/mp4": "mp4", "video/webm": "webm" };
const MIME = Object.fromEntries(Object.entries(TYPES).map(([m, e]) => [e, m]));
fs.mkdirSync(p("media"), { recursive: true });

const users = new Map(Object.entries(JSON.parse(read("users.json", "").trim() || "{}")));
const sid = (t) => createHash("sha256").update(String(t)).digest("hex");
function saveSessions() {
  fs.writeFileSync(p("sessions.tmp"), JSON.stringify(Object.fromEntries(sessions)), { mode: 0o600 });
  fs.renameSync(p("sessions.tmp"), p("sessions.json"));
}
let stored = {};
try { stored = JSON.parse(read("sessions.json", "{}")); } catch {}
const sessions = new Map(Object.entries(stored).filter(([, v]) => v.exp > Date.now() && users.has(v.name))), seen = new Map(), inbox = new Map(), hits = new Map();
let history = read("messages.jsonl", "").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
let last = history.reduce((a, m) => Math.max(a, m.id || 0), 0);
const nextId = () => (last = Math.max(Date.now(), last + 1));
const groups = new Map(Object.entries(JSON.parse(read("groups.json", "").trim() || "{}")));
const inGroup = (g, u) => !!groups.get(g)?.members.includes(u);
const avatars = new Map(Object.entries(JSON.parse(read("avatars.json", "").trim() || "{}")));
const blocks = new Map(Object.entries(JSON.parse(read("blocks.json", "").trim() || "{}")));
const blocked = (a, b) => !!(blocks.get(a)?.includes(b) || blocks.get(b)?.includes(a));
const canSee = (m, u) => m.to ? m.from === u || m.to === u : m.group ? inGroup(m.group, u) : true;
const calls = new Map();
const live = (c, u) => c.answered ? [u, c.peer].every((n) => Date.now() - (seen.get(n) || 0) < 6e4) : Date.now() - c.at < 6e4;
function end(u) {
  const c = calls.get(u);
  if (!c) return;
  if (calls.get(c.peer)?.peer === u) calls.delete(c.peer);
  calls.delete(u);
}
function allow(from, to, d) {
  if (!users.has(to) || from === to || !d || typeof d !== "object") return false;
  if (d.offer) {
    const t = calls.get(to);
    if (t && t.peer !== from && live(t, to)) return false;
    end(from); end(to);
    calls.set(from, { peer: to, caller: true, at: Date.now() });
    calls.set(to, { peer: from, at: Date.now() });
    return true;
  }
  const c = calls.get(from);
  if (!c || c.peer !== to) return false;
  if (d.answer) {
    if (c.caller) return false;
    c.answered = calls.get(to).answered = true;
    return true;
  }
  if (d.bye) { end(from); return true; }
  return !!d.ice;
}

function store(url) {
  const m = /^data:([a-z]+\/[a-z0-9]+)(?:;[^,;]+)*;base64,(.+)$/i.exec(String(url || ""));
  if (!m || !TYPES[m[1]]) return null;
  const name = randomBytes(12).toString("hex") + "." + TYPES[m[1]];
  fs.writeFileSync(p("media/" + name), Buffer.from(m[2], "base64"), { mode: 0o600 });
  return name;
}
function save() {
  const size = (m) => { try { return m.media ? fs.statSync(p("media/" + m.media)).size : 0; } catch { return 0; } };
  let total = history.reduce((a, m) => a + size(m), 0);
  while (history.length > MAX_MSG || total > MAX_MEDIA) {
    const old = history.shift();
    total -= size(old);
    if (old.media) fs.rmSync(p("media/" + old.media), { force: true });
  }
  fs.writeFileSync(p("messages.tmp"), history.map((m) => JSON.stringify(m) + "\n").join(""), { mode: 0o600 });
  fs.renameSync(p("messages.tmp"), p("messages.jsonl"));
}
// move base64 media from the old version into files
history.forEach((m) => { const d = m.audio || m.file; if (d) m.media = store(d) || undefined; delete m.audio; delete m.file; if (!m.id) m.id = nextId(); });
save();

function limited(key, max, ms) {
  const list = (hits.get(key) || []).filter((t) => Date.now() - t < ms);
  list.push(Date.now());
  hits.set(key, list);
  return list.length > max;
}
const hash = (pw, salt) => scryptSync(pw, salt, 32);
const json = (res, code, body, head = {}) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store", ...head }); res.end(JSON.stringify(body)); };

function login(req, res, b, isNew) {
  const name = String(b.name || "").normalize("NFC").trim(), pw = String(b.password || "").slice(0, 200);
  if (limited("ip:" + (req.headers["cf-connecting-ip"] || "local"), 30, 6e5) || limited("auth:" + name + ":" + (req.headers["cf-connecting-ip"] || "local"), 10, 6e5) || limited("auth", 600, 6e5)) return json(res, 429, { error: "សាកច្រើនពេក រង់ចាំ 10 នាទី" });
  let u = users.get(name);
  if (isNew) {
    if (b.invite !== INVITE || !INVITE) return json(res, 403, { error: "លេខកូដអញ្ជើញខុស" });
    if (!/^[\p{L}\p{M}\p{N}_ -]{2,30}$/u.test(name) || pw.length < 8) return json(res, 400, { error: "ឈ្មោះ 2-30 តួ, password យ៉ាងតិច 8 តួ" });
    if (u || [...users.keys()].some((n) => n.toLowerCase() === name.toLowerCase())) return json(res, 409, { error: "ឈ្មោះនេះមានគេប្រើហើយ" });
    const salt = randomBytes(16).toString("hex");
    u = { salt, hash: hash(pw, salt).toString("hex") };
    users.set(name, u);
    fs.writeFileSync(p("users.tmp"), JSON.stringify(Object.fromEntries(users)), { mode: 0o600 });
    fs.renameSync(p("users.tmp"), p("users.json"));
  } else if (!u || !timingSafeEqual(hash(pw, u.salt), Buffer.from(u.hash, "hex"))) return json(res, 401, { error: "ឈ្មោះ ឬ password ខុស" });
  const token = randomBytes(24).toString("hex");
  sessions.set(sid(token), { name, exp: Date.now() + 7 * 864e5 });
  saveSessions();
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  json(res, 200, { name }, { "Set-Cookie": `s=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}` });
}

function enter(req, res, b) {
  const name = String(b.name || "").normalize("NFC").trim(), ip = req.headers["cf-connecting-ip"];
  if (limited("enter:" + (ip || "local"), 20, 6e5)) return json(res, 429, { error: "សាកច្រើនពេក" });
  if (ip && (!INVITE || b.invite !== INVITE)) return json(res, 403, { error: "សូមបើកតាម Link ចុះឈ្មោះ" });
  if (!/^[\p{L}\p{M}\p{N}_ -]{2,30}$/u.test(name)) return json(res, 400, { error: "ឈ្មោះ 2-30 តួ" });
  const known = [...users.keys()].find((n) => n.toLowerCase() === name.toLowerCase());
  let fresh = false; try { fresh = Date.now() - fs.statSync(p("open")).mtimeMs < 6e5; } catch {}
  if (known && ip && !(fresh && users.get(known).nameOnly)) return json(res, 409, { error: "ឈ្មោះនេះមានគេប្រើហើយ" });
  if (!known) {
    if (users.size >= 200) return json(res, 429, { error: "អ្នកប្រើពេញហើយ" });
    users.set(name, { salt: "", hash: randomBytes(32).toString("hex"), nameOnly: true });
    fs.writeFileSync(p("users.tmp"), JSON.stringify(Object.fromEntries(users)), { mode: 0o600 });
    fs.renameSync(p("users.tmp"), p("users.json"));
  }
  const token = randomBytes(24).toString("hex");
  sessions.set(sid(token), { name: known || name, exp: Date.now() + 365 * 864e5 });
  saveSessions();
  const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  json(res, 200, {}, { "Set-Cookie": `s=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000${secure}` });
}

http.createServer((req, res) => {
  const url = new URL("http://x/" + req.url.replace(/^\/+/, ""));
  const session = sessions.get(sid(/(?:^|; )s=([a-f0-9]+)/.exec(req.headers.cookie || "")?.[1]));
  const name = session && session.exp > Date.now() ? session.name : undefined;
  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(read("index.html", ""));
  }
  if (req.method === "POST" && req.headers["content-type"] === "application/json") {
    if (!name && !["/login", "/register", "/enter"].includes(url.pathname)) return json(res, 401, {});
    const parts = []; let size = 0;
    req.on("data", (c) => { size += c.length; if (size > (name ? 7.5e6 : 2000)) req.destroy(); else parts.push(c); });
    return req.on("end", () => {
      let b;
      try { b = JSON.parse(Buffer.concat(parts).toString(), (k, v) => { if (k === "toString" || k === "valueOf") throw 0; return v; }) || {}; } catch { return json(res, 400, {}); }
      if (url.pathname === "/enter") return enter(req, res, b);
      if (url.pathname === "/login" || url.pathname === "/register") return login(req, res, b, url.pathname === "/register");
      if (url.pathname === "/logout") {
        for (const [t, v] of sessions) if (v.name === name) sessions.delete(t);
        saveSessions();
        end(name); seen.delete(name); inbox.delete(name);
        return json(res, 200, {}, { "Set-Cookie": "s=; Path=/; Max-Age=0" });
      }
      if (url.pathname === "/signal" && (size > 20000 || limited("sig:" + name, 300, 6e4))) return json(res, 429, {});
      if (url.pathname === "/group") {
        const title = String(b.name || "").trim().slice(0, 30);
        const members = [...new Set([name, ...(Array.isArray(b.members) ? b.members : [])])];
        if (!title || members.length < 2 || members.length > 50 || !members.every((u) => users.has(u))) return json(res, 400, { error: "ឈ្មោះក្រុម ឬសមាជិកមិនត្រឹមត្រូវ" });
        if (groups.size >= 100 || limited("group:" + name, 5, 6e4)) return json(res, 429, { error: "បង្កើតក្រុមច្រើនពេក" });
        groups.set(randomBytes(6).toString("hex"), { name: title, members });
        fs.writeFileSync(p("groups.tmp"), JSON.stringify(Object.fromEntries(groups)), { mode: 0o600 });
        fs.renameSync(p("groups.tmp"), p("groups.json"));
        return json(res, 200, {});
      }
      if (url.pathname === "/group/edit") {
        const id = String(b.id), g = groups.get(id), user = String(b.user || "");
        if (!g || !g.members.includes(name)) return json(res, 403, {});
        if (g.members[0] !== name && !(b.remove && user === name)) return json(res, 403, { error: "មានតែម្ចាស់ក្រុមទេ" });
        if (b.remove ? !g.members.includes(user) : !users.has(user) || g.members.includes(user) || g.members.length >= 50) return json(res, 400, { error: "ឈ្មោះមិនត្រឹមត្រូវ" });
        g.members = b.remove ? g.members.filter((u) => u !== user) : [...g.members, user];
        if (!g.members.length) groups.delete(id);
        fs.writeFileSync(p("groups.tmp"), JSON.stringify(Object.fromEntries(groups)), { mode: 0o600 });
        fs.renameSync(p("groups.tmp"), p("groups.json"));
        return json(res, 200, {});
      }
      if (url.pathname === "/block") {
        const user = String(b.user || "");
        if (!users.has(user) || user === name) return json(res, 400, {});
        const list = (blocks.get(name) || []).filter((u) => u !== user);
        blocks.set(name, b.block ? [...list, user] : list);
        if (b.block && calls.get(name)?.peer === user) end(name);
        fs.writeFileSync(p("blocks.tmp"), JSON.stringify(Object.fromEntries(blocks)), { mode: 0o600 });
        fs.renameSync(p("blocks.tmp"), p("blocks.json"));
        return json(res, 200, {});
      }
      if (url.pathname === "/avatar") {
        const m = /^data:image\/jpeg;base64,([A-Za-z0-9+\/=]+)$/.exec(String(b.image || ""));
        if (!m || m[1].length > 200000) return json(res, 400, {});
        if (limited("avatar:" + name, 5, 6e4)) return json(res, 429, {});
        avatars.set(name, { v: Date.now(), d: m[1] });
        fs.writeFileSync(p("avatars.tmp"), JSON.stringify(Object.fromEntries(avatars)), { mode: 0o600 });
        fs.renameSync(p("avatars.tmp"), p("avatars.json"));
        return json(res, 200, {});
      }
      if (url.pathname === "/react") {
        const m = history.find((x) => x.id === b.id);
        if (!m || m.del || !canSee(m, name) || (m.to && blocked(m.from, m.to))) return json(res, 404, {});
        if (!["like", "dislike", "love", "pity", "sad", "kid", "girl", "boy", "wow", "angry"].includes(b.r)) return json(res, 400, {});
        if (limited("react:" + name, 60, 6e4)) return json(res, 429, {});
        const r = new Map(Object.entries(m.r || {}));
        if (r.get(name) === b.r) r.delete(name); else r.set(name, b.r);
        m.r = Object.fromEntries(r);
        save();
        return json(res, 200, {});
      }
      if (url.pathname === "/delete") {
        const m = history.find((x) => x.id === b.id);
        if (!m || m.del || !canSee(m, name)) return json(res, 404, {});
        if (limited("del:" + name, 60, 6e4)) return json(res, 429, {});
        if (b.all) {
          if (m.from !== name) return json(res, 403, {});
          if (m.media) fs.rmSync(p("media/" + m.media), { force: true });
          delete m.media;
          delete m.r;
          m.text = "(deleted)";
          m.del = 1;
        } else if (!(m.hid || []).includes(name)) m.hid = [...(m.hid || []), name];
        save();
        return json(res, 200, {});
      }
      if (url.pathname === "/react") {
        const m = history.find((x) => x.id === b.id);
        if (!m || !canSee(m, name) || (m.to && blocked(m.from, m.to))) return json(res, 404, {});
        if (!["like", "dislike", "love", "pity", "sad"].includes(b.r)) return json(res, 400, {});
        if (limited("react:" + name, 60, 6e4)) return json(res, 429, {});
        const r = new Map(Object.entries(m.r || {}));
        if (r.get(name) === b.r) r.delete(name); else r.set(name, b.r);
        m.r = Object.fromEntries(r);
        save();
        return json(res, 200, {});
      }
      if (url.pathname === "/send") {
        if (limited("send:" + name, 30, 6e4)) return json(res, 429, { error: "ផ្ញើញឹកពេក" });
        const to = b.to ? String(b.to) : undefined, group = b.group ? String(b.group) : undefined;
        if ((to && group) || (to && (to === name || !users.has(to) || blocked(name, to))) || (group && !inGroup(group, name))) return json(res, 403, {});
        const m = { id: nextId(), from: name, text: String(b.text || "").slice(0, 4000), media: store(b.file || b.audio) || undefined, to, group };
        if (!m.text && !m.media) return json(res, 400, { error: "សារទទេ" });
        history.push(m); save();
      } else if (url.pathname === "/signal") {
        if (blocked(name, b.to) || !allow(name, b.to, b.data)) return json(res, 403, {});
        const q = inbox.get(b.to) || [];
        if (users.has(b.to) && q.length < 200 && q.filter((s) => s.from === name).length < 50) inbox.set(b.to, [...q, { from: name, data: b.data }]);
      }
      json(res, 200, {});
    });
  }
  if (!name) return json(res, 401, {});
  if (url.pathname === "/poll") {
    const after = Number(url.searchParams.get("after")) || 0;
    seen.set(name, Date.now());
    const signals = inbox.get(name) || [];
    inbox.delete(name);
    return json(res, 200, { name, signals, avatars: Object.fromEntries([...avatars].map(([n, a]) => [n, a.v])), reactions: Object.fromEntries(history.filter((m) => m.r && canSee(m, name)).map((m) => [m.id, m.r])), blocked: blocks.get(name) || [], users: [...users.keys()], groups: [...groups].filter(([g]) => inGroup(g, name)).map(([g, v]) => ({ id: g, name: v.name })), gone: history.filter((m) => (m.del || (m.hid || []).includes(name)) && canSee(m, name)).map((m) => m.id).slice(-300), messages: history.filter((m) => m.id > after && canSee(m, name) && !m.del && !(m.hid || []).includes(name)), online: [...seen].filter(([, t]) => Date.now() - t < 10000).map(([n]) => n) });
  }
  if (url.pathname === "/avatar") {
    const a = avatars.get(url.searchParams.get("u"));
    if (!a) return json(res, 404, {});
    res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=31536000", "X-Content-Type-Options": "nosniff" });
    return res.end(Buffer.from(a.d, "base64"));
  }
  if (url.pathname === "/ice") {
    let turn = []; try { turn = JSON.parse(read("turn.json", "[]")); } catch {}
    return json(res, 200, [{ urls: "stun:stun.l.google.com:19302" }, ...turn]);
  }
  const f = /^\/media\/([a-f0-9]{24}\.([a-z0-9]+))$/.exec(url.pathname);
  if (f && fs.existsSync(p("media/" + f[1])) && history.some((m) => m.media === f[1] && canSee(m, name))) {
    const size = fs.statSync(p("media/" + f[1])).size;
    const r = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
    const start = r ? Number(r[1]) : 0, end = r && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    if (start > end) return json(res, 416, {});
    res.writeHead(r ? 206 : 200, { "Content-Type": MIME[f[2]], "Content-Length": end - start + 1, "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", ...(r ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}) });
    return fs.createReadStream(p("media/" + f[1]), { start, end }).pipe(res);
  }
  json(res, 404, {});
}).listen(PORT, "127.0.0.1", () => console.log("ready"));
