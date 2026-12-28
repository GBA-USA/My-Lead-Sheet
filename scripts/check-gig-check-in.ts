import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * Gig check-in (plan 6, third cook): before a gig the leader confirms Tonight's players; once it is live the leader and
 * the band's admins see each lineup player Connected, Not connected or Not synced, from one roster message the Room
 * pushes on its socket. Cases K1 to K18, one per pass condition, named by it.
 *
 * The contract these cases fix:
 * - Phone to Room: `{ kind: "roster-ask", gigId }`, and the heartbeat, the fixed text frame `beat`.
 * - Room to phone: `{ kind: "roster", gigId, packRev, rows: { userId, connected, packRev }[] }`, one row per lineup
 *   player, only to the sockets of the lineup's band members, the player leading now and the band's admins, never a guest.
 * - `src/gig-check-in-model.ts` exports `rosterRows(lineup, sockets, receipts, now)` with a socket
 *   `{ userId, lastBeat: number | null }` and a receipt `{ userId, packRev, at }`, `checkInOf(row, packRev)` and
 *   `notReady(rows, packRev, except)`.
 * - On the gig view, `button` "Tonight's players" opens `[role=dialog].tonight-sheet`: one `.tonight-row` per band
 *   member with `.tonight-name`; a row that may change has an `input[type=checkbox]`, the leader's row is
 *   `.tonight-row.is-fixed` with no input and an `aria-label`. "Save" saves; `.tonight-line` says why the list is read-only.
 * - Band status rows (`.band-status-row`) carry the check-in word in `.band-status-route` and its reason in
 *   `.band-status-why`; a kept copy marks rows `.band-status-old` and says `.band-status-line` "Can't reach the band…".
 * - The leader's warning is `.check-in-warning` under the strip: "<n> not ready", a "See who" button that opens Band
 *   status, and a "Dismiss for tonight" (aria-label) button.
 */

type Json = Record<string, any>;
type Reply = { status: number; body: Json };
type Row = { userId: string; connected: boolean; packRev: number | null; builds?: (string | null)[] };
type Roster = { kind: "roster"; gigId: string; packRev: number; rows: Row[] };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const PASSWORD = "violet tram 42 lantern";
const SHAPE = { "X-Song-Shape": "chordpro" };
const BEAT = "beat";
const BEAT_EVERY_MS = 3000;
const WIDTH = 360;
const SHOTS = process.env.GIG_CHECK_IN_SHOTS ?? "";
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newGigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const newPassId = () => `pass_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const today = () => {
  const day = new Date();
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};

const NEVER = "Has not downloaded tonight's set";
const OLDER = "Has an older set. They need to download again.";
const LIVE_LINE = "Only an admin can change the lineup once the gig is live.";
const SHEET = "[role=dialog].band-status-sheet";
const TONIGHT = "[role=dialog].tonight-sheet";
const WARNING = ".check-in-warning";

let failed = 0;
/** A debugging run may name some cases, `GIG_CHECK_IN_CASES=K10,K9`; the registered check runs every case. */
const ONLY = (process.env.GIG_CHECK_IN_CASES ?? "").split(",").filter(Boolean);
let whereNow: () => Promise<string> = async () => "";
async function check(name: string, run: () => Promise<void>) {
  if (ONLY.length && !ONLY.includes(name.split(" ")[0])) return;
  const t0 = Date.now();
  try {
    await run();
    console.log(`ok   ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    console.log(`     the phone was at ${await whereNow().catch(() => "?")}`);
  } finally {
    await cleanUp();
  }
}
/** Set once the players exist: closes the case's sockets and ends the gigs it started, pass or fail. */
let cleanUp: () => Promise<void> = async () => {};
/** A case that leaves its live gig to the next case (K10 to K9) sets this, and the cleanup after it skips once. */
let handOver = false;

/** Polls `probe` until it gives a value, for at most `ms`. The failure names what was waited for and the bound. */
async function waitFor<T>(what: string, ms: number, probe: () => T | null | undefined | false | Promise<T | null | undefined | false>): Promise<T> {
  const end = Date.now() + ms;
  let last: unknown = null;
  for (;;) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    if (Date.now() > end) throw new Error(`${what}: not within ${ms / 1000} s${last ? ` (${last instanceof Error ? last.message : String(last)})` : ""}`);
    await pause(50);
  }
}

// ---- K17, the rule on its own: 500 seeded histories against an oracle written here ----------------------------

const MODEL = join(root, "src", "gig-check-in-model.ts");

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

type Socket = { userId: string; lastBeat: number | null };
type Receipt = { userId: string; packRev: number; at: number };

/** The rule as the brief words it: one row per lineup player in lineup order, connected when a socket of theirs never beat or beat within 10 s, and the pack rev of their newest receipt. */
function oracle(lineup: string[], sockets: Socket[], receipts: Receipt[], now: number): Row[] {
  const rows: Row[] = [];
  for (const id of lineup) {
    if (rows.some((row) => row.userId === id)) continue;
    let connected = false;
    const builds: (string | null)[] = [];
    for (const socket of sockets) {
      if (socket.userId === id && (socket.lastBeat === null || now - socket.lastBeat <= 10_000)) {
        connected = true;
        builds.push(null);
      }
    }
    let newest: Receipt | null = null;
    for (const receipt of receipts) if (receipt.userId === id && (newest === null || receipt.at > newest.at || (receipt.at === newest.at && receipt.packRev > newest.packRev))) newest = receipt;
    rows.push({ userId: id, connected, packRev: newest ? newest.packRev : null, builds });
  }
  return rows;
}

/** One random history for a lineup of four: joins, closes, beats that stop and resume, receipts, a lineup change, and a second phone for one player. */
function history(seed: number) {
  const random = mulberry(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const people = ["p0", "p1", "p2", "p3", "p4", "p5"];
  let lineup = people.slice(0, 4);
  const open: { userId: string; lastBeat: number | null; beating: boolean }[] = [];
  const receipts: Receipt[] = [];
  let rev = 1;
  let t = 1_000_000;
  const twoPhones = pick(lineup);
  const steps = 5 + Math.floor(random() * 40);
  for (let step = 0; step < steps; step += 1) {
    t += 1000 * Math.floor(random() * 6);
    const roll = random();
    if (roll < 0.25) open.push({ userId: pick(people), lastBeat: null, beating: random() < 0.7 });
    else if (roll < 0.32 && open.length) open.splice(Math.floor(random() * open.length), 1);
    else if (roll < 0.5) for (const socket of open) if (socket.beating) socket.lastBeat = t;
    else if (roll < 0.58 && open.length) pick(open).beating = !pick(open).beating;
    else if (roll < 0.72) receipts.push({ userId: pick(people), packRev: 1 + Math.floor(random() * rev), at: t });
    else if (roll < 0.76) {
      const out = pick(lineup);
      lineup = [...lineup.filter((id) => id !== out), pick(people.filter((id) => !lineup.includes(id)))];
      rev += 1;
    } else if (roll < 0.82) open.push({ userId: twoPhones, lastBeat: random() < 0.5 ? null : t, beating: true });
    else if (roll < 0.86) lineup = [...lineup, pick(lineup)];
  }
  const now = t + 1000 * Math.floor(random() * 14);
  return { lineup, sockets: open.map(({ userId, lastBeat }) => ({ userId, lastBeat })), receipts, now, rev };
}

async function k17() {
  if (!existsSync(MODEL)) throw new Error("src/gig-check-in-model.ts is not there yet");
  const model = (await import(pathToFileURL(MODEL).href)) as {
    rosterRows: (lineup: string[], sockets: Socket[], receipts: Receipt[], now: number) => Row[];
    checkInOf: (row: Row, packRev: number) => { kind: string; why?: string };
    notReady: (rows: Row[], packRev: number, except: string | null) => number;
  };
  for (let seed = 1; seed <= 500; seed += 1) {
    const { lineup, sockets, receipts, now } = history(seed);
    const got = model.rosterRows(lineup, sockets, receipts, now);
    try {
      assert.deepEqual(got, oracle(lineup, sockets, receipts, now));
    } catch {
      throw new Error(`seed ${seed}: rosterRows ${js(got)} but the rule says ${js(oracle(lineup, sockets, receipts, now))} for ${js({ lineup, sockets, receipts, now })}`);
    }
  }
  const row = (connected: boolean, packRev: number | null): Row => ({ userId: "p1", connected, packRev });
  assert.deepEqual(model.checkInOf(row(true, 3), 3), { kind: "connected" }, "connected with tonight's pack is Connected");
  assert.deepEqual(model.checkInOf(row(false, 3), 3), { kind: "not-connected" }, "no fresh socket is Not connected, whatever pack they hold");
  assert.deepEqual(model.checkInOf(row(true, null), 3), { kind: "not-synced", why: "never" }, "connected with no receipt is Not synced, never downloaded");
  assert.deepEqual(model.checkInOf(row(true, 2), 3), { kind: "not-synced", why: "older" }, "connected with an older rev is Not synced, older");
  const rows: Row[] = [
    { userId: "lead", connected: true, packRev: 2 },
    { userId: "a", connected: true, packRev: 3 },
    { userId: "b", connected: false, packRev: 3 },
    { userId: "c", connected: true, packRev: null },
  ];
  assert.equal(model.notReady(rows, 3, "lead"), 2, "the leader's own row is not counted; b and c are not ready");
}

// ---- The Worker, the band, and the players ----------------------------------------------------------------------

let apiBase = "";
const site = await openSite(root, "check-gig-check-in", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

const bundled = await build({
  stdin: { contents: 'export { startGig, reduce } from "./src/gig-state.ts"; export { statusRows, panelLine, livePlayers } from "./src/band-status-model.ts";', resolveDir: root, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
});
const phone = (await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`)) as typeof import("../src/gig-state.ts") & typeof import("../src/band-status-model.ts");

async function player(name: string, handle: string) {
  const made = await passwordPlayer(base, origin, name, handle);
  const call = made.call.bind(made);
  made.call = (path, body, headers = {}) => call(path, body, { ...SHAPE, ...headers });
  const salt = (await made.call("/api/auth/password/salt", { handle })).body.salt as string;
  return Object.assign(made, { key: await passwordKey(PASSWORD, salt) });
}
type Player = Awaited<ReturnType<typeof player>>;

const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
  return reply.body;
};

/** One real socket to the real Room, as a phone on another build or a phone the check drives by hand. */
class Sock {
  heard: Json[] = [];
  closeCode: number | null = null;
  lastBeatAt: number | null = null;
  private beats: ReturnType<typeof setInterval> | null = null;
  readonly who: Player;
  readonly ws: WebSocket;
  private constructor(who: Player, ws: WebSocket) {
    this.who = who;
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      try {
        this.heard.push({ ...JSON.parse(event.data), heardAt: Date.now() });
      } catch {
        // the heartbeat's own reply
      }
    });
    ws.addEventListener("close", (event) => {
      this.closeCode = event.code;
      this.stopBeats();
    });
  }

  static async open(who: Player, bandId: string) {
    const ws = new WebSocket(who.socketUrl(bandId), { headers: { origin, cookie: who.cookie } } as unknown as string[]);
    const sock = new Sock(who, ws);
    await waitFor(`${who.name}'s socket greeted by the Room`, 5000, () => sock.heard.some((m) => m.kind === "hello") || sock.closeCode !== null);
    assert.equal(sock.closeCode, null, `${who.name}'s socket stays open`);
    return sock;
  }

  send(message: object) {
    this.ws.send(js(message));
  }

  async join(gigId: string) {
    this.send({ kind: "join-gig", gigId });
    await waitFor(`${this.who.name}'s join answered`, 5000, () => this.heard.some((m) => m.kind === "gig" && m.gigId === gigId) || this.closeCode !== null);
    return this;
  }

  beat() {
    this.ws.send(BEAT);
    this.lastBeatAt = Date.now();
  }

  startBeats() {
    this.stopBeats();
    this.beat();
    this.beats = setInterval(() => this.ws.readyState === WebSocket.OPEN && this.beat(), BEAT_EVERY_MS);
  }

  stopBeats() {
    if (this.beats) clearInterval(this.beats);
    this.beats = null;
  }

  rosters(gigId: string): Roster[] {
    return this.heard.filter((m) => m.kind === "roster" && m.gigId === gigId) as unknown as Roster[];
  }

  latest(gigId: string): Roster | undefined {
    return this.rosters(gigId).at(-1);
  }

  async close() {
    this.stopBeats();
    if (this.closeCode !== null) return;
    this.ws.close();
    await waitFor(`${this.who.name}'s socket closed`, 5000, () => this.closeCode !== null);
  }
}

const sockets: Sock[] = [];
const openSock = async (who: Player, bandId: string) => {
  const sock = await Sock.open(who, bandId);
  sockets.push(sock);
  return sock;
};
/** The gigs a case started. Each case ends its own, so a gig left live by a failed case shadows no later case's strip. */
const started: { bandId: string; gigId: string }[] = [];
const closeAll = async () => {
  for (const sock of sockets.splice(0)) await sock.close().catch(() => {});
  for (const gig of started.splice(0)) await ada.call("/api/bands/gig/end", gig).catch(() => {});
};

/** Waits until the newest roster on `sock` has `who`'s row reading `connected`. */
const reads = (sock: Sock, gigId: string, who: Player, connected: boolean, ms: number, what: string) =>
  waitFor(what, ms, () => {
    const row = sock.latest(gigId)?.rows.find((item) => item.userId === who.userId);
    return row && row.connected === connected ? sock.latest(gigId)! : null;
  });

/** Every roster `sock` heard for the gig has exactly one row for `who`. */
const oneRow = (sock: Sock, gigId: string, who: Player) => {
  for (const roster of sock.rosters(gigId)) assert.equal(roster.rows.filter((row) => row.userId === who.userId).length, roster.rows.some((row) => row.userId === who.userId) ? 1 : 0, `one row for ${who.name} in ${js(roster.rows)}`);
};

/** Asks the Room for the roster and waits for the answer, so a case reads the Room's view now, not the last push. */
async function askRoster(sock: Sock, gigId: string, what: string) {
  const before = sock.rosters(gigId).length;
  sock.send({ kind: "roster-ask", gigId });
  await waitFor(what, 5000, () => sock.rosters(gigId).length > before);
  return sock.latest(gigId)!;
}

const ada = await player("Ada Lowe", "adalowe");
const lee = await player("Lee O'Brien", "leeobrien");
const bo = await player("Bo Hart", "bohart");
const mo = await player("Mo Diaz", "modiaz");
const ray = await player("Ray Quill", "rayquill");
const gus = await player("Gus Vale", "gusvale");
cleanUp = async () => {
  if (handOver) {
    handOver = false;
    return;
  }
  const pageGigs = started.length > 0;
  await closeAll();
  if (pageGigs) await letGo().catch(() => {});
};
const rex = await player("Rex Moon", "rexmoon");
/** Signs out everywhere in K24, which ends every session of hers, so no other case uses her. */
const kit = await player("Kit Lark", "kitlark");

const SONGS = [
  "{title: Porch Light Waltz}\n{artist: The Late Shift}\n{key: G}\n{tempo: 92}\n[G]Porch light [C]on, the [D]screen door [G]sings",
  "{title: Cold Brew Shuffle}\n{artist: The Late Shift}\n{key: A}\n{tempo: 118}\n[A]Up before the [D]sun, the [E]kettle's [A]done",
];

/** A band of five made-up accounts: Ada the admin, Lee who leads, Bo the backup, Mo, and Ray, who is in the band but not on tonight's lineup. */
async function newBand(name: string, extra: Player[] = []) {
  const bandId = ok(await ada.call("/api/bands/create", { name }), `Ada makes ${name}`).bandId as string;
  const code = ok(await ada.call("/api/codes", { kind: "band", bandId }), "Ada's invite").code as string;
  for (const who of [lee, bo, mo, ray, ...extra]) ok(await who.call("/api/bands/join", { code }), `${who.name} joins ${name}`);
  const songIds: string[] = [];
  for (const chordpro of SONGS) songIds.push(ok(await ada.call("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null }), "Ada shares a song").songId);
  const setlistId = ok(await ada.call("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds, tags: [], choice: "public", localId: null }), "Ada shares the set").setlistId as string;
  return { bandId, setlistId };
}
type Band = Awaited<ReturnType<typeof newBand>>;

async function planGig(band: Band, name: string, lineup = [ada, lee, bo, mo]) {
  return ok(
    await ada.call("/api/bands/gig/plan", { ...band, gigId: newGigId(), name, date: today(), lineup: lineup.map((who) => who.userId), leader: lee.userId, backup: bo.userId }),
    `Ada plans ${name} with Lee leading and Bo as backup`,
  ).gig.gigId as string;
}

const gigOf = async (band: Band, gigId: string) => ok(await ada.call("/api/bands/gig/open", { bandId: band.bandId, gigId }), "Ada reads the gig");
const packFor = (who: Player, band: Band, gigId: string) => who.call("/api/bands/gig/pack", { bandId: band.bandId, gigId }).then((reply) => ok(reply, `${who.name} downloads tonight's set`));

/** Lee's socket starts the gig the way the leader's phone does, and stays open as the leader's phone. */
async function startBySocket(band: Band, gigId: string) {
  const view = await gigOf(band, gigId);
  const sock = await openSock(lee, band.bandId);
  await sock.join(gigId);
  const now = Date.now();
  const state = phone.startGig({ gigId, order: view.songIds, leader: lee.userId, admin: ada.userId, backup: view.gig.backup, lineup: view.gig.lineup, route: view.gig.route, scrollAlong: true, now: now as never });
  sock.send({ kind: "gig-start", state, at: now });
  await waitFor("the gig to go live", 5000, async () => (await gigOf(band, gigId)).gig.status === "live");
  started.push({ bandId: band.bandId, gigId });
  return Object.assign(sock, { state });
}

const endGig = (band: Band, gigId: string) => ada.call("/api/bands/gig/end", { bandId: band.bandId, gigId });

// ---- The leader's phone: headless Chrome at 360 px ------------------------------------------------------------

const app = await appPage(site);
await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 780, deviceScaleFactor: 2, mobile: true });
await site.send("Page.addScriptToEvaluateOnNewDocument", {
  source: `(() => {
    window.__calls = [];
    const realFetch = window.fetch.bind(window);
    window.__failPath = null;
    window.__holdPath = null;
    window.__held = [];
    window.__release = () => { for (const go of window.__held.splice(0)) go(); };
    window.fetch = (input, init) => {
      let path = "";
      try { path = new URL(typeof input === "string" ? input : input.url, location.href).pathname; window.__calls.push({ path, body: init && typeof init.body === "string" ? init.body : null }); } catch {}
      if (path && path === window.__failPath) return Promise.reject(new TypeError("Failed to fetch"));
      if (path && path === window.__holdPath) return new Promise((resolve, reject) => window.__held.push(() => realFetch(input, init).then(resolve, reject)));
      return realFetch(input, init);
    };
    const Real = window.WebSocket;
    window.__rooms = [];
    window.__sent = [];
    window.__got = [];
    window.__roomsDown = false;
    class Watched extends Real {
      constructor(url, protocols) {
        super(window.__roomsDown && String(url).includes("/api/rooms/") ? "ws://127.0.0.1:9/" : url, protocols);
        window.__rooms.push(this);
        this.addEventListener("message", (event) => { if (typeof event.data === "string") window.__got.push(event.data.slice(0, 300)); });
      }
      send(data) {
        if (this.__deaf) return;
        window.__sent.push(String(data).slice(0, 300));
        return super.send(data);
      }
      // A deaf socket stays open but hears nothing and says nothing, as a phone that lost its radio does.
      addEventListener(type, listener, options) {
        if (type !== "message") return super.addEventListener(type, listener, options);
        return super.addEventListener(type, (event) => { if (!this.__deaf) (typeof listener === "function" ? listener.call(this, event) : listener.handleEvent(event)); }, options);
      }
    }
    window.WebSocket = Watched;
  })();`,
});

const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
whereNow = () => evaluate<string>(`location.hash + " · " + (document.querySelector(".app")?.innerText ?? "").replace(/\\s+/g, " ").slice(0, 240)`);
const has = (selector: string) => evaluate<boolean>(`!!document.querySelector(${js(selector)})`);
const texts = (selector: string) => evaluate<string[]>(`[...document.querySelectorAll(${js(selector)})].map((el) => el.textContent.trim())`);
const until = (expression: string, what: string, ms = 8000) => waitFor(what, ms, () => evaluate<boolean>(expression));
const clickButton = async (text: string, scope = "document") => {
  const clicked = await evaluate<boolean>(`(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)}); el?.click(); return !!el; })()`);
  assert.ok(clicked, `a ${text} button to tap`);
};
const shot = async (name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const theme of ["dark", "day"]) {
    await evaluate(`document.documentElement.dataset.theme = ${js(theme === "dark" ? "" : theme)}; if (!document.documentElement.dataset.theme) delete document.documentElement.dataset.theme;`);
    await pause(150);
    writeFileSync(join(SHOTS, `${name}-${theme === "dark" ? "dark" : "light"}.png`), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  }
  await evaluate(`delete document.documentElement.dataset.theme`);
};

let pageAccount: Player | null = null;
/** Signs the phone in as `who` with their password, then loads the app fresh, as opening it again would. */
async function pageAs(who: Player | null) {
  await evaluate(`fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json", "X-Song-Shape": "chordpro" }, body: "{}" }).then((r) => r.status)`);
  if (who) {
    const status = await evaluate<number>(
      `fetch("/api/auth/password/sign-in", { method: "POST", headers: { "content-type": "application/json", "X-Song-Shape": "chordpro" }, body: ${js(js({ handle: who.handle, key: who.key }))} }).then((r) => r.status)`,
    );
    assert.equal(status, 200, `${who.name} signs in on the phone`);
  }
  // The app's own sign-in leaves this mark, so a fresh load asks the server who is signed in.
  await evaluate(who ? `localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)})` : `localStorage.removeItem("leadSheetsSignedIn")`);
  pageAccount = who;
  await evaluate(`location.hash = "#/songs"`);
  await site.send("Page.reload", { ignoreCache: false });
  await waitFor(
    who ? "the app to load again" : "the sign-in screen or app to load",
    15000,
    () => evaluate<boolean>(who ? `!!document.querySelector(".shell-header")` : `document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" || !!document.querySelector(".shell-header")`),
  );
  if (who) await waitFor(`the phone to be ${who.name}'s`, 10000, async () => (await evaluate<Json>(`fetch("/api/me").then((r) => r.json())`)).account?.userId === who.userId);
}

const go = async (hash: string, ready: string, what: string) => {
  await evaluate(`location.hash = ${js(hash)}`);
  await until(ready, what, 15000);
};
const gigView = (gigId: string) => `document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`;
const openGigScreen = (band: Band, gigId: string) => go(`#/gig/${band.bandId}/${gigId}`, `!!${gigView(gigId)} && !${gigView(gigId)}.textContent.includes("Loading")`, "the gig's screen");
const openBandPage = async (band: Band) => {
  await go("#/songs", `!document.querySelector(".band-page")`, "off the band page");
  await go(`#/band/${band.bandId}`, `!!document.querySelector(${js(`.band-page[data-band="${band.bandId}"]`)})`, "the band page");
};
const visibleAgain = () => evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);

/** Lee's phone on the gig's screen: downloads tonight's set, holds Start, answers the click question if asked, and comes back to the gig's screen. */
async function leaderStarts(band: Band, gigId: string, armBeforeStart = "0") {
  await openGigScreen(band, gigId);
  if (await evaluate<boolean>(`[...${gigView(gigId)}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Get ready")`)) {
    await clickButton("Get ready", gigView(gigId));
    await until(`!!${gigView(gigId)}?.querySelector(".gig-count")`, "tonight's set on Lee's phone", 15000);
  }
  await until(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Hold to start the gig")`, "Hold to start on Lee's strip", 15000);
  await evaluate(armBeforeStart);
  await evaluate(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Hold to start the gig").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))`);
  await waitFor("Lee's start to go through", 10000, async () => {
    if (await has(".gig-question")) await evaluate(`document.querySelectorAll(".gig-question button")[1].click()`);
    return (await gigOf(band, gigId)).gig.status === "live";
  });
  started.push({ bandId: band.bandId, gigId });
  await openGigScreen(band, gigId);
}

/** The leader ends tonight's gig from the server, and the phone lets it go. */
async function endPageGig(band: Band, gigId: string) {
  await endGig(band, gigId);
  await openGigScreen(band, gigId).catch(() => {});
  await letGo();
}
/** The phone hears that its gigs have ended and closes the strip. */
async function letGo() {
  for (const end = Date.now() + 20000; ; await pause(1000)) {
    await visibleAgain();
    await pause(300);
    if (await evaluate<boolean>(`(() => { const b = document.querySelector(".gig-strip [aria-label=Close]"); b?.click(); return !document.querySelector(".gig-strip"); })()`)) return;
    if (Date.now() > end) throw new Error("the phone to leave the ended gig: not within 20 s");
  }
}

type PanelRow = { name: string; word: string; why: string; old: boolean; height: number };
const panelRows = () =>
  evaluate<PanelRow[]>(
    `[...document.querySelectorAll(${js(`${SHEET} .band-status-row`)})].map((row) => ({ name: row.querySelector(".band-status-name")?.textContent.trim() ?? "", word: row.querySelector(".band-status-route")?.textContent.trim() ?? "", why: row.querySelector(".band-status-why")?.textContent.trim() ?? "", old: row.classList.contains("band-status-old"), height: row.getBoundingClientRect().height }))`,
  );
const rowFor = (rows: PanelRow[], who: Player) => rows.find((row) => row.name === who.name);
const openPanel = async () => {
  if (await has(SHEET)) return;
  await until(`!!document.querySelector(".gig-view .band-status-slot button.band-status-door")`, "the Band status button on the gig's screen");
  await evaluate(`document.querySelector(".gig-view .band-status-slot button.band-status-door").click()`);
  await until(`!!document.querySelector(${js(SHEET)})`, "Band status to open");
};
const closePanel = async () => {
  await evaluate(`document.querySelector(${js(`${SHEET} [aria-label=Close]`)})?.click()`);
  await until(`!document.querySelector(${js(SHEET)})`, "Band status to close");
};
/** Waits until Band status shows each named player with the given word (and reason, when given). */
const panelReads = (want: [Player, string, string?][], ms: number, what: string) =>
  waitFor(what, ms, async () => {
    const rows = await panelRows();
    return want.every(([who, word, why]) => rowFor(rows, who)?.word === word && (why === undefined || rowFor(rows, who)?.why === why)) ? rows : null;
  });
const warningText = () => evaluate<string>(`document.querySelector(${js(WARNING)})?.textContent.trim() ?? ""`);
const warningSays = (count: number, ms: number, what: string) => waitFor(what, ms, async () => (await warningText()).includes(`${count} not ready`));
const lineupCalls = () => evaluate<number>(`window.__calls.filter((c) => c.path === "/api/bands/gig/lineup").length`);

const openTonight = async (gigId: string) => {
  await until(`[...(${gigView(gigId)}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Tonight's players")`, "a Tonight's players button on the gig's screen");
  await clickButton("Tonight's players", gigView(gigId));
  await until(`!!document.querySelector(${js(TONIGHT)})`, "Tonight's players to open");
};
type TonightRow = { name: string; ticked: boolean; fixed: boolean; box: boolean; label: string; height: number };
const tonightRows = () =>
  evaluate<TonightRow[]>(
    `[...document.querySelectorAll(${js(`${TONIGHT} .tonight-row`)})].map((row) => { const box = row.querySelector("input[type=checkbox]"); return { name: row.querySelector(".tonight-name")?.textContent.trim() ?? "", ticked: box ? box.checked : row.classList.contains("is-fixed"), fixed: row.classList.contains("is-fixed"), box: !!box, label: box ? ([...(box.labels ?? [])].map((l) => l.textContent.trim()).join(" ") || box.getAttribute("aria-label") || "") : row.getAttribute("aria-label") ?? "", height: row.getBoundingClientRect().height }; })`,
  );
const tick = (who: Player) =>
  evaluate(`[...document.querySelectorAll(${js(`${TONIGHT} .tonight-row`)})].find((row) => row.querySelector(".tonight-name")?.textContent.trim() === ${js(who.name)}).querySelector("input[type=checkbox]").click()`);

// ---- For K20 to K25 -------------------------------------------------------------------------------------------

/** Strip keys of a phone that does not follow a gig: no strip, invited, downloading, its own planned gig, over, off the lineup. */
const NOT_FOLLOWING = ["", "join", "getting", "start", "ended", "off-lineup"];
const sentJoin = (gigId: string) => `(${joinsSent(gigId)} > 0)`;
/** How many join-gig frames this page has sent for the gig. An account switch in the app keeps the page, so a case counts from before its tap. */
const joinsSent = (gigId: string) => `window.__sent.filter((m) => m.includes('"join-gig"') && m.includes(${js(gigId)})).length`;
/** The phone follows the gig: it sent join-gig for it, and its strip is a followed one with no Join gig. Watching is not following. */
const follows = (gigId: string, ms: number, what: string) =>
  until(
    `${sentJoin(gigId)} && (() => { const s = document.querySelector(".gig-strip"); return !!s && !${js(NOT_FOLLOWING)}.includes(s.dataset.strip ?? "") && ![...s.querySelectorAll("button")].some((b) => b.textContent.trim() === "Join gig"); })()`,
    what,
    ms,
  );
const joinOnStrip = `[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Join gig")`;

/** Taps Join gig on the strip, and answers the click question if this account was never asked. */
async function tapJoin(gigId: string) {
  await until(joinOnStrip, "Join gig on the strip", 10000);
  const before = await evaluate<number>(joinsSent(gigId));
  await clickButton("Join gig", `document.querySelector(".gig-strip")`);
  await waitFor("the phone to join, answering the click question if asked", 15000, async () => {
    if (await has(".gig-question")) await evaluate(`document.querySelectorAll(".gig-question button")[1].click()`);
    return (await evaluate<number>(joinsSent(gigId))) > before;
  });
}

/** The phone's account joins and so answers the click question on an earlier gig, which then ends. The next gig needs no tap. */
async function answeredBefore(band: Band) {
  const earlier = await planGig(band, "Earlier night");
  await startBySocket(band, earlier);
  await go("#/songs", `!document.querySelector(".band-page")`, "the song list");
  await visibleAgain();
  await tapJoin(earlier);
  await endPageGig(band, earlier);
  await closeAll();
}

const accountStep = (step: string, ms = 8000) => until(`document.querySelector(".account-sheet")?.dataset.step === ${js(step)}`, `the account sheet's ${step} screen`, ms);
/** The app's own Sign out, with no reload, then in again as `who` through the account sheet, as two players sharing one phone do. */
async function switchInApp(who: Player | null) {
  await go("#/songs", `!!document.querySelector(".shell-header")`, "the song list");
  await app.openMenu();
  await app.pick("Account");
  await accountStep("account");
  await app.click("Sign out");
  await accountStep("start");
  pageAccount = null;
  if (who) {
    await app.click("Sign in with a password");
    await accountStep("password");
    await app.type("Your @name", who.handle);
    await app.type("Password", PASSWORD);
    await app.click("Sign in");
    await until(`(document.querySelector(".account-sheet[data-step]")?.dataset.step ?? "account") === "account"`, `${who.name} signed in from the account sheet`, 30000);
    pageAccount = who;
    await evaluate(`document.querySelector(".account-sheet[data-step] .account-close")?.click()`);
    await until(`!document.querySelector(".account-sheet[data-step]")`, "the account sheet to close");
    await app.closeMenu();
  }
}

const roomLineDown = `[...document.querySelectorAll(${js(`${SHEET} .band-status-line`)})].some((el) => el.textContent.includes("Can't reach the band"))`;

try {
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`!!document.querySelector(".account-sheet[data-step]") || !!document.querySelector(".shell-header")`, "the app or sign-in screen", 15000);
  await pageAs(lee);

  await check("K17 the rule, 500 histories: rosterRows matches the oracle on 500 seeded histories", async () => {
    try {
      await k17();
    } catch (error) {
      if (!existsSync(MODEL)) throw new Error("src/gig-check-in-model.ts is not there yet");
      throw error;
    }
  });

  // ---- Cases about what the Room sends: real sockets, Lee's socket leading -------------------------------------

  await check("K8 the server decides who gets the roster and who may change the lineup", async () => {
    const band = await newBand("Server Night", [rex]);
    const gigId = await planGig(band, "Server night", [ada, lee, bo, mo, rex]);
    const passId = newPassId();
    const pass = ok(await ada.call("/api/bands/guests/create", { bandId: band.bandId, gigId, passId, name: "Gus", expiresAt: Date.now() + 86_400_000, canSeeChat: false, canSeeSetlists: false }), "Ada makes Gus a guest pass");
    ok(await gus.call("/api/guest/claim", { code: pass.code }), "Gus claims the pass");
    const leader = await startBySocket(band, gigId);
    const member = await (await openSock(mo, band.bandId)).join(gigId);
    const backup = await (await openSock(bo, band.bandId)).join(gigId);
    const removed = await (await openSock(rex, band.bandId)).join(gigId);
    const guest = await (await openSock(gus, band.bandId)).join(gigId);
    assert.equal(guest.closeCode, null, "Gus's socket is in the gig on his pass");
    const admin = await (await openSock(ada, band.bandId)).join(gigId);
    const joinedAt = Date.now();
    await reads(leader, gigId, ada, true, 5000, "Lee's roster reads Ada Connected within 5 s of her join");
    await waitFor("Ada, the admin, receives the roster too", 5000, () => admin.rosters(gigId).length > 0);
    const shape = leader.latest(gigId)!;
    assert.deepEqual(Object.keys(shape).sort(), ["gigId", "heardAt", "kind", "packRev", "rows"], "the roster carries the gig, its pack rev and the rows, nothing else");
    for (const row of shape.rows) assert.deepEqual(Object.keys(row).sort(), ["builds", "connected", "packRev", "userId"], "a row is a user id, connected, a pack rev and its phones' version ids: no name, handle or socket id");
    await pause(Math.max(0, joinedAt + 3000 - Date.now()));
    for (const sock of [member, backup, removed]) assert.ok(sock.rosters(gigId).length > 0, `${sock.who.name}, a joined lineup member, receives the roster in the 3 s after Ada joins`);
    assert.equal(guest.rosters(gigId).length, 0, "Gus's socket receives no roster in the 3 s after Ada joins");
    guest.send({ kind: "roster-ask", gigId });
    await askRoster(member, gigId, "Mo, a plain lineup member, is answered when he asks");
    await askRoster(backup, gigId, "Bo, the backup, is answered while Lee leads");
    await askRoster(leader, gigId, "Lee's own ask answered after the others asked");
    const askedAt = Date.now();
    await pause(Math.max(0, askedAt + 2000 - Date.now()));
    assert.equal(guest.rosters(gigId).length, 0, "Gus, a guest with a pass, is not answered");

    ok(await ada.call("/api/bands/remove", { bandId: band.bandId, userId: rex.userId }), "Ada removes Rex from the band");
    await waitFor("Rex's socket closed by the Room", 5000, () => removed.closeCode !== null);
    await waitFor("Lee's roster drops Rex's row", 5000, () => leader.latest(gigId) && !leader.latest(gigId)!.rows.some((row) => row.userId === rex.userId));
    assert.ok(removed.rosters(gigId).every((roster) => roster.rows.some((row) => row.userId === rex.userId)), "Rex, removed, received no roster made after his removal");

    const refused = await mo.call("/api/bands/gig/lineup", { bandId: band.bandId, gigId, lineup: [ada.userId, lee.userId, mo.userId] });
    assert.deepEqual([refused.status, refused.body.error], [403, "not-allowed"], "Mo's lineup request is refused not-allowed");
    const leaderLive = await lee.call("/api/bands/gig/lineup", { bandId: band.bandId, gigId, lineup: [ada.userId, lee.userId, bo.userId] });
    assert.deepEqual([leaderLive.status, leaderLive.body.error], [403, "not-allowed"], "Lee's lineup request on the live gig is refused");
    await openGigScreen(band, gigId);
    await openTonight(gigId);
    await until(`(document.querySelector(${js(`${TONIGHT} .tonight-line`)})?.textContent ?? "").includes(${js(LIVE_LINE)})`, "the line that only an admin can change a live lineup");
    assert.ok(!(await has(`${TONIGHT} [role=alert]`)), "the leader's screen shows the line, not an error");
    assert.ok(!(await has(`${TONIGHT} input[type=checkbox]`)), "and no ticks to change");
    await evaluate(`document.querySelector(${js(`${TONIGHT} [aria-label=Close]`)}).click()`);
    ok(await ada.call("/api/bands/gig/lineup", { bandId: band.bandId, gigId, lineup: [ada.userId, lee.userId, bo.userId, mo.userId, ray.userId] }), "Ada's lineup change on the live gig still works");

    const now = Date.now();
    const taken = phone.reduce(leader.state, { opId: `bo-${now}`, epoch: leader.state.epoch, kind: "takeOver" } as never, { by: bo.userId, now: now as never, lead: 0 });
    assert.ok(taken.ok, `Bo may take over (${js(taken)})`);
    backup.send({ kind: "gig-op", op: { opId: `bo-${now}`, epoch: leader.state.epoch, kind: "takeOver" }, state: taken.state, at: now });
    await waitFor("the Room to pass Bo's take-over to Lee", 5000, () => leader.heard.some((m) => m.kind === "gig-state" && m.state?.leader === bo.userId));
    await askRoster(backup, gigId, "Bo's ask answered once he leads");
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K6 drops out and comes back: Not connected within 5 s of a close, Connected again by itself, one row", async () => {
    const band = await newBand("Drop Night");
    const gigId = await planGig(band, "Drop night");
    const leader = await startBySocket(band, gigId);
    const first = await (await openSock(mo, band.bandId)).join(gigId);
    await reads(leader, gigId, mo, true, 5000, "Mo Connected within 5 s of his join");
    await first.close();
    await reads(leader, gigId, mo, false, 5000, "Mo Not connected within 5 s of his socket closing");
    const again = await (await openSock(mo, band.bandId)).join(gigId);
    await reads(leader, gigId, mo, true, 5000, "Mo Connected again within 5 s, with nothing from Lee");
    const quick = await (await openSock(mo, band.bandId)).join(gigId);
    await again.close();
    const settled = await askRoster(leader, gigId, "Lee's ask after a join and a close in quick succession");
    assert.equal(settled.rows.find((row) => row.userId === mo.userId)?.connected, true, "Mo is still Connected on his newest socket");
    oneRow(leader, gigId, mo);
    await quick.close();
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K11 one player, two phones: one row, Connected while either is open", async () => {
    const band = await newBand("Two Phones");
    const gigId = await planGig(band, "Two phones");
    const leader = await startBySocket(band, gigId);
    const pocket = await (await openSock(bo, band.bandId)).join(gigId);
    const stand = await (await openSock(bo, band.bandId)).join(gigId);
    await reads(leader, gigId, bo, true, 5000, "Bo Connected within 5 s");
    await pocket.close();
    const one = await askRoster(leader, gigId, "Lee's ask after Bo's first phone closes");
    assert.equal(one.rows.find((row) => row.userId === bo.userId)?.connected, true, "Bo is Connected while his second phone is open");
    await stand.close();
    await reads(leader, gigId, bo, false, 5000, "Bo Not connected within 5 s of both phones closing");
    oneRow(leader, gigId, bo);
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K14 a silent phone: Not connected within 15 s of its last beat, Connected again when it beats, one row", async () => {
    const band = await newBand("Silent Night");
    const gigId = await planGig(band, "Silent night");
    const leader = await startBySocket(band, gigId);
    const silent = await (await openSock(mo, band.bandId)).join(gigId);
    silent.startBeats();
    await reads(leader, gigId, mo, true, 5000, "Mo Connected within 5 s");
    await waitFor("three of Mo's beats sent", 10000, () => silent.lastBeatAt !== null && Date.now() - (silent.heard.find((m) => m.kind === "gig")?.heardAt ?? Date.now()) > 2 * BEAT_EVERY_MS);
    silent.stopBeats();
    const lastBeat = silent.lastBeatAt!;
    await reads(leader, gigId, mo, false, 15000 - (Date.now() - lastBeat), "Mo Not connected within 15 s of his last beat, his socket still open");
    assert.equal(silent.closeCode, null, "Mo's socket never closed");
    silent.startBeats();
    await reads(leader, gigId, mo, true, 10000, "Mo Connected within 10 s of his beats resuming, with nothing from Lee");
    oneRow(leader, gigId, mo);
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K15 a quiet roster: no roster on Lee's socket in 30 quiet seconds, then one join brings exactly one", async () => {
    const band = await newBand("Quiet Night");
    const gigId = await planGig(band, "Quiet night");
    const leader = await startBySocket(band, gigId);
    const players = [await (await openSock(ada, band.bandId)).join(gigId), await (await openSock(bo, band.bandId)).join(gigId)];
    for (const sock of players) sock.startBeats();
    await reads(leader, gigId, bo, true, 5000, "Bo Connected within 5 s");
    await reads(leader, gigId, ada, true, 5000, "Ada Connected within 5 s");
    const quietFrom = leader.rosters(gigId).length;
    await pause(30_000);
    const quiet = leader.rosters(gigId).length - quietFrom;
    console.log(`     count: ${quiet} roster messages on Lee's socket in 30 quiet seconds`);
    assert.equal(quiet, 0, "nothing changed, so nothing was sent");
    const joinFrom = leader.rosters(gigId).length;
    const late = await (await openSock(mo, band.bandId)).join(gigId);
    late.startBeats();
    await reads(leader, gigId, mo, true, 5000, "Mo Connected within 5 s of his join");
    await pause(3000);
    const joined = leader.rosters(gigId).length - joinFrom;
    console.log(`     count: ${joined} roster message on Lee's socket after one join`);
    assert.equal(joined, 1, "one join, one message");
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K16 a phone from before: a socket that never beats is Connected for 20 s, Not connected within 5 s of closing", async () => {
    const band = await newBand("Old Phone");
    const gigId = await planGig(band, "Old phone");
    const leader = await startBySocket(band, gigId);
    const old = await (await openSock(bo, band.bandId)).join(gigId);
    await reads(leader, gigId, bo, true, 5000, "Bo Connected within 5 s");
    const from = Date.now();
    await pause(20_000);
    const after = await askRoster(leader, gigId, "Lee's ask after 20 s");
    assert.equal(after.rows.find((row) => row.userId === bo.userId)?.connected, true, "Bo still Connected after 20 s with no beat");
    for (const roster of leader.rosters(gigId).filter((m) => (m as Json).heardAt >= from)) assert.equal(roster.rows.find((row) => row.userId === bo.userId)?.connected, true, "Bo never read Not connected while open");
    await old.close();
    await reads(leader, gigId, bo, false, 5000, "Bo Not connected within 5 s of closing");
    await endGig(band, gigId);
    await closeAll();
  });

  // ---- The leader's own phone ---------------------------------------------------------------------------------

  await check("K1 Tonight's players: every member listed, the lineup ticked, the leader fixed; an untick saves and keeps them out", async () => {
    const band = await newBand("Lineup Night");
    const gigId = await planGig(band, "Lineup night");
    const members = (ok(await ada.call("/api/bands/open", { bandId: band.bandId }), "the band").members as { userId: string; name: string }[]).map((m) => m.name).sort();
    await openGigScreen(band, gigId);
    await openTonight(gigId);
    const rows = await tonightRows();
    assert.deepEqual(rows.map((row) => row.name).sort(), members, "every current band member is listed");
    assert.deepEqual(rows.filter((row) => row.ticked).map((row) => row.name).sort(), [ada, lee, bo, mo].map((who) => who.name).sort(), "the planned lineup is ticked");
    const leaderRow = rows.find((row) => row.name === lee.name)!;
    assert.ok(leaderRow.fixed && !leaderRow.box, "Lee's own row is ticked and has nothing to untick");
    await shot("tonight-players");
    await tick(mo);
    await clickButton("Save", `document.querySelector(${js(TONIGHT)})`);
    await until(`!document.querySelector(${js(TONIGHT)})`, "Tonight's players to close after Save");
    const lineup = (await gigOf(band, gigId)).gig.lineup as string[];
    assert.deepEqual([...lineup].sort(), [ada, lee, bo].map((who) => who.userId).sort(), "read back as Ada, the lineup no longer has Mo");
    await startBySocket(band, gigId);
    const live = ok(await mo.call("/api/bands/gig/live", {}), "Mo's live gigs").gigs as { gigId: string }[];
    assert.ok(!live.some((gig) => gig.gigId === gigId), "Mo's live-gig list no longer has the gig");
    const refused = await openSock(mo, band.bandId);
    refused.send({ kind: "join-gig", gigId });
    await waitFor("Mo's join refused", 5000, () => refused.closeCode !== null);
    assert.equal(refused.closeCode, 4404, "Mo's join is closed as not on the lineup");
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K2 no change, nothing sent: Save with no tick touched sends nothing and nobody turns Not synced", async () => {
    const band = await newBand("Same Night");
    const gigId = await planGig(band, "Same night");
    await packFor(bo, band, gigId);
    const before = (await gigOf(band, gigId)).packRev;
    await openGigScreen(band, gigId);
    const sent = await lineupCalls();
    await openTonight(gigId);
    await clickButton("Save", `document.querySelector(${js(TONIGHT)})`);
    await until(`!document.querySelector(${js(TONIGHT)})`, "Tonight's players to close after Save");
    await openTonight(gigId);
    await tick(mo);
    await tick(mo);
    await clickButton("Save", `document.querySelector(${js(TONIGHT)})`);
    await until(`!document.querySelector(${js(TONIGHT)})`, "Tonight's players to close after an untick and a re-tick");
    assert.equal(await lineupCalls(), sent, "no lineup request left the phone");
    assert.equal((await gigOf(band, gigId)).packRev, before, "the gig's pack rev is the same as before");
    const leader = await startBySocket(band, gigId);
    await (await openSock(bo, band.bandId)).join(gigId);
    const roster = await reads(leader, gigId, bo, true, 5000, "Bo Connected within 5 s");
    assert.equal(roster.rows.find((row) => row.userId === bo.userId)?.packRev, roster.packRev, "Bo's receipt is still for tonight's pack: he is not Not synced");
    await endGig(band, gigId);
    await closeAll();
  });

  let k10: { band: Band; gigId: string } | null = null;
  await check("K10 start is not blocked: with Mo Not connected, Lee holds Start and the gig goes live", async () => {
    const band = await newBand("Start Night");
    const gigId = await planGig(band, "Start night");
    for (const who of [ada, bo]) {
      await packFor(who, band, gigId);
      (await openSock(who, band.bandId)).send({ kind: "gig-state", gigId });
    }
    await leaderStarts(band, gigId);
    assert.equal((await gigOf(band, gigId)).gig.status, "live", "the gig is live");
    k10 = { band, gigId };
    handOver = true;
    await openPanel();
    await panelReads([[ada, "Connected"], [bo, "Connected"], [mo, "Not connected"]], 8000, "Band status reads Ada and Bo Connected and Mo Not connected within 8 s");
    await closePanel();
    await warningSays(1, 5000, "the warning says 1 not ready");
  });

  await check("K9 off the lineup: Ray is not on the roster, not counted and not offered Join gig", async () => {
    assert.ok(k10, "K10's live gig");
    const { band, gigId } = k10;
    await openPanel();
    const rows = await panelRows();
    assert.ok(rows.some((row) => row.word === "Not connected"), "Band status has the check-in words");
    assert.ok(!rowFor(rows, ray), "Ray has no row");
    await closePanel();
    await warningSays(1, 5000, "the warning counts 1, not Ray");
    const live = ok(await ray.call("/api/bands/gig/live", {}), "Ray's live gigs").gigs as { gigId: string }[];
    assert.ok(!live.some((gig) => gig.gigId === gigId), "Ray's live-gig list does not have the gig, so his phone offers no Join gig");
    const sock = await openSock(ray, band.bandId);
    assert.ok(!(sock.heard.find((m) => m.kind === "hello")!.lineups as string[]).includes(gigId), "the Room does not name the gig to Ray");
    await endPageGig(band, gigId);
    await closeAll();
  });

  await check("K5 Not synced: no receipt reads Has not downloaded; after a lineup change an old pack reads Has an older set; the count follows", async () => {
    const band = await newBand("Sync Night");
    const gigId = await planGig(band, "Sync night");
    await leaderStarts(band, gigId);
    await (await openSock(ada, band.bandId)).join(gigId);
    await openPanel();
    await panelReads([[ada, "Not synced", NEVER], [bo, "Not connected"], [mo, "Not connected"]], 8000, "Ada Not synced: Has not downloaded tonight's set");
    await warningSays(3, 5000, "the warning says 3 not ready");
    const boSock = await (await openSock(bo, band.bandId)).join(gigId);
    await (await openSock(mo, band.bandId)).join(gigId);
    await packFor(bo, band, gigId);
    await packFor(mo, band, gigId);
    await panelReads([[bo, "Connected"], [mo, "Connected"], [ada, "Not synced", NEVER]], 8000, "Bo and Mo Connected once they download");
    await warningSays(1, 5000, "the warning says 1 not ready");
    ok(await ada.call("/api/bands/gig/lineup", { bandId: band.bandId, gigId, lineup: [ada.userId, lee.userId, bo.userId] }), "Ada takes Mo off the live gig, which raises the pack rev");
    await panelReads([[bo, "Not synced", OLDER], [ada, "Not synced", NEVER]], 8000, "Bo, holding the old pack, reads Has an older set");
    await warningSays(2, 5000, "the warning says 2 not ready");
    await packFor(bo, band, gigId);
    await panelReads([[bo, "Connected"]], 8000, "Bo Connected once his phone fetches again");
    await warningSays(1, 5000, "the warning says 1 not ready again");
    assert.equal(boSock.closeCode, null, "Bo's socket stayed in the gig");
    await shot("roster");
    await closePanel();
    await shot("warning");
    await endPageGig(band, gigId);
    await closeAll();
  });

  await check("K7 the warning: up while anyone is not ready, gone when all are; a dismiss holds for this gig and the roster still shows the drop", async () => {
    const band = await newBand("Warning Night");
    const gigId = await planGig(band, "Warning night");
    await leaderStarts(band, gigId);
    await warningSays(3, 8000, "the warning says 3 not ready");
    await clickButton("See who", `document.querySelector(${js(WARNING)})`);
    await until(`!!document.querySelector(${js(SHEET)})`, "See who opens Band status");
    await closePanel();
    const joined: Record<string, Sock> = {};
    for (const who of [ada, bo, mo]) {
      await packFor(who, band, gigId);
      joined[who.handle] = await (await openSock(who, band.bandId)).join(gigId);
    }
    await until(`!document.querySelector(${js(WARNING)})`, "the warning to clear once everyone is ready");
    await joined[mo.handle].close();
    await warningSays(1, 5000, "the warning back with 1 not ready within 5 s of Mo dropping");
    await evaluate(`document.querySelector(${js(`${WARNING} [aria-label="Dismiss for tonight"]`)}).click()`);
    await until(`!document.querySelector(${js(WARNING)})`, "the warning to go on dismiss");
    await joined[bo.handle].close();
    await openPanel();
    await panelReads([[bo, "Not connected"], [mo, "Not connected"], [ada, "Connected"]], 8000, "the roster still opens and shows Bo's drop");
    assert.ok(!(await has(WARNING)), "the warning stays dismissed for this gig on this phone");
    await closePanel();
    await endPageGig(band, gigId);
    await closeAll();
  });

  await check("K13 the leader loses signal: Band status says it can't reach the band and keeps the last rows, marked old", async () => {
    const band = await newBand("Signal Night");
    const gigId = await planGig(band, "Signal night");
    await leaderStarts(band, gigId);
    await packFor(ada, band, gigId);
    await (await openSock(ada, band.bandId)).join(gigId);
    await openPanel();
    await panelReads([[ada, "Connected"], [bo, "Not connected"]], 8000, "Ada Connected on Lee's phone");
    await evaluate(`window.__roomsDown = true; for (const ws of window.__rooms) ws.close();`);
    await until(`[...document.querySelectorAll(${js(`${SHEET} .band-status-line`)})].some((el) => el.textContent.includes("Can't reach the band"))`, "the line that the band can't be reached", 10000);
    const rows = await panelRows();
    assert.equal(rowFor(rows, ada)?.word, "Connected", "Ada's last known status is kept, not turned Not connected");
    assert.ok(rows.filter((row) => row.word).every((row) => row.old), "every kept row is marked old");
    await evaluate(`window.__roomsDown = false;`);
    await until(`![...document.querySelectorAll(${js(`${SHEET} .band-status-line`)})].some((el) => el.textContent.includes("Can't reach the band"))`, "the line to go once the room is back", 15000);
    assert.ok((await panelRows()).every((row) => !row.old), "fresh rows once Lee's phone hears the Room again");
    await closePanel();
    await endPageGig(band, gigId);
    await closeAll();
  });

  await check("K18 Band status opens on a live gig for the leader with each check-in word, for an admin, not for a member; no check-in draws as C23", async () => {
    const band = await newBand("Status Night");
    const gigId = await planGig(band, "Status night");
    await leaderStarts(band, gigId);
    await packFor(ada, band, gigId);
    await (await openSock(ada, band.bandId)).join(gigId);
    await (await openSock(mo, band.bandId)).join(gigId);
    await openPanel();
    await panelReads([[ada, "Connected"], [bo, "Not connected"], [mo, "Not synced", NEVER]], 8000, "Lee's tap opens Band status with each player's check-in word");
    await closePanel();

    const plain = (id: string, name: string) => ({ id, name, leader: id === "lead", you: id === "lead", route: "auto" as const, downloaded: false, live: null });
    const c23 = phone.livePlayers([plain("lead", "Lee"), plain("p1", "Ada")], "lead", [], 0);
    const drawn = phone.statusRows(c23);
    assert.deepEqual(
      drawn.map((row) => [row.name, row.routeText, row.tone]),
      [
        ["Lee", "", "steady"],
        ["Ada", "Not joined", "grey"],
      ],
      "a player with no check-in reads Not joined, grey, as C23 draws them",
    );
    assert.equal(phone.panelLine(c23), "Just you so far", "and the panel line is C23's");
    const checkedIn = phone.statusRows(phone.livePlayers([plain("lead", "Lee"), { ...plain("p1", "Ada"), checkIn: { kind: "connected" } } as never], "lead", [], 0));
    assert.equal(checkedIn[1].routeText, "Connected", "with a check-in the row says its word where C23 says Not joined");

    await pageAs(ada);
    await openGigScreen(band, gigId);
    await openPanel();
    await closePanel();
    await pageAs(mo);
    await openGigScreen(band, gigId);
    await pause(600);
    assert.ok(!(await has(".gig-view .band-status-slot .band-status-face")), "Mo sees no circles on the gig screen");
    assert.ok(!(await has(".gig-view .band-status-slot .band-status-door")), "Mo has no Band status door");
    assert.ok(!(await has(SHEET)), "Band status is not open");
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K4 Join gig otherwise: a player who never answered sees Join gig and the question; once answered Lee reads Connected", async () => {
    if (pageAccount !== mo) await pageAs(mo);
    const band = await newBand("Join Night");
    const gigId = await planGig(band, "Join night");
    const leader = await startBySocket(band, gigId);
    await openBandPage(band);
    await visibleAgain();
    await until(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Join gig")`, "Join gig on Mo's strip", 10000);
    const shownAt = Date.now();
    await pause(3000);
    const before = await askRoster(leader, gigId, "Lee's ask 3 s after Mo sees Join gig");
    assert.equal(before.rows.find((row) => row.userId === mo.userId)?.connected, false, "Mo is not connected before he taps");
    assert.ok(leader.rosters(gigId).filter((m) => (m as Json).heardAt >= shownAt).every((m) => !m.rows.find((row) => row.userId === mo.userId)?.connected), "Mo never read Connected before his tap");
    await clickButton("Join gig", `document.querySelector(".gig-strip")`);
    await until(`!!document.querySelector(".gig-question")`, "the click question");
    await evaluate(`document.querySelectorAll(".gig-question button")[1].click()`);
    await reads(leader, gigId, mo, true, 5000, "Lee's roster reads Mo Connected within 5 s of his answer");
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K3 joins without a tap: Bo, on the gig's screen and asked before, is Connected within 5 s of the start and stays where he was", async () => {
    await pageAs(bo);
    const band = await newBand("Auto Night");
    const earlier = await planGig(band, "Earlier night");
    const first = await startBySocket(band, earlier);
    await openBandPage(band);
    await visibleAgain();
    await until(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Join gig")`, "Join gig on Bo's strip for the earlier gig", 10000);
    await clickButton("Join gig", `document.querySelector(".gig-strip")`);
    await until(`!!document.querySelector(".gig-question")`, "the click question on the earlier gig");
    await evaluate(`document.querySelectorAll(".gig-question button")[1].click()`);
    await reads(first, earlier, bo, true, 5000, "Bo Connected on the earlier gig");
    await endPageGig(band, earlier);
    await closeAll();

    const gigId = await planGig(band, "Auto night");
    await packFor(bo, band, gigId);
    await openGigScreen(band, gigId);
    const where = await evaluate<string>("location.hash");
    await until(
      `window.__sent.some((m) => m.includes('"gig-state"') && m.includes(${js(gigId)})) && window.__got.some((m) => m.includes('"gig-state"'))`,
      "Bo's phone watching the gig in the Room",
      10000,
    );
    const startedAt = Date.now();
    const leader = await startBySocket(band, gigId);
    await reads(leader, gigId, bo, true, Math.max(0, startedAt + 5000 - Date.now()), "Bo Connected on Lee's roster within 5 s of the start");
    assert.ok(
      leader.rosters(gigId).every((m) => m.rows.find((row) => row.userId === bo.userId)?.connected !== false),
      `Bo never read Not connected after the start (${js(leader.rosters(gigId).map((m) => m.rows.find((row) => row.userId === bo.userId)))})`,
    );
    await pause(1000);
    assert.equal(await evaluate<string>("location.hash"), where, "Bo's own screen is still the gig's screen he was on");
    assert.ok(await evaluate<boolean>(`!!${gigView(gigId)}`), "the gig's screen is still showing");
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K12 on the phone: 44 px rows with names, a roster of names and words only, nothing sideways; a signed-out gig link shows the sign-in wall with no close button and runs after sign-in", async () => {
    await pageAs(lee);
    const band = await newBand("Phone Night");
    const gigId = await planGig(band, "Phone night");
    await openGigScreen(band, gigId);
    await openTonight(gigId);
    for (const row of await tonightRows()) {
      assert.ok(row.height >= 44, `${row.name}'s row in Tonight's players is at least 44 px (${row.height})`);
      assert.ok(row.label.includes(row.name), `${row.name}'s row has an accessible name (${js(row.label)})`);
    }
    assert.ok(await evaluate<boolean>(`document.documentElement.scrollWidth <= ${WIDTH}`), "Tonight's players does not scroll sideways");
    await evaluate(`document.querySelector(${js(`${TONIGHT} [aria-label=Close]`)}).click()`);
    await until(`!document.querySelector(${js(TONIGHT)})`, "Tonight's players to close with no change");
    await leaderStarts(band, gigId);
    await packFor(ada, band, gigId);
    await (await openSock(ada, band.bandId)).join(gigId);
    await openPanel();
    const rows = await panelRows();
    await panelReads([[ada, "Connected"]], 8000, "Ada Connected");
    for (const row of await panelRows()) assert.ok(row.height >= 44, `${row.name}'s roster row is at least 44 px (${row.height})`);
    const text = await evaluate<string>(`document.querySelector(${js(SHEET)}).textContent`);
    for (const who of [ada, lee, bo, mo]) {
      assert.ok(text.includes(who.name), `the roster names ${who.name}`);
      assert.ok(!text.includes(who.handle) && !text.includes(who.userId), `the roster holds no handle or id for ${who.name}`);
    }
    assert.ok(!/@|https?:|\/\//.test(text), "the roster holds no address");
    assert.ok(rows.length === 4, `one roster row per lineup player (${rows.length})`);
    assert.ok(await evaluate<boolean>(`document.documentElement.scrollWidth <= ${WIDTH} && document.querySelector(${js(SHEET)}).scrollWidth <= document.querySelector(${js(SHEET)}).clientWidth`), "the roster does not scroll sideways");
    await closePanel();
    const link = ok(await ada.call("/api/codes", { kind: "gig", bandId: band.bandId, gigId }), "Ada's gig link").link as string;
    await endPageGig(band, gigId);
    await pageAs(null);
    await site.send("Page.navigate", { url: link.replace(/^https?:\/\/[^/]+/, origin) });
    await waitFor("the sign-in path for a signed-out visitor", 15000, () => evaluate<boolean>(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`));
    assert.ok(!(await evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`)), "the sign-in screen has no close button");
    assert.ok(!(await evaluate<boolean>(`!!document.querySelector(".shell-header, .gig-view, .band-page")`)), "nothing of the app or gig shows behind the sign-in screen");
    const wallText = await evaluate<string>(`document.body.innerText ?? ""`);
    assert.ok(!wallText.includes("Phone Night") && !wallText.includes("Phone night"), "nothing of the band or gig shows before sign-in");
    await app.click("Sign in with a password");
    await accountStep("password");
    await app.type("Your @name", lee.handle);
    await app.type("Password", PASSWORD);
    await app.click("Sign in");
    await until(`(document.querySelector(".account-sheet[data-step]")?.dataset.step ?? "account") === "account"`, "Lee signed in from the wall", 15000);
    await evaluate(`document.querySelector(".account-sheet[data-step] .account-close")?.click()`);
    await waitFor("the kept gig link to run after sign-in", 15000, () => evaluate<boolean>(`!document.querySelector(".account-sheet[data-step]") && !!document.querySelector(".shell-header") && (!!document.querySelector(${js(`.band-page[data-band="${band.bandId}"]`)}) || !!${gigView(gigId)})`));
    pageAccount = lee;
    await closeAll();
  });

  // ---- Added after the build (the brief allows new cases; K1 to K18 above are as in the tests-only commit) ----------

  await check("K19 downloaded after the screen loaded: a Connected player who fetches tonight's set later reads Downloaded, not Not yet", async () => {
    await pageAs(lee);
    const band = await newBand("Late Fetch");
    const gigId = await planGig(band, "Late fetch");
    await leaderStarts(band, gigId);
    const adaSock = await (await openSock(ada, band.bandId)).join(gigId);
    adaSock.startBeats();
    await packFor(ada, band, gigId);
    await openPanel();
    await panelReads([[ada, "Connected"]], 8000, "Ada Connected once she downloads");
    const adaText = await evaluate<string>(
      `[...document.querySelectorAll(${js(`${SHEET} .band-status-row`)})].find((row) => row.querySelector(".band-status-name")?.textContent.trim() === ${js(ada.name)})?.textContent ?? ""`,
    );
    assert.ok(adaText.includes("Downloaded") && !adaText.includes("Not yet"), `Ada, Connected with tonight's set, reads Downloaded, not Not yet (${adaText})`);
    await closePanel();
    await endPageGig(band, gigId);
    await closeAll();
  });

  // ---- Added in self-check fix pass 1, one or two per finding ----------------------------------------------------

  await check("K20 joins without a tap, on the phone: Bo's phone on the gig's screen follows the gig within 5 s of the start, not only watches it", async () => {
    await pageAs(bo);
    const band = await newBand("Follow Night");
    await answeredBefore(band);
    const gigId = await planGig(band, "Follow night");
    await packFor(bo, band, gigId);
    await openGigScreen(band, gigId);
    const where = await evaluate<string>("location.hash");
    await until(`window.__sent.some((m) => m.includes('"gig-state"') && m.includes(${js(gigId)})) && window.__got.some((m) => m.includes('"gig-state"'))`, "Bo's phone watching the gig in the Room", 10000);
    assert.ok(!(await evaluate<boolean>(sentJoin(gigId))), "Bo's phone has not joined the planned gig");
    const startedAt = Date.now();
    await startBySocket(band, gigId);
    await follows(gigId, Math.max(0, startedAt + 5000 - Date.now()), "Bo's phone follows the gig within 5 s of the start, with no tap");
    await until(`window.__sent.includes("beat")`, "Bo's phone beats once it follows", 5000);
    assert.equal(await evaluate<string>("location.hash"), where, "Bo's screen is still the gig's screen");
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K21 joins without a tap from the band page: today's planned gig once it starts, and a gig already live when the page opens; the page stays", async () => {
    await pageAs(bo);
    const band = await newBand("Band Page Night");
    await answeredBefore(band);
    const tonight = await planGig(band, "Band page night");
    await openBandPage(band);
    const where = await evaluate<string>("location.hash");
    await until(`window.__sent.some((m) => m.includes('"gig-state"') && m.includes(${js(tonight)}))`, "Bo's band page watching today's gig", 10000);
    const startedAt = Date.now();
    await startBySocket(band, tonight);
    await follows(tonight, Math.max(0, startedAt + 8000 - Date.now()), "Bo's phone follows today's gig within 8 s of the start, from the band page");
    assert.equal(await evaluate<string>("location.hash"), where, "Bo is still on the band page");
    await endPageGig(band, tonight);
    await closeAll();

    const live = await planGig(band, "Already live");
    await go("#/songs", `!document.querySelector(".band-page")`, "off the band page");
    await startBySocket(band, live);
    await openBandPage(band);
    const opened = await evaluate<string>("location.hash");
    await follows(live, 10000, "Bo's phone follows the live gig within 10 s of opening the band page");
    assert.equal(await evaluate<string>("location.hash"), opened, "Bo is still on the band page");
    await endPageGig(band, live);
    await closeAll();
  });

  await check("K22 three unanswered beats: a phone whose line goes silent says it can't reach the band, drops the socket itself and comes back fresh", async () => {
    await pageAs(lee);
    const band = await newBand("Missed Beats");
    const gigId = await planGig(band, "Missed beats");
    await leaderStarts(band, gigId);
    await packFor(ada, band, gigId);
    (await (await openSock(ada, band.bandId)).join(gigId)).startBeats();
    await openPanel();
    await panelReads([[ada, "Connected"]], 8000, "Ada Connected on Lee's phone");
    await until(`window.__sent.includes("beat")`, "Lee's phone beating", 5000);
    const before = await evaluate<number>(`window.__rooms.length`);
    const deafened = await evaluate<number>(`(() => { let n = 0; for (const ws of window.__rooms) if (ws.url.includes("/api/rooms/") && ws.readyState === 1) { ws.__deaf = true; n += 1; } return n; })()`);
    assert.ok(deafened > 0, "Lee's open room socket goes silent");
    const silentAt = Date.now();
    await pause(5000);
    assert.ok(!(await evaluate<boolean>(roomLineDown)), "two missed beats are not yet a lost line");
    assert.ok(await evaluate<boolean>(`[...window.__rooms].some((ws) => ws.__deaf && ws.readyState === 1)`), "the silent socket is still open: nothing closed it");
    await until(roomLineDown, "the line that the band can't be reached, within 15 s of the line going silent", Math.max(0, silentAt + 15000 - Date.now()));
    assert.ok((await panelRows()).filter((row) => row.word).every((row) => row.old), "the kept rows are marked old");
    assert.ok(await evaluate<boolean>(`[...window.__rooms].filter((ws) => ws.__deaf).every((ws) => ws.readyState >= 2)`), "the phone closed the silent socket itself");
    await until(`window.__rooms.length > ${before}`, "a new room socket", 10000);
    await until(`!(${roomLineDown})`, "the line to go once the new socket hears the Room", 15000);
    await panelReads([[ada, "Connected"]], 8000, "Ada Connected again on fresh rows");
    assert.ok((await panelRows()).every((row) => !row.old), "fresh rows");
    await closePanel();
    await endPageGig(band, gigId);
    await closeAll();
  });

  await check("K23 a Save that fails: the words, the stored lineup read again and ticked, nothing changed on the server; an ended gig says it is over", async () => {
    await pageAs(lee);
    const band = await newBand("Failed Save");
    const gigId = await planGig(band, "Failed save");
    await openGigScreen(band, gigId);
    await openTonight(gigId);
    await tick(mo);
    ok(await ada.call("/api/bands/gig/lineup", { bandId: band.bandId, gigId, lineup: [ada.userId, lee.userId, bo.userId, mo.userId, ray.userId] }), "Ada adds Ray while Lee's sheet is open");
    await evaluate(`window.__failPath = "/api/bands/gig/lineup"`);
    const callsBefore = await evaluate<number>(`window.__calls.length`);
    await clickButton("Save", `document.querySelector(${js(TONIGHT)})`);
    await until(`(document.querySelector(${js(`${TONIGHT} .tonight-error`)})?.textContent ?? "").includes("Can't reach the server. Check your connection and try again.")`, "the words for a save that never reached the server");
    await evaluate(`window.__failPath = null`);
    await until(
      `(() => { const calls = window.__calls.slice(${callsBefore}).map((c) => c.path); const at = calls.indexOf("/api/bands/gig/lineup"); return at >= 0 && calls.indexOf("/api/bands/gig/open", at) > at; })()`,
      "the gig read again after the failed save",
    );
    const ticked = await waitFor("the ticks back to the stored lineup, Ada's", 5000, async () => {
      const rows = await tonightRows();
      const names = rows.filter((row) => row.ticked).map((row) => row.name).sort();
      return js(names) === js([ada, lee, bo, mo, ray].map((who) => who.name).sort()) ? names : null;
    });
    assert.ok(ticked.includes(mo.name) && ticked.includes(ray.name), "Mo ticked again and Ray, Ada's add, ticked");
    assert.ok(await has(TONIGHT), "the sheet stays open");
    assert.deepEqual([...((await gigOf(band, gigId)).gig.lineup as string[])].sort(), [ada, lee, bo, mo, ray].map((who) => who.userId).sort(), "the server has Ada's lineup, untouched by Lee's failed save");
    await tick(mo);
    await clickButton("Save", `document.querySelector(${js(TONIGHT)})`);
    await until(`!document.querySelector(${js(TONIGHT)})`, "Tonight's players to close once a save goes through");
    assert.deepEqual([...((await gigOf(band, gigId)).gig.lineup as string[])].sort(), [ada, lee, bo, ray].map((who) => who.userId).sort(), "the save after the failure keeps Ray and drops Mo");

    await openTonight(gigId);
    await tick(bo);
    ok(await endGig(band, gigId), "Ada ends the planned gig while Lee's sheet is open");
    await clickButton("Save", `document.querySelector(${js(TONIGHT)})`);
    await until(`(document.querySelector(".gig-view")?.textContent ?? "").includes("That gig is over.")`, "the phone to say the gig is over within 3 s of the refused save", 3000);
    await closeAll();
  });

  await check("K24 sign-out and a shared phone: the phone's own Sign out and Sign out everywhere turn the row Not connected; one account's dismissed gig is not the next one's", async () => {
    await pageAs(mo);
    const band = await newBand("Shared Phone", [kit]);
    const gigId = await planGig(band, "Shared phone", [ada, lee, bo, mo, kit]);
    const leader = await startBySocket(band, gigId);
    const kitSock = await (await openSock(kit, band.bandId)).join(gigId);
    await reads(leader, gigId, kit, true, 5000, "Kit Connected within 5 s");
    ok(await kit.call("/api/auth/sign-out-everywhere", {}), "Kit signs out everywhere from another phone");
    await waitFor("the Room to close Kit's socket", 5000, () => kitSock.closeCode !== null);
    await reads(leader, gigId, kit, false, 5000, "Kit Not connected within 5 s of signing out everywhere");

    await go("#/songs", `!document.querySelector(".band-page")`, "Mo's song list");
    await visibleAgain();
    await until(joinOnStrip, "Join gig on Mo's strip", 10000);
    await evaluate(`document.querySelector(".gig-strip [aria-label=Close]").click()`);
    await until(`!document.querySelector(".gig-strip")`, "Mo's strip gone once he closes it");
    await switchInApp(bo);
    await visibleAgain();
    await until(joinOnStrip, "Join gig on Bo's strip on the phone Mo shared, though Mo closed his", 10000);
    await tapJoin(gigId);
    await reads(leader, gigId, bo, true, 5000, "Bo Connected within 5 s of joining");
    await switchInApp(null);
    await reads(leader, gigId, bo, false, 5000, "Bo Not connected within 5 s of the phone's own Sign out");
    assert.ok(!(await has(".gig-strip")), "the signed-out phone shows no gig strip");
    oneRow(leader, gigId, bo);
    await endGig(band, gigId);
    await closeAll();
  });

  await check("K25 a dismissed warning is one account's: Lee dismisses it on the shared phone, Ada leads and signs in there, and sees it", async () => {
    await pageAs(lee);
    const band = await newBand("Handed Phone");
    const gigId = await planGig(band, "Handed phone");
    await leaderStarts(band, gigId);
    await warningSays(3, 8000, "the warning says 3 not ready on Lee's phone");
    await evaluate(`document.querySelector(${js(`${WARNING} [aria-label="Dismiss for tonight"]`)}).click()`);
    await until(`!document.querySelector(${js(WARNING)})`, "the warning to go on Lee's dismiss");
    await switchInApp(ada);
    // Ada, the admin, takes the lead from her own phone, as K8's Bo does.
    const adaSock = await (await openSock(ada, band.bandId)).join(gigId);
    adaSock.send({ kind: "gig-state", gigId });
    const copy = await waitFor("the Room's copy of the gig on Ada's phone", 5000, () => adaSock.heard.find((m) => m.kind === "gig-state" && m.state?.gigId === gigId));
    const now = Date.now();
    const op = { opId: `ada-${now}`, epoch: copy.state.epoch, kind: "takeOver" };
    const taken = phone.reduce(copy.state, op as never, { by: ada.userId, now: now as never, lead: 0 });
    assert.ok(taken.ok, `Ada may take over (${js(taken)})`);
    adaSock.send({ kind: "gig-op", op, state: taken.state, at: now });
    await pause(1000);
    assert.ok(!adaSock.heard.some((m) => m.kind === "gig-refused"), `the Room takes Ada's take-over (${js(adaSock.heard.filter((m) => m.kind === "gig-refused"))})`);
    await visibleAgain();
    await tapJoin(gigId);
    await until(`document.querySelector(".gig-strip")?.dataset.strip === "leading"`, "the shared phone's strip to say Ada leads", 10000);
    await waitFor("a warning on the shared phone for Ada, who leads, not hidden by Lee's dismiss", 10000, async () => /\d+ not ready/.test(await warningText()));
    await endPageGig(band, gigId);
    await closeAll();
  });

  await check("K26 a Save keeps a change made meanwhile: Ada adds Ray while Lee's sheet is open, Lee unticks Mo and saves, and Ray stays on", async () => {
    await pageAs(lee);
    const band = await newBand("Both Edit");
    const gigId = await planGig(band, "Both edit");
    await openGigScreen(band, gigId);
    await openTonight(gigId);
    ok(await ada.call("/api/bands/gig/lineup", { bandId: band.bandId, gigId, lineup: [ada.userId, lee.userId, bo.userId, mo.userId, ray.userId] }), "Ada adds Ray while Lee's sheet is open");
    await tick(mo);
    await clickButton("Save", `document.querySelector(${js(TONIGHT)})`);
    await until(`!document.querySelector(${js(TONIGHT)})`, "Tonight's players to close after Save");
    assert.deepEqual([...((await gigOf(band, gigId)).gig.lineup as string[])].sort(), [ada, lee, bo, ray].map((who) => who.userId).sort(), "Mo is off and Ray, Ada's add, is still on");
    await closeAll();
  });

  await check("K27 See who after a failed read: the leader's read of the names fails, and See who comes once the line is back", async () => {
    await pageAs(lee);
    const band = await newBand("Late Names");
    const gigId = await planGig(band, "Late names");
    await openGigScreen(band, gigId);
    await evaluate(`window.__failPath = "/api/bands/gig/open"`);
    await leaderStarts(band, gigId);
    await warningSays(3, 8000, "the warning says 3 not ready");
    await pause(1500);
    assert.ok(!(await has(`${WARNING} .check-in-see`)), "no See who while the names cannot be read");
    await evaluate(`window.__failPath = null; window.__roomsDown = true; for (const ws of window.__rooms) ws.close();`);
    await pause(1000);
    await evaluate(`window.__roomsDown = false`);
    await until(`!!document.querySelector(${js(`${WARNING} .check-in-see`)})`, "See who once the line is back", 15000);
    await clickButton("See who", `document.querySelector(${js(WARNING)})`);
    await until(`!!document.querySelector(${js(SHEET)})`, "See who opens Band status");
    await closePanel();
    await endPageGig(band, gigId);
    await closeAll();
  });

  await check("K30 the warning waits for the names: while the leader's first read of the names is out, no warning; it answers, the warning comes with See who; it never answers, the warning comes without See who", async () => {
    await pageAs(lee);
    const hold = `window.__holdPath = "/api/bands/gig/open"`;
    const answered = await newBand("Slow Names");
    const answeredGig = await planGig(answered, "Slow names");
    await leaderStarts(answered, answeredGig, hold);
    await pause(2500);
    assert.ok(!(await has(WARNING)), `no warning while the names are still being read (${js(await warningText())})`);
    await evaluate(`window.__holdPath = null; window.__release()`);
    await until(`!!document.querySelector(${js(`${WARNING} .check-in-see`)})`, "the warning with See who once the names arrive");
    await warningSays(3, 2000, "the warning says 3 not ready");
    await endPageGig(answered, answeredGig);
    await closeAll();

    const silent = await newBand("No Names");
    const silentGig = await planGig(silent, "No names");
    await leaderStarts(silent, silentGig, hold);
    await warningSays(3, 8000, "the warning says 3 not ready with the read of the names never answered");
    assert.ok(!(await has(`${WARNING} .check-in-see`)), "no See who while the names have no answer");
    await evaluate(`window.__holdPath = null; window.__release()`);
    await endPageGig(silent, silentGig);
    await closeAll();
  });

  await check("K28 a take-over on the phone: Ada, the admin, already following, holds to take the lead, and her strip warns and her faces name her the leader", async () => {
    await pageAs(ada);
    const band = await newBand("Taken Lead");
    const gigId = await planGig(band, "Taken lead");
    const lead = await startBySocket(band, gigId);
    lead.startBeats();
    // Lee's socket answers clock pings over the server route, as the leader's phone does, so Ada's phone has band time.
    lead.ws.addEventListener("message", (event) => {
      const m = typeof event.data === "string" && event.data.startsWith("{") ? JSON.parse(event.data) : null;
      if (m?.kind === "link" && m.body?.k === "ping") lead.send({ kind: "link", to: m.from, body: { k: "pong", n: m.body.n, t0: m.body.t0, band: Date.now() } });
    });
    await go("#/songs", `!document.querySelector(".band-page")`, "the song list");
    await visibleAgain();
    await tapJoin(gigId);
    await follows(gigId, 10000, "Ada follows the gig");
    await until(`document.querySelector(".gig-strip")?.dataset.strip === "synced"`, "Ada's phone to have band time from Lee", 15000);
    await waitFor("a roster on Ada's phone, the admin's", 10000, () => evaluate<boolean>(`window.__got.some((m) => m.includes('"roster"'))`));
    assert.equal(await warningText(), "", "no warning on Ada's strip while Lee leads");
    await until(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Hold to take the lead")`, "Hold to take the lead on Ada's strip", 15000);
    await evaluate(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Hold to take the lead").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))`);
    await until(`document.querySelector(".gig-strip")?.dataset.strip === "leading"`, "Ada's strip to say she leads", 10000);
    await waitFor("Lee's socket to hear Ada lead", 5000, () => lead.heard.find((m) => m.kind === "gig-state" && m.state?.leader === ada.userId));
    await waitFor("the warning on Ada's strip, now the leader's", 8000, async () => /\d+ not ready/.test(await warningText()));
    await openGigScreen(band, gigId);
    await openPanel();
    const leaderRow = () => evaluate<string>(`[...document.querySelectorAll(${js(`${SHEET} .band-status-row`)})].find((row) => [...row.querySelectorAll(".band-status-tag")].some((t) => t.textContent.trim() === "Leader"))?.querySelector(".band-status-name")?.textContent.trim() ?? ""`);
    await waitFor("Ada's panel to name her the leader", 5000, async () => (await leaderRow()) === ada.name).catch(async () => {
      throw new Error(`the panel's Leader row reads ${js(await leaderRow())}, not ${ada.name}`);
    });
    await closePanel();
    await endPageGig(band, gigId);
    await closeAll();
  });

  await check("K29 at 360 and 390 px: Tonight's players and the leader's warning keep 44 px targets on screen and nothing scrolls sideways", async () => {
    type Box = { what: string; left: number; right: number; width: number; height: number };
    const boxes = (selector: string) =>
      evaluate<Box[]>(`[...document.querySelectorAll(${js(selector)})].map((el) => { const r = el.getBoundingClientRect(); return { what: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40), left: r.left, right: r.right, width: r.width, height: r.height }; })`);
    const fits = async (selector: string, width: number, minWidth: number) => {
      const found = await boxes(selector);
      assert.ok(found.length > 0, `${selector} is on screen at ${width} px`);
      for (const box of found) {
        assert.ok(box.height >= 44 && box.width >= minWidth, `${js(box.what)} is at least ${minWidth}x44 px at ${width} px (${box.width}x${box.height})`);
        assert.ok(box.left >= 0 && box.right <= width, `${js(box.what)} stays inside ${width} px (${box.left} to ${box.right})`);
      }
    };
    const noSideways = async (width: number, what: string) => assert.ok(await evaluate<boolean>(`document.documentElement.scrollWidth <= ${width}`), `${what} does not scroll sideways at ${width} px`);
    try {
      for (const width of [360, 390]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: 780, deviceScaleFactor: 2, mobile: true });
        await pageAs(lee);
        const band = await newBand(`Wide ${width}`);
        const gigId = await planGig(band, `Wide ${width}`);
        await openGigScreen(band, gigId);
        await openTonight(gigId);
        await fits(`${TONIGHT} .tonight-row`, width, 0);
        await fits(`${TONIGHT} button`, width, 44);
        await noSideways(width, "Tonight's players");
        await evaluate(`document.querySelector(${js(`${TONIGHT} [aria-label=Close]`)}).click()`);
        await until(`!document.querySelector(${js(TONIGHT)})`, "Tonight's players to close");
        await leaderStarts(band, gigId);
        await warningSays(3, 8000, `the warning at ${width} px`);
        await until(`!!document.querySelector(${js(`${WARNING} .check-in-see`)})`, `See who at ${width} px`);
        await fits(`${WARNING} button`, width, 44);
        await fits(WARNING, width, 0);
        await noSideways(width, "the leader's warning");
        await endPageGig(band, gigId);
        await closeAll();
      }
    } finally {
      await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 780, deviceScaleFactor: 2, mobile: true });
    }
  });
} finally {
  await closeAll();
  await site.close();
  await worker.dispose();
}

if (failed) {
  console.log(`${failed} case(s) failed`);
  process.exit(1);
}
console.log("all gig check-in cases passed");
process.exit(0);
