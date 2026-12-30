import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import type { BandView } from "../src/bands-model.ts";
import type { GigDraft, GigView } from "../src/gig-plan-model.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { todayPlus } from "./gig-dates.ts";

/**
 * gig-date-window (VET3 V3-2). A gig can't be planned for an absurd year. One case per pass condition, named by it.
 *
 * - The Worker (`dateIn` in worker/room-gig.ts) takes 2000-01-01 through the last day the form takes on the latest
 *   day any phone can be on: the UTC day after its own (UTC+14), two years on. It answers 400 bad-date for anything
 *   else, malformed strings included. Past days inside the window still plan.
 * - The Plan gig form (`draftProblem(draft, today)`) says "Pick a date within the next two years." for a day before
 *   2000-01-01 or after today + 2 years, and Send to band stays off. The Date picker's `max` is today + 2 years.
 * - "500 loop": each case puts the Worker at a UTC instant and the phone at an offset from UTC-12 to UTC+14, so the
 *   phone's day can be the UTC day before, on or after. Every day the form takes the Worker takes, and the Worker
 *   takes nothing past the latest phone's last day. SEED=<n> reruns one loop; the seed is printed with every failure.
 *
 * The window here is computed independently of the app code, so a wrong window in both still fails.
 * Set SHOTS to a folder to keep the screens (360, 390, 768, 1024, 1280, 1440 px, day and stage looks).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const js = (value: unknown) => JSON.stringify(value);
const WINDOW_WORDS = "Pick a date within the next two years.";
const PASSED_WORDS = "Pick today or a later day.";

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
/** `day` two years on. A Feb 29 lands on Mar 1, since the year two on has no Feb 29. */
const twoYearsOn = (day: string) => {
  const [y, mo, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y + 2, mo - 1, d)).toISOString().slice(0, 10);
};
const utcToday = () => new Date().toISOString().slice(0, 10);
/** Noon UTC on `day`: the Worker's clock for a fixed today. */
const noonOf = (day: string) => Date.parse(`${day}T12:00:00Z`);
/** The Worker's last day on UTC day `utcDay`: the form's last day on the phone a day ahead (UTC+14). */
const workerLast = (utcDay: string) => twoYearsOn(addDays(utcDay, 1));
/** The phone's calendar day at UTC instant `now` with its clock `hours` off UTC. */
const phoneDayAt = (now: number, hours: number) => new Date(now + hours * 3_600_000).toISOString().slice(0, 10);

/** mulberry32: the same seed gives the same cases on any machine. */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---- pure part ------------------------------------------------------------------------------------------------------

type Mod = typeof import("../src/gig-plan-model.ts") &
  typeof import("../src/gig-plan.tsx") & {
    dateIn: (value: unknown, now?: number) => string;
    renderToStaticMarkup: (el: unknown) => string;
    createElement: (c: unknown, p: unknown) => unknown;
  };
const bundled = await build({
  stdin: {
    contents:
      'export * from "./src/gig-plan-model.ts"; export * from "./src/gig-plan.tsx"; export { dateIn } from "./worker/room-gig.ts"; export { renderToStaticMarkup } from "react-dom/server"; export { createElement } from "react";',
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
const modFile = join(mkdtempSync(join(tmpdir(), "check-gig-date-window-")), "m.mjs");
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
const noop = () => {};
const ready = (date: string): GigDraft => ({ ...m.newDraft(["u-terry", "u-mike"], "u-terry"), name: "Friday", date });
/**
 * What the Worker's `dateIn` says about `value` at noon UTC on `today`, or at the UTC instant `today` when it is a
 * number: the reason it refuses, or null when it takes it.
 */
const workerSays = (value: unknown, today: string | number) => {
  if (typeof m.dateIn !== "function") throw new Error("worker/room-gig.ts exports no dateIn(value, now)");
  try {
    m.dateIn(value, typeof today === "number" ? today : noonOf(today));
    return null;
  } catch (error) {
    return (error as { reason?: string }).reason ?? String(error);
  }
};
const formHtml = (date: string, today: string) =>
  m.renderToStaticMarkup(
    h(m.GigPlanForm, {
      band,
      me: "u-terry",
      setlistName: "Friday set",
      start: ready(date),
      busy: false,
      failure: null,
      onDraft: noop,
      onSend: noop,
      onCancel: noop,
      today,
    }),
  );
const sendOff = (html: string) => /<button type="submit"[^>]*disabled/.test(html);

await check(
  '"worker window" (pure, fixed today 2026-12-14): absurd years and today + 2 years + 2 days are bad-date; past 2026 and today + 2 years are taken',
  () => {
    const today = "2026-12-14";
    for (const date of ["1900-01-01", "1999-12-31", "9999-12-31", addDays(twoYearsOn(today), 2), "0000-01-01", "2100-06-15"])
      assert.equal(workerSays(date, today), "bad-date", `${date} on ${today}`);
    for (const date of ["2000-01-01", "2026-11-20", today, twoYearsOn(today), addDays(twoYearsOn(today), 1)])
      assert.equal(workerSays(date, today), null, `${date} on ${today}`);
  },
);

await check('"leap day": 2028-02-29 is taken by the Worker and the form; a Feb 29 today reaches Mar 1 two years on', () => {
  assert.equal(workerSays("2028-02-29", "2026-12-14"), null, "Worker, today 2026-12-14");
  assert.equal(m.draftProblem(ready("2028-02-29"), "2026-12-14"), null, "form, today 2026-12-14");
  assert.equal(m.draftProblem(ready("2030-03-01"), "2028-02-29"), null, "form, today Feb 29 2028: Mar 1 2030 is in");
  assert.equal(m.draftProblem(ready("2030-03-02"), "2028-02-29"), WINDOW_WORDS, "form, today Feb 29 2028: Mar 2 2030 is out");
  // A phone a day ahead is on Mar 1 2028, and its form's last day is Mar 1 2030 too, so no phone takes Mar 2 2030.
  assert.equal(workerSays("2030-03-01", "2028-02-29"), null, "Worker, UTC Feb 29 2028: Mar 1 2030 is in");
  assert.equal(workerSays("2030-03-02", "2028-02-29"), "bad-date", "Worker, UTC Feb 29 2028: Mar 2 2030 is out, no phone takes it");
});

await check(
  '"phone ahead of UTC": at 11:00 and 23:59 UTC on Feb 28, a phone at UTC+14 is on the next day, and the Worker takes the last day its form takes',
  () => {
    for (let year = 2026; year <= 2041; year += 1) {
      for (const time of ["11:00", "23:59"]) {
        const now = Date.parse(`${year}-02-28T${time}:00Z`);
        for (const hours of [14, 1, 0, -12]) {
          const phoneDay = phoneDayAt(now, hours);
          const last = twoYearsOn(phoneDay);
          const at = `UTC ${year}-02-28 ${time}, phone at UTC${hours < 0 ? "" : "+"}${hours} on ${phoneDay}`;
          assert.equal(m.draftProblem(ready(last), phoneDay), null, `${at}: the form takes ${last}`);
          assert.equal(workerSays(last, now), null, `${at}: the Worker takes ${last}, the last day that phone's form takes`);
        }
      }
    }
  },
);

await check('"form today": the Send to band rule uses the day the form was given, the same day as the picker\'s max', () => {
  // A form given 2030-01-01 has max 2032-01-01, so 2031-06-01 sends whatever the machine's own clock says.
  const html = formHtml("2031-06-01", "2030-01-01");
  assert.match(/<input[^>]*type="date"[^>]*>/.exec(html)?.[0] ?? "", /\smax="2032-01-01"/, "the picker's max");
  assert.ok(!html.includes(WINDOW_WORDS), "no window words for a day inside the picker's range");
  assert.ok(!sendOff(html), "Send to band is on");
  const over = formHtml("2032-01-02", "2030-01-01");
  assert.ok(over.includes(WINDOW_WORDS) && sendOff(over), "the day after the picker's max shows the words and Send to band is off");
});

await check('"malformed": strings that are not a real YYYY-MM-DD day are still bad-date', () => {
  for (const value of [
    "",
    "2026-1-5",
    "26-01-01",
    "2026-02-30",
    "2027-02-29",
    "2026-13-01",
    "2026-12-14T00:00",
    " 2026-12-14",
    "twelfth",
    20261214,
    null,
    undefined,
    ["2026-12-14"],
  ])
    assert.equal(workerSays(value, "2026-12-14"), "bad-date", js(value) ?? String(value));
});

await check('"form 9999" (pure): 9999-01-01 shows the words and Send to band stays off; the picker\'s max is today + 2 years', () => {
  assert.equal(m.draftProblem(ready("9999-01-01")), WINDOW_WORDS, "draftProblem with the phone's own today");
  assert.equal(m.draftProblem(ready("9999-01-01"), "2026-12-14"), WINDOW_WORDS, "draftProblem with today injected");
  for (const date of ["1900-01-01", "1999-12-31", "2028-12-15"]) assert.equal(m.draftProblem(ready(date), "2026-12-14"), WINDOW_WORDS, date);
  for (const date of ["2000-01-01", "2026-11-20", "2028-12-14"]) assert.equal(m.draftProblem(ready(date), "2026-12-14"), null, date);
  const html = formHtml("9999-01-01", "2026-12-14");
  assert.ok(html.includes(WINDOW_WORDS), "the form shows the words");
  assert.ok(sendOff(html), "Send to band is off");
  const input = /<input[^>]*type="date"[^>]*>/.exec(html)?.[0] ?? "";
  assert.match(input, /\smax="2028-12-14"/, `the picker's max (${input})`);
  assert.match(input, /\smin="2026-12-14"/, `the picker's min is still today (${input})`);
});

await check('"past 2026 unchanged" (pure): 2026-11-20 seen on 2026-12-14 shows the passed-day note and keeps Send to band off', () => {
  assert.equal(m.draftProblem(ready("2026-11-20"), "2026-12-14"), null, "no problem");
  const html = formHtml("2026-11-20", "2026-12-14");
  assert.ok(html.includes(PASSED_WORDS), "the passed-day note");
  assert.ok(!html.includes(WINDOW_WORDS), "no window words");
  assert.ok(sendOff(html), "Send to band stays off");
});

await check(
  '"500 loop": a phone from UTC-12 to UTC+14 and the Worker at one instant: every day the form takes the Worker takes, and every day the Worker refuses the form refuses',
  () => {
    const seed = Number(process.env.SEED ?? Math.floor(Math.random() * 2 ** 31));
    const next = random(seed);
    const pick = <T>(items: T[]) => items[Math.floor(next() * items.length)];
    // Four Feb 28s before a leap year: there a phone a day ahead reaches Mar 1 two years on, a day past the UTC Feb 28's.
    const UTC_DAYS = ["2026-12-14", "2026-02-28", "2030-02-28", "2034-02-28", "2038-02-28", "2028-02-29", "2028-02-28", "2027-12-31", "2029-03-01"];
    const fails: string[] = [];
    const seen = { takenBoth: 0, refusedBoth: 0, ahead: 0, behind: 0, aheadOnLast: 0, aheadOnLastBeforeLeap: 0 };
    for (let i = 0; i < 500; i += 1) {
      const utcDay = pick(UTC_DAYS);
      // The phone's day against the UTC day, then an offset and an hour that put it there.
      const shift = pick([-1, 0, 1]);
      const hours = shift === 1 ? 1 + Math.floor(next() * 14) : shift === -1 ? -1 - Math.floor(next() * 12) : Math.floor(next() * 27) - 12;
      const low = shift === 1 ? 24 - hours : shift === -1 ? 0 : Math.max(0, -hours);
      const high = shift === 1 ? 23 : shift === -1 ? -hours - 1 : Math.min(23, 23 - hours);
      const hour = low + Math.floor(next() * (high - low + 1));
      const now = Date.parse(`${utcDay}T00:00:00Z`) + (hour * 60 + Math.floor(next() * 60)) * 60_000;
      const phoneDay = phoneDayAt(now, hours);
      if (phoneDay !== addDays(utcDay, shift)) throw new Error(`case ${i}: the loop put the phone on ${phoneDay}, not ${addDays(utcDay, shift)}`);
      const formLast = twoYearsOn(phoneDay);
      const near = pick(["2000-01-01", formLast, formLast, workerLast(utcDay), utcDay, `${1900 + Math.floor(next() * 8100)}-01-01`]);
      const roll = next();
      const date = roll < 0.4 ? near : roll < 0.6 ? addDays(near, next() < 0.5 ? -1 : 1) : addDays(near, Math.floor(next() * 81) - 40);
      const form = m.draftProblem(ready(date), phoneDay);
      const worker = workerSays(date, now);
      const at = new Date(now).toISOString().slice(0, 16);
      const why = `seed ${seed} case ${i}: UTC ${at}, phone at UTC${hours < 0 ? "" : "+"}${hours} on ${phoneDay}, ${date}, form ${js(form)}, worker ${js(worker)}`;
      // "The form takes it, so the Worker takes it" and "the Worker refuses it, so the form refuses it" are one rule.
      if (form === null && worker !== null) fails.push(`the form takes a day the Worker refuses (${why})`);
      if ((form === null) !== (date >= "2000-01-01" && date <= formLast)) fails.push(`form is off the window 2000-01-01..${formLast} (${why})`);
      if (form !== null && form !== WINDOW_WORDS) fails.push(`form refuses with other words (${why})`);
      if ((worker === null) !== (date >= "2000-01-01" && date <= workerLast(utcDay)))
        fails.push(`Worker is off its window 2000-01-01..${workerLast(utcDay)} (${why})`);
      if (worker !== null && worker !== "bad-date") fails.push(`Worker refuses with another reason (${why})`);
      if (form === null && worker === null) seen.takenBoth += 1;
      if (form !== null && worker !== null) seen.refusedBoth += 1;
      if (shift === 1) seen.ahead += 1;
      if (shift === -1) seen.behind += 1;
      if (shift === 1 && date === formLast) seen.aheadOnLast += 1;
      if (shift === 1 && date === formLast && addDays(twoYearsOn(utcDay), 1).endsWith("-02-29")) seen.aheadOnLastBeforeLeap += 1;
    }
    console.log(`     500 loop seed ${seed} (SEED=${seed} reruns it): ${js(seen)}`);
    assert.deepEqual(fails.slice(0, 5), [], `${fails.length} disagreements, seed ${seed}`);
    assert.ok(seen.takenBoth > 50 && seen.refusedBoth > 50, `both sides of the window are exercised (seed ${seed})`);
    assert.ok(seen.ahead >= 100 && seen.behind >= 100, `phones a day ahead and a day behind UTC are exercised (seed ${seed})`);
    assert.ok(seen.aheadOnLast >= 10, `a phone a day ahead on its form's last day is exercised (seed ${seed})`);
    assert.ok(seen.aheadOnLastBeforeLeap >= 3, `a phone a day ahead on a Feb 28 before a leap year, on its form's last day (seed ${seed})`);
  },
);

// ---- browser part ---------------------------------------------------------------------------------------------------

type Reply = { status: number; body: Record<string, unknown> };
const seed = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as { songs: (SongContent & { id: number })[] };
const content = (song: SongContent & { id: number }): SongContent =>
  Object.fromEntries(Object.entries(song).filter(([key]) => key !== "id")) as SongContent;
const gigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const WIDTHS = [360, 390, 768, 1024, 1280, 1440];
const THEMES = ["day", "stage"];
if (shots) mkdirSync(shots, { recursive: true });

let apiBase = "";
const site = await openSite(root, "check-gig-date-window", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
try {
  const app = await appPage(site);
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
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}/plan/${gigId()}?setlist=${setlistId}`)}`);
    await onPage(bandId, "plan");
    // A case that stopped part way keeps its unsent plan, and the next Plan gig asks "Keep editing your draft?" first.
    const startOver = `[...(${plan(bandId)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Start over")`;
    await app.until(`!!${plan(bandId)}?.querySelector("form") || !!${startOver}`, "the Plan gig form or the draft offer");
    if (await site.evaluate<boolean>(`!!${startOver}`)) await site.evaluate(`${startOver}.click()`);
    await app.until(`!!${plan(bandId)}?.querySelector("form")`, "the Plan gig form");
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
  const sendButton = (bandId: string) =>
    `[...(${plan(bandId)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Send to band")`;
  const gigsOf = async (bandId: string) => (await appCalls("/api/bands/gig/list", { bandId })).body.gigs as GigView[];
  /** Every width and look: the words are on screen, inside the page, on one line, in a colour that is not the page's. */
  const sweep = async (label: string, target: string) => {
    for (const width of WIDTHS) {
      await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 2, mobile: width < 1000 });
      for (const theme of THEMES) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await new Promise((done) => setTimeout(done, 200));
        const box = await site.evaluate<{
          left: number;
          right: number;
          height: number;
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
          return { left: r.left, right: r.right, height: r.height, line: lines, shown: r.width > 0 && r.height > 0, page: document.documentElement.scrollWidth, color: style.color, back: getComputedStyle(document.body).backgroundColor };
        })()`);
        assert.ok(box, `${label} at ${width} px ${theme}: on the screen`);
        assert.ok(box.shown && box.left >= 0 && box.right <= width + 0.5, `${label} at ${width} px ${theme}: inside the page (${js(box)})`);
        assert.ok(box.page <= width, `${label} at ${width} px ${theme}: no sideways scroll (${box.page} > ${width})`);
        assert.equal(box.line, 1, `${label} at ${width} px ${theme}: one line (${js(box)})`);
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

  const blue = (await appCalls("/api/bands/create", { name: "The Blue Notes" })).body.bandId as string;
  const songIds: string[] = [];
  for (const song of seed.songs.slice(0, 3).map(content))
    songIds.push((await appCalls("/api/bands/library/share-song", { bandId: blue, song, choice: "public", localId: null })).body.songId as string);
  const friday = (
    await appCalls("/api/bands/library/share-setlist", { bandId: blue, name: "Friday set", songIds, tags: [], choice: "public", localId: null })
  ).body.setlistId as string;
  assert.ok(friday, "Sam's band has the Friday set");
  const PAST_DATE = todayPlus(-24);
  const planAt = (date: unknown) =>
    appCalls("/api/bands/gig/plan", { bandId: blue, setlistId: friday, gigId: gigId(), name: `On ${String(date)}`, date });

  await check(
    '"worker window": 1900-01-01, 1999-12-31, 9999-12-31 and today + 2 years + 2 days are 400 bad-date; 2026-11-20 and today + 2 years plan',
    async () => {
      // The window moves at UTC midnight, so a run that crosses it is judged again on the new day.
      for (let attempt = 1; ; attempt += 1) {
        const today = utcToday();
        // today + 2 years + 2 days, but a day later on a Feb 28 before a leap year, where the Worker's last day is Mar 1.
        const over = addDays(workerLast(today), 1);
        const replies: [string, Reply][] = [];
        for (const date of ["1900-01-01", "1999-12-31", "9999-12-31", over, PAST_DATE, twoYearsOn(today)])
          replies.push([date, await planAt(date)]);
        if (utcToday() !== today && attempt === 1) continue;
        for (const [date, reply] of replies.slice(0, 4))
          assert.deepEqual([reply.status, reply.body.error], [400, "bad-date"], `${date} (UTC today ${today})`);
        assert.deepEqual([replies[4][1].status, replies[4][1].body.error], [400, "gig-date-past"], `${PAST_DATE} (UTC today ${today})`);
        assert.equal(replies[5][1].status, 200, `${twoYearsOn(today)} plans (UTC today ${today}): ${js(replies[5][1].body)}`);
        const dates = (await gigsOf(blue)).map((item) => item.gig.date);
        assert.ok(!dates.some((date) => date < "2000-01-01" || date > workerLast(today) || date === PAST_DATE), `no gig outside the window or in the past was kept (${js(dates)})`);
        break;
      }
    },
  );

  await check('"worker edges": the leap day 2028-02-29 plans; malformed dates are still 400 bad-date', async () => {
    const leap = await planAt("2028-02-29");
    assert.equal(leap.status, 200, `2028-02-29: ${js(leap.body)}`);
    for (const date of ["2026-02-30", "2026-1-5", "", "twelfth", 20261214, null]) {
      const reply = await planAt(date);
      assert.deepEqual([reply.status, reply.body.error], [400, "bad-date"], js(date));
    }
  });

  await check(
    '"form 9999" in the app: typing 9999-01-01 shows the words, Send to band stays off, and the picker\'s max is today + 2 years',
    async () => {
      await openPlan(blue, friday);
      await setField(blue, "Gig name", "Far Future");
      const phoneToday = await site.evaluate<string>(
        `(() => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); })()`,
      );
      assert.equal(await site.evaluate<string>(`${dateField(blue)}?.max ?? ""`), twoYearsOn(phoneToday), "max is the phone's day two years on");
      await setField(blue, "Date", "9999-01-01");
      const note = `[...(${plan(blue)}?.querySelectorAll("p") ?? [])].find((p) => p.textContent.trim() === ${js(WINDOW_WORDS)})`;
      await app.until(`!!${note}`, "the window words");
      assert.equal(await site.evaluate<boolean>(`!!${sendButton(blue)}?.disabled`), true, "Send to band is off");
      await sweep("window-words", note);
      await site.evaluate(`${sendButton(blue)}?.click()`);
      await new Promise((done) => setTimeout(done, 500));
      assert.ok(!(await gigsOf(blue)).some((item) => item.gig.name === "Far Future"), "nothing was sent");
      await setField(blue, "Date", "1999-12-31");
      await app.until(`!!${note}`, "the words for 1999");
      await setField(blue, "Date", twoYearsOn(phoneToday));
      await app.until(`!${note}`, "no words for today + 2 years");
      assert.equal(await site.evaluate<boolean>(`!!${sendButton(blue)}?.disabled`), false, "Send to band is on again");
      await app.click("Send to band", plan(blue));
      await app.until(
        `(document.querySelector(".bands-notice")?.textContent ?? "").includes("Sent Far Future to the band.")`,
        "Sent Far Future to the band.",
        15000,
      );
      assert.deepEqual(
        (await gigsOf(blue)).filter((item) => item.gig.name === "Far Future").map((item) => item.gig.date),
        [twoYearsOn(phoneToday)],
        "the picker's last day plans",
      );
    },
  );

  await check('"past 2026 unchanged" in the app: past date shows the passed-day note and keeps Send to band off', async () => {
    await openPlan(blue, friday);
    await setField(blue, "Gig name", "Last Month");
    await setField(blue, "Date", PAST_DATE);
    const passed = `[...(${plan(blue)}?.querySelectorAll("p") ?? [])].find((p) => p.textContent.trim() === ${js(PASSED_WORDS)})`;
    await app.until(`!!${passed}`, "the passed-day note");
    assert.equal(
      await site.evaluate<boolean>(`[...${plan(blue)}.querySelectorAll("p")].some((p) => p.textContent.trim() === ${js(WINDOW_WORDS)})`),
      false,
      "no window words",
    );
    assert.equal(
      await site.evaluate<boolean>(`Boolean(${plan(blue)}.querySelector('button[type="submit"]')?.disabled)`),
      true,
      "Send to band stays off",
    );
    assert.deepEqual(
      (await gigsOf(blue)).filter((item) => item.gig.name === "Last Month"),
      [],
      `the band does not have Last Month on ${PAST_DATE}`,
    );
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "the page logged no errors"));
} finally {
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`check:gig-date-window: ${failed} failed`);
  process.exit(1);
}
console.log("check:gig-date-window passed");
