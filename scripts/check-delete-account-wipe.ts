import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { unstable_readConfig } from "wrangler";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * check:delete-account-wipe — Delete account also clears that account's data from this phone (VET3 V3-9). Once the
 * server confirms the delete, the phone drops the account's own songs and setlists from leadSheetsLibraryV2, their
 * per-song settings, its drafts and kept edits, its set-aside entry, its marks in leadSheetsLeftBy and its text sizes
 * and Settings defaults, then signs out as before. Another account's songs on the phone stay, a failed delete (server
 * error or no network) clears nothing and stays signed in, and a plain Sign out still only hides the songs. A delete
 * the server carried out but whose answer was lost clears the phone when Delete, tapped again, is told signed-out; a
 * signed-out with no lost answer before it (the session ended elsewhere) only hides the songs, as a sign-out does.
 *
 * Real Worker (Miniflare) and headless Chrome/Edge (`CHROME`): the Delete is tapped in the Account sheet. The songs,
 * drafts and settings are written with the app's own storage and backup modules, bundled, over a copy of the page's
 * localStorage, then put back before a reload. The seeded loop runs those modules over a fake localStorage: 500 random
 * phones with songs from several accounts and from nobody signed in, each checked against an ownership model written
 * here. `node --experimental-strip-types scripts/check-delete-account-wipe.ts [case words]` runs only matching cases.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
/** A song's fields without its ref and id, to write it again as a new or replaced song. */
function withoutIds<T extends { ref?: unknown; id?: unknown }>(song: T): Omit<T, "ref" | "id"> {
  const copy: Partial<T> = { ...song };
  delete copy.ref;
  delete copy.id;
  return copy as Omit<T, "ref" | "id">;
}
const filter = process.argv.slice(2).join(" ");
const wanted = (label: string) => filter === "" || label.includes(filter);
const SEEDS = Number(process.env.SEEDS ?? 500);

// The localStorage keys this check reads, written out so a renamed key fails it: src/storage.ts and src/account.tsx.
const KEYS = {
  library: "leadSheetsLibraryV2",
  mode: "leadSheetsLibraryMode",
  leftBy: "leadSheetsLeftBy",
  setAside: "leadSheetsSetAside",
  backup: "leadSheetsBackupV2",
  signedIn: "leadSheetsSignedIn",
  songDraft: "leadSheetsSongDraft",
  editDraft: "leadSheetsEditDraft",
  textSizes: "leadSheetsSongTextSize",
  personal: "leadSheetsPersonal",
  textScale: "leadSheetsTextScale",
};
const PER_SONG = ["leadSheetsScrollVersions", "leadSheetsSongData", "leadSheetsScrollPercent", "leadSheetsNotation"];
const EXACT = ["leadSheetsTextScale", "leadSheetsKeepAwake"];
const NEW_SONG = "new/song"; // src/editor-draft.ts NEW_SONG

let failed = 0;
const report = (ok: boolean, name: string, why = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${why ? `: ${why}` : ""}`);
};
const check = async (name: string, run: () => Promise<void> | void) => {
  if (!wanted(name)) return;
  try {
    await run();
    report(true, name);
  } catch (error) {
    report(false, name, error instanceof Error ? error.message : String(error));
  }
};

type App = typeof import("../src/backup.ts") & typeof import("../src/storage.ts");

/** The app's own storage and backup modules, bundled, the way the phone runs them. */
async function loadApp(): Promise<App> {
  const bundle = await build({
    stdin: { contents: `export * from "./src/backup.ts"; export * from "./src/storage.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}#${Math.random()}`);
}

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

const app = await loadApp();
/** The app's new export, looked up by name so the old code fails each case by name instead of failing to load. */
const forget = (account: string): unknown => {
  const wipe = (app as unknown as Record<string, unknown>).forgetAccountHere;
  if (typeof wipe !== "function") throw new Error("src/storage.ts has no forgetAccountHere export");
  return wipe(account);
};

/** Points the app's modules at a phone holding `values`. */
function onPhone(values: Record<string, string> = {}): FakeStorage {
  const store = new FakeStorage();
  for (const [key, value] of Object.entries(values)) store.map.set(key, value);
  Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
  return store;
}

const parsed = (store: FakeStorage | Record<string, string>, key: string): Record<string, unknown> => {
  const raw = store instanceof FakeStorage ? store.getItem(key) : store[key];
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
};

/** The last library text read and its items: most steps of the seeded loop leave the library as it is. */
let read: { raw: string | null; items: Map<string, string> } = { raw: null, items: new Map() };

/** Every backed-up value on the phone by key, as written here: own songs and setlists one per row, plus the per-song and phone settings. */
function backedUp(store: FakeStorage): Map<string, string> {
  const values = new Map<string, string>();
  for (const [key, value] of store.map) {
    if (EXACT.includes(key) || PER_SONG.some((prefix) => key.startsWith(`${prefix}.`))) values.set(key, value);
  }
  const raw = store.getItem(KEYS.library);
  if (raw !== read.raw) read = { raw, items: app.ownLibraryItems(raw) };
  for (const [key, value] of read.items) values.set(key, value);
  return values;
}

const draftOwner = (key: string): string | null | undefined => {
  const prefix = [KEYS.songDraft, KEYS.editDraft].find((name) => key.startsWith(`${name}.`));
  if (prefix === undefined) return undefined;
  const rest = key.slice(prefix.length + 1);
  const dot = rest.indexOf(".");
  return dot < 0 ? null : rest.slice(dot + 1);
};

// ---------------------------------------------------------------------------------------------------------------------
// The phone: the real app in headless Chrome/Edge against a real Worker.

/** Brian's songs, the ones every new account starts with. */
const STARTERS = ["Amazing Grace", "House of the Rising Sun", "Oh! Susanna"];

const BROWSER_CASES = ["wipes A", "keeps B", "delete fails", "sign-out", "lost reply", "lost sync"];

/** What one account wrote on the phone, by the ids the app gave it. */
type Given = { label: string; who: string; one: number; two: number; seedEdit: number; seedSetting: number; setAside: number };

/**
 * Writes an account's songs, a setlist, an edited built-in song, drafts, per-song settings, text sizes and Settings
 * defaults with the app's own functions, as that account using the phone does. The set-aside entry is written
 * directly: on a real phone only a second account's sync makes one.
 */
function giveSongs(who: string, label: string, seedEdit: number, seedSetting: number, setAside: number): Given {
  const songs = app.loadLibrary().songs;
  const base = withoutIds(songs[1]);
  const one = app.addOwnSong({ ...base, title: `${label} Song One` });
  const two = app.addOwnSong({ ...base, title: `${label} Song Two` });
  assert.ok(one !== null && two !== null, `${label}'s songs were written`);
  const seed = songs.find((song) => song.id === seedEdit)!;
  const seedBase = withoutIds(seed);
  assert.ok(app.replaceOwnSong(seedEdit, { ...seedBase, title: `${label} Seed Edit` }), `${label} edits a built-in song`);
  assert.ok(app.addOwnSetlist({ name: `${label} Set`, songIds: [], refs: [app.localRef(one), app.localRef(two)] }) !== null, `${label}'s setlist`);
  assert.ok(app.saveSongDraft(who, app.localRef(one), { label }), `${label}'s song draft`);
  assert.ok(app.writeRaw(app.editDraftKey(who, app.localRef(one)), js({ label })), `${label}'s kept edit`);
  assert.ok(app.writeRaw(app.editDraftKey(who, NEW_SONG), js({ label, form: { title: `${label} New` } })), `${label}'s new-song draft`);
  app.saveScrollPercent(app.localRef(one), 70);
  app.saveNotation(app.localRef(two), "nashville");
  app.saveSongData(app.localRef(one), { tempo: 99 });
  app.saveScrollPercent(app.localRef(seedSetting), 33);
  app.saveSongTextSizes(who, { [String(one)]: 1.3 });
  app.savePersonal(who, { chordStyle: "nashville", transpose: 2, clickAsked: true });
  const aside = app.songToStored({ ...base, id: setAside, title: `${label} Set Aside` });
  app.writeRaw(`${KEYS.setAside}.${who}`, js({ [`leadSheetsSong.${setAside}`]: js({ item: aside }) }));
  return { label, who, one, two, seedEdit, seedSetting, setAside };
}

/** The keys `giveSongs` wrote outside the library and the owner-keyed objects. */
const keysOf = (g: Given) => [
  `${KEYS.songDraft}.${g.one}.${g.who}`,
  `${KEYS.editDraft}.${g.one}.${g.who}`,
  `${KEYS.editDraft}.${NEW_SONG}.${g.who}`,
  `leadSheetsScrollPercent.${g.one}`,
  `leadSheetsNotation.${g.two}`,
  `leadSheetsSongData.${g.one}`,
  `leadSheetsScrollPercent.${g.seedSetting}`,
  `${KEYS.setAside}.${g.who}`,
];

/** Everything of `g`'s on a phone, for comparing before and after. */
function holdings(phone: Record<string, string>, g: Given) {
  const items = [...app.ownLibraryItems(phone[KEYS.library] ?? null)].filter(([, value]) => value.includes(g.label));
  const leftBy = Object.entries(parsed(phone, KEYS.leftBy)).filter(([, entry]) => Array.isArray(entry) && entry[0] === g.who);
  return {
    items: Object.fromEntries(items),
    keys: Object.fromEntries(keysOf(g).map((key) => [key, phone[key] ?? null])),
    leftBy: Object.fromEntries(leftBy),
    textSizes: parsed(phone, KEYS.textSizes)[g.who] ?? null,
    personal: parsed(phone, KEYS.personal)[g.who] ?? null,
  };
}

/** The phone holds nothing of `g`'s. */
function assertWiped(phone: Record<string, string>, g: Given) {
  const library = phone[KEYS.library] ?? "";
  assert.ok(library !== "" && !library.includes(g.label), `leadSheetsLibraryV2 no longer holds ${g.label}'s songs, setlist or built-in edit`);
  const left = keysOf(g).filter((key) => key in phone);
  assert.deepEqual(left, [], `none of ${g.label}'s drafts, kept edits, per-song settings or set-aside entry are left (${left.join(", ")})`);
  const drafts = Object.keys(phone).filter((key) => draftOwner(key) === g.who);
  assert.deepEqual(drafts, [], `no draft of ${g.label}'s is left`);
  const marks = Object.entries(parsed(phone, KEYS.leftBy)).filter(([, entry]) => Array.isArray(entry) && entry[0] === g.who);
  assert.deepEqual(marks, [], `leadSheetsLeftBy names ${g.label} nowhere`);
  assert.equal(parsed(phone, KEYS.textSizes)[g.who], undefined, `no text sizes of ${g.label}'s`);
  assert.equal(parsed(phone, KEYS.personal)[g.who], undefined, `no Settings defaults of ${g.label}'s`);
  assert.ok(!(KEYS.backup in phone), "no backup state is left");
  assert.ok(!(KEYS.signedIn in phone), "the phone is signed out");
}

async function browserCases() {
  if (!BROWSER_CASES.some(wanted)) return;
  const chrome = process.env.CHROME ?? "/usr/bin/google-chrome";
  if (!existsSync(chrome)) {
    for (const name of BROWSER_CASES) if (wanted(name)) report(false, name, `no Chrome at ${chrome}; set CHROME`);
    return;
  }
  const configured = unstable_readConfig({ config: "worker/wrangler.jsonc", env: "test" }).vars.MY_SONGS_PER_ACCOUNT;
  const MY_SONGS_PER_ACCOUNT = typeof configured === "string" ? configured : "";

  // A server that answers every request with a server error, put in front of the page while `failing`.
  const broken = createServer((_request, response) => {
    response.writeHead(500, { "content-type": "application/json" });
    response.end(js({ error: "server-error" }));
  });
  await new Promise<void>((done) => broken.listen(0, "127.0.0.1", done));
  const address = broken.address();
  const brokenBase = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  let apiBase = "";
  let failing = false;
  const site = await openSite(root, "check-delete-account-wipe", () => (failing ? brokenBase : apiBase));
  const origin = site.origin.replace("127.0.0.1", "localhost");
  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT, ACCOUNT_REQUIRED: "1" });
  apiBase = base;
  const page = await appPage(site);
  const results = new Map<string, () => Promise<void> | void>();
  let broke: unknown = null;

  const WALL = `(() => { const sheet = document.querySelector(".account-sheet[data-step=start]"); return !!sheet && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`;
  const readPhone = () =>
    site.evaluate<Record<string, string>>(`Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)]))`);
  /** Puts a phone's values back in the page and reloads, so the app reads them as it does at launch. */
  const putPhone = async (store: FakeStorage) => {
    await site.evaluate(
      `(() => { const values = ${js(Object.fromEntries(store.map))}; localStorage.clear(); for (const key in values) localStorage.setItem(key, values[key]); })()`,
    );
    await site.send("Page.reload");
    await page.until(`!!document.querySelector(".song-list") || ${WALL}`, "the library, or the sign-in screen on a phone with no account", 15000);
    await settle(500);
  };
  const shown = (title: string) => site.evaluate<boolean>(`document.body.innerText.includes(${js(title)})`);
  const step = () => site.evaluate<string>(`document.querySelector(".account-sheet")?.dataset.step ?? ""`);
  const atStep = (name: string, ms = 15000) =>
    page.until(`document.querySelector(".account-sheet")?.dataset.step === ${js(name)}`, `the ${name} screen`, ms);
  const openAccount = async () => {
    await page.openMenu();
    await page.pick("Account");
    await atStep("account");
  };
  /**
   * Re-pin (signin-flip-account): after Delete account or Sign out the phone is on the sign-in screen with no ✕ and
   * nothing of the app behind it, so there is no sheet to close and no My Songs to read; what the next account lists,
   * and what storage lists signed out, say whose songs show.
   */
  const closeSheets = async () => {
    await page.until(WALL, "the sign-in screen with no ✕ and no app behind it", 15000);
    await settle(500);
  };
  /** The titles My Songs lists from these stored values, for `who` or signed out (null), read the way the app reads them. */
  const listedFor = (values: Record<string, string>, who: string | null) => {
    onPhone(values);
    if (who) app.backupOn(who);
    else app.backupOff();
    const titles = app.loadLibrary().songs.map((song) => song.title);
    app.backupOff();
    return titles;
  };
  /**
   * Signs up a new account with Face ID on this phone, waits for its first backup, checks it lists exactly `titles`, then
   * gives it songs of its own, an edit of the `edit`th listed song and a setting on the `setting`th.
   */
  const newAccount = async (name: string, label: string, titles: string[], at: { edit: number; setting: number }, setAside: number) => {
    await page.signUp(name);
    const who = await site.evaluate<string>(`localStorage.getItem(${js(KEYS.signedIn)}) ?? ""`);
    assert.ok(who, `${name} is signed in on the phone`);
    await page.until(`JSON.parse(localStorage.getItem(${js(KEYS.backup)}) ?? "{}").account === ${js(who)}`, `${name}'s backup to start`);
    await settle(1500);
    const store = onPhone(await readPhone());
    const listed = app.loadLibrary().songs;
    assert.deepEqual(listed.map((song) => song.title).sort(), [...titles].sort(), `${name}'s new account lists exactly its songs`);
    const given = giveSongs(who, label, listed[at.edit].id, listed[at.setting].id, setAside);
    await putPhone(store);
    await page.until(`document.body.innerText.includes(${js(`${label} Song One`)})`, `${label}'s songs in My Songs`);
    const before = await readPhone();
    const missing = keysOf(given).filter((key) => !(key in before));
    assert.deepEqual(missing, [], `${label}'s drafts and settings are on the phone before the delete`);
    assert.ok(Object.keys(holdings(before, given).items).length >= 3, `${label}'s songs and setlist are in leadSheetsLibraryV2`);
    return given;
  };
  const tapDelete = async (first?: () => Promise<unknown>) => {
    await page.click("Delete account");
    await atStep("delete");
    await page.type("Type DELETE to confirm", "DELETE");
    await page.until(`!document.querySelector(".account-sheet button.account-primary")?.disabled`, "Delete to turn on");
    await first?.();
    await page.click("Delete");
  };
  /** The next delete reaches the Worker, which carries it out, but its answer never reaches the page. */
  const loseDeleteReply = () =>
    site.evaluate(
      `(() => { let lose = 1; const send = window.fetch; window.fetch = async (input, init) => { const reply = await send(input, init); if (String(input).includes("/api/me/delete") && lose > 0) { lose -= 1; throw new TypeError("Failed to fetch"); } return reply; }; })()`,
    );
  /** Ends this phone's session on the server, as signing out on another tab or "sign out everywhere" does, without the page knowing. */
  const endSessionElsewhere = () =>
    site.evaluate<number>(
      `fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: "{}" }).then((reply) => reply.status)`,
    );
  /** Counts the page's delete requests, so a refusal is known to answer the tap just made. */
  const countDeletes = () =>
    site.evaluate(
      `(() => { window.__deletes = 0; const send = window.fetch; window.fetch = (input, init) => { if (String(input).includes("/api/me/delete")) window.__deletes += 1; return send(input, init); }; })()`,
    );
  /** Waits for the `tries`th Delete to be refused: the sheet shows why and Delete can be tapped again. */
  const refused = async (what: string, tries: number) => {
    await page.until(
      `window.__deletes >= ${tries} && (document.querySelector(".account-sheet .account-error")?.textContent ?? "") !== "" && !document.querySelector(".account-sheet button.account-primary")?.disabled`,
      `the ${what} refusal`,
    );
    await settle(500);
  };

  try {
    await site.send("Network.enable");
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await page.until(WALL, "the sign-in screen on a new phone", 15000);
    onPhone(await readPhone());
    const fifteen = app.loadLibrary().songs;
    const seed = fifteen.map((song) => song.id);
    assert.equal(seed.length, 15, "an existing player's phone holds its 15 songs");

    // Bea used this phone first and signed out: her songs stay here, hidden, until she signs in again. With accounts
    // required the phone is on the sign-in screen (signin-flip-account), her songs still in storage.
    const bea = await passwordPlayer(base, origin, "Bea Keep", "beakeep");
    const store = onPhone(await readPhone());
    app.backupOn(bea.userId);
    const b = giveSongs(bea.userId, "Bekeep", seed[3], seed[5], 9001);
    app.backupOff();
    assert.ok(app.saveSongDraft(null, app.localRef(seed[6]), { label: "signed out" }), "a signed-out draft");
    await putPhone(store);
    assert.ok(await site.evaluate<boolean>(WALL), "Bea signed out: the phone is on the sign-in screen");
    assert.ok(listedFor(await readPhone(), bea.userId).includes("Bekeep Song One"), "Bea signed out: her songs are still on the phone");
    const signedOutDraft = `${KEYS.songDraft}.${seed[6]}`;

    // Ana signs up, adds songs, then deletes her account. The phone's shipped songs become hers, but the one Bea edited, and go
    // with her account. She lists 14, so place 3 is the shipped song 5; Bea's setting is on song 6. Every account made here after that is a new account on a phone without them: it gets the starter songs.
    const a = await newAccount("Ana Wipe", "Anwipe", fifteen.filter((song) => song.id !== b.seedEdit).map((song) => song.title), { edit: 2, setting: 3 }, 9002);
    const beaBefore = holdings(await readPhone(), b);
    const draftBefore = (await readPhone())[signedOutDraft];
    assert.ok(!(await shown("Bekeep Song One")), "Ana does not see Bea's songs");
    await openAccount();
    await tapDelete();
    await atStep("start");
    const afterA = await readPhone();
    await closeSheets();
    let anaShown = listedFor(afterA, null).includes("Anwipe Song One");
    results.set("wipes A", () => {
      assertWiped(afterA, a);
      assert.ok(!anaShown, "My Songs no longer lists Ana's song");
    });
    const beaAfterA = holdings(afterA, b);
    results.set("keeps B", () => {
      assert.deepEqual(beaAfterA, beaBefore, "Bea's songs, drafts, settings and marks are as she left them");
      assert.equal(afterA[signedOutDraft], draftBefore, "the signed-out player's draft stays");
      const phone = onPhone(afterA);
      app.backupOn(bea.userId);
      const titles = app.loadLibrary().songs.map((song) => song.title);
      for (const title of ["Bekeep Song One", "Bekeep Song Two", "Bekeep Seed Edit", "Bekeep Set Aside"])
        assert.ok(titles.includes(title), `Bea signs back in and sees ${title}`);
      assert.ok(!titles.some((title) => title.includes("Anwipe")), "and none of Ana's");
      const hers = fifteen.map((song) => (song.id === b.seedEdit ? "Bekeep Seed Edit" : song.title));
      assert.deepEqual(titles.filter((title) => hers.includes(title)).sort(), [...hers].sort(), "Bea's 15 songs, with her edit, are all still hers, once each");
      assert.ok(app.loadSongDraft(bea.userId, app.localRef(b.one)) !== undefined, "Bea's draft comes back with her");
      assert.ok(phone.getItem(`leadSheetsScrollPercent.${b.one}`) === "70", "and her per-song setting");
    });

    // Dee's delete fails twice, server error then no network: nothing goes, still signed in. Delete again works.
    const d = await newAccount("Dee Retry", "Deretry", STARTERS, { edit: 0, setting: 1 }, 9003);
    anaShown ||= await shown("Anwipe Song One");
    const deeBefore = holdings(await readPhone(), d);
    await openAccount();
    await countDeletes();
    failing = true;
    await tapDelete();
    await refused("server error", 1);
    failing = false;
    const afterError = await readPhone();
    const stepAfterError = await step();
    await site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await page.click("Delete");
    await refused("offline", 2);
    const afterOffline = await readPhone();
    const stepAfterOffline = await step();
    await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const beaBeforeD = holdings(await readPhone(), b);
    await page.click("Delete");
    await atStep("start");
    const afterRetry = await readPhone();
    await closeSheets();
    results.set("delete fails", () => {
      for (const [what, phone, at] of [
        ["a server error", afterError, stepAfterError],
        ["no network", afterOffline, stepAfterOffline],
      ] as const) {
        assert.equal(at, "delete", `after ${what} the sheet stays on Delete account`);
        assert.equal(phone[KEYS.signedIn], d.who, `after ${what} the phone is still signed in to Dee`);
        assert.equal(JSON.parse(phone[KEYS.backup] ?? "{}").account, d.who, `after ${what} Dee's backup is still on`);
        assert.deepEqual(holdings(phone, d), deeBefore, `after ${what} none of Dee's songs, drafts or settings are gone`);
      }
      assertWiped(afterRetry, d);
      const kept = [...app.ownLibraryItems(afterRetry[KEYS.library] ?? null).values()].map((value) => (JSON.parse(value) as { item: { title?: string } }).item.title);
      assert.deepEqual(kept.filter((title) => title !== undefined && STARTERS.includes(title)), [], "Dee's starter songs she never edited went with her account");
      assert.deepEqual(holdings(afterRetry, b), beaBeforeD, "Bea's songs stay through Dee's delete");
    });

    // Eve signs out without deleting: her songs stay on the phone, hidden, as today.
    const e = await newAccount("Eve Leave", "Evleave", STARTERS, { edit: 0, setting: 1 }, 9004);
    const eveBefore = holdings(await readPhone(), e);
    await openAccount();
    await page.click("Sign out");
    await atStep("start");
    const afterOut = await readPhone();
    await closeSheets();
    let eveShown = listedFor(afterOut, null).includes("Evleave Song One");
    results.set("sign-out", () => {
      const now = holdings(afterOut, e);
      assert.deepEqual(now.items, eveBefore.items, "Eve's songs and setlist stay in leadSheetsLibraryV2");
      assert.deepEqual(now.keys, eveBefore.keys, "her drafts, per-song settings and set-aside entry stay");
      assert.equal(js(now.textSizes), js(eveBefore.textSizes), "her text sizes stay");
      assert.equal(js(now.personal), js(eveBefore.personal), "her Settings defaults stay");
      for (const key of Object.keys(now.items))
        assert.equal((parsed(afterOut, KEYS.leftBy)[key] as string[] | undefined)?.[0], e.who, `${key} is marked as left by Eve`);
      assert.ok(!eveShown, "signed out, My Songs does not list Eve's song");
    });

    // A virtual authenticator holds three passkeys (Ana, Dee, Eve made them), so Fay and Gus get a new one.
    await site.send("WebAuthn.disable");
    await site.send("WebAuthn.enable");
    await site.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });

    // Fay's delete reaches the server, which deletes her account, but the answer is lost. She taps Delete again and is
    // told signed-out: her account is gone, so her songs, drafts and settings leave the phone all the same.
    const f = await newAccount("Fay Lost", "Falost", STARTERS, { edit: 0, setting: 1 }, 9005);
    eveShown ||= await shown("Evleave Song One");
    const beaBeforeF = holdings(await readPhone(), b);
    await openAccount();
    await countDeletes();
    await loseDeleteReply();
    await tapDelete();
    await refused("lost answer", 1);
    const stepAfterLost = await step();
    await page.click("Delete");
    await atStep("start");
    const afterLost = await readPhone();
    await closeSheets();
    let fayShown = listedFor(afterLost, null).includes("Falost Song One");
    // Gus's session ends elsewhere before he taps Delete. Signed-out with no lost answer before it says nothing about his
    // account, which the server still holds, so his songs stay on the phone, hidden, as after a sign-out.
    const g = await newAccount("Gus Ended", "Guended", STARTERS, { edit: 0, setting: 1 }, 9006);
    fayShown ||= await shown("Falost Song One");
    const gusBefore = holdings(await readPhone(), g);
    await openAccount();
    let ended = 0;
    await tapDelete(async () => (ended = await endSessionElsewhere()));
    await atStep("start");
    const afterEnded = await readPhone();
    await closeSheets();
    results.set("lost reply", () => {
      assert.equal(stepAfterLost, "delete", "after the lost answer the sheet stays on Delete account");
      assertWiped(afterLost, f);
      assert.ok(!fayShown, "My Songs no longer lists Fay's song");
      assert.deepEqual(holdings(afterLost, b), beaBeforeF, "Bea's songs stay through Fay's delete");
      assert.ok(ended >= 200 && ended < 300, `Gus's session ended on the server (${ended})`);
      const now = holdings(afterEnded, g);
      assert.deepEqual(now.items, gusBefore.items, "Gus's songs and setlist stay in leadSheetsLibraryV2");
      assert.deepEqual(now.keys, gusBefore.keys, "his drafts, per-song settings and set-aside entry stay");
      assert.equal(js(now.personal), js(gusBefore.personal), "his Settings defaults stay");
    });

    // Hal's answer is lost too, then the app comes back to the front and its own backup sync is told signed-out first:
    // the app turns the backup off and forgets who was signed in. Delete again is still Hal's delete going through.
    const h = await newAccount("Hal Sync", "Halsync", STARTERS, { edit: 0, setting: 1 }, 9007);
    const beaBeforeH = holdings(await readPhone(), b);
    await openAccount();
    await countDeletes();
    await loseDeleteReply();
    await tapDelete();
    await refused("lost answer", 1);
    await site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await page.until(`localStorage.getItem("leadSheetsSessionEnded") !== null && JSON.parse(localStorage.getItem(${js(KEYS.backup)}) ?? "{}").account === localStorage.getItem(${js(KEYS.signedIn)})`, "the app's sync to be told signed-out while Hal's backup key still names Hal");
    await settle(1000);
    const stepAfterSync = await step();
    await page.click("Delete");
    await atStep("start");
    const afterSync = await readPhone();
    await closeSheets();
    const halShown = listedFor(afterSync, null).includes("Halsync Song One");
    results.set("lost sync", () => {
      assert.equal(stepAfterSync, "delete", "after the app's sync is told signed-out the sheet stays on Delete account");
      assertWiped(afterSync, h);
      assert.ok(!halShown, "My Songs no longer lists Hal's song");
      assert.deepEqual(holdings(afterSync, b), beaBeforeH, "Bea's songs stay through Hal's delete");
    });
  } catch (error) {
    broke = error;
  } finally {
    await site.close().catch(() => undefined);
    await worker.dispose().catch(() => undefined);
    broken.close();
  }
  for (const name of BROWSER_CASES) {
    const run = results.get(name);
    if (run) await check(name, run);
    else if (wanted(name)) report(false, name, `the phone run stopped first: ${broke instanceof Error ? broke.message : String(broke)}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The seeded loop: random phones, the wipe checked against an ownership model kept here.

/** mulberry32: a small seeded random source, so a failing seed can be run again. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ACCOUNTS = ["acct-ana", "acct-bea", "acct-cal"];
const A = ACCOUNTS[0];

/**
 * One random phone. The model: a backed-up value belongs to whoever last changed it (nobody, signed out), a signed-out
 * change belongs to the next account that signs out here, and while an account is signed in everything nobody owns is
 * its too. Drafts belong to the account their key names. Returns why the wipe was wrong, or null.
 */
/** How much the seeded phones held, so a loop that never meets both owners fails. */
const tally = { anaValues: 0, otherValues: 0, mixedPhones: 0, leftOnly: 0, anaDrafts: 0 };

/** An existing player's library: the 15 songs and 2 setlists the app used to ship, as it stored them. */
const EXISTING = app.withOwnLibraryItems(readFileSync(new URL("./fixtures/seed-15.json", import.meta.url), "utf8"), new Map());
onPhone({ [KEYS.library]: EXISTING });
const BASE_SONG = withoutIds(app.loadLibrary().songs[0]);

/** Runs one seed on an existing player's phone, or on a new one where each account is made and so gets the starter songs. */
function seededPhone(seed: number, kind: "existing" | "new"): string | null {
  const rand = random(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
  const store = onPhone(kind === "existing" ? { [KEYS.library]: EXISTING } : {});
  const made = new Set<string>();
  if (rand() < 0.7) store.setItem(KEYS.mode, "account");
  let current: string | null = null;
  let counter = 0;
  const owners = new Map<string, { owner: string | null; value: string }>();
  const usedScales = new Set<string>();
  const observe = () => {
    const now = backedUp(store);
    for (const [key, value] of now) if (owners.get(key)?.value !== value) owners.set(key, { owner: current, value });
    for (const key of owners.keys()) if (!now.has(key)) owners.delete(key);
  };
  const signOut = () => {
    if (current === null) return;
    app.backupOff();
    for (const entry of owners.values()) if (entry.owner === null) entry.owner = current;
    current = null;
  };
  const switchTo = (next: string | null) => {
    if (next === current) return;
    signOut();
    // Rule flip (signin-move-songs): what was made signed out waits under `phone` until Move them; this model's accounts tap it at once.
    if (next !== null) {
      const first = kind === "new" && !made.has(next);
      made.add(next);
      if (first) app.giveStarters(next);
      app.backupOn(next);
      app.movePhoneSongs();
      // Two accounts' starter songs share ids and text, and this model tells owners apart by value, so each account renames its own.
      if (first) for (const song of app.loadLibrary().songs) if (STARTERS.includes(song.title)) app.replaceOwnSong(song.id, { ...withoutIds(song), title: `${song.title} of ${next}` });
    }
    current = next;
    observe();
  };
  const visible = () => app.loadLibrary().songs;
  const model = () => BASE_SONG;

  const steps = 10 + Math.floor(rand() * 30);
  for (let i = 0; i < steps; i += 1) {
    counter += 1;
    const op = rand();
    // A player who deleted every song has none to edit, set or list until the next add.
    if (op >= 0.35 && op < 0.9 && visible().length === 0) continue;
    if (op < 0.15) switchTo(pick([...ACCOUNTS, null]));
    else if (op < 0.35) app.addOwnSong({ ...model(), title: `song ${seed}-${counter}` });
    else if (op < 0.45) {
      const song = pick(visible());
      app.replaceOwnSong(song.id, { ...withoutIds(song), title: `edit ${seed}-${counter}` });
    } else if (op < 0.52) {
      const own = visible().filter((song) => app.madeHere(song));
      if (own.length) app.removeOwnSong(pick(own).id);
    } else if (op < 0.6)
      app.addOwnSetlist({
        name: `set ${seed}-${counter}`,
        songIds: [],
        refs: visible()
          .slice(0, 1 + Math.floor(rand() * 3))
          .map((song) => song.ref),
      });
    else if (op < 0.68) app.saveScrollPercent(pick(visible()).ref, 20 + counter); // the app raises anything lower to 20, and then two accounts' values are the same
    else if (op < 0.74) app.saveSongData(pick(visible()).ref, { tempo: 40 + counter });
    else if (op < 0.84) {
      const ref = pick(visible()).ref;
      if (rand() < 0.5) app.saveSongDraft(current, ref, { n: counter });
      else app.writeRaw(app.editDraftKey(current, rand() < 0.3 ? NEW_SONG : ref), js({ n: counter }));
    } else if (op < 0.9) app.saveSongTextSizes(current, { [String(pick(visible()).id)]: 1.15 });
    else if (op < 0.95) app.savePersonal(current, { chordStyle: rand() < 0.5 ? "notes" : "nashville", transpose: counter % 11, clickAsked: true });
    else {
      const index = Math.floor(rand() * 6);
      if (!usedScales.has(String(index))) {
        usedScales.add(String(index));
        app.saveTextScaleIndex(index);
      }
    }
    observe();
  }
  // Delete is tapped while Ana is signed in; a phone where she only left songs behind is checked too.
  switchTo(rand() < 0.8 ? A : pick([null, ACCOUNTS[1], ACCOUNTS[2]]));
  for (const account of ACCOUNTS) {
    if (rand() < 0.5) app.writeRaw(`${KEYS.setAside}.${account}`, js({ [`leadSheetsSong.${8000 + counter}`]: js({ n: counter }) }));
  }
  observe();

  const before = new Map(store.map);
  const valuesBefore = backedUp(store);
  const anaSignedIn = current === A;
  const mine = new Set(
    [...owners].filter(([key, entry]) => !EXACT.includes(key) && (entry.owner === A || (anaSignedIn && entry.owner === null))).map(([key]) => key),
  );
  const others = [...owners.values()].filter((entry) => entry.owner !== null && entry.owner !== A).length;
  tally.anaValues += mine.size;
  tally.otherValues += others;
  if (mine.size > 0 && others > 0) tally.mixedPhones += 1;
  if (mine.size > 0 && !anaSignedIn) tally.leftOnly += 1;
  tally.anaDrafts += [...before.keys()].filter((key) => draftOwner(key) === A).length;
  try {
    forget(A);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  const valuesAfter = backedUp(store);
  for (const key of mine) if (valuesAfter.has(key)) return `${key} (Ana's) is still on the phone`;
  for (const [key, value] of valuesBefore)
    if (!mine.has(key) && valuesAfter.get(key) !== value) return `${key} (${owners.get(key)?.owner ?? "nobody's"}) changed or went`;
  for (const key of valuesAfter.keys()) if (!valuesBefore.has(key)) return `${key} appeared`;
  for (const [key, value] of before) {
    const owner = draftOwner(key);
    if (owner === undefined) continue;
    if (owner === A && store.map.has(key)) return `Ana's draft ${key} is still on the phone`;
    if (owner !== A && store.getItem(key) !== value) return `draft ${key} (${owner ?? "signed out"}) changed or went`;
  }
  const leftBefore = Object.entries(parsed(Object.fromEntries(before), KEYS.leftBy));
  const leftAfter = parsed(store, KEYS.leftBy);
  for (const [key, entry] of Object.entries(leftAfter))
    if (Array.isArray(entry) && entry[0] === A) return `leadSheetsLeftBy still names Ana at ${key}`;
  for (const [key, entry] of leftBefore)
    if (!(Array.isArray(entry) && entry[0] === A) && js(leftAfter[key]) !== js(entry)) return `leadSheetsLeftBy lost ${key} (${js(entry)})`;
  for (const account of ACCOUNTS) {
    const key = `${KEYS.setAside}.${account}`;
    if (account === A ? store.map.has(key) : store.getItem(key) !== (before.get(key) ?? null)) return `${key} is wrong after the wipe`;
  }
  for (const key of [KEYS.textSizes, KEYS.personal]) {
    const was = parsed(Object.fromEntries(before), key);
    const now = parsed(store, key);
    if (A in now) return `${key} still holds Ana's entry`;
    for (const [who, value] of Object.entries(was)) if (who !== A && js(now[who]) !== js(value)) return `${key} lost ${who || "signed out"}'s entry`;
  }
  const backupNow = store.getItem(KEYS.backup);
  if (anaSignedIn ? backupNow !== null : backupNow !== (before.get(KEYS.backup) ?? null))
    return `the backup state is wrong after the wipe (${backupNow})`;
  for (const [key, value] of before) {
    const known =
      key === KEYS.library ||
      key === KEYS.leftBy ||
      key === KEYS.backup ||
      key === KEYS.textSizes ||
      key === KEYS.personal ||
      key.startsWith(`${KEYS.setAside}.`);
    if (!known && draftOwner(key) === undefined && !valuesBefore.has(key) && store.getItem(key) !== value) return `${key} changed`;
  }
  // Signing out next, as Delete does, marks nothing as Ana's.
  app.backupOff();
  for (const [key, entry] of Object.entries(parsed(store, KEYS.leftBy)))
    if (Array.isArray(entry) && entry[0] === A) return `after sign-out leadSheetsLeftBy names Ana at ${key}`;
  return null;
}

/** Every seed on both kinds of phone. Throws on the first problem, with the seed that shows it. */
function runSeeds(seeds: number[]) {
  for (const seed of seeds)
    for (const kind of ["existing", "new"] as const) {
      const problem = seededPhone(seed, kind);
      if (problem !== null) throw new Error(`seed ${seed}, ${kind} phone: ${problem} (rerun: SEED=${seed})`);
    }
}

// SEED=<n> runs only that seed.
const ONLY = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: SEEDS }, (_, index) => index + 1);

// The loop is split over a few processes to finish sooner. WIPE_SHARD=<n> is one of them: its seeds only, then what they held.
const SHARDS = 4;
if (process.env.WIPE_SHARD) {
  runSeeds(ONLY.filter((seed) => seed % SHARDS === Number(process.env.WIPE_SHARD)));
  console.log(js(tally));
  process.exit(0);
}

await browserCases();

await check(`seeded loop: ${ONLY.length} random phones, each as an existing and as a new one, the wipe removes exactly Ana's`, async () => {
  if (ONLY.length === 1) runSeeds(ONLY);
  else {
    const shardRun = (shard: number) =>
      new Promise<string>((done, fail) =>
        execFile(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], { env: { ...process.env, WIPE_SHARD: String(shard) } }, (error, stdout, stderr) =>
          error ? fail(new Error(/Error: (.*)/.exec(stderr)?.[1] ?? String(error))) : done(stdout),
        ),
      );
    for (const stdout of await Promise.all(Array.from({ length: SHARDS }, (_, shard) => shardRun(shard)))) {
      const held = JSON.parse(stdout) as typeof tally;
      for (const key of Object.keys(tally) as (keyof typeof tally)[]) tally[key] += held[key];
    }
  }
  console.log(`     ${js(tally)}`);
  if (ONLY.length > 1) {
    assert.ok(tally.mixedPhones > ONLY.length / 4, `a quarter of the phones held values of Ana's and of another account (${tally.mixedPhones})`);
    assert.ok(tally.leftOnly > 0 && tally.anaDrafts > 0, "some phones had Ana signed out, and some held her drafts");
  }
});

console.log(failed ? `check:delete-account-wipe: ${failed} failed` : "check:delete-account-wipe passed");
process.exit(failed ? 1 : 0);
