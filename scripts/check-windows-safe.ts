// check:windows-safe — keep the tree and scripts runnable on a Windows cook laptop.
//
// W1: every git-tracked path is a legal Windows path (no : * ? " < > |, no trailing space or dot,
//     no reserved device names).
// W2: scripts create directory links with symlinkSync/symlink only when the third argument is "junction".
// W3: scripts do not hardcode container artifact paths under the cook VM prefix.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const INVALID_CHAR = /[:*?"<>|]/;
const RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i;
const CURSOR_PATH = ["", "opt", "cursor", ""].join("/");
const W1_FIX = "rename the path so every segment is a legal Windows name (no : * ? \" < > |, no trailing space or dot, no CON/PRN/AUX/NUL/COM1-9/LPT1-9)";
const W2_FIX = 'pass "junction" as the third argument so Windows can create a directory junction';
const W3_FIX = `use process.env.ARTIFACT_DIR || join(tmpdir(), ...) instead of a hardcoded ${CURSOR_PATH} path`;

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

function windowsPathProblem(path: string): string | null {
  for (const part of path.split(/[/\\]/)) {
    if (!part || part === "." || part === "..") continue;
    const bad = part.match(INVALID_CHAR);
    if (bad) return `Windows-invalid character '${bad[0]}'`;
    if (/[ .]$/.test(part)) return "trailing space or dot";
    if (RESERVED.test(part)) return `reserved name '${part}'`;
  }
  return null;
}

function stripCommentsAndStrings(source: string, keepStrings: boolean): string {
  const out = source.split("");
  const blank = (from: number, to: number) => {
    for (let k = from; k < to && k < out.length; k += 1) if (out[k] !== "\n") out[k] = " ";
  };
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      const stop = end < 0 ? source.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end < 0 ? source.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < source.length && source[j] !== c) {
        if (source[j] === "\\") j += 2;
        else if (c !== "`" && source[j] === "\n") break;
        else j += 1;
      }
      if (!keepStrings) blank(i + 1, j);
      i = Math.min(j + 1, source.length);
    } else {
      i += 1;
    }
  }
  return out.join("");
}

const lineAt = (source: string, offset: number) => source.slice(0, offset).split("\n").length;

function callArgs(source: string, openParen: number): string[] {
  const args: string[] = [];
  let i = openParen + 1;
  let start = i;
  let depth = 0;
  let quote: string | null = null;
  while (i < source.length) {
    const c = source[i];
    if (quote) {
      if (c === "\\") i += 2;
      else {
        if (c === quote) quote = null;
        i += 1;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
      i += 1;
      continue;
    }
    if (c === "(" || c === "[" || c === "{") {
      depth += 1;
      i += 1;
      continue;
    }
    if (c === ")" || c === "]" || c === "}") {
      if (c === ")" && depth === 0) {
        const last = source.slice(start, i).trim();
        if (last || args.length) args.push(last);
        return args;
      }
      depth -= 1;
      i += 1;
      continue;
    }
    if (c === "," && depth === 0) {
      args.push(source.slice(start, i).trim());
      start = i + 1;
    }
    i += 1;
  }
  return args;
}

const isJunctionArg = (arg: string | undefined) => arg === '"junction"' || arg === "'junction'";

type Hit = { line: number; detail: string };

function symlinkHits(source: string): Hit[] {
  const code = stripCommentsAndStrings(source, false);
  const hits: Hit[] = [];
  for (const match of code.matchAll(/\bsymlink(?:Sync)?\s*\(/g)) {
    const open = match.index + match[0].length - 1;
    const args = callArgs(source, open);
    if (isJunctionArg(args[2])) continue;
    hits.push({
      line: lineAt(source, match.index),
      detail: `${match[0].replace(/\s*\($/, "")} without "junction" as 3rd argument`,
    });
  }
  return hits;
}

function cursorPathHits(source: string): Hit[] {
  const scanned = stripCommentsAndStrings(source, true);
  const hits: Hit[] = [];
  let from = 0;
  while (from < scanned.length) {
    const at = scanned.indexOf(CURSOR_PATH, from);
    if (at < 0) break;
    hits.push({ line: lineAt(source, at), detail: `hardcoded ${CURSOR_PATH} path` });
    from = at + CURSOR_PATH.length;
  }
  return hits;
}

const sourcesIn = (dir: string, pattern: RegExp) =>
  existsSync(join(root, dir))
    ? readdirSync(join(root, dir), { recursive: true })
        .map((name) => `${dir}/${String(name).replaceAll("\\", "/")}`)
        .filter((file) => pattern.test(file) && !/(^|\/)(node_modules|\.[^/]+)\//.test(file))
    : [];

const scriptFiles = sourcesIn("scripts", /\.(ts|mjs|js)$/).sort();

// --- self-tests (planted fixtures) ---
const w1Planted = "reports/session-security/logs/also-run/check:auth.log";
const w1Problem = windowsPathProblem(w1Planted);
check(w1Problem !== null && w1Problem.includes(":"), `self-test W1 catches ${w1Planted} (${w1Problem ?? "missed"})`);
check(windowsPathProblem("scripts/check-windows-safe.ts") === null, "self-test W1 passes a legal tracked path");
check(windowsPathProblem("NUL.txt") !== null, "self-test W1 catches reserved name NUL.txt");
check(windowsPathProblem("notes.") !== null, "self-test W1 catches a trailing dot");

const w2Planted = 'symlinkSync(join(root, "node_modules"), join(baseRoot, "node_modules"))';
const w2Found = symlinkHits(w2Planted);
check(w2Found.length === 1 && w2Found[0].line === 1, `self-test W2 catches bare ${w2Planted} (found: ${w2Found.map((h) => h.line).join(",") || "none"})`);
check(symlinkHits(`${w2Planted.slice(0, -1)}, "junction")`).length === 0, 'self-test W2 passes symlinkSync(..., "junction")');
check(symlinkHits(`// ${w2Planted}`).length === 0, "self-test W2 ignores a line comment");
check(symlinkHits(`const note = ${JSON.stringify(w2Planted)};`).length === 0, "self-test W2 ignores a string literal");

const w3Planted = `mkdirSync("${CURSOR_PATH}artifacts", { recursive: true })`;
const w3Found = cursorPathHits(w3Planted);
check(w3Found.length === 1 && w3Found[0].line === 1, `self-test W3 catches ${w3Planted} (found: ${w3Found.map((h) => h.line).join(",") || "none"})`);
check(cursorPathHits(`// ${w3Planted}`).length === 0, "self-test W3 ignores a line comment");
check(cursorPathHits('mkdirSync(join(tmpdir(), "artifacts"), { recursive: true })').length === 0, "self-test W3 passes a tmpdir write");

const selfTestFailures = failures;
if (selfTestFailures === 0) console.log("PASS self-tests");
else console.log(`FAIL self-tests (${selfTestFailures})`);

// --- W1 tracked paths ---
const listed = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const tracked = listed.split("\0").filter(Boolean);
let w1Offenders = 0;
for (const path of tracked) {
  const problem = windowsPathProblem(path);
  if (!problem) continue;
  w1Offenders += 1;
  check(false, `W1 ${path} ${problem}: ${W1_FIX}`);
}
check(tracked.length > 0 && w1Offenders === 0, `W1 ${tracked.length} tracked paths are Windows-safe (${w1Offenders} offending)`);
if (w1Offenders === 0) console.log("PASS W1");
else console.log(`FAIL W1 (${w1Offenders})`);

// --- W2 symlinks ---
let w2Offenders = 0;
for (const file of scriptFiles) {
  const hits = symlinkHits(readFileSync(join(root, file), "utf8"));
  for (const hit of hits) {
    w2Offenders += 1;
    check(false, `W2 ${file}:${hit.line} ${hit.detail}: ${W2_FIX}`);
  }
}
check(scriptFiles.length > 0 && w2Offenders === 0, `W2 ${scriptFiles.length} scripts use junction symlinks (${w2Offenders} offending)`);
if (w2Offenders === 0) console.log("PASS W2");
else console.log(`FAIL W2 (${w2Offenders})`);

// --- W3 container paths ---
let w3Offenders = 0;
for (const file of scriptFiles) {
  const hits = cursorPathHits(readFileSync(join(root, file), "utf8"));
  for (const hit of hits) {
    w3Offenders += 1;
    check(false, `W3 ${file}:${hit.line} ${hit.detail}: ${W3_FIX}`);
  }
}
check(scriptFiles.length > 0 && w3Offenders === 0, `W3 ${scriptFiles.length} scripts avoid hardcoded ${CURSOR_PATH} paths (${w3Offenders} offending)`);
if (w3Offenders === 0) console.log("PASS W3");
else console.log(`FAIL W3 (${w3Offenders})`);

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");
