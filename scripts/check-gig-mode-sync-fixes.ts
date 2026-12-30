/**
 * check:gig-mode-sync-fixes (Dec 27 2026, from the Dec 26 preview gig). Two real phones, each its own headless Chrome,
 * play a live gig through the real Worker: Lee leads, and Mo, then Kit, follow.
 *
 * - T  the top bar names position, key and BPM, readable, at 360, 390, 768, 1024 and 1280 px, for the leader and a member.
 * - S  a member with no direct path to the leader leaves Syncing in under 3 s, on a clock of 8 pings as before,
 *      and 8 pings taken while a page stood still are not yet a clock.
 * - D  the beat dot follows the shared click on both phones: on from Count in, off on Stop and on a song change, and
 *      never drawn while the Beat dot setting is off. D5: the click and the scroll run on through a hand-off and back.
 *      D6: a song with no tempo is silent until it gets one. D7: a phone's click stays off through song and lead changes.
 * - R  a reload while the band is on song 3, and a phone that opens the gig fresh, never draw song 1.
 * - G  the gig page says what is true while the gig is planned and once it is live.
 * - B  the leader's news clears "isn't answering" and "dropped", though their phone still answers no ping.
 * - L  a member who joins the band mid-gig asks, the leader lets them in with one tap, and only them; everyone else is refused.
 * - J  Join gig, once offered to a player just let in, stays until they tap it or the gig ends.
 *
 * `GIG_SYNC_SHOTS=<folder>` keeps screenshots; `GIG_SYNC_CASES=D1,L1` runs some cases. A case may use what the one before
 * it left on the phones, so a short list names every case its own needs.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { addPing, bandNow, confidence, newClock, type BandMs, type Clock, type LocalMs } from "../src/band-time.ts";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

type Json = Record<string, any>;
type Reply = { status: number; body: Json };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const PASSWORD = "violet tram 42 lantern";
const SHAPE = { "X-Song-Shape": "chordpro" };
const SHOTS = process.env.GIG_SYNC_SHOTS ?? "";
const ONLY = (process.env.GIG_SYNC_CASES ?? "").split(",").filter(Boolean);
const SYNC_MS = 3_000;
const PRE_LIVE = "starts when the gig goes live";
const ASK = "Ask to join tonight's lineup";
const SONGS: { title: string; key: string; bpm: number | null }[] = [
  { title: "Porch Light Waltz", key: "G", bpm: 92 },
  { title: "Cold Brew Shuffle", key: "F#m", bpm: 128 },
  { title: "Harbor Bell", key: "Bb", bpm: null },
];
const words = ["amber", "bicycle", "canvas", "dandelion", "ember", "fiddle", "granite", "harbor"];
const chordpro = (song: (typeof SONGS)[number]) =>
  [`{title: ${song.title}}`, "{artist: The Late Shift}", `{key: ${song.key}}`, ...(song.bpm ? [`{tempo: ${song.bpm}}`] : []), "{time: 4/4}", '{start_of_verse: label="VERSE"}', ...Array.from({ length: 40 }, (_, n) => `[G]${words[n % 8]} [D]${words[(n * 3 + 1) % 8]} ${n + 1}`), "{end_of_verse}"].join("\n");

let failed = 0;
let ran = 0;
let where: () => Promise<string> = async () => "";
async function check(name: string, run: () => Promise<string | void>) {
  if (ONLY.length && !ONLY.includes(name.split(" ")[0])) return;
  ran += 1;
  try {
    const note = await run();
    console.log(`ok   ${name}${note ? ` (${note})` : ""}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    console.log(`     the phones were at ${await where().catch(() => "?")}`);
  }
}

/** Polls `probe` until it gives a value, for at most `ms`. */
async function waitFor<T>(what: string, ms: number, probe: () => Promise<T | null | undefined | false>): Promise<T> {
  let last = "";
  for (const end = Date.now() + ms; Date.now() < end; await pause(40)) {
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
/** The audio clock runs with no tap, so each phone's own click can be read. */
const SOUND = ["--autoplay-policy=no-user-gesture-required"];
const sites: Site[] = [await openSite(root, "check-gig-sync-leader", () => apiBase, SOUND), await openSite(root, "check-gig-sync-member", () => apiBase, SOUND)];
// Both phones open the first site's address, so the Worker has the one origin a real one has.
const origin = sites[0].origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

async function player(name: string, handle: string) {
  const made = await passwordPlayer(base, origin, name, handle);
  const call = made.call.bind(made);
  made.call = (path, body, headers = {}) => call(path, body, { ...SHAPE, ...headers });
  const salt = (await made.call("/api/auth/password/salt", { handle })).body.salt as string;
  return Object.assign(made, { key: await passwordKey(PASSWORD, salt) });
}
type Player = Awaited<ReturnType<typeof player>>;

const ada = await player("Ada Lowe", "adalowe");
const lee = await player("Lee Orr", "leeorr");
const mo = await player("Mo Diaz", "modiaz");
const kit = await player("Kit Lark", "kitlark");
const ray = await player("Ray Quill", "rayquill");
const rex = await player("Rex Moon", "rexmoon");
const joy = await player("Joy Fenn", "joyfenn");

const bandId = ok(await ada.call("/api/bands/create", { name: "The Late Shift" }), "Ada makes the band").bandId as string;
const code = ok(await ada.call("/api/codes", { kind: "band", bandId }), "Ada's invite").code as string;
for (const who of [lee, mo]) ok(await who.call("/api/bands/join", { code }), `${who.name} joins`);
const songIds: string[] = [];
for (const song of SONGS) songIds.push(ok(await ada.call("/api/bands/library/share-song", { bandId, song: { chordpro: chordpro(song) }, choice: "public", localId: null }), "Ada shares a song").songId);
const setlistId = ok(await ada.call("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds, tags: [], choice: "public", localId: null }), "Ada shares the set").setlistId as string;
const gigId = `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const day = new Date();
const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
ok(await ada.call("/api/bands/gig/plan", { bandId, setlistId, gigId, name: "Grange Hall", date, lineup: [ada, lee, mo].map((who) => who.userId), leader: lee.userId, backup: null }), "Ada plans the gig");
const gig = { bandId, gigId };
const opened = async (who: Player = ada) => ok(await who.call("/api/bands/gig/open", gig), `${who.name} reads the gig`);
const PAGE = `#/gig/${bandId}/${gigId}`;

// ---- a phone --------------------------------------------------------------------------------------------------

/**
 * Runs before the app on every load. `noDirect` keeps the leader's and the member's introductions from leaving, so no
 * direct link can open, as between two phones on networks with no path; `noPongs` loses the leader's answers to this
 * phone's pings while the Room's own messages still arrive. A path in `__hold` has its replies wait until it is taken out,
 * and `__calls` lists the paths asked. Every song drawn, strip shown and dot flash is written down, and so is every change
 * sent (`__ops`) and every click given to the audio clock, with the time it was silenced (`__clicks`).
 */
const HOOKS = `(() => {
  const flag = (name) => { try { return sessionStorage.getItem(name) === "1"; } catch { return false; } };
  const Real = window.WebSocket;
  window.WebSocket = class extends Real {
    send(data) {
      if (flag("noDirect") && String(data).includes('"kind":"intro"')) return;
      if (window.__noBeats && data === "beat") return;
      note(" > ", data);
      return super.send(data);
    }
    addEventListener(type, listener, options) {
      if (type !== "message") return super.addEventListener(type, listener, options);
      return super.addEventListener(type, (event) => { if (!(window.__noPongs && String(event.data).includes('"k":"pong"'))) { note(" < ", event.data); listener.call(this, event); } }, options);
    }
  };
  window.__ops = [];
  for (const line of [Real, RTCDataChannel]) {
    const send = line.prototype.send;
    line.prototype.send = function (data) {
      const op = typeof data === "string" && data.match(/"op":\\{"kind":"(\\w+)"/);
      if (op) window.__ops.push(op[1]);
      return send.call(this, data);
    };
  }
  window.__clicks = [];
  const gains = new Map();
  const { connect, disconnect } = AudioNode.prototype;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (this instanceof OscillatorNode) gains.set(this, to);
    return connect.call(this, to, ...rest);
  };
  AudioNode.prototype.disconnect = function (...rest) {
    for (const click of window.__clicks) if (click.gain === this) click.cutAt ??= this.context.currentTime;
    return disconnect.apply(this, rest);
  };
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (time) {
    window.__clicks.push({ time, cutAt: null, gain: gains.get(this) });
    return start.call(this, time);
  };
  const realFetch = window.fetch;
  window.__hold = new Set();
  window.__calls = [];
  window.fetch = async (input, init) => {
    const path = new URL(input.url ?? input, location.href).pathname;
    window.__calls.push(path);
    const reply = await realFetch(input, init);
    while (window.__hold.has(path)) await new Promise((done) => setTimeout(done, 20));
    return reply;
  };
  const now = () => performance.timeOrigin + performance.now();
  window.__seen = [];
  window.__flashes = [];
  window.__frames = [];
  const note = (way, data) => window.__frames.push(Math.round(now()) + way + String(data).slice(0, 170));
  let last = "";
  let lit = false;
  const look = () => {
    const song = document.querySelector(".sheet .sheet-name")?.textContent ?? "";
    const strip = document.querySelector(".gig-strip")?.dataset.strip ?? "";
    const key = song + "|" + strip;
    if (key !== last) window.__seen.push({ at: now(), song, strip });
    last = key;
    const on = document.querySelector(".beat-dot")?.dataset.beat === "on";
    if (on && !lit) window.__flashes.push(now());
    lit = on;
    next();
  };
  // The lateFrames flag draws this record's frames 400 ms apart, as a loaded machine does.
  const next = () => (flag("lateFrames") ? setTimeout(() => requestAnimationFrame(look), 400) : requestAnimationFrame(look));
  requestAnimationFrame(look);
})()`;

type Seen = { at: number; song: string; strip: string };

async function phoneOn(site: Site) {
  await appPage(site);
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOKS });
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const until = (expression: string, what: string, ms = 10_000) => waitFor(what, ms, () => evaluate<boolean>(`!!(${expression})`));
  const width = (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: px < 700 ? 780 : 900, deviceScaleFactor: 2, mobile: px < 1100 });
  const load = async (url: string) => {
    await site.send("Page.navigate", { url });
    await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app to load", 20_000);
  };
  const button = (text: string) => `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled)`;
  const tap = async (target: string, what: string, ms = 10_000) => {
    await until(target, what, ms);
    await evaluate(`${target}.click()`);
  };
  const strip = () => evaluate<string>(`document.querySelector(".gig-strip")?.dataset.strip ?? ""`);
  const song = () => evaluate<string>(`document.querySelector(".sheet .sheet-name")?.textContent ?? ""`);
  const seen = () => evaluate<Seen[]>("window.__seen");
  const text = () => evaluate<string>(`(document.querySelector(".app")?.innerText ?? "").replace(/\\s+/g, " ")`);
  const phone = {
    site, evaluate, until, width, load, button, tap, strip, song, seen, text,
    dots: () => evaluate<number>(`document.querySelectorAll(".beat-dot").length`),
    async signIn(who: Player) {
      await load(`${origin}/#/songs`);
      const post = (path: string, body: object) =>
        evaluate<number>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json", "X-Song-Shape": "chordpro" }, body: ${js(js(body))} }).then((r) => r.status)`);
      await post("/api/auth/sign-out", {});
      assert.equal(await post("/api/auth/password/sign-in", { handle: who.handle, key: who.key }), 200, `${who.name} signs in`);
      await evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)})`);
      await phone.reload();
      await until(`document.querySelector(".shell-header")`, "the app for the signed-in player", 20_000);
    },
    async reload() {
      const old = await evaluate<number>("performance.timeOrigin");
      await site.send("Page.reload");
      await until(`performance.timeOrigin > ${old}`, "the reloaded page", 20_000);
    },
    async go(hash: string) {
      await evaluate(`location.hash = ${js(hash)}`);
    },
    async answerClick() {
      if (await evaluate<boolean>(`!!document.querySelector(".gig-question")`)) await evaluate(`[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent === "Dot only").click()`);
    },
    /** `lit` waits for the beat dot to flash before each picture, and takes it again if the flash was over by then. */
    async shot(name: string, lit = false) {
      if (!SHOTS) return;
      mkdirSync(SHOTS, { recursive: true });
      for (const theme of ["stage", "day"]) {
        await evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await pause(200);
        const isLit = () => evaluate<boolean>(`document.querySelector(".beat-dot")?.dataset.beat === "on"`);
        let png = "";
        for (let i = 0; i < (lit ? 12 : 1); i += 1) {
          if (lit) await evaluate(`new Promise((done) => { const from = window.__flashes.length; const look = () => (window.__flashes.length > from ? done(0) : requestAnimationFrame(look)); look(); })`);
          png = (await site.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: lit })).data;
          if (!lit || (await isLit())) break;
        }
        writeFileSync(join(SHOTS, `${name}-${theme}.png`), Buffer.from(png, "base64"));
      }
      await evaluate(`document.documentElement.dataset.theme = "stage"`);
    },
  };
  return phone;
}
type Phone = Awaited<ReturnType<typeof phoneOn>>;

const lead = await phoneOn(sites[0]);
const member = await phoneOn(sites[1]);
where = async () => `leader: ${await lead.evaluate("location.hash")} ${(await lead.text()).slice(0, 160)} · member: ${await member.evaluate("location.hash")} ${(await member.text()).slice(0, 220)}`;

/** The setting on this phone, written the way Settings writes it, and read by the next load. */
const isSong = (phone: Phone, n: number, ms = 8_000) => waitFor(`song ${n} on screen`, ms, async () => (await phone.song()) === SONGS[n - 1].title);
/** Holds a control of the leader's drawer for the half second a move of the band takes, opening the drawer first. */
async function drawer(control: "count-in" | "stop") {
  const button = `document.querySelector('.stage-drawer [data-stage="${control}"]')`;
  if (!(await lead.evaluate<boolean>(`!!${button}`))) await lead.tap(`document.querySelector("[data-stage-handle]")`, "the leader's drawer handle");
  await lead.until(button, `${control} in the leader's drawer`);
  await lead.evaluate(`${button}.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
  await pause(700);
  await lead.evaluate(`${button}?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
}
const countIn = () => drawer("count-in");
const stopClick = () => drawer("stop");
const step = (way: "Next" | "Previous") => lead.tap(`document.querySelector('[aria-label="${way} song"]:not([disabled])')`, `${way} on the leader's bar`);
const FOLLOWING = ["synced", "leading"];

// ---- before the gig, and the start ----------------------------------------------------------------------------

await lead.signIn(lee);
await member.signIn(mo);

for (const [phone, who] of [[lead, "Lee"], [member, "Mo"]] as const) {
  await phone.go(PAGE);
  await phone.until(`document.querySelector(".gig-view") && (document.querySelector(".gig-count") || ${phone.button("Get ready")})`, `the gig page on ${who}'s phone`, 15_000);
  if (await phone.evaluate<boolean>(`!!${phone.button("Get ready")}`)) await phone.tap(phone.button("Get ready"), "Get ready");
  await phone.until(`document.querySelector(".gig-count")`, `the set on ${who}'s phone`, 15_000);
}

await check("G1 while the gig is planned, a member's gig page says following starts when it goes live", async () => {
  assert.ok((await member.text()).includes(PRE_LIVE), "the helper line is there before the start");
});

{
  const hold = `[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Hold to start the gig")`;
  await lead.until(hold, "Hold to start on the leader's strip", 15_000);
  await lead.evaluate(`${hold}.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))`);
  await waitFor("the gig to go live", 15_000, async () => {
    await lead.answerClick();
    return (await opened()).gig.status === "live";
  });
  await waitFor("the leader's phone to lead", 10_000, async () => (await lead.strip()) === "leading");
  await isSong(lead, 1);
}

/** When the member's page first drew Synced. The strip says so up to a frame before the page's record does, and a loaded machine's frames are slow. */
const firstSynced = (since = 0) => waitFor("Synced in the page's record", 5_000, async () => (await member.seen()).find((s) => s.at >= since && s.strip === "synced")?.at);

/** Taps Join gig and times the phone from the tap to its first Synced, answering the click question on the way. */
async function joinGig(phone: Phone) {
  await phone.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
  const button = `[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Live" && !b.disabled)`;
  await phone.until(button, "Join gig on the strip", 40_000);
  await phone.evaluate(`(() => { window.__tapped = performance.timeOrigin + performance.now(); ${button}.click(); })()`);
  await waitFor("the phone to be synced", 30_000, async () => {
    await phone.answerClick();
    return FOLLOWING.includes(await phone.strip());
  });
  await firstSynced(await phone.evaluate<number>("window.__tapped"));
  return phone.evaluate<{ ms: number; syncing: number }>(`(() => {
    const seen = window.__seen.filter((s) => s.at >= window.__tapped);
    const synced = seen.find((s) => s.strip === "synced").at;
    const from = seen.find((s) => s.strip === "syncing" || s.strip === "waiting")?.at ?? synced;
    return { ms: Math.round(synced - window.__tapped), syncing: Math.round(synced - from) };
  })()`);
}

await member.evaluate(`sessionStorage.setItem("noDirect", "1")`);
await check("S3 pings taken while a page stood still give no clock until 8 of them agree", async () => {
  // Band time is this phone's time plus 5000. A reply that waited 0.5 to 1.2 s in a page that stood still is stamped late.
  const ping = (clock: Clock, at: number, wait: number) => addPing(clock, { t0: at as LocalMs, t1: (at + 10 + wait) as LocalMs, band: (at + 5005 + wait) as BandMs }, null);
  let clock = newClock();
  for (let i = 0; i < 8; i += 1) clock = ping(clock, i * 100, i < 4 ? 0 : 1200 - i * 100);
  assert.equal(confidence(clock, 1_300 as LocalMs), "syncing", "8 pings that disagree are not a clock");
  for (let i = 8; i < 12; i += 1) clock = ping(clock, 1_300 + i * 100, 0);
  assert.equal(confidence(clock, 2_500 as LocalMs), "synced", "8 that agree are");
  const off = bandNow(clock, 2_500 as LocalMs)! - 7_500;
  assert.ok(Math.abs(off) < 1, `the clock is ${off.toFixed(1)} ms off`);
  return `then ${Math.abs(off).toFixed(1)} ms off`;
});

await check("S1 a member with no direct path to the leader leaves Syncing in under 3 s", async () => {
  const took = await joinGig(member);
  assert.ok(took.syncing < SYNC_MS, `Syncing lasted ${took.syncing} ms, ${took.ms} ms from the tap`);
  return `Syncing ${took.syncing} ms, ${took.ms} ms from the tap`;
});
if (!FOLLOWING.includes(await member.strip())) await joinGig(member);
await check("S0 on a phone whose frames come late, Synced is still timed from the page's own record", async () => {
  await member.evaluate(`sessionStorage.setItem("lateFrames", "1")`);
  try {
    await member.reload();
    await waitFor("the phone synced after the reload", 20_000, async () => (await member.strip()) === "synced");
    const from = await member.evaluate<number>("performance.timeOrigin");
    const first = await firstSynced();
    assert.ok(first > from, `synced ${Math.round(first - from)} ms after the load`);
  } finally {
    await member.evaluate(`sessionStorage.removeItem("lateFrames")`);
    await member.reload();
    await waitFor("the phone synced again", 20_000, async () => (await member.strip()) === "synced");
  }
});
await check("S2 with a direct path open, the phone moves to it and never goes back to Syncing", async () => {
  // Joining made this Chrome's first RTCPeerConnection, which holds the page still for 2 to 3 s; a reload inside that would time the hold.
  await pause(4_000);
  try {
    await member.evaluate(`sessionStorage.removeItem("noDirect")`);
    await member.reload();
    await waitFor("the phone synced after the reload", 15_000, async () => (await member.strip()) === "synced");
    const from = await member.evaluate<number>("performance.timeOrigin");
    const first = (await firstSynced()) - from;
    const words = () => member.evaluate<string>(`document.querySelector(".gig-strip-words")?.textContent ?? ""`);
    await waitFor("a direct link", 12_000, async () => /Wi-Fi/.test(await words()));
    await pause(1_000);
    const strips = (await member.seen()).map((s) => s.strip);
    assert.ok(strips.slice(strips.indexOf("synced")).every((strip) => strip === "synced"), `the strip after the first Synced: ${js(strips)}`);
    assert.ok(first < SYNC_MS, `synced ${Math.round(first)} ms after the load`);
    return `synced ${Math.round(first)} ms after the load, then ${js(await words())}`;
  } finally {
    // The cases after this one need the server link, whether or not this one passed.
    await member.evaluate(`sessionStorage.setItem("noDirect", "1")`);
    await member.reload();
    await waitFor("the phone back on the server link", 15_000, async () => (await member.strip()) === "synced");
  }
});
await member.until(`location.hash.startsWith(${js(`${PAGE}/`)})`, "the member's gig sheet");
await isSong(member, 1);

// ---- the top bar ----------------------------------------------------------------------------------------------

type Line = { text: string; lines: number; whole: boolean; seen: boolean; clear: boolean };
/** The title, and under 600 px the key and BPM line below it. `until` measures the title's first words alone, for one whose tail is cut. */
const lineOf = (phone: Phone, selector: string, until = "") =>
  phone.evaluate<Line | null>(`(() => {
    const el = document.querySelector(${js(selector)});
    if (!el || !el.getClientRects().length) return null;
    const range = document.createRange();
    range.selectNodeContents(el);
    const cut = ${js(until)};
    if (cut) range.setEnd(el.firstChild, el.firstChild.textContent.indexOf(cut) + cut.length), range.setStart(el.firstChild, 0);
    const words = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const others = [...document.querySelectorAll(".shell-header button, .shell-header a, .shell-title, .gig-key-line")].filter((o) => !el.contains(o) && !o.contains(el)).map((o) => o.getBoundingClientRect()).filter((r) => r.width > 0);
    return {
      text: el.textContent,
      lines: new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size,
      whole: (cut !== "" || (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)) && words.left >= box.left - 0.5 && words.right <= box.right + 0.5,
      seen: style.color !== "rgba(0, 0, 0, 0)" && style.visibility === "visible" && words.width > 0 && words.left >= 0 && words.right <= innerWidth && words.top >= 0 && parseFloat(style.fontSize) >= 13,
      clear: !others.some((r) => r.left < words.right - 0.5 && words.left < r.right - 0.5 && r.top < words.bottom - 0.5 && words.top < r.bottom - 0.5),
    };
  })()`);
const READABLE = { lines: 1, whole: true, seen: true, clear: true };
const KEY_BPM = /^F# minor · ~?128 bpm$/;
const measured = (line: Line | null) => line && { lines: line.lines, whole: line.whole, seen: line.seen, clear: line.clear };

await step("Next");
await isSong(lead, 2);
await isSong(member, 2);
for (const px of [360, 390, 768, 1024, 1280]) {
  await check(`T${px} the top bar names 2 of 3, the key and the BPM, readable, at ${px} px`, async () => {
    let shown = "";
    for (const [phone, who] of [[lead, "leader"], [member, "member"]] as const) {
      await phone.width(px);
      await pause(400);
      // On a phone the title keeps its one row beside the buttons, the count alone below 390 px (CoS, Nov 29 2026), and the key and BPM have the line below it.
      const place = px < 390 ? "2/3" : "2 of 3";
      const title = await lineOf(phone, ".shell-title", px < 600 ? place : "");
      assert.match(title?.text ?? "", px < 390 ? /^2\/3$/ : /^2 of 3 · F# minor · ~?128 bpm$/, `the ${who}'s title reads ${js(title?.text)}`);
      assert.deepEqual(measured(title), READABLE, `the ${who}'s ${px < 600 ? place : "title"} is one whole, readable line`);
      const now = await lineOf(phone, ".gig-key-line");
      if (px < 600) {
        assert.match(now?.text ?? "", KEY_BPM, `the ${who}'s line below the title reads ${js(now?.text)}`);
        assert.deepEqual(measured(now), READABLE, `the ${who}'s key and BPM are one whole, readable line`);
      } else assert.ok(!now, `the ${who}'s title holds the key and BPM, so no line repeats them`);
      shown = px < 600 ? `${place}, then ${now!.text}` : title!.text;
      const page = await phone.evaluate<number>("document.documentElement.scrollWidth - innerWidth");
      assert.ok(page <= 0, `the ${who}'s page does not scroll sideways (${page} px over)`);
      if (px === 360 || px === 390 || px === 1280) await phone.shot(`${who}-gig-${px}`);
      // Scrolled down, the bar folds to one row and still names all three.
      await phone.evaluate(`document.getElementById("sheet-scroll").scrollTop = 400`);
      await pause(500);
      const folded = await lineOf(phone, ".shell-title");
      const foldedNow = await lineOf(phone, ".gig-key-line");
      if (px < 700) await phone.shot(`${who}-gig-folded-${px}`);
      assert.ok(folded?.text === title!.text && folded.lines <= 2 && folded.whole && folded.seen && folded.clear, `the ${who}'s folded title is whole (${js(folded)})`);
      if (px < 390) assert.ok(foldedNow && KEY_BPM.test(foldedNow.text) && js(measured(foldedNow)) === js(READABLE), `the ${who}'s folded bar keeps the key and BPM (${js(foldedNow)})`);
      else assert.ok(!foldedNow, `the ${who}'s folded title holds the key and BPM, so no line repeats them`);
      await phone.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    }
    return shown;
  });
}
for (const phone of [lead, member]) await phone.width(390);
await step("Previous");
await isSong(lead, 1);
await isSong(member, 1);

// ---- the beat dot ---------------------------------------------------------------------------------------------

const dotsOn = (what: string) => waitFor(what, 6_000, async () => (await lead.dots()) === 1 && (await member.dots()) === 1);
const dotsOff = (what: string) => waitFor(what, 6_000, async () => (await lead.dots()) === 0 && (await member.dots()) === 0);
const mod = (value: number, by: number) => ((value % by) + by) % by;

await check("D1 Count in puts the dot on both phones, pulsed on one timeline", async () => {
  assert.deepEqual([await lead.dots(), await member.dots()], [0, 0], "no dot before Count in");
  await countIn();
  await dotsOn("the dot on the leader's and the member's sheet");
  for (const phone of [lead, member]) await phone.evaluate("void (window.__flashes = [])");
  await pause(5_000);
  const [a, b] = [await lead.evaluate<number[]>("window.__flashes"), await member.evaluate<number[]>("window.__flashes")];
  const beat = 60_000 / SONGS[0].bpm!;
  assert.ok(a.length >= 5 && b.length >= 5, `both dots pulse (${a.length} and ${b.length} flashes in 5 s)`);
  const gaps = b.map((t) => { const off = mod(t - a[0] + beat / 2, beat) - beat / 2; return Math.abs(off); }).sort((x, y) => x - y);
  const middle = gaps[Math.floor(gaps.length / 2)];
  assert.ok(middle <= 50, `the two dots flash together (median ${middle.toFixed(1)} ms apart)`);
  for (const px of SHOTS ? [1280, 390] : []) {
    for (const [phone, who] of [[lead, "leader"], [member, "member"]] as const) {
      await phone.width(px);
      await pause(300);
      await phone.shot(`${who}-count-in-${px}`, true);
    }
  }
  return `${a.length} and ${b.length} flashes, median ${middle.toFixed(1)} ms apart`;
});

await check("D2 Stop clears the dot on both phones", async () => {
  await dotsOn("the dot while the click runs");
  await stopClick();
  await dotsOff("no dot after Stop");
});

/** The changes this phone sent that stop the band. */
const stopsSent = async (phone: Phone) => (await phone.evaluate<string[]>("window.__ops")).filter((kind) => kind === "stop");
/** How long each beat lasts on this phone now, in ms, read off its dot. */
async function dotBeat(phone: Phone) {
  await phone.evaluate("void (window.__flashes = [])");
  await pause(3_000);
  const at = await phone.evaluate<number[]>("window.__flashes");
  const gaps = at.slice(1).map((t, i) => t - at[i]).sort((x, y) => x - y);
  return gaps[Math.floor(gaps.length / 2)] ?? Infinity;
}
/** Stops the band's click if it runs, so the next case starts from silence on song 1. */
async function restAtSongOne() {
  for (let i = 0; i < SONGS.length && (await lead.song()) !== SONGS[0].title; i += 1) {
    const from = await lead.song();
    await step("Previous");
    await waitFor("the song before", 8_000, async () => (await lead.song()) !== from);
  }
  await isSong(member, 1);
  if ((await lead.dots()) + (await member.dots()) > 0) await stopClick();
  await dotsOff("no dot after Stop");
}

await check("D3 a song change keeps the click on both phones, at the new song's tempo, and sends no stop", async () => {
  await countIn();
  await dotsOn("the dot while the click runs");
  await pause(3_500);
  for (const phone of [lead, member]) await phone.evaluate("void (window.__ops = [])");
  await step("Next");
  await isSong(member, 2);
  await dotsOn("the dot on the next song");
  await pause(1_000);
  assert.deepEqual([await lead.dots(), await member.dots()], [1, 1], "and it stays on");
  const beat = 60_000 / SONGS[1].bpm!;
  const beats = await Promise.all([dotBeat(lead), dotBeat(member)]);
  for (const each of beats) assert.ok(Math.abs(each - beat) < 40, `the dot beats at the next song's tempo (${each.toFixed(0)} ms, not ${beat.toFixed(0)})`);
  assert.deepEqual([await stopsSent(lead), await stopsSent(member)], [[], []], "no phone sent a stop");
  await step("Previous");
  await isSong(member, 1);
  await stopClick();
  await dotsOff("the leader's Stop still stops everyone");
});

await check("D4 no dot on a phone whose Beat dot is off, while the click runs", async () => {
  await countIn();
  await dotsOn("the dot while the click runs");
  // The pill steps this phone's own setting: tap it until the dot is off with the pill or without it.
  for (let i = 0; i < 4 && (await member.dots()) > 0; i += 1) {
    await member.evaluate(`document.querySelector(".beat-pill")?.click()`);
    await pause(200);
  }
  assert.equal(await member.dots(), 0, "the member's dot is off");
  await pause(1_500);
  assert.deepEqual([await lead.dots(), await member.dots()], [1, 0], "the leader's dot goes on and the member's stays off");
  await stopClick();
  await dotsOff("no dot after Stop");
});

/** Taps the phone's own controls until its click sounds and shows. */
async function soundAndDot(phone: Phone, who: string) {
  const mode = `document.querySelector(".beat-pill")?.getAttribute("aria-label")`;
  // A phone whose click is off has no pill, and its metronome icon turns the click back on.
  if (await phone.evaluate<boolean>(`document.querySelector(".metronome-pill")?.dataset.state === "off"`)) await phone.tap(`document.querySelector(".metronome-pill")`, "the metronome icon");
  await phone.until(mode, `${who}'s beat pill`);
  for (let i = 0; i < 3 && (await phone.evaluate<string>(mode)) !== "Metronome: sound and beat dot"; i += 1) {
    await phone.evaluate(`document.querySelector(".beat-pill").click()`);
    await pause(200);
  }
  assert.equal(await phone.evaluate<string>(mode), "Metronome: sound and beat dot", `${who}'s phone sounds and shows the click`);
}

/** Fails unless each phone gives at least `least` clicks to the ear in the next 3 s. */
async function clicksOn(when: string, least: number) {
  const heard = `window.__clicks.filter((c) => c.cutAt === null || c.cutAt > c.time).length`;
  const count = () => Promise.all([lead, member].map((phone) => phone.evaluate<number>(heard)));
  const before = await count();
  await pause(3_000);
  const after = await count();
  for (const [i, who] of ["Lee", "Mo"].entries()) assert.ok(after[i] >= before[i] + least, `${when}: ${who}'s phone clicks on (${before[i]} then ${after[i]})`);
}

/** Hands the lead from one phone to the other: ••• in the drawer, Hand off, a half-second hold on the name, and Take it. */
async function handLead(from: Phone, to: Phone, who: Player) {
  const more = `document.querySelector('[data-stage="more"]')`;
  if (!(await from.evaluate<boolean>(`!!${more}`))) await from.tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle");
  await from.tap(more, "•••");
  await from.tap(`document.querySelector('[data-stage="hand-off"]')`, "Hand off");
  const name = `document.querySelector('[data-stage-to="${who.userId}"]')`;
  await from.until(name, `${who.name} in the hand-off list`);
  for (const type of ["pointerdown", "pointerup"]) {
    await from.evaluate(`${name}?.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
    await pause(700);
  }
  await to.tap(to.button("Take it"), "Take it on the strip");
  await waitFor(`${who.name}'s phone to lead`, 10_000, async () => (await to.strip()) === "leading");
  await waitFor("the other phone to follow", 10_000, async () => (await from.strip()) !== "leading");
}

await check("D5 a hand-off and a hand back while the click and the scroll run stop neither, send no stop, and double no click", async () => {
  const both = [[lead, "Lee"], [member, "Mo"]] as const;
  const heard = (phone: Phone) => phone.evaluate<number[]>(`window.__clicks.filter((c) => c.cutAt === null || c.cutAt > c.time).map((c) => c.time).sort((a, b) => a - b)`);
  const top = (phone: Phone) => phone.evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
  const runsOn = async (when: string) => {
    for (const [phone, who] of both) assert.deepEqual((await phone.evaluate<string[]>("window.__ops")).filter((kind) => kind === "stop"), [], `${when}: ${who}'s phone sent no stop`);
    const before = await Promise.all(both.map(async ([phone]) => ({ top: await top(phone), clicks: (await heard(phone)).length, dots: await phone.evaluate<number>("window.__flashes.length") })));
    await pause(3_000);
    for (const [i, [phone, who]] of both.entries()) {
      const after = { top: await top(phone), clicks: (await heard(phone)).length, dots: await phone.evaluate<number>("window.__flashes.length") };
      assert.ok(after.clicks >= before[i].clicks + 3 && after.dots >= before[i].dots + 3, `${when}: ${who}'s phone clicks and flashes on (${js(before[i])} then ${js(after)})`);
      assert.ok(after.top > before[i].top + 5, `${when}: ${who}'s sheet scrolls on (${js(before[i])} then ${js(after)})`);
    }
  };
  const pill = `document.querySelector(".live-nav .scroll-pill")`;
  await countIn();
  try {
    for (const [phone, who] of both) await soundAndDot(phone, who);
    await lead.tap(pill, "the Scroll pill");
    for (const [phone, who] of both) await waitFor(`${who}'s sheet to scroll`, 5_000, async () => (await top(phone)) > 2);
    for (const [phone] of both) await phone.evaluate("void (window.__ops = [], window.__clicks = [])");
    for (const [phone] of both)
      await phone.evaluate(`void (() => {
        const still = (window.__still = { longest: 0 });
        let top = NaN;
        let since = performance.now();
        const look = () => {
          const now = performance.now();
          const next = document.getElementById("sheet-scroll")?.scrollTop;
          if (next !== top) since = now;
          top = next;
          still.longest = Math.max(still.longest, now - since);
          if (window.__still === still) requestAnimationFrame(look);
        };
        look();
      })()`);
    await runsOn("before the hand-off");
    await handLead(lead, member, mo);
    await runsOn("after Lee hands Mo the lead");
    await handLead(member, lead, lee);
    await runsOn("after Mo hands it back");
    const beat = 60 / SONGS[0].bpm!;
    const notes: string[] = [];
    const late: string[] = [];
    for (const [phone, who] of both) {
      const times = await heard(phone);
      const gaps = times.slice(1).map((time, i) => time - times[i]);
      const close = gaps.filter((gap) => gap < beat / 2);
      assert.deepEqual(close, [], `${who}'s phone gave one click to each beat`);
      const still = await phone.evaluate<number>("window.__still.longest");
      notes.push(`${who}: ${times.length} clicks, ${Math.round(Math.min(...gaps) * 1000)} to ${Math.round(Math.max(...gaps) * 1000)} ms apart, sheet still for ${Math.round(still)} ms at most`);
      if (Math.max(...gaps) > 1.5 * beat) late.push(`${who}'s click`);
      if (still > 1500 * beat) late.push(`${who}'s sheet`);
    }
    assert.deepEqual(late, [], `nothing stops for more than 1.5 beats, ${Math.round(1500 * beat)} ms (${notes.join(", ")})`);
    return notes.join(", ");
  } finally {
    for (const [phone] of both) await phone.evaluate("void (window.__still = null)");
    // The cases after this one need Lee leading a band that stands still, whether or not this one passed.
    if ((await member.strip()) === "leading") await handLead(member, lead, lee);
    if (await lead.evaluate<boolean>(`${pill}?.getAttribute("aria-pressed") === "true"`)) await lead.tap(pill, "the Scroll pill");
    if ((await lead.dots()) > 0) await stopClick();
    await dotsOff("no dot after Stop");
  }
});

await check("D6 a song with no tempo is silent with no stop sent, and beats in on every phone once the leader gives it one", async () => {
  await countIn();
  try {
    await dotsOn("the dot while the click runs");
    await soundAndDot(lead, "Lee");
    await soundAndDot(member, "Mo");
    for (const phone of [lead, member]) await phone.evaluate("void (window.__ops = [])");
    for (const n of [2, 3]) {
      await step("Next");
      await isSong(member, n);
    }
    await dotsOff("no dot on a song with no tempo");
    await pause(1_000);
    assert.deepEqual([await lead.dots(), await member.dots()], [0, 0], "and it stays silent");
    const field = `document.querySelector(".metronome-controls input")`;
    await lead.tap(`document.querySelector(".metronome-pill")`, "the metronome icon");
    await lead.until(field, "the tempo field");
    await lead.evaluate(`(() => {
      const field = ${field};
      field.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "110");
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.blur();
    })()`);
    await dotsOn("the dot once the song has a tempo");
    for (const phone of [lead, member]) await phone.evaluate("void (window.__flashes = [])");
    await pause(5_000);
    const [a, b] = [await lead.evaluate<number[]>("window.__flashes"), await member.evaluate<number[]>("window.__flashes")];
    const beat = 60_000 / 110;
    assert.ok(a.length >= 7 && b.length >= 7, `both dots pulse (${a.length} and ${b.length} flashes in 5 s)`);
    const gaps = b.map((t) => Math.abs(mod(t - a[0] + beat / 2, beat) - beat / 2)).sort((x, y) => x - y);
    const middle = gaps[Math.floor(gaps.length / 2)];
    assert.ok(middle <= 50, `the two dots flash together (median ${middle.toFixed(1)} ms apart)`);
    await clicksOn("once the song has a tempo", 4);
    await lead.evaluate(`void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await step("Previous");
    await isSong(member, 2);
    await clicksOn("on the song after it", 4);
    assert.deepEqual([await stopsSent(lead), await stopsSent(member)], [[], []], "no phone sent a stop");
    return `${a.length} and ${b.length} flashes, median ${middle.toFixed(1)} ms apart`;
  } finally {
    await lead.evaluate(`void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await restAtSongOne();
  }
});

await check("D7 a phone that turned its click off stays off through a song change and lead changes, and the others click on", async () => {
  const icon = `document.querySelector(".metronome-pill")`;
  const off = () => member.evaluate<boolean>(`${icon}?.dataset.state === "off" && !document.querySelector(".beat-pill")`);
  const quiet = async (when: string) => {
    const clicks = `window.__clicks.filter((c) => c.cutAt === null || c.cutAt > c.time).length`;
    const before = [await lead.evaluate<number>(clicks), await member.evaluate<number>(clicks)];
    await pause(2_000);
    const after = [await lead.evaluate<number>(clicks), await member.evaluate<number>(clicks)];
    assert.ok(after[0] >= before[0] + 2, `${when}: Lee's phone clicks on (${before[0]} then ${after[0]})`);
    assert.equal(after[1], before[1], `${when}: Mo's phone gives no click`);
  };
  await countIn();
  try {
    await dotsOn("the dot while the click runs");
    await soundAndDot(lead, "Lee");
    await soundAndDot(member, "Mo");
    await member.tap(icon, "Mo's metronome icon");
    await waitFor("Mo's click off", 3_000, off);
    await pause(300);
    await quiet("once Mo turns it off");
    await step("Next");
    await isSong(member, 2);
    assert.ok(await off(), "Mo's click is off on the next song");
    await quiet("on the next song");
    await handLead(lead, member, mo);
    await quiet("with Mo leading");
    await handLead(member, lead, lee);
    assert.ok(await off(), "Mo's click is off after giving the lead back");
    await quiet("with Lee leading again");
  } finally {
    if ((await member.strip()) === "leading") await handLead(member, lead, lee);
    if (await off()) await member.tap(icon, "Mo's metronome icon");
    await restAtSongOne();
  }
});

// ---- coming back during song 3 --------------------------------------------------------------------------------

await step("Next");
await isSong(lead, 2);
await step("Next");
await isSong(lead, 3);
await isSong(member, 3);

/** Every song the phone drew since its load, and how long it took to Synced. */
async function cameBack() {
  await waitFor("the member's phone synced again", 30_000, async () => (await member.strip()) === "synced" && (await member.song()) === SONGS[2].title);
  await pause(1_500);
  const seen = await member.seen();
  const from = await member.evaluate<number>("performance.timeOrigin");
  const drawn = [...new Set(seen.map((s) => s.song).filter(Boolean))];
  return { drawn, seen, synced: Math.round(seen.find((s) => s.strip === "synced")!.at - from) };
}

await check("R1 a reload during song 3 draws song 3 and never song 1", async () => {
  await member.evaluate(`location.hash = ${js(`${PAGE}/0`)}`);
  await pause(300);
  await member.reload();
  const back = await cameBack();
  assert.deepEqual(back.drawn, [SONGS[2].title], `drawn, in order: ${js(back.seen.map((s) => [s.song, s.strip]))}`);
  return `synced ${back.synced} ms after the load`;
});

await check("R2 a phone that opens the live gig fresh, with no song kept, never draws song 1", async () => {
  await member.site.send("Page.navigate", { url: "about:blank" });
  await member.load(`${origin}/${PAGE}/0`);
  if (SHOTS) await member.shot("member-rejoining-390");
  const back = await cameBack();
  assert.deepEqual(back.drawn, [SONGS[2].title], `drawn, in order: ${js(back.seen.map((s) => [s.song, s.strip]))}`);
  assert.ok(back.synced < SYNC_MS + 2_000, `synced ${back.synced} ms after the load`);
  return `synced ${back.synced} ms after the load`;
});

// ---- the words while live -------------------------------------------------------------------------------------

await check("G2 once live, the gig page has no pre-live line and says the gig is live", async () => {
  await member.go(PAGE);
  await member.until(`document.querySelector(".gig-view .gig-count")`, "the gig page");
  await waitFor("the gig page to read live", 5_000, async () => /The gig is live/.test(await member.text()));
  assert.ok(!(await member.text()).includes(PRE_LIVE), "the pre-live line is gone");
  await member.width(1280);
  await member.shot("member-live-page-1280");
  await member.width(390);
  await member.shot("member-live-page-390");
  await member.go(`${PAGE}/0`);
  await isSong(member, 3);
});

const LOST = ["quiet", "dropped"];
await check("B1 fresh song changes from the leader clear the not-answering and dropped banners at once", async () => {
  await member.evaluate("void (window.__noPongs = true)");
  await waitFor("the strip to say the leader isn't answering", 20_000, async () => (await member.strip()) === "quiet");
  await waitFor("the strip to say the leader dropped", 40_000, async () => (await member.strip()) === "dropped");
  await member.shot("member-dropped-390");
  const cleared: number[] = [];
  for (const n of [2, 1]) {
    await step("Previous");
    const from = Date.now();
    await isSong(member, n);
    await waitFor(`the banner to clear on song ${n}`, 1_500, async () => !LOST.includes(await member.strip()));
    cleared.push(Date.now() - from);
  }
  // Silence after the news is still silence: the banner is not switched off for good.
  await waitFor("the banner back after 10 s with nothing heard", 20_000, async () => LOST.includes(await member.strip()));
  await step("Next");
  await isSong(member, 2);
  await waitFor("the banner to clear again", 1_500, async () => !LOST.includes(await member.strip()));
  await member.evaluate("void (window.__noPongs = false)");
  await waitFor("the phone synced once pings are answered", 10_000, async () => (await member.strip()) === "synced");
  return `cleared ${cleared.join(" and ")} ms after the tap`;
});

await check("B1r a leader the Room no longer hears, and who answers no ping, reads quiet then dropped, and fresh song changes clear both at once", async () => {
  // B1 leaves the band on song 2, or on song 3 when it stops early.
  if ((await lead.song()) === SONGS[2].title) await step("Previous");
  await isSong(member, 2);
  await lead.evaluate("void (window.__noBeats = true)");
  await member.evaluate("void (window.__noPongs = true)");
  try {
    await waitFor("the strip to say the leader isn't answering", 20_000, async () => (await member.strip()) === "quiet");
    await waitFor("the strip to say the leader dropped", 40_000, async () => (await member.strip()) === "dropped");
    const cleared: number[] = [];
    for (const [button, n] of [["Previous", 1], ["Next", 2]] as const) {
      await step(button);
      const from = Date.now();
      await isSong(member, n);
      await waitFor(`the banner to clear on song ${n}`, 1_500, async () => !LOST.includes(await member.strip()));
      cleared.push(Date.now() - from);
    }
    await waitFor("the banner back after 10 s with nothing heard", 20_000, async () => LOST.includes(await member.strip()));
    return `cleared ${cleared.join(" and ")} ms after the tap`;
  } finally {
    await lead.evaluate("void (window.__noBeats = false)");
    await member.evaluate("void (window.__noPongs = false)");
    await waitFor("the phone synced once the leader is heard", 20_000, async () => (await member.strip()) === "synced");
  }
});

await check("S2r with a direct path open, an auto gig stays on the Room, and the phone never goes back to Syncing", async () => {
  await member.evaluate(`sessionStorage.removeItem("noDirect")`);
  try {
    await member.reload();
    await waitFor("the phone synced after the reload", 15_000, async () => (await member.strip()) === "synced");
    await pause(6_000);
    const strips = (await member.seen()).map((s) => s.strip);
    assert.ok(strips.slice(strips.indexOf("synced")).every((strip) => strip === "synced"), `the strip after the first Synced: ${js(strips)}`);
    assert.match(await member.evaluate<string>(`document.querySelector(".gig-strip-words")?.textContent ?? ""`), /Through the server/);
  } finally {
    await member.evaluate(`sessionStorage.setItem("noDirect", "1")`);
    await member.reload();
    await waitFor("the phone synced again", 15_000, async () => (await member.strip()) === "synced");
    await isSong(member, 2);
  }
});

// ---- the late member ------------------------------------------------------------------------------------------

const lineup = async () => (await opened()).gig.lineup as string[];
const refusal = async (who: Player, path: string, body: object = {}) => {
  const reply = await who.call(path, { ...gig, ...body });
  return `${reply.status} ${reply.body.error}`;
};

await check("L0 with nobody waiting, a gig reads as it always did, with no asks in it", async () => {
  for (const who of [ada, lee, mo]) assert.ok(!("asks" in (await opened(who))), `${who.name}'s read has no asks`);
});

await check("L1 a member who joined the band mid-gig is offered the ask, and it reaches the leader's phone", async () => {
  ok(await kit.call("/api/bands/join", { code }), "Kit joins the band by invite");
  assert.equal(await refusal(kit, "/api/bands/gig/pack"), "403 not-on-lineup", "Kit has no set before being let in");
  await member.signIn(kit);
  await member.go(PAGE);
  await member.until(member.button(ASK), `"${ASK}" on Kit's phone`, 15_000);
  await member.shot("late-ask-390");
  await member.tap(member.button(ASK), "the ask");
  await member.until(`document.querySelector(".gig-late") && !${member.button(ASK)}`, "Kit's phone to say the ask is in");
  await lead.until(`document.querySelector('[data-ask="${kit.userId}"]')`, "Kit's ask on the leader's sheet", 3_000);
  assert.match(await lead.evaluate<string>(`document.querySelector('[data-ask="${kit.userId}"]').textContent`), /Kit Lark asks to join tonight's lineup/);
  await lead.shot("leader-lineup-ask-390");
  assert.ok(!(await lineup()).includes(kit.userId), "asking alone adds no one");
});

await check("L2 only the leader or an admin may let someone in, and an outsider is refused everywhere", async () => {
  assert.equal(await refusal(mo, "/api/bands/gig/admit", { userId: kit.userId }), "403 not-allowed", "a plain member can't admit");
  assert.equal(await refusal(kit, "/api/bands/gig/admit", { userId: kit.userId }), "403 not-allowed", "nor can Kit let Kit in");
  for (const path of ["open", "ask", "pack"]) assert.match(await refusal(rex, `/api/bands/gig/${path}`), /^40[34] /, `an outsider's ${path} is refused`);
  assert.match(await refusal(rex, "/api/bands/gig/admit", { userId: rex.userId }), /^40[34] /, "an outsider's admit is refused");
  assert.match(await refusal(ada, "/api/bands/gig/admit", { userId: rex.userId }), /^40[034] /, "an admin can't admit an outsider");
  assert.equal(((await opened(mo)).asks ?? []).length, 0, "a plain member is not shown who asked");
  assert.deepEqual(await lineup(), [ada, lee, mo].map((who) => who.userId), "the lineup is as it was");
});

await check("L3 one tap by the leader adds only that member, who enters on the band's song", async () => {
  const rev = (await opened()).packRev;
  await lead.evaluate(`[...document.querySelectorAll('[data-ask="${kit.userId}"] button')].find((b) => b.textContent.trim() === "Let in").click()`);
  await waitFor("Kit on the lineup", 5_000, async () => (await lineup()).includes(kit.userId));
  assert.deepEqual(await lineup(), [ada, lee, mo, kit].map((who) => who.userId), "Kit is added and no one else changes");
  assert.equal((await opened()).packRev, rev, "nobody already playing has to download again");
  await lead.until(`!document.querySelector("[data-ask]")`, "the ask gone from the leader's sheet");
  const took = await joinGig(member);
  await isSong(member, 2);
  await member.shot("late-in-390");
  return `synced ${took.ms} ms after Join gig`;
});

await check("L4 an admin lets a second late member in, one who never asked can't be added, and a repeat adds nothing", async () => {
  ok(await ray.call("/api/bands/join", { code }), "Ray joins the band by invite");
  assert.equal(await refusal(ada, "/api/bands/gig/admit", { userId: ray.userId }), "403 not-allowed", "Ray has not asked");
  ok(await ray.call("/api/bands/gig/ask", gig), "Ray asks");
  assert.deepEqual(ok(await ray.call("/api/bands/gig/ask", gig), "Ray asks again").asks.map((ask: Json) => ask.userId), [ray.userId], "one ask, not two");
  for (let i = 0; i < 2; i += 1) ok(await ada.call("/api/bands/gig/admit", { ...gig, userId: ray.userId }), "Ada lets Ray in");
  assert.deepEqual(await lineup(), [ada, lee, mo, kit, ray].map((who) => who.userId));
  ok(await ray.call("/api/bands/gig/pack", gig), "Ray downloads the set");
});

await check("J1 Join gig, once offered to a player just let in, stays while the phone asks again which gigs are live", async () => {
  const PACK = "/api/bands/gig/pack";
  const LIVE = "/api/bands/gig/live";
  const hold = (path: string) => member.evaluate(`void window.__hold.add(${js(path)})`);
  const letGo = (path: string) => member.evaluate(`void window.__hold.delete(${js(path)})`);
  const asked = (path: string) => member.evaluate<number>(`window.__calls.filter((each) => each === ${js(path)}).length`);
  ok(await joy.call("/api/bands/join", { code }), "Joy joins the band by invite");
  await member.signIn(joy);
  await member.go(PAGE);
  await member.tap(member.button(ASK), "the ask", 15_000);
  await member.until(`document.querySelector(".gig-late") && !${member.button(ASK)}`, "Joy's phone to say the ask is in");
  // The offer is drawn first, and the set lands after it: the order a slow server gives.
  await hold(PACK);
  ok(await ada.call("/api/bands/gig/admit", { ...gig, userId: joy.userId }), "Ada lets Joy in");
  await member.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
  await member.until(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Live" && !b.disabled)`, "Join gig on Joy's strip");
  await waitFor("Joy's phone to ask for the set", 10_000, async () => (await asked(PACK)) > 0);
  await hold(LIVE);
  const before = await asked(LIVE);
  await letGo(PACK);
  await waitFor("Joy's phone to ask again which gigs are live", 10_000, async () => (await asked(LIVE)) > before);
  await pause(500);
  const offered = await member.evaluate<boolean>(`!!${`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Live" && !b.disabled)`}`);
  await letGo(LIVE);
  await pause(500);
  const strips = (await member.seen()).map((s) => s.strip);
  const since = strips.slice(strips.indexOf("join"));
  assert.ok(offered && since.every((strip) => strip === "join"), `the strip from the first offer on: ${js(since)}`);
  assert.ok(await member.evaluate<boolean>(`!!${`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Live" && !b.disabled)`}`), "Join gig is still there to tap");
});

await check("L5 an ask on an ended gig is refused kindly", async () => {
  ok(await rex.call("/api/bands/join", { code }), "Rex joins the band");
  const ended = ok(await ada.call("/api/bands/gig/end", gig), "the gig ends");
  assert.deepEqual(await opened(), ended, "the ended gig reads as the end answered");
  assert.match(await refusal(rex, "/api/bands/gig/ask"), /^4\d\d gig-ended$/);
});

await check("J2 Join gig, never tapped, goes once the gig has ended", async () => {
  assert.ok(await member.evaluate<boolean>(`!!${`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Live" && !b.disabled)`}`), "Joy's phone still offers it");
  await member.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
  await member.until(`!${`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Live" && !b.disabled)`}`, "the offer gone from Joy's strip");
});

await Promise.all(sites.map((site) => site.close()));
await worker.dispose();
console.log(failed ? `${failed} of ${ran} failed` : `check:gig-mode-sync-fixes passed, ${ran} cases`);
process.exit(failed ? 1 : 0);
