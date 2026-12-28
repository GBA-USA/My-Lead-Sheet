// Runs check:live-session-server on the base commit and on one-edit mutants of this tree, all at once, each in its own scratch copy.
// node reports/live-session-server/bites.mjs <base commit> [name,name]
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [base, only = ""] = process.argv.slice(2);
const root = resolve(import.meta.dirname, "../..");
const CHECK = "scripts/check-live-session-server.ts";
const GIG = "worker/room-gig.ts";
const RELAY = "worker/room-relay.ts";
const ROOM = "worker/room.ts";
/** name: [file, from, to, the cases that must go red] */
const BITES = {
  "lineup-defaults-to-everyone": [GIG, "lineup: lineupIn(c.body.lineup) };\n    const started", "lineup: c.body.lineup === undefined ? null as unknown as string[] : lineupIn(c.body.lineup) };\n    const started", ["lineup-required"], [GIG, "[...new Set(fields.lineup)]", "[...new Set(fields.lineup ?? [...active])]"]],
  "end-reads-planned-leader": [GIG, "liveOf(row) ?? row;", "row;", ["new-leader-ends", "who-may"]],
  "leader-from-body-lineup": [GIG, "leader: userId, backup: null", "leader: lineup.at(-1)!, backup: null", ["member-starts"]],
  "no-idle-end": [GIG, "!position(liveOf(row)!, at).ended", "!!row", ["stale-session"]],
  "let-in-skips-live-lineup": [ROOM, "this.tellGig(gigId, gigRelay.letIn(this.ctx.storage.sql, gigId, asker));", "", ["admitted-can-lead"]],
  "tap-not-carried-over": [RELAY, "const state = withLetIn(held, sent);", "const state = sent.state;", ["let-in-keeps-taps"]],
  "roster-to-leader-only": [GIG, "new Set([...lineup, ...adminIds", "new Set([...adminIds", ["roster-to-lineup"]],
  "asks-to-whole-lineup": [GIG, "filter((id) => mayAdmit(row, admins.has(id), id))", "filter((id) => admins.has(id) || lineupOf(row).includes(id))", ["roster-to-lineup"]],
  "members-may-plan": [GIG, `if (me.role !== "admin") throw refused("not-allowed");\n    const card`, "const card", ["planned-gig-unchanged"]],
};

function scratch(name) {
  const dir = mkdtempSync(join(tmpdir(), `lss-${name}-`));
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "junction");
  return dir;
}
const PARTS = ["src", "worker", "scripts", "package.json", "data", "tsconfig.json"];
const copy = (dir, parts) => parts.forEach((part) => cpSync(join(root, part), join(dir, part), { recursive: true, filter: (from) => !from.includes(".wrangler") }));
function edit(dir, file, from, to) {
  const path = join(dir, file);
  const text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  if (text.split(from).length !== 2) throw new Error(`${file}: "${from.slice(0, 50)}" is not there exactly once`);
  writeFileSync(path, text.replace(from, () => to));
}
const run = (dir) =>
  new Promise((done) => {
    let out = "";
    const child = spawn(process.execPath, ["--experimental-strip-types", CHECK], { cwd: dir });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (out += chunk));
    child.on("close", (code) => done({ code, out }));
  });
const reds = (out) => [...out.matchAll(/^FAIL ([\w-]+)/gm)].map((match) => match[1]);

const jobs = [];
const wanted = (name) => !only || only.split(",").includes(name);
if (wanted("base")) {
  const dir = scratch("base");
  copy(dir, PARTS);
  rmSync(join(dir, "worker"), { recursive: true });
  const tar = execFileSync("git", ["archive", "--format=tar", base, "worker"], { cwd: root, maxBuffer: 1e9 });
  mkdirSync(join(dir, "worker"));
  execFileSync("tar", ["-xf", "-"], { cwd: dir, input: tar });
  jobs.push({ name: "base", dir, want: null });
}
for (const [name, [file, from, to, want, ...more]] of Object.entries(BITES).filter(([name]) => wanted(name))) {
  const dir = scratch(name);
  copy(dir, PARTS);
  for (const one of [[file, from, to], ...more]) edit(dir, ...one);
  jobs.push({ name, dir, want });
}
let bad = 0;
const lines = [];
const queue = [...jobs];
const worker = async () => {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const { code, out } = await run(job.dir);
    const red = reds(out);
    const good = code !== 0 && (job.want ? job.want.every((name) => red.includes(name)) : red.length > 0);
    if (!good) bad += 1;
    lines.push(`${good ? "ok  " : "FAIL"} ${job.name}: exit ${code}, red: ${red.join(", ") || "none"}${red.length ? "" : `\n${out.slice(-800)}`}`);
    rmdirSync(join(job.dir, "node_modules"));
    rmSync(job.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
};
await Promise.all(Array.from({ length: 4 }, worker));
console.log(lines.sort().join("\n"));
process.exit(bad ? 1 : 0);
