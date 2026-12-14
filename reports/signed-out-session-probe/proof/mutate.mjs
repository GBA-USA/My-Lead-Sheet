// Bite proof for check:session-probe: each mutant of useAccount's probe must turn its named case red.
// Usage: node mutate.mjs <scratch tree>   (a `git archive` copy of the branch head with node_modules junctioned in)
// Runs only the check's fake-dom part (SESSION_PROBE_PART=node). Restores src/account.tsx after every mutant.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const tree = process.argv[2];
const file = join(tree, "src", "account.tsx");
const original = readFileSync(file, "utf8");

const MUTANTS = [
  ["M0 none (the unmutated head must be green)", null, null, []],
  ["M1 no 5 second cap (no signal on the request)", "fetch(input, { ...init, signal: cut.signal })", "fetch(input, init)", ["slow network"]],
  ["M2 cap at 15 s instead of 5 s", "cut.abort(), 5000)", "cut.abort(), 15000)", ["slow network"]],
  ["M3 a reply after the cut still applies", "!cut.signal.aborted && ", "", ["slow network"]],
  ["M4 a reply after a sign-in or sign-out still applies", "&& !decided.current &&", "&&", ["late reply dropped"]],
  ["M5 a reply after another tab's sign-in still applies", " && signedInMark() === null", "", ["late reply dropped"]],
  ["M6 a reply with no account is applied (signs out, wipes)", "!reply.account?.userId || ", "", ["server error"]],
  ["M7 the restored account's backup is not turned on", "backup.backupOn(reply.account.userId);", "", ["valid session no mark"]],
  [
    "M8 the probe holds the first screen",
    "    if (signedInMark() !== null) return;\n    const cut",
    "    if (signedInMark() !== null) return;\n    setChecking(true);\n    const cut",
    ["valid session no mark"],
  ],
  [
    "M9 a failed probe retries when back online",
    "      .catch(() => {})\n",
    '      .catch(() => addEventListener("online", () => api("/api/me").catch(() => {}), { once: true }))\n',
    ["offline and airplane mode"],
  ],
  [
    "M10 a 401 probe signs out (wipe)",
    "      .catch(() => {})\n",
    "      .catch((error) => error instanceof ApiError && error.status === 401 && remember(null))\n",
    ["401 no mark"],
  ],
  [
    "M11 the probe also runs on a launch with a mark",
    "    if (signedInMark() !== null) return;\n    const cut",
    "    const cut",
    ["one request per launch"],
  ],
  [
    "M12 the probe sends twice",
    'api<SignedIn>("/api/me", undefined, (input',
    'fetch("/api/me").catch(() => {}); api<SignedIn>("/api/me", undefined, (input',
    ["one request per launch"],
  ],
];

const eol = original.includes("\r\n") ? "\r\n" : "\n";
const rows = [];
let bad = 0;
for (const [name, from, to, want] of MUTANTS) {
  let text = original;
  if (from !== null) {
    const a = from.replaceAll("\n", eol);
    const count = text.split(a).length - 1;
    if (count !== 1) throw new Error(`${name}: anchor found ${count} times`);
    text = text.replace(a, to.replaceAll("\n", eol));
  }
  writeFileSync(file, text);
  let out;
  try {
    out = execFileSync(process.execPath, ["--experimental-strip-types", "scripts/check-session-probe.ts"], {
      cwd: tree,
      env: { ...process.env, SESSION_PROBE_PART: "node" },
      encoding: "utf8",
      maxBuffer: 1 << 26,
    });
  } catch (error) {
    out = String(error.stdout ?? "") + String(error.stderr ?? "");
  } finally {
    writeFileSync(file, original);
  }
  const red = out
    .split("\n")
    .filter((line) => line.startsWith("FAIL "))
    .map((line) => line.slice(5).split(":")[0]);
  const ok = want.length === 0 ? red.length === 0 && /7 of 7 cases ok/.test(out) : want.every((w) => red.includes(w));
  if (!ok) bad += 1;
  rows.push(`${ok ? "KILLED" : "SURVIVED"}\t${name}\twant red: ${want.join(", ") || "(none, all green)"}\tred: ${red.join(" | ") || "(none)"}`);
  if (from === null) rows[rows.length - 1] = `${ok ? "GREEN" : "NOT GREEN"}\t${name}\tred: ${red.join(" | ") || "(none)"}`;
  console.log(rows[rows.length - 1]);
}
console.log(bad ? `\n${bad} mutant(s) not caught as wanted` : `\nall ${MUTANTS.length - 1} mutants killed, head green`);
process.exit(bad ? 1 : 0);
