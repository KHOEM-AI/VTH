import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("name-only entry protects taken names", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chat-"));
  copyFileSync(new URL("server.mjs", import.meta.url), join(dir, "server.mjs"));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  const srv = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: "8694" } });
  t.after(() => srv.kill());
  await new Promise((ok) => srv.stdout.once("data", ok));
  const enter = async (invite, remote = true) => (await fetch("http://127.0.0.1:8694/enter", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(remote ? { "cf-connecting-ip": "1.2.3.4" } : {}) },
    body: JSON.stringify({ name: "aa", invite }),
  })).status;
  assert.equal(await enter("wrong"), 403);
  assert.equal(await enter("invite-code-123"), 200);
  assert.equal(await enter("invite-code-123"), 409);
  assert.equal(await enter("", false), 200);
  writeFileSync(join(dir, "open"), "");
  assert.equal(await enter("invite-code-123"), 200);
});
