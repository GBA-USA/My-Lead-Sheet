import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { type Phone, startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * guest-pass-cap (round 2 fix F9): a guest pass may not run far past its gig. The Worker refuses an `expiresAt` later
 * than max(gig day start UTC + 15 days + 18 hours, now + 8 days) with 400 `pass-too-long`, so every day the picker offers
 * (gig + 14, ending 6 AM the next morning on the admin's phone) is accepted in any zone down to UTC-12. Membership and
 * admin are checked first: a non-admin always hears `not-admin`. MAX_PASS_MS still refuses anything past a year. The
 * admin's Last day picker stops at the gig date + 14 days, and a day past that says
 * "Pick a day within two weeks of the gig." Tonight only and One week keep their lengths. One case per condition, named
 * by it. The pure and Worker cases need no browser; the picker and screen cases drive the built app in headless Chrome
 * (`CHROME` names the browser).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const DAY_MS = 24 * 60 * 60 * 1000;
const TOO_LONG = "Pick a day within two weeks of the gig.";
const SOMETHING_WRONG = "Something went wrong";
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"];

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

type Reply = { status: number; body: any };
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};
const refusal = (reply: Reply) => [reply.status, reply.body?.error];
const newPassId = () => `pass_${randomBytes(16).toString("base64url")}`;
const today = () => new Date().toLocaleDateString("en-CA");
/** A `YYYY-MM-DD` day moved by whole days, counted on the calendar. */
const dayPlus = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** Midnight UTC at the start of a `YYYY-MM-DD` day, the instant the Worker measures the two weeks from. */
const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`);
/** The Worker's limit past the gig's UTC day start: the end of gig + 14 (6 AM the morning after) in any zone down to UTC-12. */
const PAST_GIG_MS = 15 * DAY_MS + 18 * 60 * 60 * 1000;
/** Runs `run` with the phone's clock in `zone`, the way an admin's phone there would, and puts the clock back after. */
function inZone<T>(zone: string, run: () => T): T {
  const was = process.env.TZ;
  process.env.TZ = zone;
  try {
    return run();
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
}

type PassLength = { length: "tonight" } | { length: "week" } | { length: "date"; date: string };
type PhoneModule = {
  passEnds?: (choice: PassLength, gigDate: string, now: number) => number;
  lastPickDay?: (gigDate: string) => string;
  words?: (error: unknown) => string;
  ApiError?: new (reason: string, status?: number) => Error;
};

/** The phone's guest pass code, bundled the way the phone gets it, with ApiError from the same bundle so `words` knows it. */
async function loadPhone(): Promise<PhoneModule> {
  const bundled = await build({
    stdin: { contents: `export * from "./src/guest-pass.tsx"; export { ApiError } from "./src/sign-in-methods.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-guest-pass-cap-")), "phone.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const phone = await loadPhone();
/** The first built-in song, without its library id, as the chart the band shares. */
const seedSong = Object.fromEntries(
  Object.entries((JSON.parse(readFileSync(join(root, "data", "library.json"), "utf8")) as { songs: Record<string, unknown>[] }).songs[0]).filter(([key]) => key !== "id"),
);

// ---- pure part: the picker's last day and the words for a refused pick ----------------------------------------------

await check("picker max: the Last day picker stops at the gig date + 14 days", () => {
  assert.equal(typeof phone.lastPickDay, "function", "src/guest-pass.tsx exports lastPickDay(gigDate)");
  assert.equal(phone.lastPickDay!("2026-11-27"), "2026-12-11", "a gig on Nov 27 can be followed to Dec 11");
  assert.equal(phone.lastPickDay!("2026-12-25"), "2027-01-08", "across the new year");
  assert.equal(phone.lastPickDay!("2028-02-20"), "2028-03-05", "across a leap day");
});

await check("a refused over-max pick says Pick a day within two weeks of the gig, not Something went wrong", () => {
  assert.ok(phone.words && phone.ApiError, "src/guest-pass.tsx exports words");
  const said = phone.words(new phone.ApiError("pass-too-long", 400));
  assert.equal(said, TOO_LONG, `the Worker's pass-too-long reads as the two-week line (got ${js(said)})`);
});

// ---- Worker part: one real Worker, phones made straight against the API --------------------------------------------

let apiBase = "";
/** A missing browser is a FAIL here, not a crash, so the Worker cases still run and report. */
const chrome = process.env.CHROME ?? "/usr/bin/google-chrome";
const opened = existsSync(chrome) ? openSite(root, "check-guest-pass-cap", () => apiBase) : Promise.reject(new Error(`no browser at ${chrome} (set CHROME)`));
const site: Site | null = await opened.catch((error: Error) => {
  console.log(`FAIL the browser checks could start: ${error.message.split("\n")[0]}`);
  failed += 1;
  return null;
});
const origin = site ? site.origin.replace("127.0.0.1", "localhost") : TEST_ORIGIN;
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: site ? "localhost" : "app.test", PASSWORD_PEPPER });
apiBase = base;

try {
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const bandId = ok(await terry.call("/api/bands/create", { name: "The Blue Notes" }), "Terry makes The Blue Notes").bandId as string;
  const invite = ok(await terry.call("/api/codes", { kind: "band", bandId }), "a band invite").code as string;
  ok(await mike.call("/api/bands/join", { code: invite }), "Mike joins");
  const songId = ok(
    await terry.call("/api/bands/library/share-song", {
      bandId,
      song: { ...seedSong, title: "Cap Opener" },
      choice: "public",
      localId: null,
    }),
    "Terry shares Cap Opener",
  ).songId as string;
  const setlistId = ok(await terry.call("/api/bands/library/share-setlist", { bandId, name: "Cap set", songIds: [songId], tags: [], choice: "public", localId: null }), "Terry shares Cap set")
    .setlistId as string;
  const plan = async (name: string, date: string) =>
    ok(await terry.call("/api/bands/gig/plan", { bandId, setlistId, name, date, lineup: [terry.userId, mike.userId], leader: terry.userId }), `Terry plans ${name}`).gig.gigId as string;
  const gigDay = today();
  const gigId = await plan("Friday at the Elks", gigDay);
  const pastDay = dayPlus(gigDay, -30);
  const pastGig = await plan("Last month's wedding", pastDay);

  const makePass = (who: Phone, gig: string, expiresAt: number, name = "") =>
    who.call("/api/bands/guests/create", { bandId, gigId: gig, passId: newPassId(), name, expiresAt, canSeeChat: false, canSeeSetlists: false });

  await check("gig today: a pass ending gig + 13 days is made, one past gig day start + 15 days 18 hours is refused 400, and an unknown gig stays refused", async () => {
    const made = ok(await makePass(terry, gigId, dayStart(gigDay) + 13 * DAY_MS, "Thirteen days"), "a pass ending gig + 13 days");
    assert.equal(made.pass.expiresAt, dayStart(gigDay) + 13 * DAY_MS, "the pass keeps the end the admin picked");
    ok(await makePass(terry, gigId, dayStart(gigDay) + PAST_GIG_MS, "At the line"), "a pass ending exactly gig day start + 15 days 18 hours (gig + 14 in UTC-12)");
    assert.deepEqual(refusal(await makePass(terry, gigId, dayStart(gigDay) + PAST_GIG_MS + 1, "Just over")), [400, "pass-too-long"], "one millisecond past the line is refused");
    assert.deepEqual(refusal(await makePass(terry, gigId, dayStart(gigDay) + 17 * DAY_MS, "Seventeen days")), [400, "pass-too-long"], "a pass ending gig + 17 days is refused");
    const unknown = `gig_${randomBytes(16).toString("base64url")}`;
    const [status] = refusal(await makePass(terry, unknown, dayStart(gigDay) + 13 * DAY_MS));
    assert.ok(status >= 400 && status < 500, `a pass for a gig the band doesn't have is still refused (status ${status})`);
  });

  /** What the phone sends for a picked Last day, on a phone in `zone`. */
  const pickedEnd = (zone: string, day: string) =>
    inZone(zone, () => {
      assert.ok(phone.passEnds, "src/guest-pass.tsx exports passEnds");
      return phone.passEnds({ length: "date", date: day }, gigDay, Date.now());
    });

  await check("New York: a picked Last day of gig + 14 is made, and gig + 15 is refused 400", async () => {
    const last = pickedEnd("America/New_York", dayPlus(gigDay, 14));
    assert.ok(last > dayStart(gigDay) + 15 * DAY_MS, `the phone's clock ran in New York (gig + 14 ends ${new Date(last).toISOString()})`);
    const made = ok(await makePass(terry, gigId, last, "NY fourteen"), "a New York pass ending 6 AM after gig + 14");
    assert.equal(made.pass.expiresAt, last, "the pass keeps the end the admin picked");
    const over = pickedEnd("America/New_York", dayPlus(gigDay, 15));
    assert.deepEqual(refusal(await makePass(terry, gigId, over, "NY fifteen")), [400, "pass-too-long"], "a New York pass ending 6 AM after gig + 15 is refused");
  });

  await check("Asia/Tokyo: a picked Last day of gig + 14 is made", async () => {
    const last = pickedEnd("Asia/Tokyo", dayPlus(gigDay, 14));
    assert.ok(last < dayStart(gigDay) + 15 * DAY_MS, `the phone's clock ran in Tokyo (gig + 14 ends ${new Date(last).toISOString()})`);
    const made = ok(await makePass(terry, gigId, last, "Tokyo fourteen"), "a Tokyo pass ending 6 AM after gig + 14");
    assert.equal(made.pass.expiresAt, last, "the pass keeps the end the admin picked");
  });

  await check("a non-admin asking for an over-long pass is told not-admin, not pass-too-long", async () => {
    assert.deepEqual(refusal(await makePass(mike, gigId, dayStart(gigDay) + 30 * DAY_MS, "Mike's long one")), [403, "not-admin"], "Mike, a member but not the admin, asks for gig + 30 days");
    assert.deepEqual(refusal(await makePass(mike, gigId, Date.now() + DAY_MS, "Mike's short one")), [403, "not-admin"], "and a short one is not-admin too");
  });

  await check("gig a month ago: a pass ending now + 1 day still works (8-day floor), and now + 9 days is refused 400", async () => {
    ok(await makePass(terry, pastGig, Date.now() + DAY_MS, "Tomorrow"), "a pass ending now + 1 day for last month's gig");
    ok(await makePass(terry, pastGig, Date.now() + 7 * DAY_MS, "One week"), "a pass ending now + 7 days for last month's gig");
    assert.deepEqual(refusal(await makePass(terry, pastGig, Date.now() + 9 * DAY_MS, "Nine days")), [400, "pass-too-long"], "now + 9 days is past the floor and the gig's two weeks");
  });

  await check("a 1-year pass is refused, and Tonight only and One week are made with their old lengths", async () => {
    assert.deepEqual(refusal(await makePass(terry, gigId, Date.now() + 365 * DAY_MS, "One year")), [400, "pass-too-long"], "a pass a year long is refused");
    assert.deepEqual(refusal(await makePass(terry, gigId, Date.now() + 367 * DAY_MS, "Past a year")), [400, "bad-request"], "past MAX_PASS_MS stays bad-request");
    assert.ok(phone.passEnds, "src/guest-pass.tsx exports passEnds");
    const now = new Date(2026, 10, 20, 14, 30).getTime();
    const tonight = new Date(2026, 10, 28, 6, 0).getTime();
    assert.equal(phone.passEnds({ length: "tonight" }, "2026-11-27", now), tonight, "Tonight only ends 6 AM after the gig's day");
    assert.equal(phone.passEnds({ length: "week" }, "2026-11-21", now), now + 7 * DAY_MS, "One week is seven days from now");
    for (const length of ["tonight", "week"] as const) {
      const ends = phone.passEnds({ length }, gigDay, Date.now());
      const made = ok(await makePass(terry, gigId, ends, length), `a ${length} pass for tonight's gig`);
      assert.equal(made.pass.expiresAt, ends, `the ${length} pass keeps its length`);
    }
  });

  if (site) {
    const app = await appPage(site);
    const waitFor = async (expression: string, what: string, ms = 8000) => {
      for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
      throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.href").catch(() => "?")}`);
    };
    const tap = async (start: string, scope: string) => {
      const tapped = await site.evaluate<boolean>(`(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim().startsWith(${js(start)}) && !b.disabled); el?.click(); return !!el; })()`);
      assert.ok(tapped, `a button starting ${js(start)} to tap`);
      await settle();
    };
    const card = `document.querySelector(${js(`.band-page [data-gig="${gigId}"]`)})`;
    const picker = `${card}?.querySelector("input[type=date][aria-label='Last day']")`;
    /** Types a day into the Last day picker the way a hand-typed value arrives, past any max. */
    const pickDay = (day: string) =>
      site.evaluate(`(() => {
        const input = ${picker};
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${js(day)});
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
    const openForm = async () => {
      await site.send("Page.navigate", { url: "about:blank" });
      await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
      await site.send("Network.clearBrowserCookies");
      await site.send("Page.navigate", { url: `${origin}/#/songs` });
      const [name, value] = terry.cookie.split("=");
      await site.send("Network.setCookie", { name, value, url: origin, path: "/", secure: true, httpOnly: true });
      await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(terry.userId)})`);
      await site.send("Page.navigate", { url: `${origin}/?as=terry#/band/${bandId}` });
      await waitFor(`!!document.querySelector(${js(`.band-page[data-band="${bandId}"] .band-tabs`)})`, "the band page", 15000);
      await app.click("Gigs", `document.querySelector(".band-tabs")`);
      await waitFor(`!!${card}`, "tonight's gig card");
      await tap("Guests", card);
      await tap("+ Guest pass", card);
      await site.evaluate(`[...${card}.querySelectorAll("label")].find((l) => l.textContent.trim().startsWith("Pick a date")).querySelector("input").click()`);
      await waitFor(`!!${picker}`, "the Last day picker");
    };

    await check("picker: Last day has max gig + 14 days, and a typed over-max day shows the two-week line, not Something went wrong", async () => {
      await openForm();
      assert.equal(await site.evaluate<string>(`${picker}.max`), dayPlus(gigDay, 14), "the picker's max is the gig date + 14 days");
      await pickDay(dayPlus(gigDay, 20));
      await waitFor(`(${card}?.textContent ?? "").includes(${js(TOO_LONG)})`, "the two-week line");
      const words = await site.evaluate<string>(`${card}.textContent`);
      assert.ok(!words.includes(SOMETHING_WRONG), "no Something went wrong");
      assert.ok(await site.evaluate<boolean>(`[...${card}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Show my code" && b.disabled)`), "Show my code waits for a day within two weeks");
      await pickDay(dayPlus(gigDay, 3));
      await waitFor(`!(${card}?.textContent ?? "").includes(${js(TOO_LONG)})`, "the line to clear on a day within two weeks");
    });

    await check("screens: the two-week line fits at 360, 390, 768, 1024 and 1280 px in light and dark", async () => {
      await openForm();
      await pickDay(dayPlus(gigDay, 20));
      for (const width of WIDTHS) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 2, mobile: width < 1000 });
        for (const theme of THEMES) {
          await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await settle(150);
          const box = await site.evaluate<any>(`(() => {
            const line = [...(${card}?.querySelectorAll("[role=alert], .account-note, .account-error") ?? [])].find((el) => el.textContent.includes(${js(TOO_LONG)}));
            if (!line) return null;
            line.scrollIntoView({ block: "center" });
            const r = line.getBoundingClientRect();
            const style = getComputedStyle(line);
            let back = "rgba(0, 0, 0, 0)";
            for (let el = line; el && back === "rgba(0, 0, 0, 0)"; el = el.parentElement) back = getComputedStyle(el).backgroundColor;
            return { left: r.left, right: r.right, shown: r.width > 0 && r.height > 0, page: document.documentElement.scrollWidth, color: style.color, back };
          })()`);
          assert.ok(box, `the two-week line at ${width}px ${theme}: on screen`);
          assert.ok(box.shown && box.left >= 0 && box.right <= width + 0.5, `the two-week line at ${width}px ${theme}: inside the viewport (${js(box)})`);
          assert.ok(box.page <= width, `at ${width}px ${theme}: no sideways scroll (${box.page} > ${width})`);
          assert.notEqual(box.color, box.back, `the two-week line at ${width}px ${theme}: readable against its background`);
        }
      }
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    });
  }
} catch (error) {
  failed += 1;
  console.log(`FAIL check:guest-pass-cap could not finish: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await site?.close().catch(() => {});
  await worker.dispose();
}

if (failed > 0) {
  console.log(`check:guest-pass-cap: ${failed} failed`);
  process.exit(1);
}
console.log("check:guest-pass-cap passed");
