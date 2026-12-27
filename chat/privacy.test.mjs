import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("private and group messages stay private", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "chat-"));
  copyFileSync(new URL("server.mjs", import.meta.url), join(dir, "server.mjs"));
  writeFileSync(join(dir, "pass.txt"), "invite-code-123");
  const srv = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...process.env, PORT: "8699" } });
  t.after(() => srv.kill());
  await new Promise((ok) => srv.stdout.once("data", ok));
  const call = (path, cookie = "", body) => fetch("http://127.0.0.1:8699" + path, {
    method: body ? "POST" : "GET",
    headers: { cookie, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const reg = async (name) => (await call("/register", "", { name, password: "password123", invite: "invite-code-123" })).headers.get("set-cookie").split(";")[0];
  const a = await reg("aa"), b = await reg("bb"), c = await reg("cc");
  const poll = async (k) => (await call("/poll", k)).json();
  await call("/send", a, { to: "bb", file: "data:image/png;base64,AAAA" });
  const [m] = (await poll(b)).messages;
  assert.equal((await poll(c)).messages.length, 0);
  assert.equal((await call("/media/" + m.media, b)).status, 200);
  assert.equal((await call("/media/" + m.media, c)).status, 404);
  await call("/group", a, { name: "g1", members: ["bb"] });
  const [g] = (await poll(a)).groups;
  assert.equal((await call("/send", c, { group: g.id, text: "x" })).status, 403);
  await call("/send", a, { group: g.id, text: "hi" });
  assert.equal((await poll(b)).messages.length, 2);
  assert.equal((await poll(c)).messages.length, 0);
  const edit = async (k, user, remove) => (await call("/group/edit", k, { id: g.id, user, remove })).status;
  assert.equal(await edit(b, "cc"), 403);
  assert.equal(await edit(a, "cc"), 200);
  assert.equal((await poll(c)).messages.length, 1);
  assert.equal(await edit(a, "cc", true), 200);
  assert.equal((await poll(c)).messages.length, 0);
});
