// Deep verify post-merge reuse. Decides whether this run may skip its shard work because a
// passing Deep verify already ran every shard on the very same git tree.
//
// The rule is tree equality only, never commit SHA: a merge commit has a new SHA but, when the
// base did not move, the same tree as the PR head that was already verified. Every passing run
// leaves an artifact named `deep-verified-tree-<tree>` (report job); this script looks that name
// up for the tree under test, re-checks the run it came from, and compares the two trees.
//
// Skip happens only when all of these hold: the event is a push (a merge into the branch),
// REUSE_POST_MERGE is unset or `on`, and a completed, successful Deep verify run in this repo
// ran at least one shard, every shard passed, and its marker tree equals this tree.
// REUSE_POST_MERGE=off always runs; =log logs the would-skip and still runs; any other value runs.
// Any lookup error runs the shards. Both tree hashes are logged on every run.
//
// CI: node scripts/deep-verify-reuse.mjs  (env TESTED_SHA, GITHUB_REPOSITORY, GITHUB_EVENT_NAME,
// GITHUB_RUN_ID, REUSE_POST_MERGE, GH_TOKEN; writes skip/line/tree to GITHUB_OUTPUT).

import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const MARKER_PREFIX = "deep-verified-tree-";
const WORKFLOW_PATH = ".github/workflows/deep-verify.yml";
const TREE = /^[0-9a-f]{40}$/;

export function reuseMode(value) {
  const v = String(value ?? "")
    .trim()
    .toLowerCase();
  if (v === "" || v === "on") return "on";
  if (v === "off" || v === "log") return v;
  return "unknown";
}

export function treeOf(sha, git = (args) => execFileSync("git", args, { encoding: "utf8" })) {
  return git(["rev-parse", `${sha}^{tree}`]).trim();
}

// Returns the newest run that really verified `tree`, or a reason why none qualifies.
async function verifiedRunFor(tree, { repo, runId, api }) {
  const list = await api(`repos/${repo}/actions/artifacts?name=${MARKER_PREFIX}${tree}&per_page=30`);
  const artifacts = (list.artifacts ?? [])
    .filter((a) => a.name === `${MARKER_PREFIX}${tree}` && !a.expired && a.workflow_run?.id)
    .filter((a) => String(a.workflow_run.id) !== String(runId))
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  const refused = [];
  for (const artifact of artifacts) {
    const id = artifact.workflow_run.id;
    const run = await api(`repos/${repo}/actions/runs/${id}`);
    const why = runRefusal(run, repo);
    if (why) {
      refused.push(`${id}:${why}`);
      continue;
    }
    const jobs = (await api(`repos/${repo}/actions/runs/${id}/jobs?per_page=100&filter=latest`)).jobs ?? [];
    const shards = jobs.filter((j) => /^shard \d+$/.test(j.name ?? ""));
    if (shards.length === 0) {
      refused.push(`${id}:no-shards-ran`);
      continue;
    }
    const bad = shards.filter((j) => j.conclusion !== "success");
    if (bad.length) {
      refused.push(`${id}:${bad[0].name}=${bad[0].conclusion}`);
      continue;
    }
    return { run: id, tree: artifact.name.slice(MARKER_PREFIX.length), shards: shards.length, refused };
  }
  return { run: null, tree: null, refused };
}

function runRefusal(run, repo) {
  if (run.path !== WORKFLOW_PATH) return `path=${run.path}`;
  if (run.status !== "completed") return `status=${run.status}`;
  if (run.conclusion !== "success") return `conclusion=${run.conclusion}`;
  const from = run.head_repository?.full_name;
  if (from !== repo) return `repo=${from ?? "none"}`;
  return "";
}

// Newest marker of any tree, logged when this tree has none so both hashes always print.
async function latestVerifiedTree({ repo, api }) {
  const list = await api(`repos/${repo}/actions/artifacts?per_page=100`);
  const marker = (list.artifacts ?? []).find((a) => !a.expired && a.name?.startsWith(MARKER_PREFIX));
  return marker ? { tree: marker.name.slice(MARKER_PREFIX.length), run: marker.workflow_run?.id ?? null } : null;
}

export async function decide({ sha, tree, event, mode, repo, runId, api }) {
  const base = { sha, tree, event, mode };
  if (!TREE.test(tree ?? "")) return finish({ ...base, skip: false, reason: `bad-tree:${tree}` });
  let found;
  try {
    found = await verifiedRunFor(tree, { repo, runId, api });
  } catch (error) {
    return finish({ ...base, skip: false, reason: `lookup-error:${oneLine(error)}`, otherTree: "unknown", otherRun: "none" });
  }
  let otherTree = found.tree;
  let otherRun = found.run;
  if (!found.run) {
    try {
      const latest = await latestVerifiedTree({ repo, api });
      otherTree = latest?.tree ?? "none";
      otherRun = latest?.run ?? "none";
    } catch {
      otherTree = "unknown";
      otherRun = "none";
    }
  }
  // verifiedRunFor only returns a run whose marker name is exactly this tree.
  const same = Boolean(found.run);
  const notes = found.refused.length ? ` refused=${found.refused.join(",")}` : "";
  let skip = false;
  let reason;
  if (!same) reason = "no-passing-run-on-this-tree";
  else if (event !== "push") reason = `same-tree-but-event-${event}`;
  else if (mode === "off") reason = "same-tree-but-REUSE_POST_MERGE=off";
  else if (mode === "log") reason = "same-tree-would-skip-REUSE_POST_MERGE=log";
  else if (mode === "unknown") reason = "same-tree-but-REUSE_POST_MERGE-unrecognised";
  else {
    skip = true;
    reason = "same-tree";
  }
  return finish({ ...base, skip, reason: reason + notes, otherTree, otherRun, sameTree: same });
}

function finish(d) {
  const line =
    `deep-verify reuse: decision=${d.skip ? "skip" : "run"} this_tree=${d.tree} ` +
    `verified_tree=${d.otherTree ?? "none"} reused_run=${d.skip ? d.otherRun : "none"} ` +
    `verified_run=${d.otherRun ?? "none"} same_tree=${d.sameTree ? "yes" : "no"} ` +
    `event=${d.event} mode=${d.mode} sha=${d.sha} reason=${d.reason}`;
  return { ...d, line };
}

function oneLine(error) {
  return String(error?.message ?? error)
    .split("\n")[0]
    .slice(0, 160)
    .replace(/\s+/g, "_");
}

export function ghApi(path) {
  // A recorded reply file ({ "<api path>": <json> }) replays a decision offline; CI never sets it.
  const fixture = process.env.DEEP_VERIFY_REUSE_FIXTURE;
  if (fixture) {
    const replies = JSON.parse(readFileSync(fixture, "utf8"));
    if (!(path in replies)) throw new Error(`no recorded reply for ${path}`);
    return replies[path];
  }
  return JSON.parse(execFileSync("gh", ["api", path], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }));
}

async function main() {
  const env = process.env;
  const sha = env.TESTED_SHA || env.GITHUB_SHA;
  let tree;
  try {
    tree = treeOf(sha);
  } catch (error) {
    tree = `error:${oneLine(error)}`;
  }
  const d = await decide({
    sha,
    tree,
    event: env.GITHUB_EVENT_NAME,
    mode: reuseMode(env.REUSE_POST_MERGE),
    repo: env.GITHUB_REPOSITORY,
    runId: env.GITHUB_RUN_ID,
    api: ghApi,
  });
  console.log(d.line);
  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, `skip=${d.skip}\ntree=${TREE.test(tree) ? tree : ""}\nline=${d.line}\n`);
  }
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `\`${d.line}\`\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    // Never let this helper stop the deep verify: an error means run every shard.
    console.log(`deep-verify reuse: decision=run reason=helper-error:${oneLine(error)}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "skip=false\n");
  });
}
