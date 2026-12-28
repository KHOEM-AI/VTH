import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("delete for me hides only for me, delete for everyone only by the sender", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chat-"));
  copyFileSync(new URL("server.mjs", import.meta.url), join(dir, "server.mjs"));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  const srv = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: "8691" } });
  t.after(() => srv.kill());
  await new Promise((ok) => srv.stdout.once("data", ok));
  const call = (path, cookie = "", body) => fetch("http://127.0.0.1:8691" + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const reg = async (name) => (await call("/register", "", { name, password: "password123", invite: "invite-code-123" })).headers.get("set-cookie").split(";")[0];
  const a = await reg("aa"), b = await reg("bb"), c = await reg("cc");
  const poll = async (k) => (await call("/poll", k)).json();
  await call("/send", a, { to: "bb", text: "one" });
  await call("/send", a, { to: "bb", text: "two" });
  const [m1, m2] = (await poll(a)).messages;
  assert.equal((await call("/delete", c, { id: m1.id })).status, 404);
  assert.equal((await call("/delete", b, { id: m1.id, all: true })).status, 403);
  assert.equal((await call("/delete", b, { id: m1.id, all: false })).status, 200);
  const pb = await poll(b), pa = await poll(a);
  assert.deepEqual(pb.messages.map((m) => m.id), [m2.id]);
  assert.ok(pb.gone.includes(m1.id));
  assert.deepEqual(pa.messages.map((m) => m.id), [m1.id, m2.id]);
  assert.equal((await call("/delete", a, { id: m2.id, all: true })).status, 200);
  for (const k of [a, b]) {
    const p = await poll(k);
    assert.ok(!p.messages.some((m) => m.id === m2.id) && p.gone.includes(m2.id));
  }
  assert.equal((await call("/react", b, { id: m2.id, r: "love" })).status, 404);
  const html = readFileSync(new URL("index.html", import.meta.url), "utf8");
  assert.ok(html.includes("function mnOpen(") && html.includes('"/delete"'));
});
