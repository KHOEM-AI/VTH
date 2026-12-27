import test from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, copyFileSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("restore accepts good backup and rejects bad one", () => {
  const dir = mkdtempSync(join(tmpdir(), "restore-"));
  for (const f of ["backup.sh", "restore.sh", "check.mjs"]) copyFileSync(new URL(f, import.meta.url), join(dir, f));
  writeFileSync(join(dir, "start.sh"), "exit 0\n");
  const sh = (cmd) => spawnSync("bash", ["-c", cmd], { cwd: dir, env: { ...process.env, HOME: dir } }).status;
  const put = (s) => writeFileSync(join(dir, "users.json"), s);
  const got = () => readFileSync(join(dir, "users.json"), "utf8");
  const user = (n) => JSON.stringify({ [n]: { salt: "s", hash: "a".repeat(64) } });
  put(user("aa"));
  assert.equal(sh("tar czf good.tgz users.json"), 0);
  put("broken");
  assert.equal(sh("tar czf bad.tgz users.json"), 0);
  put(user("zz"));
  assert.notEqual(sh("bash restore.sh bad.tgz"), 0);
  assert.equal(got(), user("zz"));
  assert.equal(sh("bash restore.sh good.tgz"), 0);
  assert.equal(got(), user("aa"));
});
