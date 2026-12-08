// Mutation proof for check:styles-text S11: move the seam to the brief's literal cut (song-controls ends on
// `.song-list,`, lists starts at `.setlists {`), run the check, restore both files from memory.
// Usage: node mutate-seam.mjs [tree]   Exit 0 when the mutant is caught (check exits 1) and the restore is exact.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tree = resolve(process.argv[2] ?? fileURLToPath(new URL("../../../", import.meta.url)));
const upper = join(tree, "src/song-controls.css");
const lower = join(tree, "src/lists.css");
const keep = { [upper]: readFileSync(upper), [lower]: readFileSync(lower) };
const text = keep[lower].toString("utf8");
const eol = text.includes("\r\n") ? "\r\n" : "\n";
const [first, ...rest] = text.split(eol);
if (first !== ".song-list,") throw new Error(`lists.css no longer opens with .song-list, (got ${JSON.stringify(first)})`);
let code = 0;
let caught = false;
try {
  writeFileSync(upper, keep[upper].toString("utf8").replace(/\s*$/, `${eol}${first}${eol}`));
  writeFileSync(lower, rest.join(eol));
  try {
    execFileSync(process.execPath, ["--experimental-strip-types", "scripts/check-styles-text.ts"], { cwd: tree, stdio: "pipe" });
  } catch (error) {
    code = error.status ?? 1;
    const lines = String(error.stdout).split("\n").filter((l) => l.startsWith("FAIL"));
    console.log(lines.join("\n"));
    caught = lines.length === 1 && lines[0].includes("S11 seams: src/song-controls.css");
  }
} finally {
  for (const [path, bytes] of Object.entries(keep)) writeFileSync(path, bytes);
}
const restored = Object.entries(keep).every(([path, bytes]) => readFileSync(path).equals(bytes));
console.log(`mutant (brief's literal 978/979 cut): check:styles-text exit ${code}; restore ${restored ? "exact" : "BROKEN"}`);
process.exit(code !== 0 && caught && restored ? 0 : 1);
