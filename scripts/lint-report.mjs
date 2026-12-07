// npm run lint:report: the watch-only lint and format report (mls-lint-watch, Dec 2026).
// Runs ESLint and `prettier --check` on the files changed against the merge base with origin/mls-int-20261113
// (LINT_BASE overrides the ref), prints one line, writes the full output to $VERIFY_LOG_DIR/lint.log, and always exits 0.
//   lint: <errors> errors, <warnings> warnings; format: <n> files differ
//   lint: tool error            (a tool crashed or the base is missing; lint.log says why)
// `--all` lints and format-checks the whole repo instead of the changed files (for a baseline count).
// Off switches live with the callers: VERIFY_LINT=0 in scripts/verify.sh, repo variable LINT_WATCH=off in Deep verify.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

const root = fileURLToPath(new URL("..", import.meta.url));
// GitHub sends an all-zero `before` sha for a push that created the branch; that names no commit.
const base = process.env.LINT_BASE && !/^0+$/.test(process.env.LINT_BASE) ? process.env.LINT_BASE : "origin/mls-int-20261113";
const all = process.argv.includes("--all");
const logDir = resolve(root, process.env.VERIFY_LOG_DIR || ".verify-logs");
const ESLINT = join(root, "node_modules", "eslint", "bin", "eslint.js");
const PRETTIER = join(root, "node_modules", "prettier", "bin", "prettier.cjs");
const LINTED = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const CHUNK = 80; // files per tool call, well under the Windows command-line limit

const log = [];
const note = (line) => log.push(line);

class ToolError extends Error {}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: 240_000, windowsHide: true });
  if (r.error) throw new ToolError(`${cmd} ${args.slice(0, 3).join(" ")}: ${r.error.message}`);
  return { status: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
}

function gitList(args) {
  const r = run("git", args);
  if (r.status !== 0) throw new ToolError(`git ${args.join(" ")} exited ${r.status}: ${r.err.trim()}`);
  return r.out.split("\0").filter(Boolean);
}

function changedFiles() {
  const r = run("git", ["merge-base", "HEAD", base]);
  if (r.status !== 0) throw new ToolError(`no merge base between HEAD and ${base} (fetch it; CI needs fetch-depth: 0): ${r.err.trim()}`);
  let mergeBase = r.out.trim();
  note(`base: ${base} (merge base ${mergeBase})`);
  // HEAD already in the base with a clean tree (Deep verify on a push to it, or a dispatch of its head) would diff to
  // nothing, so report what HEAD itself added. With any local edit (a cook worktree at the base tip before its first
  // commit) those edits are the change under test, so keep the merge base and never blame the commit HEAD already is.
  if (mergeBase === run("git", ["rev-parse", "HEAD"]).out.trim() && gitList(["status", "--porcelain", "-z", "--untracked-files=all"]).length === 0) {
    const parent = run("git", ["rev-parse", "--verify", "-q", "HEAD^1"]);
    if (parent.status !== 0) throw new ToolError(`HEAD is ${base} and has no parent to diff against`);
    mergeBase = parent.out.trim();
    note(`HEAD is already in ${base}, so the base is HEAD^1 (${mergeBase})`);
  }
  // Committed and uncommitted changes against the merge base, plus new untracked files. Deleted files drop out.
  const tracked = gitList(["-c", "core.quotepath=off", "diff", "--name-only", "-z", "--diff-filter=ACMRT", mergeBase, "--"]);
  const untracked = gitList(["-c", "core.quotepath=off", "ls-files", "--others", "--exclude-standard", "-z"]);
  return [...new Set([...tracked, ...untracked])].filter((file) => existsSync(join(root, file))).sort();
}

const chunks = (files) => Array.from({ length: Math.ceil(files.length / CHUNK) }, (_, i) => files.slice(i * CHUNK, (i + 1) * CHUNK));

function eslint(files) {
  const found = [];
  for (const part of all ? [["."]] : chunks(files)) {
    const r = run(process.execPath, [ESLINT, "--format", "json", "--no-warn-ignored", "--", ...part]);
    // ESLint exits 0 (clean) or 1 (lint errors); anything else is a crash or a bad config.
    if (r.status !== 0 && r.status !== 1) throw new ToolError(`eslint exited ${r.status}:\n${(r.err || r.out).trim()}`);
    try {
      found.push(...JSON.parse(r.out));
    } catch {
      throw new ToolError(`eslint printed no JSON (exit ${r.status}):\n${(r.err || r.out).trim().slice(0, 4000)}`);
    }
  }
  return found;
}

function prettier(files) {
  const differ = [];
  for (const part of all ? [["."]] : chunks(files)) {
    const r = run(process.execPath, [PRETTIER, "--check", "--no-color", "--ignore-unknown", "--no-error-on-unmatched-pattern", "--", ...part]);
    // Prettier can color "[warn]" even into a pipe (FORCE_COLOR), so drop ANSI codes before reading the file names.
    const text = stripVTControlCharacters(`${r.out}${r.err}`);
    note(text.trim());
    // Prettier exits 0 (all formatted) or 1 (some differ); 2 is a crash, a bad config or a file it cannot parse.
    if (r.status !== 0 && r.status !== 1) throw new ToolError(`prettier exited ${r.status}:\n${text.trim()}`);
    for (const m of text.matchAll(/^\[warn\] (.+)$/gm)) {
      const file = m[1].trim().replaceAll("\\", "/");
      if (!/^Code style issues /.test(file)) differ.push(file);
    }
  }
  return differ;
}

let summary = "lint: tool error";
const started = Date.now();
try {
  const files = all ? [] : changedFiles();
  note(all ? "scope: whole repo (--all)" : `changed files (${files.length}):`);
  for (const file of files) note(`  ${file}`);

  const lintTargets = files.filter((file) => LINTED.test(file));
  const results = all || lintTargets.length ? eslint(lintTargets) : [];
  let errors = 0;
  let warnings = 0;
  const rules = new Map();
  note("");
  note(`eslint: ${all ? "whole repo" : `${lintTargets.length} files`}`);
  for (const result of results) {
    errors += result.errorCount; // already includes fatalErrorCount (parse errors)
    warnings += result.warningCount;
    const file = relative(root, result.filePath).replaceAll("\\", "/");
    for (const m of result.messages) {
      const rule = m.ruleId ?? (m.fatal ? "parse-error" : "(no rule)");
      rules.set(rule, (rules.get(rule) ?? 0) + 1);
      note(`${file}:${m.line ?? 0}:${m.column ?? 0} ${m.severity === 2 ? "error" : "warning"} ${rule} ${m.message}`);
    }
  }
  note("rules by count:");
  for (const [rule, count] of [...rules].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) note(`  ${count} ${rule}`);

  note("");
  note(`prettier --check: ${all ? "whole repo" : `${files.length} files (unknown types and .prettierignore skipped)`}`);
  const differ = all || files.length ? prettier(files) : [];
  for (const file of differ) note(`differs: ${file}`);

  summary = `lint: ${errors} errors, ${warnings} warnings; format: ${differ.length} files differ`;
} catch (error) {
  note("");
  note(`tool error: ${error instanceof ToolError ? error.message : (error?.stack ?? String(error))}`);
}
note("");
note(`seconds: ${((Date.now() - started) / 1000).toFixed(1)}`);
note(`summary: ${summary}`);

try {
  mkdirSync(logDir, { recursive: true });
  writeFileSync(join(logDir, "lint.log"), log.join("\n") + "\n");
} catch (error) {
  console.error(`lint-report: could not write ${join(logDir, "lint.log")}: ${error.message}`);
}
console.log(summary);
process.exitCode = 0;
