const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY, salt TEXT, hash TEXT)",
  "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, name TEXT, exp INTEGER)",
  "CREATE TABLE IF NOT EXISTS msgs(id INTEGER PRIMARY KEY AUTOINCREMENT, sender TEXT, text TEXT, type TEXT, data BLOB)",
  "CREATE TABLE IF NOT EXISTS push(endpoint TEXT PRIMARY KEY, name TEXT)",
  "CREATE TABLE IF NOT EXISTS bk_key(name TEXT PRIMARY KEY, data TEXT)",
  "CREATE TABLE IF NOT EXISTS bk_items(name TEXT, id TEXT, meta TEXT, size INTEGER, parts INTEGER, t INTEGER, PRIMARY KEY(name,id))",
  "CREATE TABLE IF NOT EXISTS bk_parts(name TEXT, id TEXT, n INTEGER, data BLOB, PRIMARY KEY(name,id,n))",
  "CREATE TABLE IF NOT EXISTS config(k TEXT PRIMARY KEY, v TEXT)",
  "CREATE TABLE IF NOT EXISTS fcm(token TEXT PRIMARY KEY, name TEXT)",
  "CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)",
  "CREATE TABLE IF NOT EXISTS signals(id INTEGER PRIMARY KEY AUTOINCREMENT, dest TEXT, sender TEXT, data TEXT)",
  "CREATE TABLE IF NOT EXISTS seen(name TEXT PRIMARY KEY, t INTEGER)",
  "CREATE TABLE IF NOT EXISTS ids(id TEXT PRIMARY KEY, name TEXT)",
  "CREATE TABLE IF NOT EXISTS nicks(name TEXT PRIMARY KEY, nick TEXT)",
  "CREATE TABLE IF NOT EXISTS limits(k TEXT PRIMARY KEY, n INTEGER, reset INTEGER)",
  "CREATE TABLE IF NOT EXISTS avatars(name TEXT PRIMARY KEY, v INTEGER, data TEXT)",
  "CREATE TABLE IF NOT EXISTS reacts(msg INTEGER, name TEXT, r TEXT, PRIMARY KEY(msg, name))",
  "CREATE TABLE IF NOT EXISTS version(k TEXT PRIMARY KEY, v INTEGER)",
  "CREATE TABLE IF NOT EXISTS replies(msg INTEGER PRIMARY KEY, target INTEGER)",
  // private messages: a msgs row listed here belongs to two people; all others are the shared room
  "CREATE TABLE IF NOT EXISTS dm(msg INTEGER PRIMARY KEY, conv TEXT)",
  "CREATE TABLE IF NOT EXISTS blocks(name TEXT, target TEXT, PRIMARY KEY(name, target))",
  "CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, target TEXT, t INTEGER)",
  "CREATE TABLE IF NOT EXISTS recovery(name TEXT PRIMARY KEY, hash TEXT)",
];
// keys of the drawings in public/stickers.js
const STICKERS = ["like", "dislike", "heart", "hearts", "broken", "love", "smitten", "kiss", "ok", "clap", "handshake", "couple"];
const TYPES = /^(audio\/(webm|ogg|mp4|mpeg)|image\/(jpeg|png|gif|webp)|video\/(mp4|webm))$/;
const FILE = "application/octet-stream";
const MAX_FILE = 1024 * 1024, KEEP = 300;
let ready = false;

// message ids of one conversation; "" is the shared room
const IN_CONV = "SELECT m.id FROM msgs m LEFT JOIN dm d ON d.msg=m.id WHERE COALESCE(d.conv,'')=?";
// built from the signed-in name on the server, so nobody can ask for someone else's conversation
const convOf = (a, b) => b ? [a, b].sort().join("\n") : "";

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const random = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
async function hash(pw, salt, pepper) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  // low iteration count to fit the free plan CPU limit; INVITE is mixed in as a server secret
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt + pepper), iterations: 10000 }, key, 256));
}

// sign-in id = email or phone (not verified); the chat shows a short nickname, never the email/phone
const normId = (s) => {
  s = String(s || "").trim().toLowerCase();
  if (s.length <= 100 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return s;
  const d = s.replace(/[\s().-]/g, "");
  return /^\+?\d{8,15}$/.test(d) ? d : null;
};
const nickOf = (id) => id.includes("@") ? (id.split("@")[0].replace(/[^\p{L}\p{N}_-]/gu, "").slice(0, 20) || "user") : "user" + id.slice(-4);

// ---- ring a closed phone (Web Push). Keys are made once and kept in the database. ----
const b64 = (d) => btoa(typeof d === "string" ? d : String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const PUSH_HOSTS = /^https:\/\/(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;
async function vapid(db) {
  const read = () => db("SELECT v FROM kv WHERE k='vapid'").first();
  let row = await read();
  if (!row) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    const made = { jwk: await crypto.subtle.exportKey("jwk", pair.privateKey), key: b64(await crypto.subtle.exportKey("raw", pair.publicKey)) };
    await db("INSERT OR IGNORE INTO kv VALUES('vapid',?)", JSON.stringify(made)).run();
    row = await read();
  }
  return JSON.parse(row.v);
}
// ---- Firebase: wakes the Android app. The service account key is kept in the database. ----
let access = null;
async function fcmAccess(key) {
  if (access && access.exp > Date.now()) return access.token;
  const now = Math.floor(Date.now() / 1000);
  const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const signer = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const data = b64(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64(JSON.stringify({ iss: key.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signer, new TextEncoder().encode(data));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: data + "." + b64(sig) }) });
  if (!r.ok) throw new Error("google auth " + r.status);
  access = { token: (await r.json()).access_token, exp: Date.now() + 3e6 };
  return access.token;
}
async function wakeApps(db, dest) {
  const tokens = (await db("SELECT token FROM fcm WHERE name=?", dest).all()).results;
  const row = tokens.length && await db("SELECT v FROM kv WHERE k='fcmkey'").first();
  if (!row) return [];
  const key = JSON.parse(row.v), auth = "Bearer " + await fcmAccess(key);
  return Promise.all(tokens.map(async ({ token }) => {
    const r = await fetch("https://fcm.googleapis.com/v1/projects/" + key.project_id + "/messages:send", {
      method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { token, data: { check: "1" }, android: { priority: "HIGH", ttl: "60s" } } }),
    });
    if (r.status === 404) await db("DELETE FROM fcm WHERE token=?", token).run();
    return r.status === 200 ? 201 : r.status;
  }));
}
async function ringPhones(db, dest, origin) {
  const [app, web] = await Promise.all([wakeApps(db, dest).catch((e) => [String(e.message)]), webPush(db, dest, origin)]);
  return [...app, ...(web || [])];
}
async function webPush(db, dest, origin) {
  const subs = (await db("SELECT endpoint FROM push WHERE name=?", dest).all()).results;
  if (!subs.length) return;
  const { jwk, key } = await vapid(db);
  const signer = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const done = await Promise.allSettled(subs.map(async ({ endpoint }) => {
    const data = b64(JSON.stringify({ typ: "JWT", alg: "ES256" })) + "." + b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: origin }));
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer, new TextEncoder().encode(data));
    const r = await fetch(endpoint, { method: "POST", headers: { TTL: "60", Urgency: "high", Authorization: "vapid t=" + data + "." + b64(sig) + ", k=" + key } });
    if (r.status === 404 || r.status === 410) await db("DELETE FROM push WHERE endpoint=?", endpoint).run();
    return r.status;
  }));
  return done.map((x) => x.value ?? String(x.reason?.message));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname, now = Date.now();
    const db = (sql, ...a) => env.DB.prepare(sql).bind(...a);
    if (!ready) { await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s))); ready = true; }
    const limited = async (k, max, ms) => {
      const r = await db("INSERT INTO limits VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN reset<?3 THEN 1 ELSE n+1 END, reset=CASE WHEN reset<?3 THEN ?2 ELSE reset END RETURNING n", k, now + ms, now).first();
      return r.n > max;
    };
    if (req.method === "POST" && path === "/fcm-setup") {
      if (await limited("fcmtry:" + (req.headers.get("cf-connecting-ip") || ""), 5, 36e5)) return json({}, 429);
      const given = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(req.headers.get("x-setup") || "")));
      if (given !== "237c4454017c60d3972d4fdd83ebb72e5b3bb4c1245d1d90cf6f956e18b9496d") return json({}, 403);
      const k = await req.json().catch(() => null);
      if (!k?.private_key || !k.client_email || !k.project_id) return json({ error: "bad key" }, 400);
      await fcmAccess(k);
      await db("INSERT INTO kv VALUES('fcmkey',?1) ON CONFLICT(k) DO UPDATE SET v=?1", JSON.stringify(k)).run();
      return json({ ok: true });
    }
    if (req.method === "POST" && req.headers.get("origin") && req.headers.get("origin") !== url.origin) return json({}, 403);
    const token = /(?:^|; )s=([a-f0-9]+)/.exec(req.headers.get("cookie") || "")?.[1] || "";
    const name = (await db("SELECT name FROM sessions WHERE token=? AND exp>?", token, now).first())?.name;

    if (req.method === "POST" && (path === "/login" || path === "/register")) {
      const b = await req.json().catch(() => ({}));
      const pw = String(b.password || "").slice(0, 200), reg = path === "/register";
      const ip = req.headers.get("cf-connecting-ip") || "";
      if (await limited((reg ? "reg:" : "log:") + ip, reg ? 20 : 300, reg ? 36e5 : 6e5)) return json({ error: "ព្យាយាមច្រើនពេក សូមរង់ចាំបន្តិច" }, 429);
      const id = normId(b.name);
      if (!id) return json({ error: "ដាក់អ៊ីមែល ឬលេខទូរសព្ទឲ្យត្រឹមត្រូវ" }, 400);
      // password guessing: 10 wrong tries from one place, or 50 from anywhere, locks this account's sign-in for 10 minutes
      const tries = [["bad:" + id + ":" + ip, 10], ["bad:" + id, 50]];
      if (!reg) for (const [k, max] of tries) {
        if ((await db("SELECT n FROM limits WHERE k=? AND reset>?", k, now).first())?.n >= max) return json({ error: "password ខុសច្រើនដងពេក សូមរង់ចាំ ១០ នាទី" }, 429);
      }
      const row = await db("SELECT name FROM ids WHERE id=?", id).first();
      let user;
      if (reg) {
        const invite = (await db("SELECT v FROM config WHERE k='INVITE'").first())?.v;
        if (!invite || String(b.invite || "").trim().toLowerCase() !== invite.toLowerCase()) return json({ error: "លេខកូដអញ្ជើញមិនត្រឹមត្រូវ" }, 403);
        if (pw.length < 8) return json({ error: "password យ៉ាងតិច 8 តួ" }, 400);
        if (row) return json({ error: "គណនីនេះមានរួចហើយ សូមចុច ចូល" }, 409);
        const base = nickOf(id);
        user = base;
        for (let i = 1; await db("SELECT 1 FROM users WHERE name=?", user).first(); ) user = base + ++i;
        const salt = random(16);
        await env.DB.batch([
          db("INSERT INTO users VALUES(?,?,?)", user, salt, await hash(pw, salt, env.INVITE_PEPPER || "")),
          db("INSERT INTO ids VALUES(?,?)", id, user),
        ]);
      } else {
        const u = row && await db("SELECT salt,hash FROM users WHERE name=?", row.name).first();
        if (!u || u.hash !== await hash(pw, u.salt, env.INVITE_PEPPER || "")) {
          for (const [k, max] of tries) await limited(k, max, 6e5);
          return json({ error: "អ៊ីមែល/លេខទូរសព្ទ ឬ password ខុស" }, 401);
        }
        user = row.name;
      }
      const t = random(24);
      await db("INSERT INTO sessions VALUES(?,?,?)", t, user, now + 365 * 864e5).run();
      return json({ name: user }, 200, { "Set-Cookie": `s=${t}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=31536000` });
    }
    const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
    if (req.method === "POST" && path === "/pw-reset") {
      const b = await req.json().catch(() => ({})), id = normId(b.id), pw = String(b.password || "").slice(0, 200);
      if (await limited("reset:" + (req.headers.get("cf-connecting-ip") || ""), 10, 36e5) || await limited("reset:" + id, 20, 36e5)) return json({ error: "ព្យាយាមច្រើនពេក សូមរង់ចាំ" }, 429);
      if (pw.length < 8) return json({ error: "password យ៉ាងតិច 8 តួ" }, 400);
      const who = (await db("SELECT name FROM ids WHERE id=?", id).first())?.name || "";
      const used = await db("DELETE FROM recovery WHERE name=? AND hash=? RETURNING name", who, await sha(String(b.code || "").trim().toLowerCase())).first();
      if (!used) return json({ error: "ព័ត៌មាន ឬលេខកូដមិនត្រឹមត្រូវ" }, 403);
      const salt = random(16);
      await env.DB.batch([
        db("UPDATE users SET salt=?, hash=? WHERE name=?", salt, await hash(pw, salt, env.INVITE_PEPPER || ""), who),
        db("DELETE FROM sessions WHERE name=?", who), db("DELETE FROM push WHERE name=?", who),
        db("DELETE FROM fcm WHERE name=?", who), db("DELETE FROM limits WHERE k=?", "bad:" + id),
      ]);
      return json({});
    }
    if (!name) return json({}, 401);
    if (req.method === "POST" && path === "/pw-code") {
      const b = await req.json().catch(() => ({}));
      if (await limited("code:" + name, 5, 6e5)) return json({ error: "ព្យាយាមច្រើនពេក សូមរង់ចាំ" }, 429);
      const u = await db("SELECT salt,hash FROM users WHERE name=?", name).first();
      if (!u || u.hash !== await hash(String(b.password || "").slice(0, 200), u.salt, env.INVITE_PEPPER || "")) return json({ error: "password ខុស" }, 403);
      const code = random(16);
      await db("INSERT OR REPLACE INTO recovery VALUES(?,?)", name, await sha(code)).run();
      return json({ code });
    }
    const hidden = async (id) => {
      const d = await db("SELECT conv FROM dm WHERE msg=?", id).first();
      return !!d && !d.conv.split("\n").includes(name);
    };
    const isUser = async (u) => u !== name && !!await db("SELECT 1 FROM users WHERE name=?", u).first();
    const blocked = async (u) => !!await db("SELECT 1 FROM blocks WHERE (name=?1 AND target=?2) OR (name=?2 AND target=?1)", name, u).first();

    if (req.method === "POST" && path === "/nick") {
      const b = await req.json().catch(() => ({}));
      const nick = String(b.nick || "").normalize("NFC").trim();
      if (!/^[\p{L}\p{M}\p{N}_ \u200b-]{2,30}$/u.test(nick)) return json({ error: "ឈ្មោះ 2-30 តួ (អក្សរ ឬលេខ)" }, 400);
      if (await limited("nick:" + name, 10, 6e5)) return json({ error: "ប្ដូរញឹកពេក សូមរង់ចាំ" }, 429);
      // nobody may take another person's name
      const low = nick.toLowerCase();
      const all = (await db("SELECT name, name AS n FROM users UNION ALL SELECT name, nick AS n FROM nicks").all()).results;
      if (all.some((x) => x.name !== name && x.n.toLowerCase() === low)) return json({ error: "ឈ្មោះនេះមានគេប្រើហើយ" }, 409);
      await db("INSERT INTO nicks VALUES(?1,?2) ON CONFLICT(name) DO UPDATE SET nick=?2", name, nick).run();
      return json({});
    }
    if (path === "/poll") {
      await db("INSERT INTO seen VALUES(?1,?2) ON CONFLICT(name) DO UPDATE SET t=?2 WHERE t<?3", name, now, now - 20000).run();
      const after = Number(url.searchParams.get("after")) || 0;
      const other = url.searchParams.get("with") || "";
      if (other && !await isUser(other)) return json({}, 400);
      const conv = convOf(name, other);
      const [messages, signals, online, avatars] = await env.DB.batch([
        db("SELECT m.id, m.sender AS \"from\", m.text, m.type, length(m.data) AS size, o.id AS reply, o.sender AS rfrom, substr(o.text,1,80) AS rtext FROM msgs m LEFT JOIN replies r ON r.msg=m.id LEFT JOIN msgs o ON o.id=r.target LEFT JOIN dm d ON d.msg=m.id WHERE m.id>? AND COALESCE(d.conv,'')=? ORDER BY m.id", after, conv),
        db("DELETE FROM signals WHERE dest=? AND 1=? RETURNING id, sender, data", name, url.searchParams.get("sig") === "0" ? 0 : 1),
        db("SELECT name FROM seen WHERE t>?", now - 45000),
        db("SELECT name, v FROM avatars"),
      ]);
      // reactions are sent only when they changed, so polling stays cheap on the free plan
      const rv = (await db("SELECT v FROM version WHERE k='reacts'").first())?.v || 0;
      let reactions;
      if (rv !== Number(url.searchParams.get("rv") ?? -1)) {
        reactions = {};
        for (const x of (await db("SELECT msg, name, r FROM reacts WHERE msg IN (" + IN_CONV + ")", conv).all()).results) (reactions[x.msg] ||= {})[x.name] = x.r;
      }
      // ids still on the server, sent only after a delete, so other phones drop the message too
      const dv = (await db("SELECT v FROM version WHERE k='dels'").first())?.v || 0;
      let ids;
      if (dv !== Number(url.searchParams.get("dv") ?? -1)) ids = (await db(IN_CONV, conv).all()).results.map((x) => x.id);
      const [users, convs, mine] = await env.DB.batch([
        db("SELECT name FROM users WHERE name<>? ORDER BY name", name),
        db("SELECT conv, MAX(msg) AS last FROM dm WHERE instr(char(10)||conv||char(10), char(10)||?||char(10))>0 GROUP BY conv", name),
        db("SELECT target FROM blocks WHERE name=?", name),
      ]);
      const nicks = Object.fromEntries((await db("SELECT name, nick FROM nicks").all()).results.map((x) => [x.name, x.nick]));
      return json({
        nicks, with: other, users: users.results.map((u) => u.name), blocked: mine.results.map((b) => b.target),
        convs: Object.fromEntries(convs.results.map((c) => [c.conv.split("\n").find((n) => n !== name), c.last])),
        dv, ids, rv, reactions, name, messages: messages.results, online: online.results.map((r) => r.name),
        avatars: Object.fromEntries(avatars.results.map((a) => [a.name, a.v])),
        signals: signals.results.sort((a, b) => a.id - b.id).map((s) => ({ from: s.sender, data: JSON.parse(s.data) })).filter((s) => !s.data.offer || now - (s.data.t || 0) < 60000),
      });
    }
    const media = /^\/media\/(\d+)$/.exec(path);
    if (media) {
      const m = await db("SELECT type,text,data FROM msgs WHERE id=?", Number(media[1])).first();
      if (!m?.type || await hidden(Number(media[1]))) return json({}, 404);
      const headers = { "Content-Type": m.type, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-cache" };
      // documents are only ever downloaded, never opened as a page of this site
      if (m.type === FILE) headers["Content-Disposition"] = "attachment; filename*=UTF-8''" + encodeURIComponent(m.text).replace(/['()*]/g, "_");
      return new Response(new Uint8Array(m.data), { headers });
    }
    if (path === "/avatar" && req.method === "GET") {
      const a = await db("SELECT data FROM avatars WHERE name=?", url.searchParams.get("u") || "").first();
      if (!a) return json({}, 404);
      return new Response(Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0)), { headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=31536000" } });
    }
    if (path === "/pushkey") return json({ key: (await vapid(db)).key });
    if (path === "/testpush" && req.method === "POST") {
      await db("INSERT INTO kv VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2", "test:" + name, String(now)).run();
      return json({ sent: await ringPhones(db, name, url.origin) || [] });
    }
    if (path === "/caller") {
      await db("INSERT INTO kv VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2", "poll:" + name, String(now)).run();
      const test = await db("SELECT v FROM kv WHERE k=?", "test:" + name).first();
      if (test && now - Number(test.v) < 30000) return json({ test: true });
      // newest message from someone else that this person may see
      const last = (await db("SELECT m.id FROM msgs m LEFT JOIN dm d ON d.msg=m.id WHERE m.sender<>?1 AND (d.conv IS NULL OR instr(char(10)||d.conv||char(10), char(10)||?1||char(10))>0) ORDER BY m.id DESC LIMIT 1", name).first())?.id || 0;
      const row = await db("SELECT v FROM kv WHERE k=?", "call:" + name).first();
      const c = row && JSON.parse(row.v);
      const recent = async (k) => now - Number((await db("SELECT v FROM kv WHERE k=?", k + name).first())?.v || 0) < 15000;
      if (!c || now - c.t > 60000) return json({ from: null, last, missed: await recent("missed:"), react: await recent("react:") });
      const nick = await db("SELECT nick FROM nicks WHERE name=?", c.from).first();
      return json({ from: nick?.nick || c.from, id: c.from, video: c.video, t: c.t, last });
    }
    if (path === "/fcm" && req.method === "POST") {
      const t = String((await req.json().catch(() => ({}))).token || "");
      if (!/^[\w:.-]{20,500}$/.test(t)) return json({}, 400);
      await db("INSERT INTO fcm VALUES(?1,?2) ON CONFLICT(token) DO UPDATE SET name=?2", t, name).run();
      return json({});
    }
    if (path === "/subscribe" && req.method === "POST") {
      const endpoint = String((await req.json().catch(() => ({}))).endpoint || "");
      if (endpoint.length > 1000 || !PUSH_HOSTS.test(endpoint)) return json({ error: "bad endpoint" }, 400);
      await db("INSERT INTO push VALUES(?1,?2) ON CONFLICT(endpoint) DO UPDATE SET name=?2", endpoint, name).run();
      return json({});
    }
    if (path === "/ice") {
      const base = [{ urls: "stun:stun.l.google.com:19302" }, ...JSON.parse(env.TURN || "[]")];
      try {
        const cfg = Object.fromEntries((await db("SELECT k,v FROM config WHERE k IN ('TURN_ID','TURN_TOKEN')").all()).results.map((r) => [r.k, r.v]));
        if (cfg.TURN_ID && cfg.TURN_TOKEN) {
          const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${cfg.TURN_ID}/credentials/generate-ice-servers`, { method: "POST", headers: { Authorization: "Bearer " + cfg.TURN_TOKEN, "Content-Type": "application/json" }, body: '{"ttl":86400}' });
          if (r.ok) base.push(...[(await r.json()).iceServers].flat().map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => !u.includes(":53")) })));
        }
      } catch { /* calls still try a direct connection */ }
      return json(base);
    }
    if (path.startsWith("/backup/")) {
      const QUOTA = 100 * 1048576, id = url.searchParams.get("id") || "", n = Number(url.searchParams.get("n"));
      const used = async () => (await db("SELECT COALESCE(SUM(LENGTH(data)),0) s FROM bk_parts WHERE name=?", name).first()).s;
      if (path === "/backup/list") {
        const items = (await db("SELECT id,meta,size,parts,t FROM bk_items WHERE name=? ORDER BY t DESC", name).all()).results;
        return json({ items, key: (await db("SELECT data FROM bk_key WHERE name=?", name).first())?.data || null, used: await used(), quota: QUOTA });
      }
      if (path === "/backup/part" && req.method === "GET") {
        const r = await db("SELECT data FROM bk_parts WHERE name=? AND id=? AND n=?", name, id, n).first();
        return r ? new Response(new Uint8Array(r.data), { headers: { "Cache-Control": "no-store" } }) : json({}, 404);
      }
      if (req.method !== "POST") return json({}, 404);
      if (path === "/backup/key") {
        const t = await req.text();
        if (t.length > 2000) return json({}, 413);
        if (!(await db("INSERT OR IGNORE INTO bk_key VALUES(?,?)", name, t).run()).meta.changes) return json({ error: "មាន password Backup រួចហើយ សូមចុច បើក ម្ដងទៀត" }, 409);
        return json({});
      }
      if (path === "/backup/rekey") {
        const t = await req.text();
        if (t.length > 2000 || !t.includes('"rc"')) return json({}, 400);
        await db("UPDATE bk_key SET data=? WHERE name=?", t, name).run();
        return json({});
      }
      if (path === "/backup/part") {
        const data = await req.arrayBuffer();
        if (!/^[a-f0-9]{64}$/.test(id) || !Number.isInteger(n) || n < 0 || n > 30 || data.byteLength > 1000028) return json({}, 400);
        const old = (await db("SELECT LENGTH(data) s FROM bk_parts WHERE name=? AND id=? AND n=?", name, id, n).first())?.s || 0;
        if (await used() - old + data.byteLength > QUOTA) return json({ error: "ពេញហើយ (100 MB)" }, 413);
        await db("INSERT OR REPLACE INTO bk_parts VALUES(?,?,?,?)", name, id, n, data).run();
        return json({});
      }
      if (path === "/backup/commit") {
        const b = await req.json().catch(() => ({}));
        if (!/^[a-f0-9]{64}$/.test(b?.id) || !Number.isInteger(b.parts) || b.parts < 1 || b.parts > 31 || !Number.isInteger(b.size) || b.size < 0 || b.size > 25 * 1048576 || typeof b.meta !== "string") return json({ error: "ទិន្នន័យ commit មិនត្រឹមត្រូវ" }, 400);
        const got = await db("SELECT COUNT(*) c, COALESCE(SUM(LENGTH(data)),0) s FROM bk_parts WHERE name=? AND id=? AND n<?", name, b.id, b.parts).first();
        if (!b.parts || got.c !== b.parts || got.s !== b.size + 28 * b.parts || String(b.meta).length > 4000) return json({ error: "upload មិនពេញ" }, 400);
        await db("INSERT OR REPLACE INTO bk_items VALUES(?,?,?,?,?,?)", name, String(b.id), String(b.meta), Number(b.size) || 0, b.parts, now).run();
        return json({});
      }
      if (path === "/backup/delete") {
        await env.DB.batch([db("DELETE FROM bk_items WHERE name=? AND id=?", name, id), db("DELETE FROM bk_parts WHERE name=? AND id=?", name, id)]);
        return json({});
      }
      return json({}, 404);
    }
    if (req.method !== "POST") return json({}, 404);

    if (path === "/logout") {
      await env.DB.batch([db("DELETE FROM sessions WHERE name=?", name), db("DELETE FROM seen WHERE name=?", name), db("DELETE FROM push WHERE name=?", name), db("DELETE FROM fcm WHERE name=?", name)]);
      return json({}, 200, { "Set-Cookie": "s=; Path=/; Max-Age=0" });
    }
    if (path === "/avatar") {
      const b = await req.json().catch(() => ({}));
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+\/]+=*)$/.exec(String(b.image || ""));
      if (!m || m[1].length > 200000) return json({ error: "រូបមិនត្រឹមត្រូវ ឬធំពេក" }, 400);
      if (await limited("avatar:" + name, 5, 6e4)) return json({ error: "ប្ដូររូបញឹកពេក" }, 429);
      await db("INSERT INTO avatars VALUES(?1,?2,?3) ON CONFLICT(name) DO UPDATE SET v=?2, data=?3", name, now, m[1]).run();
      return json({});
    }
    if (path === "/signal") {
      const raw = await req.text();
      if (raw.length > 20000) return json({}, 413);
      if (await limited("signal:" + name, 300, 6e4)) return json({}, 429);
      let b;
      try { b = JSON.parse(raw); } catch { return json({}, 400); }
      if (!b?.data) return json({}, 400);
      if (await blocked(String(b.to))) return json({}, 403);
      const dest = String(b.to);
      if (b.data.offer) b.data.t = now;
      await db("INSERT INTO signals(dest,sender,data) SELECT name,?,? FROM users WHERE name=?", name, JSON.stringify(b.data), dest).run();
      if (b.data.offer) {
        await db("INSERT INTO kv VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2", "call:" + dest, JSON.stringify({ from: name, t: now, video: !!b.data.video })).run();
        await ringPhones(db, dest, url.origin);
      } else if (b.data.bye || b.data.answer) {
        // the call was given up (tell the phone that rang) or answered
        const mine = b.data.bye ? dest : name, other = b.data.bye ? name : dest;
        const row = await db("SELECT v FROM kv WHERE k=?", "call:" + mine).first();
        if (row && JSON.parse(row.v).from === other) {
          await db("DELETE FROM kv WHERE k=?", "call:" + mine).run();
          if (b.data.bye) {
            await db("INSERT INTO kv VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2", "missed:" + mine, String(now)).run();
            await ringPhones(db, mine, url.origin);
          }
        }
      }
      return json({});
    }
    if (path === "/delete") {
      const b = await req.json().catch(() => ({}));
      const id = Number(b.id) || 0;
      if (!await db("SELECT 1 FROM msgs WHERE id=? AND sender=?", id, name).first()) return json({ error: "លុបបានតែសាររបស់ខ្លួន" }, 403);
      await env.DB.batch([
        db("DELETE FROM msgs WHERE id=?", id),
        db("DELETE FROM reacts WHERE msg=?", id),
        db("DELETE FROM replies WHERE msg=?", id),
        db("DELETE FROM dm WHERE msg=?", id),
        db("INSERT INTO version VALUES('dels',1) ON CONFLICT(k) DO UPDATE SET v=v+1"),
      ]);
      return json({});
    }
    if (path === "/block" || path === "/report") {
      const b = await req.json().catch(() => ({}));
      const other = String(b.user || "");
      if (!await isUser(other)) return json({}, 400);
      if (await limited("block:" + name, 20, 6e4)) return json({ error: "ចុចញឹកពេក" }, 429);
      if (path === "/report") await db("INSERT INTO reports(name,target,t) VALUES(?,?,?)", name, other, now).run();
      else if (b.on) await db("INSERT OR IGNORE INTO blocks VALUES(?,?)", name, other).run();
      else await db("DELETE FROM blocks WHERE name=? AND target=?", name, other).run();
      return json({});
    }
    if (path === "/react") {
      const b = await req.json().catch(() => ({}));
      if (!STICKERS.includes(b.r)) return json({}, 400);
      if (await limited("react:" + name, 60, 6e4)) return json({ error: "ចុចញឹកពេក" }, 429);
      const id = Number(b.id) || 0;
      if (!await db("SELECT 1 FROM msgs WHERE id=?", id).first() || await hidden(id)) return json({}, 404);
      const conv = (await db("SELECT conv FROM dm WHERE msg=?", id).first())?.conv;
      if (conv && await blocked(conv.split("\n").find((n) => n !== name))) return json({ error: "មិនអាចធ្វើបាន (បាន Block)" }, 403);
      const old = await db("SELECT r FROM reacts WHERE msg=? AND name=?", id, name).first();
      await env.DB.batch([
        // the same choice again takes the reaction back
        old?.r === b.r ? db("DELETE FROM reacts WHERE msg=? AND name=?", id, name)
          : db("INSERT INTO reacts VALUES(?1,?2,?3) ON CONFLICT(msg,name) DO UPDATE SET r=?3", id, name, b.r),
        db("INSERT INTO version VALUES('reacts',1) ON CONFLICT(k) DO UPDATE SET v=v+1"),
      ]);
      const owner = (await db("SELECT sender FROM msgs WHERE id=?", id).first())?.sender;
      if (owner && owner !== name && old?.r !== b.r) {
        await db("INSERT INTO kv VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=?2", "react:" + owner, String(now)).run();
        await ringPhones(db, owner, url.origin);
      }
      return json({});
    }
    if (path === "/send" || path === "/upload") {
      if (await limited("send:" + name, 30, 6e4)) return json({ error: "ផ្ញើញឹកពេក" }, 429);
      let text = "", type = null, data = null, reply = 0;
      const other = url.searchParams.get("with") || "";
      if (other && !await isUser(other)) return json({ error: "រកអ្នកទទួលមិនឃើញ" }, 400);
      if (other && await blocked(other)) return json({ error: "មិនអាចផ្ញើបាន (បាន Block)" }, 403);
      const conv = convOf(name, other);
      if (path === "/upload") {
        type = (req.headers.get("content-type") || "").split(";")[0];
        if (!TYPES.test(type) && type !== FILE) type = FILE;
        if (type === FILE) {
          try { text = decodeURIComponent(req.headers.get("x-name") || ""); } catch {}
          text = text.replace(/[\u0000-\u001f\/\\]/g, "_").slice(-100).toWellFormed() || "file";
        }
        if (Number(req.headers.get("content-length")) > MAX_FILE) return json({ error: "ឯកសារធំពេក (≤1 MB)" }, 400);
        data = await req.arrayBuffer();
        if (data.byteLength > MAX_FILE) return json({ error: "ធំពេក" }, 413);
      } else {
        const b = await req.json().catch(() => null);
        if (!b) return json({}, 400);
        if (b.sticker !== undefined) {
          if (!STICKERS.includes(b.sticker)) return json({}, 400);
          type = "sticker"; text = b.sticker;
        } else text = String(b.text || "").slice(0, 4000);
        reply = Number(b.reply) || 0;
      }
      if (!text && !data) return json({ error: "សារទទេ" }, 400);
      await env.DB.batch([
        db("INSERT INTO msgs(sender,text,type,data) VALUES(?,?,?,?)", name, text, type, data),
        ...(conv ? [db("INSERT INTO dm VALUES(last_insert_rowid(),?)", conv)] : []),
        ...(reply ? [db("INSERT INTO replies SELECT last_insert_rowid(), id FROM (" + IN_CONV + ") WHERE id=?", conv, reply)] : []),
        // each conversation keeps its own last messages, so a busy room never pushes out private history
        db("DELETE FROM msgs WHERE id IN (" + IN_CONV + " ORDER BY m.id DESC LIMIT -1 OFFSET ?)", conv, KEEP),
        ...["dm", "reacts", "replies"].map((t) => db("DELETE FROM " + t + " WHERE msg NOT IN (SELECT id FROM msgs)")),
      ]);
      const to = other ? [other] : (await db("SELECT name FROM (SELECT name FROM push UNION SELECT name FROM fcm) WHERE name<>?1 AND name NOT IN (SELECT name FROM blocks WHERE target=?1)", name).all()).results.map((x) => x.name);
      await Promise.allSettled(to.map((u) => ringPhones(db, u, url.origin)));
      return json({});
    }
    return json({}, 404);
  },
};
