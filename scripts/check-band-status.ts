import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import type { BandView } from "../src/bands-model.ts";
import type { GigView } from "../src/gig-plan-model.ts";
import { CHOICE_WORDS, ROUTE_WORDS } from "../src/routes.ts";
import { startApi, TEST_ORIGIN } from "./api-session.ts";
import { PASSWORD_PEPPER, passwordPlayer, WIDTH } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * C23, Band status at a glance (PLAN.md 7.5, FABLE-PLAN C23). The pure model cases, then a Worker-fed lineup of five
 * players (real accounts, a real gig and real pack receipts) joined with the leader's per-player ping statuses, then
 * the strip and the panel in a browser at 390x844, and a one-bar row at five widths in both themes.
 *
 * The contract these cases fix:
 * - `Player.live` is null before a gig goes live. During one, `livePlayers(players, leader, statuses, now)` gives each
 *   lineup player `{ kind: "leading" }`, `{ kind: "not-joined" }` or `{ kind: "heard", route, spreadMs, p99Ms, lateRate,
 *   inTime, heardMsAgo }`. A `PlayerStatus` is `{ id, route, spreadMs, p99Ms, lateRate, inTime, heardAt }`, with
 *   `heardAt` on the clock `now` reads. The newest status per player wins; a status for someone off the lineup is dropped.
 * - `seesBandStatus(admin, me, leader)`: only the admin and the live leader open Band status during a live gig.
 * - `opensBandStatus(status, me, { admin, leader })`: a gig that is not live opens for anyone; a live one only for the
 *   admin and the leader. `admin` is this phone's band role and `leader` the gig's leader, so a missing feed changes nothing.
 * - `waitingPlayers(players)`: a live gig this phone has no feed for yet. Each player is `{ kind: "waiting" }`, so no
 *   row shows a route, bars, In time or Heard, and the panel reads "Live sync and timing will show once players are
 *   connected." The live Room feed itself is p6-gig-check-in's work, not this check's.
 * - `BandStatusDoor({ players, status, admin, live })`, with `live = { leader, statuses(), now() }`, re-reads both getters
 *   about once a second. Only the admin and the leader see the button during a live gig (everyone else sees nothing).
 *   When any row is amber, the button carries `band-status-door-amber` (`--band-status-amber-mark`). Rows carry
 *   `band-status-amber` or `band-status-grey`. A player not heard for 10 s is amber. A player who never joined reads
 *   "Not joined" in grey. The leader with no one heard yet reads "Just you so far".
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

execFileSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "-p", "worker"], { cwd: root, stdio: "inherit" });

type Mod = typeof import("../src/band-status-model.ts") &
  typeof import("../src/band-status.tsx") &
  typeof import("../src/next-gig-card.tsx") & { renderToStaticMarkup: (el: unknown) => string; createElement: (c: unknown, p: unknown) => unknown };
const bundled = await build({
  stdin: {
    contents:
      'export * from "./src/band-status-model.ts"; export * from "./src/band-status.tsx"; export { NextGigCard } from "./src/next-gig-card.tsx"; export { renderToStaticMarkup } from "react-dom/server"; export { createElement } from "react";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true, write: false, format: "esm", platform: "node", jsx: "automatic", logLevel: "silent", loader: { ".css": "empty" },
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
const modFile = join(mkdtempSync(join(tmpdir(), "check-band-status-")), "m.mjs");
writeFileSync(modFile, bundled.outputFiles[0].text);
const m = (await import(pathToFileURL(modFile).href)) as Mod;

let failed = 0;
async function test(name: string, run: () => unknown) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---------------------------------------------------------------- the pure model

const band: BandView = {
  bandId: "b1",
  name: "The Blue Notes",
  role: "member",
  scrollWithLeader: false,
  members: [
    { userId: "u-terry", name: "Terry Bass", role: "admin" },
    { userId: "u-mike", name: "Mike Keys", role: "member" },
    { userId: "u-dana", name: "Dana Drums", role: "member" },
    { userId: "u-sam", name: "Sam Rivera", role: "member" },
    { userId: "u-ray", name: "Ray Fox", role: "member" },
  ],
};
const view = {
  gig: { gigId: "g1", bandId: "b1", setlistId: "s1", name: "Friday", date: "2026-11-20", lineup: ["u-terry", "u-mike", "u-dana", "u-sam", "u-gone"], leader: "u-mike", backup: null, route: "band_wifi", status: "planned" },
  packRev: 3,
  receipts: [
    { userId: "u-mike", packRev: 3, at: 1 },
    { userId: "u-dana", packRev: 2, at: 1 },
    { userId: "u-sam", packRev: 3, at: 2 },
  ],
  songIds: [],
  songCount: 0,
} as unknown as GigView;
const pure = m.playersFrom(view, band, "u-sam");
const pureById = Object.fromEntries(pure.map((p) => [p.id, p]));

await test("one player per lineup member, in lineup order", () => assert.deepEqual(pure.map((p) => p.id), ["u-terry", "u-mike", "u-dana", "u-sam"]));
await test("names are the members' names", () => assert.deepEqual(pure.map((p) => p.name), ["Terry Bass", "Mike Keys", "Dana Drums", "Sam Rivera"]));
await test("a lineup id that is no longer a member gets no made-up player", () => assert.ok(!pure.some((p) => p.id === "u-gone")));
await test("a band member not on the lineup is left out", () => assert.ok(!pure.some((p) => p.id === "u-ray")));
await test("only the leader is marked leader", () => assert.deepEqual(pure.filter((p) => p.leader).map((p) => p.id), ["u-mike"]));
await test("only me is marked you", () => assert.deepEqual(pure.filter((p) => p.you).map((p) => p.id), ["u-sam"]));
await test("a receipt for the current pack rev is downloaded, a stale one or none is not", () =>
  assert.deepEqual(pure.map((p) => p.downloaded), [false, true, false, true]));
await test("no live feed before a gig goes live", () => assert.ok(pure.every((p) => p.live === null), js(pure)));
await test("an empty lineup has no players", () => assert.equal(m.playersFrom({ ...view, gig: { ...view.gig, lineup: [] } }, band, "u-sam").length, 0));

await test("planned rows read Downloaded ✓ or Not yet, the gig's route word, no bars, no In time, a blank Heard and no amber", () => {
  const rows = m.statusRows(pure);
  assert.deepEqual(rows.map((r) => r.downloaded), ["Not yet", "Downloaded ✓", "Not yet", "Downloaded ✓"]);
  assert.ok(rows.every((r) => r.routeText === CHOICE_WORDS.band_wifi.name), js(rows));
  assert.ok(rows.every((r) => r.bars === null && r.barsText === "" && r.inTime === "" && r.heard === "Heard —" && r.tone === "steady"), js(rows));
});
await test("the planned panel shows the live-gig line, marks the leader and you, and has no inline style", () => {
  const html = m.renderToStaticMarkup(m.createElement(m.BandStatusPanel, { players: pure, onClose: () => {} }));
  assert.ok(html.includes("Sync and timing show during a live gig."), html);
  assert.ok(/Mike Keys.*?Leader/.test(html) && /Sam Rivera.*?You/.test(html), html);
  assert.ok(!html.includes("style=") && !html.includes("□") && !html.includes("band-status-amber"), html);
});
await test("with no players the door renders nothing", () => assert.equal(m.renderToStaticMarkup(m.createElement(m.BandStatusDoor, { players: [], status: "planned", admin: false })), ""));

/** Friday gone live with Dana as the backup. Terry is the band's admin, Mike leads, Sam is a member. No feed yet. */
const liveView = { ...view, gig: { ...view.gig, status: "live", backup: "u-dana" } } as GigView;
const adminBand: BandView = { ...band, role: "admin" };
const doorCount = (html: string) => (html.match(/<button[^>]*class="[^"]*\bband-status-door\b/g) ?? []).length;
const noFeedDoor = (me: string, admin: boolean) =>
  m.renderToStaticMarkup(m.createElement(m.BandStatusDoor, { players: m.playersFrom(liveView, admin ? adminBand : band, me), status: "live", admin }));
const nextGigCard = (viewer: BandView, me: string, gig: GigView) =>
  m.renderToStaticMarkup(m.createElement(m.NextGigCard, { band: viewer, me, gigs: [gig], packs: {}, library: null, busy: false, onStart: () => {}, onOpen: () => {}, onPlan: () => {} }));
await test("the next-gig card renders no circles and no Band status door", () => {
  for (const [viewer, me, gig] of [[band, "u-sam", view], [band, "u-sam", liveView], [adminBand, "u-terry", liveView], [band, "u-mike", liveView]] as const) {
    const html = nextGigCard(viewer, me, gig);
    assert.ok(!html.includes("band-status-face"), "no circles on the next-gig card");
    assert.equal(doorCount(html), 0, "no door on the next-gig card");
  }
});

await test("F1 on a live gig with no feed, the admin can open Band status", () => {
  assert.equal(m.opensBandStatus("live", "u-terry", { admin: true, leader: "u-mike" }), true, "the rule");
  const html = noFeedDoor("u-terry", true);
  assert.equal(doorCount(html), 1, "Terry gets one Band status button");
  assert.ok(html.includes("Band status") && !html.includes("band-status-face") && !html.includes("band-status-door-amber"), html);
});
await test("F2 on a live gig with no feed, the leader can open Band status", () => {
  assert.equal(m.opensBandStatus("live", "u-mike", { admin: false, leader: "u-mike" }), true, "the rule");
  const html = noFeedDoor("u-mike", false);
  assert.equal(doorCount(html), 1, "Mike gets one Band status button");
  assert.ok(html.includes("Band status") && !html.includes("band-status-face") && !html.includes("band-status-door-amber"), html);
});
await test("F3 on a live gig with no feed, a regular member cannot open Band status, and the backup cannot either", () => {
  for (const [who, me] of [["Sam, a member", "u-sam"], ["Dana, the backup", "u-dana"]] as const) {
    assert.equal(m.opensBandStatus("live", me, { admin: false, leader: "u-mike" }), false, `${who}: the rule`);
    assert.equal(noFeedDoor(me, false), "", `${who}: no door rendered`);
  }
  assert.equal(m.opensBandStatus("live", "u-sam", { admin: false, leader: undefined }), false, "no one leads, so no one but the admin");
  assert.equal(m.opensBandStatus("live", undefined, { admin: false, leader: undefined }), false, "a phone off the lineup is not the leader");
});
await test("F4 with no feed the panel shows the waiting line and invents no players, routes, bars or Heard times", () => {
  const waiting = m.waitingPlayers(m.playersFrom(liveView, adminBand, "u-terry"));
  assert.deepEqual(waiting.map((p) => p.name), ["Terry Bass", "Mike Keys", "Dana Drums", "Sam Rivera"], "the lineup, no one added");
  assert.ok(waiting.every((p) => p.live?.kind === "waiting"), js(waiting));
  const rows = m.statusRows(waiting);
  assert.deepEqual(rows.map((r) => r.downloaded), ["Not yet", "Downloaded ✓", "Not yet", "Downloaded ✓"], "Downloaded still comes from the receipts");
  assert.ok(rows.every((r) => r.routeText === "" && r.bars === null && r.barsText === "" && r.inTime === "" && r.heard === "" && r.tone === "steady"), js(rows));
  assert.equal(m.panelLine(waiting), "Live sync and timing will show once players are connected.");
  const html = m.renderToStaticMarkup(m.createElement(m.BandStatusPanel, { players: waiting, onClose: () => {} }));
  assert.ok(html.includes("Live sync and timing will show once players are connected."), html);
  assert.ok(!/Heard|In time|Out of sync|■|□|band-status-amber|band-status-grey|Not joined|Just you so far/.test(html), html);
  assert.ok(!html.includes("Sync and timing show during a live gig."), "not the planned-gig line");
  for (const word of [...Object.values(ROUTE_WORDS), CHOICE_WORDS.band_wifi.name]) assert.ok(!html.includes(word), `no route word ${word}`);
  const door = m.renderToStaticMarkup(m.createElement(m.BandStatusDoor, { players: m.playersFrom(liveView, adminBand, "u-terry"), status: "live", admin: true }));
  assert.ok(doorCount(door) === 1 && !door.includes("band-status-door-amber") && !door.includes("band-status-face"), `no amber mark or circles with no feed (${door})`);
});

// ---------------------------------------------------------------- the U7 cases from mls-int-20261113, by their names

/** The U7 fed pair, Mike in sync and Dana out of sync, now as statuses the strip joins (`livePlayers`). */
const u7Live = m.livePlayers([pureById["u-mike"], pureById["u-dana"]], "u-terry", [
  { id: "u-mike", route: "wifi", spreadMs: 1.5, p99Ms: 3, lateRate: 0, inTime: true, heardAt: 8_000 },
  { id: "u-dana", route: "wifi", spreadMs: 40, p99Ms: 15, lateRate: 0.05, inTime: false, heardAt: 5_000 },
], 10_000);
const u7Heard = (p: (typeof u7Live)[number]) => {
  assert.equal(p.live?.kind, "heard", js(p));
  return p.live as Extract<NonNullable<(typeof u7Live)[number]["live"]>, { kind: "heard" }>;
};
const u7Rows = m.statusRows(pure);
const u7Blank = m.renderToStaticMarkup(m.createElement(m.BandStatusPanel, { players: pure, onClose: () => {} }));
const u7Fed = m.renderToStaticMarkup(m.createElement(m.BandStatusPanel, { players: u7Live, onClose: () => {} }));
const [u7Steady, u7Shaky] = m.statusRows(u7Live);
await test("a receipt for the current pack rev is downloaded", () => assert.ok(pureById["u-mike"].downloaded && pureById["u-sam"].downloaded));
await test("a stale receipt is not downloaded", () => assert.ok(!pureById["u-dana"].downloaded));
await test("no receipt is not downloaded", () => assert.ok(!pureById["u-terry"].downloaded));
await test("no sync data before a live gig", () => assert.ok(pure.every((p) => p.live === null), js(pure)));
await test("rows read Downloaded ✓ or Not yet", () => assert.deepEqual(u7Rows.map((r) => r.downloaded), ["Not yet", "Downloaded ✓", "Not yet", "Downloaded ✓"]));
await test("rows read the gig's route word from routes.ts", () => assert.ok(u7Rows.every((r) => r.routeText === CHOICE_WORDS.band_wifi.name), js(u7Rows)));
await test("rows have no bars, no In time and a blank Heard with no sync data", () =>
  assert.ok(u7Rows.every((r) => r.bars === null && r.barsText === "" && r.inTime === "" && r.heard === "Heard —"), js(u7Rows)));
await test("no row is amber with no sync data", () => assert.ok(u7Rows.every((r) => r.tone !== "amber") && pure.every((p) => !m.isAmber(p)), js(u7Rows)));
await test("the panel shows the live-gig line", () => assert.ok(u7Blank.includes("Sync and timing show during a live gig."), u7Blank));
await test("the panel shows no bars, no amber and no inline style", () => assert.ok(!u7Blank.includes("□") && !u7Blank.includes("band-status-amber") && !u7Blank.includes("style="), u7Blank));
await test("the panel marks the leader and you", () => assert.ok(/Mike Keys.*?Leader/.test(u7Blank) && /Sam Rivera.*?You/.test(u7Blank), u7Blank));
await test("with sync data the panel renders one amber row, Out of sync, In time ✓ and Heard", () =>
  assert.ok((u7Fed.match(/band-status-amber/g) ?? []).length === 1 && u7Fed.includes("Out of sync") && u7Fed.includes("In time ✓") && u7Fed.includes("Heard 2 s ago"), u7Fed));
await test("with sync data the amber row carries no inline style", () => assert.ok(!u7Fed.includes("style="), u7Fed));
await test("with sync data the door carries the amber mark class when a player is amber", () => {
  const feed = { leader: "u-terry", statuses: () => [{ id: "u-mike", route: "wifi", spreadMs: 1.5, p99Ms: 3, lateRate: 0, inTime: true, heardAt: 8_000 }, { id: "u-dana", route: "wifi", spreadMs: 40, p99Ms: 15, lateRate: 0.05, inTime: false, heardAt: 5_000 }], now: () => 10_000 };
  const html = m.renderToStaticMarkup(m.createElement(m.BandStatusDoor, { players: [pureById["u-mike"], pureById["u-dana"]], status: "live", admin: true, live: feed }));
  assert.equal((html.match(/band-status-door-amber/g) ?? []).length, 1, html);
  assert.ok(!html.includes("band-status-face"), html);
});
await test("syncBars(1.5) === 4", () => assert.equal(m.syncBars(1.5), 4));
await test("syncBars(2) === 4", () => assert.equal(m.syncBars(2), 4));
await test("syncBars(4) === 3", () => assert.equal(m.syncBars(4), 3));
await test("syncBars(7.5) === 3", () => assert.equal(m.syncBars(7.5), 3));
await test("syncBars(36) === 0", () => assert.equal(m.syncBars(36), 0));
await test("barsText(36) === 'Out of sync'", () => assert.equal(m.barsText(36), "Out of sync"));
await test("barsText(1) === ''", () => assert.equal(m.barsText(1), ""));
await test("liveRating of a steady player is Best", () => assert.equal(m.liveRating(u7Heard(u7Live[0])), "Best"));
await test("liveRating of a late player is Not steady", () => assert.equal(m.liveRating(u7Heard(u7Live[1])), "Not steady"));
await test("a fed row reads the route word and the rating", () =>
  assert.deepEqual([u7Steady.routeText, u7Shaky.routeText], [`${CHOICE_WORDS.band_wifi.name} · Best`, `${CHOICE_WORDS.band_wifi.name} · Not steady`]));
await test("a fed row out of sync is amber with Out of sync and no bars", () => assert.ok(u7Shaky.tone === "amber" && u7Shaky.barsText === "Out of sync" && u7Shaky.bars === 0, js(u7Shaky)));
await test("a fed steady row has four bars", () => assert.ok(u7Steady.bars === 4 && u7Steady.tone !== "amber", js(u7Steady)));
await test("player with lateRate 0.02, spread 1 is amber", () => {
  const [p] = m.livePlayers([pureById["u-sam"]], "u-mike", [{ id: "u-sam", route: "wifi", spreadMs: 1, p99Ms: 2, lateRate: 0.02, inTime: true, heardAt: 0 }], 0);
  assert.equal(m.isAmber(p), true);
});
await test("heardText(2000) === 'Heard 2 s ago'", () => assert.equal(m.heardText(2000), "Heard 2 s ago"));
await test("heardText(0) === 'Heard 0 s ago'", () => assert.equal(m.heardText(0), "Heard 0 s ago"));

await test("syncBars: four at 3 ms or less, three at 8, two at 15, one at 35, else none", () =>
  assert.deepEqual([0, 3, 3.1, 8, 8.1, 15, 15.1, 35, 35.1, Infinity, NaN].map(m.syncBars), [4, 4, 3, 3, 2, 2, 1, 1, 0, 0, 0]));
await test("barsText says Out of sync only past 35 ms", () => assert.deepEqual([m.barsText(35.1), m.barsText(35), m.barsText(1)], ["Out of sync", "", ""]));
await test("normal 8 to 15 ms jitter is not amber and never says Out of sync", () => {
  for (const spreadMs of [8, 9, 12, 15, 35]) {
    const [row] = m.statusRows(m.livePlayers([pureById["u-sam"]], "u-mike", [{ id: "u-sam", route: "wifi", spreadMs, p99Ms: 80, lateRate: 0, inTime: true, heardAt: 0 }], 0));
    assert.ok(row.tone === "steady" && row.barsText === "" && !row.routeText.includes("Not steady"), `${spreadMs} ms: ${js(row)}`);
  }
});
await test("heardText rounds to whole seconds", () => assert.deepEqual([m.heardText(2000), m.heardText(0), m.heardText(9600)], ["Heard 2 s ago", "Heard 0 s ago", "Heard 10 s ago"]));

const status = (id: string, over: Partial<{ route: "wifi" | "internet" | "server"; spreadMs: number; p99Ms: number; lateRate: number; inTime: boolean; heardAt: number }> = {}) => ({
  id, route: "wifi" as const, spreadMs: 1.5, p99Ms: 80, lateRate: 0, inTime: true, heardAt: 1_000, ...over,
});
const liveOf = (players: ReturnType<typeof m.playersFrom>, id: string) => players.find((p) => p.id === id)?.live;

await test("a late-change rate over 1% is amber even at a 1 ms spread", () => {
  const [p] = m.livePlayers([pureById["u-sam"]], "u-mike", [status("u-sam", { spreadMs: 1, p99Ms: 2, lateRate: 0.02 })], 1_000);
  assert.equal(m.isAmber(p), true);
});
await test("the leader's row is leading, a joined player is heard, a player with no status is not joined", () => {
  const live = m.livePlayers(pure, "u-mike", [status("u-sam")], 3_000);
  assert.deepEqual(live.map((p) => p.live?.kind), ["not-joined", "leading", "not-joined", "heard"]);
  assert.deepEqual(liveOf(live, "u-sam"), { kind: "heard", route: "wifi", spreadMs: 1.5, p99Ms: 80, lateRate: 0, inTime: true, heardMsAgo: 2_000 });
});
await test("the live leader is marked, not the planned one", () => {
  const live = m.livePlayers(pure, "u-dana", [status("u-mike")], 1_000);
  assert.deepEqual(live.filter((p) => p.leader).map((p) => p.id), ["u-dana"]);
  assert.equal(liveOf(live, "u-dana")?.kind, "leading");
  assert.equal(liveOf(live, "u-mike")?.kind, "heard");
});
await test("re-added during a reconnect, a player has one row, from the newest status", () => {
  const live = m.livePlayers(pure, "u-mike", [status("u-sam", { heardAt: 5_000, route: "server", spreadMs: 12 }), status("u-sam", { heardAt: 1_000, route: "wifi", spreadMs: 11 })], 6_000);
  assert.equal(live.filter((p) => p.id === "u-sam").length, 1);
  const sam = m.statusRows(live).find((r) => r.id === "u-sam");
  assert.equal(sam?.routeText, `${ROUTE_WORDS.server} · Good`);
  assert.equal(sam?.heard, "Heard 1 s ago");
});
await test("a status from someone off the lineup makes no row", () => {
  const live = m.livePlayers(pure, "u-mike", [status("u-ray"), status("u-gone")], 1_000);
  assert.deepEqual(live.map((p) => p.id), ["u-terry", "u-mike", "u-dana", "u-sam"]);
});
await test("a phone that drops out goes amber at 10 s and comes back steady when it rescans", () => {
  const at = (heardAt: number, now: number) => m.statusRows(m.livePlayers(pure, "u-mike", [status("u-sam", { heardAt })], now)).find((r) => r.id === "u-sam");
  assert.equal(at(1_000, 10_000)?.tone, "steady", "9 s quiet is not amber yet");
  assert.equal(at(1_000, 11_000)?.tone, "amber", "10 s quiet is amber");
  assert.equal(at(1_000, 11_000)?.heard, "Heard 10 s ago");
  assert.equal(at(11_000, 11_000)?.tone, "steady", "a fresh ping after the rescan is steady");
});
await test("a lineup player who never joined reads Not joined in grey", () => {
  const dana = m.statusRows(m.livePlayers(pure, "u-mike", [], 1_000)).find((r) => r.id === "u-dana");
  assert.equal(dana?.routeText, "Not joined");
  assert.equal(dana?.tone, "grey");
  assert.equal(dana?.bars, null);
});
await test("only the admin and the leader see Band status", () => {
  assert.equal(m.seesBandStatus(true, "u-terry", "u-mike"), true, "the admin");
  assert.equal(m.seesBandStatus(false, "u-mike", "u-mike"), true, "the leader");
  assert.equal(m.seesBandStatus(false, "u-sam", "u-mike"), false, "a member");
  assert.equal(m.seesBandStatus(false, "u-mike", "u-dana"), false, "a member who led before the hand-off");
});

// ---------------------------------------------------------------- the Worker-fed lineup

const day = new Date(Date.now() + 2 * 86_400_000);
const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
const { id: _seedId, ...song } = seed.songs[0];

const { worker, base } = await startApi({ PASSWORD_PEPPER });
let fed: { view: GigView; band: BandView; ids: Record<"terry" | "mike" | "dana" | "sam" | "ana", string> };
try {
  const terry = await passwordPlayer(base, TEST_ORIGIN, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(base, TEST_ORIGIN, "Mike Keys", "mikekeys");
  const dana = await passwordPlayer(base, TEST_ORIGIN, "Dana Drums", "danadrums");
  const sam = await passwordPlayer(base, TEST_ORIGIN, "Sam Rivera", "samrivera");
  const ana = await passwordPlayer(base, TEST_ORIGIN, "Ana Lee", "analee");
  const bandId = (await terry.call("/api/bands/create", { name: "The Blue Notes" })).body.bandId as string;
  const invite = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
  for (const who of [mike, dana, sam, ana]) assert.equal((await who.call("/api/bands/join", { code: invite })).status, 200, `${who.name} joins`);
  const shared = await terry.call("/api/bands/library/share-song", { bandId, song, choice: "public", localId: null });
  assert.equal(shared.status, 200, `Terry shares a song (${js(shared.body)})`);
  const setlist = await terry.call("/api/bands/library/share-setlist", { bandId, name: "Set", songIds: [shared.body.songId], tags: [], choice: "public", localId: null });
  assert.equal(setlist.status, 200, `Terry shares a set (${js(setlist.body)})`);
  const gigId = `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
  const lineup = [terry, mike, dana, sam, ana].map((who) => who.userId);
  const planned = await terry.call("/api/bands/gig/plan", { bandId, setlistId: setlist.body.setlistId, gigId, name: "Friday at the Elks", date, lineup, leader: mike.userId });
  assert.equal(planned.status, 200, `Terry plans Friday (${js(planned.body)})`);
  const pack = (who: typeof terry) => who.call("/api/bands/gig/pack", { bandId, gigId });
  assert.equal((await pack(dana)).status, 200, "Dana downloads the first pack");
  assert.equal((await terry.call("/api/bands/gig/route", { bandId, gigId, route: "band_wifi" })).status, 200, "Terry moves Friday to band Wi-Fi, a new pack rev");
  for (const who of [mike, sam, ana]) assert.equal((await pack(who)).status, 200, `${who.name} downloads the new pack`);
  const opened = await terry.call("/api/bands/gig/open", { bandId, gigId });
  assert.equal(opened.status, 200, `Terry opens Friday (${js(opened.body)})`);
  const bandOpen = await terry.call("/api/bands/open", { bandId });
  assert.equal(bandOpen.status, 200, "Terry opens the band");
  fed = {
    view: opened.body as GigView,
    band: { ...(bandOpen.body as BandView), members: bandOpen.body.members },
    ids: { terry: terry.userId, mike: mike.userId, dana: dana.userId, sam: sam.userId, ana: ana.userId },
  };
} finally {
  await worker.dispose();
}

const { ids } = fed;
const NOW = 100_000;
/** What Mike's fan-out heard from each follower: three routes, Mike leading, Dana out of sync (PLAN.md 7.5 table). */
const statuses = [
  status(ids.sam, { route: "wifi", spreadMs: 1.5, p99Ms: 80, lateRate: 0, inTime: true, heardAt: NOW - 2_000 }),
  status(ids.ana, { route: "internet", spreadMs: 4, p99Ms: 200, lateRate: 0, inTime: true, heardAt: NOW - 1_000 }),
  status(ids.terry, { route: "server", spreadMs: 7.5, p99Ms: 300, lateRate: 0, inTime: true, heardAt: NOW - 3_000 }),
  status(ids.dana, { route: "wifi", spreadMs: 40, p99Ms: 150, lateRate: 0.05, inTime: false, heardAt: NOW - 4_000 }),
];
const expected: Record<string, { name: string; route: string; bars: number | null; out: boolean; downloaded: string; inTime: boolean; amber: boolean }> = {
  [ids.terry]: { name: "Terry Bass", route: `${ROUTE_WORDS.server} · Good`, bars: 3, out: false, downloaded: "Not yet", inTime: true, amber: false },
  [ids.mike]: { name: "Mike Keys", route: "", bars: null, out: false, downloaded: "Downloaded ✓", inTime: false, amber: false },
  [ids.dana]: { name: "Dana Drums", route: `${ROUTE_WORDS.wifi} · Not steady`, bars: 0, out: true, downloaded: "Not yet", inTime: false, amber: true },
  [ids.sam]: { name: "Sam Rivera", route: `${ROUTE_WORDS.wifi} · Best`, bars: 4, out: false, downloaded: "Downloaded ✓", inTime: true, amber: false },
  [ids.ana]: { name: "Ana Lee", route: `${ROUTE_WORDS.internet} · Better`, bars: 3, out: false, downloaded: "Downloaded ✓", inTime: true, amber: false },
};
const lineupFor = (me: string) => m.playersFrom(fed.view, fed.band, me);

await test("the Worker's gig gives five lineup players with Mike as the planned leader", () => {
  const players = lineupFor(ids.terry);
  assert.deepEqual(players.map((p) => p.name), ["Terry Bass", "Mike Keys", "Dana Drums", "Sam Rivera", "Ana Lee"]);
  assert.deepEqual(players.filter((p) => p.leader).map((p) => p.id), [ids.mike]);
});

await test("each row shows the right route word, bar count and rating", () => {
  const rows = m.statusRows(m.livePlayers(lineupFor(ids.terry), ids.mike, statuses, NOW));
  for (const row of rows) {
    const want = expected[row.id];
    assert.equal(row.routeText, want.route, `${want.name}'s route and rating`);
    assert.equal(row.bars, want.bars, `${want.name}'s bars`);
    assert.equal(row.barsText, want.out ? "Out of sync" : "", `${want.name}'s Out of sync`);
  }
  const html = m.renderToStaticMarkup(m.createElement(m.BandStatusPanel, { players: m.livePlayers(lineupFor(ids.terry), ids.mike, statuses, NOW), onClose: () => {} }));
  for (const want of Object.values(expected).filter((w) => w.route)) assert.ok(html.includes(want.route), `the panel reads ${want.route}`);
  assert.ok(!html.includes("Sync and timing show during a live gig."), "the planned-gig line is gone once the gig is live");
});

await test("Downloaded ✓ and In time ✓ come from pack_receipts and the heard click", () => {
  const current = new Set(fed.view.receipts.filter((r) => r.packRev === fed.view.packRev).map((r) => r.userId));
  assert.deepEqual([...current].sort(), [ids.mike, ids.sam, ids.ana].sort(), "the Worker holds current receipts for Mike, Sam and Ana; Dana's is stale; Terry has none");
  const rows = m.statusRows(m.livePlayers(lineupFor(ids.terry), ids.mike, statuses, NOW));
  for (const row of rows) {
    const want = expected[row.id];
    assert.equal(row.downloaded, want.downloaded, `${want.name}'s download`);
    assert.equal(row.inTime, want.inTime ? "In time ✓" : "", `${want.name}'s In time`);
  }
});

await test("the leader alone reads Just you so far", () => {
  const html = m.renderToStaticMarkup(m.createElement(m.BandStatusPanel, { players: m.livePlayers(lineupFor(ids.mike), ids.mike, [], NOW), onClose: () => {} }));
  assert.ok(html.includes("Just you so far"), html);
  const busy = m.renderToStaticMarkup(m.createElement(m.BandStatusPanel, { players: m.livePlayers(lineupFor(ids.mike), ids.mike, statuses, NOW), onClose: () => {} }));
  assert.ok(!busy.includes("Just you so far"), "not once someone is heard");
});

// ---------------------------------------------------------------- the strip and the panel in a browser

const harness = await build({
  stdin: {
    contents: `
      import { createElement } from "react";
      import { createRoot } from "react-dom/client";
      import { BandStatusDoor } from "./src/band-status.tsx";
      let root = null;
      window.__statuses = [];
      window.__now = 0;
      window.__mount = (props) => {
        root?.unmount();
        document.getElementById("harness")?.remove();
        const host = document.createElement("div");
        host.id = "harness";
        host.className = "app";
        document.body.append(host);
        root = createRoot(host);
        window.__render(props);
      };
      window.__render = (props) => {
        const live = props.live && { ...props.live, statuses: () => window.__statuses, now: () => window.__now };
        const admin = props.admin ?? props.live?.admin ?? false;
        root.render(createElement(BandStatusDoor, { players: props.players, status: "live", admin, live }));
      };`,
    resolveDir: root,
    loader: "tsx",
  },
  bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic", logLevel: "silent", loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
});

const DOOR = "#harness button.band-status-door";
const FACE = "#harness .band-status-face";
const SHEET = "#harness [role=dialog].band-status-sheet";
const site = await openSite(root, "check-band-status");
try {
  await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 844, deviceScaleFactor: 1, mobile: true });
  await site.send("Emulation.setScriptExecutionDisabled", { value: true });
  await site.send("Page.enable");
  await site.send("Page.navigate", { url: `${site.origin}/` });
  const until = async (expression: string, what: string, ms = 5000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await site.evaluate<boolean>(`(() => { try { return !!(${expression}); } catch { return false; } })()`)) return;
      await new Promise((done) => setTimeout(done, 100));
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  await until(`document.readyState === "complete" && [...document.styleSheets].some((sheet) => { try { return [...sheet.cssRules].some((rule) => rule.selectorText?.includes(".band-status-row")); } catch { return false; } })`, "the app's styles", 15000);
  await site.send("Emulation.setScriptExecutionDisabled", { value: false });
  await site.evaluate(`${harness.outputFiles[0].text}; true`);

  const mount = async (me: string, live: { leader: string; admin: boolean }, list = statuses, now = NOW, expectDoor = true) => {
    await site.evaluate(`window.__statuses = ${js(list)}; window.__now = ${now}; window.__mount(${js({ players: lineupFor(me), live })}); true`);
    if (expectDoor) await until(`!!document.querySelector(${js(DOOR)})`, "the Band status door");
    else await until(`!!document.getElementById("harness")`, "the harness");
  };
  const row = (name: string) => `[...document.querySelectorAll(${js(`${SHEET} .band-status-row`)})].find((el) => el.querySelector(".band-status-name").textContent.trim() === ${js(name)})`;
  const tap = () => site.evaluate(`document.querySelector(${js(DOOR)}).click(); true`);
  const isOpen = () => site.evaluate<boolean>(`!!document.querySelector(${js(SHEET)})`);
  const close = async () => {
    await site.evaluate(`document.querySelector(${js(`${SHEET} [aria-label=Close]`)}).click(); true`);
    await until(`!document.querySelector(${js(SHEET)})`, "the panel to close");
  };
  const token = (name: string, property: "color" | "borderTopColor" = "color") =>
    site.evaluate<string>(`(() => {
      const probe = document.createElement("span");
      probe.style.${property === "color" ? "color" : "borderTop"} = ${js(property === "color" ? `var(${name})` : `2px solid var(${name})`)};
      document.getElementById("harness").appendChild(probe);
      const value = getComputedStyle(probe)[${js(property)}];
      probe.remove();
      return value;
    })()`);
  const asAdmin = { leader: ids.mike, admin: true };

  await test("the out-of-sync player is amber and the text is at least 16 px", async () => {
    await mount(ids.terry, asAdmin);
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel");
    const danger = await token("--danger");
    const text = await token("--text");
    assert.notEqual(danger, text, "the theme's danger and text tokens differ");
    const dana = await site.evaluate<{ amber: boolean; colors: string[] }>(`(() => { const el = ${row("Dana Drums")}; return { amber: el.classList.contains("band-status-amber"), colors: [el, ...el.querySelectorAll("span")].filter((n) => n.textContent.trim()).map((n) => getComputedStyle(n).color) }; })()`);
    assert.ok(dana.amber, "Dana's row is marked amber");
    assert.deepEqual([...new Set(dana.colors)], [danger], "every word in Dana's row paints the danger token");
    const amberRows = await site.evaluate<string[]>(`[...document.querySelectorAll(${js(`${SHEET} .band-status-amber .band-status-name`)})].map((el) => el.textContent.trim())`);
    assert.deepEqual(amberRows, ["Dana Drums"], "Dana is the only amber row");
    assert.equal(await site.evaluate<string>(`getComputedStyle(${row("Sam Rivera")}.querySelector(".band-status-name")).color`), text, "a steady name paints the text token");
    const sizes = await site.evaluate<number[]>(`[...document.querySelectorAll(${js(`${SHEET} .band-status-row`)})].flatMap((el) => [el, ...el.querySelectorAll("span")]).filter((n) => n.textContent.trim()).map((n) => parseFloat(getComputedStyle(n).fontSize))`);
    assert.ok(sizes.length > 0 && sizes.every((size) => size >= 16), `every word in the panel is at least 16 px (${js([...new Set(sizes)])})`);
    await close();
  });

  await test("the door shows the amber mark when any row is amber and clears when none is", async () => {
    await mount(ids.terry, asAdmin);
    assert.equal(await site.evaluate<number>(`document.querySelectorAll(${js(FACE)}).length`), 0, "no circles");
    const info = await site.evaluate<{ text: string; amber: boolean; mark: string; color: string; inline: string | null }>(
      `(() => { const el = document.querySelector(${js(DOOR)}); return { text: el.textContent.trim(), amber: el.classList.contains("band-status-door-amber"), mark: getComputedStyle(el, "::before").content, color: getComputedStyle(el).color, inline: el.getAttribute("style") }; })()`,
    );
    assert.equal(info.text, "Band status", "one text button Band status");
    assert.ok(info.amber, "the door carries band-status-door-amber when Dana is amber");
    assert.equal(info.mark, '"!"', "the door shows --band-status-amber-mark");
    assert.equal(info.color, await token("--danger"), "amber door paints --danger");
    assert.equal(info.inline, null, "no inline style on the door");
    const steadyOnly = statuses.filter((s) => s.id !== ids.dana);
    await mount(ids.terry, asAdmin, steadyOnly);
    const cleared = await site.evaluate<{ amber: boolean; mark: string }>(
      `(() => { const el = document.querySelector(${js(DOOR)}); return { amber: el.classList.contains("band-status-door-amber"), mark: getComputedStyle(el, "::before").content }; })()`,
    );
    assert.deepEqual(cleared, { amber: false, mark: "none" }, "no amber mark when no row is amber");
  });

  await test("only the admin and the leader see Band status", async () => {
    await mount(ids.sam, { leader: ids.mike, admin: false }, statuses, NOW, false);
    await new Promise((done) => setTimeout(done, 200));
    assert.equal(await site.evaluate<number>(`document.querySelectorAll(${js(DOOR)}).length`), 0, "Sam, a member, sees no door");
    await mount(ids.mike, { leader: ids.dana, admin: false }, statuses.filter((s) => s.id !== ids.dana).concat(status(ids.mike, { heardAt: NOW })), NOW, false);
    await new Promise((done) => setTimeout(done, 200));
    assert.equal(await site.evaluate<number>(`document.querySelectorAll(${js(DOOR)}).length`), 0, "Mike, once Dana has taken the lead, sees no door");
    await mount(ids.mike, { leader: ids.mike, admin: false });
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel for the leader");
    await close();
    await mount(ids.terry, asAdmin);
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel for the admin");
    await close();
  });

  await test("a member gets no door and sees no one's sync status", async () => {
    for (const [feed, list] of [["the full feed", statuses], ["an empty feed", []]] as const) {
      await mount(ids.sam, { leader: ids.mike, admin: false }, list, NOW, false);
      await new Promise((done) => setTimeout(done, 200));
      assert.equal(await site.evaluate<string>(`document.getElementById("harness").innerHTML`), "", `with ${feed}, Sam sees nothing`);
    }
  });

  await test("a lead handed off and back does not reopen Band status untapped", async () => {
    await mount(ids.mike, { leader: ids.mike, admin: false });
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel for the leader");
    await site.evaluate(`window.__render(${js({ players: lineupFor(ids.mike), live: { leader: ids.dana, admin: false } })}); true`);
    await until(`!document.querySelector(${js(SHEET)})`, "the panel to close when Dana takes the lead");
    assert.equal(await site.evaluate<number>(`document.querySelectorAll(${js(DOOR)}).length`), 0, "the door hides while Dana leads");
    await site.evaluate(`window.__render(${js({ players: lineupFor(ids.mike), live: { leader: ids.mike, admin: false } })}); true`);
    await until(`!!document.querySelector(${js(DOOR)})`, "the door to return when Mike leads again");
    await new Promise((done) => setTimeout(done, 600));
    assert.equal(await isOpen(), false, "the lead comes back to Mike and the panel stays shut");
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel on Mike's next tap");
    await close();
  });

  await test("the panel draws each player's sync bars as filled and empty boxes", async () => {
    await mount(ids.terry, asAdmin);
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel");
    for (const want of Object.values(expected)) {
      const bars = await site.evaluate<{ text: string; label: string | null } | null>(
        `(() => { const el = ${row(want.name)}.querySelector(".band-status-bars"); return el && { text: el.textContent.trim(), label: el.querySelector("[role=img]")?.getAttribute("aria-label") ?? null }; })()`,
      );
      if (want.bars === null) assert.equal(bars, null, `${want.name} has no bars`);
      else if (want.out) assert.deepEqual(bars, { text: "Out of sync", label: null }, `${want.name}'s bars`);
      else assert.deepEqual(bars, { text: "■".repeat(want.bars) + "□".repeat(4 - want.bars), label: `Sync: ${want.bars} of 4 bars` }, `${want.name}'s bars`);
    }
    await close();
  });

  await test("'Heard 2 s ago' updates from the leader's last ping, and a player not heard for 10 s shows amber", async () => {
    const steadyStatuses = statuses.filter((s) => s.id !== ids.dana);
    await mount(ids.terry, asAdmin, steadyStatuses);
    assert.ok(!(await site.evaluate<boolean>(`document.querySelector(${js(DOOR)}).classList.contains("band-status-door-amber")`)), "door starts steady");
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel");
    const heard = (name: string) => site.evaluate<string>(`${row(name)}.querySelector(".band-status-heard").textContent.trim()`);
    assert.equal(await heard("Sam Rivera"), "Heard 2 s ago");
    await site.evaluate(`window.__now = ${NOW + 5_000}; true`);
    await until(`${row("Sam Rivera")}.querySelector(".band-status-heard").textContent.trim() === "Heard 7 s ago"`, "Heard 7 s ago with no new ping");
    assert.ok(!(await site.evaluate<boolean>(`${row("Sam Rivera")}.classList.contains("band-status-amber")`)), "7 s quiet is not amber");
    await site.evaluate(`window.__now = ${NOW + 8_000}; true`);
    await until(`${row("Sam Rivera")}.classList.contains("band-status-amber")`, "Sam's row amber at 10 s");
    assert.equal(await heard("Sam Rivera"), "Heard 10 s ago");
    assert.ok(await site.evaluate<boolean>(`document.querySelector(${js(DOOR)}).classList.contains("band-status-door-amber")`), "the door goes amber too");
    await site.evaluate(`window.__statuses = window.__statuses.map((s) => s.id === ${js(ids.sam)} ? { ...s, heardAt: ${NOW + 8_000} } : s); true`);
    await until(`!${row("Sam Rivera")}.classList.contains("band-status-amber")`, "Sam steady again after a fresh ping");
    assert.equal(await heard("Sam Rivera"), "Heard 0 s ago");
    await site.evaluate(`window.__statuses = window.__statuses.map((s) => ({ ...s, heardAt: ${NOW + 8_000} })); true`);
    await until(`!document.querySelector(${js(DOOR)}).classList.contains("band-status-door-amber")`, "the door clears amber once all players are heard");
    await close();
  });

  await test("a player who never joined reads Not joined in grey, and the leader alone reads Just you so far", async () => {
    await mount(ids.mike, { leader: ids.mike, admin: false }, []);
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel");
    const ana = await site.evaluate<{ grey: boolean; route: string; color: string }>(`(() => { const el = ${row("Ana Lee")}; return { grey: el.classList.contains("band-status-grey"), route: el.querySelector(".band-status-route").textContent.trim(), color: getComputedStyle(el.querySelector(".band-status-name")).color }; })()`);
    assert.deepEqual(ana, { grey: true, route: "Not joined", color: await token("--text-dim") }, "Ana's row");
    assert.deepEqual(await site.evaluate<string[]>(`[...document.querySelectorAll(${js(`${SHEET} .band-status-line`)})].map((el) => el.textContent.trim())`), ["Just you so far"]);
    await close();
    assert.equal(await site.evaluate<number>(`document.querySelectorAll(${js(DOOR)}).length`), 1, "the door stays after the panel closes");
  });

  // A live gig this phone has no feed for yet: the Room feed is p6-gig-check-in's work, so today every phone is here.
  const mountNoFeed = async (me: string, admin: boolean, expectDoor = true) => {
    await site.evaluate(`window.__statuses = []; window.__now = ${NOW}; window.__mount(${js({ players: lineupFor(me), admin })}); true`);
    if (expectDoor) await until(`!!document.querySelector(${js(DOOR)})`, "the Band status door");
    else await until(`!!document.getElementById("harness")`, "the harness");
  };
  const WAITING = "Live sync and timing will show once players are connected.";

  await test("F1 on a live gig with no feed, the admin's tap opens Band status", async () => {
    await mountNoFeed(ids.terry, true);
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel for the admin with no feed");
    await close();
  });

  await test("F2 on a live gig with no feed, the leader's tap opens Band status", async () => {
    await mountNoFeed(ids.mike, false);
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel for the leader with no feed");
    await close();
  });

  await test("F3 on a live gig with no feed, a member has no door", async () => {
    for (const [who, me] of [["Sam", ids.sam], ["Dana", ids.dana], ["Ana", ids.ana]] as const) {
      await mountNoFeed(me, false, false);
      await new Promise((done) => setTimeout(done, 200));
      assert.equal(await site.evaluate<number>(`document.querySelectorAll(${js(DOOR)}).length`), 0, `${who} sees no door`);
      assert.equal(await site.evaluate<number>(`document.querySelectorAll(${js(FACE)}).length`), 0, `${who} sees no circles`);
    }
  });

  await test("F4 the open panel with no feed shows the waiting line, the lineup, and no route, bars or Heard", async () => {
    await mountNoFeed(ids.terry, true);
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel");
    assert.deepEqual(await site.evaluate<string[]>(`[...document.querySelectorAll(${js(`${SHEET} .band-status-line`)})].map((el) => el.textContent.trim())`), [WAITING]);
    assert.deepEqual(
      await site.evaluate<string[]>(`[...document.querySelectorAll(${js(`${SHEET} .band-status-name`)})].map((el) => el.textContent.trim())`),
      ["Terry Bass", "Mike Keys", "Dana Drums", "Sam Rivera", "Ana Lee"],
      "one row per lineup player, no one added",
    );
    const drawn = await site.evaluate<number>(`document.querySelectorAll(${js(`${SHEET} :is(.band-status-route, .band-status-bars, .band-status-in-time, .band-status-heard, .band-status-amber, .band-status-grey)`)}).length`);
    assert.equal(drawn, 0, "no route, bars, In time, Heard, amber or grey");
    const text = await site.evaluate<string>(`document.querySelector(${js(SHEET)}).textContent`);
    assert.ok(!/Heard|In time|Out of sync|Not joined|Just you so far/.test(text), text);
    assert.ok(!(await site.evaluate<boolean>(`document.querySelector(${js(DOOR)}).classList.contains("band-status-door-amber")`)), "door is not amber with no feed");
    await close();
  });

  await test("F5 a feed arriving under the open panel draws route words, bars, ratings and amber for out of sync", async () => {
    await mountNoFeed(ids.terry, true);
    await tap();
    await until(`!!document.querySelector(${js(SHEET)})`, "the panel with no feed");
    const pair = statuses.filter((s) => s.id === ids.sam || s.id === ids.dana);
    await site.evaluate(`window.__statuses = ${js(pair)}; window.__render(${js({ players: lineupFor(ids.terry), admin: true, live: { leader: ids.mike } })}); true`);
    await until(`!!${row("Sam Rivera")}?.querySelector(".band-status-route")`, "Sam's live route");
    assert.equal(await isOpen(), true, "the panel stays open as the feed arrives");
    const read = (name: string) =>
      site.evaluate<{ route: string; bars: string; amber: boolean; heard: string }>(
        `(() => { const el = ${row(name)}; return { route: el.querySelector(".band-status-route")?.textContent.trim() ?? "", bars: el.querySelector(".band-status-bars")?.textContent.trim() ?? "", amber: el.classList.contains("band-status-amber"), heard: el.querySelector(".band-status-heard")?.textContent.trim() ?? "" }; })()`,
      );
    assert.deepEqual(await read("Sam Rivera"), { route: `${ROUTE_WORDS.wifi} · Best`, bars: "■■■■", amber: false, heard: "Heard 2 s ago" }, "Sam, in sync");
    assert.deepEqual(await read("Dana Drums"), { route: `${ROUTE_WORDS.wifi} · Not steady`, bars: "Out of sync", amber: true, heard: "Heard 4 s ago" }, "Dana, out of sync");
    assert.deepEqual(await site.evaluate<string[]>(`[...document.querySelectorAll(${js(`${SHEET} .band-status-amber .band-status-name`)})].map((el) => el.textContent.trim())`), ["Dana Drums"], "Dana is the only amber row");
    assert.equal(await site.evaluate<number>(`document.querySelectorAll(${js(`${SHEET} .band-status-line`)}).length`), 0, "the waiting line is gone once players are heard");
    assert.ok(await site.evaluate<boolean>(`document.querySelector(${js(DOOR)}).classList.contains("band-status-door-amber")`), "the door shows the amber mark");
    await close();
  });

  await test("a player with one bar fits at 360, 390, 768, 1024 and 1280 px, light and dark, and is not amber", async () => {
    const oneBar = [status(ids.sam, { spreadMs: 30, heardAt: NOW - 2_000 }), ...statuses.filter((s) => s.id !== ids.sam)];
    for (const width of [360, 390, 768, 1024, 1280]) {
      await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 });
      for (const theme of ["day", "stage"]) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}; true`);
        await mount(ids.terry, asAdmin, oneBar);
        await tap();
        await until(`!!document.querySelector(${js(SHEET)})`, `the panel at ${width} px`);
        const seen = await site.evaluate<{ text: string; amber: boolean; outside: string[]; faint: boolean }>(`(() => {
          const el = ${row("Sam Rivera")};
          const sheet = document.querySelector(${js(SHEET)}).getBoundingClientRect();
          const parts = [...document.querySelectorAll(${js(`${SHEET} .band-status-row, ${SHEET} .band-status-row *`)})];
          const outside = parts.filter((part) => { const r = part.getBoundingClientRect(); return r.width > 0 && (r.left < Math.max(0, sheet.left) - 0.5 || r.right > Math.min(innerWidth, sheet.right) + 0.5); }).map((part) => part.className || part.tagName);
          const box = el.querySelector(".band-status-bars-boxes");
          return { text: el.querySelector(".band-status-bars").textContent.trim(), amber: el.classList.contains("band-status-amber"), outside, faint: getComputedStyle(box).color === getComputedStyle(document.querySelector(${js(SHEET)})).backgroundColor };
        })()`);
        assert.deepEqual(seen, { text: "■□□□", amber: false, outside: [], faint: false }, `${width} px, ${theme}`);
        await close();
      }
    }
  });
} finally {
  await site.close();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("check:band-status passed");
