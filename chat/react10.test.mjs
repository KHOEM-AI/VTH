import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const KEYS = ["like", "dislike", "love", "pity", "sad", "kid", "girl", "boy", "wow", "angry"];

test("ten reactions: all accepted, unknown refused, page draws each one as SVG", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chat-"));
  copyFileSync(new URL("server.mjs", import.meta.url), join(dir, "server.mjs"));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  const srv = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: "8692" } });
  t.after(() => srv.kill());
  await new Promise((ok) => srv.stdout.once("data", ok));
  const call = (path, cookie = "", body) => fetch("http://127.0.0.1:8692" + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const reg = async (name) => (await call("/register", "", { name, password: "password123", invite: "invite-code-123" })).headers.get("set-cookie").split(";")[0];
  const a = await reg("aa"), b = await reg("bb");
  const poll = async (k) => (await call("/poll", k)).json();
  await call("/send", a, { to: "bb", text: "hi" });
  const [m] = (await poll(a)).messages;
  for (const k of KEYS) {
    assert.equal((await call("/react", b, { id: m.id, r: k })).status, 200, k);
    assert.equal((await poll(a)).reactions[m.id].bb, k);
  }
  assert.equal((await call("/react", b, { id: m.id, r: "nope" })).status, 400);
  const html = readFileSync(new URL("index.html", import.meta.url), "utf8");
  for (const k of KEYS) assert.ok(html.includes(k + ": "), k);
  assert.ok(!html.includes("const FACES"));
});
