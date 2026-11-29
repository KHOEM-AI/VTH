// Scans public/<category>/ and writes public/manifest.json for the vault UI.
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "public");
const CATEGORIES = ["photos", "videos", "audio", "documents", "code", "archive"];

function list(category) {
  const dir = resolve(root, category);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => !name.startsWith("."))
    .flatMap((name) => {
      try {
        const stat = statSync(resolve(dir, name)); // follows symlinks
        return stat.isFile() ? [{ name, size: stat.size }] : [];
      } catch {
        return []; // broken symlink
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const manifest = { generatedAt: new Date().toISOString() };
for (const category of CATEGORIES) manifest[category] = list(category);

writeFileSync(resolve(root, "manifest.json"), JSON.stringify(manifest) + "\n");
console.log("manifest.json updated:");
for (const category of CATEGORIES) {
  console.log(`  ${category.padEnd(10)} ${manifest[category].length}`);
}
