// Bite proofs for check:friends' wall cases, one case at a time.
// check:friends throws at its first failed assert, so with the Worker's ACCOUNT_REQUIRED removed a plain run
// stops at the first wall point (the new-phone wall wait, :154) and never reaches the later wall cases. This
// builds a throwaway copy that swaps or cuts the wall-only lines before the target case and wraps the target case so a
// throw prints "FAIL <case title>: <assert>". Every edit is anchored and must match exactly once.
// Mode "off" removes ACCOUNT_REQUIRED (expected red at the target case's own wall assert); mode "on" keeps it
// (control: the same cut copy is green, so the red comes from the flag, not from the cuts).
// Usage, from the worktree root: node reports/signin-flip-links/bite-friends-link.mjs off|on signout|link
// (the first wall point, :154, needs no copy: npm run check:friends with the flag off stops there.)
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";

const [mode, target] = process.argv.slice(2);
const CASES = {
  signout: {
    title: "signing out returns to the sign-in wall and takes Friends away again",
    first: 'await app.click("Sign out");',
    cuts: [],
  },
  link: {
    title: "a signed-out visitor on a friend link sees the sign-in wall with the invite line and adds the friend once after sign-up",
    first: 'kind: "friend-link" })).body.link',
    cuts: [['"the sign-in wall after Sign out");', 'pass("signing out returns to the sign-in wall and takes Friends away again");']],
  },
};
const chosen = CASES[target];
if ((mode !== "off" && mode !== "on") || !chosen) throw new Error("usage: bite-friends-link.mjs off|on signout|link");
const source = readFileSync("scripts/check-friends.ts", "utf8").replace(/\r\n/g, "\n");

const once = (text, needle) => {
  const at = text.indexOf(needle);
  if (at < 0 || text.indexOf(needle, at + 1) >= 0) throw new Error(`anchor not found exactly once: ${needle}`);
  return at;
};
const lineStart = (text, at) => text.lastIndexOf("\n", at) + 1;
const lineEnd = (text, at) => text.indexOf("\n", at) + 1;
const cut = (text, from, to) => text.slice(0, lineStart(text, once(text, from))) + text.slice(lineEnd(text, once(text, to)));

let copy = source;
const flag = ', ACCOUNT_REQUIRED: "1"';
const flags = copy.split(flag).length - 1;
if (flags !== 2) throw new Error(`expected 2 startApi flags, found ${flags}`);
if (mode === "off") copy = copy.split(flag).join("");

// The new-phone wall wait (:154) is the first wall point; a flag-off run stops there. It is swapped, not cut, for a wait
// that holds in both modes: the wall at step "start" or the app's gear. A new phone holds on Checking… with neither
// (src/App.tsx `walled`), so this still waits out the launch before signUp picks its path.
const newPhoneWall = '"the sign-in wall");';
const wallAt = lineStart(copy, once(copy, newPhoneWall));
copy = copy.slice(0, wallAt)
  + '    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" || !!document.querySelector(".shell-header [aria-label=Settings]")`, "the launch to settle");\n'
  + copy.slice(lineEnd(copy, wallAt));
for (const [from, to] of chosen.cuts) copy = cut(copy, from, to);

const caseFrom = lineStart(copy, once(copy, chosen.first));
const caseTo = lineEnd(copy, once(copy, `pass(${JSON.stringify(chosen.title)});`));
copy = copy.slice(0, caseFrom)
  + "    try {\n" + copy.slice(caseFrom, caseTo)
  + `    } catch (error) {\n      console.log(\`FAIL ${chosen.title}: \${(error as Error).message}\`);\n      throw error;\n    }\n`
  + copy.slice(caseTo);

const file = "scripts/_bite-check-friends-link.ts";
writeFileSync(file, copy);
let status = 1;
try {
  console.log(`bite-friends-link mode=${mode} target=${target} ACCOUNT_REQUIRED=${mode === "off" ? "removed" : "kept"}`);
  status = spawnSync(process.execPath, ["--experimental-strip-types", file], { stdio: "inherit" }).status ?? 1;
} finally {
  rmSync(file, { force: true });
}
console.log(`EXIT=${status}`);
process.exit(status);
