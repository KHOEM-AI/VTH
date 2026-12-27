import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "drill-"));
  for (const f of ["backup.sh", "restore.sh", "check.mjs"]) copyFileSync(new URL(f, import.meta.url), join(dir, f));
  writeFileSync(join(dir, "start.sh"), "exit 0\n");
  const sh = (cmd, env = {}) => spawnSync("bash", ["-c", cmd], { cwd: dir, encoding: "utf8", env: { ...process.env, HOME: dir, ...env } });
  const user = (n) => JSON.stringify({ [n]: { salt: "s", hash: "a".repeat(64) } });
  const put = (n) => writeFileSync(join(dir, "users.json"), user(n));
  const got = () => readFileSync(join(dir, "users.json"), "utf8");
  const leftovers = () => readdirSync(dir).filter((f) => /^(restore|rollback)\.[A-Za-z0-9]{6}$/.test(f));
  return { dir, sh, user, put, got, leftovers };
}

test("rejects damaged, unknown, traversal and link archives", () => {
  const { sh, user, put, got, leftovers } = setup();
  put("aa");
  assert.equal(sh("echo junk > damaged.tgz; echo x > extra.txt; tar czf extra.tgz users.json extra.txt").status, 0);
  assert.equal(sh("tar -P --transform='s,.*,../evil,' -czf trav.tgz users.json").status, 0);
  assert.equal(sh("mkdir s && ln -s ../users.json s/users.json && tar czf link.tgz -C s users.json").status, 0);
  for (const f of ["damaged", "extra", "trav", "link"]) assert.notEqual(sh(`bash restore.sh ${f}.tgz`).status, 0, f);
  assert.equal(got(), user("aa"));
  assert.deepEqual(leftovers(), []);
});

test("rolls back when restore fails halfway", () => {
  const { dir, sh, user, put, got, leftovers } = setup();
  mkdirSync(join(dir, "media"));
  writeFileSync(join(dir, "media", "aaaaaaaaaaaaaaaaaaaaaaaa.png"), "");
  put("aa");
  assert.equal(sh("tar czf good.tgz users.json media").status, 0);
  assert.equal(sh("mv media/aaaaaaaaaaaaaaaaaaaaaaaa.png media/bbbbbbbbbbbbbbbbbbbbbbbb.png").status, 0);
  put("zz");
  writeFileSync(join(dir, "fail.sh"), 'mv() { if [[ $1 == ./restore.* ]]; then command mv "$1" .; return 1; fi; command mv "$@"; }\n');
  const r = sh("bash restore.sh good.tgz", { BASH_ENV: join(dir, "fail.sh") });
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /↩/);
  assert.equal(got(), user("zz"));
  assert.ok(existsSync(join(dir, "media", "bbbbbbbbbbbbbbbbbbbbbbbb.png")));
  assert.ok(!existsSync(join(dir, "media", "aaaaaaaaaaaaaaaaaaaaaaaa.png")));
  assert.deepEqual(leftovers(), []);
});
