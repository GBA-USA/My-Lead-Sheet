// Runs check:live-session-menu on the base's src, and one-edit mutants of HEAD on the case each must turn red, 2 at a time in
// scratch copies (each run starts five Chromes). `why` is in the red line, so a mutant caught by a slow machine is not counted.
// node reports/live-session-menu/bites.mjs <base commit> [name,name]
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
  "escape-shuts-drawer": ["keys", "", [BAR, "    if (inMenu) return closeMenu();\n", ""]],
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
async function bite(name) {
  const dir = scratch(name);
  const [target, why, ...edits] = BITES[name] ?? ["", ""];
  if (name === "base") {
    rmSync(join(dir, "src"), { recursive: true });
    unpack(dir, base, ["src"]);
  }
  edits.forEach((change) => edit(dir, change));
  const { code, out } = await new Promise((done) => {
    let out = "";
    const child = spawn(process.execPath, ["--experimental-strip-types", "scripts/check-live-session-menu.ts"], { cwd: dir, env: { ...process.env, ...(target ? { ONLY: target } : {}) } });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (out += chunk));
    child.on("close", (code) => done({ code, out }));
  });
  // The junction goes first, so removing the copy never walks into the real node_modules.
  rmdirSync(join(dir, "node_modules"));
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const lines = out.split("\n").filter((line) => /^(ok {3}|FAIL )/.test(line));
  const red = lines.filter((line) => line.startsWith("FAIL"));
  // The control is HEAD unedited in the same scratch copy, and must pass.
  if (name === "control") {
    console.log(`${code === 0 ? "passes" : "BROKEN"} control | exit=${code} | ${red.length} red of ${lines.length}`);
    return code === 0;
  }
  const caught = code === 1 && (target ? red.some((line) => line.startsWith(`FAIL ${target}`) && line.slice(line.indexOf(": ", line.indexOf(": ") + 2)).includes(why)) : red.length > 0) && !red.some((line) => line.startsWith("FAIL setup"));
  console.log(`${caught ? "bites" : "MISSED"} ${name} | exit=${code} | ${red.length} red of ${lines.length}`);
  for (const line of red) console.log(`      ${line.slice(0, 420)}`);
  if (lines.length === 0) console.log(out.trim().split("\n").slice(-12).join("\n").slice(0, 900));
  return caught;
}

const queue = ["control", "base", ...Object.keys(BITES)].filter((name) => !only || only.split(",").includes(name));
let missed = 0;
await Promise.all(Array.from({ length: 2 }, async () => {
  for (let name = queue.shift(); name; name = queue.shift()) if (!(await bite(name))) missed += 1;
}));
if (missed) process.exit(1);
