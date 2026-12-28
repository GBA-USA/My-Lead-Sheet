// Runs check:live-banner on the base's src, and one-edit mutants of HEAD on the case each must turn red, 4 at a time in scratch copies.
// node reports/live-join-banner/bites.mjs <base commit> [name,name]
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [base, only = ""] = process.argv.slice(2);
const root = resolve(import.meta.dirname, "../..");
const BANNER = "src/live-banner.tsx", PAGE = "src/band-page.tsx", VIEW = "src/band-setlist-view.tsx";
/** name: [the case that must go red, ...[file, from, to]] */
const BITES = {
  "no-page-mount": ["ticked-sees-join", [PAGE, "        <LiveBanner me={me} bandId={bandId} gigs={gigs} reload={loadGigs} />\n", ""]],
  "no-setlist-mount": ["ticked-sees-join", [VIEW, "      <LiveBanner me={me} bandId={bandId} setlistId={setlist.setlistId} />\n", ""]],
  "every-setlist": ["ticked-sees-join", [BANNER, "liveSessions(gigs, me, setlistId)", "liveSessions(gigs, me)"]],
  "join-does-nothing": ["ticked-sees-join", [BANNER, "onClick={() => requestLive(gig)}", "onClick={() => {}}"]],
  "ended-too": ["sessions-model", [BANNER, `gig.status === "live" && `, ""]],
  "second-poll": ["four-reads", [BANNER, `parseHash(window.location.hash).name === "band"`, "false"]],
  "ask-forgotten": ["unticked-sees-ask", [BANNER, "(view) => live && waiting(view) && setAsked(true)", "() => {}"]],
  "ask-fails-silently": ["unticked-sees-ask", [BANNER, "else setError(message(caught));", ""]],
  "everyone-asks": ["ask-then-admitted", [BANNER, "playing: gig.lineup.includes(me)", "playing: false"]],
  "late-ask-stays": ["ask-too-late", [BANNER, `if (caught instanceof ApiError && caught.reason === "gig-ended") await reload().catch(() => {});\n      else setError`, "setError"]],
  "offline-unsaid": ["offline", [BANNER, "!online || unreachable(failed)", "false"]],
  "bars-are-enough": ["offline", [BANNER, "!online || unreachable(failed)", "!online"]],
  "refused-stays": ["setlist-refused", [BANNER, "if (alive() && !unreachable(error)) setGigs(null);", ""]],
  "shown-while-joined": ["ticked-sees-join,ended-clears", [BANNER, "(strip !== null && !NOT_IN.has(strip)) || ", ""]],
  "back-after-end": ["ticked-sees-join,ended-clears", [BANNER, " || seen.stale === gigs", ""]],
};

const unpack = (dir, commit, paths = []) => execFileSync("tar", ["-xf", "-"], { cwd: dir, input: execFileSync("git", ["archive", "--format=tar", commit, ...paths], { cwd: root, maxBuffer: 1e9 }) });
function scratch(name) {
  const dir = mkdtempSync(join(tmpdir(), `ljb-${name}-`));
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
  const [target, ...edits] = BITES[name] ?? [""];
  if (name === "base") {
    rmSync(join(dir, "src"), { recursive: true });
    unpack(dir, base, ["src"]);
  }
  edits.forEach((change) => edit(dir, change));
  const { code, out } = await new Promise((done) => {
    let out = "";
    const child = spawn(process.execPath, ["--experimental-strip-types", "scripts/check-live-banner.ts"], { cwd: dir, env: { ...process.env, ...(target ? { ONLY: target } : {}) } });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (out += chunk));
    child.on("close", (code) => done({ code, out }));
  });
  // The junction goes first, so removing the copy never walks into the real node_modules.
  rmdirSync(join(dir, "node_modules"));
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const lines = out.split("\n").filter((line) => /^(ok {3}|FAIL )/.test(line));
  const red = lines.filter((line) => line.startsWith("FAIL"));
  const caught = code === 1 && (target ? red.some((line) => line.startsWith(`FAIL ${target.split(",").at(-1)}`)) : red.length > 0) && !red.some((line) => line.startsWith("FAIL setup"));
  console.log(`${caught ? "bites" : "MISSED"} ${name} | exit=${code} | ${red.length} red of ${lines.length}`);
  for (const line of red) console.log(`      ${line.slice(0, 200)}`);
  if (lines.length === 0) console.log(out.trim().split("\n").slice(-12).join("\n").slice(0, 900));
  return caught;
}

const queue = ["base", ...Object.keys(BITES)].filter((name) => !only || only.split(",").includes(name));
let missed = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let name = queue.shift(); name; name = queue.shift()) if (!(await bite(name))) missed += 1;
}));
if (missed) process.exit(1);
