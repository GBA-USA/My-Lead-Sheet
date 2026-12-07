// Deep verify post-merge reuse: the skip decision in scripts/deep-verify-reuse.mjs and how
// .github/workflows/deep-verify.yml acts on it. A merge push may skip the shards only when a
// passing run already ran every shard on the same git tree; everything else runs them.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { decide, MARKER_PREFIX, reuseMode } from "./deep-verify-reuse.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const HELPER = join(root, "scripts/deep-verify-reuse.mjs");
const WORKFLOW_PATH = ".github/workflows/deep-verify.yml";

let failures = 0;
const check = (ok: boolean, message: string, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}${!ok && detail ? `  | ${detail}` : ""}`);
};

// ---- the decision, against a fake GitHub API ----

const REPO = "example/lead-sheet";
const TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const OTHER = "96644fe0d1c1c3c5a2a1f0e7b5a3c9d8e7f6a5b4";
const SHA = "597d9e4aa1b2c3d4e5f60718293a4b5c6d7e8f90";
const PASSED = 1001;
const THIS_RUN = 2002;

type Marker = { tree?: string; name?: string; run: number; expired?: boolean; created?: string };
type Job = { name: string; conclusion: string | null };
type Run = { path?: string; status?: string; conclusion?: string | null; head_repository?: { full_name: string } | null };

const okRun = (over: Run = {}): Run => ({
  path: WORKFLOW_PATH,
  status: "completed",
  conclusion: "success",
  head_repository: { full_name: REPO },
  ...over,
});
const jobsWith = (third: string | null = "success", shards = 7): Job[] => [
  { name: "guard", conclusion: "success" },
  { name: "reuse", conclusion: "success" },
  { name: "build", conclusion: "success" },
  ...Array.from({ length: shards }, (_, i) => ({ name: `shard ${i + 1}`, conclusion: i === 2 ? third : "success" })),
  { name: "report", conclusion: "success" },
];

// `answerAnyName` returns every marker for the exact-name query, as a looser API might.
function fakeApi({
  markers = [] as Marker[],
  runs = {} as Record<number, Run>,
  jobs = {} as Record<number, Job[]>,
  failOn = "",
  answerAnyName = false,
} = {}) {
  const calls: string[] = [];
  const replies: Record<string, unknown> = {};
  const artifact = (m: Marker) => ({
    name: m.name ?? MARKER_PREFIX + m.tree,
    expired: !!m.expired,
    created_at: m.created ?? "2026-12-07T10:00:00Z",
    workflow_run: { id: m.run },
  });
  const answer = (path: string): unknown => {
    let m = /actions\/artifacts\?name=([^&]+)/.exec(path);
    if (m) {
      const name = decodeURIComponent(m[1]);
      return { artifacts: markers.map(artifact).filter((a) => answerAnyName || a.name === name) };
    }
    if (/actions\/artifacts\?per_page/.test(path))
      return { artifacts: [{ name: "deep-summary", expired: false, workflow_run: { id: 1 } }, ...markers.map(artifact)] };
    if ((m = /actions\/runs\/(\d+)\/jobs/.exec(path))) return { jobs: jobs[Number(m[1])] ?? [] };
    if ((m = /actions\/runs\/(\d+)$/.exec(path))) return runs[Number(m[1])] ?? okRun();
    throw new Error(`unexpected ${path}`);
  };
  const api = async (path: string) => {
    calls.push(path);
    if (failOn && path.includes(failOn)) throw new Error("HTTP 502 Bad Gateway");
    return (replies[path] = answer(path));
  };
  return { api, calls, replies };
}
const passedOn = (tree: string) => fakeApi({ markers: [{ tree, run: PASSED }], runs: { [PASSED]: okRun() }, jobs: { [PASSED]: jobsWith() } });

type Decision = { skip: boolean; line: string; mode: string };
const base = { sha: SHA, tree: TREE, event: "push", mode: "on", repo: REPO, runId: THIS_RUN };
const run = (api: (path: string) => Promise<unknown>, over: Partial<typeof base> = {}): Promise<Decision> => decide({ ...base, ...over, api });

{
  const { api, calls } = passedOn(TREE);
  const d = await run(api);
  check(d.skip, "1 a merge push whose tree a passing run already verified skips the shards", d.line);
  check(
    d.line.includes(`this_tree=${TREE}`) && d.line.includes(`verified_tree=${TREE}`) && d.line.includes(`reused_run=${PASSED}`),
    "1 the log line names this tree, the verified tree and the reused run",
    d.line,
  );
  check(
    calls[0]?.includes(`name=${MARKER_PREFIX}${TREE}`) && !calls.some((c) => c.includes(SHA)),
    "1 the lookup is by tree, never by commit SHA",
    calls.join(" "),
  );
}
{
  const d = await run(passedOn(OTHER).api);
  check(
    !d.skip && d.line.includes(`this_tree=${TREE}`) && d.line.includes(`verified_tree=${OTHER}`) && d.line.includes("reused_run=none"),
    "2 another tree verified: run, and log both trees",
    d.line,
  );
  const bySha = await run(
    fakeApi({ markers: [{ name: MARKER_PREFIX + SHA, run: PASSED }], runs: { [PASSED]: okRun() }, jobs: { [PASSED]: jobsWith() } }).api,
  );
  check(!bySha.skip, "2 a marker named after the commit SHA, not its tree, is never reused", bySha.line);
  const loose = await run(
    fakeApi({ markers: [{ tree: OTHER, run: PASSED }], runs: { [PASSED]: okRun() }, jobs: { [PASSED]: jobsWith() }, answerAnyName: true }).api,
  );
  check(!loose.skip, "2 a marker of another tree is not reused even when the API returns it", loose.line);
}
{
  const off = await run(passedOn(TREE).api, { mode: reuseMode("off") });
  check(
    !off.skip && off.line.includes("mode=off") && off.line.includes(`verified_tree=${TREE}`),
    "3 REUSE_POST_MERGE=off runs on the same tree",
    off.line,
  );
  const log = await run(passedOn(TREE).api, { mode: reuseMode("log") });
  check(!log.skip && log.line.includes("would-skip"), "3 REUSE_POST_MERGE=log logs the would-skip and still runs", log.line);
  const unset = await run(passedOn(TREE).api, { mode: reuseMode(undefined) });
  check(unset.skip && unset.mode === "on", "3 REUSE_POST_MERGE unset skips on the same tree", unset.line);
  const typo = await run(passedOn(TREE).api, { mode: reuseMode("yes please") });
  check(!typo.skip, "3 an unrecognised REUSE_POST_MERGE runs", typo.line);
  check(
    reuseMode("OFF") === "off" && reuseMode(" Log ") === "log" && reuseMode("on") === "on" && reuseMode("") === "on",
    "3 reuseMode reads OFF, Log, on and empty",
  );
}
for (const event of ["pull_request", "workflow_dispatch"]) {
  const d = await run(passedOn(TREE).api, { event });
  check(!d.skip && d.line.includes(`event=${event}`), `4 ${event} on an already verified tree still runs every shard`, d.line);
}
const refusals: [string, Parameters<typeof fakeApi>[0]][] = [
  ["the run failed", { runs: { [PASSED]: okRun({ conclusion: "failure" }) } }],
  ["the run is still in progress", { runs: { [PASSED]: okRun({ status: "in_progress", conclusion: null }) } }],
  ["the run is another workflow", { runs: { [PASSED]: okRun({ path: ".github/workflows/pages.yml" }) } }],
  ["the run came from a fork", { runs: { [PASSED]: okRun({ head_repository: { full_name: "someone/fork" } }) } }],
  ["the run names no head repository", { runs: { [PASSED]: okRun({ head_repository: null }) } }],
  [
    "the run ran no shards",
    {
      jobs: {
        [PASSED]: [
          { name: "guard", conclusion: "success" },
          { name: "report", conclusion: "success" },
        ],
      },
    },
  ],
  ["a shard failed", { jobs: { [PASSED]: jobsWith("failure") } }],
  ["a shard was skipped", { jobs: { [PASSED]: jobsWith("skipped") } }],
  ["a shard was cancelled", { jobs: { [PASSED]: jobsWith("cancelled") } }],
];
for (const [name, over] of refusals) {
  const d = await run(fakeApi({ markers: [{ tree: TREE, run: PASSED }], runs: { [PASSED]: okRun() }, jobs: { [PASSED]: jobsWith() }, ...over }).api);
  check(!d.skip && d.line.includes("refused="), `5 same tree but ${name}: run`, d.line);
}
{
  const expired = await run(
    fakeApi({ markers: [{ tree: TREE, run: PASSED, expired: true }], runs: { [PASSED]: okRun() }, jobs: { [PASSED]: jobsWith() } }).api,
  );
  check(!expired.skip, "5 an expired marker is not reused", expired.line);
  const self = await run(fakeApi({ markers: [{ tree: TREE, run: THIS_RUN }], runs: { [THIS_RUN]: okRun() }, jobs: { [THIS_RUN]: jobsWith() } }).api);
  check(!self.skip, "5 this run's own marker is not reuse", self.line);
  const older = await run(
    fakeApi({
      markers: [
        { tree: TREE, run: 2, created: "2026-12-07T11:00:00Z" },
        { tree: TREE, run: 1, created: "2026-12-07T09:00:00Z" },
      ],
      runs: { 2: okRun({ conclusion: "failure" }), 1: okRun() },
      jobs: { 1: jobsWith(), 2: jobsWith() },
    }).api,
  );
  check(older.skip && older.line.includes("reused_run=1"), "5 a failed newer run on the tree falls back to an older passing one", older.line);
}
{
  const lookup = await run(fakeApi({ markers: [{ tree: TREE, run: PASSED }], failOn: "artifacts?name" }).api);
  check(!lookup.skip && lookup.line.includes("lookup-error"), "6 a failed marker lookup runs every shard", lookup.line);
  const jobs = await run(fakeApi({ markers: [{ tree: TREE, run: PASSED }], runs: { [PASSED]: okRun() }, failOn: "/jobs" }).api);
  check(!jobs.skip, "6 a failed jobs lookup runs every shard", jobs.line);
  const bad = await run(passedOn(TREE).api, { tree: "error:fatal: bad revision" });
  check(!bad.skip, "6 an unreadable tree runs every shard", bad.line);
}

// ---- the helper as CI runs it: env in, GITHUB_OUTPUT out ----

const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const headSha = git(["rev-parse", "HEAD"]);
const headTree = git(["rev-parse", "HEAD^{tree}"]);
const tmp = mkdtempSync(join(tmpdir(), "check-deep-verify-reuse-"));
try {
  const recorded = passedOn(headTree);
  await decide({ ...base, sha: headSha, tree: headTree, api: recorded.api });
  const cli = (name: string, replies: Record<string, unknown>, env: Record<string, string>) => {
    const fixture = join(tmp, `${name}.json`);
    const output = join(tmp, `${name}.out`);
    writeFileSync(fixture, JSON.stringify(replies));
    writeFileSync(output, "");
    const r = spawnSync(process.execPath, [HELPER], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        DEEP_VERIFY_REUSE_FIXTURE: fixture,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: "",
        GITHUB_REPOSITORY: REPO,
        GITHUB_RUN_ID: String(THIS_RUN),
        GITHUB_EVENT_NAME: "push",
        TESTED_SHA: headSha,
        REUSE_POST_MERGE: "",
        ...env,
      },
    });
    const out = readFileSync(output, "utf8");
    return { status: r.status, out, skip: /^skip=(.*)$/m.exec(out)?.[1], tree: /^tree=(.*)$/m.exec(out)?.[1], stdout: r.stdout.trim() };
  };
  const push = cli("push", recorded.replies, {});
  check(
    push.status === 0 && push.skip === "true" && push.tree === headTree,
    "7 CI run: a merge push on a verified tree writes skip=true and the tree",
    `${push.status} ${push.out}`,
  );
  const pr = cli("pr", recorded.replies, { GITHUB_EVENT_NAME: "pull_request" });
  check(pr.status === 0 && pr.skip === "false", "7 CI run: a pull request on the same tree writes skip=false", `${pr.status} ${pr.out}`);
  const off = cli("off", recorded.replies, { REUSE_POST_MERGE: "off" });
  check(off.status === 0 && off.skip === "false", "7 CI run: REUSE_POST_MERGE=off writes skip=false", `${off.status} ${off.out}`);
  const down = cli("down", {}, {});
  check(
    down.status === 0 && down.skip === "false" && /lookup-error/.test(down.stdout),
    "7 CI run: the API failing writes skip=false and exits 0",
    `${down.status} ${down.out} ${down.stdout}`,
  );
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// ---- the workflow: its real `if:` strings decide which jobs and report steps run ----

const workflow = readFileSync(join(root, WORKFLOW_PATH), "utf8").replace(/\r\n/g, "\n");
const jobsText = workflow.slice(workflow.indexOf("\njobs:\n"));
const jobBlock = (name: string) => new RegExp(`^  ${name}:\\n((?:    .*\\n|[ \\t]*\\n)*)`, "m").exec(jobsText)?.[1] ?? "";
const key = (text: string, k: string, indent: number) => new RegExp(`^${" ".repeat(indent)}${k}: (.*)$`, "m").exec(text)?.[1]?.trim();
type Step = { name: string; id?: string; if?: string; uses?: string; text: string };
const stepsOf = (job: string): Step[] => {
  const body = /^ {4}steps:\n([\s\S]*)/m.exec(jobBlock(job))?.[1] ?? "";
  return body
    .split(/^ {6}- /m)
    .slice(1)
    .map((chunk) => {
      const text = `        ${chunk}`;
      return {
        name: key(text, "name", 8) ?? key(text, "uses", 8) ?? "",
        id: key(text, "id", 8),
        if: key(text, "if", 8),
        uses: key(text, "uses", 8),
        text,
      };
    });
};
const needsOf = (job: string) =>
  (key(jobBlock(job), "needs", 4) ?? "")
    .replace(/[[\]]/g, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

type Ctx = Record<string, unknown>;
function evalIf(expr: string | undefined, ctx: Ctx, success: () => boolean): boolean {
  if (expr === undefined) return success();
  const js = expr
    .replace(/^\$\{\{([\s\S]*)\}\}$/, "$1")
    .replace(/\b(needs|steps|github|vars|inputs)((?:\.[\w-]+)+)/g, (path) => `get(${JSON.stringify(path)})`)
    .replace(/!=/g, "!==")
    .replace(/([^!=])==/g, "$1===");
  const get = (path: string) => path.split(".").reduce<unknown>((o, k) => (o == null ? undefined : (o as Ctx)[k]), ctx) ?? "";
  // GitHub ANDs success() into any if: that names no status function.
  if (!/\b(always|success|failure|cancelled)\(\)/.test(js) && !success()) return false;
  return Boolean(
    Function(
      "get",
      "always",
      "success",
      "cancelled",
      "failure",
      `return (${js});`,
    )(
      get,
      () => true,
      success,
      () => false,
      () => false,
    ),
  );
}

type Sim = { result: Record<string, string>; conclusion: string; ran: string[] };
function simulate({ ok = "true", reuse = "success", skip = false, shardsPass = true, mergeSeesShards = true }): Sim {
  const needs: Record<string, { result: string; outputs: Record<string, string> }> = {};
  const result: Record<string, string> = {};
  const ran: string[] = [];
  for (const id of ["guard", "reuse", "build", "shard", "report"]) {
    const deps = needsOf(id);
    const go = deps.every((d) => result[d]) && evalIf(key(jobBlock(id), "if", 4), { needs }, () => deps.every((d) => result[d] === "success"));
    if (!go) {
      result[id] = "skipped";
      needs[id] = { result: "skipped", outputs: {} };
      continue;
    }
    let outputs: Record<string, string> = {};
    let r = "success";
    if (id === "guard") outputs = { ok };
    if (id === "reuse") {
      r = reuse;
      if (reuse === "success") outputs = { skip: String(skip), line: "deep-verify reuse: ..." };
    }
    if (id === "build") outputs = { shards: "[]", tree: TREE };
    if (id === "shard" && !shardsPass) r = "failure";
    if (id === "report") {
      const steps: Ctx = {};
      let failed = false;
      for (const [i, step] of stepsOf("report").entries()) {
        if (!evalIf(step.if, { needs, steps }, () => !failed)) {
          steps[step.id ?? `s${i}`] = { outcome: "skipped" };
          continue;
        }
        ran.push(step.name);
        const merge = step.text.includes("ci-shard.mjs merge");
        const outcome = merge && mergeSeesShards && result.shard !== "success" ? "failure" : "success";
        if (outcome === "failure") failed = true;
        steps[step.id ?? `s${i}`] = { outcome };
      }
      r = failed ? "failure" : "success";
    }
    result[id] = r;
    needs[id] = { result: r, outputs };
  }
  return { result, conclusion: Object.values(result).includes("failure") ? "failure" : "success", ran };
}
const show = (s: Sim) =>
  `${Object.entries(s.result)
    .map(([k, v]) => `${k}=${v}`)
    .join(" ")} conclusion=${s.conclusion} report ran: ${s.ran.join(" / ")}`;
const writesMarker = (s: Sim) => s.ran.some((name) => name.includes("verified-tree marker for post-merge"));

{
  const same = simulate({ skip: true });
  check(
    same.result.build === "skipped" && same.result.shard === "skipped" && same.result.report === "success" && same.conclusion === "success",
    "8 reuse says skip: build and shards skip, report passes",
    show(same),
  );
  check(
    same.ran.length === 1 && /reused/.test(same.ran[0]) && !writesMarker(same),
    "8 reuse says skip: report only logs the reuse, no merge, no new marker",
    show(same),
  );
  const fresh = simulate({ skip: false });
  check(fresh.result.build === "success" && fresh.result.shard === "success", "8 reuse says run: build and every shard run", show(fresh));
  check(
    fresh.ran.some((n) => /Merge the shard/.test(n)) && writesMarker(fresh),
    "8 every shard passed: report merges and leaves the verified-tree marker",
    show(fresh),
  );
  const red = simulate({ skip: false, shardsPass: false });
  check(red.conclusion === "failure" && !writesMarker(red), "8 a shard failed: no marker", show(red));
  const missed = simulate({ skip: false, shardsPass: false, mergeSeesShards: false });
  check(!writesMarker(missed), "8 a shard failed that the merge step missed: still no marker", show(missed));
  const broken = simulate({ reuse: "failure" });
  check(
    broken.result.build === "success" && broken.result.shard === "success",
    "8 the reuse job itself failed: build and shards still run",
    show(broken),
  );
  const guarded = simulate({ ok: "false" });
  check(
    guarded.result.reuse === "skipped" && guarded.result.build === "skipped" && guarded.result.report === "skipped",
    "8 guard says no: nothing after guard runs",
    show(guarded),
  );
}
{
  const reuse = jobBlock("reuse");
  const compare = stepsOf("reuse").find((s) => s.text.includes("node scripts/deep-verify-reuse.mjs"));
  const outputs = /^ {4}outputs:\n((?: {6}.*\n)*)/m.exec(reuse)?.[1] ?? "";
  check(
    !!compare?.id && key(outputs, "skip", 6) === `\${{ steps.${compare.id}.outputs.skip }}`,
    "9 the reuse job's skip output is the one the helper writes",
    `step id ${compare?.id ?? "none"}, outputs: ${outputs.trim()}`,
  );
  const upload = stepsOf("report").find((s) => s.uses?.startsWith("actions/upload-artifact@") && s.text.includes(MARKER_PREFIX));
  check(
    key(upload?.text ?? "", "name", 10) === `${MARKER_PREFIX}\${{ needs.build.outputs.tree }}` &&
      /rev-parse 'HEAD\^\{tree\}'/.test(jobBlock("build")),
    "9 report names the marker after the tree build tested, the name the helper looks up",
    upload?.text ?? "no marker upload",
  );
  check(/^ {2}actions: read\b/m.test(workflow), "9 the workflow may read past runs, jobs and artifacts (actions: read)");

  const stepEnv = Object.fromEntries(
    [...(/^ {8}env:\n((?: {10}.*\n)*)/m.exec(compare?.text ?? "")?.[1] ?? "").matchAll(/^ {10}([\w-]+): (.*)$/gm)].map((m) => [m[1], m[2].trim()]),
  );
  const helperMain =
    /^async function main\(\) \{\n([\s\S]*?)\n\}/m.exec(
      readFileSync(join(root, "scripts/deep-verify-reuse.mjs"), "utf8").replace(/\r\n/g, "\n"),
    )?.[1] ?? "";
  const read = [...new Set([...helperMain.matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]))];
  const unwired = read.filter((name) => !name.startsWith("GITHUB_") && !(name in stepEnv));
  check(
    read.includes("REUSE_POST_MERGE") && read.includes("TESTED_SHA") && unwired.length === 0,
    "9 the compare step sets every env var the helper reads that GitHub does not",
    `helper reads ${read.join(" ")}; step env ${JSON.stringify(stepEnv)}; unwired ${unwired.join(" ") || "none"}`,
  );
  check(
    stepEnv.REUSE_POST_MERGE === "${{ vars.REUSE_POST_MERGE }}",
    "9 the off switch reaches the helper: REUSE_POST_MERGE is the repo var of that name",
    `REUSE_POST_MERGE: ${stepEnv.REUSE_POST_MERGE ?? "unset"}`,
  );
  const buildRef = key(stepsOf("build").find((s) => s.uses?.startsWith("actions/checkout@"))?.text ?? "", "ref", 10);
  const reuseRef = key(stepsOf("reuse").find((s) => s.uses?.startsWith("actions/checkout@"))?.text ?? "", "ref", 10);
  check(
    !!buildRef && stepEnv.TESTED_SHA === buildRef && reuseRef === buildRef,
    "9 the helper compares the commit build tests: TESTED_SHA and the reuse checkout ref match the build checkout ref",
    `TESTED_SHA: ${stepEnv.TESTED_SHA ?? "unset"}; reuse ref: ${reuseRef ?? "unset"}; build ref: ${buildRef ?? "unset"}`,
  );
}

if (failures) {
  console.log(`${failures} FAIL`);
  process.exit(1);
}
console.log("all ok");
