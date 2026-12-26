import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { appPage, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { HOLD_TIP_KEY, packKey } from "../src/data-kinds.ts";

/**
 * check:session-end — a session that ends under the player (any 401) keeps every song, draft and band copy on the
 * phone, never turns the app to Guest, and sends the player to sign-in once there is a signal (VET3 V3-5). After the
 * same account signs in, what changed meanwhile backs up; another account signing in hides the first one's songs and
 * clears the band data, as today. Sign out and Delete account are unchanged.
 *
 * The built app runs in headless Chrome/Edge (`CHROME`) against a page-side stand-in for the API (`window.__api`): it
 * answers 401 for the paths the case names dead, echoes backup rows per account, counts every request, and can take
 * the signal away (navigator.onLine follows `__api.net`, and Chrome's own offline mode works too). Songs, drafts and
 * settings are written with the app's own storage module, bundled, then seeded into the page; band songs and a gig pack
 * go into the phone's IndexedDB as the app keeps them. The "online quiet" case runs the page's timers of a second or
 * more on a fake clock, so 10 minutes pass in a moment.
 *
 * `node --experimental-strip-types scripts/check-session-end.ts [case words]` runs only matching cases.
 * SESSION_END_SHOTS=<dir> saves the sign-in screens.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const filter = process.argv.slice(2).join(" ");
const SHOTS = process.env.SESSION_END_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// The keys this check reads, written out so a renamed key fails it (src/account.tsx, src/backup.ts, src/phone-db.ts).
const KEYS = {
  mark: "leadSheetsSignedIn",
  ended: "leadSheetsSessionEnded",
  backup: "leadSheetsBackupV2",
  library: "leadSheetsLibraryV2",
  mode: "leadSheetsLibraryMode",
  phoneOwner: "leadSheetsPhoneOwner",
  songDraft: "leadSheetsSongDraft",
  editDraft: "leadSheetsEditDraft",
};

const NAMES = {
  backup: "backup 401",
  offline: "offline relaunch",
  same: "same account",
  other: "other account",
  every: "every 401",
  gig: "gig waits",
  signal: "signal drops",
  signOut: "sign out unchanged",
  quiet: "online quiet",
  screens: "screens",
  bare: "bare host",
} as const;
const wanted = (name: string) => filter === "" || name.includes(filter);

let failed = 0;
let ran = 0;
async function check(name: string, run: () => Promise<void>) {
  if (!wanted(name)) return;
  ran += 1;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
function expect(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(what);
}
const same = (got: unknown, want: unknown, what: string) => expect(js(got) === js(want), `${what}: got ${js(got)}, want ${js(want)}`);

const way = (id: string) => [{ kind: "password", id, createdAt: 1, lastUsedAt: null }];
const SAM = { userId: "u-sam", handle: "samrivera", displayName: "Sam Rivera", ways: way("w-sam") };
const ANN = { userId: "u-ann", handle: "annhorn", displayName: "Ann Horn", ways: way("w-ann") };

// ---- The phone's songs, written with the app's own storage module --------------------------------------------------

type Storage = typeof import("../src/storage.ts");

class FakeStorage {
  map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

const storage = await (async (): Promise<Storage> => {
  const bundle = await build({
    stdin: { contents: `export * from "./src/storage.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
})();

type Seeded = { values: Record<string, string>; one: number; two: number; setlist: number; drafts: string[] };

/** Sam's phone: two own songs and a setlist, a song draft and a kept edit, signed in, backing up, My Songs per account. */
function samsPhone(): Seeded {
  const store = new FakeStorage();
  Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
  const songs = storage.loadLibrary().songs;
  const { ref: _ref, id: _id, ...base } = songs[1];
  const one = storage.addOwnSong({ ...base, title: "Samtune One" });
  const two = storage.addOwnSong({ ...base, title: "Samtune Two" });
  expect(one !== null && two !== null, "Sam's songs were written");
  const setlist = storage.addOwnSetlist({ name: "Samset", songIds: [one, two], refs: [storage.localRef(one), storage.localRef(two)] });
  expect(setlist !== null, "Sam's setlist was written");
  expect(storage.saveSongDraft(SAM.userId, storage.localRef(one), { label: "Sam's draft" }), "Sam's song draft");
  expect(storage.writeRaw(storage.editDraftKey(SAM.userId, storage.localRef(one)), js({ label: "Sam's kept edit" })), "Sam's kept edit");
  store.setItem(KEYS.mark, SAM.userId);
  store.setItem(KEYS.backup, js({ account: SAM.userId, pulled: 0, synced: {}, at: null }));
  store.setItem(KEYS.mode, "account");
  const drafts = [...store.map.keys()].filter((key) => key.startsWith(`${KEYS.songDraft}.`) || key.startsWith(`${KEYS.editDraft}.`));
  expect(drafts.length === 2, `Sam's two drafts are on the phone (${js(drafts)})`);
  return { values: Object.fromEntries(store.map), one, two, setlist, drafts };
}

const PHONE = samsPhone();

const BAND = { bandId: "b-seeds", bandName: "The Seeds" };
const GIG = {
  gig: { gigId: "g-friday", ...{ bandId: BAND.bandId }, setlistId: "bs-set", name: "Friday", date: "2026-12-18", lineup: [SAM.userId], leader: SAM.userId, backup: null, route: "server", status: "planned" },
  songIds: ["bs-gig"],
  songs: [{ songId: "bs-gig", song: { chordpro: "{title: Gigtune Alpha}\n{artist: The Seeds}\n{key: G}\n\n[G]Stay on the [C]stage to[D]night" }, bandTiming: null }],
  scrollWithLeader: false,
  secret: null,
  packRev: 1,
  expiresAt: null,
};
const BAND_SONG = { ...BAND, songId: "bs-held", song: { chordpro: "{title: Bandtune Held}\n{key: C}\n\n[C]Held on the [G]phone" }, sharedAs: "copy", updatedAt: 1 };

// ---- The page-side API ----------------------------------------------------------------------------------------------

/** One request: method, path and status (-1: no answer, 0: not answered yet). */
type Request = { m: string; p: string; s: number };
type Api = {
  net: "ok" | "offline";
  /** Paths that answer 401 signed-out ("all": every path that needs a session). */
  dead: string[] | "all";
  who: string;
  rows: Record<string, Record<string, { value: string | null; rev: number; kind: string }>>;
  rev: number;
  sent: { who: string; key: string; value: string | null }[];
  log: Request[];
  loseDelete: boolean;
  loseMe: number;
  fake: boolean;
};
const INITIAL: Api = { net: "ok", dead: [], who: SAM.userId, rows: {}, rev: 0, sent: [], log: [], loseDelete: false, loseMe: 0, fake: false };

/** Installed before the app runs. Seeds the phone on a case's first load only, so a reload is a relaunch of the same phone. */
const pageMock = (caseId: string, seed: Record<string, string>, start: Partial<Api>) => `(() => {
  const CASE = ${js(caseId)};
  const ACCOUNTS = ${js({ [SAM.userId]: SAM, [ANN.userId]: ANN })};
  const KEPT = "__sessionEnd:" + CASE;
  try {
    if (localStorage.getItem("__sessionEndCase") !== CASE) {
      const tip = localStorage.getItem(${js(HOLD_TIP_KEY)});
      localStorage.clear();
      if (tip !== null) localStorage.setItem(${js(HOLD_TIP_KEY)}, tip);
      const seed = ${js(seed)};
      for (const key in seed) localStorage.setItem(key, seed[key]);
      localStorage.setItem("__sessionEndCase", CASE);
      sessionStorage.clear();
      indexedDB.deleteDatabase("mls-phone");
    }
  } catch {}
  const api = (window.__api = Object.assign(${js(INITIAL)}, ${js(start)}, JSON.parse(sessionStorage.getItem(KEPT) ?? "{}")));
  const save = () => sessionStorage.setItem(KEPT, JSON.stringify(api));
  save();
  window.__set = (patch) => { Object.assign(api, patch); save(); };
  const realOnLine = Object.getOwnPropertyDescriptor(Navigator.prototype, "onLine").get;
  Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get() { return api.net !== "offline" && realOnLine.call(this); } });
  window.__signal = (on) => { api.net = on ? "ok" : "offline"; save(); dispatchEvent(new Event(on ? "online" : "offline")); };
  const tick = window.setTimeout.bind(window);
  if (api.fake) {
    const realSet = setTimeout, realClear = clearTimeout, realEvery = setInterval, realClearEvery = clearInterval;
    let now = 0, next = 1;
    const timers = new Map();
    const later = (every) => (run, ms = 0, ...rest) => {
      if (ms < 1000) return (every ? realEvery : realSet)(run, ms, ...rest);
      const id = -(next++);
      timers.set(id, { at: now + ms, every: every ? ms : 0, run: () => (typeof run === "function" ? run(...rest) : undefined) });
      return id;
    };
    const cancel = (real) => (id) => (timers.has(id) ? timers.delete(id) : real(id));
    window.setTimeout = later(false); window.setInterval = later(true);
    window.clearTimeout = cancel(realClear); window.clearInterval = cancel(realClearEvery);
    window.__advance = async (ms) => {
      const end = now + ms;
      for (;;) {
        let pick = null;
        for (const entry of timers) if (entry[1].at <= end && (!pick || entry[1].at < pick[1].at)) pick = entry;
        if (!pick) break;
        const [id, timer] = pick;
        now = timer.at;
        if (timer.every) timer.at += timer.every; else timers.delete(id);
        try { timer.run(); } catch {}
        await new Promise((done) => realSet(done, 5));
      }
      now = end;
    };
  }
  const real = window.fetch.bind(window);
  const OPEN = ["/api/auth/config", "/api/auth/password/salt", "/api/auth/password/sign-in"];
  window.fetch = (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (!url.pathname.startsWith("/api/")) return real(input, init);
    const path = url.pathname;
    const entry = { m: (init.method ?? "GET").toUpperCase(), p: path, s: 0 };
    api.log.push(entry);
    // Answered on a later task, as a real network answers, so requests sent in the same event all go out first.
    const answer = (status, body) => new Promise((done) => tick(() => { entry.s = status; save(); done(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })); }, 0));
    const lost = () => new Promise((_, fail) => tick(() => { entry.s = -1; save(); fail(new TypeError("Failed to fetch")); }, 0));
    if (!navigator.onLine) return lost();
    if (path === "/api/me" && api.loseMe > 0) { api.loseMe -= 1; return lost(); }
    const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
    if (path === "/api/auth/config") return answer(200, { google: false, password: true });
    if (path === "/api/auth/password/salt") return answer(200, { salt: "AAAAAAAAAAAAAAAAAAAAAA" });
    if (path === "/api/auth/password/sign-in") {
      const who = body.handle === ${js(ANN.handle)} ? ${js(ANN.userId)} : ${js(SAM.userId)};
      api.who = who;
      api.dead = [];
      return answer(200, { account: ACCOUNTS[who] });
    }
    if (!OPEN.includes(path) && (api.dead === "all" || api.dead.some((dead) => path.startsWith(dead)))) return answer(401, { error: "signed-out" });
    if (path === "/api/me") return answer(200, { account: ACCOUNTS[api.who] });
    if (path === "/api/me/delete") {
      api.dead = "all";
      if (api.loseDelete) { api.loseDelete = false; return lost(); }
      return answer(200, { ok: true });
    }
    if (path === "/api/auth/sign-out" || path === "/api/auth/sign-out-everywhere") { api.dead = "all"; return answer(200, {}); }
    if (path === "/api/backup") {
      const rows = (api.rows[api.who] ??= {});
      for (const change of body.changes ?? []) {
        api.rev += 1;
        rows[change.key] = { value: change.value, rev: api.rev, kind: change.kind };
        api.sent.push({ who: api.who, key: change.key, value: change.value });
      }
      const counts = {};
      for (const row of Object.values(rows)) if (row.value !== null) counts[row.kind] = (counts[row.kind] ?? 0) + 1;
      const out = Object.entries(rows).filter(([, row]) => row.rev > (body.since ?? 0)).map(([key, row]) => ({ key, value: row.value, rev: row.rev }));
      return answer(200, { rev: api.rev, rows: out, counts, library: "account" });
    }
    if (path === "/api/chat") return answer(200, { chats: [] });
    if (path === "/api/bands") return answer(200, { bands: [{ bandId: ${js(BAND.bandId)}, name: ${js(BAND.bandName)}, role: "member", members: 3 }] });
    return answer(404, { error: "not-found" });
  };
})()`;

// ---- Driving the app -----------------------------------------------------------------------------------------------

const ACCOUNT_SHEET = `document.querySelector(".account-sheet[data-step]")`;
type Phone = {
  mark: string | null;
  ended: string | null;
  backup: string | null;
  library: string;
  drafts: string[];
  guest: boolean;
  step: string | null;
  close: boolean;
  signedOutWords: boolean;
};

async function run(s: Site) {
  const app = await appPage(s);
  let script: string | null = null;
  let launches = 0;
  let width = 390;
  const size = async (next: number) => {
    width = next;
    await s.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 1024 });
    await s.send("Emulation.setTouchEmulationEnabled", width < 1024 ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  };
  /** A new phone for the case: seeded on its first load, then launched at `hash`. */
  const launch = async (caseId: string, seed: Record<string, string>, start: Partial<Api> = {}, hash = "#/songs") => {
    if (script) await s.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script });
    script = (await s.send("Page.addScriptToEvaluateOnNewDocument", { source: pageMock(`${caseId}#${(launches += 1)}`, seed, start) })).identifier;
    await size(width);
    await s.send("Page.navigate", { url: "about:blank" });
    await settle(200);
    await s.send("Page.navigate", { url: `${s.origin}/?launch=${launches}${hash}` });
    await app.library();
    await settle(400);
  };
  const relaunch = async () => {
    await s.send("Page.reload");
    await settle(300);
    await app.library();
    await settle(400);
  };
  const set = (patch: Partial<Api>) => s.evaluate(`window.__set(${js(patch)})`);
  const signal = (on: boolean) => s.evaluate(`window.__signal(${on})`);
  const log = () => s.evaluate<Request[]>("window.__api.log");
  const sent = () => s.evaluate<Api["sent"]>("window.__api.sent");
  const visible = () => s.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
  const go = async (hash: string) => {
    await s.evaluate(`location.hash = ${js(hash)}`);
    await settle(400);
  };
  const phone = () =>
    s.evaluate<Phone>(`(() => {
      const sheet = ${ACCOUNT_SHEET};
      return {
        mark: localStorage.getItem(${js(KEYS.mark)}),
        ended: localStorage.getItem(${js(KEYS.ended)}),
        backup: JSON.parse(localStorage.getItem(${js(KEYS.backup)}) ?? "null")?.account ?? null,
        library: localStorage.getItem(${js(KEYS.library)}) ?? "",
        drafts: Object.keys(localStorage).filter((key) => key.startsWith(${js(`${KEYS.songDraft}.`)}) || key.startsWith(${js(`${KEYS.editDraft}.`)})).sort(),
        guest: [...document.querySelectorAll(".settings-door-word")].some((el) => el.textContent.trim() === "Guest"),
        step: sheet?.dataset.step ?? null,
        close: !!sheet?.querySelector(".account-close"),
        signedOutWords: (sheet?.innerText ?? "").includes("You're signed out"),
      };
    })()`);
  const listed = () => s.evaluate<string[]>(`[...document.querySelectorAll(".song-list .song-title")].map((el) => el.textContent.trim())`);
  const bandData = () =>
    s.evaluate<{ songs: number; packs: number; owner: string | null }>(`(async () => {
      const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      const count = (name) => db.objectStoreNames.contains(name) ? new Promise((done) => { const r = db.transaction(name).objectStore(name).count(); r.onsuccess = () => done(r.result); r.onerror = () => done(-1); }) : 0;
      try { return { songs: await count("bandSongs"), packs: await count("gigPacks"), owner: localStorage.getItem(${js(KEYS.phoneOwner)}) }; } finally { db.close(); }
    })()`);
  /** Band data as the app keeps it: a held band song and a gig pack, both Sam's. */
  const seedBand = () =>
    s.evaluate(`(async () => {
      const open = (version) => new Promise((done, fail) => {
        const r = version ? indexedDB.open("mls-phone", version) : indexedDB.open("mls-phone");
        r.onupgradeneeded = () => { for (const name of ["bandSongs", "gigPacks", "syncHistory"]) if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name); };
        r.onsuccess = () => done(r.result);
        r.onerror = () => fail(r.error);
      });
      let db;
      try { db = await open(2); } catch { db = await open(); }
      try {
        await new Promise((done, fail) => {
          const t = db.transaction(["bandSongs", "gigPacks"], "readwrite");
          t.objectStore("bandSongs").put(${js(BAND_SONG)}, ${js(`${BAND.bandId}/${BAND_SONG.songId}`)});
          t.objectStore("gigPacks").put(${js(GIG)}, ${js(packKey(BAND.bandId, GIG.gig.gigId))});
          t.oncomplete = () => done(null);
          t.onerror = () => fail(t.error);
        });
      } finally { db.close(); }
      localStorage.setItem(${js(KEYS.phoneOwner)}, ${js(SAM.userId)});
    })()`);
  const onStep = (name: string, what: string, ms = 8000) =>
    app.until(`${ACCOUNT_SHEET}?.dataset.step === ${js(name)}`, what, ms).catch(async (error) => {
      const { library, ...now } = await phone();
      throw new Error(`${error.message}; ${js({ ...now, samsSongs: library.includes("Samtune One") })}`);
    });
  /** Sam's phone, signed in and backed up once, with band data; `start` is the API the launch meets. */
  const samSignedIn = async (caseId: string, hash = "#/songs") => {
    await launch(caseId, PHONE.values, {}, hash);
    await app.until(`window.__api.log.some((r) => r.p === "/api/backup" && r.s === 200)`, "Sam's first backup");
    await seedBand();
    await settle(300);
  };
  /** Where things stand while the session has ended: everything of Sam's kept, and no Guest. */
  const kept = async (what: string, band = true) => {
    const now = await phone();
    same(now.mark, SAM.userId, `${what}: the account mark stays`);
    same(now.backup, SAM.userId, `${what}: the backup state still names Sam`);
    expect(now.library.includes("Samtune One") && now.library.includes("Samtune Two") && now.library.includes("Samset"), `${what}: Sam's songs and setlist stay in ${KEYS.library}`);
    same(now.drafts, PHONE.drafts.slice().sort(), `${what}: Sam's song draft and kept edit stay`);
    same(now.guest, false, `${what}: no Guest label`);
    if (band) same(await bandData(), { songs: 1, packs: 1, owner: SAM.userId }, `${what}: the band copies stay`);
    return now;
  };
  const backdropPoint = () =>
    s.evaluate<{ x: number; y: number } | null>(`(() => {
      const sheet = ${ACCOUNT_SHEET}.getBoundingClientRect();
      const W = innerWidth, H = innerHeight;
      for (const [x, y] of [[W / 2, sheet.top / 2], [W / 2, (sheet.bottom + H) / 2], [sheet.left / 2, H / 2], [(sheet.right + W) / 2, H / 2], [4, 4]]) {
        const el = document.elementFromPoint(x, y);
        if (el && el.classList.contains("account-backdrop")) return { x: Math.round(x), y: Math.round(y) };
      }
      return null;
    })()`);
  /** Escape and a tap (touch below 1024 px, a mouse click above) on the dimmed backdrop leave the sheet open on Sign in. */
  const staysOpen = async (what: string) => {
    const before = await phone();
    same([before.step, before.close], ["start", false], `${what}: the sheet is on Sign in with no ✕`);
    await s.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await s.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await settle(300);
    same((await phone()).step, "start", `${what}: Escape leaves it open`);
    const point = await backdropPoint();
    expect(point, `${what}: a part of the dimmed backdrop to tap`);
    if (width < 1024) {
      await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: point.x, y: point.y }] });
      await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await s.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
      await s.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 });
      await s.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 });
    }
    await settle(300);
    same((await phone()).step, "start", `${what}: a ${width < 1024 ? "touch" : "mouse"} tap on the backdrop leaves it open`);
  };
  /** The session ends under the app's own backup sync: the server refuses everything, the app comes back to the screen. */
  const backup401 = async () => {
    await set({ dead: "all" });
    await visible();
    await app.until(`window.__api.log.some((r) => r.p === "/api/backup" && r.s === 401)`, "the backup sync's 401");
    await settle(600);
  };
  const signInWithPassword = async (handle: string) => {
    await app.click("Sign in with a password", ACCOUNT_SHEET);
    await onStep("password", "the password screen");
    await app.type("Your @name", handle);
    await app.type("Password", "violet tram 42 lantern");
    await app.click("Sign in", ACCOUNT_SHEET);
  };

  await check(NAMES.backup, async () => {
    for (const at of [360, 1280]) {
      await size(at);
      await samSignedIn(`backup-${at}`);
      expect((await listed()).includes("Samtune One"), `${at} px: My Songs lists Sam's song before the 401`);
      await backup401();
      await onStep("start", `${at} px: the sign-in screen after the backup's 401`);
      await kept(`${at} px`);
      expect((await listed()).includes("Samtune One") && (await listed()).includes("Samtune Two"), `${at} px: My Songs still lists Sam's songs (${js(await listed())})`);
      await staysOpen(`${at} px`);
    }
    await size(390);
  });

  await check(NAMES.same, async () => {
    await samSignedIn("same");
    const before = (await sent()).length;
    await set({ dead: "all" });
    await s.evaluate(`localStorage.setItem(${js(`leadSheetsScrollPercent.${PHONE.one}`)}, "137")`);
    await visible();
    await app.until(`window.__api.log.some((r) => r.p === "/api/backup" && r.s === 401)`, "the backup sync's 401");
    await onStep("start", "the sign-in screen after the 401");
    same((await sent()).length, before, "nothing reached the backup while the session was over");
    await signInWithPassword(SAM.handle);
    await app.until(`!${ACCOUNT_SHEET}`, "the sign-in screen closing once Sam is back", 15000);
    await app.until(
      `window.__api.sent.some((row) => row.who === ${js(SAM.userId)} && row.key === ${js(`leadSheetsScrollPercent.${PHONE.one}`)} && row.value === "137")`,
      "the change made before the 401 reaching Sam's backup",
    );
    const now = await phone();
    same([now.mark, now.ended, now.backup, now.guest], [SAM.userId, null, SAM.userId, false], "signed in again: mark, session-ended key, backup, Guest label");
    same(await bandData(), { songs: 1, packs: 1, owner: SAM.userId }, "the band copies stay for the same account");
    same(await app.openMenu(), ["Account", "Friends", "Messages"], "Settings shows Sam's account");
    await app.closeMenu();
  });

  await check(NAMES.offline, async () => {
    await samSignedIn("offline");
    await backup401();
    await onStep("start", "the sign-in screen after the 401");
    await signal(false);
    await relaunch();
    await settle(500);
    const off = await kept("relaunched with no signal");
    same([off.step, off.ended], [null, "1"], "no signal: no sign-in screen, and the session-ended key stays");
    expect((await listed()).includes("Samtune One"), `no signal: My Songs lists Sam's songs (${js(await listed())})`);
    await go(`#/song/${PHONE.two}`);
    await app.until(`!!document.querySelector("[aria-label='Transpose up']")`, "Samtune Two open");
    const draftsBefore = (await phone()).drafts;
    await s.evaluate(`document.querySelector("[aria-label='Transpose up']").click()`);
    await settle(600);
    const newDraft = (await phone()).drafts.filter((key) => !draftsBefore.includes(key));
    expect(
      newDraft.length === 1 && newDraft[0].startsWith(`${KEYS.songDraft}.`) && newDraft[0].endsWith(`.${SAM.userId}`),
      `the transpose saves on the phone under Sam's key (${js(newDraft)})`,
    );
    // As with no signal and no 401: the band page shows the band copies on this phone and Bands says it can't reach the server, and no band request goes out.
    const shown = async () => js((await s.evaluate<string>("document.body.innerText")).replace(/\s+/g, " ").slice(0, 240));
    const bandServerCalls = async () => (await log()).filter((r) => r.p.startsWith("/api/bands") && r.s > 0).length;
    const bandCallsBefore = await bandServerCalls();
    const bandPage = async (what: string) => {
      // Re-pin (band-page-setlists): the next gig card ("Open Friday") moved into the band's Gigs section (?s=gigs).
      await go(`#/band/${BAND.bandId}?s=gigs`);
      await app.until(`document.body.innerText.includes(${js(BAND.bandName)}) && document.body.innerText.includes("Open Friday")`, `${what}: the band page showing The Seeds and Open Friday from the phone`, 6000).catch(async (error) => {
        throw new Error(`${error.message}; on screen: ${await shown()}`);
      });
    };
    await bandPage("no signal");
    await go("#/bands");
    await settle(400);
    const tab = await s.evaluate<string>("document.body.innerText");
    expect(!tab.includes("Sign in to see your bands") && tab.includes("Can't reach the server"), `no signal: Bands says it can't reach the server, as with no 401, not Sign in (${await shown()})`);
    // The signal comes back on Bands: the tab's own refresh on `online` must not go out as the ended account.
    await signal(true);
    await onStep("start", "signal back: the sign-in screen");
    same((await phone()).close, false, "signal back: the sign-in screen has no ✕");
    await settle(600);
    same(await bandServerCalls(), bandCallsBefore, "signal back on Bands: no band request reached the server while the session was over");
    // Again with the band page open: it gives up the ended account and asks for sign-in behind the sheet.
    await signal(false);
    await relaunch();
    same((await phone()).step, null, "relaunched with no signal on Bands: no sign-in screen");
    await bandPage("no signal again");
    await signal(true);
    await onStep("start", "signal back on the band page: the sign-in screen");
    await settle(600);
    const behind = await s.evaluate<string>("document.body.innerText");
    expect(behind.includes("Sign in to see your bands") && !behind.includes("Open Friday"), `signal back: the band page behind the sheet asks for sign-in, not the ended account's band (${await shown()})`);
    same(await bandServerCalls(), bandCallsBefore, "signal back on the band page: no band request reached the server while the session was over");
    await go("#/songs");

    // Signal back while the session lives after all: the sheet is open on Sign in (the first retry's answer is lost, the
    // sheet's own /api/me is refused), then the next retry gets Sam and the sheet leaves Sign in (PR 262 stale-ui).
    await signal(false);
    await relaunch();
    same((await phone()).step, null, "relaunched with no signal again: no sign-in screen");
    await set({ dead: ["/api/me"], loseMe: 1 });
    await signal(true);
    await onStep("start", "signal back: the sign-in screen while the retry has no answer yet");
    await settle(400);
    await set({ dead: [] });
    await visible();
    await app.until(`${ACCOUNT_SHEET}?.dataset.step !== "start"`, "the sheet moving off Sign in once the retry brings Sam back");
    await app.until(`localStorage.getItem(${js(KEYS.ended)}) === null`, "the session-ended key leaving");
    same(await app.openMenu(), ["Account", "Friends", "Messages"], "Settings shows Sam's account");
    await app.closeMenu();
  });

  await check(NAMES.other, async () => {
    await samSignedIn("other");
    await backup401();
    // A guard: today's rules for another account. Sign in from Settings when no sign-in screen opened by itself (the old rule).
    if ((await phone()).step === null) {
      await app.openMenu();
      await app.pick("Sign in");
    }
    await onStep("start", "the sign-in screen after the 401");
    await signInWithPassword(ANN.handle);
    await app.until(`localStorage.getItem(${js(KEYS.mark)}) === ${js(ANN.userId)}`, "Ann signed in", 15000);
    await settle(1500);
    const now = await phone();
    same([now.ended, now.backup, now.guest], [null, ANN.userId, false], "Ann: session-ended key, backup state, Guest label");
    await go("#/songs");
    const shown = await listed();
    expect(!shown.includes("Samtune One") && !shown.includes("Samtune Two"), `My Songs hides Sam's songs from Ann (${js(shown)})`);
    same(await bandData(), { songs: 0, packs: 0, owner: null }, "Sam's band copies are cleared");

    // With no session-ended key an account answer wipes nothing: a launch 200 over an older build's "1" mark keeps the band data.
    await launch("other-unnamed", PHONE.values);
    await seedBand();
    await s.evaluate(`localStorage.setItem(${js(KEYS.mark)}, "1")`);
    await relaunch();
    await app.until(`localStorage.getItem(${js(KEYS.mark)}) === ${js(SAM.userId)}`, "the launch naming Sam");
    await settle(800);
    same(await bandData(), { songs: 1, packs: 1, owner: SAM.userId }, "a launch 200 over a \"1\" mark keeps the band data");
  });

  await check(NAMES.every, async () => {
    const problems: string[] = [];
    const path = async (name: string, act: () => Promise<void>) => {
      try {
        await act();
        const me = (await log()).filter((r) => r.p === "/api/me");
        expect(me.length > 0 && me[me.length - 1].s > 0, `${name}: the sheet's own GET /api/me answered (${js(me)})`);
        await settle(400);
        const now = await kept(name);
        same(now.ended, "1", `${name}: the session-ended key`);
        expect(now.step !== null, `${name}: the sign-in screen is open`);
        same(now.signedOutWords, false, `${name}: no "You're signed out" words`);
      } catch (error) {
        problems.push(error instanceof Error ? error.message : String(error));
      }
    };
    await path("launch 401", async () => {
      await samSignedIn("every-launch");
      await set({ dead: "all" });
      await relaunch();
      await onStep("start", "launch 401: the sign-in screen");
    });
    await path("retry 401", async () => {
      await samSignedIn("every-retry");
      await signal(false);
      await relaunch();
      await set({ dead: ["/api/me"] });
      await signal(true);
      await onStep("start", "retry 401: the sign-in screen");
      const me = (await log()).filter((r) => r.p === "/api/me").map((r) => r.s);
      expect(me.includes(-1) && me.filter((status) => status === 401).length >= 1, `retry 401: the launch got no answer, then a 401 (${js(me)})`);
    });
    await path("chat 401", async () => {
      await samSignedIn("every-chat");
      await app.until(`window.__api.log.some((r) => r.p === "/api/chat" && r.s === 200)`, "the inbox's first GET /api/chat");
      await set({ dead: ["/api/chat", "/api/me"] });
      await visible();
      await app.until(`window.__api.log.some((r) => r.p === "/api/chat" && r.s === 401)`, "chat 401");
      await onStep("start", "chat 401: the sign-in screen");
    });
    await path("band 401", async () => {
      await samSignedIn("every-band");
      await set({ dead: ["/api/bands", "/api/me"] });
      await go("#/bands");
      await app.until(`window.__api.log.some((r) => r.p === "/api/bands" && r.s === 401)`, "band 401");
      await onStep("start", "band 401: the sign-in screen");
    });
    await path("the sheet's own GET /api/me 401", async () => {
      await samSignedIn("every-sheet-me");
      await set({ dead: ["/api/me"] });
      await app.openMenu();
      await app.pick("Account");
      await onStep("start", "the sheet's /api/me 401: Sign in");
    });
    await path("Change password 401", async () => {
      await samSignedIn("every-change-password");
      await app.openMenu();
      await app.pick("Account");
      await onStep("account", "the account screen");
      await app.click("Change password", ACCOUNT_SHEET);
      await onStep("set-password", "Change password");
      await set({ dead: ["/api/me"] });
      await app.type("Current password", "violet tram 42 lantern");
      await app.type("New password", "violet tram 42 lantern");
      await app.click("Save password", ACCOUNT_SHEET);
      await app.until(`window.__api.log.some((r) => r.p === "/api/me/password" && r.s === 401)`, "Change password's 401", 15000);
      await onStep("start", "Change password 401: Sign in");
      await app.closeMenu();
    });
    expect(problems.length === 0, problems.join(" | "));
  });

  await check(NAMES.gig, async () => {
    await samSignedIn("gig");
    const chart = (title: string) => s.evaluate<boolean>(`document.body.innerText.toUpperCase().includes(${js(title)})`);
    await go(`#/gig/${BAND.bandId}/${GIG.gig.gigId}/0`);
    await app.until(`document.body.innerText.toUpperCase().includes("GIGTUNE ALPHA")`, "the gig's chart on the gig screen", 10000).catch(async (error) => {
      throw new Error(`${error.message}; on screen: ${js((await s.evaluate<string>("document.body.innerText")).slice(0, 300))}; band data ${js(await bandData())}`);
    });
    await backup401();
    await settle(800);
    expect(await chart("GIGTUNE ALPHA"), "on the gig screen after the 401: the chart stays");
    same((await phone()).step, null, "on the gig screen after the 401: no sign-in screen yet");
    await go(`#/live/${PHONE.setlist}/0`);
    await app.until(`document.body.innerText.toUpperCase().includes("SAMTUNE ONE")`, "Sam's setlist live", 10000).catch(async (error) => {
      throw new Error(`${error.message}; on screen: ${js((await s.evaluate<string>("document.body.innerText")).slice(0, 300))}`);
    });
    await settle(600);
    same((await phone()).step, null, "on a live screen: no sign-in screen yet");
    await kept("on stage");
    await go("#/songs");
    await onStep("start", "leaving the stage: the sign-in screen opens");
  });

  await check(NAMES.signal, async () => {
    await s.send("Network.enable");
    const bars = (on: boolean) => s.send("Network.emulateNetworkConditions", { offline: !on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      await samSignedIn("signal");
      await backup401();
      await onStep("start", "the sign-in screen after the 401");
      await bars(false);
      await app.until(`!${ACCOUNT_SHEET}`, "the sign-in screen closing when the signal drops");
      await go(`#/song/${PHONE.one}`);
      await app.until(`!!document.querySelector("[aria-label='Transpose up']")`, "Samtune One open with no signal");
      await kept("no signal");
      await go("#/songs");
      await bars(true);
      await onStep("start", "signal back: the sign-in screen again");
    } finally {
      await bars(true);
    }

    // A session-ended key with no mark is dropped: the sheet is any visitor's, and ✕ closes it.
    // signin-wall setup flip: a phone whose server said accounts are not required ("0"), so this case stays about the dropped key.
    await launch("signal-no-mark", { [KEYS.ended]: "1", leadSheetsAccountRequired: "0" }, { dead: "all" });
    await settle(600);
    const now = await phone();
    same([now.step, now.ended, now.guest], [null, null, true], "key with no mark: no sign-in screen, key removed, Guest");
    await app.openMenu();
    await app.pick("Sign in");
    await onStep("start", "Sign in tapped open");
    same((await phone()).close, true, "key with no mark: the sheet has its ✕");
    await app.click("✕");
    await app.until(`!${ACCOUNT_SHEET}`, "✕ closing the sheet");
    await app.closeMenu();
  });

  await check(NAMES.signOut, async () => {
    const out = async (what: string, songsLeave: boolean) => {
      const now = await phone();
      same([now.mark, now.ended, now.backup, now.guest], [null, null, null, true], `${what}: mark, session-ended key, backup state, Guest label`);
      await settle(400);
      same(await bandData(), { songs: 0, packs: 0, owner: null }, `${what}: band data cleared`);
      const shown = await listed();
      expect(!shown.includes("Samtune One"), `${what}: My Songs no longer lists Sam's songs (${js(shown)})`);
      if (songsLeave) expect(!now.library.includes("Samtune One"), `${what}: Sam's songs left ${KEYS.library}`);
      else expect(now.library.includes("Samtune One"), `${what}: Sam's songs stay in ${KEYS.library}, hidden`);
    };
    await samSignedIn("sign-out-tapped");
    await app.openMenu();
    await app.pick("Account");
    await onStep("account", "the account screen");
    await app.click("Sign out", ACCOUNT_SHEET);
    await onStep("start", "tapped Sign out");
    await app.click("✕");
    await app.closeMenu();
    await out("tapped Sign out", false);

    await samSignedIn("sign-out-delete");
    await app.openMenu();
    await app.pick("Account");
    await onStep("account", "the account screen");
    await app.click("Delete account", ACCOUNT_SHEET);
    await app.type("Current password", "violet tram 42 lantern");
    await app.type("Type DELETE to confirm", "DELETE");
    await app.click("Delete", ACCOUNT_SHEET);
    await onStep("start", "Delete account");
    await app.click("✕");
    await app.closeMenu();
    await out("Delete account", true);

    // Delete's answer is lost, then the app's own sync meets the 401 first: the sheet stays on Delete, and Delete again wipes.
    await samSignedIn("sign-out-lost-delete");
    await app.openMenu();
    await app.pick("Account");
    await onStep("account", "the account screen");
    await app.click("Delete account", ACCOUNT_SHEET);
    await set({ loseDelete: true });
    await app.type("Current password", "violet tram 42 lantern");
    await app.type("Type DELETE to confirm", "DELETE");
    await app.click("Delete", ACCOUNT_SHEET);
    await app.until(`!!document.querySelector(".account-error")`, "the lost answer's words");
    await visible();
    await app.until(`window.__api.log.some((r) => r.p === "/api/backup" && r.s === 401)`, "the background sync's 401");
    await settle(800);
    same((await phone()).step, "delete", "after the background 401 the sheet stays on Delete account");
    await app.click("Delete", ACCOUNT_SHEET);
    await onStep("start", "Delete again");
    await app.click("✕");
    await app.closeMenu();
    await out("Delete again after a lost answer and a background 401", true);
  });

  await check(NAMES.quiet, async () => {
    await launch("quiet", { ...PHONE.values, [KEYS.phoneOwner]: SAM.userId }, { fake: true });
    await app.until(`window.__api.log.some((r) => r.p === "/api/backup" && r.s === 200)`, "Sam's first backup");
    await backup401();
    await onStep("start", "the sign-in screen after the 401");
    await app.until(`window.__api.log.filter((r) => r.p === "/api/me").length >= 2`, "the sheet's own GET /api/me");
    await settle(500);
    // Counted from here, once the sheet shows: a request the same visibilitychange queued before the 401 came back is not counted.
    const from = (await log()).length;
    for (const [hash, minutes] of [["#/songs", 5], ["#/bands", 5]] as const) {
      await go(hash);
      for (let minute = 0; minute < minutes; minute++) {
        if (minute === 1 || (hash === "#/bands" && minute % 2 === 0)) await visible();
        await s.evaluate(`window.__advance(60000)`);
      }
    }
    await settle(800);
    const quiet = (await log()).slice(from);
    const count = (p: string, m?: string) => quiet.filter((r) => r.p.startsWith(p) && (!m || r.m === m)).length;
    same(
      { backup: count("/api/backup", "POST"), chat: count("/api/chat", "GET"), bands: count("/api/bands"), other: quiet.filter((r) => !["/api/auth/config", "/api/me"].includes(r.p)).map((r) => `${r.m} ${r.p}`) },
      { backup: 0, chat: 0, bands: 0, other: [] },
      "10 fake minutes on My Songs and Bands with 3 returns to the app",
    );
    same((await phone()).step, "start", "the sign-in screen is still open");
  });

  await check(NAMES.screens, async () => {
    const ended = { ...PHONE.values, [KEYS.ended]: "1", [KEYS.phoneOwner]: SAM.userId };
    for (const at of [360, 390, 768, 1024, 1280]) {
      await size(at);
      await launch(`screens-${at}`, ended, { dead: "all" });
      await onStep("start", `${at} px: the session-ended sign-in screen`);
      await settle(400);
      for (const theme of ["day", "stage"]) {
        await s.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await settle(200);
        const look = await s.evaluate<{ page: number; close: boolean; out: { h: number; w: number; lines: number; inView: boolean; color: string; back: string } | null; small: string[] }>(`(() => {
          const sheet = ${ACCOUNT_SHEET};
          const out = [...sheet.querySelectorAll("button")].find((b) => b.textContent.trim() === "Sign out");
          const small = [...sheet.querySelectorAll("button, a")].filter((el) => { const r = el.getBoundingClientRect(); return el.tagName === "BUTTON" && (r.height < 44 || r.width < 44); }).map((el) => el.textContent.trim());
          let info = null;
          if (out) {
            out.scrollIntoView({ block: "nearest" });
            const r = out.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(out);
            const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
            const style = getComputedStyle(out);
            info = { h: r.height, w: r.width, lines, inView: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, color: style.color, back: style.backgroundColor };
          }
          return { page: document.documentElement.scrollWidth, close: !!sheet.querySelector(".account-close"), out: info, small };
        })()`);
        const where = `${at} px ${theme}`;
        expect(look.out, `${where}: a Sign out button on the sign-in screen`);
        expect(look.out.inView, `${where}: Sign out is reachable on screen (${js(look.out)})`);
        expect(look.out.h >= 44 && look.out.w >= 44, `${where}: Sign out is a 44 px hit box (${js(look.out)})`);
        same(look.out.lines, 1, `${where}: Sign out on one line`);
        expect(look.out.color !== look.out.back, `${where}: Sign out's words show on its background (${look.out.color} on ${look.out.back})`);
        same(look.small, [], `${where}: every button in the sheet is a 44 px hit box`);
        same(look.close, false, `${where}: no ✕`);
        expect(look.page <= at, `${where}: no sideways scroll (${look.page} > ${at})`);
        if (SHOTS) writeFileSync(join(SHOTS, `session-ended-${at}-${theme}.png`), Buffer.from((await s.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
      }
      await kept(`${at} px`, false);
    }
    // Sign out on the session-ended screen makes no server call (so it needs no signal), and signs out as a tapped Sign out does.
    await seedBand();
    const before = (await log()).length;
    await app.click("Sign out", ACCOUNT_SHEET);
    await settle(800);
    same((await log()).slice(before), [], "Sign out sends nothing");
    const now = await phone();
    same([now.mark, now.ended, now.backup, now.guest, now.step], [null, null, null, true, null], "after Sign out: mark, session-ended key, backup state, Guest, sheet");
    same(await bandData(), { songs: 0, packs: 0, owner: null }, "after Sign out: band data cleared");
    await size(390);
  });
}

let site: Site | null = null;
try {
  if (Object.values(NAMES).some((name) => name !== NAMES.bare && wanted(name))) site = await openSite(root, "check-session-end");
} catch (error) {
  for (const name of Object.values(NAMES)) {
    if (!wanted(name) || name === NAMES.bare) continue;
    failed += 1;
    ran += 1;
    console.log(`FAIL ${name}: the app or Chrome did not start (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  }
}
if (site) {
  try {
    await run(site);
  } catch (error) {
    failed += 1;
    console.log(`FAIL the run stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  } finally {
    await site.close();
  }
}

// "bare host" (Deep verify c9b9bc9, check:teach): the App mounts in Node on fake-dom, as check:teach and other
// fake-dom checks run it. There only `window` carries addEventListener (no global one) and Node's own navigator has no
// onLine, so whatever follows the signal must read both through `window` and treat a missing onLine as online.
// Run last: it sets the page globals on this process.
await check(NAMES.bare, async () => {
  const { fakeDom } = await import("./fake-dom.ts");
  const bundled = await build({
    stdin: {
      contents: `export { App } from "./src/App.tsx"; export { createElement } from "react"; export { createRoot } from "react-dom/client";`,
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: "silent",
  });
  const dom = fakeDom();
  Object.assign(dom.document, { getElementById: () => null, querySelectorAll: () => [], createElementNS: (_space: string, name: string) => dom.document.createElement(name) });
  Object.defineProperty(globalThis, "localStorage", { value: new FakeStorage(), configurable: true });
  const listeners = new Map<string, Set<() => void>>();
  let next = 1;
  Object.assign(globalThis, {
    window: {
      document: dom.document,
      location: { hash: "#/songs" },
      HTMLIFrameElement: class {},
      addEventListener: (type: string, run: () => void) => void (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(run),
      removeEventListener: (type: string, run: () => void) => void listeners.get(type)?.delete(run),
      setTimeout: () => next++,
      clearTimeout() {},
      setInterval: () => next++,
      clearInterval() {},
    },
    document: dom.document,
    history: { replaceState() {} },
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: () => next++,
    cancelAnimationFrame() {},
    fetch: () => Promise.reject(new TypeError("no network in this host")),
  });
  const dir = mkdtempSync(join(tmpdir(), "check-session-end-"));
  writeFileSync(join(dir, "app.mjs"), bundled.outputFiles[0].text);
  const ui = (await import(pathToFileURL(join(dir, "app.mjs")).href)) as {
    App: unknown;
    createElement: (type: unknown) => unknown;
    createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
  };
  const errors: string[] = [];
  const logError = console.error;
  console.error = (...args: unknown[]) => void errors.push(args.map(String).join(" ").split("\n")[0]);
  try {
    const app = ui.createRoot(dom.container);
    app.render(ui.createElement(ui.App));
    for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
    const shown = dom.container.textContent;
    app.unmount();
    expect(shown.length > 0, `the app shows nothing on #/songs${errors.length ? ` (${errors.join("; ").slice(0, 300)})` : ""}`);
  } finally {
    console.error = logError;
  }
});

console.log(`\n${ran - failed} of ${ran} cases ok${failed ? `, ${failed} FAIL` : ""}`);
process.exit(failed ? 1 : 0);
