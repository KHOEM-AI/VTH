import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("chat server", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "vth-chat-"));
  for (const f of ["server.mjs", "index.html"]) copyFileSync(fileURLToPath(new URL(f, import.meta.url)), join(dir, f));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  writeFileSync(join(dir, "users.json"), "");
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: String(port) } });
  t.after(() => { server.kill(); rmSync(dir, { recursive: true, force: true }); });
  await new Promise((ok, no) => { server.stdout.once("data", ok); server.once("exit", no); });

  const base = `http://127.0.0.1:${port}`;
  let cookie = "";
  const post = (path, body) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) });
  const user = { name: "tester", password: "password123" };

  assert.equal((await fetch(base + "/poll")).status, 401);
  assert.equal((await post("/register", { ...user, invite: "wrong" })).status, 403);
  const reg = await post("/register", { ...user, invite: "invite-code-123" });
  assert.equal(reg.status, 200);
  assert.equal((await post("/login", { ...user, password: "badpassword" })).status, 401);
  cookie = reg.headers.get("set-cookie").split(";")[0];
  assert.equal((await post("/send", { text: "សួស្តី" })).status, 200);
  assert.equal((await post("/send", { file: "data:image/png;base64,iVBORw0KGgo=" })).status, 200);
  assert.equal((await post("/send", { file: "data:text/html;base64,PGI+" })).status, 400);
  const { messages } = await (await fetch(base + "/poll?after=0", { headers: { cookie } })).json();
  assert.deepEqual(messages.map((m) => m.text), ["សួស្តី", ""]);
  assert.equal((await fetch(`${base}/media/${messages[1].media}`, { headers: { cookie } })).status, 200);
  assert.equal((await fetch(`${base}/media/${messages[1].media}`)).status, 401);
  assert.equal((await post("/logout", {})).status, 200);
  assert.equal((await fetch(base + "/poll", { headers: { cookie } })).status, 401);
});
