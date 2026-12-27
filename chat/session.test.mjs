import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("sessions survive restart, logout stays logged out", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chat-"));
  copyFileSync(new URL("server.mjs", import.meta.url), join(dir, "server.mjs"));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  let srv;
  const start = async () => {
    srv = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: "8696" } });
    await new Promise((ok) => srv.stdout.once("data", ok));
  };
  const restart = async () => {
    await new Promise((ok) => { srv.once("exit", ok); srv.kill(); });
    await start();
  };
  t.after(() => srv.kill());
  const call = (path, cookie, body) => fetch("http://127.0.0.1:8696" + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "Content-Type": "application/json", Connection: "close" },
    body: body && JSON.stringify(body),
  });
  await start();
  const r = await call("/register", "", { name: "aa", password: "password123", invite: "invite-code-123" });
  const c = r.headers.get("set-cookie").split(";")[0];
  await restart();
  assert.equal((await call("/poll", c)).status, 200);
  await call("/logout", c, {});
  await restart();
  assert.equal((await call("/poll", c)).status, 401);
});
