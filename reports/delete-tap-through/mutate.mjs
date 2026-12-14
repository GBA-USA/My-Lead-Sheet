// Bite proof for check:delete-tap-through. Usage: node reports/delete-tap-through/mutate.mjs <scratch-tree> <out-file>
// Run it in a scratch worktree at the fix commit (never in the cook worktree). Each mutant edits src/, runs the check,
// records which cases fail, then puts the file back.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";

const [tree, out] = process.argv.slice(2);
if (!tree || !out) throw new Error("usage: mutate.mjs <scratch-tree> <out-file>");
const HOOKS = "src/hooks.ts";
const EDITOR = "src/song-editor.tsx";

const MUTANTS = [
  { name: "M0 no mutant (control)", file: HOOKS, from: "", to: "" },
  { name: "M1 no shield (old behavior)", file: EDITOR, from: "    shieldTaps();\n", to: "" },
  { name: "M2 shield before the write, so also on a failed write", file: EDITOR, from: "    if (!removeOwnSong(song.id)) return setFailed(true);\n    // My Songs comes up under the finger at once; a fast second or third tap must not open the row now there.\n    shieldTaps();\n", to: "    shieldTaps();\n    if (!removeOwnSong(song.id)) return setFailed(true);\n" },
  { name: "M3 shield never removed", file: HOOKS, from: "  window.setTimeout(() => types.forEach((type) => window.removeEventListener(type, eat, true)), TAP_SHIELD_MS);\n", to: "" },
  { name: "M4 shield 1000 ms", file: HOOKS, from: "export const TAP_SHIELD_MS = 500;", to: "export const TAP_SHIELD_MS = 1000;" },
  { name: "M5 shield 100 ms", file: HOOKS, from: "export const TAP_SHIELD_MS = 500;", to: "export const TAP_SHIELD_MS = 100;" },
  { name: "M6 pointerup and click only (no pointerdown)", file: HOOKS, from: `const types = ["pointerdown", "pointerup", "click"] as const;`, to: `const types = ["pointerup", "click"] as const;` },
  { name: "M7 click only", file: HOOKS, from: `const types = ["pointerdown", "pointerup", "click"] as const;`, to: `const types = ["click"] as const;` },
  { name: "M8 Cancel shields too", file: EDITOR, from: "          <button type=\"button\" onClick={onClose}>\n            Cancel\n          </button>\n          <button type=\"button\" className=\"is-danger\" onClick={remove}>", to: "          <button type=\"button\" onClick={() => { shieldTaps(); onClose(); }}>\n            Cancel\n          </button>\n          <button type=\"button\" className=\"is-danger\" onClick={remove}>" },
  { name: "M9 bubble phase instead of capture", file: HOOKS, from: "types.forEach((type) => window.addEventListener(type, eat, true));", to: "types.forEach((type) => window.addEventListener(type, eat, false));" },
];

writeFileSync(out, `mutate.mjs in ${tree}\n`);
for (const m of MUTANTS) {
  const path = join(tree, m.file);
  const before = readFileSync(path, "utf8");
  const text = before.replace(/\r\n/g, "\n");
  if (m.from && !text.includes(m.from)) {
    appendFileSync(out, `\n## ${m.name}\nPATTERN NOT FOUND, not run\n`);
    continue;
  }
  writeFileSync(path, m.from ? text.replace(m.from, m.to) : text);
  let log = "";
  let code = 0;
  try {
    log = execFileSync(process.execPath, ["--experimental-strip-types", "scripts/check-delete-tap-through.ts"], { cwd: tree, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    code = error.status ?? 1;
    log = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  } finally {
    writeFileSync(path, before);
  }
  const fails = log.split("\n").filter((line) => line.startsWith("FAIL"));
  appendFileSync(out, `\n## ${m.name}\nexit=${code} fails=${fails.length} ${m.from ? (code === 0 ? "SURVIVED" : "KILLED") : code === 0 ? "control green" : "CONTROL RED"}\n${fails.join("\n")}\n`);
}
