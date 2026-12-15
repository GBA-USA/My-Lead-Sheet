// Bite proof for check:delete-account-wipe: each mutant breaks one rule of the fix, runs the check's named cases, and
// puts the file back from memory. Run from the worktree root: node reports/delete-account-wipe/mutate.mjs [M1 M2 ...]
// Single-line patterns only, so CRLF files match.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const MUTANTS = {
  M1: {
    what: "wipe every account's values, not only the deleted one's",
    file: "src/storage.ts",
    from: `(owners.has(key) ? owners.get(key) === account : signedIn) && backupKindOf(key) !== "settings"`,
    to: `backupKindOf(key) !== "settings"`,
    cases: ["keeps B", "seeded"],
  },
  M2: {
    what: "wipe before the server answers (a failed delete wipes)",
    file: "src/account.tsx",
    from: `      try {\r\n        await api("/api/me/delete", { confirm: "DELETE" });`,
    to: `      if (account) forgetAccountHere(account.userId);\r\n      try {\r\n        await api("/api/me/delete", { confirm: "DELETE" });`,
    cases: ["delete fails"],
  },
  M3: {
    what: "wipe on a plain Sign out too",
    file: "src/account.tsx",
    from: `      await api(path, {});\r\n      signedOutHere();`,
    to: `      await api(path, {});\r\n      if (account) forgetAccountHere(account.userId);\r\n      signedOutHere();`,
    cases: ["sign-out"],
  },
  M4: {
    what: "keep the account's drafts and kept edits",
    file: "src/storage.ts",
    from: `rest.slice(rest.indexOf(".") + 1) === account) ok = removeRaw(key) && ok;`,
    to: `rest.slice(rest.indexOf(".") + 1) === account) ok = true;`,
    cases: ["wipes A", "seeded"],
  },
  M5: {
    what: "keep the account's set-aside entry",
    file: "src/storage.ts",
    from: "ok = removeRaw(`${SET_ASIDE_KEY}.${account}`) && ok;",
    to: "ok = true;",
    cases: ["wipes A", "seeded"],
  },
  M6: {
    what: "keep the account's leadSheetsLeftBy marks",
    file: "src/storage.ts",
    from: "for (const key of marks) delete leftBy[key];",
    to: "for (const key of marks) void key;",
    cases: ["seeded"],
  },
  M7: {
    what: "keep the backup state, so the sign-out after it marks what is left as the account's",
    file: "src/storage.ts",
    from: "ok = removeRaw(BACKUP_KEY) && ok;",
    to: "ok = true;",
    cases: ["wipes A", "seeded"],
  },
  M8: {
    what: "keep the account's songs and setlists in leadSheetsLibraryV2",
    file: "src/storage.ts",
    from: "if (items.size > 0) ok = writeRaw(LIBRARY_KEY, withOwnLibraryItems(raw, items)) && ok;",
    to: "if (items.size > 0) ok = true;",
    cases: ["wipes A", "seeded"],
  },
  M9: {
    what: "keep the account's text sizes and Settings defaults",
    file: "src/storage.ts",
    from: "for (const key of [SONG_TEXT_SIZE_KEY, PERSONAL_KEY]) {",
    to: "for (const key of [] as string[]) {",
    cases: ["wipes A", "seeded"],
  },
  M10: {
    what: "wipe on any signed-out answer to Delete, even with no unanswered Delete before it",
    file: "src/account.tsx",
    from: `if (caught.reason !== "signed-out" || deleteUnansweredFor.current === null) throw caught;\r\n        gone = deleteUnansweredFor.current;`,
    to: `if (caught.reason !== "signed-out") throw caught;\r\n        gone = deleteUnansweredFor.current ?? gone;`,
    cases: ["lost reply"],
  },
  M11: {
    what: "never note an unanswered Delete, so signed-out after a lost answer keeps the deleted account's data",
    file: "src/account.tsx",
    from: "if (caught.status === 0 && account) deleteUnansweredFor.current = account.userId;",
    to: "if (caught.status === 0 && account) void deleteUnansweredFor;",
    cases: ["lost reply", "lost sync"],
  },
  M12: {
    what: "take the id to wipe from the account prop when signed-out comes back (fix pass 1), which the app's sync may have nulled",
    file: "src/account.tsx",
    from: "gone = deleteUnansweredFor.current;",
    to: "gone = account?.userId ?? null;",
    cases: ["lost sync"],
  },
};

const pick = process.argv.slice(2);
const lines = [];
for (const [id, mutant] of Object.entries(MUTANTS)) {
  if (pick.length && !pick.includes(id)) continue;
  const original = readFileSync(mutant.file, "utf8");
  const count = original.split(mutant.from).length - 1;
  if (count !== 1) {
    lines.push(`${id} NOT-APPLIED pattern found ${count} times in ${mutant.file}`);
    continue;
  }
  writeFileSync(mutant.file, original.replace(mutant.from, mutant.to));
  try {
    for (const name of mutant.cases) {
      const run = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/check-delete-account-wipe.ts", name], {
        encoding: "utf8",
        env: { ...process.env, SEEDS: "500" },
      });
      const fails = run.stdout
        .split("\n")
        .filter((line) => line.startsWith("FAIL"))
        .map((line) => line.trim().slice(0, 220));
      lines.push(`${id} (${mutant.what}) case "${name}": exit ${run.status} ${fails.length ? "KILLED" : "SURVIVED"}`);
      for (const fail of fails) lines.push(`    ${fail}`);
    }
  } finally {
    writeFileSync(mutant.file, original);
  }
}
console.log(lines.join("\n"));
