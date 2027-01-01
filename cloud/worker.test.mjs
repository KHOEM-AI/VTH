import test from "node:test";
import assert from "node:assert";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.js";

const sq = new DatabaseSync(":memory:");
const prep = (sql) => ({ bind: (...a) => {
  const ix = [], s = sql.replace(/\?(\d+)/g, (_, n) => (ix.push(n - 1), "?"));
  const v = ix.length ? ix.map((i) => a[i]) : a, q = () => sq.prepare(s);
  return { first: async () => q().get(...v) ?? null, all: async () => ({ results: q().all(...v) }), run: async () => ({ meta: { changes: q().run(...v).changes } }) };
} });
const env = { DB: { prepare: (s) => ({ ...prep(s).bind(), bind: prep(s).bind }), batch: async (l) => { for (const x of l) await x.run(); } } };
const call = (path, body, cookie = "") => worker.fetch(new Request("https://t.test" + path, { method: body ? "POST" : "GET", headers: { cookie }, body: body && JSON.stringify(body) }), env);
const cookie = (r) => r.headers.get("set-cookie").split(";")[0];

test("recovery code resets once and ends old sessions; backup key is set once", async () => {
  sq.exec("CREATE TABLE config(k TEXT PRIMARY KEY, v TEXT); INSERT INTO config VALUES('INVITE','abc')");
  const id = "a@b.co";
  const old = cookie(await call("/register", { name: id, password: "password123", invite: "abc" }));
  assert.equal((await call("/pw-code", { password: "wrong" }, old)).status, 403);
  const { code } = await (await call("/pw-code", { password: "password123" }, old)).json();
  assert.equal((await call("/backup/key", { k: 1 }, old)).status, 200);
  assert.equal((await call("/backup/key", { k: 2 }, old)).status, 409);
  assert.equal((await (await call("/backup/list", null, old)).json()).quota, 50 * 1048576);
  assert.equal((await call("/pw-reset", { id, code: "00", password: "newpass123" })).status, 403);
  assert.equal((await call("/pw-reset", { id, code, password: "newpass123" })).status, 200);
  assert.equal((await call("/backup/list", null, old)).status, 401);
  assert.equal((await call("/login", { name: id, password: "password123" })).status, 401);
  assert.equal((await call("/login", { name: id, password: "newpass123" })).status, 200);
  assert.equal((await call("/pw-reset", { id, code, password: "other12345" })).status, 403);
});
