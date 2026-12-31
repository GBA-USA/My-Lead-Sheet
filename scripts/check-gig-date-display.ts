import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import type { BandView } from "../src/bands-model.ts";
import type { GigDraft, GigPlan, GigStatus, GigView } from "../src/gig-plan-model.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { openBandSection } from "./nav-band.ts";

/**
 * gig-date-display (VET2 D9, D32). One case per pass condition, named by it. The clock is always injected: the pure part
 * passes `now` / `today`, and the browser part fixes the page's clock and time zone. Only the browser part's gig dates
 * planned straight to the API, and the page clock set ahead of them, follow the run day (the Worker keeps its real clock).
 *
 * - The Plan gig form's Date picker has `min` = this phone's day, and the form is `noValidate`, so a past day typed in
 *   still sends with Send to band. A day before today shows "That day has passed." under the field.
 * - `nextGig(gigs, today)`: a live gig, else the soonest planned gig dated today or later, else the latest planned one.
 *   The card marks a passed planned gig "Date passed" and keeps its buttons.
 * - `shownDate(date, now)` names the year only when it is not the year at `now`. `gigLine` is unchanged.
 * - The Plan gig screen with no band setlist says "No setlist in this band yet. Share a setlist first." only while Mine
 *   is empty; with Mine listed it does not say it. Go to Setlists stays either way (check:tab-retire taps it beside Mine).
 *
 * Set SHOTS to a folder to keep the screens (360, 390, 768, 1024, 1280 px, day and stage looks).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const js = (value: unknown) => JSON.stringify(value);
const PASSED_WORDS = "Pick today or a later day.";
const NO_BAND_SETLIST = "No setlist in this band yet. Share a setlist first.";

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

// ---- pure part ------------------------------------------------------------------------------------------------------

type Mod = typeof import("../src/gig-plan-model.ts") &
  typeof import("../src/next-gig-card.tsx") &
  typeof import("../src/gig-plan.tsx") & { renderToStaticMarkup: (el: unknown) => string; createElement: (c: unknown, p: unknown) => unknown };
const bundled = await build({
  stdin: {
    contents:
      'export * from "./src/gig-plan-model.ts"; export * from "./src/next-gig-card.tsx"; export * from "./src/gig-plan.tsx"; export { renderToStaticMarkup } from "react-dom/server"; export { createElement } from "react";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  logLevel: "silent",
  loader: { ".css": "empty" },
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
const modFile = join(mkdtempSync(join(tmpdir(), "check-gig-date-display-")), "m.mjs");
writeFileSync(modFile, bundled.outputFiles[0].text);
const m = (await import(pathToFileURL(modFile).href)) as Mod;
const h = m.createElement;

const band: BandView = {
  bandId: "b1",
  name: "The Blue Notes",
  role: "admin",
  scrollWithLeader: false,
  members: [
    { userId: "u-terry", name: "Terry Bass", role: "admin" },
    { userId: "u-mike", name: "Mike Keys", role: "member" },
  ],
};
const memberBand: BandView = { ...band, role: "member" };
const viewOf = (gigId: string, date: string, status: GigStatus = "planned"): GigView => ({
  gig: {
    gigId,
    bandId: "b1",
    setlistId: "s1",
    name: `Gig ${gigId}`,
    date,
    lineup: ["u-terry", "u-mike"],
    leader: "u-terry",
    backup: null,
    route: "auto",
    status,
  },
  packRev: 1,
  receipts: [],
  songIds: [],
  songCount: 0,
});
const noop = () => {};
const card = (gigs: GigView[], now: Date, viewer = band, me = "u-terry") =>
  m.renderToStaticMarkup(
    h(m.NextGigCard, { band: viewer, me, gigs, packs: {}, library: null, busy: false, onStart: noop, onOpen: noop, onPlan: noop, now }),
  );
const nextOn = (html: string) => /data-next-gig="([^"]+)"/.exec(html)?.[1] ?? null;
const titleOf = (html: string) => /<h3>(.*?)<\/h3>/.exec(html)?.[1] ?? "";
/** The card's own buttons, not the band status faces under it. */
const buttonsOf = (html: string) =>
  [...html.slice(0, html.indexOf("</section>")).matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]);
/** A local wall-clock moment in whatever time zone the process is in now. */
const local = (y: number, mo: number, d: number, hh = 12, mm = 0, ss = 0) => new Date(y, mo - 1, d, hh, mm, ss);

/** Days on the calendar, independent of any time zone. */
const addDays = (day: string, n: number) => {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10);
};

/** mulberry32: the same seed gives the same cases on any machine. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

await check("gigLine output is byte-identical for every existing pin (check-gig-plan-record.ts:76-79)", () => {
  const PLAN = {
    gigId: "gig_old",
    bandId: "band",
    setlistId: "set",
    name: "Thursday rehearsal",
    date: "2026-11-21",
    lineup: ["terry", "mike", "dana"],
    leader: "mike",
    backup: "dana",
    route: "band_wifi",
    status: "ended",
  } as GigPlan;
  const DETAILS = {
    kind: "rehearsal",
    startTime: "19:00",
    callTime: "18:15",
    venue: "Elks Lodge",
    address: "12 Main St, Springfield",
    notes: "Bring the DI box.",
  };
  const pins: [Partial<GigPlan>, string][] = [
    [{ ...PLAN, ...DETAILS } as GigPlan, "Rehearsal · Sat Nov 21 · 7:00 PM (call 6:15) · Elks Lodge"],
    [{ date: "2026-11-27" }, "Gig · Fri Nov 27"],
    [{ date: "2026-11-21", kind: "gig", startTime: "12:00", callTime: "11:30", venue: null }, "Gig · Sat Nov 21 · 12:00 PM (call 11:30 AM)"],
    [{ date: "2026-12-31", kind: "gig", startTime: "00:30", callTime: null, venue: "The Barn" }, "Gig · Thu Dec 31 · 12:30 AM · The Barn"],
    [{ date: "2026-11-21", kind: "rehearsal", startTime: null, callTime: "18:15", venue: null }, "Rehearsal · Sat Nov 21 · Call 6:15 PM"],
  ];
  for (const zone of ["Etc/GMT+12", "Etc/GMT-14", "America/New_York"]) {
    process.env.TZ = zone;
    for (const [plan, line] of pins) assert.equal(m.gigLine(plan as GigPlan), line, `${zone}: ${line}`);
  }
  delete process.env.TZ;
});

await check('"nextGig" loop: 500 seeded cases around today, year ends and leap day pick the right gig', () => {
  const ANCHORS = ["2026-12-31", "2027-01-01", "2028-02-28", "2028-02-29", "2028-03-01", "2026-12-13", "2029-12-31", "2030-06-15"];
  const STATUSES: GigStatus[] = ["planned", "planned", "planned", "ended", "live"];
  const base = Number(process.env.SEED ?? 20261213);
  for (let i = 0; i < 500; i += 1) {
    const seed = base + i;
    const next = random(seed);
    const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)];
    const today = addDays(pick(ANCHORS), Math.floor(next() * 5) - 2);
    const gigs = Array.from({ length: Math.floor(next() * 6) }, (_, n) =>
      viewOf(`g${n}`, addDays(today, Math.floor(next() * 11) - 5), next() < 0.1 ? "live" : pick(STATUSES.slice(0, 4))),
    );
    const live = gigs.find((item) => item.gig.status === "live");
    const planned = gigs.filter((item) => item.gig.status === "planned").map((item) => item.gig.date);
    const coming = planned.filter((date) => date >= today);
    const want = live ? live.gig.gigId : coming.length ? `planned ${coming.sort()[0]}` : planned.length ? `planned ${planned.sort().at(-1)}` : "none";
    const got = m.nextGig(gigs, today);
    const seen = got === undefined ? "none" : got.gig.status === "live" ? got.gig.gigId : `${got.gig.status} ${got.gig.date}`;
    assert.equal(
      seen,
      want,
      `seed ${seed} (SEED=${seed} reruns it first): today ${today}, gigs ${js(gigs.map((item) => [item.gig.gigId, item.gig.date, item.gig.status]))}`,
    );
  }
});

await check("a future gig shows as Next, and a passed one dated before it does not", () => {
  const now = local(2026, 12, 13);
  const html = card([viewOf("passed", "2026-12-12"), viewOf("soon", "2026-12-19")], now);
  assert.equal(nextOn(html), "soon", "the gig still ahead is Next");
  assert.ok(!html.includes("Date passed"), "and it is not marked Date passed");
  assert.equal(nextOn(card([viewOf("today", "2026-12-13"), viewOf("later", "2026-12-20")], now)), "today", "a gig dated today is still Next");
});

await check("only passed gigs: the latest shows with Date passed and today's buttons, no crash", () => {
  const now = local(2026, 12, 13);
  const gigs = [viewOf("older", "2026-11-20"), viewOf("latest", "2026-12-12"), viewOf("ended", "2026-12-12", "ended")];
  const admin = card(gigs, now);
  assert.equal(nextOn(admin), "latest", "the latest planned gig");
  assert.match(admin, />Date passed</, "marked Date passed");
  assert.deepEqual(buttonsOf(admin), ["Start gig", "Plan gig"], "the admin keeps Start gig and Plan gig");
  const member = card(gigs, now, memberBand, "u-mike");
  assert.equal(nextOn(member), "latest", "the same gig for a member");
  assert.deepEqual(buttonsOf(member), ["Open gig"], "a lineup member keeps Open gig");
  assert.match(card([viewOf("only", "2026-11-20")], now), /Date passed/, "one passed gig alone does not crash");
  const live = card([{ ...viewOf("on", "2026-12-01", "live") }], now);
  assert.ok(nextOn(live) === "on" && !live.includes("Date passed"), "a live gig is never marked Date passed");
});

await check("next year's date shows the year, this year's does not", () => {
  const now = local(2026, 12, 13);
  const year = (date: string) =>
    new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const plain = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  assert.equal(m.shownDate("2027-01-09", now), year("2027-01-09"), "Sat, Jan 9, 2027");
  assert.match(m.shownDate("2027-01-09", now), /2027/, "names 2027");
  assert.equal(m.shownDate("2026-12-19", now), plain("2026-12-19"), "this year: no year");
  assert.equal(m.shownDate("2025-12-19", now), year("2025-12-19"), "last year: the year");
  assert.match(titleOf(card([viewOf("jan", "2027-01-09")], now)), /2027/, "the next-gig card prints it");
});

await check("Dec 31 to Jan 1 rollover and the phone's time zone (UTC-12 and UTC+14) pick the right day", () => {
  const instant = new Date("2026-12-31T10:30:00Z");
  const gigs = [viewOf("eve", "2026-12-31"), viewOf("day", "2027-01-01")];
  const zones = [
    { zone: "Etc/GMT+12", offset: 720, today: "2026-12-30", next: "eve" },
    { zone: "Etc/GMT-14", offset: -840, today: "2027-01-01", next: "day" },
  ];
  try {
    for (const { zone, offset, today, next } of zones) {
      process.env.TZ = zone;
      assert.equal(instant.getTimezoneOffset(), offset, `${zone} took (the test's own time zone switch)`);
      assert.equal(m.todayOf(instant), today, `${zone}: ${instant.toISOString()} is ${today} on the phone`);
      const html = card(gigs, instant);
      assert.equal(nextOn(html), next, `${zone}: Next is ${next}`);
      assert.ok(!html.includes("Date passed"), `${zone}: not passed`);
      assert.ok(!/20\d\d/.test(titleOf(html)), `${zone}: the phone's own year, so no year (${titleOf(html)})`);
      // The last second of Dec 31 and the first of Jan 1, on this phone's own clock.
      assert.equal(m.todayOf(local(2026, 12, 31, 23, 59, 59)), "2026-12-31", `${zone}: 23:59:59 is still Dec 31`);
      assert.equal(m.todayOf(local(2027, 1, 1, 0, 0, 0)), "2027-01-01", `${zone}: midnight is Jan 1`);
      assert.equal(nextOn(card(gigs, local(2027, 1, 1, 0, 0, 0))), "day", `${zone}: at midnight Dec 31's gig has passed`);
      assert.match(titleOf(card([viewOf("eve", "2026-12-31")], local(2027, 1, 1, 0, 0, 0))), /2026/, `${zone}: on Jan 1, Dec 31's gig names 2026`);
      assert.equal(m.shownDate("2027-01-01", local(2026, 12, 31, 23, 59, 59)).includes("2027"), true, `${zone}: on Dec 31, a Jan 1 gig names 2027`);
    }
  } finally {
    delete process.env.TZ;
  }
});

const formHtml = (date: string, today: string) => {
  const start: GigDraft = { ...m.newDraft(["u-terry", "u-mike"], "u-terry"), name: "Friday", date };
  return m.renderToStaticMarkup(
    h(m.GigPlanForm, {
      band,
      me: "u-terry",
      setlistName: "Friday set",
      start,
      busy: false,
      failure: null,
      onDraft: noop,
      onSend: noop,
      onCancel: noop,
      today,
    }),
  );
};

await check('"picker min": the Date picker starts at the injected today and the form does not block a past day', () => {
  const html = formHtml("", "2027-01-01");
  const input = /<input[^>]*type="date"[^>]*>/.exec(html)?.[0] ?? "";
  assert.match(input, /min="2027-01-01"/, `the picker's min is today (${input})`);
  assert.match(/<form[^>]*>/.exec(html)?.[0] ?? "", /novalidate/i, "the form is noValidate, so the min is a hint only");
  assert.ok(!html.includes(PASSED_WORDS), "no passed-day note with no date");
});

await check("a day before today shows the passed-day note under the Date field; today and later do not", () => {
  const passed = formHtml("2026-12-31", "2027-01-01");
  assert.ok(passed.includes(PASSED_WORDS), "Dec 31 seen on Jan 1");
  assert.ok(
    passed.indexOf(PASSED_WORDS) > passed.indexOf('type="date"') && passed.indexOf(PASSED_WORDS) < passed.indexOf("Start time"),
    "right under the Date field",
  );
  assert.match(/<input[^>]*type="date"[^>]*>/.exec(passed)?.[0] ?? "", /aria-describedby="[^"]+"/, "the field points at the note");
  assert.ok(/<button type="submit"[^>]*disabled/.test(passed), "Send to band stays off");
  assert.ok(!formHtml("2027-01-01", "2027-01-01").includes(PASSED_WORDS), "today: no note");
  assert.ok(!formHtml("2027-03-01", "2027-01-01").includes(PASSED_WORDS), "later: no note");
});

// ---- browser part ---------------------------------------------------------------------------------------------------

type Reply = { status: number; body: Record<string, unknown> };
const seed = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as { songs: (SongContent & { id: number })[] };
const content = (song: SongContent & { id: number }): SongContent =>
  Object.fromEntries(Object.entries(song).filter(([key]) => key !== "id")) as SongContent;
const gigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
/**
 * The Low Tides' two passed gigs are planned straight to the API on the run day and the day after. The Worker
 * (gig-past-dates) refuses a new gig before the run day, and it keeps its own real clock, so these follow the run day.
 */
const RUN_DAY = new Date().toISOString().slice(0, 10);
const OLDER_DAY = RUN_DAY;
const LATEST_DAY = addDays(RUN_DAY, 1);
/** The page's clock is moved ahead of both, to Jan 1 of the next year, 10:30 UTC on Dec 31, which is Jan 1 00:30 in Kiritimati (UTC+14). */
const PAGE_YEAR = Number(LATEST_DAY.slice(0, 4)) + 1;
const PAGE_NOW = Date.parse(`${PAGE_YEAR - 1}-12-31T10:30:00Z`);
const PAGE_ZONE = "Pacific/Kiritimati";
const PAGE_TODAY = `${PAGE_YEAR}-01-01`;
const PAGE_EVE = addDays(PAGE_TODAY, -1);
const SOON_DAY = `${PAGE_YEAR}-01-09`;
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"];
if (shots) mkdirSync(shots, { recursive: true });

let apiBase = "";
/** Page errors from documents the check has since reloaded away from. */
const earlierErrors: string[] = [];
const site = await openSite(root, "check-gig-date-display", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
try {
  // A new player's phone, which holds no setlist of its own.
  const app = await appPage(site, { newPhone: true });
  await site.send("Emulation.setTimezoneOverride", { timezoneId: PAGE_ZONE });
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const Real = Date;
      const shift = ${PAGE_NOW} - Real.now();
      class Fixed extends Real {
        constructor(...args) { if (args.length === 0) super(Real.now() + shift); else super(...args); }
        static now() { return Real.now() + shift; }
      }
      globalThis.Date = Fixed;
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
  const nextCard = (bandId: string) => `${page(bandId)}?.querySelector(".next-gig")`;
  const textOf = (scope: string) => site.evaluate<string>(`${scope}?.textContent ?? ""`);
  const buttonsIn = (scope: string) =>
    site.evaluate<string[]>(
      `[...(${scope}?.querySelectorAll("button") ?? [])].filter((b) => b.getClientRects().length > 0).map((b) => b.textContent.trim())`,
    );
  const openBand = async (bandId: string) => {
    await site.evaluate(`location.hash = "#/bands"`);
    await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}`)}`);
    await onPage(bandId);
  };
  const openPlan = async (bandId: string, setlistId: string | null) => {
    await site.evaluate(`location.hash = "#/bands"`);
    await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}/plan/${gigId()}${setlistId ? `?setlist=${setlistId}` : ""}`)}`);
    await onPage(bandId, "plan");
  };
  const setField = async (bandId: string, label: string, value: string) => {
    const set = await site.evaluate<boolean>(
      `(() => { const field = [...(${plan(bandId)}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === ${js(label)})?.control; if (!field) return false; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, ${js(value)}); field.dispatchEvent(new Event("input", { bubbles: true })); field.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`,
    );
    assert.ok(set, `the ${label} field on the Plan gig screen`);
    await new Promise((done) => setTimeout(done, 250));
  };
  const dateField = (bandId: string) =>
    `[...(${plan(bandId)}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === "Date")?.control`;
  const gigsOf = async (bandId: string) => (await appCalls("/api/bands/gig/list", { bandId })).body.gigs as GigView[];
  /** Every width and look: the target is on screen, inside the page, and the page does not scroll sideways. */
  const sweep = async (label: string, target: string) => {
    for (const width of WIDTHS) {
      await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 2, mobile: width < 1000 });
      for (const theme of THEMES) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await new Promise((done) => setTimeout(done, 200));
        const box = await site.evaluate<{ left: number; right: number; shown: boolean; page: number; color: string; back: string } | null>(`(() => {
          const el = ${target};
          if (!el) return null;
          el.scrollIntoView({ block: "center" });
          const r = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return { left: r.left, right: r.right, shown: r.width > 0 && r.height > 0, page: document.documentElement.scrollWidth, color: style.color, back: getComputedStyle(document.body).backgroundColor };
        })()`);
        assert.ok(box, `${label} at ${width} px ${theme}: on the screen`);
        assert.ok(box.shown && box.left >= 0 && box.right <= width + 0.5, `${label} at ${width} px ${theme}: inside the page (${js(box)})`);
        assert.ok(box.page <= width, `${label} at ${width} px ${theme}: no sideways scroll (${box.page} > ${width})`);
        assert.notEqual(box.color, box.back, `${label} at ${width} px ${theme}: the words do not vanish into the page`);
        await app.shot(shots && `${shots}/${label}-${width}-${theme}.png`);
      }
    }
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await site.evaluate(`document.documentElement.dataset.theme = "stage"`);
  };

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await site.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
  if (!(await site.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await site.send("Page.reload");
  await app.until("!!navigator.serviceWorker?.controller", "the service worker to take control of the page", 60000);
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  assert.equal(
    await site.evaluate<string>(
      `(() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })()`,
    ),
    PAGE_TODAY,
    "the page's injected clock and zone",
  );

  const blue = (await appCalls("/api/bands/create", { name: "The Blue Notes" })).body.bandId as string;
  const songIds: string[] = [];
  for (const song of seed.songs.slice(0, 3).map(content))
    songIds.push((await appCalls("/api/bands/library/share-song", { bandId: blue, song, choice: "public", localId: null })).body.songId as string);
  const friday = (
    await appCalls("/api/bands/library/share-setlist", { bandId: blue, name: "Friday set", songIds, tags: [], choice: "public", localId: null })
  ).body.setlistId as string;
  assert.ok(friday, "Sam's band has the Friday set");

  await check('"picker min" in the app: the Date picker starts at the phone\'s own day (UTC+14, Jan 1 while UTC is Dec 31)', async () => {
    await openPlan(blue, friday);
    await app.until(`!!${plan(blue)}?.querySelector("form")`, "the Plan gig form");
    assert.equal(await site.evaluate<string>(`${dateField(blue)}?.min ?? ""`), PAGE_TODAY, "min is the phone's day");
    assert.equal(await site.evaluate<boolean>(`${plan(blue)}.querySelector("form").noValidate`), true, "the form leaves the min as a hint");
  });

  await check("a past date typed in the form shows the passed-day note and keeps Send to band off", async () => {
    await openPlan(blue, friday);
    await app.until(`!!${plan(blue)}?.querySelector("form")`, "the Plan gig form");
    await setField(blue, "Gig name", "New Year's Eve");
    await setField(blue, "Date", PAGE_EVE);
    const note = `[...(${plan(blue)}?.querySelectorAll("p") ?? [])].find((p) => p.textContent.trim() === ${js(PASSED_WORDS)})`;
    await app.until(`!!${note}`, "the passed-day note");
    assert.equal(await site.evaluate<boolean>(`${note}.previousElementSibling === ${dateField(blue)}`), true, "right under the Date field");
    await sweep("passed-note", note);
    await setField(blue, "Date", PAGE_TODAY);
    await app.until(`!${note}`, "no note for today");
    await setField(blue, "Date", PAGE_EVE);
    await app.until(`!!${note}`, "the note again");
    assert.equal(
      await site.evaluate<boolean>(`Boolean(${plan(blue)}.querySelector('button[type="submit"]')?.disabled)`),
      true,
      "Send to band stays off for a past day",
    );
    const sent = (await gigsOf(blue)).filter((item) => item.gig.name === "New Year's Eve");
    assert.deepEqual(sent, [], "the band has no past-day gig");
  });

  // The Low Tides: two gigs planned straight to the API on the run day and the next, both before the phone's day, and none after.
  const tides = (await appCalls("/api/bands/create", { name: "The Low Tides" })).body.bandId as string;
  const tideSongs: string[] = [];
  for (const song of seed.songs.slice(3, 6).map(content))
    tideSongs.push((await appCalls("/api/bands/library/share-song", { bandId: tides, song, choice: "public", localId: null })).body.songId as string);
  const tideSet = (
    await appCalls("/api/bands/library/share-setlist", {
      bandId: tides,
      name: "Tides set",
      songIds: tideSongs,
      tags: [],
      choice: "public",
      localId: null,
    })
  ).body.setlistId as string;
  const tidePlan = async (name: string, date: string) => {
    const id = gigId();
    const planned = await appCalls("/api/bands/gig/plan", { bandId: tides, setlistId: tideSet, gigId: id, name, date });
    assert.equal(planned.status, 200, `Sam plans ${name} on ${date} (${js(planned.body)})`);
    return id;
  };
  const older = await tidePlan("Pier night", OLDER_DAY);
  const latest = await tidePlan("Boxing week", LATEST_DAY);

  await check("only passed gigs: the next-gig card shows the latest with Date passed, its year and Start gig", async () => {
    // Re-pin (band-page-setlists): next-gig card lives in Gigs (?s=gigs).
    await openBand(tides);
    await openBandSection(site, tides, "Gigs");
    await app.until(`${nextCard(tides)}?.dataset.nextGig === ${js(latest)}`, "the latest passed gig on the card", 15000);
    const text = await textOf(nextCard(tides));
    assert.match(text, /Date passed/, `marked Date passed (${text})`);
    assert.match(
      await textOf(`${nextCard(tides)}.querySelector("small")`),
      new RegExp(LATEST_DAY.slice(0, 4)),
      `${LATEST_DAY} seen on ${PAGE_TODAY} names ${LATEST_DAY.slice(0, 4)}`,
    );
    assert.deepEqual(await buttonsIn(nextCard(tides)), ["Start gig", "Plan gig"], "today's buttons");
    await sweep("next-gig-passed", nextCard(tides));
  });

  await check("an existing past gig still opens and edits: Edit songs on its card saves a new order", async () => {
    await openBand(tides);
    await openBandSection(site, tides, "Gigs");
    const gigCard = `${page(tides)}?.querySelector(${js(`.gig-card[data-gig="${latest}"]`)})`;
    await app.until(`!!${gigCard}`, "the passed gig's card in Gigs", 15000);
    await app.until(
      `[...${gigCard}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Edit songs" && !b.disabled)`,
      "Edit songs on",
      15000,
    );
    await app.click("Edit songs", gigCard);
    await app.until(`[...${gigCard}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Move down")`, "the song editor");
    const after = async () => (await appCalls("/api/bands/gig/open", { bandId: tides, gigId: latest })).body.songIds as string[];
    const before = await after();
    assert.equal(before.length, 3, `the gig has the Tides set's three songs (${js(before)})`);
    await app.click("Move down", gigCard);
    await app.click("Save", gigCard);
    for (const end = Date.now() + 10000; Date.now() < end && js(await after()) === js(before);) await new Promise((done) => setTimeout(done, 200));
    assert.deepEqual(await after(), [before[1], before[0], ...before.slice(2)], "the first two songs swapped");
  });

  await check("a gig still ahead takes Next from the passed ones, and this year's date names no year", async () => {
    const soon = await tidePlan("Saturday at the Pier", SOON_DAY);
    await openBand(tides);
    await openBandSection(site, tides, "Gigs");
    await app.until(
      `${nextCard(tides)}?.dataset.nextGig === ${js(soon)}`,
      `${SOON_DAY} on the card, not ${OLDER_DAY} (${older}) or ${LATEST_DAY} (${latest})`,
      15000,
    );
    const text = await textOf(nextCard(tides));
    assert.ok(!text.includes("Date passed"), `not passed (${text})`);
    const day = await textOf(`${nextCard(tides)}.querySelector("small")`);
    assert.ok(/Jan/.test(day) && /9/.test(day) && !/20\d\d/.test(day), `Jan 9 with no year (${day})`);
  });

  await check(
    '"mine and no setlist": with Mine empty the screen says Share a setlist first. and Go to Setlists; with Mine listed it does not say the band has none',
    async () => {
      const empty = (await appCalls("/api/bands/create", { name: "Empty Room" })).body.bandId as string;
      await openPlan(empty, null);
      await app.until(`!!${plan(empty)}?.querySelector(".gig-setlist-pick")`, "the Setlist step");
      assert.equal(await site.evaluate<boolean>(`!!${plan(empty)}.querySelector('[data-group="mine"]')`), false, "Mine is empty");
      assert.equal(
        await site.evaluate<boolean>(`[...${plan(empty)}.querySelectorAll("p")].some((p) => p.textContent.trim() === ${js(NO_BAND_SETLIST)})`),
        true,
        "the exact words",
      );
      assert.ok((await buttonsIn(plan(empty))).includes("Go to Setlists"), "and Go to Setlists");

      await site.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
      lib.setlists.push({ id: Math.max(900, ...lib.setlists.map((s) => s.id)) + 1, name: "Porch set", songIds: lib.songs.slice(0, 2).map((song) => song.id) });
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    })()`);
      // A reload starts a new window.__errors, so keep what the band pages logged before it for "no page errors".
      earlierErrors.push(...(await app.errors()));
      await site.send("Page.reload");
      await app.library();
      await openPlan(empty, null);
      await app.until(`!!${plan(empty)}?.querySelector('.gig-setlist-pick [data-group="mine"]')`, "Mine with Porch set");
      await new Promise((done) => setTimeout(done, 300));
      const text = await textOf(plan(empty));
      assert.match(text, /Porch set/, "Mine lists Porch set");
      assert.ok(!text.includes("No setlist in this band yet"), `and the screen does not say the band has none (${text})`);
      await sweep("mine-no-band-setlist", `${plan(empty)}?.querySelector('.gig-setlist-pick [data-group="mine"]')`);
    },
  );

  await check('"go to setlists beside mine": a band with no setlist keeps Go to Setlists while Mine is listed, and it opens Setlists', async () => {
    const empty = (await appCalls("/api/bands/create", { name: "Bare Room" })).body.bandId as string;
    await openPlan(empty, null);
    await app.until(`!!${plan(empty)}?.querySelector('.gig-setlist-pick [data-group="mine"]')`, "Mine with Porch set");
    await app.until(
      `[...${plan(empty)}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Go to Setlists")`,
      `Go to Setlists beside Mine (${await textOf(plan(empty))})`,
      5000,
    );
    await app.click("Go to Setlists", plan(empty));
    await app.until(`location.hash.startsWith("#/setlists") && location.hash.includes(${js(empty)})`, "Setlists for the band");
  });

  await check("no page errors", async () =>
    assert.deepEqual([...earlierErrors, ...(await app.errors())], [], "the page logged no errors, before or after the reload"),
  );
} finally {
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`check:gig-date-display: ${failed} failed`);
  process.exit(1);
}
console.log("check:gig-date-display passed");
