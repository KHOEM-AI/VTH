import fs from "node:fs";
const read = (f) => { const p = process.argv[2] + "/" + f; return fs.existsSync(p) ? fs.readFileSync(p, "utf8").trim() : ""; };
const need = (ok, what) => { if (!ok) { console.error("✘ Backup មិនត្រឹមត្រូវ៖ " + what); process.exit(1); } };
const users = JSON.parse(read("users.json") || "{}");
need(Object.keys(users).length, "គ្មាន Account");
need(Object.values(users).every((u) => typeof u?.salt === "string" && /^[a-f0-9]{64}$/.test(u.hash)), "users.json");
need(Object.values(JSON.parse(read("groups.json") || "{}")).every((g) => typeof g?.name === "string" && Array.isArray(g.members)), "groups.json");
need(Object.values(JSON.parse(read("blocks.json") || "{}")).every(Array.isArray), "blocks.json");
for (const line of read("messages.jsonl").split("\n").filter(Boolean)) {
  const m = JSON.parse(line);
  need(Number.isFinite(m.id) && typeof m.from === "string", "messages.jsonl");
}
