// Bite lever for check:tabs-session-end. Usage: node reports/tabs-session-end/bite-mark-listener.mjs <listener|follow|none>
//   listener: removes the new branch of the storage listener in src/storage.ts (the mark, left-by and backup keys)
//   follow:   removes the useAccount effect in src/account.tsx that follows a mark another tab moved
//   none:     the same copy with no edit, a control run that must stay green
// Works on a throwaway git worktree of HEAD under the temp folder, never on this tree. Each edit is anchored and must
// match exactly once, or the lever stops before running anything. Prints each case's ok/FAIL line and the exit code.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const mode = process.argv[2] ?? "";
const EDITS = {
  listener: {
    file: "src/storage.ts",
    from: /\n {4}\} else if \(event\.key === SIGNED_IN_KEY \|\| [^\n]*\n(?: {6}\/\/[^\n]*\n)* {6}storageChanged\(\);\n/g,
    to: "\n",
  },
  follow: {
    file: "src/account.tsx",
    from: /\n {2}\/\/ Another tab signed out or in \(src\/storage\.ts hears its mark\)[\s\S]*?\n {4}\[endSession\],\n {2}\);\n/g,
    to: "\n",
  },
  none: null,
};
if (!(mode in EDITS)) {
  console.log("usage: bite-mark-listener.mjs <listener|follow|none>");
  process.exit(2);
}
const copy = mkdtempSync(join(tmpdir(), "bite-tabs-session-end-"));
execFileSync("git", ["-C", root, "worktree", "add", "--detach", copy, "HEAD"], { stdio: "ignore" });
let status = 1;
try {
  symlinkSync(join(root, "node_modules"), join(copy, "node_modules"), "junction");
  const edit = EDITS[mode];
  if (edit) {
    const path = join(copy, edit.file);
    const text = readFileSync(path, "utf8");
    const found = text.match(edit.from) ?? [];
    if (found.length !== 1) throw new Error(`${mode}: anchor matched ${found.length} times in ${edit.file}, want 1`);
    writeFileSync(path, text.replace(edit.from, edit.to));
    console.log(`bite ${mode}: cut ${found[0].split("\n").length - 2} lines from ${edit.file}`);
  } else console.log("bite none: control copy, no edit");
  const run = spawnSync("npm", ["run", "check:tabs-session-end"], { cwd: copy, encoding: "utf8", timeout: 1_500_000 });
  for (const line of `${run.stdout}`.split("\n")) if (/^(ok {3}|FAIL )/.test(line)) console.log(line);
  status = run.status ?? 1;
  console.log(`exit ${status}`);
} finally {
  execFileSync("git", ["-C", root, "worktree", "remove", "--force", copy], { stdio: "ignore" });
  rmSync(copy, { recursive: true, force: true });
}
process.exit(mode === "none" ? status : status === 0 ? 1 : 0);
