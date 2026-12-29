// Bite proof for the four usage cases that moved into check:api (reports/enforce-watch-guards/REPORT.md).
// Usage: node reports/enforce-watch-guards/proof/usage-bites.mjs
// Each mutant breaks one Worker or src line in its own temp copy and runs the one case that must turn red. Mutants run
// at the same time, three at once. The worktree is never edited. Exits 1 if a mutant survives.
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
const MUTANTS = [
  { name: "global cap never counted", title: "per-account and global limits", file: "worker/directory.ts", from: "    bump(sql, bucket, kind, GLOBAL_SCOPE);\n", to: "", wants: "a new account is refused once the global connect cap is full" },
  { name: "admin pause ignored", title: "paused refuses", file: "worker/directory.ts", from: ".toArray()[0]?.paused === 1;", to: ".toArray()[0]?.paused === 2;", wants: "Expected values" },
  { name: "RELAY_PAUSED ignored", title: "paused refuses", file: "worker/directory.ts", from: 'this.env.RELAY_PAUSED === "1"', to: 'this.env.RELAY_PAUSED === "never"', wants: "RELAY_PAUSED=1 refuses a new socket" },
  { name: "admin route takes any token", title: "daily counter", file: "worker/index.ts", from: "return crypto.subtle.timingSafeEqual(given, want);", to: "return true;", wants: "a wrong token of the right length is 404" },
  { name: "refusals not counted", title: "daily counter", file: "worker/usage-limits.ts", from: "    delta.busy ?? 0,\n", to: "    0,\n", wants: "today's row counts" },
  { name: "busy retry after 10 s", title: "paused room shows busy words", file: "src/links/server-link.ts", from: "const BUSY_RETRY_MS = 30_000;", to: "const BUSY_RETRY_MS = 10_000;", wants: "does not retry before 30 seconds" },
  { name: "busy words changed", title: "paused room shows busy words", file: "src/links/server-link.ts", from: '"Server is busy, try again later"', to: '"No signal"', wants: "the busy words" },
];
const LEAVE_OUT = new Set(["node_modules", ".git", "reports", "docs", "dist", ".verify-logs"]);

async function bite({ name, title, file, from, to, wants }) {
  const dir = mkdtempSync(join(tmpdir(), "usage-bite-"));
  try {
    for (const entry of readdirSync(repo)) if (!LEAVE_OUT.has(entry)) cpSync(join(repo, entry), join(dir, entry), { recursive: true });
    symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"), "junction");
    const path = join(dir, file);
    const text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
    if (text.split(from).length !== 2) throw new Error(`${name}: the line to break is not in ${file} exactly once`);
    writeFileSync(path, text.replace(from, () => to));
    const child = spawn(process.execPath, ["--experimental-strip-types", "scripts/check-api.ts", title], { cwd: dir });
    let out = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (out += chunk));
    const status = await new Promise((resolve) => child.on("exit", resolve));
    const red = status === 1 && out.includes(`FAIL ${title}`) && new RegExp(wants).test(out);
    console.log(`${red ? "ok  " : "FAIL"} ${name}: "${title}" exits ${status}`);
    console.log(`    | ${(out.match(/^(AssertionError|Error).*$/m) ?? [out.slice(0, 200)])[0]}`);
    return red;
  } finally {
    // The junction goes first, so the recursive delete can never follow it into the real node_modules.
    rmdirSync(join(dir, "node_modules"));
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

const queue = [...MUTANTS];
const results = [];
const lane = async () => {
  for (let next = queue.shift(); next; next = queue.shift()) results.push(await bite(next).catch((error) => (console.log(`FAIL ${error.message}`), false)));
};
await Promise.all([lane(), lane(), lane()]);
const survived = results.filter((red) => !red).length;
console.log(survived ? `${survived} of ${MUTANTS.length} mutants survived` : `all ${MUTANTS.length} mutants turned their case red`);
process.exit(survived ? 1 : 0);
