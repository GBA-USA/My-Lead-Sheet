// check:lint-watch: the watch-only lint and format report (scripts/lint-report.mjs) and its row in scripts/verify.sh.
// Every case runs in a throwaway git repo under the temp folder. It copies the real report script, verify.sh and the
// lint configs, and borrows this repo's node_modules through a junction (a symlink on Linux), so nothing here reads or
// changes the real tree's lint state. The fixture's base is a local ref named origin/mls-int-20261113, the report's
// default base.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const COPIED = ["scripts/lint-report.mjs", "scripts/verify.sh", "eslint.config.js", ".prettierrc.json", ".prettierignore"];
const SUMMARY = /^lint: (\d+) errors, (\d+) warnings; format: (\d+) files differ$/;

let failures = 0;
const check = (ok: boolean, message: string, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}${!ok && detail ? `\n       ${detail.trim().split("\n").slice(0, 12).join("\n       ")}` : ""}`);
};

type Run = { status: number | null; out: string; err: string };
const cleanEnv = (extra: Record<string, string> = {}) => {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const key of ["VERIFY_LINT", "VERIFY_LOG_DIR", "LINT_BASE", "PLANT_FAIL", "GITHUB_STEP_SUMMARY"]) delete env[key];
  return { ...env, ...extra };
};
const run = (cwd: string, cmd: string, args: string[], extra: Record<string, string> = {}): Run => {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: cleanEnv(extra), maxBuffer: 64 * 1024 * 1024, timeout: 300_000 });
  return { status: r.status, out: r.stdout ?? "", err: (r.stderr ?? "") + (r.error ? String(r.error) : "") };
};
const git = (cwd: string, ...args: string[]) => {
  const r = run(cwd, "git", ["-c", "user.name=check", "-c", "user.email=check@example.invalid", "-c", "core.autocrlf=false", ...args]);
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} exited ${r.status}: ${r.err}`);
  return r.out;
};

const fixtures: string[] = [];
function write(dir: string, file: string, text: string) {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
}

// A repo whose base commit holds an unchanged, badly formatted file; `change` then edits the tree on top of it.
// `change` returns the files it wants committed; anything else it touches stays uncommitted or untracked.
function fixture(change: (dir: string) => string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "check-lint-watch-"));
  fixtures.push(dir);
  for (const file of COPIED) if (existsSync(join(root, file))) cpSync(join(root, file), join(dir, file));
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "junction");
  write(dir, ".gitignore", "node_modules\n.verify-logs/\nlogs-*/\n");
  write(
    dir,
    "package.json",
    JSON.stringify(
      {
        name: "lint-watch-fixture",
        private: true,
        type: "module",
        scripts: {
          build: "node scripts/ok.mjs",
          "check:noop": "node scripts/ok.mjs",
          "check:plant": "node scripts/plant.mjs",
          "lint:report": "node scripts/lint-report.mjs",
        },
      },
      null,
      2,
    ) + "\n",
  );
  write(dir, "scripts/ok.mjs", "");
  write(dir, "scripts/plant.mjs", "if (process.env.PLANT_FAIL) process.exit(1);\n");
  write(dir, "scripts/die.mjs", "process.exit(3);\n");
  write(dir, "src/clean-old.ts", 'export const cleanOld = "kept";\n');
  write(dir, "src/gone.ts", "export const gone = 1;\n");
  write(dir, "src/ugly old.ts", "export const   uglyOld =  [1,2,\n3] ;\n");
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "base");
  git(dir, "update-ref", "refs/remotes/origin/mls-int-20261113", "HEAD");
  const committed = change(dir);
  git(dir, "add", "--", ...committed);
  git(dir, "commit", "-q", "-m", "change");
  return dir;
}

// Failure fixture: two planted lint errors and one planted warning in committed files, a badly formatted untracked file
// whose name has a space, and a file deleted in the working tree.
const failing = (dir: string) => {
  write(dir, "src/planted.ts", "export function planted(value: any): number {\n  debugger;\n  return Number(value);\n}\n");
  write(dir, "src/mixed.tsx", "export const pick = () => 1;\n\nexport function Mixed() {\n  return <b>{pick()}</b>;\n}\n");
  write(dir, "src/ugly new.ts", "export const   uglyNew =  [1,2,\n3] ;\n");
  rmSync(join(dir, "src/gone.ts"));
  return ["src/planted.ts", "src/mixed.tsx"];
};
// Happy fixture: one clean, formatted change.
const passing = (dir: string) => {
  write(dir, "src/clean-new.ts", 'export const cleanNew = "fine";\n');
  return ["src/clean-new.ts"];
};

const report = (dir: string, extra: Record<string, string> = {}) => {
  const r = run(dir, "node", ["scripts/lint-report.mjs"], { VERIFY_LOG_DIR: "logs-report", ...extra });
  const logFile = join(dir, "logs-report", "lint.log");
  return { ...r, lines: r.out.split(/\r?\n/).filter(Boolean), log: existsSync(logFile) ? readFileSync(logFile, "utf8") : "" };
};
const verify = (dir: string, logs: string, args: string[] = [], extra: Record<string, string> = {}) => {
  const r = run(dir, "bash", ["scripts/verify.sh", ...args], { VERIFY_LOG_DIR: logs, ...extra });
  const tsv = join(dir, logs, "summary.tsv");
  const rows = existsSync(tsv)
    ? readFileSync(tsv, "utf8")
        .split(/\r?\n/)
        .filter(Boolean)
        .map((l) => l.split("\t"))
    : [];
  return { ...r, rows, lintRows: rows.filter((row) => row[0] === "lint") };
};
const show = (r: Run & { log?: string }) =>
  `exit ${r.status}\nstdout: ${r.out}\nstderr: ${r.err.slice(0, 600)}${r.log ? `\nlint.log: ${r.log.slice(0, 600)}` : ""}`;

try {
  const bad = fixture(failing);
  const good = fixture(passing);

  // 1 failure: planted lint errors are counted and the exit stays 0.
  {
    const r = report(bad);
    const m = r.lines.length === 1 ? SUMMARY.exec(r.lines[0]) : null;
    check(r.status === 0, "1a a report with planted lint errors exits 0", show(r));
    check(r.lines.length === 1 && !!m, "1b it prints exactly one summary line in the agreed shape", show(r));
    check(!!m && m[1] === "2" && m[2] === "1", "1c it counts the 2 planted errors and the 1 planted warning", show(r));
    check(/no-debugger/.test(r.log) && /@typescript-eslint\/no-explicit-any/.test(r.log), "1d lint.log names the rules that fired", show(r));
  }

  // 2 format: a changed badly formatted file is listed, an unchanged one is not.
  {
    const r = report(bad);
    const m = r.lines.length === 1 ? SUMMARY.exec(r.lines[0]) : null;
    check(!!m && m[3] === "1", "2a format counts 1 differing file (the changed one only)", show(r));
    check(/^differs: src\/ugly new\.ts$/m.test(r.log), "2b lint.log lists the changed badly formatted file, space in its name kept", show(r));
    check(r.log !== "" && !/ugly old/.test(r.log), "2c lint.log never mentions the unchanged badly formatted file", show(r));
    check(r.log !== "" && !/gone\.ts/.test(r.log), "2d a deleted file is not handed to the tools", show(r));
  }

  // 3 happy: a clean change reports zero everywhere.
  {
    const r = report(good);
    check(
      r.status === 0 && r.lines.join("\n") === "lint: 0 errors, 0 warnings; format: 0 files differ",
      "3a a clean change reports 0 errors, 0 warnings, 0 files",
      show(r),
    );
    check(
      /src\/clean-new\.ts/.test(r.log) && !/ugly old/.test(r.log),
      "3b lint.log lists the changed file it checked and not the unchanged one",
      show(r),
    );
  }

  // 4 verify.sh: a full run adds one lint row and never changes the exit code.
  {
    const full = verify(bad, "logs-full");
    check(full.status === 0, "4a a full verify with lint errors still exits 0", show(full));
    check(full.lintRows.length === 1 && full.lintRows[0][1] === "0", "4b summary.tsv holds exactly one lint row, code 0", JSON.stringify(full.rows));
    check(/^lint: 2 errors, 1 warnings; format: 1 files differ$/m.test(full.out), "4c verify prints the lint summary line", show(full));
    check(existsSync(join(bad, "logs-full", "lint.log")), "4d the full lint output lands in $VERIFY_LOG_DIR/lint.log");
    const red = verify(bad, "logs-red", [], { PLANT_FAIL: "1" });
    check(red.status === 1 && red.lintRows.length === 1, "4e a failing check still fails verify (exit 1) with the lint row present", show(red));
    const named = verify(bad, "logs-named", ["check:noop"]);
    check(
      named.status === 0 && named.rows.length > 0 && named.lintRows.length === 0,
      "4f a named-check run (CI shards) has no lint row",
      JSON.stringify(named.rows),
    );
  }

  // 5 off switch: VERIFY_LINT=0 skips the row (paired with 4b, where the row is there).
  {
    const off = verify(bad, "logs-off", [], { VERIFY_LINT: "0" });
    const on = verify(bad, "logs-on", [], { VERIFY_LINT: "1" });
    check(off.status === 0 && off.rows.length > 0 && off.lintRows.length === 0, "5a VERIFY_LINT=0 skips the lint row", JSON.stringify(off.rows));
    check(!existsSync(join(bad, "logs-off", "lint.log")), "5b VERIFY_LINT=0 does not run the report at all");
    check(on.lintRows.length === 1, "5c VERIFY_LINT=1 keeps the row", JSON.stringify(on.rows));
  }

  // 6 crashes: a tool that cannot run prints `lint: tool error` and exits 0.
  {
    const eslintDown = fixture(failing);
    write(eslintDown, "eslint.config.js", 'throw new Error("planted eslint crash");\n');
    const e = report(eslintDown);
    check(e.status === 0 && e.lines.join("\n") === "lint: tool error", "6a an ESLint crash prints `lint: tool error` and exits 0", show(e));
    check(/planted eslint crash/.test(e.log), "6b lint.log keeps the crash text", show(e));
    const prettierDown = fixture(failing);
    write(prettierDown, ".prettierrc.json", "{ not json\n");
    const p = report(prettierDown);
    check(p.status === 0 && p.lines.join("\n") === "lint: tool error", "6c a Prettier crash prints `lint: tool error` and exits 0", show(p));
    const noBase = report(bad, { LINT_BASE: "refs/heads/no-such-base" });
    check(
      noBase.status === 0 && noBase.lines.join("\n") === "lint: tool error",
      "6d a missing base ref prints `lint: tool error` and exits 0",
      show(noBase),
    );
    check(/no-such-base/.test(noBase.log), "6e lint.log names the missing base", show(noBase));
  }

  // 7 a lint step that dies outright still cannot change verify's exit code.
  {
    const dies = fixture(passing);
    const pkg = JSON.parse(readFileSync(join(dies, "package.json"), "utf8"));
    pkg.scripts["lint:report"] = "node scripts/die.mjs";
    write(dies, "package.json", JSON.stringify(pkg, null, 2) + "\n");
    const v = verify(dies, "logs-dies");
    check(
      v.status === 0 && v.lintRows.length === 1 && v.lintRows[0][1] === "3",
      "7a verify exits 0 when lint:report itself exits 3, and the row records the 3",
      show(v) + "\n" + JSON.stringify(v.rows),
    );
    check(/^lint: tool error/m.test(v.out), "7b verify prints `lint: tool error` when lint:report printed nothing", show(v));
  }

  // 8 a parse error is one error, not two (ESLint's errorCount already holds its fatalErrorCount). data/ is
  // prettierignored, so the broken file reaches ESLint only.
  {
    const parse = fixture((dir) => {
      write(dir, "data/broken.mjs", "export const x = (;\n");
      write(dir, "src/a.ts", "debugger;\n");
      return ["data/broken.mjs", "src/a.ts"];
    });
    const r = report(parse);
    check(
      r.lines.join("\n") === "lint: 2 errors, 0 warnings; format: 0 files differ",
      "8a one parse error plus one rule error counts 2 errors",
      show(r),
    );
    check(/^data\/broken\.mjs:\d+:\d+ error parse-error /m.test(r.log), "8b lint.log lists the parse error once", show(r));
  }

  // 9 a changed file whose name starts with "-" is a file, not an option, to both tools.
  {
    const dash = fixture((dir) => {
      write(dir, "-lead.ts", "debugger;\n");
      write(dir, "-ugly.ts", "export const   dashUgly =  [1,2,\n3] ;\n");
      return ["-lead.ts", "-ugly.ts"];
    });
    const r = report(dash);
    check(
      r.lines.join("\n") === "lint: 1 errors, 0 warnings; format: 1 files differ",
      "9a files named -lead.ts and -ugly.ts are linted and format-checked",
      show(r),
    );
    check(/^differs: -ugly\.ts$/m.test(r.log) && !/unknown option/i.test(r.log), "9b lint.log lists -ugly.ts and no option warning", show(r));
  }

  // 10 an uncommitted edit to a file that was already tracked at the base is in scope.
  {
    const edited = fixture((dir) => {
      write(dir, "src/clean-old.ts", 'export const cleanOld = "kept";\ndebugger;\n');
      write(dir, "src/clean-new.ts", 'export const cleanNew = "fine";\n');
      return ["src/clean-new.ts"];
    });
    const r = report(edited);
    check(
      r.lines.join("\n") === "lint: 1 errors, 0 warnings; format: 0 files differ",
      "10a an uncommitted debugger in a base file counts 1 error",
      show(r),
    );
    check(/^src\/clean-old\.ts:2:1 error no-debugger /m.test(r.log), "10b lint.log names the edited base file", show(r));
  }

  // 11 more than 80 changed files are split across tool calls and every call is counted.
  {
    const names = Array.from({ length: 81 }, (_, i) => `src/many/f${String(i).padStart(2, "0")}.ts`);
    const many = fixture((dir) => {
      for (const name of names) write(dir, name, "debugger;\n");
      write(dir, names[80], "debugger;\nexport const   last =  1 ;\n");
      return names;
    });
    const r = report(many);
    check(
      r.lines.join("\n") === "lint: 81 errors, 0 warnings; format: 1 files differ",
      "11a 81 changed files count 81 errors and the one differing file in the second chunk",
      show(r),
    );
    check(/^differs: src\/many\/f80\.ts$/m.test(r.log), "11b lint.log lists the 81st file as differing", show(r));
  }

  // 12 the commit under test is already the base tip (Deep verify on a push to mls-int, or a dispatch with no sha):
  // the report covers what that commit added, never a vacuous clean zero. A CI checkout is clean, so the whole failing
  // change (the untracked file and the delete too) is committed; case 13 covers a dirty tree at the base tip.
  {
    const pushed = fixture((dir) => [...failing(dir), "src/ugly new.ts", "src/gone.ts"]);
    const before = git(pushed, "rev-parse", "HEAD~1").trim();
    git(pushed, "update-ref", "refs/remotes/origin/mls-int-20261113", "HEAD");
    const want = "lint: 2 errors, 1 warnings; format: 1 files differ";
    const viaBefore = report(pushed, { LINT_BASE: before });
    check(viaBefore.lines.join("\n") === want, "12a LINT_BASE=<push before sha> counts the pushed errors", show(viaBefore));
    const noBefore = report(pushed);
    check(noBefore.lines.join("\n") === want, "12b with no LINT_BASE and HEAD == base tip, the report diffs against HEAD^1, not a clean zero", show(noBefore));
    check(/HEAD\^1/.test(noBefore.log), "12c lint.log says the base fell back to HEAD^1", show(noBefore));
    const createdBranch = report(pushed, { LINT_BASE: "0000000000000000000000000000000000000000" });
    check(createdBranch.lines.join("\n") === want, "12d an all-zero LINT_BASE (push that created the branch) uses the default base, not a tool error", show(createdBranch));
  }

  // 13 a local checkout at the base tip (a new cook worktree before its first commit). A clean tree falls back to
  // HEAD^1 like case 12; any local edit (new, changed or deleted file) is the change under test, so the report covers
  // only those edits and never blames the commit HEAD already is.
  {
    const tip = fixture((dir) => {
      failing(dir);
      git(dir, "checkout", "-q", "--", "src/gone.ts");
      rmSync(join(dir, "src/ugly new.ts"));
      return ["src/planted.ts", "src/mixed.tsx"];
    });
    git(tip, "update-ref", "refs/remotes/origin/mls-int-20261113", "HEAD");
    const reset = () => {
      git(tip, "checkout", "-q", "--", ".");
      git(tip, "clean", "-q", "-f", "--", "src");
    };
    const changedList = (log: string) => /changed files \(\d+\):\n((?: {2}.*\n)*)/.exec(log)?.[1].trim().split(/\n\s*/).filter(Boolean) ?? null;
    const ugly = "export const   uglyLocal =  [1,2,\n3] ;\n";

    const clean = report(tip);
    check(clean.lines.join("\n") === "lint: 2 errors, 1 warnings; format: 0 files differ", "13a a clean tree at the base tip reports what HEAD added", show(clean));

    write(tip, "src/ugly local.ts", ugly);
    const untracked = report(tip);
    check(untracked.lines.join("\n") === "lint: 0 errors, 0 warnings; format: 1 files differ", "13b one new untracked file at the base tip: only that file, not HEAD's commit", show(untracked));
    check(JSON.stringify(changedList(untracked.log)) === JSON.stringify(["src/ugly local.ts"]) && !/HEAD\^1/.test(untracked.log), "13c lint.log lists only the new file and no HEAD^1 fallback", show(untracked));
    const explicit = report(tip, { LINT_BASE: git(tip, "rev-parse", "HEAD~1").trim() });
    check(explicit.lines.join("\n") === "lint: 2 errors, 1 warnings; format: 1 files differ", "13d an explicit LINT_BASE on a dirty tree still covers the given range plus the local edit", show(explicit));
    reset();

    write(tip, "src/clean-old.ts", ugly);
    const edited = report(tip);
    check(edited.lines.join("\n") === "lint: 0 errors, 0 warnings; format: 1 files differ", "13e one uncommitted edit to a tracked file at the base tip: only that file", show(edited));
    check(JSON.stringify(changedList(edited.log)) === JSON.stringify(["src/clean-old.ts"]), "13f lint.log lists only the edited file", show(edited));
    reset();

    rmSync(join(tip, "src/gone.ts"));
    const deleted = report(tip);
    check(deleted.lines.join("\n") === "lint: 0 errors, 0 warnings; format: 0 files differ", "13g a local delete only at the base tip: nothing to lint, not HEAD's commit", show(deleted));
    reset();

    const again = report(tip);
    check(again.lines.join("\n") === "lint: 2 errors, 1 warnings; format: 0 files differ", "13h back to a clean tree, the HEAD^1 fallback returns", show(again));
  }
} catch (error) {
  check(false, `fixture setup: ${(error as Error).message}`);
} finally {
  for (const dir of fixtures) {
    const link = join(dir, "node_modules");
    try {
      rmdirSync(link);
    } catch {
      try {
        unlinkSync(link);
      } catch {
        // already gone
      }
    }
    // Only delete the fixture once the borrowed node_modules link is gone, so the delete can never reach the real one.
    if (!existsSync(link)) rmSync(dir, { recursive: true, force: true });
  }
}

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");
