// Bite proof for check:friends' friend-link wall case, run on its own.
// check:friends throws at its first failed assert, so with the Worker's ACCOUNT_REQUIRED removed the run
// stops at the sign-out wall block and never reaches the friend-link case. This builds a throwaway copy that
// cuts the sign-out wall block (its own bite is bite-friends.log) and wraps the friend-link case so a throw
// prints "FAIL <case title>: <assert>". Mode "off" removes ACCOUNT_REQUIRED (expected red at the case's own
// wall assert); mode "on" keeps it (control: the same copy is green, so the red comes from the flag, not the cut).
// Usage, from the worktree root: node reports/signin-flip-links/bite-friends-link.mjs off|on
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";

const mode = process.argv[2];
if (mode !== "off" && mode !== "on") throw new Error("usage: bite-friends-link.mjs off|on");
const CASE = "a signed-out visitor on a friend link sees the sign-in wall with the invite line and adds the friend once after sign-up";
const source = readFileSync("scripts/check-friends.ts", "utf8").replace(/\r\n/g, "\n");

const once = (text, needle, what) => {
  const at = text.indexOf(needle);
  if (at < 0 || text.indexOf(needle, at + 1) >= 0) throw new Error(`anchor not found exactly once: ${what}`);
  return at;
};
const lineStart = (text, at) => text.lastIndexOf("\n", at) + 1;
const lineEnd = (text, at) => text.indexOf("\n", at) + 1;

let copy = source;
const flag = ', ACCOUNT_REQUIRED: "1"';
const flags = copy.split(flag).length - 1;
if (flags !== 2) throw new Error(`expected 2 startApi flags, found ${flags}`);
if (mode === "off") copy = copy.split(flag).join("");

const cutFrom = lineStart(copy, once(copy, '"the sign-in wall after Sign out");', "sign-out wall wait"));
const cutTo = lineEnd(copy, once(copy, 'pass("signing out returns to the sign-in wall and takes Friends away again");', "sign-out pass"));
copy = copy.slice(0, cutFrom) + copy.slice(cutTo);

const caseFrom = lineStart(copy, once(copy, 'kind: "friend-link" })).body.link', "friend-link navigate"));
const caseTo = lineEnd(copy, once(copy, `pass(${JSON.stringify(CASE)});`, "friend-link pass"));
copy = copy.slice(0, caseFrom)
  + "    try {\n" + copy.slice(caseFrom, caseTo)
  + `    } catch (error) {\n      console.log(\`FAIL ${CASE}: \${(error as Error).message}\`);\n      throw error;\n    }\n`
  + copy.slice(caseTo);

const target = "scripts/_bite-check-friends-link.ts";
writeFileSync(target, copy);
let status = 1;
try {
  console.log(`bite-friends-link mode=${mode} ACCOUNT_REQUIRED=${mode === "off" ? "removed" : "kept"}; sign-out wall block cut`);
  status = spawnSync(process.execPath, ["--experimental-strip-types", target], { stdio: "inherit" }).status ?? 1;
} finally {
  rmSync(target, { force: true });
}
console.log(`EXIT=${status}`);
process.exit(status);
