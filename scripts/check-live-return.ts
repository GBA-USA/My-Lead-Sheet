/**
 * check:live-return. The two ways back to a live session from any screen: the Live rows at the top of the ☰ menu and the
 * Live button beside the initial. Three real phones, each its own headless Chrome, through the real Worker.
 *
 * Lee, a plain member, leads. Mo follows, and Gus holds a guest pass and no account. Every case starts sessions of its
 * own, so `ONLY=stage,guest` runs any of them alone. `SHOTS=<folder>` keeps the screenshots of the screens case, and
 * `COST_MS=300000` watches the live list's requests for five minutes in the cost case.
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

type Json = Record<string, any>;
type Reply = { status: number; body: Json };
type Session = { bandId: string; gigId: string };

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const COST_MS = Number(process.env.COST_MS ?? 35_000);
/** src/gig-live.tsx asks which gigs are live once on opening and then every 30 s. */
const LIVE_LIST_EVERY_MS = 30_000;
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newId = (kind: string) => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const BEAT_MS = 60_000 / 92;
const WIDTHS = [360, 390, 768, 1024, 1280];

const only = process.env.ONLY?.split(",");
let failed = 0;
let where: () => Promise<string> = async () => "";
let cleanUp: () => Promise<void> = async () => {};
async function check(name: string, run: () => Promise<string | void>) {
  if (only && !only.some((start) => name.startsWith(start))) return;
  const from = Date.now();
  try {
    const note = await run();
    console.log(`ok   ${name}${note ? ` (${note})` : ""} [${((Date.now() - from) / 1000).toFixed(1)} s]`);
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
const open = (who: string) => openSite(root, `check-live-return-${who}`, () => apiBase, ["--autoplay-policy=no-user-gesture-required"]);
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

/**
 * Runs before the app on every load. `__sent` is every change to a gig this phone sends, `__got` every one it is told of,
 * `__sounds` each click handed to the audio clock with its time there, `__asks` the requests for the live list. A true
 * `__failLive`, or the session's `failLive`, fails that list as a phone with no signal would.
 */
const HOOKS = `(() => {
  const KINDS = /"kind":"(goTo|section|countIn|tempo|stop|scrollStart|scrollStop|end|handOff|accept|takeOver)"/;
  const op = (data) => (typeof data === "string" && data.includes('"opId"') ? data.match(KINDS)?.[1] : null);
  window.__sent = [];
  window.__got = [];
  for (const line of [WebSocket, RTCDataChannel]) {
    const { send, addEventListener } = line.prototype;
    line.prototype.send = function (data) {
      const kind = op(data);
      if (kind) window.__sent.push(kind);
      return send.call(this, data);
    };
    line.prototype.addEventListener = function (type, listener, options) {
      if (type === "message") addEventListener.call(this, "message", (event) => { const kind = op(event.data); if (kind) window.__got.push(kind); });
      return addEventListener.call(this, type, listener, options);
    };
  }
  window.__sounds = [];
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (time = 0) {
    window.__sounds.push({ time: time * 1000, at: performance.now() });
    return start.call(this, time);
  };
  window.__asks = 0;
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (!String(input?.url ?? input).includes("/api/bands/gig/live")) return real(input, init);
    window.__asks += 1;
    let fail = window.__failLive;
    try { fail ||= sessionStorage.getItem("failLive") === "1"; } catch {}
    return fail ? Promise.reject(new TypeError("Failed to fetch")) : real(input, init);
  };
})();`;

const BUTTON = `document.querySelector(".shell-header .live-pill")`;
const ROWS = `[...document.querySelectorAll('.nav-menu-panel [data-nav="live"]')]`;
const MENU_BUTTON = `document.querySelector(".nav-menu-btn")`;
const PANEL = `document.querySelector(".nav-menu-panel")`;
const STRIP = `document.querySelector(".gig-strip")`;
/** The strip's one way in, whatever its word. */
const STRIP_JOIN = `(${STRIP}?.dataset.strip === "join" ? ${STRIP}.querySelector('button:not([aria-label="Close"])') : null)`;
const METRONOME = `document.querySelector(".gig-stage .song-chrome-bar .metronome-pill")`;
const SCROLL = `document.querySelector(".live-nav .scroll-pill")`;
const SHOWN = `((el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible")`;
const ANSWER = `[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent.trim() === "Click out loud")`;
/** The strips of a phone in a session. */
const IN = ["leading", "syncing", "waiting", "synced"];

async function phoneOn(site: Site, name: string) {
  await appPage(site);
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOKS });
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const until = (expression: string, what: string, ms = 10_000) => waitFor(`${name}'s phone: ${what}`, ms, () => has(expression));
  const load = async (url: string) => {
    await site.send("Page.navigate", { url });
    await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app", 20_000);
  };
  /** A real touch in the middle of the control, so one that is covered or off the screen takes no tap. */
  const tap = async (target: string, what: string, ms = 10_000) => {
    await until(`${SHOWN}(${target})`, what, ms);
    const at = await evaluate<{ x: number; y: number }>(`(() => { const r = ${target}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const strip = () => evaluate<string>(`${STRIP}?.dataset.strip ?? ""`);
  const phone = {
    site, name, evaluate, until, has, load, tap, strip,
    go: (hash: string) => evaluate(`location.hash = ${js(hash)}`),
    size: (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: px < 700 ? 780 : px === 768 ? 1024 : 800, deviceScaleFactor: 1, mobile: px < 1100 }),
    /** Asks again now which gigs are live, as coming back to the app does. */
    look: () => evaluate(`document.dispatchEvent(new Event("visibilitychange"))`),
    async signIn(who: Player) {
      await load(`${origin}/#/songs`);
      const post = (path: string, body: object) =>
        evaluate<{ status: number; body: Json }>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
      const { salt } = (await post("/api/auth/password/salt", { handle: who.handle })).body;
      assert.equal((await post("/api/auth/password/sign-in", { handle: who.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, `${who.name} signs in`);
      await evaluate(`(window.__old = true, localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)}), location.reload())`);
      await until(`!window.__old && document.querySelector(".shell-header")`, "the app, signed in", 20_000);
    },
    onStage: (gig: Session, what = "the session's stage", ms = 10_000) =>
      until(`location.hash.startsWith(${js(`#/gig/${gig.bandId}/${gig.gigId}/`)}) && document.querySelector(".live-nav") && ${js(IN)}.includes(${STRIP}?.dataset.strip)`, what, ms),
    /** Into the session from its own sheet, as a player who opens the gig goes, answering the click question the first time. */
    async into(gig: Session) {
      await phone.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
      let looked = 0;
      await waitFor(`${name}'s phone in the session`, 25_000, async () => {
        if (Date.now() - looked > 2_000) {
          looked = Date.now();
          await phone.look();
        }
        await evaluate(`(${ANSWER} ?? ${STRIP_JOIN})?.click()`);
        return IN.includes(await strip());
      });
      await phone.onStage(gig);
    },
    /** To a screen with no part in the gig, with the live list just read. */
    async away(hash = "#/songs") {
      await phone.go(hash);
      await until(`!document.querySelector(".gig-stage")`, "off the stage");
    },
    /** The live list is read again, and the button is there. */
    async offers(what: string) {
      const asked = await evaluate<number>("window.__asks");
      await phone.look();
      await until(`window.__asks > ${asked}`, "the live list asked for");
      await phone.shows(what);
    },
    async shows(what: string, ms = 5_000) {
      await until(`${SHOWN}(${BUTTON})`, "", ms).catch(() => assert.fail(`${name}'s phone has no Live button ${what}`));
    },
    async openMenu() {
      await tap(MENU_BUTTON, "☰");
      await until(`${SHOWN}(${PANEL})`, "the menu");
    },
    async shutMenu() {
      await evaluate(`${PANEL}.hidden || ${MENU_BUTTON}.click()`);
      await until(`${PANEL}?.hidden`, "the menu shut");
    },
    /** The Live rows, by their text, wherever the menu is. */
    rows: () => evaluate<string[]>(`${ROWS}.map((row) => row.innerText.replace(/\\s+/g, " ").trim())`),
    /** The menu's rows in order: each Live row as "live", the rest by their own names. */
    firstRow: () => evaluate<string>(`${PANEL}.querySelector("button, a")?.dataset.nav ?? ""`),
    sounds: () => evaluate<{ time: number; at: number }[]>("window.__sounds"),
    heard: async (ms: number) => {
      const before = (await phone.sounds()).length;
      await pause(ms);
      return (await phone.sounds()).length - before;
    },
    clicks: (what: string, ms = 10_000) => waitFor(`${name}'s phone: ${what}`, ms, async () => (await phone.heard(700)) > 0),
    quiet: (what: string, ms = 8_000) => waitFor(`${name}'s phone: ${what}`, ms, async () => (await phone.heard(1_200)) === 0),
    synced: () => waitFor(`${name}'s phone to have the band's clock`, 20_000, async () => (await strip()) === "synced"),
    shot: async (file: string) => writeFileSync(join(SHOTS, file), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64")),
  };
  return phone;
}
type Phone = Awaited<ReturnType<typeof phoneOn>>;

try {
  const players = await Promise.all([["Ada Lowe", "adalowe"], ["Lee Orr", "leeorr"], ["Mo Diaz", "modiaz"]].map(([name, handle]) => player(name, handle)));
  const [ada, lee, mo] = players;
  const bandId = (await ada.post("/api/bands/create", { name: "The Late Shift" })).bandId as string;
  const code = (await ada.post("/api/codes", { kind: "band", bandId })).code as string;
  for (const who of [lee, mo]) await who.post("/api/bands/join", { code });
  const songIds: string[] = [];
  for (const title of ["Porch Light Waltz", "Harbor Bell"]) {
    const chordpro = [`{title: ${title}}`, "{artist: The Late Shift}", "{key: G}", "{tempo: 92}", "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 60 }, () => "[G]amber [D]bicycle [C]canvas"), "{end_of_verse}"].join("\n");
    songIds.push((await ada.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null })).songId);
  }
  const setlists: Record<string, string> = {};
  for (const name of ["Friday at the Elks", "Sunday Porch"]) setlists[name] = (await ada.post("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null })).setlistId;

  const [leePhone, moPhone] = await Promise.all(sites.map((site, i) => phoneOn(site, ["Lee", "Mo"][i])));
  const phones = [leePhone, moPhone];
  await Promise.all([leePhone.signIn(lee), moPhone.signIn(mo)]);
  let gusPhone: Phone | null = null;

  const running: Session[] = [];
  where = async () => (await Promise.all(phones.map(async (phone) => `${phone.name}: ${await phone.evaluate("location.hash")} strip=${await phone.strip()}`))).join(" · ");
  cleanUp = async () => {
    for (const gig of running.splice(0)) await ada.post("/api/bands/gig/end", gig).catch(() => {});
    await Promise.all(phones.map(async (phone) => {
      await phone.evaluate(`(window.__failLive = false, ${PANEL} && !${PANEL}.hidden && ${MENU_BUTTON}.click())`);
      await phone.go("#/songs");
      await phone.look();
      await phone.until(`!${STRIP_JOIN} && !${BUTTON}`, "the old session to go").catch(() => {});
      await phone.evaluate(`${STRIP}?.querySelector('[aria-label="Close"]')?.click()`);
    }));
  };
  /** `by` goes live on a setlist. Nobody's phone follows yet. */
  const goLive = async (by = lee, name = "Friday at the Elks", lineup = [lee, mo]) => {
    const gig = { bandId, gigId: newId("gig") };
    await by.post("/api/bands/gig/go-live", { ...gig, setlistId: setlists[name], date: TODAY, lineup: [...new Set([by, ...lineup])].map((who) => who.userId) });
    running.push(gig);
    return gig;
  };
  /** Lee leads a new session and Mo follows it. */
  const live = async () => {
    const gig = await goLive();
    await Promise.all([leePhone.into(gig), moPhone.into(gig)]);
    await waitFor("Lee to lead", 10_000, async () => (await leePhone.strip()) === "leading");
    return gig;
  };
  /** Gus's phone, opened by the first case that needs it, follows the gig on a pass of his own. */
  const gusIn = async (gig: Session) => {
    if (!gusPhone) {
      const site = await open("gus");
      sites.push(site);
      gusPhone = await phoneOn(site, "Gus");
      phones.push(gusPhone);
    }
    const pass = await ada.post("/api/bands/guests/create", { ...gig, passId: newId("pass"), name: "Gus", canSeeChat: false, canSeeSetlists: false });
    await gusPhone.load(pass.link);
    await gusPhone.tap(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Join as a guest" && !b.disabled)`, "Join as a guest", 15_000);
    await gusPhone.until(`location.hash.startsWith("#/gig/")`, "the gig", 15_000);
    await gusPhone.into(gig);
    return gusPhone;
  };
  const neither = async (phone: Phone, what: string) => {
    assert.ok(!(await phone.has(BUTTON)), `no Live button ${what}`);
    assert.deepEqual(await phone.rows(), [], `no Live row ${what}`);
  };

  // Both answer the click question once, so every case after this joins with no question in the way.
  await live();
  await cleanUp();

  await check("joined: a player on My Songs sees Live first in the menu and beside the initial, and one tap on either lands on the stage", async () => {
    const gig = await live();
    await moPhone.away();
    await moPhone.offers("on My Songs");
    const beside = await moPhone.evaluate<{ gap: number; row: boolean }>(`(() => { const a = ${BUTTON}.getBoundingClientRect(), b = document.querySelector(".settings-door").getBoundingClientRect(); return { gap: b.left - a.right, row: a.top < b.bottom && b.top < a.bottom }; })()`);
    assert.ok(beside.row && beside.gap >= 0 && beside.gap <= 16, `the button is immediately left of the initial (${js(beside)})`);
    await moPhone.tap(BUTTON, "the Live button");
    await moPhone.onStage(gig, "the stage after one tap on the button");
    await moPhone.away();
    await moPhone.openMenu();
    assert.deepEqual(await moPhone.rows(), ["Live Friday at the Elks"], "one row, Live and the gig");
    assert.equal(await moPhone.firstRow(), "live", "it is the menu's first row");
    await moPhone.tap(`${ROWS}[0]`, "the Live row");
    await moPhone.onStage(gig, "the stage after one tap on the row");
    assert.ok(await moPhone.has(`${PANEL}.hidden`), "the menu is shut");
    await moPhone.evaluate("history.back()");
    await moPhone.until(`location.hash === "#/songs"`, "Back returns to My Songs");
  });

  await check("one-live: with one session live and not joined, one tap on the button, or on the row, joins it and lands on the stage", async () => {
    for (const way of ["button", "row"]) {
      const gig = await goLive();
      await moPhone.offers(`for a live session (${way})`);
      assert.equal(await moPhone.strip(), "join", "Mo is not in it");
      if (way === "row") await moPhone.openMenu();
      await moPhone.tap(way === "row" ? `${ROWS}[0]` : BUTTON, `Live, the ${way}`);
      await moPhone.onStage(gig, `the stage after one tap on the ${way}`, 15_000);
      await cleanUp();
    }
  });

  await check("two-live: with two sessions live and none joined the menu names each, the button opens the menu, and a row joins its own", async () => {
    const [friday, sunday] = [await goLive(), await goLive(ada, "Sunday Porch")];
    await moPhone.offers("for two live sessions");
    await moPhone.until(`${ROWS}.length === 2`, "two Live rows");
    assert.deepEqual((await moPhone.rows()).sort(), ["Live Friday at the Elks", "Live Sunday Porch"]);
    await moPhone.tap(BUTTON, "the Live button");
    await moPhone.until(`${SHOWN}(${ROWS}[0])`, "the menu open on its Live rows");
    assert.equal(await moPhone.evaluate("location.hash"), "#/songs", "nothing was joined");
    await moPhone.tap(`${ROWS}.find((row) => row.textContent.includes("Sunday Porch"))`, "Sunday Porch");
    await moPhone.onStage(sunday, "Sunday Porch's stage", 15_000);
    assert.notEqual(friday.gigId, sunday.gigId);
  });

  await check("joined-one: joined to one session while another is live, only the joined one is offered, and nothing ends", async () => {
    const gig = await live();
    const other = await goLive(ada, "Sunday Porch");
    for (const phone of [leePhone, moPhone]) {
      await phone.away();
      const asked = await phone.evaluate<number>("window.__asks");
      await phone.offers("while another session is live");
      await phone.until(`window.__asks > ${asked}`, "the live list read again");
      await pause(500);
      assert.deepEqual(await phone.rows(), ["Live Friday at the Elks"], `${phone.name} is offered the joined one alone`);
      await phone.tap(BUTTON, "the Live button");
      await phone.onStage(gig, "the joined session's stage");
    }
    for (const each of [gig, other]) assert.equal((await mo.post("/api/bands/gig/open", each)).gig.status, "live", "both go on");
  });

  await check("strip-closed: closing the strip leaves both controls", async () => {
    await goLive();
    await moPhone.offers("before the strip is closed");
    await moPhone.tap(`${STRIP}?.querySelector('[aria-label="Close"]')`, "the strip's Close");
    await moPhone.until(`!${STRIP}`, "the strip gone");
    assert.ok(await moPhone.has(`${SHOWN}(${BUTTON})`), "the button is still there");
    assert.deepEqual(await moPhone.rows(), ["Live Friday at the Elks"], "and the row");
  });

  await check("stage: on the stage neither control shows, and stepping off brings both", async () => {
    await live();
    for (const phone of [leePhone, moPhone]) {
      await phone.look();
      await pause(500);
      await neither(phone, `on ${phone.name}'s stage`);
      await phone.away();
      await phone.offers("off the stage");
      assert.equal((await phone.rows()).length, 1, "and the row");
    }
  });

  await check("guest: a guest with a live pass has both on the gig's page and on the Guest pass page, and each goes to the pass's gig", async () => {
    const gig = await goLive();
    await leePhone.into(gig);
    const gusPhone = await gusIn(gig);
    await neither(gusPhone, "on Gus's stage");
    for (const [hash, page] of [[`#/gig/${gig.bandId}/${gig.gigId}`, "the gig's page"], ["#/songs", "the Guest pass page"]]) {
      await gusPhone.go(hash);
      await gusPhone.shows(`on ${page}`);
      assert.deepEqual(await gusPhone.rows(), ["Live Friday at the Elks"], `the row on ${page}`);
      await gusPhone.tap(BUTTON, `the Live button on ${page}`);
      await gusPhone.onStage(gig, `the stage from ${page}`);
    }
    await gusPhone.go("#/songs");
    await gusPhone.openMenu();
    await gusPhone.tap(`${ROWS}[0]`, "the Live row");
    await gusPhone.onStage(gig, "the stage from the menu");
    // The session ends while he is on the Guest pass page: the offer goes with it.
    await gusPhone.go("#/songs");
    await gusPhone.shows("before the session ends");
    await lee.post("/api/bands/gig/end", gig);
    await gusPhone.until(`!${BUTTON} && ${ROWS}.length === 0`, "both gone with the session", 2_000);
  });

  await check("ended: the session ends while Mo is away, and both controls are gone within 2 s", async () => {
    const gig = await live();
    await moPhone.away();
    await moPhone.offers("before the end");
    await lee.post("/api/bands/gig/end", gig);
    const from = Date.now();
    await moPhone.until(`!${BUTTON} && ${ROWS}.length === 0`, "both gone", 2_000);
    const took = Date.now() - from;
    await moPhone.evaluate(`${STRIP}?.querySelector('[aria-label="Close"]')?.click()`);
    for (const end = Date.now() + 1_000; Date.now() < end; await pause(100)) await neither(moPhone, "once the ended strip is closed");
    return `${took} ms`;
  });

  await check("leader-away: Lee goes to My Songs and back by Live, nothing is sent, and Mo's click and scroll never pause", async () => {
    const gig = await live();
    await moPhone.synced();
    await leePhone.tap(METRONOME, "the metronome");
    await Promise.all([leePhone.clicks("the click"), moPhone.clicks("the click")]);
    if ((await leePhone.evaluate(`${SCROLL}?.getAttribute("aria-pressed")`)) !== "true") await leePhone.tap(SCROLL, "the scroll");
    await moPhone.until(`${SCROLL}?.getAttribute("aria-pressed") === "true"`, "the band's scroll");
    await moPhone.until(`document.querySelector("#sheet-scroll").scrollTop > 4`, "the chart moving", 25_000);
    await pause(1_000);
    const sent = (await leePhone.evaluate<string[]>("window.__sent")).length;
    await moPhone.evaluate(`(window.__got.length = 0, window.__sounds.length = 0, window.__tops = [], window.__tick = setInterval(() => window.__tops.push(document.querySelector("#sheet-scroll").scrollTop), 250))`);
    await leePhone.away();
    await leePhone.offers("for the leader");
    await pause(4_000);
    await leePhone.tap(BUTTON, "the Live button");
    await leePhone.onStage(gig);
    await waitFor("Lee to lead still", 5_000, async () => (await leePhone.strip()) === "leading");
    await leePhone.clicks("the click back with no tap");
    await pause(3_000);
    assert.deepEqual((await leePhone.evaluate<string[]>("window.__sent")).slice(sent), [], "Lee's phone sent no change");
    assert.deepEqual(await moPhone.evaluate("window.__got"), [], "Mo's phone was told of none, so 0 stops");
    const { sounds, tops } = await moPhone.evaluate<{ sounds: { time: number }[]; tops: number[] }>(`(clearInterval(window.__tick), { sounds: window.__sounds, tops: window.__tops })`);
    const times = [...new Set(sounds.map((sound) => Math.round(sound.time)))].sort((a, b) => a - b);
    assert.ok(times.length >= 8, `Mo's phone clicked all the while (${times.length} clicks)`);
    const widest = Math.max(...times.slice(1).map((time, i) => time - times[i]));
    assert.ok(widest < BEAT_MS * 1.2, `no gap in Mo's click: the widest is ${widest} ms of a ${Math.round(BEAT_MS)} ms beat`);
    // Two seconds are longer than any step a slow scroll takes between two pixels.
    const still = tops.slice(8).findIndex((top, i) => top <= tops[i]);
    assert.equal(still, -1, `Mo's chart moved in every 2 s (${js(tops)})`);
    return `${times.length} clicks, widest gap ${widest} ms, chart ${Math.round(tops[0])} to ${Math.round(tops.at(-1)!)} px`;
  });

  /** The band's click runs and Mo follows it. */
  const clicking = async () => {
    const gig = await live();
    await moPhone.synced();
    await leePhone.tap(METRONOME, "the metronome");
    await moPhone.clicks("the click");
    return gig;
  };
  const thereAndBack = async (gig: Session) => {
    await moPhone.away();
    await moPhone.offers("for a follower");
    await moPhone.quiet("silence off the stage");
    await moPhone.tap(BUTTON, "the Live button");
    await moPhone.onStage(gig);
  };

  await check("follower-on: Mo's metronome was on, Mo goes away and back, and the click is back with no tap", async () => {
    await thereAndBack(await clicking());
    await moPhone.clicks("the click back");
    assert.equal(await moPhone.evaluate(`${METRONOME}.getAttribute("aria-pressed")`), "true", "and it reads on");
  });

  await check("follower-off: Mo's metronome was off, Mo goes away and back, and it stays off while the band's runs on", async () => {
    const gig = await clicking();
    await moPhone.tap(METRONOME, "the metronome, off");
    await moPhone.quiet("silence");
    await thereAndBack(gig);
    await moPhone.synced();
    assert.equal(await moPhone.heard(3_000), 0, "Mo's phone stays silent");
    assert.equal(await moPhone.evaluate(`${METRONOME}.getAttribute("aria-pressed")`), "false", "and it reads off");
    assert.ok((await leePhone.heard(1_500)) > 0, "while the band's click runs on");
  });

  await check("words: every way into a live session reads Live, and no screen says Back to Live, Join gig or Join Live", async () => {
    await goLive();
    await moPhone.evaluate(`localStorage.setItem("leadSheetsPersonal", JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem("leadSheetsPersonal") || "{}")).map(([id, mine]) => [id, { ...mine, clickAsked: false }]))))`);
    await moPhone.load("about:blank").catch(() => {});
    await moPhone.load(`${origin}/#/songs`);
    try {
      await moPhone.offers("on My Songs");
      const wrong = /Back to Live|Join gig|Join Live|\bQA\b|live-return|\bcook\b/i;
      const text = () => moPhone.evaluate<string>("document.body.innerText");
      assert.equal(await moPhone.evaluate(`${BUTTON}.innerText.trim()`), "Live", "the button");
      assert.equal(await moPhone.evaluate(`${STRIP_JOIN}?.innerText.trim()`), "Live", "the strip's button");
      await moPhone.openMenu();
      assert.doesNotMatch(await text(), wrong);
      await moPhone.shutMenu();
      await moPhone.go(`#/band/${bandId}`);
      await moPhone.until(bandPageReady(bandId), "the band page", 15_000);
      await moPhone.until(`document.querySelector(".live-banner [data-live-gig] button")`, "the band page's way in", 20_000);
      assert.equal(await moPhone.evaluate(`document.querySelector(".live-banner [data-live-gig] button").innerText.trim()`), "Live", "the band page's button");
      assert.doesNotMatch(await text(), wrong);
    } finally {
      await moPhone.tap(BUTTON, "the Live button").catch(() => {});
      await moPhone.tap(ANSWER, "Click out loud").catch(() => {});
    }
  });

  await check("no-live: with no live session, and with a live list that can't be read, neither control shows and the app works", async () => {
    // The band's page can follow a live session through its room, without reading the live list.
    // Check what the live list offers from My Songs, however the previous case left this phone.
    await moPhone.evaluate('(location.hash = "#/songs", window.__old = true, location.reload())');
    await moPhone.until('!window.__old && location.hash === "#/songs" && document.querySelector(".shell-header")', "My Songs", 20_000);
    await moPhone.look();
    await pause(500);
    await neither(moPhone, "with nothing live");
    await goLive();
    await moPhone.evaluate(`(sessionStorage.setItem("failLive", "1"), window.__old = true, location.reload())`);
    try {
      await moPhone.until(`!window.__old && document.querySelector(".shell-header") && window.__asks > 0`, "the app, with no live list", 20_000);
      await pause(500);
      await neither(moPhone, "with no list");
      await moPhone.openMenu();
      await moPhone.tap(`${PANEL}.querySelector('[data-nav="setlists"]')`, "Setlists");
      await moPhone.until(`location.hash === "#/setlists"`, "Setlists open");
    } finally {
      await moPhone.evaluate(`(sessionStorage.removeItem("failLive"), window.__old = true, location.reload())`);
      await moPhone.until(`!window.__old && document.querySelector(".shell-header")`, "the app again", 20_000);
    }
    await moPhone.offers("once the list is read");
  });

  await check("cost: a phone in a session and away from it asks for the live list no more than once every 30 s", async () => {
    await live();
    await moPhone.away();
    await pause(500);
    const from = await moPhone.evaluate<number>("window.__asks");
    await pause(COST_MS);
    const asks = (await moPhone.evaluate<number>("window.__asks")) - from;
    const most = Math.ceil(COST_MS / LIVE_LIST_EVERY_MS);
    assert.ok(asks <= most, `${asks} requests in ${COST_MS / 1000} s, at most ${most}`);
    return `${asks} requests in ${COST_MS / 1000} s`;
  });

  await check("screens: at five widths, by day and on stage, every header holds the button at 44 px with nothing over it, cut or sideways", async () => {
    const gig = await goLive();
    await leePhone.into(gig);
    await moPhone.away();
    await moPhone.offers("before the screens");
    const gusPhone = await gusIn(gig);
    await gusPhone.go("#/songs");
    const other = await goLive(ada, "Sunday Porch");
    // A song of Mo's own, the first of the built-in ones.
    const song = await moPhone.evaluate<string>(`document.querySelector('#sheet-scroll a[href^="#/song/"]')?.getAttribute("href") ?? ""`);
    assert.ok(song, "a song on My Songs");
    const SCREENS: [string, Phone, string][] = [
      ["songs", moPhone, "#/songs"],
      ["song", moPhone, song],
      // The same song scrolled, with its bar folded to one row.
      ["song-folded", moPhone, song],
      ["messages", moPhone, "#/messages"],
      ["guest", gusPhone, "#/songs"],
      ["guest-gig", gusPhone, `#/gig/${gig.bandId}/${gig.gigId}`],
      // Last for Mo: a player who answered the click question is taken into a session by these two screens. The gig first,
      // because the band page takes whichever live gig the server lists first, and the ids that order them are random.
      ["gig", moPhone, `#/gig/${gig.bandId}/${gig.gigId}`],
      ["band", moPhone, `#/band/${bandId}`],
      // In the first session, on the sheet of another that is live.
      ["other-gig", moPhone, `#/gig/${other.bandId}/${other.gigId}/0`],
    ];
    const measure = `(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      const seen = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible";
      const header = document.querySelector(".shell-header"), pill = ${BUTTON};
      const others = [...header.querySelectorAll("button, a, .shell-title")].filter((el) => el !== pill && !el.closest(".nav-menu-panel") && seen(el));
      const a = box(pill);
      const hit = document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2);
      return {
        pill: a, reached: pill.contains(hit), sideways: document.documentElement.scrollWidth - innerWidth, wide: innerWidth,
        over: others.filter((el) => { const b = box(el); return a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5; }).map((el) => el.getAttribute("aria-label") ?? el.textContent),
        small: others.filter((el) => el.matches("button")).map((el) => [el.getAttribute("aria-label") ?? el.textContent, box(el)]).filter(([, b]) => b.width < 43.9 || b.height < 43.9).map(([name]) => name),
        title: box(header.querySelector(".shell-title")).width, name: pill.getAttribute("aria-label") ?? pill.innerText, word: pill.innerText.trim(),
      };
    })()`;
    type Measured = { pill: { left: number; right: number; width: number; height: number }; reached: boolean; sideways: number; wide: number; over: string[]; small: string[]; title: number; name: string; word: string };
    const wrong: string[] = [];
    try {
      for (const [name, phone, hash] of SCREENS) {
        await phone.go(hash);
        await phone.until(`location.hash === ${js(hash)} && ${SHOWN}(${BUTTON})`, `the Live button on ${name}`, 15_000);
        if (name === "gig") await phone.until(`${js(IN)}.includes(${STRIP}?.dataset.strip)`, "taken into the session on screen", 15_000);
        if (name === "band") await phone.until(bandPageReady(bandId), "the band page", 15_000);
        for (const theme of ["day", "stage"]) {
          await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          for (const width of WIDTHS) {
            await phone.size(width);
            if (name === "song-folded") {
              await phone.evaluate(`document.querySelector("#sheet-scroll").scrollTo(0, 0)`);
              await pause(100);
              await phone.evaluate(`document.querySelector("#sheet-scroll").scrollTo(0, 600)`);
              await phone.until(`document.querySelector('.song-chrome-bar[data-folded="song"]')`, `the bar folded at ${width}`);
            }
            await pause(250);
            const at = `${name} ${width} ${theme}`, onSong = name === "song" || name === "song-folded";
            const m = await phone.evaluate<Measured>(measure);
            if (m.pill.width < 43.9 || m.pill.height < 43.9) wrong.push(`${at}: the button is ${m.pill.width} by ${m.pill.height}`);
            if (!m.reached || m.pill.left < 0 || m.pill.right > m.wide) wrong.push(`${at}: a tap does not reach the button`);
            if (m.sideways > 0) wrong.push(`${at}: the page scrolls ${m.sideways} px sideways`);
            if (m.over.length) wrong.push(`${at}: the button is over ${m.over.join(", ")}`);
            if (onSong && m.title < 80) wrong.push(`${at}: the title has ${m.title} px`);
            if (!m.name.startsWith("Live")) wrong.push(`${at}: the button is called ${m.name}`);
            if (m.word !== "Live" && !(onSong && width < 390 && m.word === "")) wrong.push(`${at}: the button reads "${m.word}"`);
            if (SHOTS) await phone.shot(`${name}-${width}-${theme}.png`);
          }
        }
      }
      // The menu with its row, at the narrowest and the widest.
      await moPhone.go("#/songs");
      for (const width of [360, 1280]) {
        await moPhone.size(width);
        await moPhone.openMenu();
        const row = await moPhone.evaluate<{ width: number; height: number; right: number }>(`(() => { const r = ${ROWS}[0].getBoundingClientRect(); return { width: r.width, height: r.height, right: r.right }; })()`);
        if (row.height < 43.9 || row.width < 43.9 || row.right > width) wrong.push(`menu ${width}: the row is ${js(row)}`);
        if (SHOTS) await moPhone.shot(`menu-${width}-stage.png`);
        await moPhone.shutMenu();
      }
    } finally {
      for (const phone of [moPhone, gusPhone]) {
        await phone.evaluate(`document.documentElement.dataset.theme = "stage"`);
        await phone.size(390);
      }
    }
    assert.deepEqual(wrong, []);
    return `${SCREENS.length} screens, ${WIDTHS.length} widths, 2 themes`;
  });

  await check("no page errors", async () => {
    for (const phone of phones) assert.deepEqual(await phone.evaluate<string[]>("window.__errors"), [], `${phone.name}'s phone`);
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  await Promise.all(sites.map((site) => site.close()));
  await worker.dispose();
}
if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
