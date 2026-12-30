import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import type { BandView } from "../src/bands-model.ts";
import type { ChatMessage } from "../src/chat-model.ts";
import type { GigDraft, GigPlan, GigView } from "../src/gig-plan-model.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { todayPlus } from "./gig-dates.ts";

/**
 * gig-past-dates (VET4 V4-14, V4-21). One case per pass condition, named by it.
 *
 * - Server (`gigRoom.plan` after the existing-gig `made` return, via exported past-day helper): refuses a new gig dated
 *   before the UTC day of `now - 12 h` with `gig-date-past` (400). That bound day, today and tomorrow plan. A phone at
 *   8 PM ET (01:00 UTC next day) can still plan for its own today. Repeat POST of an existing gig id whose date has
 *   passed still returns that gig, and changing the lineup of an existing past gig still saves. `dateIn` is untouched.
 * - Form (`GigPlanForm`): `draftProblem` is untouched; past days before `today` keep Send to band disabled and show
 *   "Pick today or a later day." under the Date field (on one line at 360..1280 px, light and dark). Today sends.
 *   `BAND_MESSAGES["gig-date-past"]` maps to "Pick today or a later day.".
 * - Year (`gigLine`): optional `now` appends `, YYYY` when the gig's date is outside `now`'s year ("Gig · Fri Jan 8, 2027");
 *   same year or omitted `now` shows no year. Phone cards and gig view pass `now`; Worker chat text does not.
 * - V4-21 ("live reset"): after the leader starts a gig, a refresh, or a session end mid-gig followed by signing back in,
 *   never shows "Hold to start the gig" and comes back to leading.
 * - V4-7 ("zero songs"): a gig planned from a 3-song setlist says 3 songs on the next-gig card, the Gigs tab and the gig
 *   view, before and after a refresh, and never "0 songs".
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const PAST_WORDS = "Pick today or a later day.";
const OLD_PASSED_WORDS = "That day has passed.";

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Days on the calendar, independent of any time zone. */
const addDays = (day: string, n: number) => {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10);
};
/** Independent rule: UTC day of `now - 12 h`. */
const boundDayAt = (now: number) => new Date(now - 12 * 3_600_000).toISOString().slice(0, 10);
/** Phone's calendar day at UTC instant `now` with offset `hours` from UTC. */
const phoneDayAt = (now: number, hours: number) => new Date(now + hours * 3_600_000).toISOString().slice(0, 10);

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Minimal SqlStorage adapter backed by node:sqlite for direct gigRoom tests with fixed clocks. */
function memorySql() {
  const db = new DatabaseSync(":memory:");
  return {
    exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]) {
      const stmt = db.prepare(query);
      const upper = query.trimStart().toUpperCase();
      if (upper.startsWith("SELECT") || upper.startsWith("PRAGMA")) {
        const rows = stmt.all(...(bindings as never[])) as T[];
        return { toArray: () => rows, one: () => rows[0] };
      }
      stmt.run(...(bindings as never[]));
      return { toArray: () => [] as T[], one: () => undefined as unknown as T };
    },
  };
}

// ---- pure & direct room part ----------------------------------------------------------------------------------------

type Mod = typeof import("../src/gig-plan-model.ts") &
  typeof import("../src/gig-plan.tsx") &
  typeof import("../src/bands-model.ts") & {
    gigRoom: typeof import("../worker/room-gig.ts")["gigRoom"];
    createGigTables: typeof import("../worker/room-gig.ts")["createGigTables"];
    dateIn: (value: unknown, now?: number) => string;
    requireNotPastDate?: (date: string, now?: number) => void;
    earliestGigDate?: (now?: number) => string;
    createMemberTables: typeof import("../worker/room-members.ts")["createMemberTables"];
    createChatTables: typeof import("../worker/room-chat.ts")["createChatTables"];
    createLibraryTables: typeof import("../worker/room-library.ts")["createLibraryTables"];
    bandRoom: typeof import("../worker/room-members.ts")["bandRoom"];
    renderToStaticMarkup: (el: unknown) => string;
    createElement: (c: unknown, p: unknown) => unknown;
  };

const bundled = await build({
  stdin: {
    contents: [
      'export * from "./src/gig-plan-model.ts";',
      'export * from "./src/gig-plan.tsx";',
      'export * from "./src/bands-model.ts";',
      'export * from "./worker/room-gig.ts";',
      'export { createMemberTables, bandRoom } from "./worker/room-members.ts";',
      'export { createChatTables } from "./worker/room-chat.ts";',
      'export { createLibraryTables } from "./worker/room-library.ts";',
      'export { renderToStaticMarkup } from "react-dom/server";',
      'export { createElement } from "react";',
    ].join(" "),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  logLevel: "silent",
  external: ["cloudflare:*"],
  loader: { ".css": "empty" },
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
const modFile = join(mkdtempSync(join(tmpdir(), "check-gig-past-dates-")), "m.mjs");
writeFileSync(modFile, bundled.outputFiles[0].text);
const m = (await import(pathToFileURL(modFile).href)) as Mod;
const h = m.createElement;

const bandView: BandView = {
  bandId: "b1",
  name: "The Blue Notes",
  role: "admin",
  scrollWithLeader: false,
  members: [
    { userId: "u-terry", name: "Terry Bass", role: "admin" },
    { userId: "u-mike", name: "Mike Keys", role: "member" },
  ],
};
const noop = () => {};
const readyDraft = (date: string): GigDraft => ({ ...m.newDraft(["u-terry", "u-mike"], "u-terry"), name: "Friday", date });
const formHtml = (date: string, today: string) =>
  m.renderToStaticMarkup(
    h(m.GigPlanForm, {
      band: bandView,
      me: "u-terry",
      setlistName: "Friday set",
      start: readyDraft(date),
      busy: false,
      failure: null,
      onDraft: noop,
      onSend: noop,
      onCancel: noop,
      today,
    }),
  );
const sendOff = (html: string) => /<button type="submit"[^>]*disabled/.test(html);
const newGigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;

/** Fresh in-memory band room with Terry (admin) and Mike (member), plus one setlist. */
function makeRoom(now: number) {
  const sql = memorySql();
  m.createMemberTables(sql as any);
  m.createChatTables(sql as any);
  m.createLibraryTables(sql as any);
  m.createGigTables(sql as any);
  const store = { sql: sql as any, bandId: "band_mem" };
  m.bandRoom.create(store, { userId: "u-terry", name: "Terry Bass" }, "The Blue Notes", now);
  sql.exec(
    `INSERT INTO members (user_id, display_name, role, state, joined_at, changed_at) VALUES (?, ?, 'member', 'active', ?, ?)`,
    "u-mike",
    "Mike Keys",
    now,
    now,
  );
  sql.exec(
    `INSERT INTO band_songs (song_id, share_id, song, print, shared_by, local_id, shared_at, updated_by, updated_at, rev, sent_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, 1, NULL)`,
    "song_1",
    "band_mem/song_1",
    "{title: Autumn Leaves}\n{artist: Standard}\n{key: G}\n[G]Leaves",
    "p1",
    "u-terry",
    now,
    "u-terry",
    now,
  );
  sql.exec(
    `INSERT INTO band_setlists (setlist_id, share_id, name, song_ids, tags, shared_by, local_id, shared_at, updated_by, updated_at, rev) VALUES (?, ?, ?, ?, '[]', ?, NULL, ?, ?, ?, 1)`,
    "set_1",
    "band_mem/set_1",
    "Friday set",
    JSON.stringify(["song_1"]),
    "u-terry",
    now,
    "u-terry",
    now,
  );
  const planner = { userId: "u-terry", name: "Terry Bass" };
  const plan = (date: string, at: number, gigId = newGigId()) =>
    m.gigRoom.plan(
      store,
      planner,
      {
        gigId,
        setlistId: "set_1",
        name: `Gig ${date}`,
        date,
        lineup: ["u-terry", "u-mike"],
        leader: "u-terry",
        backup: null,
        route: "auto",
        kind: "gig",
        startTime: null,
        callTime: null,
        venue: null,
        address: null,
        notes: null,
      },
      at,
    );
  const planReason = (date: string, at: number, gigId = newGigId()) => {
    try {
      plan(date, at, gigId);
      return null;
    } catch (error) {
      return { reason: (error as { reason?: string }).reason ?? String(error), status: (error as { status?: number }).status ?? null };
    }
  };
  return { store, plan, planReason };
}

await check('"before bound refused" (direct room): day before UTC day of now - 12 h is 400 gig-date-past; bound day and tomorrow plan', () => {
  assert.equal(typeof m.requireNotPastDate, "function", "worker/room-gig.ts exports requireNotPastDate");
  const now = Date.parse("2026-12-20T15:00:00Z"); // now - 12h = 2026-12-20T03:00:00Z -> bound 2026-12-20
  const bound = boundDayAt(now);
  assert.equal(bound, "2026-12-20");
  const room = makeRoom(now);
  assert.deepEqual(room.planReason(addDays(bound, -1), now), { reason: "gig-date-past", status: 400 }, "day before bound refused");
  assert.equal(room.planReason(bound, now), null, "bound day accepted");
  assert.equal(room.planReason(addDays(bound, 1), now), null, "tomorrow accepted");
  // dateIn stays untouched: still accepts past dates inside 2000..today+2y
  assert.equal(m.dateIn("2026-11-20", now), "2026-11-20", "dateIn untouched");
  // BAND_MESSAGES maps gig-date-past so phone never shows a raw error key
  assert.equal(m.BAND_MESSAGES["gig-date-past"], PAST_WORDS, "BAND_MESSAGES maps gig-date-past");
});

await check('"ET evening today": fixed clock 8 PM ET (01:00 UTC next day) accepts ET today and refuses ET yesterday', () => {
  // 2026-12-19 20:00 EST (UTC-5) === 2026-12-20T01:00:00Z
  const now = Date.parse("2026-12-20T01:00:00Z");
  const etToday = phoneDayAt(now, -5);
  assert.equal(etToday, "2026-12-19");
  const room = makeRoom(now);
  assert.equal(room.planReason(etToday, now), null, "ET phone's today accepted at 8 PM ET (01:00 UTC next day)");
  assert.deepEqual(room.planReason(addDays(etToday, -1), now), { reason: "gig-date-past", status: 400 }, "ET yesterday refused");
});

await check('"timing bounds": lower-bound edge in UTC-12, UTC and UTC+14, year rollover and leap day', () => {
  const cases: { label: string; iso: string; wantBound: string }[] = [
    { label: "UTC-12 last second of Dec 19", iso: "2026-12-20T11:59:59Z", wantBound: "2026-12-19" },
    { label: "UTC-12 midnight Dec 20", iso: "2026-12-20T12:00:00Z", wantBound: "2026-12-20" },
    { label: "UTC midnight Jan 1 2027", iso: "2027-01-01T00:00:00Z", wantBound: "2026-12-31" },
    { label: "UTC+14 midnight Jan 1 2027 (Dec 31 10:00 UTC)", iso: "2026-12-31T10:00:00Z", wantBound: "2026-12-30" },
    { label: "UTC noon Jan 1 2027", iso: "2027-01-01T12:00:00Z", wantBound: "2027-01-01" },
    { label: "Leap day UTC-12 end of Feb 29 2028", iso: "2028-03-01T11:59:59Z", wantBound: "2028-02-29" },
    { label: "Leap day UTC-12 midnight Mar 1 2028", iso: "2028-03-01T12:00:00Z", wantBound: "2028-03-01" },
  ];
  for (const { label, iso, wantBound } of cases) {
    const now = Date.parse(iso);
    const room = makeRoom(now);
    assert.equal(boundDayAt(now), wantBound, `${label}: independent bound`);
    assert.deepEqual(room.planReason(addDays(wantBound, -1), now), { reason: "gig-date-past", status: 400 }, `${label}: day before bound refused`);
    assert.equal(room.planReason(wantBound, now), null, `${label}: bound day accepted`);
    for (const offset of [-12, 0, 14]) {
      const today = phoneDayAt(now, offset);
      assert.equal(room.planReason(today, now), null, `${label}: phone UTC${offset >= 0 ? "+" : ""}${offset} today (${today}) accepted`);
    }
  }
});

await check('"repeat POST and past gig lineup": repeat POST of existing past gig returns it; lineup change saves', () => {
  const day1 = Date.parse("2026-12-10T12:00:00Z");
  const day2 = Date.parse("2026-12-20T12:00:00Z");
  const room = makeRoom(day1);
  const id = newGigId();
  const first = room.plan("2026-12-10", day1, id);
  assert.equal(first.view.gig.date, "2026-12-10");
  // Ten days later, 2026-12-10 is well before the lower bound (2026-12-20)
  assert.deepEqual(room.planReason("2026-12-10", day2), { reason: "gig-date-past", status: 400 }, "a brand-new gig on 2026-12-10 is refused");
  const retry = room.plan("2026-12-10", day2, id);
  assert.equal(retry.view.gig.gigId, id, "repeat POST of existing past gig still returns it");
  assert.equal(retry.view.gig.date, "2026-12-10");
  // Changing the lineup of the existing past gig still saves
  const changed = m.gigRoom.setLineup(room.store, "u-terry", id, ["u-terry"]);
  assert.deepEqual(changed.gig.lineup, ["u-terry"], "lineup change on past gig saved");
});

await check('"500 loop": seeded loop of 500 random dates against UTC-12..UTC+14 lower-bound rule', () => {
  assert.equal(typeof m.requireNotPastDate, "function", "requireNotPastDate exported");
  const seed = Number(process.env.SEED ?? Math.floor(Math.random() * 2 ** 31));
  const next = random(seed);
  const pick = <T>(items: T[]) => items[Math.floor(next() * items.length)];
  const ANCHORS = ["2026-12-19", "2026-12-31", "2027-01-01", "2028-02-28", "2028-02-29", "2028-03-01", "2029-06-15"];
  const stats = { accepted: 0, refused: 0, phoneTodayAccepted: 0 };
  for (let i = 0; i < 500; i += 1) {
    const anchor = pick(ANCHORS);
    const msInDay = Math.floor(next() * 86_400_000);
    const now = Date.parse(`${anchor}T00:00:00Z`) + msInDay;
    const offset = Math.floor(next() * 27) - 12; // -12 .. +14
    const phoneToday = phoneDayAt(now, offset);
    const bound = boundDayAt(now);
    const roll = next();
    const date = roll < 0.25 ? phoneToday : roll < 0.5 ? bound : roll < 0.75 ? addDays(bound, -1) : addDays(bound, Math.floor(next() * 21) - 10);
    let reason: string | null = null;
    try {
      m.requireNotPastDate!(date, now);
    } catch (error) {
      reason = (error as { reason?: string }).reason ?? String(error);
    }
    const expectRefused = date < bound;
    assert.equal(
      reason,
      expectRefused ? "gig-date-past" : null,
      `seed ${seed} case ${i}: now=${new Date(now).toISOString()} bound=${bound} date=${date} offset=${offset}`,
    );
    if (date === phoneToday) {
      assert.equal(reason, null, `seed ${seed} case ${i}: phone today ${phoneToday} must never be refused`);
      stats.phoneTodayAccepted += 1;
    }
    if (expectRefused) stats.refused += 1;
    else stats.accepted += 1;
  }
  console.log(`     500 loop seed ${seed} (SEED=${seed} reruns it): ${js(stats)}`);
  assert.ok(stats.accepted > 100 && stats.refused > 100 && stats.phoneTodayAccepted > 50, `loop covered all paths (${js(stats)})`);
});

await check('"year": gigLine shows year outside now\'s year, omits in same year and when now is omitted', () => {
  const now2026 = new Date(2026, 11, 19, 12, 0, 0);
  assert.equal(m.gigLine({ date: "2027-01-08" } as GigPlan, now2026), "Gig · Fri Jan 8, 2027", "next year shows year");
  assert.equal(m.gigLine({ date: "2025-12-19" } as GigPlan, now2026), "Gig · Fri Dec 19, 2025", "past year shows year");
  assert.equal(m.gigLine({ date: "2026-12-19" } as GigPlan, now2026), "Gig · Sat Dec 19", "same year shows no year");
  assert.equal(m.gigLine({ date: "2027-01-08" } as GigPlan), "Gig · Fri Jan 8", "without now: byte-identical, no year");
  assert.equal(
    m.gigLine({ date: "2027-01-08", kind: "rehearsal", startTime: "19:00", callTime: "18:15", venue: "Elks Lodge" } as GigPlan, now2026),
    "Rehearsal · Fri Jan 8, 2027 · 7:00 PM (call 6:15) · Elks Lodge",
    "full rehearsal line with year",
  );
});

await check('"form" (pure): past day disables Send to band and shows new note; today enables Send; draftProblem untouched', () => {
  assert.equal(m.PASSED_DAY, PAST_WORDS, "PASSED_DAY updated");
  // draftProblem untouched: still returns null for past day >= 2000-01-01
  assert.equal(m.draftProblem(readyDraft("2026-12-18"), "2026-12-19"), null, "draftProblem untouched");
  const pastHtml = formHtml("2026-12-18", "2026-12-19");
  assert.ok(pastHtml.includes(PAST_WORDS), "past day shows Pick today or a later day.");
  assert.ok(!pastHtml.includes(OLD_PASSED_WORDS), "does not show old words");
  assert.ok(sendOff(pastHtml), "past day keeps Send to band disabled");
  const todayHtml = formHtml("2026-12-19", "2026-12-19");
  assert.ok(!todayHtml.includes(PAST_WORDS), "today shows no past-day note");
  assert.ok(!sendOff(todayHtml), "today enables Send to band");
});

// ---- browser & Worker part ------------------------------------------------------------------------------------------

type Reply = { status: number; body: Record<string, any> };
const seedData = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as { songs: (SongContent & { id: number })[] };
const content = ({ id: _id, ...song }: SongContent & { id: number }): SongContent => song;
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"];
if (shots) mkdirSync(shots, { recursive: true });

let apiBase = "";
const site = await openSite(root, "check-gig-past-dates", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      window.__strips = [];
      setInterval(() => {
        const el = document.querySelector(".gig-strip");
        const snap = el ? (el.dataset.strip + " | " + el.textContent.trim()) : null;
        if (window.__strips.at(-1) !== snap) window.__strips.push(snap);
      }, 15);
    })();`,
  });

  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const page = (bandId: string, view = "band") => `document.querySelector(${js(`.band-page[data-band="${bandId}"][data-view="${view}"]`)})`;
  const onPage = (bandId: string, view = "band") =>
    app.until(`!!${page(bandId, view)} && !${page(bandId, view)}.textContent.includes("Loading")`, `the ${view} screen of ${bandId}`, 15000);
  const plan = (bandId: string) => page(bandId, "plan");
  const openPlan = async (bandId: string, setlistId: string) => {
    await site.evaluate(`location.hash = "#/bands"`);
    await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}/plan/${newGigId()}?setlist=${setlistId}`)}`);
    await onPage(bandId, "plan");
    const startOver = `[...(${plan(bandId)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Start over")`;
    await app.until(`!!${plan(bandId)}?.querySelector("form") || !!${startOver}`, "Plan gig form or draft offer");
    if (await site.evaluate<boolean>(`!!${startOver}`)) await site.evaluate(`${startOver}.click()`);
    await app.until(`!!${plan(bandId)}?.querySelector("form")`, "Plan gig form");
  };
  const setField = async (bandId: string, label: string, value: string) => {
    const ok = await site.evaluate<boolean>(
      `(() => { const field = [...(${plan(bandId)}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === ${js(label)})?.control; if (!field) return false; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, ${js(value)}); field.dispatchEvent(new Event("input", { bubbles: true })); field.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`,
    );
    assert.ok(ok, `set ${label}`);
    await sleep(200);
  };
  const sendButton = (bandId: string) =>
    `[...(${plan(bandId)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Send to band")`;

  const sweep = async (label: string, target: string, requireOneLine = false) => {
    for (const width of WIDTHS) {
      await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 2, mobile: width < 1000 });
      for (const theme of THEMES) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await sleep(150);
        const box = await site.evaluate<{
          left: number;
          right: number;
          line: number;
          shown: boolean;
          page: number;
          color: string;
          back: string;
        } | null>(`(() => {
          const el = ${target};
          if (!el) return null;
          el.scrollIntoView({ block: "center" });
          const r = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const range = document.createRange();
          range.selectNodeContents(el);
          const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
          return { left: r.left, right: r.right, line: lines, shown: r.width > 0 && r.height > 0, page: document.documentElement.scrollWidth, color: style.color, back: getComputedStyle(document.body).backgroundColor };
        })()`);
        assert.ok(box, `${label} at ${width} px ${theme}: on screen`);
        assert.ok(box.shown && box.left >= 0 && box.right <= width + 0.5, `${label} at ${width} px ${theme}: inside page (${js(box)})`);
        assert.ok(box.page <= width, `${label} at ${width} px ${theme}: no sideways scroll (${box.page} > ${width})`);
        if (requireOneLine) assert.equal(box.line, 1, `${label} at ${width} px ${theme}: one line (${js(box)})`);
        assert.notEqual(box.color, box.back, `${label} at ${width} px ${theme}: visible contrast`);
        await app.shot(shots && `${shots}/${label}-${width}-${theme}.png`);
      }
    }
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await site.evaluate(`document.documentElement.dataset.theme = "stage"`);
  };

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await site.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
  if (!(await site.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await site.send("Page.reload");
  await app.until("!!navigator.serviceWorker?.controller", "service worker control", 60000);
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "sign-in wall");
  await app.signUp("Sam Rivera");

  const blue = (await appCalls("/api/bands/create", { name: "The Blue Notes" })).body.bandId as string;
  const songIds: string[] = [];
  for (const song of seedData.songs.slice(0, 3).map(content))
    songIds.push((await appCalls("/api/bands/library/share-song", { bandId: blue, song, choice: "public", localId: null })).body.songId as string);
  const friday = (await appCalls("/api/bands/library/share-setlist", { bandId: blue, name: "Friday set", songIds, tags: [], choice: "public", localId: null })).body
    .setlistId as string;

  await check('"before bound refused": Worker POST /api/bands/gig/plan refuses day before bound with 400 gig-date-past and accepts bound + tomorrow', async () => {
    const now = Date.now();
    const bound = boundDayAt(now);
    const before = addDays(bound, -1);
    const tomorrow = addDays(bound, 1);
    const refused = await appCalls("/api/bands/gig/plan", { bandId: blue, setlistId: friday, gigId: newGigId(), name: "Yesterday Gig", date: before });
    assert.deepEqual([refused.status, refused.body.error], [400, "gig-date-past"], `before bound (${before}) refused`);
    const onBound = await appCalls("/api/bands/gig/plan", { bandId: blue, setlistId: friday, gigId: newGigId(), name: "Bound Gig", date: bound });
    assert.equal(onBound.status, 200, `bound day (${bound}) accepted: ${js(onBound.body)}`);
    const nextDay = await appCalls("/api/bands/gig/plan", { bandId: blue, setlistId: friday, gigId: newGigId(), name: "Tomorrow Gig", date: tomorrow });
    assert.equal(nextDay.status, 200, `tomorrow (${tomorrow}) accepted: ${js(nextDay.body)}`);
  });

  await check('"form": past day disables Send and shows one-line note at 360/390/768/1024/1280 px light and dark; today sends', async () => {
    await openPlan(blue, friday);
    const phoneToday = await site.evaluate<string>(
      `(() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })()`,
    );
    const phoneYesterday = addDays(phoneToday, -1);
    await setField(blue, "Gig name", "Past Check Gig");
    await setField(blue, "Date", phoneYesterday);
    const note = `[...(${plan(blue)}?.querySelectorAll("p") ?? [])].find((p) => p.textContent.trim() === ${js(PAST_WORDS)})`;
    await app.until(`!!${note}`, "Pick today or a later day. note");
    assert.equal(await site.evaluate<boolean>(`!!${sendButton(blue)}?.disabled`), true, "Send to band is disabled");
    await sweep("past-form-note", note, true);
    await setField(blue, "Date", phoneToday);
    await app.until(`!${note}`, "note clears for today");
    assert.equal(await site.evaluate<boolean>(`!!${sendButton(blue)}?.disabled`), false, "Send to band enabled for today");
    await app.click("Send to band", plan(blue));
    await app.until(`(document.querySelector(".bands-notice")?.textContent ?? "").includes("Sent Past Check Gig to the band.")`, "Sent Past Check Gig", 15000);
  });

  await check('"year" in app: next-year gig shows year on gig card and gig view at five widths, not in Worker chat text', async () => {
    const nextYear = new Date().getFullYear() + 1;
    const nextYearDate = `${nextYear}-01-08`;
    const thisYearDate = todayPlus(0);
    const nextId = newGigId();
    const thisId = newGigId();
    assert.equal((await appCalls("/api/bands/gig/plan", { bandId: blue, setlistId: friday, gigId: nextId, name: "Next Year Show", date: nextYearDate })).status, 200);
    assert.equal((await appCalls("/api/bands/gig/plan", { bandId: blue, setlistId: friday, gigId: thisId, name: "This Year Show", date: thisYearDate })).status, 200);

    // Worker chat text stays without year
    const chat = (await appCalls("/api/chat/open", { roomId: blue })).body.messages as ChatMessage[];
    const nextCardMsg = chat.find((msg) => msg.kind === "gig" && msg.ref === nextId);
    assert.ok(nextCardMsg && !nextCardMsg.text.includes(String(nextYear)), `Worker chat text omits year (${js(nextCardMsg?.text)})`);

    // GigCard in Gigs shows year for nextYearDate, no year for thisYearDate
    await site.evaluate(`location.hash = "#/bands"`);
    await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
    await site.evaluate(`location.hash = ${js(`#/band/${blue}?s=gigs`)}`);
    await onPage(blue);
    const nextCardLine = `${page(blue)}?.querySelector(${js(`[data-gig="${nextId}"] h3 small`)})`;
    const thisCardLine = `${page(blue)}?.querySelector(${js(`[data-gig="${thisId}"] h3 small`)})`;
    await app.until(`!!${nextCardLine} && !!${thisCardLine}`, "both gig cards");
    const nextLineText = await site.evaluate<string>(`${nextCardLine}.textContent.trim()`);
    const thisLineText = await site.evaluate<string>(`${thisCardLine}.textContent.trim()`);
    assert.ok(nextLineText.includes(String(nextYear)), `next-year GigCard shows ${nextYear} (${nextLineText})`);
    assert.ok(!thisLineText.includes(String(new Date().getFullYear())), `this-year GigCard omits year (${thisLineText})`);
    await sweep("gig-card-year", nextCardLine);

    // GigViewScreen shows year for nextYearDate
    await site.evaluate(`location.hash = ${js(`#/gig/${blue}/${nextId}`)}`);
    const viewLine = `document.querySelector(${js(`.gig-view[data-gig="${nextId}"] .gig-line`)})`;
    await app.until(`!!${viewLine} && ${viewLine}.textContent.includes(${js(String(nextYear))})`, "gig view line with year", 15000);
    await sweep("gig-view-year", viewLine);
  });

  const liveId = newGigId();
  const strip = (state: string) => `document.querySelector(".gig-strip")?.dataset.strip === ${js(state)}`;
  const reload = async (label: string) => {
    await site.evaluate("window.__beforeReload = true; location.reload()");
    await app.until("!window.__beforeReload && document.readyState === 'complete'", label, 15000);
  };
  /** What the strip showed since this page loaded, if it ever offered "Hold to start the gig"; null when it never did. */
  const heldFlash = async (label: string) => {
    const seen = await site.evaluate<(string | null)[]>("window.__strips");
    return seen.some((s) => s?.includes("Hold to start the gig")) ? `Hold to start flashed ${label}: ${js(seen)}` : null;
  };

  await check('"live reset" (V4-21): live gig does not reset to Hold to start after refresh', async () => {
    assert.equal((await appCalls("/api/bands/gig/plan", { bandId: blue, setlistId: friday, gigId: liveId, name: "Live Persist Gig", date: todayPlus(0) })).status, 200);
    await site.evaluate(`location.hash = ${js(`#/gig/${blue}/${liveId}`)}`);
    await app.until(`[...document.querySelectorAll(".gig-view button")].some((b) => b.textContent.trim() === "Get ready")`, "Get ready", 15000);
    await app.click("Get ready", `document.querySelector(".gig-view")`);
    await app.until(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Hold to start the gig")`, "Hold to start", 15000);
    await site.evaluate(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Hold to start the gig").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))`);
    await sleep(700);
    await site.evaluate(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Hold to start the gig")?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }))`);
    await app.until(`!!document.querySelector(".gig-question")`, "click question", 10000);
    await app.click("Click out loud", `document.querySelector(".gig-question")`);
    await app.until(strip("leading"), "leading strip", 15000);
    await sleep(500);

    await reload("reloaded mid-gig");
    await app.until(strip("leading"), "back to leading after refresh", 15000);
    assert.equal(await heldFlash("on refresh"), null);
  });

  await check('"live reset" (V4-21): session ends (401) mid-gig, the leader signs back in, and the strip never shows Hold to start', async () => {
    await app.until(strip("leading"), "leading before the session ends", 15000);
    const cookies = (await site.send("Network.getCookies", { urls: [origin] })).cookies as { name: string; value: string; domain: string; path: string; secure: boolean; httpOnly: boolean }[];
    const samCookie = cookies.find((c) => c.name === "mls_session");
    assert.ok(samCookie, "the leader's session cookie is there to end");
    await site.send("Network.deleteCookies", { name: "mls_session", url: origin });
    let whileEnded: string | null = null;
    try {
      await reload("reloaded after 401");
      await app.until(`localStorage.getItem("leadSheetsSessionEnded") !== null && location.hash.startsWith(${js(`#/gig/${blue}/${liveId}`)})`, "session ended with the gig still on screen", 15000);
      await sleep(1500);
      whileEnded = await heldFlash("while the session was ended");
    } finally {
      await site.send("Network.setCookie", {
        name: samCookie.name,
        value: samCookie.value,
        domain: samCookie.domain,
        path: samCookie.path,
        secure: samCookie.secure,
        httpOnly: samCookie.httpOnly,
        sameSite: "Lax",
      });
    }
    await reload("signed back in");
    await app.until(`${strip("leading")} && localStorage.getItem("leadSheetsSessionEnded") === null`, "signed back in and leading again", 15000);
    assert.deepEqual([whileEnded, await heldFlash("after signing back in")], [null, null]);
  });

  await check('"zero songs" (V4-7): a gig from a 3-song setlist says 3 songs on the next-gig card, the Gigs tab and the gig view, also after a refresh', async () => {
    // Re-pin (band-page-setlists): next-gig card lives in Gigs (?s=gigs).
    const zeroSongs = /(^|\D)0 songs/;
    await site.evaluate(`location.hash = ${js(`#/band/${blue}?s=gigs`)}`);
    await onPage(blue);
    const nextCard = `${page(blue)}?.querySelector(".next-gig[data-next-gig]")`;
    await app.until(`/^3 songs/.test([...(${nextCard}?.querySelectorAll("p") ?? [])].map((p) => p.textContent.trim()).find((t) => / songs? /.test(t)) ?? "")`, "next-gig card says 3 songs", 15000);
    assert.ok(!zeroSongs.test(await site.evaluate<string>(`${page(blue)}.textContent`)), "band page never says 0 songs");

    await site.evaluate(`location.hash = ${js(`#/band/${blue}?s=gigs`)}`);
    await onPage(blue);
    await app.until(`!!${page(blue)}?.querySelector(".gig-card")`, "gig cards on the Gigs tab");
    const cards = await site.evaluate<string[]>(`[...${page(blue)}.querySelectorAll(".gig-card")].map((card) => card.textContent)`);
    assert.ok(!cards.some((text) => zeroSongs.test(text)), `a Gigs tab card says 0 songs: ${js(cards)}`);

    const count = `document.querySelector(${js(`.gig-view[data-gig="${liveId}"] .gig-count`)})?.textContent.trim()`;
    await site.evaluate(`location.hash = ${js(`#/gig/${blue}/${liveId}`)}`);
    await app.until(`${count} === "3 songs on this phone"`, "gig view says 3 songs on this phone", 15000);
    await reload("gig view refreshed");
    await app.until(`${count} === "3 songs on this phone"`, "gig view says 3 songs on this phone after a refresh", 15000);
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "no page errors"));
} finally {
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`check:gig-past-dates: ${failed} failed`);
  process.exit(1);
}
console.log("check:gig-past-dates passed");
