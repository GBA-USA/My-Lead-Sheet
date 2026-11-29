/**
 * check:update-now-rule — the version rule in src/gig-check-in-model.ts on its own, moved here unchanged from
 * check:update-now's U14: 500 seeded rosters against an oracle written from the brief, the rule's edges one by one, and
 * the roster rule beside it. check:update-now shows the same rule on the leader's screen.
 *
 * Prints `ok   <name>` or `FAIL <name>: <reason>`; the check exits 1 on any FAIL.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const MODEL = join(root, "src", "gig-check-in-model.ts");
const js = (value: unknown) => JSON.stringify(value);

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  const t0 = performance.now();
  try {
    await run();
    console.log(`ok   ${name} (${(performance.now() - t0).toFixed(1)} ms)`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Stand = "current" | "needs-update" | "cannot-be-reached";
type VersionModel = {
  versionOf: (published: string, builds: readonly (string | null)[]) => Stand;
  asBuildId: (value: unknown) => string | null;
  rosterRows: (lineup: string[], sockets: { userId: string; lastBeat: number | null; build?: string | null }[], receipts: never[], now: number) => { userId: string; builds: (string | null)[] }[];
};

/**
 * The brief's rule, written here on its own: what a phone reported counts as an id only when it is a string of at most
 * 64 characters, else as none. A player needs the update exactly when any phone's id is missing or differs from the
 * published one, and cannot be reached exactly when every phone that differs reported none.
 */
function oracle(published: string, reported: unknown[]): Stand {
  let differs = 0;
  let differsWithId = 0;
  for (const value of reported) {
    const id = typeof value === "string" && value.length <= 64 ? value : null;
    if (id === published) continue;
    differs += 1;
    if (id !== null) differsWithId += 1;
  }
  if (differs === 0) return "current";
  return differsWithId === 0 ? "cannot-be-reached" : "needs-update";
}

const POOL = ["m-version", "a-version", "z-version", "m-version-2", "M-VERSION", "m-versio", "0", "~", "x".repeat(64)];
const BAD: unknown[] = [7, "x".repeat(65), { id: "m-version" }, true, ["m-version"], null, 0];

function roster(seed: number) {
  const random = mulberry(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const published = pick(POOL);
  const players: unknown[][] = [];
  for (let p = 0, n = 1 + Math.floor(random() * 6); p < n; p += 1) {
    const phones: unknown[] = [];
    for (let k = 0, m = 1 + Math.floor(random() * 3); k < m; k += 1) {
      const roll = random();
      phones.push(roll < 0.4 ? published : roll < 0.7 ? pick(POOL.filter((id) => id !== published)) : roll < 0.85 ? undefined : pick(BAD));
    }
    players.push(phones);
  }
  return { published, players };
}

async function u14() {
  let model: Partial<VersionModel>;
  try {
    model = (await import(pathToFileURL(MODEL).href)) as Partial<VersionModel>;
  } catch (error) {
    throw new Error(`src/gig-check-in-model.ts did not load: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof model.versionOf !== "function" || typeof model.asBuildId !== "function") throw new Error("the version rule is not there yet");
  const { versionOf, asBuildId, rosterRows } = model as VersionModel;
  let sawHigher = 0;
  let sawLower = 0;
  for (let seed = 1; seed <= 500; seed += 1) {
    const { published, players } = roster(seed);
    for (const phones of players) {
      const builds = phones.map((value) => asBuildId(value));
      const got = versionOf(published, builds);
      const want = oracle(published, phones);
      if (got !== want) throw new Error(`seed ${seed}: versionOf(${js(published)}, ${js(builds)}) is ${got} but the rule says ${want} for the phones ${js(phones)}`);
      for (const id of builds) if (typeof id === "string" && id !== published) id > published ? (sawHigher += 1) : (sawLower += 1);
    }
  }
  assert.ok(sawHigher > 50 && sawLower > 50, `the rosters hold other ids that sort both above and below the published one (${sawHigher} above, ${sawLower} below)`);
  assert.equal(versionOf("m", ["a"]), "needs-update", "an id that sorts lower needs the update");
  assert.equal(versionOf("m", ["z"]), "needs-update", "an id that sorts higher needs the update too: ids are never ranked");
  assert.equal(versionOf("m", ["m", "m"]), "current", "two phones on the published id are current");
  assert.equal(versionOf("m", ["m", "a"]), "needs-update", "two phones of one player: behind while either is");
  assert.equal(versionOf("m", ["m", null]), "cannot-be-reached", "the only phone behind reported no id: it cannot be reached");
  assert.equal(versionOf("m", [null]), "cannot-be-reached", "a phone that reported no id cannot be reached");
  assert.equal(versionOf("m", ["a", null]), "needs-update", "one reachable phone behind is enough to need the update");
  assert.equal(asBuildId(7), null, "a number is no id");
  assert.equal(asBuildId("x".repeat(65)), null, "a 65 character id is no id");
  assert.equal(asBuildId("x".repeat(64)), "x".repeat(64), "a 64 character id is kept");
  assert.equal(asBuildId(undefined), null, "a missing id is none");
  // The roster rule beside it: one entry per fresh socket, so a second phone counts and a quiet one does not.
  const now = 1_000_000;
  const rows = rosterRows(
    ["p1", "p2"],
    [
      { userId: "p1", lastBeat: now - 1000, build: "m" },
      { userId: "p1", lastBeat: null, build: "a" },
      { userId: "p2", lastBeat: now - 60_000, build: "a" },
      { userId: "p2", lastBeat: null },
    ],
    [],
    now,
  );
  assert.deepEqual(rows.map((row) => [row.userId, row.builds]), [["p1", ["m", "a"]], ["p2", [null]]], "builds holds one entry per fresh socket; a quiet socket's id is left out");
  assert.equal(versionOf("m", rows[0].builds), "needs-update", "p1's row is behind while either phone is");
}

await check("U14 the rule, 500 rosters", u14);
process.exit(failed ? 1 : 0);
