/**
 * Bite proof for check:stale-takeover. Runs the check on copies of src/ and worker/ in a temp folder: as they are (green),
 * as they were before the fix (red on B, F, B-key and F-key), and with one part of the fix taken out at a time (red).
 *   node reports/stale-takeover/proof/bites.mjs
 */
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "stale-bites-"));
const BASE = "837802ef";
const GIG = "src/gig-state.ts", PHONE = "src/leader-fanout.ts", ROOM = "worker/room-relay.ts";
const JOIN = "merge(incoming, local, unmarkedKept(local, incoming))";

/** name, file, what goes, what comes, and a case that must be among the red ones */
const MUTANTS = [
  ["a new leader's whole copy replaces the one held", GIG, JOIN, "incoming", "B "],
  ["the copy held always wins", GIG, JOIN, "{ ...local, leader: incoming.leader, epoch: incoming.epoch, claim: incoming.claim, handoff: null, last: null, rev: Math.max(local.rev, incoming.rev) + 1 }", "the same field moved"],
  ["the earlier change of a field wins", GIG, "found && !later(one.version, found.version) ? found : one", "found && later(one.version, found.version) ? found : one", "taker-newer"],
  ["only the scroll is joined", GIG, "for (const field of fieldsOf(...copies)) {", 'for (const field of ["scroll"]) {', "B-key"],
  ["a joined copy gets no newer rev", GIG, "rev: Math.max(state.rev, other.rev) + 1,", "rev: state.rev,", "a direct copy"],
  ["a change of leader marks what it moves as changed", GIG, "next.epoch === state.epoch ? stamp(state, next, now, carriesOn) : next", "stamp(state, next, now, carriesOn)", "backup"],
  ["states with no versions follow no rule", GIG, "    return missed;", "    return false;", "B the admin takes over, the stop reached the room but not the admin: it stays stopped [states"],
  ["a player let in before versions is forgotten", GIG, "return lineupMissed(local, incoming);", "return false;", "field lineup"],
  ["an ended gig is not kept ended", GIG, 'if (field === "status") return local.status === "ended";', 'if (field === "status") return false;', "ended"],
  ["a tempo and an undo count as new changes of the scroll", GIG, "stamp(state, next, now, carriesOn)", "stamp(state, next, now)", "tempo"],
  ["any name among the versions is a field", GIG, ".filter((name) => name.startsWith(KEY))", "", "guard"],
  ["a backup who led is lost as backup", GIG, "if (named && merged.backup === null", "if (false && named && merged.backup === null", "backup"],
  ["the room stores what it was sent", ROOM, "receive(held, sent.state)", "({ state: sent.state })", "B "],
  ["a phone takes a direct copy whole", PHONE, "kept ? receive(kept, line).state : line", "line", "a direct copy"],
  ["the new leader does not pass the room's correction on", PHONE, 'if (via === "room" && next.leader === me) spread(', 'if (false) spread(', "a phone with only a direct link"],
  ["a correction drops the leader's own unsent change", PHONE, "mine && next.leader === me && next !== incoming ? { ...mine, state: next } : null", "null", null],
];

function setUp(id, from = root) {
  const dir = join(temp, id);
  mkdirSync(join(dir, "scripts"), { recursive: true });
  for (const part of ["src", "worker", "data"]) cpSync(join(from, part), join(dir, part), { recursive: true, filter: (path) => !path.includes(".wrangler") });
  for (const file of ["scripts/check-stale-takeover.ts", "package.json", "tsconfig.json"]) cpSync(join(root, file), join(dir, file));
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "junction");
  return dir;
}
const run = (dir) => new Promise((done) => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "scripts/check-stale-takeover.ts"], { cwd: dir });
  let out = "";
  child.stdout.on("data", (text) => (out += text));
  child.stderr.on("data", (text) => (out += text));
  child.on("close", (code) => done({ code, out, red: out.split("\n").filter((line) => line.startsWith("FAIL ")).map((line) => line.slice(5)), ok: (out.match(/^ok /gm) ?? []).length }));
});

const old = join(temp, "old");
mkdirSync(old);
execFileSync("tar", ["-xf", "-", "-C", "old"], { cwd: temp, input: execFileSync("git", ["archive", BASE, "src", "worker", "data"], { cwd: root, maxBuffer: 1 << 30 }) });

const jobs = [
  { name: `the source as it is`, dir: setUp("head"), good: ({ code }) => code === 0 },
  { name: `the source before the fix, ${BASE}`, dir: setUp("base", old), good: ({ red }) => ["B ", "F ", "B-key", "F-key"].every((start) => red.filter((line) => line.startsWith(start)).length === 2) && !red.some((line) => /^([ACDEG] |taker-newer)/.test(line)) },
  ...MUTANTS.map(([name, file, was, now, due], i) => {
    const dir = setUp(`m${i}`);
    const text = readFileSync(join(dir, file), "utf8");
    if (text.split(was).length !== 2) throw new Error(`${name}: found ${text.split(was).length - 1} times in ${file}`);
    writeFileSync(join(dir, file), text.replace(was, () => now));
    return { name: `mutant: ${name}`, dir, good: ({ code, red }) => code === 1 && red.length > 0 && (!due || red.some((line) => line.startsWith(due))) };
  }),
];
let bad = 0;
const waiting = [...jobs];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let job; (job = waiting.shift()); ) job.result = await run(job.dir);
}));
for (const { name, good, result } of jobs) {
  const met = good(result);
  bad += met ? 0 : 1;
  console.log(`${met ? "ok  " : "FAIL"} ${name}: exit ${result.code}, ${result.ok} ok, ${result.red.length} red`);
  for (const line of result.red) console.log(`       ${line.slice(0, 170)}`);
  if (!result.ok) console.log(result.out.slice(-1500));
}
for (const { dir } of jobs) unlinkSync(join(dir, "node_modules"));
rmSync(temp, { recursive: true, force: true });
console.log(bad ? `${bad} not as expected` : `all ${jobs.length} as expected`);
process.exit(bad ? 1 : 0);
