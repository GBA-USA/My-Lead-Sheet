// Bite proof for check:existing-song-cancel. Each mutation edits one line of src/song-editor.tsx, runs the check,
// prints which cases went red, and puts the file back byte for byte (also on a crash or Ctrl+C).
// Run from the worktree root: node reports/existing-song-cancel-ask/mutate.mjs [M0 M1 ...]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "src/song-editor.tsx";
const MUTATIONS = {
  M0: [
    "the old cancel(): asks only for a new song",
    "if (keptRef !== null && unsaved) return setAsking(true);",
    "if (!song && keptRef !== null && unsaved) return setAsking(true);",
  ],
  M1: [
    "a saved song asks even with no change",
    "if (keptRef !== null && unsaved) return setAsking(true);",
    "if (keptRef !== null && (unsaved || !!song)) return setAsking(true);",
  ],
  M2: ["the new-song ask shows the saved-song buttons", "{song ? (\n", "{true ? (\n"],
  M3: [
    "Escape with the question up cancels again instead of Keep editing",
    "useEscape(() => (asking ? setAsking(false) : cancel()));",
    "useEscape(() => cancel());",
  ],
  M4: ["Discard changes closes but keeps the kept copy", "    keeping.drop();\n    onClose();", "    onClose();"],
  M5: [
    "Keep editing not in the accent colours",
    '                style={{ background: "var(--accent)", color: "var(--on-accent)" }}\n                onClick={() => setAsking(false)}',
    "                onClick={() => setAsking(false)}",
  ],
};

const original = readFileSync(FILE, "utf8");
const eol = original.includes("\r\n") ? "\r\n" : "\n";
const restore = () => writeFileSync(FILE, original);
process.on("SIGINT", () => (restore(), process.exit(130)));

const pick = process.argv.slice(2);
try {
  for (const [id, [what, from, to]] of Object.entries(MUTATIONS)) {
    if (pick.length && !pick.includes(id)) continue;
    const a = from.replaceAll("\n", eol);
    const b = to.replaceAll("\n", eol);
    const count = original.split(a).length - 1;
    if (count !== 1) throw new Error(`${id}: pattern found ${count} times`);
    writeFileSync(FILE, original.replace(a, b));
    let out = "";
    let code = 0;
    try {
      out = execFileSync("npm", ["run", "check:existing-song-cancel"], { encoding: "utf8", shell: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (error) {
      out = String(error.stdout ?? "");
      code = error.status ?? 1;
    }
    restore();
    const red = out
      .split(/\r?\n/)
      .filter((line) => line.startsWith("FAIL"))
      .map((line) => line.slice(5, 7).trim());
    console.log(`${id} (${what}): exit=${code} red cases=[${red.join(", ")}]`);
    for (const line of out.split(/\r?\n/).filter((l) => l.startsWith("FAIL"))) console.log(`   ${line.slice(0, 60)} ... ${line.slice(-120)}`);
  }
} finally {
  restore();
}
if (readFileSync(FILE, "utf8") !== original) throw new Error("song-editor.tsx was not restored");
console.log("song-editor.tsx restored byte for byte");
