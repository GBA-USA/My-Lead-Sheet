// Runs check:live-session-menu on HEAD unedited, on the base's src, and on one-edit mutants of HEAD, one scratch copy at a time.
// Signing five phones in takes over a minute, so mutants aimed at different cases share a copy (GROUPS). Each must still turn its
// own case red with its own words, `why`, so a red from a slow machine or from another mutant is not counted.
// node reports/live-session-menu/bites.mjs <base commit> [group,group]
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [base, only = ""] = process.argv.slice(2);
const root = resolve(import.meta.dirname, "../..");
const MENU = "src/live-session-menu.tsx", BAR = "src/stage-bar.tsx", LIVE = "src/gig-live.tsx";
/** name: [the case that must go red, why, ...[file, from, to]] */
const BITES = {
  "no-roster": ["roster-shows", "roster", [MENU, "{state.lineup.includes(live.me) ? <Roster", "{false ? <Roster"]],
  "guest-sees-roster": ["roster-shows", "no roster, no names", [MENU, "{state.lineup.includes(live.me) ? <Roster", "{true ? <Roster"]],
  "asks-leader-only": ["let-in", "Ada's phone", [MENU, "<Asks live={live} leads={roles.handOff} />", "{roles.handOff ? <Asks live={live} leads /> : null}"]],
  "old-leader-keeps-asks": ["hand-off-to-admitted", "sees no ask", [LIVE, "asked.led && ledBy !== me ? NO_ASKS : asked.list", "asked.list"]],
  "new-leader-not-told": ["hand-off-to-admitted", "Joy's ask on Kit's phone", [LIVE, `joined.room.send({ kind: "roster-ask", gigId: joined.gig.gigId })`, "undefined"]],
  "end-for-anyone": ["hand-off-to-admitted", "has no End", [MENU, `{leads ? (\n        <button {...hold("end"`, `{true ? (\n        <button {...hold("end"`]],
  "leave-rejoins": ["player-leaves", "Mo", [LIVE, "[...dismissed, ...left]", "dismissed"]],
  "leave-hides-the-gig": ["player-leaves", "Join gig", [LIVE, "setLeft((ids) => [...ids, gig.gigId]);", "setDismissed((ids) => [...ids, gig.gigId]);"]],
  "leader-can-leave": ["leader-must-hand-off", "Leave is off", [MENU, "disabled={leads} aria", "aria"]],
  "end-is-only-leave": ["end-for-all", "say the gig ended", [MENU, `read("/api/bands/gig/end", { bandId: live.gig.bandId, gigId: live.gig.gigId })`, "Promise.resolve(live.leave())"]],
  "end-fails-silently": ["offline", "End's words", [MENU, "setProblem(endProblem(caught))", "void endProblem(caught)"]],
  "no-signal-line": ["offline", "the no-signal line", [MENU, "{!online && (", "{false && ("]],
  "focus-lost": ["keys", "focus on •••", [BAR, "    more.current?.focus({ preventScroll: true });\n", ""]],
  "escape-shuts-drawer": ["keys", "focus on •••", [BAR, "    if (inMenu) return closeMenu();\n", ""]],
  "load-never-retried": ["menu-not-loaded", "the menu", [BAR, "    if (!Menu) void loadMenu().then(redraw);\n", ""]],
  "menu-too-wide": ["screens", "runs off the side", ["src/stage.css", ".stage-panel > .lineup-ask,\n.session-roster {\n  flex: 1 0 100%;", ".stage-panel > .lineup-ask,\n.session-roster {\n  flex: 1 0 130%;"]],
};

const unpack = (dir, commit, paths = []) => execFileSync("tar", ["-xf", "-"], { cwd: dir, input: execFileSync("git", ["archive", "--format=tar", commit, ...paths], { cwd: root, maxBuffer: 1e9 }) });
function scratch(name) {
  const dir = mkdtempSync(join(tmpdir(), `lsm-${name}-`));
  unpack(dir, "HEAD", ["src", "worker", "scripts", "data", "public", "functions", "index.html", "package.json", "package-lock.json", "vite.config.ts", "tsconfig.json"]);
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "junction");
  return dir;
}
function edit(dir, [file, from, to]) {
  const text = readFileSync(join(dir, file), "utf8").replaceAll("\r\n", "\n");
  if (text.split(from).length !== 2) throw new Error(`${file}: "${from.slice(0, 50)}" is not there exactly once`);
  writeFileSync(join(dir, file), text.replace(from, () => to));
}
/** No two in a group aim at the same case, and none changes what another's case does before its `why`. */
const GROUPS = {
  control: [],
  base: [],
  "roster-1": ["no-roster"],
  "roster-2": ["guest-sees-roster"],
  a: ["asks-leader-only", "leave-rejoins", "leader-can-leave", "end-is-only-leave", "no-signal-line", "focus-lost"],
  b: ["old-leader-keeps-asks", "leave-hides-the-gig", "end-fails-silently", "escape-shuts-drawer", "load-never-retried"],
  c: ["end-for-anyone"],
  d: ["new-leader-not-told", "menu-too-wide"],
};

async function run(group) {
  const dir = scratch(group);
  const names = GROUPS[group];
  if (group === "base") {
    rmSync(join(dir, "src"), { recursive: true });
    unpack(dir, base, ["src"]);
  }
  for (const name of names) BITES[name].slice(2).forEach((change) => edit(dir, change));
  const cases = names.map((name) => BITES[name][0]).join();
  const { code, out } = await new Promise((done) => {
    let out = "";
    const child = spawn(process.execPath, ["--experimental-strip-types", "scripts/check-live-session-menu.ts"], { cwd: dir, env: { ...process.env, ...(cases ? { ONLY: cases } : {}) } });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (out += chunk));
    child.on("close", (code) => done({ code, out }));
  });
  // The junction goes first, so removing the copy never walks into the real node_modules.
  rmdirSync(join(dir, "node_modules"));
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const lines = out.split("\n").filter((line) => /^(ok {3}|FAIL )/.test(line));
  const red = lines.filter((line) => line.startsWith("FAIL"));
  const clean = lines.length > 0 && !red.some((line) => line.startsWith("FAIL setup"));
  console.log(`${group} | exit=${code} | ${red.length} red of ${lines.length}`);
  if (!clean) console.log(out.trim().split("\n").slice(-12).join("\n").slice(0, 900));
  if (names.length === 0) {
    const good = clean && (group === "control" ? code === 0 : code === 1);
    console.log(`  ${good ? "as wanted" : "WRONG"}`);
    for (const line of red) console.log(`      ${line.slice(0, 420)}`);
    return good ? 0 : 1;
  }
  let missed = 0;
  for (const name of names) {
    const [target, why] = BITES[name];
    const line = red.find((each) => each.startsWith(`FAIL ${target}`));
    const caught = clean && code === 1 && !!line && line.slice(line.indexOf(": ", line.indexOf(": ") + 2)).includes(why);
    if (!caught) missed += 1;
    console.log(`  ${caught ? "bites" : "MISSED"} ${name}\n      ${line?.slice(0, 420) ?? `${target} is green`}`);
  }
  return missed;
}

let missed = 0;
for (const group of Object.keys(GROUPS)) if (!only || only.split(",").includes(group)) missed += await run(group);
if (missed) process.exit(1);
