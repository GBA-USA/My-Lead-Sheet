import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { bandPageReady } from "./nav-band.ts";

/**
 * check:band-mine-link. A setlist added to a band from Setlists > Mine is one band row that Mine keeps showing, and
 * Edit follows the server's `canEdit`. Part 1 runs `src/band-add.ts` in Node: the add against a fake call, the link's
 * reducer and the legacy link. Part 2 is one creator, Sam, on two phones (two browser profiles) on one local Worker.
 * Two band rows are given an old `local_id` in the band's own database, as rows shared before this change have.
 * `SHOTS=<dir>` saves both screens at 390 and 1280 px.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n").slice(0, 8).join(" ") : String(error)}`);
  }
}

type Link = { bandId: string; setlistId: string; state: "adding" | "linked"; own?: Record<string, number> };
type Entry = { id: number; name: string; songRefs: string[]; band?: Link; copy?: { id: string; canSendOn: boolean } };
type Row = { setlistId: string; name: string; songIds: string[]; rev: number; localId?: number | null; linkedFrom?: number; canEdit?: boolean };
type Library = { songs: { songId: string; localId?: number | null; linkedFrom?: number }[]; setlists: Row[]; aliases?: Record<string, string> };

// ---------------------------------------------------------------- Part 1: Node

const memory = new Map<string, string>();
const localStorage = {
  get length() {
    return memory.size;
  },
  key: (index: number) => [...memory.keys()][index] ?? null,
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, String(value)),
  removeItem: (key: string) => void memory.delete(key),
  clear: () => memory.clear(),
};
Object.assign(globalThis, { localStorage });

type AddModule = {
  linkAfter(link: Link, event: object): Link | null;
  legacyLink(bandId: string, row: Row, library: Library, mine: Entry[]): { id: number; band: Link; name: string; refs: string[]; aside?: string } | null;
  settle(input: object): { writes: ({ id: number; band?: Link | null; refs?: string[]; gone?: true } & Record<string, unknown>)[]; unlinked: string[] };
  addSetlistToBand(deps: object, input: object): Promise<{ kind: string; reason?: string; why?: string; row?: Row; own?: Record<string, number> }>;
};
const unitDir = mkdtempSync(join(tmpdir(), "check-band-mine-link-unit-"));
let loaded: Promise<AddModule> | null = null;
/** Bundled inside a case, so a tree without the file fails each case by name. */
const bandAdd = () =>
  (loaded ??= (async () => {
    const bundled = await build({
      stdin: { contents: `export * from "./src/band-add.ts"; export { ApiError } from "./src/sign-in-methods.ts";`, resolveDir: root, loader: "ts" },
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      jsx: "automatic",
      loader: { ".css": "empty" },
      logLevel: "silent",
    });
    const file = join(unitDir, "band-add.mjs");
    writeFileSync(file, bundled.outputFiles[0].text);
    return (await import(pathToFileURL(file).href)) as AddModule;
  })());

const link = (state: Link["state"], more: Partial<Link> = {}): Link => ({ bandId: "band_a", setlistId: "setlist_op", state, ...more });
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: ({ id: number } & Record<string, unknown>)[] };
const content = (id: number) => {
  const { id: _id, ...song } = seed.songs.find((item) => item.id === id)!;
  return song;
};
const chart = (id: number, more: object = {}) => ({ ...content(id), id, ref: `local/${id}`, ...more });

await check("add-unit: songs then the setlist, the same ids on a retry, a blocked setlist sends nothing", async () => {
  const { addSetlistToBand } = await bandAdd();
  let lose = true;
  const calls: { path: string; shareId: string }[] = [];
  const call = async (path: string, body: { shareId: string; song?: object; songIds?: string[]; name?: string }) => {
    calls.push({ path: path.split("/").at(-1)!, shareId: body.shareId });
    if (body.song) return { songId: `band-${body.shareId.split(".")[1]}` };
    if (lose) throw new TypeError("Failed to fetch");
    return { setlistId: "setlist_op", name: body.name, songIds: body.songIds, rev: 1 };
  };
  const input = { bandId: "band_a", shareId: "op", choice: "private", setlist: { id: 9, name: "Set", songRefs: ["local/2", "local/1"] }, songs: [chart(1), chart(2)] };
  const lost = await addSetlistToBand({ call, stillMe: () => true }, input);
  assert.deepEqual([lost.kind, lost.why], ["failed", "no-signal"]);
  const first = calls.splice(0);
  assert.deepEqual(first, [{ path: "share-song", shareId: "op.2" }, { path: "share-song", shareId: "op.1" }, { path: "share-setlist", shareId: "op" }]);
  lose = false;
  const added = await addSetlistToBand({ call, stillMe: () => true }, input);
  assert.deepEqual(calls.splice(0), first, "the retry sends the same calls with the same ids");
  assert.deepEqual([added.kind, added.row?.songIds, added.own], ["added", ["band-2", "band-1"], { "band-2": 2, "band-1": 1 }]);
  const blocked: [string, object][] = [
    ["private-song", { ...input, songs: [chart(1), chart(2, { copy: { id: "c", canSendOn: false } })] }],
    ["other-band", { ...input, setlist: { ...input.setlist, songRefs: ["local/1", "band_b/song_1"] } }],
    ["private-setlist", { ...input, setlist: { ...input.setlist, copy: { id: "c", canSendOn: false } } }],
    ["in-band", { ...input, setlist: { ...input.setlist, band: link("linked") } }],
  ];
  for (const [reason, refused] of blocked) assert.deepEqual(await addSetlistToBand({ call, stillMe: () => true }, refused), { kind: "blocked", reason });
  assert.equal((await addSetlistToBand({ call, stillMe: () => false }, input)).why, "switched");
  assert.deepEqual(calls, [], "no blocked add, and none after an account switch, sends anything");
});

await check("link-unit: only a server answer moves a link", async () => {
  const { linkAfter, settle: settleRead } = await bandAdd();
  const own = { s1: 1 };
  assert.deepEqual(linkAfter(link("adding"), { kind: "added", own }), link("linked", { own }));
  assert.equal(linkAfter(link("adding"), { kind: "refused" }), null);
  assert.deepEqual(linkAfter(link("linked"), { kind: "refused" }), link("linked"), "a late refusal never unlinks a row that landed");
  assert.equal(linkAfter(link("adding"), { kind: "library", holds: true, asked: false })?.state, "linked", "the row is there, so the lost reply was a yes");
  assert.deepEqual(linkAfter(link("adding"), { kind: "library", holds: false, asked: false }), link("adding"));
  assert.deepEqual(linkAfter(link("linked"), { kind: "library", holds: false, asked: false }), link("linked"), "a read sent before the add landed judges nothing");
  assert.equal(linkAfter(link("linked"), { kind: "library", holds: false, asked: true }), null);
  assert.equal(linkAfter(link("linked"), { kind: "left" }), null);
  const mine: Entry[] = [{ id: 9, name: "Set", songRefs: ["band_a/s1", "band_a/s2"], band: link("linked", { own }) }, { id: 8, name: "Else", songRefs: [], band: link("linked", { bandId: "band_b", setlistId: "x" }) }];
  const read = { bandId: "band_a", mine, ownSongs: new Set([1]), asked: new Set(["setlist_op"]), legacy: true };
  const gone = settleRead({ ...read, library: { songs: [], setlists: [] } });
  assert.deepEqual(gone, { writes: [{ id: 9, band: null, refs: ["local/1", "band_a/s2"] }], unlinked: ["Set"] }, "its own song comes back, and the other band's setlist is not touched");
  const row = { setlistId: "setlist_op", name: "New", songIds: ["s2"], rev: 4 };
  const twice = settleRead({ ...read, mine: [...mine, { ...mine[0], id: 10 }], library: { songs: [], setlists: [row] } });
  assert.deepEqual([twice.writes[0].name, twice.writes[0].refs, twice.writes[1], twice.unlinked], ["New", ["band_a/s2"], { id: 10, gone: true }, []]);
  // A song the creator added in the band from another of their setlists there comes back as its own song too.
  const other: Entry = { id: 7, name: "Other", songRefs: ["band_a/s3"], band: link("linked", { setlistId: "setlist_b", own: { s3: 3 } }) };
  const both = settleRead({ ...read, mine: [mine[0], other], library: { songs: [], setlists: [{ ...row, songIds: ["s3", "s1"] }, { ...row, setlistId: "setlist_b", songIds: ["s3"] }] } });
  assert.deepEqual(both.writes[0].band?.own, { s3: 3, s1: 1 });
});

await check("legacy-unit: a row with linkedFrom links by ids, and a difference is kept aside", async () => {
  const { legacyLink } = await bandAdd();
  const library: Library = { songs: [{ songId: "s1", linkedFrom: 1 }, { songId: "s2", linkedFrom: 2 }, { songId: "s3" }], setlists: [] };
  const row: Row = { setlistId: "r1", name: "Set", songIds: ["s1", "s2"], rev: 3, linkedFrom: 9 };
  const same = legacyLink("band_a", row, library, [{ id: 9, name: "Set", songRefs: ["local/1", "local/2"] }]);
  assert.deepEqual(same, { id: 9, band: { bandId: "band_a", setlistId: "r1", state: "linked", own: { s1: 1, s2: 2 } }, name: "Set", refs: ["band_a/s1", "band_a/s2"] });
  const aside = (entry: Partial<Entry>, on = row) => legacyLink("band_a", on, library, [{ id: 9, name: "Set", songRefs: ["local/1", "local/2"], ...entry }])?.aside;
  assert.equal(aside({ songRefs: ["local/2", "local/1"] }), "Set · mine", "another order differs");
  assert.equal(aside({ name: "Other" }), "Other · mine", "another name differs");
  assert.equal(aside({ songRefs: ["local/1", "local/2", "local/7"] }), "Set · mine", "a song the band lacks differs");
  assert.ok(aside({ name: "N".repeat(60) })!.length <= 60, "the name stays within its limit");
  const none = (entry: Partial<Entry>, on = row) => assert.equal(legacyLink("band_a", on, library, [{ id: 9, name: "Set", songRefs: [], ...entry }]), null);
  none({ band: link("linked") });
  none({ id: 8 });
  none({}, { ...row, linkedFrom: undefined });
});

await check("no-local-id: no phone code names localId, and the Worker only in the table text, the null and linkedFrom", () => {
  const lines = (folder: string) =>
    (readdirSync(join(root, folder), { recursive: true }) as string[])
      .filter((file) => /\.tsx?$/.test(file) && !file.split(sep).some((part) => part === ".wrangler" || part === "node_modules"))
      .flatMap((file) => readFileSync(join(root, folder, file), "utf8").split(/\r?\n/).map((text, at) => ({ where: `${relative(root, join(root, folder, file))}:${at + 1}`, text })))
      .filter(({ text }) => /\blocalId\b|\blocal_id\b/.test(text));
  assert.deepEqual(lines("src").map(({ where }) => where), []);
  const allowed = [/\blocal_id INTEGER\b/, /\blocal_id: number \| null;/, /\blocalId: null\b/, /linkedFrom: row\.local_id\b/];
  assert.deepEqual(lines("worker").filter(({ text }) => !allowed.some((rule) => rule.test(text))).map(({ where }) => where), []);
});
rmSync(unitDir, { recursive: true, force: true, maxRetries: 5 });

// ---------------------------------------------------------------- Part 2: two phones on one Worker

const LIB = "leadSheetsLibraryV2";
const LIBRARY = "/api/bands/library";
const SHARE = `${LIBRARY}/share-setlist`;
const SHARE_SONG = `${LIBRARY}/share-song`;
const OFFLINE = "Can't reach the server. Check your connection and try again.";
/** Logs a page's API calls. It can lose one reply after it landed, hold one that landed, never answer, or refuse. */
const SPY = `(() => {
  const real = window.fetch.bind(window);
  window.__calls = []; window.__lose = null; window.__hold = null; window.__hang = null; window.__refuse = null;
  window.fetch = async (input, init) => {
    const path = new URL(typeof input === "string" ? input : (input.url ?? String(input)), location.href).pathname;
    window.__calls.push(path);
    if (window.__hang === path) return new Promise((_, stop) => init?.signal?.addEventListener("abort", () => stop(new DOMException("", "AbortError"))));
    if (window.__refuse?.path === path) return new Response(JSON.stringify({ error: window.__refuse.reason }), { status: window.__refuse.status, headers: { "content-type": "application/json" } });
    const reply = await real(input, init);
    if (window.__hold === path) await new Promise(() => {});
    if (window.__lose === path) { window.__lose = null; throw new TypeError("Failed to fetch"); }
    return reply;
  };
})();`;

const stateDir = mkdtempSync(join(tmpdir(), "check-band-mine-link-"));
let apiBase = "";
const [site, secondSite] = await Promise.all([openSite(root, "check-band-mine-link", () => apiBase), openSite(root, "check-band-mine-link-2", () => apiBase)]);
const origin = site.origin.replace("127.0.0.1", "localhost");
const vars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1", MY_SONGS_PER_ACCOUNT: "1" };
let api = await startApi(vars, stateDir);
apiBase = api.base;
type Player = Awaited<ReturnType<typeof passwordPlayer>>;

async function phoneOf(on: Site) {
  const app = await appPage(on);
  await on.send("Page.addScriptToEvaluateOnNewDocument", { source: SPY });
  await on.send("Network.enable");
  const signIn = async (player: Player) => {
    const [name, ...value] = player.cookie.split("=");
    await on.send("Network.setCookie", { name, value: value.join("="), url: origin, httpOnly: true });
  };
  const go = async (hash: string, ready: string, what: string) => {
    await on.evaluate(`void (location.hash = "#/songs")`);
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await on.evaluate(`void (location.hash = ${js(hash)})`);
    await app.until(ready, what, 15000);
  };
  const page = (bandId: string) => `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;
  const openBand = (bandId: string) => go(`#/band/${bandId}`, `${bandPageReady(bandId)} && !${page(bandId)}.textContent.includes("Loading")`, "the band page");
  /** Setlists, once a sync begun by this opening has read every band and settled Mine. */
  const openSetlists = async (reads = 2) => {
    await on.evaluate(`void (window.__calls = [])`);
    await go("#/setlists", `!!document.querySelector(".setlists-mine") && window.__calls.filter((path) => path === ${js(LIBRARY)}).length >= ${reads}`, "Setlists and its band reads");
    await app.until(`document.querySelector(".shared-setlists")?.dataset.ready === "true"`, "Shared with me", 15000);
    await settle(400);
  };
  const mine = () =>
    on.evaluate<Entry[]>(`JSON.parse(localStorage.getItem(${js(LIB)}) ?? '{"setlists":[]}').setlists.map(({ songIds, refs, ...rest }) => ({ ...rest, songRefs: refs ?? songIds.map((id) => "local/" + id) }))`);
  const entry = async (id: number) => (await mine()).find((item) => item.id === id);
  const SECTION = (name: string) => `document.querySelector(${js(`.setlists-mine section.setlist[aria-label="${name}"]`)})`;
  const tag = (name: string) => on.evaluate<string>(`[...(${SECTION(name)}?.querySelectorAll(".setlist-from") ?? [])].map((el) => el.textContent.trim()).join("|")`);
  const menu = async (element: string, item: string) => {
    await on.evaluate(`${element}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
    await app.until(`!!document.querySelector(".hold-menu .hold-menu-item")`, "the row menu", 5000);
    const items = await app.texts(".hold-menu .hold-menu-item");
    assert.ok(items.includes(item), `${item} in the menu (${js(items)})`);
    await app.click(item, `document.querySelector(".hold-menu")`);
  };
  const backUp = () => on.evaluate(`void document.dispatchEvent(new Event("visibilitychange"))`);
  const offline = (off: boolean) => on.send("Network.emulateNetworkConditions", { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const calls = (path: string) => on.evaluate<number>(`window.__calls.filter((item) => item === ${js(path)}).length`);
  return { on, app, page, signIn, openBand, openSetlists, mine, entry, SECTION, tag, menu, backUp, offline, calls };
}

const pageErrors: string[] = [];
try {
  const [one, two] = [await phoneOf(site), await phoneOf(secondSite)];
  const { app } = one;
  const [sam, mike] = await Promise.all([passwordPlayer(apiBase, origin, "Sam Rivera", "samrivera"), passwordPlayer(apiBase, origin, "Mike Keys", "mikekeys")]);
  const ok = async (who: Player, path: string, body: object) => {
    const reply = await who.call(path, body as never, { "X-Song-Shape": "chordpro" });
    assert.equal(reply.status, 200, `${path} answers 200 (${js(reply.body)})`);
    return reply.body as Record<string, any>;
  };
  const band = async (name: string) => {
    const bandId = (await ok(sam, "/api/bands/create", { name })).bandId as string;
    await ok(mike, "/api/bands/join", { code: (await ok(sam, "/api/codes", { kind: "band", bandId })).code });
    return bandId;
  };
  const [porch, side] = [await band("Porch Band"), await band("Side Band")];
  const mikes = (await ok(mike, "/api/bands/create", { name: "Mike Band" })).bandId as string;
  const lib = async (bandId: string, who = sam) => (await ok(who, LIBRARY, { bandId })) as unknown as Library;
  const row = async (bandId: string, name: string) => (await lib(bandId)).setlists.find((item) => item.name === name);

  const songId = async (bandId: string, id: number) => (await ok(sam, SHARE_SONG, { bandId, song: content(id), choice: "private" })).songId as string;
  const [first, second] = [await songId(porch, 1), await songId(porch, 2)];
  const setlist = async (bandId: string, name: string, songIds: string[]) => (await ok(sam, SHARE, { bandId, name, songIds, tags: [], choice: "private" })).setlistId as string;
  const old = await setlist(porch, "Old set", [first, second]);
  const differs = await setlist(porch, "Differ set", [first, second]);
  await setlist(side, "Side set", [await songId(side, 3)]);
  await api.worker.dispose();
  let rewritten = 0;
  for (const name of (readdirSync(stateDir, { recursive: true }) as string[]).filter((file) => file.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(stateDir, name));
    if (db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'band_setlists'`).get()) {
      for (const [table, key, id, local] of [["band_setlists", "setlist_id", old, 911], ["band_setlists", "setlist_id", differs, 912], ["band_songs", "song_id", first, 1], ["band_songs", "song_id", second, 2]] as const)
        rewritten += Number(db.prepare(`UPDATE ${table} SET local_id = ? WHERE ${key} = ?`).run(local, id).changes);
    }
    db.close();
  }
  assert.equal(rewritten, 4, "two songs and two setlists as an older build shared them");
  api = await startApi(vars, stateDir);
  apiBase = api.base;
  for (const player of [sam, mike]) Object.assign(player, { base: api.base });

  await one.signIn(sam);
  await one.on.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.library();
  await app.until(`JSON.parse(localStorage.getItem("leadSheetsBackupV2") ?? "{}").account === ${js(sam.userId)}`, "Sam's backup on this phone", 15000);
  await one.on.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem(${js(LIB)}));
    lib.setlists.push(
      { id: 901, name: "New set", songIds: [4, 5] }, { id: 902, name: "Once set", songIds: [4] }, { id: 903, name: "Gig set", songIds: [5] },
      { id: 904, name: "Slow set", songIds: [6] }, { id: 905, name: "Quiet set", songIds: [7] }, { id: 906, name: "Plain set", songIds: [8] },
      { id: 911, name: "Old set", songIds: [1, 2] }, { id: 912, name: "Differ set", songIds: [1, 2, 3] });
    localStorage.setItem(${js(LIB)}, JSON.stringify(lib));
  })()`);
  await one.on.send("Page.reload");
  await app.library();

  const ROW = (phone: typeof one, bandId: string, name: string) => `${phone.page(bandId)}?.querySelector(${js(`.band-setlist-row[data-name="${name}"]`)})`;
  const editOn = async (phone: typeof one, bandId: string, name: string) => {
    await phone.openBand(bandId);
    await phone.app.until(`!!${ROW(phone, bandId, name)}?.classList.contains("hold-menu-row")`, `${name} as a row Sam may change`);
    await phone.menu(ROW(phone, bandId, name), "Edit");
    await phone.app.until(`[...(${phone.page(bandId)}?.querySelectorAll(".band-setlist-view button") ?? [])].some((b) => b.textContent.trim() === "Done")`, `${name}, opened with Edit on`);
  };
  const SHEET = `document.querySelector(".band-assign[role=dialog]")`;
  const PICK = (name: string) => `[...(${SHEET}?.querySelectorAll(".band-assign-row") ?? [])].find((b) => b.querySelector(".band-assign-name").textContent.trim() === ${js(name)})`;
  const openCreator = async (bandId: string, phone = one) => {
    await phone.openBand(bandId);
    await phone.app.until(`[...${phone.page(bandId)}.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ Add setlist")`, "+ Add setlist");
  };
  const openSheet = async (bandId: string, phone = one) => {
    await openCreator(bandId, phone);
    await phone.app.click("+ Add setlist", phone.page(bandId));
  };
  const tap = (name: string, phone = one) => phone.on.evaluate(`${PICK(name)}.click()`);
  const added = (name: string, phone = one) => phone.app.until(`document.querySelector(".band-setlists-notice")?.textContent.trim() === ${js(`Added ${name}.`)}`, `Added ${name}.`, 10000);
  const add = async (name: string) => {
    await openSheet(porch);
    await tap(name);
    await added(name);
  };
  const problem = (words: string, ms = 8000, phone = one) => phone.app.until(`${SHEET}?.querySelector("[role=alert]")?.textContent.trim() === ${js(words)}`, `the words "${words}"`, ms);
  const picked = (name: string, phone = one) => phone.on.evaluate<{ off: boolean; state: string }>(`({ off: ${PICK(name)}.disabled, state: ${PICK(name)}.querySelector(".band-assign-state").textContent.trim() })`);
  const named = async (bandId: string, name: string) => (await lib(bandId)).setlists.filter((item) => item.name === name).length;
  const UNLINKED = `(document.querySelector(".setlists-unlinked")?.textContent ?? "").trim()`;
  const legacyBefore = await lib(porch);

  await check("edit-on-both: Edit shows on the creator's legacy row and new row, in two bands", async () => {
    await editOn(one, porch, "Old set");
    await editOn(one, side, "Side set");
  });

  await check("legacy-link: a row the old follow made links on the first read, in place, with nothing kept aside", async () => {
    await one.openSetlists();
    const entry = await one.entry(911);
    assert.deepEqual([entry?.band?.bandId, entry?.band?.setlistId, entry?.band?.state], [porch, old, "linked"]);
    assert.deepEqual(entry?.songRefs, [`${porch}/${first}`, `${porch}/${second}`]);
    assert.equal(await one.tag("Old set"), "In Porch Band");
    assert.equal((await one.mine()).filter((item) => item.name.startsWith("Old set")).length, 1);
  });

  await check("legacy-differs: what Mine had is kept as its own setlist, and the band row is unchanged", async () => {
    const mine = await one.mine();
    assert.equal(mine.find((item) => item.id === 912)?.band?.setlistId, differs);
    const aside = mine.filter((item) => item.name === "Differ set · mine");
    assert.deepEqual(aside.map((item) => [item.songRefs, item.band]), [[["local/1", "local/2", "local/3"], undefined]]);
    assert.deepEqual(await lib(porch), legacyBefore, "nothing was sent to the band");
  });

  await check("old-script-inert: every reply has localId null, and linkedFrom reaches the sharer alone", async () => {
    const [own, theirs] = [await lib(porch), await lib(porch, mike)];
    for (const item of [...own.songs, ...own.setlists, ...theirs.songs, ...theirs.setlists]) assert.equal(item.localId, null);
    assert.deepEqual(own.setlists.map((item) => item.linkedFrom), [911, 912]);
    assert.ok(![...theirs.songs, ...theirs.setlists].some((item) => "linkedFrom" in item), "a member is told no own ids");
  });

  await check("add-links: one new band row, and the same entry in the same place in Mine, tagged", async () => {
    const before = await one.mine();
    await add("New set");
    await one.openSetlists();
    const [after, there] = [await one.mine(), await row(porch, "New set")];
    assert.equal(await named(porch, "New set"), 1);
    assert.deepEqual(after.map((item) => item.id), before.map((item) => item.id), "no entry more, none moved");
    const linked = after.find((item) => item.id === 901)!;
    assert.deepEqual([linked.band?.state, linked.band?.setlistId, linked.songRefs], ["linked", there!.setlistId, there!.songIds.map((id) => `${porch}/${id}`)]);
    assert.equal(await one.tag("New set"), "In Porch Band");
    assert.equal(await site.evaluate(`${one.SECTION("New set")}.textContent.includes("Missing")`), false, "its songs show");
  });

  await check("add-once: a lost reply, then Try again, makes one band row", async () => {
    await openSheet(porch);
    await site.evaluate(`void (window.__lose = ${js(SHARE)})`);
    await tap("Once set");
    await problem(OFFLINE);
    assert.deepEqual(await picked("Once set"), { off: false, state: "Try again" });
    await tap("Once set");
    await added("Once set");
    assert.equal(await named(porch, "Once set"), 1);
    assert.equal((await one.entry(902))?.band?.setlistId, (await row(porch, "Once set"))!.setlistId);
  });

  await check("refusal-lines: each refusal says its own words; a final one leaves the setlist plain", async () => {
    await openSheet(porch);
    const refuse = async (status: number, reason: string, words: string, state: "adding" | undefined) => {
      await site.evaluate(`void (window.__refuse = ${js({ path: SHARE, status, reason })})`);
      await tap("Plain set");
      await problem(words);
      await app.until(`!${PICK("Plain set")}.disabled`, "the row on again");
      assert.equal((await one.entry(906))?.band?.state, state, `${reason} leaves the entry ${state ?? "plain"}`);
    };
    await refuse(401, "signed-out", "You're signed out. Sign in and try again.", "adding");
    await refuse(500, "broken", OFFLINE, "adding");
    await refuse(403, "not-creator", "Only a band's creator can add setlists to it.", undefined);
    await refuse(404, "not-found", "That setlist was taken out of the band. It is yours alone again.", undefined);
    await refuse(400, "bad-request", "The band didn't take the setlist. Try again later.", undefined);
    await site.evaluate(`void (window.__refuse = null)`);
    assert.equal(await named(porch, "Plain set"), 0);
  });

  await check("add-survives-reload: the entry reads Adding with Try again, and the retry makes one row", async () => {
    const before = (await lib(porch)).songs.length;
    await openSheet(porch);
    await site.evaluate(`void (window.__calls = [], window.__hold = ${js(SHARE_SONG)})`);
    await tap("Slow set");
    await app.until(`window.__calls.includes(${js(SHARE_SONG)})`, "the first request");
    await settle(300);
    await site.send("Page.reload");
    await app.library();
    await one.openSetlists();
    assert.equal(await one.tag("Slow set"), "Adding to Porch Band. No answer yet.");
    await app.click("Try again", one.SECTION("Slow set"));
    await app.until(`${one.SECTION("Slow set")}?.textContent.includes("In Porch Band")`, "the entry linked");
    assert.equal(await named(porch, "Slow set"), 1);
    assert.equal((await lib(porch)).songs.length, before + 1, "its one song is in the band once");
  });

  await check("one-truth: a rename in the band shows in Mine, Mine sends no edit, and its Edit goes to the band", async () => {
    const there = (await row(porch, "New set"))!;
    await ok(sam, `${LIBRARY}/edit-setlist`, { bandId: porch, setlistId: there.setlistId, base: there.rev, name: "Renamed set", songIds: [...there.songIds].reverse(), tags: [] });
    await one.openSetlists();
    assert.equal(await one.tag("Renamed set"), "In Porch Band");
    const entry = (await one.entry(901))!;
    assert.deepEqual([entry.name, entry.songRefs], ["Renamed set", [...there.songIds].reverse().map((id) => `${porch}/${id}`)]);
    assert.equal((await one.mine()).filter((item) => item.band?.setlistId === there.setlistId).length, 1);
    await site.evaluate(`${one.SECTION("Renamed set")}.querySelector(".setlist-name-btn").click()`);
    await app.until(`location.hash === ${js(`#/band/${porch}?s=setlists&set=${there.setlistId}`)} && !!${one.page(porch)}?.querySelector(".band-setlist-name-edit")`, "the band's setlist, with Edit on");
    assert.equal(await site.evaluate(`!!document.querySelector(".setlist-builder")`), false, "no builder on this phone's copy");
    assert.equal(await one.calls(`${LIBRARY}/edit-setlist`), 0);
  });

  await check("second-phone: the same account on an empty profile shows the linked entry after one sync", async () => {
    await one.backUp();
    const inBackup = async () => js((await ok(sam, "/api/backup", { since: 0, changes: [] })).rows).includes("Renamed set");
    for (const end = Date.now() + 8000; !(await inBackup()); await settle(200)) assert.ok(Date.now() < end, "phone one's backup reaches the server");
    await two.signIn(sam);
    const before = [await lib(porch), await lib(side)];
    await two.on.send("Page.navigate", { url: `${origin}/#/setlists` });
    await two.app.until(`${two.SECTION("Renamed set")}?.textContent.includes("In Porch Band") ?? false`, "Renamed set, In Porch Band", 15000);
    await two.openSetlists();
    const [here, there] = [await two.mine(), await one.mine()];
    assert.deepEqual(here.filter((item) => item.band).map((item) => [item.id, item.band]), there.filter((item) => item.band).map((item) => [item.id, item.band]));
    assert.deepEqual([await lib(porch), await lib(side)], before, "opening Setlists there changed neither band");
  });

  await check("fresh-phone: Edit shows on both bands on the new phone", async () => {
    await editOn(two, porch, "Old set");
    await editOn(two, side, "Side set");
  });

  await check("unlink-on-remove: removed elsewhere, the entry stays in Mine, plain, with its own songs, and says so once", async () => {
    const there = (await row(porch, "Renamed set"))!;
    await ok(sam, `${LIBRARY}/unshare-setlist`, { bandId: porch, setlistId: there.setlistId });
    await one.openSetlists();
    assert.equal(await site.evaluate(UNLINKED), "Renamed set is no longer in Porch Band. It is yours alone again.");
    const entry = (await one.entry(901))!;
    assert.deepEqual([entry.name, entry.band, entry.songRefs], ["Renamed set", undefined, ["local/5", "local/4"]]);
    await one.openSetlists();
    assert.equal(await site.evaluate(UNLINKED), "", "the words are said once");
  });

  await check("no-unlink-offline: no signal and an emptied cache leave the entry linked and readable", async () => {
    const before = await one.mine();
    await one.offline(true);
    try {
      await one.openSetlists(0);
      assert.equal(await one.tag("Once set"), "In Porch Band");
      await site.evaluate(`new Promise((done, fail) => {
        const open = indexedDB.open("mls-phone");
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const names = [...open.result.objectStoreNames];
          const clear = open.result.transaction(names, "readwrite");
          for (const name of names) clear.objectStore(name).clear();
          clear.oncomplete = () => { open.result.close(); done(); };
        };
      })`);
      await one.openSetlists(0);
      assert.equal(await one.tag("Once set"), "In your band");
      assert.equal(await site.evaluate(`${one.SECTION("Once set")}.textContent.includes("Missing")`), false, "its songs still read");
      assert.deepEqual(await one.mine(), before, "nothing in Mine moved");
    } finally {
      await one.offline(false);
    }
    await one.openSetlists();
    assert.deepEqual((await one.mine()).filter((item) => item.band).map((item) => item.id), before.filter((item) => item.band).map((item) => item.id));
  });

  const deleteMenu = async (name: string) => {
    await one.menu(`${one.SECTION(name)}.querySelector(".setlist-name-btn")`, "Delete setlist");
    assert.equal(await app.text(".hold-menu-ask"), `Delete ${name}? It is also Porch Band's setlist.`);
    assert.deepEqual(await app.texts(".hold-menu-panel button"), ["Delete for the band too", "Keep it in the band", "Cancel"]);
  };
  const answer = (words: string) => app.click(words, `document.querySelector(".hold-menu")`);

  await check("delete-asks: Cancel, Keep it in the band, a refused delete and Delete for the band too", async () => {
    await one.openSetlists();
    await deleteMenu("Slow set");
    await answer("Cancel");
    assert.equal((await one.entry(904))?.band?.state, "linked");
    const before = await row(porch, "Slow set");
    await deleteMenu("Slow set");
    await answer("Keep it in the band");
    await app.until(`!${one.SECTION("Slow set")}`, "Slow set to leave Mine");
    assert.deepEqual(await row(porch, "Slow set"), before, "the band row is untouched");
    await deleteMenu("Once set");
    await site.evaluate(`void (window.__refuse = ${js({ path: `${LIBRARY}/unshare-setlist`, status: 500, reason: "broken" })})`);
    await answer("Delete for the band too");
    await app.until(`document.querySelector(".hold-menu [role=alert]")?.textContent.trim() === ${js(OFFLINE)}`, "the words for a delete that did not land");
    assert.ok((await one.entry(902))?.band && (await row(porch, "Once set")), "nothing went");
    await site.evaluate(`void (window.__refuse = null)`);
    await answer("Delete for the band too");
    await app.until(`!${one.SECTION("Once set")}`, "Once set to leave Mine");
    assert.deepEqual([await row(porch, "Once set"), await one.entry(902)], [undefined, undefined]);
    await one.openSetlists();
    assert.deepEqual([await one.entry(902), await one.entry(904)], [undefined, undefined], "a later read brings neither back");
  });

  await check("remove-words: it stays in Setlists only for a caller whose Mine shows it", async () => {
    await one.openBand(porch);
    const ask = async (name: string) => {
      await app.until(`!!${ROW(one, porch, name)}?.classList.contains("hold-menu-row")`, name);
      await one.menu(ROW(one, porch, name), "Remove from this band");
      return app.text(".band-page .hold-menu-ask");
    };
    assert.equal(await ask("Slow set"), "Remove Slow set from Porch Band? This deletes it for everyone in the band.");
    await answer("Cancel");
    assert.equal(await ask("Old set"), "Remove Old set from Porch Band? It stays in your Setlists.");
    await answer("Yes, remove");
    await app.until(`!${ROW(one, porch, "Old set")}`, "Old set to leave the band");
    const entry = await one.entry(911);
    assert.deepEqual([entry?.name, entry?.band, entry?.songRefs], ["Old set", undefined, ["local/1", "local/2"]]);
  });

  await check("plan-gig-pick: a gig planned from a Mine setlist points at the band row the add returned", async () => {
    const plan = `#/band/${porch}/plan/gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
    const OWN = `document.querySelector('.gig-setlist-pick [data-group="mine"] [data-own="903"] button')`;
    await site.evaluate(`void (location.hash = ${js(plan)})`);
    await app.until(`!!${OWN}`, "Gig set under Mine", 15000);
    await site.evaluate(`${OWN}.click()`);
    await app.until(`!!document.querySelector(".gig-setlist-ask .band-library-choice")`, "Private or Public");
    await app.click("Private", `document.querySelector(".gig-setlist-ask")`);
    await app.until(`location.hash.includes("?setlist=")`, "the gig's setlist", 15000);
    const there = (await row(porch, "Gig set"))!;
    assert.equal(await site.evaluate(`location.hash`), `${plan}?setlist=${there.setlistId}`);
    assert.equal((await one.entry(903))?.band?.setlistId, there.setlistId);
  });

  /** On phone two, beside the widths on phone one: its reply that never comes takes the full 15 s. */
  const noSignal = check("no-signal-add: + Add setlist says it needs a signal; a reply that never comes ends in Try again", async () => {
    await openCreator(porch, two);
    await two.offline(true);
    await two.app.click("+ Add setlist", two.page(porch));
    await two.offline(false);
    assert.equal(await two.on.evaluate(`!!${SHEET}`), false);
    assert.equal(await two.app.text(".band-page .band-assign-open + [role=alert]"), "No signal. Adding a setlist needs one.");
    await openSheet(porch, two);
    await two.on.evaluate(`void (window.__hang = ${js(SHARE)})`);
    await tap("Quiet set", two);
    await problem(OFFLINE, 20000, two);
    assert.deepEqual(await picked("Quiet set", two), { off: false, state: "Try again" });
    await two.on.evaluate(`void (window.__hang = null)`);
    await tap("Quiet set", two);
    await added("Quiet set", two);
    assert.equal(await named(porch, "Quiet set"), 1);
  });

  await check("widths: Mine and the band's setlists fit 360 to 1280 px in both themes, 44 px tap boxes", async () => {
    const bad: string[] = [];
    const measure = async (label: string, area: string, show?: string) => {
      for (const width of [360, 390, 768, 884, 1024, 1280]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 1024 });
        for (const theme of ["day", "stage"]) {
          await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}; new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
          bad.push(
            ...(await site.evaluate<string[]>(`(() => {
              const out = document.documentElement.scrollWidth > innerWidth + 1 ? ["scrolls sideways"] : [];
              for (const el of document.querySelector(${js(area)}).querySelectorAll("button, a[href]")) {
                const box = el.getBoundingClientRect();
                if (!box.width) continue;
                if (box.height < 43.5 || box.width < 43.5) out.push("small: " + el.textContent.trim().slice(0, 24) + " " + Math.round(box.width) + "x" + Math.round(box.height));
                if (box.right > innerWidth + 1 || box.left < 8) out.push("off screen or on its edge: " + el.textContent.trim().slice(0, 24));
              }
              return out;
            })()`)).map((what) => `${label} @${width} ${theme}: ${what}`),
          );
          if (shots && show) await site.evaluate(`${show}.scrollIntoView({ block: "center" })`);
          if (shots && (width === 390 || width === 1280)) await app.shot(join(shots, `${label}-${width}-${theme}.png`));
        }
      }
      await site.evaluate(`void delete document.documentElement.dataset.theme`);
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    };
    // One linked entry, one whose add got no answer, and plain ones.
    await openSheet(porch);
    await site.evaluate(`void (window.__refuse = ${js({ path: SHARE, status: 500, reason: "broken" })})`);
    await tap("Plain set");
    await problem(OFFLINE);
    await one.openSetlists();
    assert.equal(await one.tag("Plain set"), "Adding to Porch Band. No answer yet.");
    await measure("mine", ".setlists-mine", one.SECTION("Gig set"));
    await site.evaluate(`void (window.__refuse = null)`);
    await one.openBand(porch);
    await measure("band", ".band-page");
    assert.deepEqual(bad, [], bad.slice(0, 6).join("; "));
  });

  await noSignal;

  await check("account-switch: a second account on the phone is offered none of the first one's setlists or links", async () => {
    // Read as Mike, a member of both: signing out ends Sam's session.
    const before = [await lib(porch, mike), await lib(side, mike)];
    pageErrors.push(...(await app.errors()));
    await app.openMenu();
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "account"`, "the Account sheet");
    await app.click("Sign out", `document.querySelector(".account-sheet[data-step]")`);
    await app.until(`!localStorage.getItem("leadSheetsSignedIn") && document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "signed out", 20000);
    await one.signIn(mike);
    await site.send("Page.reload");
    await app.library();
    await one.openSetlists(3);
    const shown = await app.text(".setlists-mine");
    const sams = ["Renamed set", "Old set", "Differ set", "Gig set", "Quiet set", "Plain set"];
    for (const name of sams) assert.ok(!shown.includes(name), `${name} is not in Mike's Mine`);
    assert.ok(!shown.includes("In Porch Band") && !shown.includes("no longer in"), "no link and no unlink words");
    await openSheet(mikes);
    assert.deepEqual(await app.texts(".band-assign .band-assign-name"), [], "nothing of Sam's to add");
    assert.deepEqual([await lib(porch, mike), await lib(side, mike)], before, "neither band changed");
  });

  await check("no page errors", async () => assert.deepEqual([...pageErrors, ...(await app.errors()), ...(await two.app.errors())], []));
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await Promise.all([site.close(), secondSite.close()]);
  await api.worker.dispose().catch(() => {});
  rmSync(stateDir, { recursive: true, force: true, maxRetries: 5 });
}

if (failed > 0) {
  console.log(`check:band-mine-link: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-mine-link passed");
