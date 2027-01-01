/**
 * check:live-song-open. A song tapped in a setlist the band is playing live opens Live on the band's song, and every
 * other tap there still opens the solo sheet. The question before an account's first session says it is the last step.
 *
 * Real phones, each its own headless Chrome, through the real Worker. Lee leads and Mo plays along; Ada made the band and
 * only calls the API. Gus holds a guest pass. Every case starts sessions of its own, so `ONLY=S1,Q2` runs those alone: a
 * name picks the cases whose first word it is, and `ONLY=S` or `ONLY=Q` a whole letter. `SHOTS=<folder>` keeps the
 * joined sheet at five widths in both themes, and the question at three.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { bandPageReady } from "./nav-band.ts";
import { settle } from "./settle.ts";

type Json = Record<string, any>;
type Reply = { status: number; body: Json };
type Session = { bandId: string; gigId: string };

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newId = (kind: string) => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const SONGS = ["Porch Light Waltz", "Harbor Bell", "Cold Brew"];
const SETS = ["Friday at the Elks", "Sunday Porch"] as const;
const QUESTION = "Last step: click out loud, or silent (dot only)?";
/** One 15 s read of the band's gig list, and its answer. */
const SOON = 20_000;

const only = process.env.ONLY?.split(",");
const wanted = (id: string) => !only || only.some((pick) => pick === id || pick === id[0]);
let failed = 0;
let ran = 0;
let where: () => Promise<string> = async () => "";
let cleanUp: () => Promise<void> = async () => {};
async function check(name: string, run: () => Promise<void>) {
  if (!wanted(name.split(" ")[0])) return;
  ran += 1;
  const from = Date.now();
  try {
    await run();
    console.log(`ok   ${name} [${((Date.now() - from) / 1000).toFixed(1)} s]`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    console.log(`     the phones were at ${await where().catch(() => "?")}`);
  } finally {
    await cleanUp();
  }
}

/** Polls `probe` until it gives a value, for at most `ms`. */
async function waitFor<T>(what: string, ms: number, probe: () => Promise<T | null | undefined | false>): Promise<T> {
  let last = "";
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`${what}: not within ${ms / 1000} s${last ? ` (${last})` : ""}`);
}
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
  return reply.body;
};

// ---- the Worker and its players -------------------------------------------------------------------------------

let apiBase = "";
const open = (who: string) => openSite(root, `check-live-song-open-${who}`, () => apiBase);
const sites: Site[] = await Promise.all(["lee", "mo"].map(open));
// Every phone opens the first site's address, so the Worker has the one origin a real one has.
const origin = sites[0].origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

async function player(name: string, handle: string) {
  const made = await passwordPlayer(base, origin, name, handle);
  const call = made.call.bind(made);
  const first = name.split(" ")[0];
  return Object.assign(made, { first, post: async (path: string, body: object) => ok((await call(path, body, { "X-Song-Shape": "chordpro" })) as Reply, `${first}: ${path}`) });
}
type Player = Awaited<ReturnType<typeof player>>;

// ---- a phone --------------------------------------------------------------------------------------------------

/** Runs before the app on every load. `__titles` is every song name the sheet showed, in order. A path in `__fail` gets no answer. */
const HOOKS = `(() => {
  window.__titles = [];
  new MutationObserver(() => {
    const title = document.querySelector(".sheet .sheet-name")?.textContent.trim() ?? "";
    if (title && window.__titles.at(-1) !== title) window.__titles.push(title);
  }).observe(document, { childList: true, subtree: true, characterData: true });
  window.__fail = "";
  const real = window.fetch.bind(window);
  window.fetch = (input, init) =>
    window.__fail && String(input?.url ?? input).includes(window.__fail) ? Promise.reject(new TypeError("Failed to fetch")) : real(input, init);
})();`;

const PILL = `document.querySelector(".shell-header .live-pill")`;
const STRIP = `document.querySelector(".gig-strip")`;
const BANNER = `document.querySelector(".live-banner")`;
const BOX = `document.querySelector(".gig-question")`;
const SHOWN = `((el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible")`;
const STRIP_JOIN = `.gig-strip[data-strip="join"] button:not([aria-label="Close"])`;
const STRIP_CLOSE = `.gig-strip[data-strip="join"] [aria-label="Close"]`;
const DOT_ONLY = `.gig-question button:last-of-type`;
const SET_LIVE = ".band-setlist-bar .account-primary";
const songRow = (n: number) => `.band-setlist-songs li:nth-child(${n}) .band-setlist-song`;
/** The strips of a phone in a session. */
const IN = ["leading", "syncing", "waiting", "synced"];
const IS_IN = `${js(IN)}.includes(${STRIP}?.dataset.strip)`;

async function phoneOn(site: Site, name: string) {
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOKS });
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const until = (expression: string, what: string, ms = 10_000) => waitFor(`${name}'s phone: ${what}`, ms, () => has(expression));
  const load = async (url: string) => {
    await site.send("Page.navigate", { url });
    await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app", 20_000);
  };
  const reload = async () => {
    await evaluate(`(window.__old = true, location.reload())`);
    await until(`!window.__old && document.querySelector(".shell-header")`, "the app again", 20_000);
  };
  /** A real touch in the middle of the control once it is still, so one that is covered or off the screen takes no tap. */
  const tap = async (selector: string, what: string, ms = 10_000) => {
    await until(`${SHOWN}(document.querySelector(${js(selector)}))`, what, ms);
    await evaluate(`document.querySelector(${js(selector)}).scrollIntoView({ block: "center" })`);
    const { box } = await settle(evaluate, selector);
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  let who: Player | null = null;
  /** Whether the account has answered the click question, as its phone keeps it. */
  const keepAnswer = (answered: boolean) => evaluate(`localStorage.setItem("leadSheetsPersonal", ${js(js({ [who!.userId]: { chordStyle: "notes", transpose: 0, clickAsked: answered } }))})`);
  const phone = {
    site, name, evaluate, until, has, load, tap,
    go: (hash: string) => evaluate(`location.hash = ${js(hash)}`),
    hash: () => evaluate<string>("location.hash"),
    title: () => evaluate<string>(`document.querySelector(".sheet .sheet-name")?.textContent.trim() ?? ""`),
    size: (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: px < 700 ? 780 : px === 768 ? 1024 : 800, deviceScaleFactor: 1, mobile: px < 1100 }),
    offline: (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    /** Asks again now which gigs are live, as coming back to the app does. */
    look: () => evaluate(`document.dispatchEvent(new Event("visibilitychange"))`),
    reload,
    /** Signs in on this phone, whoever was on it before. */
    async signIn(next: Player, answered = true) {
      await load(`${origin}/#/songs`);
      const post = (path: string, body: object) =>
        evaluate<{ status: number; body: Json }>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
      const { salt } = (await post("/api/auth/password/salt", { handle: next.handle })).body;
      assert.equal((await post("/api/auth/password/sign-in", { handle: next.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, `${next.name} signs in`);
      who = next;
      await keepAnswer(answered);
      await evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(next.userId)})`);
      await reload();
    },
    /** This account has never answered the click question. */
    async unasked() {
      await keepAnswer(false);
      await reload();
    },
    onStage: (gig: Session, what: string, ms = 15_000) =>
      until(`location.hash.startsWith(${js(`#/gig/${gig.bandId}/${gig.gigId}/`)}) && document.querySelector(".live-nav") && ${IS_IN}`, what, ms),
    shows: (title: string, what: string, ms = 8_000) => until(`document.querySelector(".sheet .sheet-name")?.textContent.trim() === ${js(title)}`, `${what}, ${title}`, ms),
    /** The solo sheet of the setlist's song `n`, and nothing of a session. */
    async solo(setlistId: string, n: number, what: string, ms = 10_000) {
      await until(`location.hash.startsWith("#/live/band/") && location.hash.endsWith(${js(`/${setlistId}/${n - 1}`)})`, `${what}: the solo sheet's address`, ms);
      await phone.shows(SONGS[n - 1], what, ms);
    },
    async shot(file: string) {
      if (SHOTS) await app.shot(join(SHOTS, file));
    },
    errors: app.errors,
  };
  return phone;
}
type Phone = Awaited<ReturnType<typeof phoneOn>>;

try {
  const [ada, lee, mo, nia] = await Promise.all([["Ada Lowe", "adalowe"], ["Lee Orr", "leeorr"], ["Mo Diaz", "modiaz"], ["Nia Cole", "niacole"]].map(([name, handle]) => player(name, handle)));
  const bandId = (await ada.post("/api/bands/create", { name: "The Late Shift" })).bandId as string;
  const code = (await ada.post("/api/codes", { kind: "band", bandId })).code as string;
  for (const who of [lee, mo, nia]) await who.post("/api/bands/join", { code });
  const songIds: string[] = [];
  for (const title of SONGS) {
    const chordpro = [`{title: ${title}}`, "{artist: The Late Shift}", "{key: G}", "{tempo: 92}", "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 30 }, () => "[G]amber [D]bicycle [C]canvas"), "{end_of_verse}"].join("\n");
    songIds.push((await ada.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null })).songId);
  }
  const setlists = {} as Record<(typeof SETS)[number], string>;
  for (const name of SETS) setlists[name] = (await ada.post("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null })).setlistId;
  const [friday, sunday] = SETS;

  const [leePhone, moPhone] = await Promise.all(sites.map((site, i) => phoneOn(site, ["Lee", "Mo"][i])));
  const phones = [leePhone, moPhone];
  await Promise.all([leePhone.signIn(lee), moPhone.signIn(mo)]);

  const running: Session[] = [];
  where = async () => (await Promise.all(phones.map(async (phone) => `${phone.name}: ${await phone.hash()} strip=${await phone.evaluate(`${STRIP}?.dataset.strip ?? ""`)}`))).join(" · ");
  cleanUp = async () => {
    for (const gig of running.splice(0)) await ada.post("/api/bands/gig/end", gig).catch(() => {});
    await Promise.all(phones.map(async (phone) => {
      await phone.evaluate(`window.__fail = ""`);
      await phone.size(390);
      await phone.go("#/songs");
      await phone.look();
      await phone.until(`!${BOX} && !${PILL} && (!${STRIP} || ${STRIP}.dataset.strip === "ended")`, "the old session to go").catch(() => {});
      await phone.evaluate(`${STRIP}?.querySelector('[aria-label="Close"]')?.click()`);
    }));
  };
  /** `by` goes live on a setlist, with this lineup. Nobody's phone follows yet. */
  const goLive = async (by: Player, lineup: Player[], name: (typeof SETS)[number] = friday) => {
    const gig = { bandId, gigId: newId("gig") };
    await by.post("/api/bands/gig/go-live", { ...gig, setlistId: setlists[name], date: TODAY, lineup: [...new Set([by, ...lineup])].map((who) => who.userId) });
    running.push(gig);
    return gig;
  };
  /** Lee goes live with this lineup and leads from his phone, on song 1. */
  const leeLeads = async (lineup = [mo]) => {
    const gig = await goLive(lee, lineup);
    await leePhone.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
    await leePhone.look();
    await leePhone.onStage(gig, "the stage");
    await leePhone.until(`${STRIP}?.dataset.strip === "leading"`, "the lead");
    await leePhone.shows(SONGS[0], "the first song");
    return gig;
  };
  /** The setlist's page, from the band page's own list or from Shared with me. */
  const openSet = async (phone: Phone, from: "band" | "shared" = "band", name: (typeof SETS)[number] = friday) => {
    await phone.go(from === "band" ? `#/band/${bandId}` : "#/setlists");
    if (from === "band") await phone.until(bandPageReady(bandId), "the band page", 15_000);
    // The banner comes with the page's gig list and moves the rows down, so a tap before it would miss.
    if (from === "band" && running.length > 0) await phone.until(`${SHOWN}(${BANNER}) || ${IS_IN}`, "the session on the band page", SOON);
    await phone.tap(`${from === "band" ? ".band-page .band-setlist-row" : ".shared-setlist-row"}[data-name=${js(name)}]`, `the ${name} row`, 15_000);
    await phone.until(`document.querySelector(".band-setlist-view .band-setlist-songs")`, `the ${name} setlist`, 15_000);
  };
  const onSetPage = (phone: Phone) => phone.until(`document.querySelector(".band-setlist-view .band-setlist-songs")`, "still on the setlist");
  /** The setlist's page on Mo's phone, which the band page takes into the session by itself once the question is answered. */
  const moAtSet = async (from: "band" | "shared" = "band") => {
    if (from === "band") {
      await moPhone.go(`#/band/${bandId}`);
      await moPhone.until(IS_IN, "taken in on the band page", SOON);
    }
    await openSet(moPhone, from);
    await moPhone.until(IS_IN, "taken in on the setlist's page", SOON);
  };
  /** The setlist's page offering the session, on a phone that is not in it. */
  const offered = (phone: Phone) => phone.until(`[...(${BANNER}?.querySelectorAll('[data-live="join"] button') ?? [])].some((b) => !b.disabled)`, "Live on the setlist's page", SOON);
  const leads = () => moPhone.until(`${STRIP}.textContent.includes("Lee")`, "the strip naming Lee");
  const leave = async (phone: Phone) => {
    await phone.tap('[data-stage="exit"]', "Leave");
    await phone.tap('[data-live-exit] [data-exit="go"]:not([disabled])', "Leave's answer");
    await phone.until(`!location.hash.startsWith("#/gig/") || !${IS_IN}`, "out of the session");
  };

  // ---- a song, or Live, in a setlist the band is playing -------------------------------------------------------

  for (const width of [390, 1280]) {
    await check(`S1 at ${width}: a player on the lineup taps song 2 and is in Live on the band's song 1`, async () => {
      const gig = await leeLeads();
      await moPhone.size(width);
      await moAtSet();
      await moPhone.tap(songRow(2), "song 2");
      await moPhone.onStage(gig, "Live");
      await moPhone.shows(SONGS[0], "the band's song");
      await leads();
    });

    await check(`S2 at ${width}: the leader's Next moves the player who tapped song 3 to song 2 with no tap`, async () => {
      const gig = await leeLeads();
      await moPhone.size(width);
      await moAtSet();
      await moPhone.tap(songRow(3), "song 3");
      await moPhone.onStage(gig, "Live");
      await moPhone.shows(SONGS[0], "the band's song");
      await leePhone.tap('.live-nav [aria-label="Next song"]', "Next");
      await moPhone.shows(SONGS[1], "the band's next song");
    });

    await check(`S4 at ${width}: the leader taps song 3 and is back on the live sheet, and the band has not moved`, async () => {
      const gig = await leeLeads();
      await moAtSet();
      await moPhone.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
      await moPhone.onStage(gig, "Live");
      await moPhone.shows(SONGS[0], "the band's song");
      await moPhone.evaluate("window.__titles = []");
      await leePhone.size(width);
      await openSet(leePhone);
      await leePhone.tap(songRow(3), "song 3");
      await leePhone.onStage(gig, "the live sheet");
      await leePhone.shows(SONGS[0], "the song he was on");
      // The next move is the leader's own. Had the row moved the band, Mo's phone would have shown song 3 before it.
      await leePhone.tap('.live-nav [aria-label="Next song"]', "Next");
      await moPhone.shows(SONGS[1], "the band's next song");
      assert.ok(!(await moPhone.evaluate<string[]>("window.__titles")).includes(SONGS[2]), "Mo's phone never showed the tapped song");
    });
  }

  await check("S3 the same tap on a setlist opened from Shared with me goes to Live on the band's song", async () => {
    const gig = await leeLeads();
    await moAtSet("shared");
    await moPhone.tap(songRow(2), "song 2");
    await moPhone.onStage(gig, "Live");
    await moPhone.shows(SONGS[0], "the band's song");
    await leads();
  });

  await check("S5 a player who left the session gets the solo sheet, with the strip's way in", async () => {
    const gig = await leeLeads();
    await moAtSet();
    await moPhone.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
    await moPhone.onStage(gig, "Live");
    await leave(moPhone);
    await openSet(moPhone);
    await offered(moPhone);
    await moPhone.tap(songRow(2), "song 2");
    await moPhone.solo(setlists[friday], 2, "after Leave");
    await moPhone.until(`${SHOWN}(document.querySelector(${js(STRIP_JOIN)}))`, "the strip's Live");
  });

  await check("S6 a player who closed the strip gets the solo sheet", async () => {
    await leeLeads();
    await moPhone.look();
    await moPhone.tap(STRIP_CLOSE, "the strip's close");
    await moPhone.until(`!${STRIP}`, "no strip");
    await openSet(moPhone);
    await offered(moPhone);
    await moPhone.tap(songRow(2), "song 2");
    await moPhone.solo(setlists[friday], 2, "after closing the strip");
    assert.ok(!(await moPhone.has(STRIP)), "the strip stays closed");
  });

  await check("S7 a member who is not on the lineup gets the solo sheet, and joins nothing", async () => {
    await leeLeads([]);
    await openSet(moPhone);
    await moPhone.until(`${BANNER}?.querySelector('[data-live="ask"]')`, "the ask to join the lineup", SOON);
    await moPhone.tap(songRow(2), "song 2");
    await moPhone.solo(setlists[friday], 2, "off the lineup");
    assert.ok(!(await moPhone.has(STRIP)), "no session");
  });

  await check("S8 with no session live a row opens the solo sheet, and Live the start choice", async () => {
    await openSet(moPhone);
    await moPhone.tap(songRow(2), "song 2");
    await moPhone.solo(setlists[friday], 2, "with nothing live");
    await openSet(moPhone);
    await moPhone.tap(SET_LIVE, "the setlist's Live");
    await moPhone.until(`[...document.querySelectorAll("[role=dialog] button")].some((b) => b.textContent.trim() === "Play Solo")`, "the start choice");
    await moPhone.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
  });

  await check("S9 the first time, a row asks the last question where the player is, and one answer later it is Live", async () => {
    const gig = await leeLeads();
    await moPhone.unasked();
    await openSet(moPhone);
    await offered(moPhone);
    const before = await moPhone.hash();
    await moPhone.tap(songRow(2), "song 2");
    await moPhone.until(BOX, "the question");
    assert.ok((await moPhone.evaluate<string>(`${BOX}.textContent`)).includes(QUESTION), "the question's words");
    assert.equal(await moPhone.hash(), before, "the setlist is still there");
    await onSetPage(moPhone);
    assert.ok(await moPhone.has(`document.activeElement === ${BOX}`), "the focus is on the question");
    await moPhone.tap(DOT_ONLY, "Dot only");
    await moPhone.onStage(gig, "Live");
    await moPhone.shows(SONGS[0], "the band's song");
  });

  await check("S10 with no network a row opens the solo sheet of the tapped song at once", async () => {
    await leeLeads();
    await moAtSet();
    try {
      await moPhone.offline(true);
      await moPhone.until("!navigator.onLine", "no network");
      await moPhone.tap(songRow(2), "song 2");
      await moPhone.solo(setlists[friday], 2, "with no network", 3_000);
    } finally {
      await moPhone.offline(false);
    }
  });

  await check("S10b when the way in fails the strip says so, and the next tap opens the solo sheet", async () => {
    await leeLeads();
    await moPhone.unasked();
    // The band page gets the gig's setlist ahead of time, so it has to fail from before the page opens.
    await moPhone.evaluate(`window.__fail = "/api/bands/gig/pack"`);
    await openSet(moPhone);
    await offered(moPhone);
    await moPhone.tap(songRow(2), "song 2");
    await moPhone.until(`${STRIP}?.querySelector("[role=alert]")?.textContent.includes("Can't get the setlist now")`, "why it can't", 15_000);
    await onSetPage(moPhone);
    await moPhone.tap(songRow(2), "song 2 again");
    await moPhone.solo(setlists[friday], 2, "after a failed join");
    await moPhone.signIn(mo);
  });

  await check("S11 a player let in while on the band page has the header's Live on My Songs within 5 s", async () => {
    const gig = await goLive(ada, []);
    // A fresh page, so the app's own 30 s look is far from due when the band page's 15 s read shows the change.
    await moPhone.unasked();
    await moPhone.go(`#/band/${bandId}`);
    await moPhone.tap('.live-banner [data-live="ask"] button', "the ask on the band page", SOON);
    await moPhone.until(`${BANNER}?.textContent.includes("Asked.")`, "the ask sent");
    await ada.post("/api/bands/gig/admit", { ...gig, userId: mo.userId });
    await offered(moPhone);
    await moPhone.go("#/songs");
    await moPhone.until(`${SHOWN}(${PILL})`, "the header's Live", 5_000);
    await moPhone.signIn(mo);
  });

  await check("S12 the leader in the session taps the setlist's Live and gets its own sheet, as before, and the session goes on", async () => {
    const gig = await leeLeads();
    await openSet(leePhone);
    await leePhone.tap(SET_LIVE, "the setlist's Live");
    await leePhone.until(`!!document.querySelector(".live-choice-sheet")`, "the Live sheet");
    assert.ok(await leePhone.has(`${STRIP}?.dataset.strip === "leading"`), "he still leads it");
    assert.equal(((await ada.post("/api/bands/gig/open", gig)).gig as { status: string }).status, "live", "and it goes on");
  });

  await check("S13 a leader who taps a song of another live setlist keeps his own session, and gets the solo sheet", async () => {
    const gig = await leeLeads();
    await goLive(ada, [lee], sunday);
    await openSet(leePhone, "band", sunday);
    await leePhone.look();
    await leePhone.tap(songRow(2), "Sunday's song 2");
    await leePhone.solo(setlists[sunday], 2, "while leading Friday");
    const friday1 = (await ada.post("/api/bands/gig/open", gig)).gig as { status: string };
    assert.equal(friday1.status, "live", "Friday's session goes on");
    assert.ok(await leePhone.has(`${STRIP}?.dataset.strip === "leading"`), "and he leads it");
  });

  await check("S14 a guest-pass phone on the gig's screen stays in that session, whatever else goes live", async () => {
    const gig = await leeLeads();
    const site = await open("gus");
    sites.push(site);
    const gus = await phoneOn(site, "Gus");
    phones.push(gus);
    const pass = await ada.post("/api/bands/guests/create", { ...gig, passId: newId("pass"), name: "Gus", canSeeChat: false, canSeeSetlists: true });
    await gus.load(pass.link);
    await gus.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Join as a guest" && !b.disabled)`, "Join as a guest", 15_000);
    await gus.evaluate(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Join as a guest").click()`);
    await gus.until(`location.hash.startsWith("#/gig/")`, "the gig", 15_000);
    await gus.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
    await gus.tap(STRIP_JOIN, "the strip's Live", 15_000);
    await gus.tap(DOT_ONLY, "Dot only");
    await gus.onStage(gig, "Live");
    await goLive(ada, [lee, mo], sunday);
    await gus.look();
    // The other session's setlist, by its address. What a guest is shown there is not this check's, only that no tap on it moves them.
    await gus.go(`#/band/${bandId}?s=setlists&set=${setlists[sunday]}`);
    await gus.look();
    await gus.evaluate(`document.querySelector(${js(songRow(2))})?.click()`);
    assert.ok(!(await gus.hash()).startsWith("#/gig/") || (await gus.hash()).includes(gig.gigId), "not in the other session");
    await gus.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
    await gus.onStage(gig, "the same session");
    await leePhone.tap('.live-nav [aria-label="Next song"]', "Next");
    await gus.shows(SONGS[1], "the leader's song");
  });

  await check("S15 the joined sheet fits five widths in both themes", async () => {
    const gig = await leeLeads();
    await moAtSet();
    await moPhone.tap(songRow(2), "song 2");
    await moPhone.onStage(gig, "Live");
    await moPhone.until(`${STRIP}?.dataset.strip === "synced"`, "the band's clock", SOON);
    const wrong: string[] = [];
    for (const width of [360, 390, 768, 1024, 1280])
      for (const theme of ["day", "stage"]) {
        await moPhone.size(width);
        await moPhone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await settle(moPhone.evaluate, ".sheet .sheet-name");
        const at = await moPhone.evaluate<{ wide: number; title: number; strip: boolean }>(`(() => {
          const strip = ${STRIP}.getBoundingClientRect();
          return { wide: document.documentElement.scrollWidth - innerWidth, title: document.querySelector(".sheet .sheet-name").getBoundingClientRect().width, strip: strip.left >= 0 && strip.right <= innerWidth + 0.5 };
        })()`);
        if (at.wide > 0 || at.title < 60 || !at.strip) wrong.push(`${width} ${theme}: ${js(at)}`);
        await moPhone.shot(`joined-${width}-${theme === "day" ? "light" : "dark"}.png`);
      }
    await moPhone.evaluate(`document.documentElement.dataset.theme = "stage"`);
    assert.deepEqual(wrong, []);
  });

  // ---- the question before an account's first session -----------------------------------------------------------

  /** Mo's account has never answered. The strip's Live on the band page brings the question up. */
  const asked = async () => {
    const gig = await leeLeads();
    await moPhone.unasked();
    await moPhone.go(`#/band/${bandId}`);
    await moPhone.until(bandPageReady(bandId), "the band page", 15_000);
    await moPhone.tap(STRIP_JOIN, "the strip's Live", 15_000);
    await moPhone.until(BOX, "the question");
    return gig;
  };

  await check("Q1 the strip's Live asks the last step, with the focus on the question, and both answers whole at 360, 390 and 1024", async () => {
    await asked();
    assert.ok(await moPhone.has(`document.activeElement === ${BOX}`), "the focus is on the question and on neither answer");
    assert.equal(await moPhone.hash(), `#/band/${bandId}`, "the band page is still there");
    for (const width of [360, 390, 1024]) {
      await moPhone.size(width);
      await settle(moPhone.evaluate, ".gig-question");
      const seen = await moPhone.evaluate<{ words: string; name: string; buttons: string[]; small: number; out: number; wide: number }>(`(() => {
        const box = ${BOX}.getBoundingClientRect(), buttons = [...${BOX}.querySelectorAll("button")], parts = [...${BOX}.children];
        const inside = (el) => { const r = el.getBoundingClientRect(); return r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom && el.scrollWidth <= el.clientWidth + 1 || el.tagName === "SPAN" && r.right <= innerWidth && r.left >= 0; };
        return {
          words: ${BOX}.querySelector("span").textContent, name: ${BOX}.getAttribute("aria-label"), buttons: buttons.map((b) => b.textContent.trim()),
          small: buttons.filter((b) => b.getBoundingClientRect().height < 43.9).length, out: parts.filter((el) => !inside(el)).length, wide: document.documentElement.scrollWidth - innerWidth,
        };
      })()`);
      assert.deepEqual(seen, { words: QUESTION, name: QUESTION, buttons: ["Click out loud", "Dot only"], small: 0, out: 0, wide: 0 }, `${width} px`);
      await moPhone.shot(`question-${width}.png`);
    }
  });

  await check("Q2 Dot only goes to Live on the leader's song, and the question is gone", async () => {
    const gig = await asked();
    await moPhone.tap(DOT_ONLY, "Dot only");
    await moPhone.onStage(gig, "Live");
    await moPhone.shows(SONGS[0], "the leader's song");
    assert.ok(!(await moPhone.has(BOX)), "no question left");
  });

  await check("Q3 the same account leaves and is back with one tap and no question", async () => {
    const gig = await asked();
    await moPhone.tap(DOT_ONLY, "Dot only");
    await moPhone.onStage(gig, "Live");
    await leave(moPhone);
    await moPhone.evaluate(`(window.__asked = 0, new MutationObserver(() => { if (${BOX}) window.__asked += 1; }).observe(document.body, { childList: true, subtree: true }))`);
    await moPhone.tap(STRIP_JOIN, "the strip's Live", 15_000);
    await moPhone.onStage(gig, "Live again");
    assert.equal(await moPhone.evaluate<number>("window.__asked"), 0, "no question the second time");
  });

  await check("Q4 a second account on the same phone is asked for itself", async () => {
    const gig = await leeLeads([mo, nia]);
    await moPhone.evaluate(`localStorage.setItem("kept", localStorage.getItem("leadSheetsPersonal"))`);
    const post = (path: string) => moPhone.evaluate<number>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.status)`);
    assert.equal(await post("/api/auth/sign-out"), 200, "Mo signs out");
    await moPhone.signIn(nia, false);
    await moPhone.evaluate(`localStorage.setItem("leadSheetsPersonal", JSON.stringify({ ...JSON.parse(localStorage.getItem("leadSheetsPersonal")), ...JSON.parse(localStorage.getItem("kept")) }))`);
    await moPhone.reload();
    await moPhone.tap(STRIP_JOIN, "the strip's Live", 15_000);
    await moPhone.until(`${BOX}?.textContent.includes(${js(QUESTION)})`, "the question for Nia");
    await moPhone.tap(DOT_ONLY, "Dot only");
    await moPhone.onStage(gig, "Live");
    await moPhone.signIn(mo);
  });

  await check("E no page errors", async () => {
    for (const phone of phones) assert.deepEqual(await phone.errors(), [], `${phone.name}'s phone`);
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  await Promise.all(sites.map((site) => site.close()));
  await worker.dispose();
}
if (only) console.log(`only ${only.join(", ")}: ${ran} cases ran, not the whole check`);
if (failed || ran === 0) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
