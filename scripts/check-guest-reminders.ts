import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SongContent } from "../src/band-library-model.ts";
import { APP_NAME } from "../src/data-kinds.ts";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { chordAnchors, type Row } from "./chord-anchors.ts";
import { openSite } from "./chrome.ts";

/**
 * signin-guest-reminders (docs/PLAN-signin-guest.md 4.5, Terry decisions 4 and 8):
 * In-app reminders at 1 day and 1 hour before a guest pass ends, each with Create account and a sticky dismiss ✕,
 * one line under the header on gig view and stage (never over the chart), and the ended screen at 7 days.
 * Driven in headless Chrome against a real local Worker, shifting the phone's clock with no real waiting.
 * Case names match the evidence checklist in the cook brief.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const GUEST_KEY = "leadSheetsGuest";
const SIGN_IN = ".account-sheet[data-step]";

const oneDayWords = (gig: string) => `Your guest pass for ${gig} ends in 1 day. Create an account to keep using ${APP_NAME} after that.`;
const oneHourWords = (gig: string) => `Your guest pass for ${gig} ends in 1 hour. Create an account to keep using ${APP_NAME} after that.`;
const endedWords = (band: string) => `Your 7 days with ${band} are up. Create an account to keep using ${APP_NAME}. To see that gig again, ask the band for a new invite.`;

type Seed = { songs: (SongContent & { id: number; title: string })[] };
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as Seed;
const chart = (index: number, title: string): SongContent => {
  const { id: _id, ...song } = seed.songs[index];
  return { ...song, title, body: [{ heading: "Tag", lines: [{ chords: "G      D", lyrics: `${title} tag line` }] }, ...song.body] };
};

let failed = 0;
/** `CHECK_ONLY="one day,on stage"` runs only those cases (for a red or green proof of one finding); unset runs all. */
const only = process.env.CHECK_ONLY?.split(",").map((name) => name.trim()).filter(Boolean) ?? [];
async function check(name: string, run: () => Promise<void>) {
  if (only.length > 0 && !only.includes(name)) return;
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
const newPassId = () => `pass_${randomBytes(16).toString("base64url")}`;
const today = () => new Date().toLocaleDateString("en-CA");

type Message = { kind: string; [key: string]: any };
type Socket = { ws: WebSocket; messages: Message[]; opened: boolean };
function openSocket(phone: Phone, room: string, origin: string): Promise<Socket> {
  const ws = new WebSocket(phone.socketUrl(room), { headers: { origin, cookie: phone.cookie } } as unknown as string[]);
  const messages: Message[] = [];
  ws.addEventListener("message", (event) => messages.push(JSON.parse(String(event.data))));
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ws, messages, opened: false }), 5000);
    ws.addEventListener("message", () => (clearTimeout(timer), resolve({ ws, messages, opened: true })), { once: true });
    ws.addEventListener("close", () => (clearTimeout(timer), resolve({ ws, messages, opened: false })), { once: true });
  });
}
async function heard(socket: Socket, match: (message: Message) => boolean, what: string, ms = 5000): Promise<Message> {
  for (const end = Date.now() + ms; Date.now() < end; await settle(50)) {
    const found = socket.messages.find(match);
    if (found) return found;
  }
  throw new Error(`timed out waiting for ${what} (heard ${js(socket.messages.map((m) => m.kind))})`);
}

let apiBase = "";
const site = await openSite(root, "check-guest-reminders", () => apiBase).catch((error: Error) => {
  console.log(`FAIL the browser checks could start: ${error.message.split("\n")[0]}`);
  process.exit(1);
});
const origin = site.origin.replace("127.0.0.1", "localhost");
const apiVars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
const started = await startApi(apiVars);
apiBase = started.base;

async function setupBand(bandName: string, gigName: string, secondGigName?: string) {
  const terry = await passwordPlayer(started.base, origin, "Terry Bass", `terry${randomBytes(3).toString("hex")}`);
  const bandId = ok(await terry.call("/api/bands/create", { name: bandName }), `create ${bandName}`).bandId as string;
  const share = async (title: string, index: number) =>
    ok(await terry.call("/api/bands/library/share-song", { bandId, song: chart(index, title), choice: "public", localId: null }), `share ${title}`).songId as string;
  const songIds = [await share("Elks Opener", 0), await share("Elks Closer", 1)];
  const setlistId = ok(await terry.call("/api/bands/library/share-setlist", { bandId, name: "Friday set", songIds, tags: [], choice: "public", localId: null }), "share Friday set").setlistId as string;
  const gigId = ok(await terry.call("/api/bands/gig/plan", { bandId, setlistId, name: gigName, date: today(), lineup: [terry.userId], leader: terry.userId }), `plan ${gigName}`).gig.gigId as string;
  const gigId2 = secondGigName
    ? (ok(await terry.call("/api/bands/gig/plan", { bandId, setlistId, name: secondGigName, date: today(), lineup: [terry.userId], leader: terry.userId }), `plan ${secondGigName}`).gig.gigId as string)
    : "";
  const makePass = async (name: string, targetGig = gigId) =>
    ok(await terry.call("/api/bands/guests/create", { bandId, gigId: targetGig, passId: newPassId(), name, canSeeChat: false, canSeeSetlists: false }), `pass for ${name}`) as {
      code: string;
      link: string;
      pass: { passId: string };
    };
  return { terry, bandId, gigId, gigId2, songIds, bandName, gigName, secondGigName: secondGigName ?? "", makePass };
}

try {
  const world = await setupBand("The Blue Notes", "Friday at the Elks", "Saturday Jazz");
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const RealDate = Date;
      const realNow = RealDate.now.bind(RealDate);
      const shift = () => Number(window.__clockShift || 0);
      class ShiftedDate extends RealDate {
        constructor(...args) {
          if (args.length === 0) super(realNow() + shift());
          else super(...args);
        }
        static now() { return realNow() + shift(); }
      }
      window.Date = ShiftedDate;
      window.__fetches = [];
      const realFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = typeof input === "string" ? input : input?.url ?? String(input);
        window.__fetches.push({ url, at: ShiftedDate.now() });
        return realFetch(input, init);
      };
    })();`,
  });

  let clockScriptId: string | null = null;
  const setClockShift = async (ms: number) => {
    if (clockScriptId) await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: clockScriptId });
    const res = await site.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__clockShift = ${Math.round(ms)};` });
    clockScriptId = res.identifier;
    await site.evaluate(`window.__clockShift = ${Math.round(ms)};`).catch(() => {});
  };
  /** Shifts the phone's clock so `expiresAt - Date.now() === leftMs`. */
  const setTimeLeft = async (expiresAt: number, leftMs: number) => {
    const realNow = Date.now();
    await setClockShift(expiresAt - realNow - leftMs);
  };

  const waitFor = async (expression: string, what: string, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle(80)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
    throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.href").catch(() => "?")}`);
  };
  const bodyText = () => site.evaluate<string>(`document.body.textContent ?? ""`);
  const guestRecord = () => site.evaluate<any>(`JSON.parse(localStorage.getItem(${js(GUEST_KEY)}) ?? "null")`);
  const packsOnPhone = () =>
    site.evaluate<{ gig: { gigId: string } }[]>(`(async () => {
      if (!(await indexedDB.databases()).some((db) => db.name === "mls-phone")) return [];
      const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      try {
        if (!db.objectStoreNames.contains("gigPacks")) return [];
        return await new Promise((done, fail) => { const r = db.transaction("gigPacks").objectStore("gigPacks").getAll(); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      } finally { db.close(); }
    })()`);
  const tap = async (start: string, scope = "document") => {
    const tapped = await site.evaluate<boolean>(`(() => { const el = [...(${scope}?.querySelectorAll("button, a") ?? [])].find((b) => b.textContent.trim().startsWith(${js(start)}) && !b.disabled); el?.click(); return !!el; })()`);
    assert.ok(tapped, `a button starting ${js(start)} to tap`);
    await settle();
  };
  const passSheet = `document.querySelector(".guest-pass-sheet")`;
  const gigView = (id = world.gigId) => `document.querySelector(${js(`.gig-view[data-gig="${id}"]`)})`;
  const guestHome = `document.querySelector(".guest-home")`;
  const reminderSel = `.guest-reminder`;

  const fresh = async () => {
    await setClockShift(0);
    await site.send("Network.setBlockedURLs", { urls: [] });
    await site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "no-preference" }] });
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    // Re-pin (signin-wall-on): a new phone with no account and no pass opens on the sign-in wall, not the library.
    await waitFor(`(() => { const sheet = document.querySelector(${js(SIGN_IN)}); return sheet?.dataset.step === "start" && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`, "the sign-in wall on a new phone");
  };

  const joinGuest = async (link: string, targetGig = world.gigId, download = true) => {
    await site.send("Page.navigate", { url: link });
    await waitFor(`!!${passSheet} && (${passSheet}.textContent ?? "").includes("Join ")`, "the pass sheet");
    await tap("Join as a guest", passSheet);
    await waitFor(`location.hash === ${js(`#/gig/${world.bandId}/${targetGig}`)} && !!${gigView(targetGig)}`, "the gig view after Join");
    if (download) {
      await waitFor(`[...(${gigView(targetGig)}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Get ready") || (${gigView(targetGig)}?.textContent ?? "").includes("Elks Opener")`, "Get ready or songs");
      if (!(await site.evaluate<boolean>(`(${gigView(targetGig)}?.textContent ?? "").includes("Elks Opener")`))) await tap("Get ready", gigView(targetGig));
      await waitFor(`(${gigView(targetGig)}?.textContent ?? "").includes("Elks Opener")`, "songs downloaded");
    }
    const rec = await guestRecord();
    const pass = rec?.passes?.find((p: any) => p.gigId === targetGig);
    assert.ok(pass && typeof pass.expiresAt === "number", "pass stored with numeric expiresAt");
    return pass.expiresAt as number;
  };

  let navN = 0;
  const openAt = async (hash: string, offline = false) => {
    navN += 1;
    await site.send("Network.setBlockedURLs", { urls: offline ? ["*/api/*", "*/c/*"] : [] });
    await site.send("Page.navigate", { url: `${origin}/?r=${navN}${hash}` });
  };

  const reminderTexts = () => site.evaluate<string[]>(`[...document.querySelectorAll(${js(reminderSel)})].map((el) => (el.querySelector(".guest-reminder-text") ?? el).textContent.trim())`);

  const sheetRows = () =>
    site.evaluate<Row[]>(`[...document.querySelectorAll(".chart .pair")].filter((pair) => pair.querySelector(".chords")?.firstChild && pair.querySelector(".lyrics")?.firstChild).map((pair) => {
      const chords = pair.querySelector(".chords");
      const lyrics = pair.querySelector(".lyrics");
      const range = (node, from, to) => { const r = document.createRange(); r.setStart(node, from); r.setEnd(node, to); return r.getBoundingClientRect(); };
      const text = chords.textContent;
      const lyric = lyrics.textContent;
      const left = lyrics.getBoundingClientRect().left;
      const advance = range(lyrics.firstChild, 0, lyric.length).width / lyric.length;
      return { chords: text, lyrics: lyric, at: [...text.matchAll(/\\S+/g)].map((chord) => Math.round((range(chords.firstChild, chord.index, chord.index + 1).left - left) / advance)) };
    })`);

  // ---------------------------------------------------------------------------
  // 1. "one day": 25h no reminder, 24h+1s no reminder, 24h-1s 1-day reminder on guest home & gig view,
  //    Create account opens sign-in sheet, two passes with different ends each name their own gig.
  // ---------------------------------------------------------------------------
  await check("one day", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("OneDay")).link);

    // 25 hours left: no reminder on guest home or gig view.
    await setTimeLeft(ends, 25 * HOUR_MS);
    await openAt("#/songs");
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "guest home at 25h");
    assert.deepEqual(await reminderTexts(), [], "no reminder at 25 hours left on guest home");
    await openAt(`#/gig/${world.bandId}/${world.gigId}`);
    await waitFor(`!!${gigView()} && (${gigView()}.textContent ?? "").includes("Elks Opener")`, "gig view at 25h");
    assert.deepEqual(await reminderTexts(), [], "no reminder at 25 hours left on gig view");

    // Timing lower bound: 24h + 1s -> not shown.
    await setTimeLeft(ends, DAY_MS + 1000);
    await openAt("#/songs");
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "guest home at 24h+1s");
    assert.deepEqual(await reminderTexts(), [], "not shown at 24 h + 1 s");

    // Timing upper bound: 24h - 1s -> 1-day line shown on guest home (above gig rows) and gig view (under header).
    await setTimeLeft(ends, DAY_MS - 1000);
    await openAt("#/songs");
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 1`, "1-day reminder on guest home");
    assert.deepEqual(await reminderTexts(), [oneDayWords("Friday at the Elks")], "exact 1-day text on guest home");
    const aboveRows = await site.evaluate<boolean>(`(() => {
      const rem = document.querySelector(${js(reminderSel)})?.getBoundingClientRect();
      const list = document.querySelector(".guest-home-list")?.getBoundingClientRect();
      return !!rem && !!list && rem.bottom <= list.top + 1;
    })()`);
    assert.ok(aboveRows, "reminder notice sits above the gig rows on guest home");
    // Create account button opens the normal sign-in screen.
    await tap("Create account", `document.querySelector(${js(reminderSel)})`);
    await waitFor(`!!document.querySelector(${js(SIGN_IN)})`, "sign-in screen opened from guest home reminder");
    await app.click("✕", `document.querySelector(${js(SIGN_IN)})?.querySelector(".account-top")`);
    await waitFor(`!document.querySelector(${js(SIGN_IN)})`, "sign-in screen closed");

    // On gig view: one line under header, with Create account button opening sign-in.
    await openAt(`#/gig/${world.bandId}/${world.gigId}`);
    await waitFor(`!!${gigView()} && document.querySelectorAll(${js(reminderSel)}).length === 1`, "1-day reminder on gig view");
    assert.deepEqual(await reminderTexts(), [oneDayWords("Friday at the Elks")], "exact 1-day text on gig view");
    await tap("Create account", `document.querySelector(${js(reminderSel)})`);
    await waitFor(`!!document.querySelector(${js(SIGN_IN)})`, "sign-in screen opened from gig view reminder");
    await app.click("✕", `document.querySelector(${js(SIGN_IN)})?.querySelector(".account-top")`);

    // Two passes on one phone with different ends: each gig's reminder names its own gig.
    await setClockShift(0);
    const ends2 = await joinGuest((await world.makePass("SecondGig", world.gigId2)).link, world.gigId2);
    // Give gig 1 12h left (1-day reminder) and gig 2 30m left (1-hour reminder) by updating stored pass ends.
    const nowReal = Date.now();
    await site.evaluate(`(() => {
      const rec = JSON.parse(localStorage.getItem(${js(GUEST_KEY)}));
      for (const p of rec.passes) {
        if (p.gigId === ${js(world.gigId)}) p.expiresAt = ${nowReal + 12 * HOUR_MS};
        if (p.gigId === ${js(world.gigId2)}) p.expiresAt = ${nowReal + 30 * 60 * 1000};
      }
      localStorage.setItem(${js(GUEST_KEY)}, JSON.stringify(rec));
    })()`);
    assert.ok(ends2 > 0);
    await openAt(`#/gig/${world.bandId}/${world.gigId}`);
    await waitFor(`!!${gigView(world.gigId)} && document.querySelectorAll(${js(reminderSel)}).length === 1`, "gig 1 reminder");
    assert.deepEqual(await reminderTexts(), [oneDayWords("Friday at the Elks")], "gig 1 names Friday at the Elks");
    await openAt(`#/gig/${world.bandId}/${world.gigId2}`);
    await waitFor(`!!${gigView(world.gigId2)} && document.querySelectorAll(${js(reminderSel)}).length === 1`, "gig 2 reminder");
    assert.deepEqual(await reminderTexts(), [oneHourWords("Saturday Jazz")], "gig 2 names Saturday Jazz");
    await openAt("#/songs");
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 2`, "both reminders on guest home");
    const homeReminders = await reminderTexts();
    assert.ok(homeReminders.includes(oneDayWords("Friday at the Elks")), "guest home names Friday at the Elks");
    assert.ok(homeReminders.includes(oneHourWords("Saturday Jazz")), "guest home names Saturday Jazz");
  });

  // ---------------------------------------------------------------------------
  // 2. "one hour": 1h+1s still 1-day, 1h-1s / 59m shows 1-hour, closed 30h -> 30m shows 1-hour not 1-day,
  //    and returning to screen (visibilitychange) recomputes reminder.
  // ---------------------------------------------------------------------------
  await check("one hour", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("OneHour")).link);

    // 1h + 1s: still 1-day, not 1-hour.
    await setTimeLeft(ends, HOUR_MS + 1000);
    await openAt("#/songs");
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 1`, "1-day at 1h+1s");
    assert.deepEqual(await reminderTexts(), [oneDayWords("Friday at the Elks")], "at 1 h + 1 s still shows 1-day");

    // 1h - 1s (59m59s): 1-hour reminder on guest home and gig view.
    await setTimeLeft(ends, HOUR_MS - 1000);
    await openAt("#/songs");
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 1`, "1-hour at 1h-1s on guest home");
    assert.deepEqual(await reminderTexts(), [oneHourWords("Friday at the Elks")], "at 1 h - 1 s shows 1-hour on guest home");

    await setTimeLeft(ends, 59 * 60 * 1000);
    await openAt(`#/gig/${world.bandId}/${world.gigId}`);
    await waitFor(`!!${gigView()} && document.querySelectorAll(${js(reminderSel)}).length === 1`, "1-hour at 59m on gig view");
    assert.deepEqual(await reminderTexts(), [oneHourWords("Friday at the Elks")], "at 59m shows 1-hour on gig view");

    // App closed from 30 hours left to 30 minutes left: next open shows 1-hour, not 1-day.
    await setTimeLeft(ends, 30 * HOUR_MS);
    await openAt("#/songs");
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "guest home at 30h");
    assert.deepEqual(await reminderTexts(), [], "no reminder at 30h");
    await site.send("Page.navigate", { url: "about:blank" });
    await setTimeLeft(ends, 30 * 60 * 1000);
    await openAt("#/songs");
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 1`, "reminder after reopening at 30m");
    assert.deepEqual(await reminderTexts(), [oneHourWords("Friday at the Elks")], "closed 30h -> 30m shows 1-hour line, not 1-day");

    // Returning to the screen (visibilitychange) recomputes without reload.
    await setTimeLeft(ends, 25 * HOUR_MS);
    await openAt("#/songs");
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "guest home at 25h before visibilitychange");
    assert.deepEqual(await reminderTexts(), [], "no reminder before visibilitychange");
    await setTimeLeft(ends, 45 * 60 * 1000);
    await site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 1`, "reminder after visibilitychange");
    assert.deepEqual(await reminderTexts(), [oneHourWords("Friday at the Elks")], "visibilitychange shows current 1-hour reminder");
  });

  // ---------------------------------------------------------------------------
  // 3. "while open": threshold passes while gig view is open -> line appears with no reload and no tap,
  //    and the chart/content below moves by no more than the line's own height.
  // ---------------------------------------------------------------------------
  await check("while open", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("WhileOpen")).link);

    // 24h + 1.5s left on gig view: starts with no reminder, crosses 24h threshold in ~1.5s with no reload/tap.
    await setTimeLeft(ends, DAY_MS + 1500);
    await openAt(`#/gig/${world.bandId}/${world.gigId}`);
    await waitFor(`!!${gigView()} && (${gigView()}.textContent ?? "").includes("Elks Opener")`, "gig view before 24h threshold");
    assert.deepEqual(await reminderTexts(), [], "no reminder just before 24h threshold");
    const beforeTop = await site.evaluate<number>(`document.querySelector(".gig-now").getBoundingClientRect().top`);
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 1`, "1-day reminder appears while open without reload/tap", 6000);
    assert.deepEqual(await reminderTexts(), [oneDayWords("Friday at the Elks")], "1-day line appeared while open");
    const after = await site.evaluate<{ top: number; barHeight: number; headerBottom: number; barTop: number }>(`(() => ({
      top: document.querySelector(".gig-now").getBoundingClientRect().top,
      barHeight: document.querySelector(${js(reminderSel)}).getBoundingClientRect().height,
      headerBottom: document.querySelector(".shell-header").getBoundingClientRect().bottom,
      barTop: document.querySelector(${js(reminderSel)}).getBoundingClientRect().top,
    }))()`);
    const shift = Math.abs(after.top - beforeTop);
    assert.ok(shift <= after.barHeight + 1, `content moved ${shift.toFixed(1)} px <= reminder height ${after.barHeight.toFixed(1)} px`);
    assert.ok(after.barTop >= after.headerBottom - 1, "reminder sits under the header");

    // 1h + 1.5s left while open -> transitions to 1-hour reminder with no reload/tap.
    await setTimeLeft(ends, HOUR_MS + 1500);
    await openAt(`#/gig/${world.bandId}/${world.gigId}`);
    await waitFor(`document.querySelector(${js(reminderSel)})?.dataset.reminder === "1d"`, "1-day before 1h threshold");
    await waitFor(`document.querySelector(${js(reminderSel)})?.dataset.reminder === "1h"`, "1-hour appears while open without reload/tap", 6000);
    assert.deepEqual(await reminderTexts(), [oneHourWords("Friday at the Elks")], "1-hour line appeared while open");
  });

  // ---------------------------------------------------------------------------
  // 4. "on stage": live gig on stage with 30m left -> one line under header, never a sheet or over chart,
  //    first chord still anchored over its syllable, Create account opens sign-in sheet.
  // ---------------------------------------------------------------------------
  await check("on stage", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("OnStage")).link);

    // Measure baseline chord anchors on stage at 48h left (no reminder).
    await setTimeLeft(ends, 48 * HOUR_MS);
    await openAt(`#/gig/${world.bandId}/${world.gigId}/0`);
    await waitFor(`document.querySelectorAll(".chart .pair").length > 0`, "stage chart baseline");
    const baselineAnchors = chordAnchors(await sheetRows());
    assert.ok(baselineAnchors.length > 0, "chart has chord anchors");

    // Start the gig live on the real Worker so the guest is in a real live gig on stage.
    const terryRoom = await openSocket(world.terry, world.bandId, origin);
    try {
      assert.ok(terryRoom.opened, "Terry opens band room");
      await heard(terryRoom, (m) => m.kind === "hello", "Terry hello");
      terryRoom.ws.send(js({ kind: "join-gig", gigId: world.gigId }));
      await heard(terryRoom, (m) => m.kind === "gig" && m.gigId === world.gigId, "Terry joined gig");
      const now = Date.now();
      const liveState = {
        gigId: world.gigId,
        leader: world.terry.userId,
        admin: world.terry.userId,
        backup: null,
        lineup: [world.terry.userId],
        route: "auto",
        scrollAlong: false,
        claim: "admin",
        rev: 0,
        epoch: 0,
        status: "live",
        order: [{ at: now, value: world.songIds }],
        current: [{ at: now, value: world.songIds[0] }],
        section: [{ at: now, value: null }],
        click: [{ at: now, value: null }],
        scroll: [{ at: now, value: null }],
        handoff: null,
        changedAt: now,
        recentOps: [],
        last: null,
      };
      terryRoom.ws.send(js({ kind: "gig-start", state: liveState, at: now }));
      await settle(300);

      // Open stage with 30 minutes left while gig is live.
      await setTimeLeft(ends, 30 * 60 * 1000);
      await openAt(`#/gig/${world.bandId}/${world.gigId}/0`);
      await waitFor(`document.querySelectorAll(".chart .pair").length > 0 && document.querySelectorAll(${js(reminderSel)}).length === 1`, "stage chart and 1-hour reminder");
      assert.deepEqual(await reminderTexts(), [oneHourWords("Friday at the Elks")], "1-hour reminder on stage");
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(${js(SIGN_IN)})`), false, "no sign-in sheet opened over chart");

      const layout = await site.evaluate<{
        barTop: number;
        barBottom: number;
        barHeight: number;
        textHeight: number;
        lineHeight: number;
        headerBottom: number;
        scrollTop: number;
        chartTop: number;
      }>(`(() => {
        const bar = document.querySelector(${js(reminderSel)});
        const txt = bar.querySelector(".guest-reminder-text") ?? bar;
        const r = bar.getBoundingClientRect();
        const tr = txt.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(txt).lineHeight) || 20;
        return {
          barTop: r.top,
          barBottom: r.bottom,
          barHeight: r.height,
          textHeight: tr.height,
          lineHeight: lh,
          headerBottom: document.querySelector(".shell-header").getBoundingClientRect().bottom,
          scrollTop: document.getElementById("sheet-scroll").getBoundingClientRect().top,
          chartTop: document.getElementById("chord-section").getBoundingClientRect().top,
        };
      })()`);
      assert.ok(layout.barTop >= layout.headerBottom - 1, "stage reminder sits under the header");
      assert.ok(layout.barBottom <= layout.scrollTop + 1, "stage reminder never sits over #sheet-scroll");
      assert.ok(layout.barBottom <= layout.chartTop + 1, "stage reminder never sits over the chart");
      assert.ok(layout.barHeight <= 64, `stage reminder is one compact strip (${layout.barHeight}px)`);
      // Directly under the header even with the live gig's strip mounted beside it (self-check P3).
      await settle(500);
      const under = await site.evaluate<string>(`(() => { const prev = document.querySelector(${js(reminderSel)}).previousElementSibling; return prev?.matches(".shell-header") || prev?.querySelector(".shell-header") ? "header" : (prev?.className ?? ""); })()`);
      assert.equal(under, "header", "the bar sits right after the header");

      const stageAnchors = chordAnchors(await sheetRows());
      assert.equal(stageAnchors[0], baselineAnchors[0], `first chord still over its syllable (${stageAnchors[0]} vs ${baselineAnchors[0]})`);
      assert.deepEqual(stageAnchors, baselineAnchors, "every chord anchor matches baseline");

      // Create account on stage opens the normal sign-in screen.
      await tap("Create account", `document.querySelector(${js(reminderSel)})`);
      await waitFor(`!!document.querySelector(${js(SIGN_IN)})`, "sign-in screen opened from stage reminder");
      await app.click("✕", `document.querySelector(${js(SIGN_IN)})?.querySelector(".account-top")`);
      await waitFor(`!document.querySelector(${js(SIGN_IN)})`, "sign-in screen closed back to stage");
    } finally {
      terryRoom.ws.close();
    }
  });

  // ---------------------------------------------------------------------------
  // 5. "dismissed": dismiss 1-day stays gone after reload; 1-hour still appears; dismiss 1-hour sticks too.
  // ---------------------------------------------------------------------------
  await check("dismissed", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("Dismissed")).link);

    await setTimeLeft(ends, 20 * HOUR_MS);
    await openAt("#/songs");
    await waitFor(`document.querySelector(${js(reminderSel)})?.dataset.reminder === "1d"`, "1-day reminder before dismiss");
    await tap("✕", `document.querySelector(${js(reminderSel)})`);
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 0`, "1-day reminder dismissed immediately");
    const rec1 = await guestRecord();
    assert.ok(rec1?.passes?.[0]?.dismissed?.includes("1d"), "dismissed 1d stored in leadSheetsGuest");

    // Stays gone after reload on guest home and gig view.
    await openAt("#/songs");
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "guest home after reload");
    assert.deepEqual(await reminderTexts(), [], "1-day stays gone after reload on guest home");
    await openAt(`#/gig/${world.bandId}/${world.gigId}`);
    await waitFor(`!!${gigView()} && (${gigView()}.textContent ?? "").includes("Elks Opener")`, "gig view after reload");
    assert.deepEqual(await reminderTexts(), [], "1-day stays gone after reload on gig view");

    // 1-hour reminder still comes!
    await setTimeLeft(ends, 59 * 60 * 1000);
    await openAt("#/songs");
    await waitFor(`document.querySelector(${js(reminderSel)})?.dataset.reminder === "1h"`, "1-hour reminder still comes after 1-day dismissed");
    assert.deepEqual(await reminderTexts(), [oneHourWords("Friday at the Elks")], "1-hour line appears");
    await tap("✕", `document.querySelector(${js(reminderSel)})`);
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 0`, "1-hour dismissed");
    await openAt("#/songs");
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "guest home after 1-hour dismiss reload");
    assert.deepEqual(await reminderTexts(), [], "1-hour stays gone after reload");
  });

  // ---------------------------------------------------------------------------
  // 6. "seven days up": timing bound around end, charts gone, ended line on guest home naming band
  //    and saying a new invite is needed, nothing inside sign-in sheet, Create account opens sign-in.
  // ---------------------------------------------------------------------------
  await check("seven days up", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("SevenDays")).link);

    // 1 second before end: pass still live, charts still on phone.
    await setTimeLeft(ends, 1500);
    await openAt("#/songs");
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "still live just before end");

    // Closed past the end (1 second past expiresAt): next open drops charts/record and shows ended state.
    await site.send("Page.navigate", { url: "about:blank" });
    await setTimeLeft(ends, -1000);
    await openAt("#/songs");
    await waitFor(`(${guestHome}?.textContent ?? "").includes(${js(endedWords("The Blue Notes"))})`, "ended state on guest home");
    assert.equal(await site.evaluate<boolean>(`!!document.querySelector(${js(SIGN_IN)})`), false, "sign-in sheet not auto-opened");
    assert.ok(!(await bodyText()).includes("Elks Opener"), "charts gone from screen");
    assert.ok(!(await bodyText()).includes("Friday at the Elks"), "ended gig not listed");
    assert.equal((await packsOnPhone()).length, 0, "pack deleted from IndexedDB");
    await waitFor(`((JSON.parse(localStorage.getItem(${js(GUEST_KEY)}) ?? "null")?.passes ?? []).length) === 0`, "pass removed from leadSheetsGuest");

    // Tapping Create account opens the normal sign-in screen, with nothing custom drawn inside it.
    await tap("Create account", guestHome);
    await waitFor(`!!document.querySelector(${js(SIGN_IN)})`, "Create account opens normal sign-in screen");
    const sheetText = await site.evaluate<string>(`document.querySelector(${js(SIGN_IN)}).textContent`);
    assert.ok(!sheetText.includes("Your 7 days with"), "nothing of the ended line is drawn inside the sign-in sheet");
    await app.click("✕", `document.querySelector(${js(SIGN_IN)})?.querySelector(".account-top")`);
  });

  // ---------------------------------------------------------------------------
  // 7. "no signal": all reminder stages, dismiss, and ended state work with network blocked and 0 reminder requests.
  // ---------------------------------------------------------------------------
  await check("no signal", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("OfflineReminders")).link);

    const checkNoReminderRequests = async (step: string) => {
      const urls = await site.evaluate<string[]>(`(window.__fetches ?? []).map((f) => f.url)`);
      const reminderUrls = urls.filter((u) => /remind|notif|push|guest/i.test(u));
      assert.deepEqual(reminderUrls, [], `no reminder/guest request sent at ${step} (saw ${js(urls)})`);
    };

    // 25h offline: no reminder.
    await setTimeLeft(ends, 25 * HOUR_MS);
    await openAt("#/songs", true);
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "guest home offline at 25h");
    assert.deepEqual(await reminderTexts(), [], "offline 25h: no reminder");
    await checkNoReminderRequests("offline 25h");

    // 24h - 1s offline: 1-day reminder on guest home & gig view, dismiss sticks offline.
    await setTimeLeft(ends, DAY_MS - 1000);
    await openAt("#/songs", true);
    await waitFor(`document.querySelector(${js(reminderSel)})?.dataset.reminder === "1d"`, "offline 1-day on guest home");
    assert.deepEqual(await reminderTexts(), [oneDayWords("Friday at the Elks")], "offline 1-day wording");
    await checkNoReminderRequests("offline 1-day guest home");

    await openAt(`#/gig/${world.bandId}/${world.gigId}`, true);
    await waitFor(`!!${gigView()} && document.querySelector(${js(reminderSel)})?.dataset.reminder === "1d"`, "offline 1-day on gig view");
    await tap("✕", `document.querySelector(${js(reminderSel)})`);
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 0`, "offline dismiss");
    await openAt("#/songs", true);
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "offline reload after dismiss");
    assert.deepEqual(await reminderTexts(), [], "offline dismiss stuck");
    await checkNoReminderRequests("offline after dismiss");

    // 59m offline: 1-hour reminder on guest home and stage.
    await setTimeLeft(ends, 59 * 60 * 1000);
    await openAt(`#/gig/${world.bandId}/${world.gigId}/0`, true);
    await waitFor(`document.querySelectorAll(".chart .pair").length > 0 && document.querySelector(${js(reminderSel)})?.dataset.reminder === "1h"`, "offline 1-hour on stage");
    assert.deepEqual(await reminderTexts(), [oneHourWords("Friday at the Elks")], "offline 1-hour wording on stage");
    await checkNoReminderRequests("offline 1-hour stage");

    // Past end offline: charts gone, ended line on guest home, 0 reminder requests.
    await site.send("Page.navigate", { url: "about:blank" });
    await setTimeLeft(ends, -1000);
    await openAt("#/songs", true);
    await waitFor(`(${guestHome}?.textContent ?? "").includes(${js(endedWords("The Blue Notes"))})`, "offline ended state on guest home");
    assert.equal((await packsOnPhone()).length, 0, "offline ended pack deleted");
    await checkNoReminderRequests("offline ended");
  });

  // ---------------------------------------------------------------------------
  // 8. "broken end": missing or non-number expiresAt shows no reminder and no crash;
  //    a valid pass beside it still works.
  // ---------------------------------------------------------------------------
  await check("broken end", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("BrokenEnd")).link);
    const liveRec = await guestRecord();

    // Only broken pass records: no crash, no reminder.
    await site.evaluate(`localStorage.setItem(${js(GUEST_KEY)}, ${js(
      JSON.stringify({
        guestId: liveRec.guestId,
        claimKey: liveRec.claimKey,
        passes: [
          { bandId: world.bandId, gigId: "gig_missing", bandName: "The Blue Notes", gigName: "Missing End", acceptedAt: 1, dismissed: [] },
          { bandId: world.bandId, gigId: "gig_str", bandName: "The Blue Notes", gigName: "String End", acceptedAt: 1, expiresAt: "tomorrow", dismissed: [] },
          { bandId: world.bandId, gigId: "gig_null", bandName: "The Blue Notes", gigName: "Null End", acceptedAt: 1, expiresAt: null, dismissed: [] },
        ],
      }),
    )})`);
    await openAt("#/songs");
    // Re-pin (signin-wall-on): with no live pass (only broken records) and no account, the phone is walled: the sign-in wall, not the library.
    await waitFor(`(() => { const sheet = document.querySelector(${js(SIGN_IN)}); return sheet?.dataset.step === "start" && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`, "the sign-in wall with only broken pass records");
    await settle(300);
    assert.deepEqual(await site.evaluate<string[]>("window.__errors ?? []"), [], "no errors with broken pass records");
    assert.deepEqual(await reminderTexts(), [], "no reminder for broken pass records");

    // Broken pass alongside a real pass at 12h left: no crash, only the valid pass shows its reminder.
    await site.evaluate(`localStorage.setItem(${js(GUEST_KEY)}, ${js(
      JSON.stringify({
        guestId: liveRec.guestId,
        claimKey: liveRec.claimKey,
        passes: [
          { bandId: world.bandId, gigId: "gig_str", bandName: "The Blue Notes", gigName: "String End", acceptedAt: 1, expiresAt: "bad", dismissed: [] },
          liveRec.passes[0],
        ],
      }),
    )})`);
    await setTimeLeft(ends, 12 * HOUR_MS);
    await openAt("#/songs");
    await waitFor(`document.querySelectorAll(${js(reminderSel)}).length === 1`, "valid pass reminder beside broken record");
    assert.deepEqual(await site.evaluate<string[]>("window.__errors ?? []"), [], "no errors with mixed broken+valid records");
    assert.deepEqual(await reminderTexts(), [oneDayWords("Friday at the Elks")], "only valid pass shows reminder");

    // The broken pass's own gig view reads its record directly, with no live filter in between: still no line, no error.
    await openAt(`#/gig/${world.bandId}/gig_str`);
    await waitFor(`!!${gigView("gig_str")}`, "the broken pass's gig view");
    await settle(500);
    assert.deepEqual(await reminderTexts(), [], "no reminder on the gig view of a pass whose end is not a number");
    assert.deepEqual(await site.evaluate<string[]>("window.__errors ?? []"), [], "no errors on the broken pass's gig view");
  });

  // ---------------------------------------------------------------------------
  // 9. "screens": 360/390/768/1024/1280 px, light and dark, reduced motion on and off;
  //    one compact strip at 360 px on gig view & stage (two text lines at most, beside the 44 px buttons), 44 px buttons, theme tokens only, no gradients/glows/glass.
  // ---------------------------------------------------------------------------
  await check("screens", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("Screens")).link);
    await setTimeLeft(ends, 30 * 60 * 1000);

    const measure = () =>
      site.evaluate<{
        page: number;
        width: number;
        bg: string;
        remBg: string;
        small: string[];
        fancy: string[];
        textHeight: number;
        lineHeight: number;
        barHeight: number;
        hasBar: boolean;
      }>(`(() => {
        const rem = document.querySelector(${js(reminderSel)});
        const txt = rem?.querySelector(".guest-reminder-text");
        const small = [...(rem?.querySelectorAll("button, a") ?? [])]
          .filter((el) => { const r = el.getBoundingClientRect(); return r.width < 43.5 || r.height < 43.5; })
          .map((el) => el.textContent.trim() + " " + Math.round(el.getBoundingClientRect().width) + "x" + Math.round(el.getBoundingClientRect().height));
        const fancy = rem
          ? [rem, ...rem.querySelectorAll("*")].filter((el) => {
              const s = getComputedStyle(el);
              return s.backgroundImage !== "none" || (s.backdropFilter && s.backdropFilter !== "none") || s.boxShadow !== "none";
            }).map((el) => el.className)
          : [];
        const lineHeight = txt ? parseFloat(getComputedStyle(txt).lineHeight) || 20 : 20;
        return {
          page: document.documentElement.scrollWidth,
          width: innerWidth,
          bg: getComputedStyle(document.body).backgroundColor,
          remBg: rem ? getComputedStyle(rem).backgroundColor : "",
          small,
          fancy,
          textHeight: txt ? txt.getBoundingClientRect().height : 0,
          lineHeight,
          barHeight: rem ? rem.getBoundingClientRect().height : 0,
          hasBar: !!rem,
        };
      })()`);

    const remBgs: Record<string, string> = {};
    for (const [theme, saved] of [["light", "day"], ["dark", "stage"]] as const) {
      for (const motion of ["no-preference", "reduce"] as const) {
        await site.send("Emulation.setEmulatedMedia", {
          features: [
            { name: "prefers-color-scheme", value: theme },
            { name: "prefers-reduced-motion", value: motion },
          ],
        });
        await site.evaluate(`localStorage.setItem("leadSheetsTheme", ${js(saved)}); document.documentElement.dataset.theme = ${js(saved)};`);
        const widths = motion === "no-preference" ? [360, 390, 768, 1024, 1280] : [360, 1280];
        for (const width of widths) {
          await site.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 768 });

          // Guest home
          await site.evaluate(`location.hash = "#/songs"`);
          await waitFor(`!!${guestHome} && document.querySelectorAll(${js(reminderSel)}).length === 1`, `guest home ${width}px ${theme} ${motion}`);
          await settle(100);
          const home = await measure();
          assert.ok(home.hasBar, `reminder shown on guest home ${width}px ${theme} ${motion}`);
          assert.ok(home.page <= home.width, `guest home fits ${width}px ${theme} ${motion} (${home.page} > ${home.width})`);
          assert.deepEqual(home.small, [], `guest home reminder buttons >= 44px at ${width}px ${theme} ${motion}`);
          assert.deepEqual(home.fancy, [], `no gradients/glows/glass on guest home reminder (${theme})`);
          remBgs[theme] = home.remBg;

          // Gig view
          await site.evaluate(`location.hash = ${js(`#/gig/${world.bandId}/${world.gigId}`)}`);
          await waitFor(`!!${gigView()} && document.querySelectorAll(${js(reminderSel)}).length === 1`, `gig view ${width}px ${theme} ${motion}`);
          await settle(100);
          const gv = await measure();
          assert.ok(gv.hasBar, `reminder shown on gig view ${width}px ${theme} ${motion}`);
          assert.ok(gv.page <= gv.width, `gig view fits ${width}px ${theme} ${motion} (${gv.page} > ${gv.width})`);
          assert.deepEqual(gv.small, [], `gig view reminder buttons >= 44px at ${width}px ${theme} ${motion}`);
          assert.deepEqual(gv.fancy, [], `no gradients/glows/glass on gig view reminder (${theme})`);
          if (width === 360) {
            assert.ok(gv.textHeight <= gv.lineHeight * 2.2, `gig view reminder text is two lines at most at 360px ${theme} ${motion} (${gv.textHeight}px vs ${gv.lineHeight}px)`);
            assert.ok(gv.barHeight <= 64, `gig view reminder bar stays compact at 360px (${gv.barHeight}px)`);
          }

          // Stage
          await site.evaluate(`location.hash = ${js(`#/gig/${world.bandId}/${world.gigId}/0`)}`);
          await waitFor(`document.querySelectorAll(".chart .pair").length > 0 && document.querySelectorAll(${js(reminderSel)}).length === 1`, `stage ${width}px ${theme} ${motion}`);
          await settle(100);
          const st = await measure();
          assert.ok(st.hasBar, `reminder shown on stage ${width}px ${theme} ${motion}`);
          assert.ok(st.page <= st.width, `stage fits ${width}px ${theme} ${motion} (${st.page} > ${st.width})`);
          assert.deepEqual(st.small, [], `stage reminder buttons >= 44px at ${width}px ${theme} ${motion}`);
          assert.deepEqual(st.fancy, [], `no gradients/glows/glass on stage reminder (${theme})`);
          if (width === 360) {
            assert.ok(st.textHeight <= st.lineHeight * 2.2, `stage reminder text is two lines at most at 360px ${theme} ${motion} (${st.textHeight}px vs ${st.lineHeight}px)`);
            assert.ok(st.barHeight <= 64, `stage reminder bar stays compact at 360px (${st.barHeight}px)`);
          }
        }
      }
    }
    assert.notEqual(remBgs.light, remBgs.dark, `reminder uses theme tokens between light and dark (${remBgs.light} vs ${remBgs.dark})`);
  });

  /** Where "ends in 1 hour." (or "1 day.") and the words before the gig sit against the bar's text box. */
  const barWords = () =>
    site.evaluate<{ box: { left: number; right: number; top: number; bottom: number }; found: { words: string; rects: { left: number; right: number; top: number; bottom: number }[] }[]; barHeight: number; under: string } | null>(`(() => {
      const bar = document.querySelector(".guest-reminder-bar");
      const txt = bar?.querySelector(".guest-reminder-text");
      if (!txt) return null;
      const box = txt.getBoundingClientRect();
      const found = [];
      for (const [start, stop] of [["Your guest pass for", "for"], ["ends in 1 ", "."]]) {
        const walker = document.createTreeWalker(txt, NodeFilter.SHOW_TEXT);
        for (let node; (node = walker.nextNode()); ) {
          const at = node.textContent.indexOf(start);
          if (at < 0) continue;
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, node.textContent.indexOf(stop, at + start.length - stop.length) + stop.length);
          found.push({ words: range.toString(), rects: [...range.getClientRects()].map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })) });
          break;
        }
      }
      return { box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom }, found, barHeight: bar.getBoundingClientRect().height, under: bar.previousElementSibling?.className ?? "" };
    })()`);

  // ---------------------------------------------------------------------------
  // 10. "time shown" (self-check P2, layout-width): at 360 and 390 px the gig view and stage bar show how long is
  //     left. "ends in 1 hour." / "ends in 1 day." sits wholly inside the bar's text box, also for a long gig name,
  //     and the bar stays no taller than its 44 px buttons allow.
  // ---------------------------------------------------------------------------
  await check("time shown", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("TimeShown")).link);
    const longName = "Saturday Night Spectacular at the Grand Ballroom Downtown";
    for (const gigName of ["Friday at the Elks", longName]) {
      await site.evaluate(`(() => {
        const rec = JSON.parse(localStorage.getItem(${js(GUEST_KEY)}));
        for (const p of rec.passes) p.gigName = ${js(gigName)};
        localStorage.setItem(${js(GUEST_KEY)}, JSON.stringify(rec));
      })()`);
      for (const [left, when] of [[30 * 60 * 1000, "ends in 1 hour."], [12 * HOUR_MS, "ends in 1 day."]] as const) {
        await setTimeLeft(ends, left);
        for (const width of [360, 390]) {
          await site.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 2, mobile: true });
          for (const [screen, hash] of [["gig view", `#/gig/${world.bandId}/${world.gigId}`], ["stage", `#/gig/${world.bandId}/${world.gigId}/0`]] as const) {
            await openAt(hash);
            await waitFor(`!!document.querySelector(".guest-reminder-bar")`, `${screen} bar at ${width}px`);
            await settle(150);
            const seen = await barWords();
            const where = `${screen} ${width}px "${gigName.slice(0, 12)}…" ${when}`;
            assert.ok(seen, `${where}: bar text`);
            assert.deepEqual(seen.found.map((f) => f.words), ["Your guest pass for", when], `${where}: both pieces of the words are in the bar`);
            for (const piece of seen.found) {
              assert.ok(piece.rects.length > 0, `${where}: "${piece.words}" is laid out`);
              for (const r of piece.rects) {
                const inside = r.left >= seen.box.left - 0.5 && r.right <= seen.box.right + 0.5 && r.top >= seen.box.top - 0.5 && r.bottom <= seen.box.bottom + 0.5;
                assert.ok(inside, `${where}: "${piece.words}" is cut off (${js(r)} outside the text box ${js(seen.box)})`);
              }
            }
            assert.ok(seen.barHeight <= 64, `${where}: the bar stays compact (${seen.barHeight}px)`);
          }
        }
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 11. "cold stage" (self-check P2): a stage opened cold, with no gig view mounted this launch, opens the normal
  //     sign-in screen from Create account even when Settings' own Sign in button reads differently. The player stays
  //     on the stage, no Settings screen shows and no history entry is left behind.
  // ---------------------------------------------------------------------------
  await check("cold stage", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("ColdStage")).link);
    await setTimeLeft(ends, 30 * 60 * 1000);
    const stage = `#/gig/${world.bandId}/${world.gigId}/0`;
    await openAt(stage);
    await waitFor(`document.querySelectorAll(".chart .pair").length > 0 && !!document.querySelector(".guest-reminder-bar")`, "cold stage with its bar");
    // Settings' Sign in renamed, as a later copy change would: the stage's Create account must not depend on it.
    await site.evaluate(`(() => {
      const rename = () => { for (const b of document.querySelectorAll(".settings button")) if (b.textContent.trim() === "Sign in") b.textContent = "Sign in or sign up"; };
      new MutationObserver(rename).observe(document.body, { subtree: true, childList: true, characterData: true });
      window.__settingsSeen = false;
      new MutationObserver(() => { if (document.querySelector(".settings")) window.__settingsSeen = true; }).observe(document.body, { subtree: true, childList: true });
    })()`);
    const before = await site.evaluate<number>("history.length");
    await tap("Create account", `document.querySelector(".guest-reminder-bar")`);
    await waitFor(`!!document.querySelector(${js(SIGN_IN)})`, "sign-in screen opened from Create account on a cold stage", 8000);
    await waitFor(`location.hash === ${js(stage)}`, "back on the stage under the sign-in screen", 4000);
    assert.equal(await site.evaluate<number>("history.length"), before, "no history entry left behind");
    assert.equal(await site.evaluate<boolean>("window.__settingsSeen"), false, "no Settings screen shown on the way");
    await app.click("✕", `document.querySelector(${js(SIGN_IN)})?.querySelector(".account-top")`);
    await waitFor(`!document.querySelector(${js(SIGN_IN)}) && document.querySelectorAll(".chart .pair").length > 0`, "sign-in closed back to the stage chart");
    assert.equal(await site.evaluate<string>("location.hash"), stage, "still on the stage");
  });

  // ---------------------------------------------------------------------------
  // 11b. "under header" (self-check P3): another strip already between the header and #sheet-scroll when the bar
  //      mounts (as LiveGigStrip can be) does not come between the header and the bar.
  // ---------------------------------------------------------------------------
  await check("under header", async () => {
    await fresh();
    const ends = await joinGuest((await world.makePass("UnderHeader")).link);
    await setTimeLeft(ends, DAY_MS + 1500);
    await openAt(`#/gig/${world.bandId}/${world.gigId}`);
    await waitFor(`!!${gigView()} && (${gigView()}.textContent ?? "").includes("Elks Opener")`, "gig view before the 24 h mark");
    assert.deepEqual(await reminderTexts(), [], "no bar yet");
    await site.evaluate(`(() => { const strip = document.createElement("div"); strip.className = "test-strip"; strip.textContent = "strip"; const scroll = document.getElementById("sheet-scroll"); scroll.parentElement.insertBefore(strip, scroll); })()`);
    await waitFor(`!!document.querySelector(".guest-reminder-bar")`, "the bar at the 24 h mark", 6000);
    const order = await site.evaluate<string[]>(`(() => { const bar = document.querySelector(".guest-reminder-bar"); return [...bar.parentElement.children].map((el) => el === bar ? "bar" : el.matches(".shell-header") || el.querySelector(".shell-header") ? "header" : el.id === "sheet-scroll" ? "scroll" : el.classList.contains("test-strip") ? "strip" : null).filter(Boolean); })()`);
    assert.deepEqual(order, ["header", "bar", "strip", "scroll"], "the bar is directly under the header");
  });

  // ---------------------------------------------------------------------------
  // 12. "one of two ends" (self-check P2, state-machine): two passes on the guest home, the first ends while the app is
  //     open and the second is still live. The home says the pass has ended, as base did, and keeps the live gig.
  // ---------------------------------------------------------------------------
  await check("one of two ends", async () => {
    await fresh();
    await joinGuest((await world.makePass("EndsFirst")).link);
    await joinGuest((await world.makePass("StaysLive", world.gigId2)).link, world.gigId2);
    const nowReal = Date.now();
    await site.evaluate(`(() => {
      const rec = JSON.parse(localStorage.getItem(${js(GUEST_KEY)}));
      for (const p of rec.passes) p.expiresAt = p.gigId === ${js(world.gigId)} ? ${nowReal + 6000} : ${nowReal + 12 * HOUR_MS};
      localStorage.setItem(${js(GUEST_KEY)}, JSON.stringify(rec));
    })()`);
    await openAt("#/songs");
    await waitFor(`["Friday at the Elks", "Saturday Jazz"].every((name) => (${guestHome}?.textContent ?? "").includes(name))`, "both gigs on the guest home");
    assert.ok(!(await bodyText()).includes("This pass has ended."), "no ended words while both are live");
    await waitFor(`!(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "the first gig leaves at its end", 12000);
    await waitFor(`(${guestHome}?.textContent ?? "").includes("This pass has ended. Ask the band for a new one.")`, "the guest home says the pass has ended", 3000);
    assert.ok((await bodyText()).includes("Saturday Jazz"), "the live gig stays");
    assert.ok(!(await bodyText()).includes("Your 7 days with"), "not the 7-days-up line while a pass is live");
  });

  // ---------------------------------------------------------------------------
  // 13. "seven days names" (self-check P3): the 7-days-up line names the band of the pass that ended last, not the
  //     last one in the record, and an old record with no band name still reads as a sentence.
  // ---------------------------------------------------------------------------
  await check("seven days names", async () => {
    await fresh();
    // Real joins, then the stored passes are edited to have ended while the app was closed, and the app opens again.
    // The edit runs on a same-origin page that is not the app, so no live app sees a pass end and drops it first.
    const endAndReopen = async (edit: string) => {
      await site.send("Page.navigate", { url: `${origin}/favicon.svg?r=${(navN += 1)}` });
      await waitFor(`document.contentType === "image/svg+xml"`, "a same-origin page that is not the app");
      await site.evaluate(`(() => { const rec = JSON.parse(localStorage.getItem(${js(GUEST_KEY)})); const now = Date.now(); ${edit}; localStorage.setItem(${js(GUEST_KEY)}, JSON.stringify(rec)); })()`);
      await site.send("Page.navigate", { url: "about:blank" });
      await openAt("#/songs");
      await waitFor(`(${guestHome}?.textContent ?? "").includes("Your 7 days with")`, "the 7-days-up line").catch(async (error) => {
        throw new Error(`${error.message}; page: ${js((await bodyText()).slice(0, 200))}; record: ${js(await guestRecord())}`);
      });
      return (await bodyText()).match(/Your 7 days with [^.]*\./)?.[0] ?? "";
    };
    await joinGuest((await world.makePass("NamesLate")).link);
    await joinGuest((await world.makePass("NamesEarly", world.gigId2)).link, world.gigId2);
    // The first-listed pass ended last, so record order and end order disagree.
    const latest = await endAndReopen(`
      const late = rec.passes.find((p) => p.gigId === ${js(world.gigId)});
      const early = rec.passes.find((p) => p.gigId === ${js(world.gigId2)});
      Object.assign(late, { bandName: "Later Band", expiresAt: now - 1000 });
      Object.assign(early, { bandName: "Earlier Band", expiresAt: now - 60 * 1000 });
      rec.passes = [late, early]`);
    // Both halves run before the case fails, so one red run shows each.
    const wrong: string[] = [];
    if (!(await bodyText()).includes(endedWords("Later Band"))) wrong.push(`names the band whose pass ended last (${js(latest)})`);
    // The ended passes leave the record before the next join, so that drop cannot overwrite the next edit.
    await waitFor(`(JSON.parse(localStorage.getItem(${js(GUEST_KEY)}) ?? "null")?.passes ?? [1]).length === 0`, "ended passes dropped");
    await joinGuest((await world.makePass("NamesOld")).link);
    const old = await endAndReopen(`for (const p of rec.passes) { delete p.bandName; p.expiresAt = now - 1000; }`);
    if (!(await bodyText()).includes(endedWords("the band"))) wrong.push(`an old record with no band name says "the band" (${js(old)})`);
    assert.deepEqual(wrong, [], wrong.join("; "));
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL check:guest-reminders could not finish: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await site.close().catch(() => {});
  await started.worker.dispose().catch(() => {});
}

if (failed > 0) {
  console.log(`check:guest-reminders: ${failed} failed`);
  process.exit(1);
}
console.log("check:guest-reminders passed");
