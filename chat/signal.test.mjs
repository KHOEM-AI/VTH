import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("only call parties can signal", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chat-"));
  copyFileSync(new URL("server.mjs", import.meta.url), join(dir, "server.mjs"));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  const srv = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: "8697" } });
  t.after(() => srv.kill());
  await new Promise((ok) => srv.stdout.once("data", ok));
  const post = (path, body, cookie = "") => fetch("http://127.0.0.1:8697" + path, {
    method: "POST",
    headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const reg = async (name) => (await post("/register", { name, password: "password123", invite: "invite-code-123" })).headers.get("set-cookie").split(";")[0];
  const a = await reg("aa"), b = await reg("bb"), c = await reg("cc");
  const sig = async (from, to, data) => (await post("/signal", { to, data }, from)).status;
  assert.equal(await sig(a, "bb", { ice: 1 }), 403);
  assert.equal(await sig(a, "bb", { offer: 1 }), 200);
  assert.equal(await sig(a, "bb", { answer: 1 }), 403);
  assert.equal(await sig(c, "aa", { bye: true }), 403);
  assert.equal(await sig(c, "bb", { offer: 1 }), 403);
  assert.equal(await sig(b, "aa", { answer: 1 }), 200);
  assert.equal(await sig(a, "bb", { ice: 1 }), 200);
  assert.equal(await sig(b, "aa", { bye: true }), 200);
  assert.equal(await sig(a, "bb", { ice: 1 }), 403);
});
