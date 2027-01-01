import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
new Function(fs.readFileSync(new URL("./public/wa.js", import.meta.url), "utf8"))();

test("whatsapp android and iphone formats", () => {
  const a = globalThis.vthWa("12/31/26, 9:15 PM - Messages are encrypted\n12/31/26, 9:16 PM - A: សួស្ដី\nបន្ទាត់ពីរ\n12/31/26, 9:17 PM - A: IMG-1.jpg (file attached)", "x");
  assert.equal(a.length, 2);
  assert.equal(a[0].text, "សួស្ដី\nបន្ទាត់ពីរ");
  assert.equal(a[1].type, "image");
  const b = globalThis.vthWa("[31/12/2026, 21:15:03] B: <attached: v.mp4>", "y");
  assert.equal(b[0].from, "B");
  assert.equal(b[0].type, "video");
});

test("whatsapp rejects unknown format", () => {
  assert.throws(() => globalThis.vthWa("hello", "x"));
});
