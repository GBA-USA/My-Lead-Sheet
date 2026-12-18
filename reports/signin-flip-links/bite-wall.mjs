// Bite proofs for the wall points of check:ux-chat-rooms, check:ux-invite-links, check:tab-retire and check:guest.
// A copy with only ACCOUNT_REQUIRED removed dies at the first wall wait outside a named case (setup, or a fresh-phone
// helper every case calls), so it never reaches the converted wall cases. This builds a throwaway copy that removes the
// flag (mode "off") or keeps it (mode "on", the control) and swaps the first `upto` of those waits, in file order, for a
// wait that holds in both modes: the wall at step "start" or the app's gear. Every edit is anchored and must match
// exactly once. The checks' own check() wrappers print "FAIL <case title>: <assert>" and carry on, so no case is wrapped.
// Usage, from the worktree root: node reports/signin-flip-links/bite-wall.mjs <check> off|on [upto]
// (upto defaults to every wait the check lists; upto 0 is the flag-only copy.)
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";

const SETTLED = 'document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" || !!document.querySelector(".shell-header [aria-label=Settings]")';
const CHECKS = {
  "ux-chat-rooms": {
    flag: ', ACCOUNT_REQUIRED: "1"',
    waits: [
      {
        at: ":162 setup, before the first case",
        from: 'await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall");',
        to: `await app.until(\`${SETTLED}\`, "the launch to settle");`,
      },
    ],
    wallCases: ["signed out, `#/messages` shows the sign-in wall with no close button and nothing of Messages"],
  },
  "ux-invite-links": {
    flag: '  ACCOUNT_REQUIRED: "1",\n',
    waits: [
      {
        at: ":102 fresh(), the wiped phone every case starts from",
        from: '    await atStep("start");\n  };\n  const open = async',
        to: `    await waitFor(\`${SETTLED}\`, "the launch to settle");\n  };\n  const open = async`,
      },
    ],
    wallCases: [
      "a signed-out phone that opens either link sees the sign-in wall with Create account and the invite line, cannot close it, and keeps the invite",
      "a pending invite older than 24 hours is dropped on the wall and not before",
      "a second account on the same phone never inherits the first's pending invite",
    ],
  },
  "tab-retire": {
    flag: ', ACCOUNT_REQUIRED: "1"',
    waits: [
      {
        at: ":152 setup, before the first case",
        from: 'await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall", 15000);',
        to: `await app.until(\`${SETTLED}\`, "the launch to settle", 15000);`,
      },
      {
        at: ":493 signOut(), called by the :572 account-switch case and the :588 wall case",
        from: '"the sign-in wall after sign-out");',
        to: null,
        line: `    await app.until(\`${SETTLED}\`, "the sign-out to settle");`,
      },
    ],
    wallCases: ["signed out shows the sign-in wall with no close button and no band rows"],
  },
  guest: {
    flag: ', ACCOUNT_REQUIRED: "1"',
    waits: [
      {
        at: ":536 fresh(), the wiped phone the browser cases start from",
        from: '      await atStep("start");\n    };\n    let loads',
        to: `      await waitFor(\`${SETTLED}\`, "the launch to settle");\n    };\n    let loads`,
      },
    ],
    wallCases: ["a signed-out visitor who opens a pass link sees the pass sheet with no sign-in screen, and closing it leaves them on the sign-in wall"],
  },
};

const [name, mode, uptoArg] = process.argv.slice(2);
const chosen = CHECKS[name];
if (!chosen || (mode !== "off" && mode !== "on")) throw new Error(`usage: bite-wall.mjs ${Object.keys(CHECKS).join("|")} off|on [upto]`);
const upto = uptoArg === undefined ? chosen.waits.length : Number(uptoArg);
if (!Number.isInteger(upto) || upto < 0 || upto > chosen.waits.length) throw new Error(`upto must be 0..${chosen.waits.length}`);

const once = (text, needle) => {
  const at = text.indexOf(needle);
  if (at < 0 || text.indexOf(needle, at + 1) >= 0) throw new Error(`anchor not found exactly once: ${needle}`);
  return at;
};
let copy = readFileSync(`scripts/check-${name}.ts`, "utf8").replace(/\r\n/g, "\n");
once(copy, chosen.flag);
if (mode === "off") copy = copy.replace(chosen.flag, "");
const flagsLeft = copy.split("ACCOUNT_REQUIRED").length - 1;
if (flagsLeft !== (mode === "off" ? 0 : 1)) throw new Error(`mode ${mode}: ${flagsLeft} ACCOUNT_REQUIRED left in the copy`);

for (const wait of chosen.waits.slice(0, upto)) {
  const at = once(copy, wait.from);
  if (wait.to !== null) copy = copy.slice(0, at) + wait.to + copy.slice(at + wait.from.length);
  else {
    const start = copy.lastIndexOf("\n", at) + 1;
    copy = copy.slice(0, start) + wait.line + "\n" + copy.slice(copy.indexOf("\n", at) + 1);
  }
}

const file = `scripts/_bite-check-${name}.ts`;
writeFileSync(file, copy);
let run;
try {
  console.log(`bite-wall check=${name} mode=${mode} ACCOUNT_REQUIRED=${mode === "off" ? "removed" : "kept"} swapped=${upto}/${chosen.waits.length}`);
  for (const wait of chosen.waits.slice(0, upto)) console.log(`  swapped ${wait.at}`);
  run = spawnSync(process.execPath, ["--experimental-strip-types", file], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
} finally {
  rmSync(file, { force: true });
}
process.stdout.write(run.stdout ?? "");
process.stderr.write(run.stderr ?? "");
const status = run.status ?? 1;
const lines = (run.stdout ?? "").split("\n");
const fails = lines.filter((line) => line.startsWith("FAIL "));
console.log(`SUMMARY ok=${lines.filter((line) => line.startsWith("ok   ")).length} fail=${fails.length}`);
// Only a copy with every listed wait swapped reaches the wall cases' own asserts; below that, a red wall case died at an
// earlier wait, which proves that wait and not the case.
const redLabel = upto === chosen.waits.length ? "RED-BY-NAME" : "RED-AT-EARLIER-WAIT";
for (const title of chosen.wallCases) {
  const red = fails.find((line) => line.startsWith(`FAIL ${title}: `));
  console.log(red ? `${redLabel} ${red}` : `NOT-RED ${title}`);
}
for (const line of fails) if (!chosen.wallCases.some((title) => line.startsWith(`FAIL ${title}: `))) console.log(`OTHER ${line}`);
console.log(`EXIT=${status}`);
process.exit(status);
