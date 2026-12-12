// mutate.mjs: runs throwaway copies of check-backup.ts (base or head, optionally mutated) as scripts/zz-*.ts,
// one after another, through q. Each copy is deleted after its run; the tracked scripts are never written.
// Usage (from the worktree, in Git Bash): node .verify-logs/flaky/mutate.mjs [name ...]
import { execSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs";

const tree = "C:/Users/order/cooks/wt-mls-flaky-headers-backup";
const out = `${tree}/.verify-logs/flaky/results-mutate.txt`;
const base = execSync("git show origin/mls-int-20261113:scripts/check-backup.ts", { cwd: tree, encoding: "utf8", maxBuffer: 1 << 26 });
const head = readFileSync(`${tree}/scripts/check-backup.ts`, "utf8");

/** Replaces exactly one match of `pattern` in `text`, or throws. */
function once(text, pattern, replacement) {
  const found = text.match(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`)) ?? [];
  if (found.length !== 1) throw new Error(`${pattern} matched ${found.length} times`);
  return text.replace(pattern, replacement);
}

// Phone B's page delays every fetch by 800 ms, on every load, so a sync takes longer than the old fixed settles.
const slow = (text) =>
  once(
    once(
      text,
      /(  await site\.send\("Network\.enable"\);\r?\n)/,
      "$1  await site.send(\"Page.enable\");\n  await site.send(\"Page.addScriptToEvaluateOnNewDocument\", { source: `{ const f = window.fetch; window.fetch = (...a) => new Promise((r) => setTimeout(r, 800)).then(() => f(...a)); }` });\n",
    ),
    /(  const before = await versionsOnB\(\);\r?\n)/,
    "$1  console.log(\"SLOW fetch patched:\", await site.evaluate(\"String(window.fetch).includes('setTimeout')\"));\n",
  );
// Phone A never sends "Learned on iPad", so phone B can never pull it.
const neverPulled = (text) => once(text, /(version\("Learned on iPad", 210\)\], selected: onlyA\.length \}\);)\r?\n  await phoneA\.sync\(\);/, "$1");
// Phone B stays offline after tapping Original, so its sync never lands and `at` never moves.
const neverAt = (text) => once(text, /    await site\.send\("Network\.setBlockedURLs", \{ urls: \[\] \}\);\r?\n/, "");

const cases = {
  "base-slow": () => slow(base),
  "head-slow": () => slow(head),
  "head-never-pulled": () => neverPulled(head),
  "head-never-at": () => neverAt(head),
};

const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(cases);
for (const name of names) {
  const file = `scripts/zz-backup-${name}.ts`;
  writeFileSync(`${tree}/${file}`, cases[name]());
  let stdout = "";
  let code = 0;
  try {
    stdout = execSync(`q -l mut-${name} -- node --experimental-strip-types ${file}`, { cwd: tree, shell: "bash", encoding: "utf8" });
  } catch (error) {
    stdout = error.stdout ?? "";
    code = error.status ?? -1;
  } finally {
    rmSync(`${tree}/${file}`, { force: true });
  }
  const log = (stdout.match(/full log: (.*)/) ?? [])[1]?.trim() ?? "";
  const lines = log ? readFileSync(log, "utf8").split(/\r?\n/).filter((line) => /^FAIL|^SLOW|passed|failed|Error/.test(line)) : [];
  appendFileSync(out, `${name} exit=${code} log=${log}\n${lines.slice(0, 12).map((line) => `    ${line.slice(0, 400)}`).join("\n")}\n`);
}
appendFileSync(out, `done ${names.join(" ")}\n`);
