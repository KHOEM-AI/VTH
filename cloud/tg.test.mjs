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

test("telegram media kinds, metadata and missing files", () => {
  const [c] = globalThis.vthTg({ id: 1, messages: [
    { id: 1, type: "message", file: "voice_messages/a.ogg", media_type: "voice_message", from_id: "user5", forwarded_from: "B" },
    { id: 2, type: "message", file: "video_files/b.mp4", media_type: "video_file" },
    { id: 3, type: "message", photo: "(File not included. Change data exporting settings to download.)" },
  ] });
  assert.deepEqual(c.out.map((m) => m.type), ["audio", "video", "image"]);
  assert.equal(c.out[0].metadata.from_id, "user5");
  assert.equal(c.out[0].metadata.forwarded_from, "B");
  assert.deepEqual(c.out[2].media_files, []);
});

test("telegram messages without id stay distinct", () => {
  const [c] = globalThis.vthTg({ messages: [{ type: "message", text: "a" }, { type: "message", text: "b" }] });
  assert.notEqual(c.out[0].message_id, c.out[1].message_id);
});

test("identical telegram messages without id stay distinct", () => {
  const [c] = globalThis.vthTg({ messages: [{ type: "message", text: "a" }, { type: "message", text: "a" }] });
  assert.notEqual(c.out[0].message_id, c.out[1].message_id);
});
