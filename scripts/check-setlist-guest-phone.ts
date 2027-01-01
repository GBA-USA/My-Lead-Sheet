/**
 * check:setlist-guest-phone. Someone who is not in the band scans a setlist's code on their own phone: the name sheet,
 * the wait for the band, the Live screen, and the phone clean again after the set. Headless Chrome against the real
 * Worker. The case ids (P1 to P9) are the plan's. P6 has no full-set case, because a set has no guest limit.
 *
 * Terry leads from a socket, as `check:setlist-guest` does, and the phone under test is the browser. Its clock is moved,
 * never waited on: `advance` runs the timers that came due, once no request is out.
 *
 * SETLIST_PHONE_ONLY=P3,P5 runs those cases alone and says so. SETLIST_PHONE_SEED=<n> replays P9's links.
 * SETLIST_PHONE_SHOTS=<folder> saves P1's and P2's screens.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { codeInText } from "../src/code-link.ts";
import type { GigState, Op } from "../src/gig-state.ts";
import { chartOf, newId, ok, Phone, Sock, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

type Json = Record<string, any>;
type Answer = { status: number; body: Json };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const SECOND = 1000;
const HOUR = 3_600_000;
const LOOK_EVERY = 15 * SECOND;
const LINKS = 600;
const BAND = "The Nightcaps";
const SONGS = ["Porch Light", "Cold Brew", "Harbor Bell"];
const SHOTS = process.env.SETLIST_PHONE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const scratch = mkdtempSync(join(tmpdir(), "check-setlist-guest-phone-"));
await build({ entryPoints: [join(root, "src/gig-state.ts")], outfile: join(scratch, "gig-state.mjs"), bundle: true, format: "esm", platform: "node", logLevel: "silent" });
const { reduce } = (await import(pathToFileURL(join(scratch, "gig-state.mjs")).href)) as Pick<typeof import("../src/gig-state.ts"), "reduce">;

const WORDS = {
  over: "The set is over. Thanks for playing along.",
  removed: "The band removed you from this set.",
  note: "The band will see this name.",
  waiting: `Waiting for ${BAND} to start`,
  late: "Still waiting? Tap Check now.",
  signIn: "In this band? Sign in",
  reset: "This code was reset. Ask the band for a new one.",
  bad: "This link is incomplete or out of date. Copy it again, or ask for a fresh one.",
  many: "Lots of people are joining on this Wi-Fi. Try again in a minute.",
  offline: "Can't reach the server. Check your connection and try again.",
  lineup: "This gig is for tonight's lineup",
};
/** Nothing on a walk-in's phone may ask anybody to let them in, call the set full, or sell an account. */
const NEVER = /set is full|waiting for approval|ask to join|let you in|create an account|12 hours|lineup/i;

let failed = 0;
let ran = 0;
const only = process.env.SETLIST_PHONE_ONLY?.split(",");
async function check(name: string, run: () => Promise<void>) {
  if (only && !only.includes(name.split(" ")[0])) return;
  ran += 1;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

let apiBase = "";
const site = await openSite(root, "check-setlist-guest-phone", () => apiBase).catch((error: Error) => {
  console.log(`FAIL the browser checks could start: ${error.message.split("\n")[0]}`);
  process.exit(1);
});
const origin = site.origin.replace("127.0.0.1", "localhost");
const started = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = started.base;

// `Sock` sends the API checks' own origin, and this Worker only takes the site's.
const PlainSocket = globalThis.WebSocket;
globalThis.WebSocket = class extends PlainSocket {
  constructor(url: string | URL, options?: any) {
    super(url, options?.headers ? { ...options, headers: { ...options.headers, origin } } : options);
  }
} as typeof WebSocket;

/** What the page carries from its first line: a clock this check moves, the requests still out, and whether a sign-in screen ever showed. */
const IN_PAGE = `(() => {
  const RealDate = Date, now = RealDate.now.bind(RealDate);
  const later = window.setTimeout.bind(window), stop = window.clearTimeout.bind(window);
  let shift = window.__shift || 0, made = 1e9;
  window.Date = class extends RealDate {
    constructor(...args) { args.length === 0 ? super(now() + shift) : super(...args); }
    static now() { return now() + shift; }
  };
  const held = new Map();
  const arm = (id, one) => { one.timer = later(() => fire(id), Math.max(0, one.due - Date.now())); };
  const fire = (id) => {
    const one = held.get(id);
    if (!one) return;
    stop(one.timer);
    if (one.every) { one.due = Date.now() + one.every; arm(id, one); } else held.delete(id);
    one.run();
  };
  const hold = (every) => (run, ms = 0, ...args) => {
    if (ms < 4500) return (every ? realEvery : later)(run, ms, ...args);
    const id = (made += 1), one = { run: () => run(...args), due: Date.now() + ms, every: every ? ms : 0, timer: 0 };
    held.set(id, one);
    arm(id, one);
    return id;
  };
  const realEvery = window.setInterval.bind(window), stopEvery = window.clearInterval.bind(window);
  window.setTimeout = hold(false);
  window.setInterval = hold(true);
  window.clearTimeout = window.clearInterval = (id) => { const one = held.get(id); if (one) { stop(one.timer); held.delete(id); } else { stop(id); stopEvery(id); } };
  window.__advance = (ms) => { shift += ms; for (const [id, one] of [...held]) if (one.due <= Date.now()) fire(id); };
  window.__asked = [];
  window.__out = 0;
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    window.__asked.push(new URL(typeof input === "string" ? input : input.url ?? String(input), location.href).pathname);
    window.__out += 1;
    try { return await realFetch(input, init); } finally { window.__out -= 1; }
  };
  window.__signInSeen = false;
  window.__read = "";
  new MutationObserver(() => {
    if (document.querySelector(".account-sheet[data-step]")) window.__signInSeen = true;
    const words = document.querySelector(".gig-strip-words")?.textContent ?? "";
    if (words && !window.__read.endsWith(words)) window.__read += "\\n" + words;
  }).observe(document, { childList: true, subtree: true, characterData: true });
})();`;

const sockets: Sock[] = [];
try {
  const suffix = randomBytes(3).toString("hex");
  const terry = await passwordPlayer(started.base, origin, "Terry Bass", `terry${suffix}`);
  const dana = await passwordPlayer(started.base, origin, "Dana Reed", `dana${suffix}`);
  const bandId = ok(await terry.call("/api/bands/create", { name: BAND }), "Terry makes the band").bandId as string;
  const songIds: string[] = [];
  for (const title of SONGS) songIds.push(ok(await terry.call("/api/bands/library/share-song", { bandId, song: chartOf(title), choice: "public", localId: null }, { "X-Song-Shape": "chordpro" }), `Terry shares ${title}`).songId);

  const makeSet = async (name: string) => {
    const setlistId = ok(await terry.call("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null }), `Terry shares ${name}`).setlistId as string;
    const made = ok(await terry.call("/api/codes", { kind: "band-setlist", bandId, setlistId }), `${name}'s code`);
    return { name, setlistId, code: made.code as string, link: made.link as string };
  };
  type Set = Awaited<ReturnType<typeof makeSet>>;
  const gigCall = (what: string, gigId: string, more: Json = {}) => terry.call(`/api/bands/gig/${what}`, { bandId, gigId, ...more });
  const goLive = async (set: Set) => {
    const day = new Date().toISOString().slice(0, 10);
    const gigId = ok(await terry.call("/api/bands/gig/go-live", { bandId, gigId: newId("gig"), setlistId: set.setlistId, date: day, lineup: [terry.userId] }), "Terry goes live").gig.gigId as string;
    const sock = await new Sock(terry, bandId).join(gigId);
    sockets.push(sock);
    return { gigId, sock };
  };
  const end = async (gigId: string) => ok(await gigCall("end", gigId), "Terry ends the set");
  const guests = async (gigId: string) => ok(await gigCall("guests", gigId), "Terry lists the guests").guests as Json[];
  let ops = 0;
  const tap = (sock: Sock, body: Json) => {
    const state = sock.state as GigState;
    const op = { ...body, opId: `op-${(ops += 1)}`, epoch: state.epoch } as Op;
    const now = Date.now() as never;
    const out = reduce(state, op, { by: terry.userId, now, lead: 0 });
    assert.ok(out.ok, `${body.kind} is refused on Terry's own phone`);
    sock.heard.push({ kind: "gig-state", state: out.state });
    sock.send({ kind: "gig-op", op, state: out.state, at: now });
  };

  const app = await appPage(site);
  await site.send("Network.enable");
  const clock = await onEveryPage("window.__shift = 0;");
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: IN_PAGE });
  let shiftScript = clock;
  let shift = 0;
  async function onEveryPage(source: string): Promise<string> {
    return (await site.send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier;
  }

  const until = async (expression: string, what: string, ms = 20_000) => {
    for (const stopAt = Date.now() + ms; Date.now() < stopAt; await settle(50)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
    throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.hash + ' ' + document.body.innerText.slice(0, 300).replace(/\\s+/g, ' ')").catch(() => "?")}`);
  };
  const quiet = () => until("window.__out === 0", "the requests to land");
  const advance = async (ms: number) => {
    await quiet();
    shift += ms;
    await site.evaluate(`window.__advance(${ms})`);
  };
  const setShift = async (ms: number) => {
    shift = ms;
    await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: shiftScript });
    shiftScript = await onEveryPage(`window.__shift = ${ms};`);
  };
  const screen = () => site.evaluate<string>("document.body.innerText");
  const says = (words: string) => `document.body.innerText.includes(${js(words)})`;
  const SHEET = ".setlist-guest-sheet";
  const inSheet = (words: string) => `(document.querySelector(${js(SHEET)})?.innerText ?? "").includes(${js(words)})`;
  const button = (label: string) => `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${js(label)} && !b.disabled)`;
  const press = async (label: string) => {
    await until(`!!${button(label)}`, `a ${label} button`);
    await site.evaluate(`${button(label)}.click()`);
  };
  const typeName = async (name: string) => {
    await until(`!!document.querySelector(${js(`${SHEET} input`)})`, "the name field");
    await site.evaluate(`document.querySelector(${js(`${SHEET} input`)}).focus()`);
    await site.send("Input.insertText", { text: name });
  };
  const song = (title: string) => `document.querySelector(".sheet-name")?.textContent === ${js(title)}`;
  const inLive = (gigId: string, title = SONGS[0]) => `location.hash.startsWith(${js(`#/gig/${bandId}/${gigId}/`)}) && ${song(title)} && !!document.querySelector(".live-exit")`;
  const size = async (width: number, motion = "no-preference") => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 1100 });
    await site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion }] });
  };
  const signal = (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: !on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const block = (urls: string[]) => site.send("Network.setBlockedURLs", { urls });

  /** What this phone holds of the band: pass records, packs, and its own songs. */
  const kept = () =>
    site.evaluate<{ passes: Json[]; packs: number; songs: string; guestId: string | null }>(`(async () => {
      const record = JSON.parse(localStorage.getItem("leadSheetsGuest") ?? "null");
      let packs = 0;
      if ((await indexedDB.databases()).some((db) => db.name === "mls-phone")) {
        const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
        if (db.objectStoreNames.contains("gigPacks")) packs = await new Promise((done, fail) => { const r = db.transaction("gigPacks").objectStore("gigPacks").count(); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
        db.close();
      }
      const songs = Object.keys(localStorage).filter((key) => /song|librar|setlist/i.test(key)).sort().map((key) => key + "=" + localStorage.getItem(key)).join("\\n");
      return { passes: record?.passes ?? [], packs, songs, guestId: record?.guestId ?? null };
    })()`);
  /** The charts this phone holds, by the key each is kept under, and a way to put one there with no app code running on it. */
  const packRows = () =>
    site.evaluate<Record<string, Json>>(`(async () => {
      const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      const store = db.transaction("gigPacks").objectStore("gigPacks");
      const all = (ask) => new Promise((done, fail) => { ask.onsuccess = () => done(ask.result); ask.onerror = () => fail(ask.error); });
      const [keys, packs] = await Promise.all([all(store.getAllKeys()), all(store.getAll())]);
      db.close();
      return Object.fromEntries(keys.map((key, i) => [key, packs[i]]));
    })()`);
  const putPack = (key: string, pack: Json) =>
    site.evaluate(`(async () => {
      const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      const writing = db.transaction("gigPacks", "readwrite");
      writing.objectStore("gigPacks").put(${js(pack)}, ${js(key)});
      await new Promise((done, fail) => { writing.oncomplete = done; writing.onabort = () => fail(writing.error); });
      db.close();
    })()`);
  const cleanSoon = async (what: string) => {
    for (const stopAt = Date.now() + 10_000; Date.now() < stopAt; await settle(50)) {
      const now = await kept();
      if (now.passes.length === 0 && now.packs === 0) return now;
    }
    assert.fail(`${what}: the phone still holds ${js((({ passes, packs }) => ({ passes, packs }))(await kept()))}`);
  };

  /** A phone nobody has used, with `who`'s session on it if given. */
  const fresh = async (who?: Phone & { userId: string }) => {
    await site.send("Page.navigate", { url: "about:blank" });
    await signal(true);
    await block([]);
    await site.send("Network.setExtraHTTPHeaders", { headers: {} });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
    await setShift(0);
    await size(390);
    if (who) await signInAs(who);
  };
  /** Puts `who`'s session on the phone as it is, with whatever it already holds. */
  const signInAs = async (who: Phone & { userId: string }) => {
    const [name, ...value] = who.cookie.split("=");
    await site.send("Network.setCookie", { name, value: value.join("="), url: origin });
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await until(`document.readyState === "complete"`, "the app");
    await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)})`);
  };
  const go = (url: string) => site.send("Page.navigate", { url });
  /** Reads the phone's own clock to mid-set when the page reloads. */
  const reload = async () => {
    await setShift(shift);
    await site.evaluate("window.__old = true");
    await site.send("Page.reload");
    await until(`window.__old !== true && document.readyState === "complete"`, "the reload");
  };
  const joinAs = async (set: Set, name: string, gigId: string) => {
    await fresh();
    await go(set.link);
    await typeName(name);
    await press("Join");
    await until(inLive(gigId), `${name} in Live`);
  };
  const noSales = async () => {
    const found = NEVER.exec(`${await screen()}\n${await site.evaluate<string>("window.__read")}`);
    assert.equal(found?.[0], undefined, "no approval, full-set, lineup or account words");
  };
  /** Nothing wider than the screen, and every control in `scope` at least 44 px each way. */
  const fits = async (scope: string, what: string) => {
    const found = await site.evaluate<{ wide: number; small: string[] }>(`(() => {
      const small = [...document.querySelectorAll(${js(scope)})].flatMap((box) => [...box.querySelectorAll("button, input, a")]).map((el) => [el, el.getBoundingClientRect()])
        .filter(([, r]) => r.width > 0 && (r.width < 43.5 || r.height < 43.5)).map(([el, r]) => (el.textContent.trim() || el.tagName) + " " + Math.round(r.width) + "x" + Math.round(r.height));
      return { wide: document.documentElement.scrollWidth - innerWidth, small };
    })()`);
    assert.ok(found.wide <= 0, `${what}: nothing runs off the side (${found.wide} px)`);
    assert.deepEqual(found.small, [], `${what}: every target is 44 px`);
  };
  const SIZES = [360, 390, 768, 1024, 1280].flatMap((width) => ["light", "dark"].map((theme) => ({ width, theme })));
  const everySize = async (screenName: string, scope: string) => {
    for (const { width, theme } of SIZES) {
      await size(width, "reduce");
      // The app has its own theme setting, Stage or Day, and does not follow the phone's.
      await site.evaluate(`document.documentElement.dataset.theme = ${js(theme === "light" ? "day" : "stage")}`);
      assert.equal(await site.evaluate("getComputedStyle(document.documentElement).colorScheme"), theme, `${screenName} is ${theme}`);
      await site.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
      await fits(scope, `${screenName} at ${width} ${theme}`);
      if (SHOTS) await app.shot(join(SHOTS, `${screenName}-${width}-${theme}.png`));
    }
    await size(390);
    await site.evaluate(`document.documentElement.dataset.theme = "stage"`);
  };

  await check("P1 a signed-out phone scans the code while the band is Live, types a name and is on the leader's song", async () => {
    const set = await makeSet("Friday set");
    const { gigId, sock } = await goLive(set);
    tap(sock, { kind: "goTo", key: songIds[1] });
    await sock.caughtUp();
    await fresh();
    await go(set.link);
    await until(inSheet(WORDS.note), "the name sheet");
    assert.ok(await site.evaluate(inSheet(`Friday set · ${BAND}`)), "the sheet is titled with the setlist and the band");
    assert.ok(await site.evaluate(inSheet(WORDS.signIn)), "a member has a way to sign in");
    await everySize("sheet", SHEET);
    const name = "<b>Wren</b> & Co";
    await typeName(name);
    await press("Join");
    await until(inLive(gigId, SONGS[1]), "Live on the leader's song");
    assert.equal(await site.evaluate("window.__signInSeen"), false, "no sign-in screen ever showed");
    assert.equal(await site.evaluate(`!!document.querySelector(".gig-question")`), false, "no click question");
    assert.equal(await site.evaluate(`localStorage.getItem("leadSheetsPendingInvite")`), null, "the code is not kept once joined");
    assert.deepEqual((await guests(gigId)).map((guest) => guest.name), [name], "the band sees the name as typed");
    await noSales();
    await everySize("live", ".gig-strip");
    await end(gigId);
    await until(says(WORDS.over), "the end");
    await everySize("over", ".guest-home");
  });

  await check("P2 before the start the phone waits, looks only while in view, and is in when the leader goes Live", async () => {
    const set = await makeSet("Late set");
    await fresh();
    await go(set.link);
    await typeName("Wren");
    await press("Join");
    await until(inSheet(WORDS.waiting), "the waiting words");
    await everySize("waiting", SHEET);
    const looks = () => site.evaluate<number>(`window.__asked.filter((path) => path === "/api/guest/setlist/open").length`);
    await quiet();
    const before = await looks();
    await advance(LOOK_EVERY);
    await until(`window.__asked.filter((path) => path === "/api/guest/setlist/open").length === ${before + 1}`, "one look after 15 seconds");
    const show = (state: string) => site.evaluate(`Object.defineProperty(document, "visibilityState", { configurable: true, get: () => ${js(state)} }); document.dispatchEvent(new Event("visibilitychange"))`);
    await quiet();
    await show("hidden");
    await advance(4 * LOOK_EVERY);
    await quiet();
    assert.equal(await looks(), before + 1, "a hidden page asks nothing");
    await show("visible");
    await until(`window.__asked.filter((path) => path === "/api/guest/setlist/open").length === ${before + 2}`, "a look as the page comes back");
    await advance(2 * HOUR);
    await until(inSheet(WORDS.late), "the words after 2 hours");
    await quiet();
    const stopped = await looks();
    await advance(4 * LOOK_EVERY);
    await quiet();
    assert.equal(await looks(), stopped, "after 2 hours it stops asking");
    await press("Check now");
    await until(inSheet(WORDS.waiting), "waiting again after Check now");
    const { gigId } = await goLive(set);
    await advance(LOOK_EVERY);
    await until(inLive(gigId), "Live within one look, with no tap");
    await noSales();
    await end(gigId);
  });

  await check("P3 the leader ends the set and the phone says so and holds nothing of the band", async () => {
    const set = await makeSet("Short set");
    const { gigId } = await goLive(set);
    await fresh();
    await go(set.link);
    await typeName("Wren");
    const before = (await kept()).songs;
    await press("Join");
    await until(inLive(gigId), "Live");
    const during = await kept();
    assert.deepEqual([during.passes.length, during.packs], [1, 1], "the pass and the charts are on the phone during the set");
    await end(gigId);
    await until(says(WORDS.over), "the set is over");
    assert.equal(await site.evaluate("location.hash"), "#/songs", "off the stage, and not on the gig page");
    const after = await cleanSoon("after the set");
    assert.equal(after.songs, before, "My Songs is as it was");
    assert.equal(await site.evaluate(`!!document.querySelector(".sheet")`), false, "no chart on screen");
    await noSales();
  });

  await check("P3c a set that ends while the phone is on its way in says so, and the phone is not left on a chart", async () => {
    const set = await makeSet("Late set");
    const { gigId } = await goLive(set);
    await fresh();
    await go(set.link);
    await typeName("Wren");
    await quiet();
    // The phone has the charts, and the set is over before it reaches the room.
    await site.evaluate(`(() => { const send = window.fetch; window.fetch = async (input, init) => { const reply = await send(input, init); if (String(input).includes("/gig/pack")) await new Promise((go) => { window.__letGo = go; }); return reply; }; })()`);
    await press("Join");
    await until("!!window.__letGo", "the charts on their way");
    await end(gigId);
    await site.evaluate("window.__letGo()");
    await until(says(WORDS.over), "the set is over");
    await cleanSoon("after a set that ended on the way in");
  });

  await check("P3b after 6 hours the phone is clean, with a signal or without one", async () => {
    for (const online of [true, false]) {
      const set = await makeSet(`Long set ${online}`);
      const { gigId } = await goLive(set);
      await joinAs(set, "Wren", gigId);
      const pass = (await kept()).passes[0];
      const left = pass.expiresAt - Date.now();
      assert.ok(left <= 6 * HOUR && left > 6 * HOUR - 60 * SECOND, `the pass ends 6 hours on (${left})`);
      await advance(5 * HOUR + 30 * 60 * SECOND);
      await quiet();
      assert.ok(await site.evaluate(inLive(gigId)), "still in Live half an hour before the end");
      await noSales();
      await quiet();
      await signal(online);
      await advance(HOUR);
      await until(says(WORDS.over), `the set is over at 6 hours (online ${online})`);
      await cleanSoon("after 6 hours");
      await signal(true);
      await end(gigId);
    }
  });

  await check("P4 the guest follows the song and the key, and changes nobody's Live but their own screen", async () => {
    const set = await makeSet("Key set");
    const { gigId, sock } = await goLive(set);
    await joinAs(set, "Wren", gigId);
    const keyShown = `document.querySelector(".gig-key-line")?.textContent`;
    await until(`(${keyShown} ?? "").startsWith("G")`, "the written key");
    tap(sock, { kind: "key", song: songIds[0], semitones: 2 });
    await until(`(${keyShown} ?? "").startsWith("A")`, "the leader's new key");
    tap(sock, { kind: "goTo", key: songIds[2] });
    await until(inLive(gigId, SONGS[2]), "the leader's next song");
    await until(`document.querySelector(".gig-strip")?.dataset.strip === "synced"`, "in time with the band");
    const found = await site.evaluate<Json>(`({
      exit: document.querySelector(".live-exit").textContent,
      menu: !!document.querySelector("[data-stage=more]"),
      keyButtons: [...document.querySelectorAll(".gig-key-row button, .controls button")].map((b) => (b.getAttribute("aria-label") ?? b.textContent).trim()).filter((words) => /key|transpose/i.test(words)),
      band: [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((href) => href.startsWith("#/band")),
      take: /take the lead|ask to lead/i.test(document.body.innerText),
      click: document.querySelector("[data-stage=metronome], .gig-key-row [aria-pressed]")?.getAttribute("aria-pressed") ?? null,
    })`);
    assert.deepEqual(found, { exit: "Leave", menu: false, keyButtons: [], band: [], take: false, click: "false" }, `no End, no menu, no key control, no way to the band page, and the click is off (${js(found)})`);
    const heard = sock.heard.length;
    await site.evaluate(`document.querySelector(".gig-key-row [aria-pressed]").click()`);
    await until(`document.querySelector(".gig-key-row [aria-pressed]")?.getAttribute("aria-pressed") === "true"`, "the guest's own click on");
    const tempo = `document.querySelector(".gig-key-row .metronome-bpm")`;
    if (await site.evaluate<boolean>(`!!${tempo}`)) {
      await site.evaluate(`${tempo}.click()`);
      await until(`!!document.querySelector("[aria-label='Faster metronome']")`, "the tempo sheet");
      await site.evaluate(`document.querySelector("[aria-label='Faster metronome']").click()`);
      await site.evaluate(`document.querySelector(".metronome-sheet [aria-label=Close]").click()`);
    }
    const grow = `[...document.querySelectorAll(".shell-header button")].find((b) => /bigger|larger|increase/i.test(b.getAttribute("aria-label") ?? ""))`;
    const before = await site.evaluate<string>(`document.querySelector(".sheet").style.fontSize`);
    await site.evaluate(`${grow}.click()`);
    await until(`document.querySelector(".sheet").style.fontSize !== ${js(before)}`, "bigger text on this phone");
    await sock.caughtUp();
    assert.deepEqual(sock.heard.slice(heard).filter((message) => message.kind === "gig-state"), [], "and the band's Live did not change");
    await reload();
    await until(inLive(gigId, SONGS[2]), "back in Live");
    await until(`document.querySelector(".gig-key-row [aria-pressed]")?.getAttribute("aria-pressed") === "true"`, "the click as the guest left it");
    await end(gigId);
  });

  await check("P5 a guest the band removes reads so and holds nothing, and Leave cleans the phone too", async () => {
    const set = await makeSet("Door set");
    const { gigId } = await goLive(set);
    await joinAs(set, "Wren", gigId);
    const [row] = await guests(gigId);
    ok(await gigCall("guests/remove", gigId, { passId: row.passId }), "Terry removes Wren");
    await until(says(WORDS.removed), "the removed words");
    await cleanSoon("after Remove");
    await noSales();
    await go(`${set.link}?again`);
    await typeName("Wren");
    await press("Join");
    await until(inSheet(WORDS.removed), "the same words on a second scan");

    await joinAs(set, "Robin", gigId);
    await site.evaluate(`document.querySelector(".live-exit").click()`);
    await until(`!!document.querySelector("[data-exit=go]")`, "the Leave question");
    await site.evaluate(`document.querySelector("[data-exit=go]").click()`);
    await until(says("You left the set."), "the words after Leave");
    await cleanSoon("after Leave");
    assert.equal(await site.evaluate("location.hash"), "#/songs", "and not on the gig page");
    await end(gigId);
  });

  await check("P6 a reset code, a bad code, too many joins and no signal each say why and offer a way on", async () => {
    const set = await makeSet("Reset set");
    const { gigId } = await goLive(set);
    await fresh();
    await go(set.link);
    await typeName("Wren");
    ok(await terry.call("/api/bands/setlist-code/reset", { bandId, setlistId: set.setlistId }), "Terry resets the code");
    await press("Join");
    await until(inSheet(WORDS.reset), "the reset words");
    await end(gigId);

    const good = await makeSet("Good set");
    const live = await goLive(good);
    await fresh();
    await go(`${origin}/?open=setlists&code=${good.code.slice(0, -4)}AAAA`);
    await until(inSheet(WORDS.bad), "the bad code words");
    await press("✕");
    await until(`!document.querySelector(${js(SHEET)})`, "the sheet closes");

    const ip = { "cf-connecting-ip": "203.0.113.77" };
    for (let done = 0; done < 120; done += 20) await Promise.all(Array.from({ length: 20 }, () => new Phone(started.base).call("/api/guest/setlist/join", { code: good.code, name: "Crowd", claimKey: randomBytes(16).toString("base64url") }, { origin, ...ip })));
    await fresh();
    await site.send("Network.setExtraHTTPHeaders", { headers: ip });
    await go(good.link);
    await typeName("Wren");
    await press("Join");
    await until(inSheet(WORDS.many), "the too-many words");
    await noSales();
    await site.send("Network.setExtraHTTPHeaders", { headers: {} });
    await press("Try again");
    await until(inLive(live.gigId), "in once the Wi-Fi is quiet");
    await end(live.gigId);
  });

  await check("P6b a join whose answer is lost is the same guest on the retry, with a swept cookie too", async () => {
    for (const swept of [false, true]) {
      const set = await makeSet(`Patchy set ${swept}`);
      const { gigId } = await goLive(set);
      await fresh();
      if (swept) await site.send("Network.setCookie", { name: "mls_guest", value: `guest_${"A".repeat(22)}.${"B".repeat(43)}`, url: origin });
      await go(set.link);
      await typeName("Wren");
      await quiet();
      // The join reaches the Worker and its answer never reaches the phone.
      await site.evaluate(`(() => { const send = window.fetch; window.__lost = 0; window.fetch = async (input, init) => { const reply = await send(input, init); if (String(input).includes("/setlist/join") && window.__lost === 0) { window.__lost += 1; throw new TypeError("Failed to fetch"); } return reply; }; })()`);
      await press("Join");
      await until(inSheet(WORDS.offline), "the offline words");
      await site.send("Network.clearBrowserCookies");
      await signal(false);
      await press("Try again");
      await quiet();
      await until(inSheet(WORDS.offline), "still no signal");
      await signal(true);
      await press("Try again");
      await until(inLive(gigId), "Live on the retry, with no typing");
      assert.deepEqual((await guests(gigId)).map((guest) => guest.name), ["Wren"], `one guest (cookie swept first: ${swept})`);
      await end(gigId);
    }
  });

  await check("P7 a player with an account joins under their name, a member opens the setlist, and a signed-out member can sign in", async () => {
    const set = await makeSet("Account set");
    const { gigId } = await goLive(set);
    await fresh(dana);
    await go(set.link);
    await until(inSheet("Join as Dana Reed"), "Join as Dana Reed");
    assert.equal(await site.evaluate(`!!document.querySelector(${js(`${SHEET} input`)})`), false, "no name field");
    await press("Join as Dana Reed");
    await until(inLive(gigId), "Dana in Live");
    assert.deepEqual((await guests(gigId)).map((guest) => guest.name), ["Dana Reed"], "under her account's name");
    await until(`(document.querySelector(".gig-strip-words")?.textContent ?? "").includes("Terry")`, "who leads");
    assert.deepEqual(await site.evaluate(`[document.querySelector(".live-exit").textContent, !!document.querySelector("[data-stage=more]"), !!document.querySelector(".gig-question")]`), ["Leave", false, false], "the same screen as any guest");
    await reload();
    await until(inLive(gigId), "Dana back in Live after a reload");
    await end(gigId);
    await until(says(WORDS.over), "the set is over for Dana");
    assert.equal((await kept()).packs, 0, "no charts kept");
    await press("Done");
    await until(`!${says(WORDS.over)} && !!document.querySelector(".shell-header")`, "Dana's own songs");
    assert.deepEqual(ok(await dana.call("/api/bands"), "Dana's bands").bands, [], "no band added");

    await fresh(terry);
    await go(set.link);
    await until(`location.hash.includes(${js(set.setlistId)}) && ${says("Account set")}`, "the setlist for its member");

    await fresh();
    await go(set.link);
    await press(WORDS.signIn);
    const SIGN_IN = `document.querySelector(".account-sheet[data-step]")`;
    await until(`!!${SIGN_IN}?.querySelector(".account-close")`, "a sign-in that can be closed");
    await site.evaluate(`${SIGN_IN}.querySelector(".account-close").click()`);
    await until(inSheet(WORDS.note), "back on the name sheet");
    await press(WORDS.signIn);
    await until(`!!${SIGN_IN}`, "the sign-in");
    const [name, ...value] = terry.cookie.split("=");
    await site.send("Network.setCookie", { name, value: value.join("="), url: origin });
    await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(terry.userId)})`);
    await reload();
    await until(`location.hash.includes(${js(set.setlistId)})`, "the setlist once signed in");
  });

  await check("P8 a reload mid-set is back in Live, and a reload while waiting is back on the sheet", async () => {
    const set = await makeSet("Reload set");
    await fresh();
    await go(set.link);
    await typeName("Wren");
    await press("Join");
    await until(inSheet(WORDS.waiting), "waiting");
    await reload();
    await until(inSheet(WORDS.note), "the sheet again");
    await typeName("Wren");
    await press("Join");
    await until(inSheet(WORDS.waiting), "waiting again");
    const { gigId } = await goLive(set);
    await press("Check now");
    await until(inLive(gigId), "Live");
    await reload();
    await until(inLive(gigId), "Live again with no tap");
    assert.equal(await site.evaluate("window.__signInSeen"), false, "and no sign-in screen");
    await go(`${origin}/?fresh#/songs`);
    await until(inLive(gigId), "Live again from the app's own address");
    await quiet();
    await signal(false);
    await end(gigId);
    await site.send("Page.navigate", { url: "about:blank" });
    await signal(true);
    await go(`${origin}/?later#/songs`);
    await until(says(WORDS.over), "a phone opened after the end says so");
    await cleanSoon("opened after the end");
  });

  /** The page's own sign-in screen, which a guest whose set ended never gets. */
  const WALL = `!!document.querySelector(".account-sheet[data-step]")`;
  const close = () => site.send("Page.navigate", { url: "about:blank" });
  const noWall = async (when: string) => assert.equal(await site.evaluate("window.__signInSeen"), false, `no sign-in screen ${when}`);

  await check("P8b a set whose end the phone heard just before it closed still says so at every later open, until Done", async () => {
    const set = await makeSet("Closing set");
    const { gigId } = await goLive(set);
    await joinAs(set, "Wren", gigId);
    await end(gigId);
    // The order P8 meets only by chance: the open page takes the pass off the phone, then goes.
    await until(says(WORDS.over), "the end, heard by the open page");
    await cleanSoon("the end was heard");
    for (const address of ["?later#/songs", "?again#/songs", `?gig#/gig/${bandId}/${gigId}/0`]) {
      await close();
      await go(`${origin}/${address}`);
      await until(says(WORDS.over), `the set is over at ${address}`);
      await noWall(`at ${address}`);
    }
    await everySize("over", ".guest-home");
    await noSales();
    await press("Done");
    await until(WALL, "the sign-in screen once the guest is done");
    await close();
    await go(`${origin}/?done#/songs`);
    await until(WALL, "and the message does not come back");
    assert.equal(await site.evaluate(says(WORDS.over)), false, "no old set after Done");

    const next = await makeSet("Encore set");
    const { gigId: nextId } = await goLive(next);
    await joinAs(next, "Wren", nextId);
    await end(nextId);
    await until(says(WORDS.over), "the encore's end");
    const third = await goLive(next);
    await close();
    await go(next.link);
    await typeName("Wren");
    await press("Join");
    await until(inLive(third.gigId), "a guest whose last set ended is in the next one");
    await reload();
    await until(inLive(third.gigId), "and back in Live after a reload");
    await noWall("on the way back to Live");
    await end(third.gigId);
  });

  await check("P8f a phone that kept the set-over message but not its pass opens with the message and no charts", async () => {
    const set = await makeSet("Cut-off set");
    const { gigId } = await goLive(set);
    await joinAs(set, "Wren", gigId);
    const [[key, pack]] = Object.entries(await packRows());
    assert.ok(pack.expiresAt > Date.now() + HOUR, "the charts' own end is hours off, so it is not what takes them");
    await end(gigId);
    await until(says(WORDS.over), "the end, heard by the open page");
    await cleanSoon("the end was heard");
    await quiet();
    // What a page leaves when it closes after the pass goes and before the charts do.
    await putPack(key, pack);
    assert.equal(await site.evaluate(`JSON.parse(localStorage.getItem("leadSheetsGuest")).setOver`), true, "the message is saved");
    const left = await kept();
    assert.deepEqual([left.passes.length, left.packs], [0, 1], "no pass and one set of charts to start from");
    await close();
    await go(`${origin}/?orphan#/songs`);
    await until(says(WORDS.over), "the set is over");
    await noWall("with charts left behind");
    assert.equal((await kept()).packs, 0, "no charts are on the phone once the message shows");
  });

  await check("P8g the owner's and a member's own charts, with no guest pass, survive an open", async () => {
    const mo = await passwordPlayer(started.base, origin, "Mo Keys", `mo${suffix}`);
    ok(await mo.call("/api/bands/join", { code: ok(await terry.call("/api/codes", { kind: "band", bandId }), "the band's invite").code }), "Mo joins the band");
    const set = await makeSet("Members set");
    const gigId = newId("gig");
    ok(await gigCall("plan", gigId, { setlistId: set.setlistId, name: "Members night", date: new Date().toISOString().slice(0, 10), lineup: [terry.userId, mo.userId], leader: terry.userId }), "Terry plans a night with Mo");
    for (const who of [terry, mo]) {
      await fresh(who);
      await go(`${origin}/?mine#/band/${bandId}`);
      // The band's page downloads a lineup player's charts by itself.
      for (const stopAt = Date.now() + 20_000; Date.now() < stopAt && (await kept()).packs === 0; ) await settle(50);
      await quiet();
      const [[key, pack]] = Object.entries(await packRows());
      assert.equal(pack.expiresAt, null, `${who.name}'s charts have no end`);
      const older = { ...pack };
      delete older.expiresAt;
      await putPack(`${key}-older`, { ...older, gig: { ...pack.gig, gigId: `${gigId}-older` } });
      const before = await packRows();
      assert.equal(Object.keys(before).length, 2, "tonight's charts, and some an older build kept with no end named");
      // With no server to ask, nothing can put back charts that an open took.
      await close();
      await block(["*/api/*"]);
      for (const mark of ["signed in", "with no sign-in mark"]) {
        await go(`${origin}/?${mark.length}#/songs`);
        await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount > 0`, `the app, ${mark}`);
        assert.deepEqual(await packRows(), before, `${who.name}'s charts, ${mark}`);
        await site.evaluate(`localStorage.removeItem("leadSheetsSignedIn")`);
        await close();
      }
    }
  });

  await check("P8h an open takes only the charts no pass covers, and leaves an account's guest charts to the server", async () => {
    const set = await makeSet("Two sets");
    const { gigId } = await goLive(set);
    await joinAs(set, "Wren", gigId);
    await quiet();
    const held = await packRows();
    const [[key, pack]] = Object.entries(held);
    await putPack(`${key}-gone`, { ...pack, gig: { ...pack.gig, gigId: `${gigId}-gone` } });
    await putPack(`band_other/${gigId}`, { ...pack, gig: { ...pack.gig, bandId: "band_other" } });
    await close();
    await block(["*/api/*"]);
    await go(`${origin}/?held#/songs`);
    await until(says("No signal. Trying again"), "a guest still in the set, with no server");
    assert.deepEqual(await packRows(), held, "the charts the pass covers stay, the others go");
    // The Worker keeps an account's guest pass, so this phone has no record of it to match.
    await site.evaluate(`localStorage.removeItem("leadSheetsGuest"); localStorage.setItem("leadSheetsSignedIn", ${js(dana.userId)})`);
    await close();
    await go(`${origin}/?account#/songs`);
    await until(`!!document.querySelector(".shell-header")`, "Dana's own app");
    assert.deepEqual(await packRows(), held, "an account's guest charts stay");
    await block([]);
    await end(gigId);
  });

  await check("P8e an account that signs in on the phone ends the old set's message for good", async () => {
    const set = await makeSet("Shared set");
    const { gigId } = await goLive(set);
    await joinAs(set, "Wren", gigId);
    await end(gigId);
    await until(says(WORDS.over), "the end");
    await cleanSoon("the end was heard");
    await signInAs(dana);
    await go(`${origin}/?dana#/songs`);
    await until(`window.__asked.includes("/api/me") && window.__out === 0 && !!document.querySelector(".shell-header")`, "Dana's own app");
    assert.equal(await site.evaluate(says(WORDS.over)), false, "Dana reads nothing of the guest's set");
    await site.send("Network.clearBrowserCookies");
    await site.evaluate(`localStorage.removeItem("leadSheetsSignedIn")`);
    await go(`${origin}/?nobody#/songs`);
    await until(WALL, "the sign-in screen once Dana is off the phone");
    assert.equal(await site.evaluate(says(WORDS.over)), false, "and the guest's set is not back");
  });

  /** Holds the server's word on a set back from every page opened after this. */
  const holdAnswer = () => onEveryPage(`(() => { const send = window.fetch; window.fetch = async (input, init) => { const reply = await send(input, init); if (String(input).includes("/gig/open")) await new Promise((go) => { window.__letAnswer = go; }); return reply; }; })()`);

  await check("P8c a phone opened after the end waits for a slow answer with no sign-in screen, then says the set is over", async () => {
    const set = await makeSet("Slow set");
    const { gigId } = await goLive(set);
    await joinAs(set, "Wren", gigId);
    await close();
    // `close` comes back while the old page still runs. Left open, it hears the end itself, which is P8i's case and leaves nothing to ask.
    await until(`location.href === "about:blank"`, "the closed page gone");
    await end(gigId);
    const slow = await holdAnswer();
    try {
      await go(`${origin}/?slow#/songs`);
      await until("!!window.__letAnswer", "the server's word on the set, held");
      // Past the app's own 4 second limit on this ask, the phone still has no answer and must not fall back to sign-in.
      await settle(5_000);
      await noWall("while the answer is out");
      assert.equal((await kept()).passes.length, 1, "the pass stays until the server has spoken");
    } finally {
      await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: slow });
    }
    await reload();
    await until(says(WORDS.over), "the set is over once the answer lands");
    await noWall("once the answer lands");
    await cleanSoon("a slow end");
    await reload();
    await until(says(WORDS.over), "the same words at the next open");
    await noWall("at the next open");
  });

  await check("P8i a phone whose closing page heard the end says the set is over at the next open with no word from the server", async () => {
    const set = await makeSet("Heard set");
    const { gigId } = await goLive(set);
    await joinAs(set, "Wren", gigId);
    await end(gigId);
    await until(says(WORDS.over), "the end, heard by the open page");
    await cleanSoon("the end was heard");
    await close();
    const slow = await holdAnswer();
    try {
      await go(`${origin}/?heard#/songs`);
      await until(says(WORDS.over), "the set is over with the server's word held");
      await noWall("with the server's word held");
      assert.equal(await site.evaluate("window.__asked.includes('/api/bands/gig/open')"), false, "the phone has no pass left to ask about");
    } finally {
      await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: slow });
    }
  });

  await check("P8d after the end a new guest's scan opens the name sheet, and a visitor with no pass gets the sign-in screen", async () => {
    const set = await makeSet("Past set");
    const { gigId } = await goLive(set);
    await end(gigId);
    await fresh();
    await go(set.link);
    await until(inSheet(WORDS.note), "the name sheet");
    await noWall("for a new guest's scan");
    await typeName("Wren");
    await press("Join");
    await until(inSheet(WORDS.waiting), "the wait for the band's next start");
    await noWall("while a new guest waits");
    await fresh();
    await go(`${origin}/#/songs`);
    await until(WALL, "the sign-in screen for a visitor with no pass");
    assert.equal(await site.evaluate(says(WORDS.over)), false, "who reads nothing of a set");
  });

  await check("P9 a code link with something added still opens the same sheet", async () => {
    const set = await makeSet("Link set");
    const seed = Number(process.env.SETLIST_PHONE_SEED ?? randomBytes(4).readUInt32LE());
    let at = seed;
    const random = () => {
      at = (at + 0x6d2b79f5) | 0;
      let t = Math.imul(at ^ (at >>> 15), 1 | at);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    const noise = () => Array.from({ length: 1 + Math.floor(random() * 12) }, () => pick([..."abcXYZ019-_.~%&="])).join("").replaceAll("%", "%25");
    const extra = () => pick([() => "", () => `?${noise()}`, () => `#${noise()}`, () => `?utm_source=${noise()}&open=bands&code=${noise()}`, () => `?${noise()}#/songs`, () => `#/${noise()}`])();
    const wrong = await failedLinks(LINKS);
    assert.equal(wrong.length, 0, `${wrong.length} of ${LINKS} links fail, seed ${seed} (SETLIST_PHONE_SEED=${seed}): ${wrong.slice(0, 3).join(", ")}`);
    async function failedLinks(count: number) {
      const bad: string[] = [];
      for (let done = 0; done < count; done += 20) {
        await Promise.all(
          Array.from({ length: 20 }, () => extra()).map(async (tail) => {
            const pasted = `${pick(["", " ", "\n", "Join us: "])}${set.link}${pick(["", "/", "/?x=1", "/#x"])}${tail.startsWith("?") ? "" : tail}${pick(["", " ", "\n"])}`;
            if (codeInText(pasted) !== set.code) bad.push(`pasted ${js(pasted)}`);
            const reply = await fetch(new URL(`/c/${set.code}${tail}`, started.base), { redirect: "manual" });
            if (reply.status !== 302 || reply.headers.get("location") !== `${origin}/?open=setlists&code=${set.code}`) bad.push(`landing ${js(tail)} (${reply.status})`);
          }),
        );
      }
      return bad;
    }
    for (const tail of ["?utm_source=poster", "#set", "?a=1#/songs", "#/bands"]) {
      await fresh();
      await go(`${set.link}${tail}`);
      await until(inSheet(`Link set · ${BAND}`), `the sheet from ${tail}`);
      assert.equal(await site.evaluate("window.__signInSeen"), false, `no sign-in from ${tail}`);
    }
  });

  await check("P9b a code link with a slash at the end opens the same sheet as the link without it", async () => {
    const set = await makeSet("Slash set");
    const landing = async (path: string) => {
      const reply = await fetch(new URL(path, started.base), { redirect: "manual" });
      return [reply.status, reply.headers.get("location")];
    };
    const plain = await landing(`/c/${set.code}`);
    assert.deepEqual(plain, [302, `${origin}/?open=setlists&code=${set.code}`], "the link as printed lands on the sheet");
    for (const tail of ["/", "/?utm_source=poster", "/#set"]) assert.deepEqual(await landing(`/c/${set.code}${tail}`), plain, `${tail} lands on the same sheet`);
    for (const path of [`/c/${set.code}//`, `/c/${set.code}/more`, "/c/", "/c//"]) assert.notEqual((await landing(path))[0], 302, `${path.replace(set.code, "<code>")} is not a code link`);
    const title = `document.querySelector(${js(`${SHEET} h2`)})?.textContent`;
    const shown: string[] = [];
    for (const tail of ["", "/", "/?utm_source=poster"]) {
      await fresh();
      await go(`${set.link}${tail}`);
      await until(inSheet(`Slash set · ${BAND}`), `the sheet from ${js(tail)}`);
      await until(`!!document.querySelector(${js(`${SHEET} input`)})`, `the name field from ${js(tail)}`);
      shown.push(await site.evaluate<string>(title));
      assert.equal(await site.evaluate("window.__signInSeen"), false, `no sign-in from ${js(tail)}`);
    }
    assert.deepEqual(shown, [shown[0], shown[0], shown[0]], "the same sheet each time");
  });

  await check("P10 a guest the admin invited for 7 days keeps the gig page and their week", async () => {
    const set = await makeSet("Week set");
    const day = new Date().toISOString().slice(0, 10);
    const gigId = newId("gig");
    ok(await terry.call("/api/bands/gig/plan", { bandId, gigId, setlistId: set.setlistId, name: "Week night", date: day, lineup: [terry.userId], leader: terry.userId }), "Terry plans a night");
    const made = ok(await terry.call("/api/bands/guests/create", { bandId, gigId, passId: newId("pass"), name: "Gus", canSeeChat: false, canSeeSetlists: false }), "Terry invites Gus");
    await fresh();
    await go(made.link);
    await press("Join as a guest");
    await until(`location.hash === ${js(`#/gig/${bandId}/${gigId}`)} && !!document.querySelector(".gig-view")`, "Gus on the gig page");
    const [pass] = (await kept()).passes;
    assert.ok(pass.expiresAt - Date.now() > 6 * 24 * HOUR && !pass.walkIn, "with his week");
    await go(`${origin}/?home#/songs`);
    await until(says("Week night"), "and his pass on the guest home");
  });

  assert.deepEqual(await site.evaluate("window.__errors"), [], "no script errors on the last page");
} catch (error) {
  failed += 1;
  console.log(`FAIL the check could finish: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  for (const sock of sockets) sock.ws.close();
  await site.close();
  await started.worker.dispose();
}
if (only) console.log(`only ${only.join(", ")}: ${ran} cases ran, not the whole check`);
console.log(failed === 0 ? "check:setlist-guest-phone passed" : `check:setlist-guest-phone: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
