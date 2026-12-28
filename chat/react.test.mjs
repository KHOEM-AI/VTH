import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("reactions toggle and respect privacy", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chat-"));
  copyFileSync(new URL("server.mjs", import.meta.url), join(dir, "server.mjs"));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  const srv = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: "8693" } });
  t.after(() => srv.kill());
  await new Promise((ok) => srv.stdout.once("data", ok));
  const call = (path, cookie = "", body) => fetch("http://127.0.0.1:8693" + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const reg = async (name) => (await call("/register", "", { name, password: "password123", invite: "invite-code-123" })).headers.get("set-cookie").split(";")[0];
  const a = await reg("aa"), b = await reg("bb"), c = await reg("cc");
  const poll = async (k) => (await call("/poll", k)).json();
  await call("/send", a, { to: "bb", text: "hi" });
  const [m] = (await poll(a)).messages;
  const react = async (k) => (await call("/react", k, { id: m.id, r: "love" })).status;
  assert.equal(await react(c), 404);
  assert.equal(await react(b), 200);
  assert.deepEqual((await poll(a)).reactions[m.id], { bb: "love" });
  assert.equal((await poll(c)).reactions[m.id], undefined);
  assert.equal(await react(b), 200);
  assert.deepEqual((await poll(a)).reactions[m.id], {});
});
