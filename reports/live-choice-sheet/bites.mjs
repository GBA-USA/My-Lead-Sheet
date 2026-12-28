// Runs check:live-choice on the base's src, and one-edit mutants of HEAD on the case each must turn red, 4 at a time in scratch copies.
// node reports/live-choice-sheet/bites.mjs <base commit> [name,name]
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [base, only = ""] = process.argv.slice(2);
const root = resolve(import.meta.dirname, "../..");
const SHEET = "src/live-choice.tsx", MODEL = "src/live-choice-model.ts", LIST = "src/shared-setlists.ts";
/** name: [the case that must go red, ...[file, from, to]] */
const BITES = {
  "asks-on-open": ["solo-no-request", [SHEET, "  const goLive = () =>", `  useEffect(() => void read("/api/bands/open", { bandId }), []);\n  const goLive = () =>`]],
  "ticks-everyone": ["go-live-starts", [MODEL, "band, lineup: [me]", "band, lineup: [me, ...band.members.map((member) => member.userId).filter((id) => id !== me)]"]],
  "starter-can-untick": ["picker-model", [MODEL, " || action.userId === state.lineup[0]", ""]],
  "new-id-each-try": ["retry-one-session", [SHEET, "{ bandId, gigId, setlistId, date", "{ bandId, gigId: newGigId(), setlistId, date"]],
  "same-id-new-lineup": ["retry-changed-lineup", [MODEL, "return { ...state, lineup, gigId, problem", "return { ...state, lineup, problem"]],
  "never-running": ["already-live", [SHEET, "running: runningOn(gigs, setlistId)", "running: null"]],
  "no-way-past-idle": ["idle-session", [SHEET, `dispatch({ type: "fresh", me, gigId: newGigId() })`, "undefined"]],
  "start-never-gives-up": ["offline", [SHEET, "await read<GigView>(", `await (await import("./sign-in-methods")).api<GigView>(`]],
  "back-keeps-waiting": ["offline", [SHEET, "    turn.current = null;\n    dispatch", "    dispatch"]],
  "escape-closes-view": ["escape", [LIST, "useEscape(liveFrom ? stay : onBack)", "useEscape(onBack)"]],
  "focus-lost": ["escape", [LIST, "          liveFrom.focus({ preventScroll: true });\n", ""]],
  "friend-gets-sheet": ["friend-setlist-unchanged", [LIST, "return openHash(live);", "return setChoosing(true);"]],
  "note-solo-dead": ["sheet-not-loaded", [LIST, `className: "account-primary", onClick: onSolo }`, `className: "account-primary", onClick: onClose }`]],
  "ticks-outlive-account": [
    "account-switch",
    [MODEL, "const picking = (", "const kept = new Set<string>();\nconst picking = ("],
    [MODEL, "band, lineup: [me]", "band, lineup: [me, ...kept]"],
    [MODEL, "      const { userId, gigId } = action;", "      const { userId, gigId } = action;\n      kept.add(userId);"],
  ],
};

const unpack = (dir, commit, paths = []) => execFileSync("tar", ["-xf", "-"], { cwd: dir, input: execFileSync("git", ["archive", "--format=tar", commit, ...paths], { cwd: root, maxBuffer: 1e9 }) });
function scratch(name) {
  const dir = mkdtempSync(join(tmpdir(), `lc-${name}-`));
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
    const child = spawn(process.execPath, ["--experimental-strip-types", "scripts/check-live-choice.ts"], { cwd: dir, env: { ...process.env, ...(target ? { ONLY: target } : {}) } });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (out += chunk));
    child.on("close", (code) => done({ code, out }));
  });
  // The junction goes first, so removing the copy never walks into the real node_modules.
  rmdirSync(join(dir, "node_modules"));
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const lines = out.split("\n").filter((line) => /^(ok {3}|FAIL )/.test(line));
  const red = lines.filter((line) => line.startsWith("FAIL"));
  const caught = code === 1 && (target ? red.some((line) => line.startsWith(`FAIL ${target}`)) : red.length > 0) && !red.some((line) => line.startsWith("FAIL setup"));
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
