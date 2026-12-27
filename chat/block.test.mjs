import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("block stops messages and calls both ways", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chat-"));
  copyFileSync(new URL("server.mjs", import.meta.url), join(dir, "server.mjs"));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  const srv = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: "8695" } });
  t.after(() => srv.kill());
  await new Promise((ok) => srv.stdout.once("data", ok));
  const post = (path, body, cookie = "") => fetch("http://127.0.0.1:8695" + path, {
    method: "POST",
    headers: { cookie, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const reg = async (name) => (await post("/register", { name, password: "password123", invite: "invite-code-123" })).headers.get("set-cookie").split(";")[0];
  const a = await reg("aa"), b = await reg("bb");
  const both = async (status) => {
    for (const [k, to] of [[a, "bb"], [b, "aa"]]) {
      assert.equal((await post("/send", { to, text: "x" }, k)).status, status);
      assert.equal((await post("/signal", { to, data: { offer: 1 } }, k)).status, status);
    }
  };
  await post("/block", { user: "bb", block: true }, a);
  await both(403);
  await post("/block", { user: "bb", block: false }, a);
  await both(200);
});
