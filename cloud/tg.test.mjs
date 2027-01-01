import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
new Function(fs.readFileSync(new URL("./public/tg.js", import.meta.url), "utf8"))();

test("telegram parser", () => {
  const [c] = globalThis.vthTg({ id: 7, name: "មិត្ត", messages: [
    { id: 1, type: "message", from: "A", date: "2026-01-01T10:00:00", text: ["សួស្ដី ", { type: "bold", text: "បង" }] },
    { id: 2, type: "service" },
    { id: 3, type: "message", text: "", photo: "photos/a.jpg" },
  ] });
  assert.equal(c.cid, "7");
  assert.deepEqual(c.out.map((m) => m.message_id), [1, 3]);
  assert.equal(c.out[0].text, "សួស្ដី បង");
  assert.deepEqual(c.out[1].media_files, ["photos/a.jpg"]);
});

test("telegram parser rejects unknown format", () => {
  assert.throws(() => globalThis.vthTg({}));
});
