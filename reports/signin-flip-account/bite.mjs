// Bite proof for signin-flip-account: each owned check, run once from a copy with the wall's lever taken out.
// Worker checks: every `ACCOUNT_REQUIRED: "1"` the check passes to startApi is removed (the Worker falls back to
// worker/wrangler.jsonc, where it is empty). Stub checks: the stub's `accountRequired: true` is removed (headless: set back to false), and
// check:session-probe gets back its old "0" seed. The copy sits next to the check (scripts/bite-<name>.ts) so its
// relative imports resolve, and is deleted after the run. Nothing else changes.
//
//   node reports/signin-flip-account/bite.mjs [--mutations] [name ...]
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const dropRequired = [[/, ACCOUNT_REQUIRED: "1"/g, ""]];
const CHECKS = {
  "save-on-exit": dropRequired,
  "session-probe": [
    [/, accountRequired: true/g, ""],
    [
      "    // signin-flip-account: no \"0\" seed; a brand-new phone (no library) stores \"1\" and the stub's 401 says accounts are required.\n",
      "    localStorage.setItem(\"leadSheetsAccountRequired\", \"0\");\n",
    ],
  ],
  // A field removed does not bite these two: the headless page's first launch has no library, so it stores "1" and a 401
  // with no field leaves that. The lever is the stub's pre-cook `accountRequired: false`, which stores "0".
  "headless-edit": [[/accountRequired: true/g, "accountRequired: false"]],
  "headless-text-size": [[/accountRequired: true/g, "accountRequired: false"]],
  routes: dropRequired,
  search: dropRequired,
  "delete-account-wipe": dropRequired,
  "ux-preview-entry": dropRequired,
  "account-signout-handles": dropRequired,
  password: dropRequired,
  "settings-panel": dropRequired,
};

// Shared-phone privacy: one mutation each that lets account A's data reach account B (or the signed-out key); the
// named A/B assert must go red. Run with `--mutations`.
const MUTATIONS = {
  "save-on-exit": [["    await switchTo(mike);\n    await openSong(TRAIN);\n    expect((await keyName()) === was", "    await switchTo(await sessionFor(sam));\n    await openSong(TRAIN);\n    expect((await keyName()) === was"]],
  "headless-edit": [[
    '      assert.equal(await p.saved.draft(SONG_ID, null), null, "no signed-out draft");',
    '      await p.evaluate(`localStorage.setItem(${js(draftKey(SONG_ID, null))}, localStorage.getItem(${js(draftKey(SONG_ID, ACCOUNT.userId))})); true`);\n      assert.equal(await p.saved.draft(SONG_ID, null), null, "no signed-out draft");',
  ]],
  "headless-text-size": [["    await switchAccount(p, BO);\n    assert.notEqual(await fontOf(p, 10), PX[4]", "    await switchAccount(p, ANA);\n    assert.notEqual(await fontOf(p, 10), PX[4]"]],
};

const mutations = process.argv.includes("--mutations");
const only = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
for (const [name, edits] of Object.entries(mutations ? MUTATIONS : CHECKS)) {
  if (only.length && !only.includes(name)) continue;
  const from = join(root, "scripts", `check-${name}.ts`);
  const to = join(root, "scripts", `bite-${name}.ts`);
  let text = readFileSync(from, "utf8");
  for (const [find, put] of edits) {
    const before = text;
    text = typeof find === "string" ? text.replace(find, put) : text.replace(find, put);
    if (text === before) throw new Error(`${name}: the edit ${find} found nothing`);
  }
  writeFileSync(to, text);
  try {
    const run = spawnSync(process.execPath, ["--experimental-strip-types", to], { cwd: root, encoding: "utf8", timeout: 1_500_000, env: { ...process.env, MLS_ACCOUNT_REQUIRED: "" } });
    const out = `${run.stdout}\n${run.stderr}`;
    const lines = out.split("\n").filter((line) => /^(FAIL|ok  )|failed|passed|Error: timed out/.test(line)).map((line) => line.slice(0, 260));
    console.log(`== check:${name} ${mutations ? "with the privacy mutation" : "with the lever removed"}: EXIT=${run.status}`);
    for (const line of lines) console.log(`   ${line}`);
  } finally {
    rmSync(to, { force: true });
  }
}
