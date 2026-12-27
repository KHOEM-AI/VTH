import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("bad input, duplicate names, signal cap", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chat-"));
  copyFileSync(new URL("server.mjs", import.meta.url), join(dir, "server.mjs"));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  const srv = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: "8698" } });
  t.after(() => srv.kill());
  await new Promise((ok) => srv.stdout.once("data", ok));
  const call = (path, body, cookie = "") => fetch("http://127.0.0.1:8698" + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const reg = (name) => call("/register", { name, password: "password123", invite: "invite-code-123" });
  assert.equal((await call("/login", { name: { toString: 1 } })).status, 400);
  assert.equal((await call("//")).status, 200);
  const cookie = async (name) => (await reg(name)).headers.get("set-cookie").split(";")[0];
  const a = await cookie("aa"), b = await cookie("bb");
  assert.equal((await reg("AA")).status, 409);
  await call("/signal", { to: "bb", data: { offer: 1 } }, a);
  for (let i = 0; i < 60; i++) await call("/signal", { to: "bb", data: { ice: i } }, a);
  assert.equal((await (await call("/poll", null, b)).json()).signals.length, 50);
});
