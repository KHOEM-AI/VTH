import test from "node:test";
import assert from "node:assert";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.js";

const sq = new DatabaseSync(":memory:");
const prep = (sql) => ({ bind: (...a) => {
  const ix = [], s = sql.replace(/\?(\d+)/g, (_, n) => (ix.push(n - 1), "?"));
  const v = (ix.length ? ix.map((i) => a[i]) : a).map((x) => x instanceof ArrayBuffer ? new Uint8Array(x) : x), q = () => sq.prepare(s);
  return { first: async () => q().get(...v) ?? null, all: async () => ({ results: q().all(...v) }), run: async () => ({ meta: { changes: q().run(...v).changes } }) };
} });
const env = { DB: { prepare: (s) => ({ ...prep(s).bind(), bind: prep(s).bind }), batch: async (l) => { for (const x of l) await x.run(); } } };
const post = (path, body, cookie = "") => worker.fetch(new Request("https://t.test" + path, { method: "POST", headers: { cookie }, body }), env);

test("backup commit checks size; replacing a part does not double count", async () => {
  sq.exec("CREATE TABLE config(k TEXT PRIMARY KEY, v TEXT); INSERT INTO config VALUES('INVITE','abc')");
  const user = "a@b.co", id = "a".repeat(64);
  const r = await post("/register", JSON.stringify({ name: user, password: "password123", invite: "abc" }));
  const c = r.headers.get("set-cookie").split(";")[0];
  const part = (n) => post("/backup/part?id=" + id + "&n=" + n, new Uint8Array(33), c);
  const commit = (size) => post("/backup/commit", JSON.stringify({ id, meta: "m", size, parts: 1 }), c);
  assert.equal((await part(0)).status, 200);
  assert.equal((await commit(4)).status, 400);
  assert.equal((await commit(5)).status, 200);
  sq.prepare("INSERT INTO bk_parts VALUES(?,?,0,zeroblob(?))").run(sq.prepare("SELECT name FROM bk_parts WHERE id=?").get(id).name, "b".repeat(64), 50 * 1048576 - 33);
  assert.equal((await part(0)).status, 200);
  assert.equal((await part(1)).status, 413);
});
