// Re-pin check-edit-cleanup.ts N2 for the River tokens: replace only the stage and day colour entries.
// Usage: node repin.mjs <check-edit-cleanup.ts> <captured.json>
// Refuses (exit 1) if the capture differs from the pins anywhere except colors.<screen>.stage/.day,
// so the patch cannot move a contrast colour, a structure, a step or a digest.
import { readFileSync, writeFileSync } from "node:fs";

const [checkPath, capturePath] = process.argv.slice(2);
const source = readFileSync(checkPath, "utf8");
const lines = source.split("\n");
const at = lines.findIndex((line) => line.startsWith("const PINS = {"));
if (at < 0) throw new Error("no PINS line");
const eol = lines[at].endsWith("\r") ? "\r" : "";
const line = lines[at].slice("const PINS = ".length, lines[at].length - eol.length);
const suffix = line.slice(line.lastIndexOf("}") + 1);
const pins = JSON.parse(line.slice(0, line.lastIndexOf("}") + 1));
if (JSON.stringify(pins) + suffix !== line) throw new Error("PINS literal does not round-trip through JSON");
const got = JSON.parse(readFileSync(capturePath, "utf8"));

const problems = [];
// The literals N1, N3 and N4 compare for equality (appLines and appMax feed R3's own ceilings).
for (const key of ["pureDigest", "structure", "steps"]) {
  if (JSON.stringify(got[key]) !== JSON.stringify(pins[key])) problems.push(`${key} differs`);
}
const screens = Object.keys(pins.colors);
if (JSON.stringify(Object.keys(got.colors)) !== JSON.stringify(screens)) problems.push("screen names differ");
let moved = 0;
for (const screen of screens) {
  const themes = Object.keys(pins.colors[screen]);
  if (JSON.stringify(Object.keys(got.colors[screen])) !== JSON.stringify(themes)) problems.push(`${screen} theme names differ`);
  for (const theme of themes) {
    const same = JSON.stringify(got.colors[screen][theme]) === JSON.stringify(pins.colors[screen][theme]);
    if (theme === "stage" || theme === "day") {
      if (!same) moved += 1;
      pins.colors[screen][theme] = got.colors[screen][theme];
    } else if (!same) problems.push(`${screen}.${theme} differs (only stage and day may move)`);
  }
}
if (problems.length) {
  console.log(`FAIL refuse to re-pin: ${problems.join("; ")}`);
  process.exit(1);
}
lines[at] = `const PINS = ${JSON.stringify(pins)}${suffix}${eol}`;
writeFileSync(checkPath, lines.join("\n"));
console.log(`ok   re-pinned ${moved} stage/day colour entries across ${screens.length} screens; contrast, structure, steps and digests unchanged`);
