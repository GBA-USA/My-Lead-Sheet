import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { bandPageReady } from "./nav-band.ts";
import { passwordKey } from "../src/password.ts";

/**
 * check:band-setlist-manage. Whoever may edit a band setlist adds, removes, reorders and renames its songs on the
 * setlist screen itself and sets each song's key for the band. Each change saves at once, Live stays on screen, and the
 * open setlist has an address and no Back. Part 1 runs the saver in Node: its table, and 500 seeded walks
 * (`SEED=<n>` picks another seed). Part 2 is a band of three on four browser profiles and one local Worker with
 * ACCOUNT_REQUIRED on unless a case says otherwise: Olive made the band and has two phones, Mona and Theo joined.
 * Cases on different phones run side by side, each on its own setlist. `ONLY=<regex>` runs the cases whose name matches, `PART=unit` part 1 alone.
 * `SHOTS=<dir>` saves the open setlist at 390 and 1280 px in both themes, Edit off and on.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  if (only && !only.test(name)) return;
  const from = Date.now();
  try {
    await run();
    console.log(`ok   ${name} (${Date.now() - from} ms)`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n").slice(0, 8).join(" ") : String(error)}`);
  }
}

// ---------------------------------------------------------------- Part 1: Node

type Fields = { name: string; songIds: string[]; tags: string[]; keys: Record<string, number>; choice: string };
type Row = { setlistId: string; rev: number; name: string; songIds: string[]; tags: string[]; keys?: Record<string, number>; sharedAs: string; canEdit?: boolean };
type Wire = { base: number; fields: Fields };
type Saver = { known: Row; want: Fields | null; wire: Wire | null; status: string; why: string };
type SaverModule = {
  startSaver(row: Row): Saver;
  step(saver: Saver, event: object): Saver;
  shownRow(saver: Saver): Row;
  settled(saver: Saver): boolean;
  fieldsOf(row: Row): Fields;
  sameFields(a: Fields, b: Fields): boolean;
  withMove(fields: Fields, from: number, to: number): Fields;
  withSongs(fields: Fields, songIds: string[]): Fields;
  withoutSong(fields: Fields, at: number): Fields;
  withKeyStep(fields: Fields, songId: string, by: 1 | -1): Fields;
  MAX_KEY: number;
};

const unitDir = mkdtempSync(join(tmpdir(), "check-band-setlist-manage-unit-"));
/** Bundled inside a case, so a tree without the file fails that case by name. */
async function bundled<T>(name: string, contents: string): Promise<T> {
  const out = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const file = join(unitDir, `${name}.mjs`);
  writeFileSync(file, out.outputFiles[0].text);
  return (await import(pathToFileURL(file).href)) as T;
}
const saverModule = () => bundled<SaverModule>("saver", `export * from "./src/band-setlist-saver.ts";`);

const START: Row = { setlistId: "setlist_x", rev: 1, name: "Set", songIds: ["a", "b", "c"], tags: ["Rock", "Slow"], keys: { b: 2 }, sharedAs: "private", canEdit: true };
const written = (row: Row, fields: Fields): Row => ({ ...row, rev: row.rev + 1, name: fields.name, songIds: fields.songIds, tags: fields.tags, keys: fields.keys });

await check("saver-table: each row of the plan's table, with keys in the fields", async () => {
  const m = await saverModule();
  const change = (saver: Saver, edit: (fields: Fields) => Fields) => m.step(saver, { kind: "change", edit });
  const swap = (fields: Fields) => m.withMove(fields, 0, 1);
  const keyUp = (fields: Fields) => m.withKeyStep(fields, "a", 1);
  const start = m.startSaver(START);
  assert.deepEqual([start.status, m.settled(start), m.shownRow(start)], ["saved", true, START]);

  // The owner changes the list: it sends at once, with the stored tags, keys and choice.
  const sent = change(start, swap);
  assert.deepEqual(sent.wire, { base: 1, fields: { name: "Set", songIds: ["b", "a", "c"], tags: ["Rock", "Slow"], keys: { b: 2 }, choice: "private" } });
  assert.deepEqual([sent.status, m.shownRow(sent).songIds], ["saving", ["b", "a", "c"]]);
  assert.equal(change(start, (fields) => ({ ...fields })), start, "a change that changes nothing sends nothing");
  assert.equal(change(m.startSaver({ ...START, canEdit: false }), swap).wire, null, "no canEdit, no save");

  // One request at a time: a second change waits, and goes on the new rev once the first lands.
  const two = change(change(sent, keyUp), keyUp);
  assert.equal(two.wire, sent.wire, "the request out stays the one out");
  const landed = m.step(two, { kind: "landed", row: written(START, sent.wire!.fields) });
  assert.deepEqual([landed.status, landed.wire?.base, landed.wire?.fields.keys], ["saving", 2, { a: 2, b: 2 }], "both key steps in one request");
  const done = m.step(landed, { kind: "landed", row: written(landed.known, landed.wire!.fields) });
  assert.deepEqual([done.status, m.settled(done), done.known.rev, m.shownRow(done).keys], ["saved", true, 3, { a: 2, b: 2 }]);

  // Another editor saved first: their row shows, and nothing more goes by itself.
  const other = { ...START, rev: 2, name: "Theirs" };
  const conflict = m.step(two, { kind: "changed", current: other });
  assert.deepEqual([conflict.status, conflict.wire, conflict.want, m.shownRow(conflict)], ["conflict", null, null, other]);
  assert.equal(change(conflict, swap).wire?.base, 2, "the next change goes on their row");

  // This phone's own save landed and its reply was lost.
  const lost = m.step(sent, { kind: "unanswered", why: "no-signal" });
  assert.deepEqual([lost.status, lost.why, m.shownRow(lost).songIds], ["unsent", "no-signal", ["b", "a", "c"]], "the change stays on screen");
  const again = m.step(lost, { kind: "retry" });
  assert.ok(again.wire !== lost.wire, "a new request");
  assert.deepEqual([again.status, again.wire], ["saving", lost.wire], "the same request");
  const own = { ...written(START, sent.wire!.fields), keys: { b: 2, a: 0 } };
  assert.deepEqual([m.step(again, { kind: "changed", current: own }).status, m.step(again, { kind: "changed", current: own }).known], ["saved", own], "read as its own, a key of 0 as none");
  const waiting = change(lost, keyUp);
  assert.deepEqual([waiting.status, waiting.wire, waiting.want?.keys], ["saving", lost.wire, { a: 1, b: 2 }], "a change after no answer resends the same request first");
  const next = m.step(waiting, { kind: "changed", current: own });
  assert.deepEqual([next.status, next.wire?.base, next.wire?.fields.keys], ["saving", 2, { a: 1, b: 2 }], "then sends the change on top of it");
  for (const differs of [{ keys: { b: 3 } }, { tags: ["Rock"] }, { name: "Set 2" }, { songIds: ["b", "c", "a"] }]) assert.equal(m.step(again, { kind: "changed", current: { ...own, ...differs } }).status, "conflict", js(differs));

  // A name the server cleaned is still the name this phone sent.
  const renamed = change(start, (fields) => ({ ...fields, name: "Late\u200b Set " }));
  assert.equal(m.step(renamed, { kind: "changed", current: { ...START, rev: 2, name: "Late Set" } }).status, "saved");

  const gone = m.step(sent, { kind: "refused", status: 404, why: "not-found" });
  assert.deepEqual([gone.status, m.settled(gone), change(gone, swap)], ["gone", true, gone], "gone takes no more changes");
  const barred = m.step(sent, { kind: "refused", status: 403, why: "not-yours" });
  assert.deepEqual([barred.status, barred.why, m.shownRow(barred)], ["refused", "not-yours", { ...START, canEdit: false }], "controls off, the server's row back");

  // A listed song left the band.
  const left = m.step(sent, { kind: "songs", inBand: new Set(["a", "c"]) });
  assert.deepEqual([left.status, left.wire], ["saving", { base: 1, fields: { ...sent.wire!.fields, songIds: ["a", "c"], keys: {} } }], "dropped with its key");
  const leftDone = m.step(left, { kind: "landed", row: written(START, left.wire!.fields) });
  assert.deepEqual([leftDone.status, leftDone.why], ["saved", "songs-left"], "and says so");
  assert.equal(m.step(sent, { kind: "songs", inBand: new Set(["a", "b", "c"]) }).status, "refused", "nothing to drop ends it, not a loop");

  // A library read waits for this phone's own change, and an older one never wins.
  assert.equal(m.step(sent, { kind: "library", row: other }), sent);
  assert.equal(m.step(lost, { kind: "library", row: other }), lost);
  assert.deepEqual(m.step(start, { kind: "library", row: other }).known, other);
  assert.equal(m.step(done, { kind: "library", row: other }), done, "rev 2 after rev 3");
  assert.equal(m.step(start, { kind: "library", row: null }).status, "gone");
  // A reply nothing waits for changes nothing.
  for (const event of [{ kind: "landed", row: other }, { kind: "changed", current: other }, { kind: "unanswered", why: "no-signal" }, { kind: "refused", status: 404, why: "" }, { kind: "retry" }]) assert.equal(m.step(start, event), start, event.kind);
});

await check("saver-fields: a removed song takes its key, a key stops at 11 and a key back to 0 has no entry", async () => {
  const m = await saverModule();
  const fields = m.fieldsOf(START);
  assert.deepEqual(m.withoutSong(fields, 1), { ...fields, songIds: ["a", "c"], keys: {} });
  assert.deepEqual(m.withoutSong(fields, 0).keys, { b: 2 });
  assert.deepEqual(m.withSongs(fields, ["d", "a", "d"]).songIds, ["a", "b", "c", "d"]);
  let up = fields;
  for (let i = 0; i < 20; i += 1) up = m.withKeyStep(up, "a", 1);
  assert.equal(up.keys.a, m.MAX_KEY);
  assert.deepEqual(m.withKeyStep(m.withKeyStep(fields, "b", -1), "b", -1).keys, {});
});

/** A small seeded generator (mulberry32), so a red walk runs again from its printed seed. */
function randomOf(seed: number) {
  let at = seed >>> 0;
  return () => {
    at = (at + 0x6d2b79f5) >>> 0;
    let t = Math.imul(at ^ (at >>> 15), 1 | at);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEED = Number(process.env.SEED ?? 20261229);
const WALKS = 500;
type Reading = "ours" | "naive" | "deaf" | "blind";

/**
 * One walk against a server that keeps a rev. A request may be answered, land with its reply lost, or time out and land
 * later or never. Another editor writes in between, and library reads arrive old. Answers the first property broken, or "".
 */
function walk(m: SaverModule, seed: number, reading: Reading): string {
  const random = randomOf(seed);
  const pick = (n: number) => Math.floor(random() * n);
  let row: Row = { ...START };
  let saver = m.startSaver(row);
  const applied: { by: "me" | "other"; rev: number; fields: Fields }[] = [];
  const shown = new Set([row.rev]);
  let newest: Fields | null = null;
  let out: Wire | null = null;
  const late: Wire[] = [];
  const reads: Row[] = [];
  let broken = "";
  const breaks = (what: string) => (broken ||= what);
  const land = (wire: Wire): object => {
    if (wire.base !== row.rev) return { kind: "changed", current: row };
    const under = applied.at(-1);
    if (under?.by === "other" && !shown.has(row.rev)) breaks("P4: a write landed on a change the owner was never shown");
    row = written(row, wire.fields);
    applied.push({ by: "me", rev: row.rev, fields: wire.fields });
    return { kind: "landed", row };
  };
  const tell = (event: { kind?: string; current?: Row } & object) => {
    const was = saver;
    if (event.kind !== "changed" || reading === "ours" || !was.wire) saver = m.step(was, event);
    else if (reading === "naive") saver = { ...was, known: event.current!, want: null, wire: null, status: "conflict", why: "" };
    else if (reading === "deaf") saver = m.step(was, { kind: "landed", row: event.current });
    else saver = { ...was, known: event.current!, wire: { base: event.current!.rev, fields: was.want! }, status: "saving" };
    if (saver.known.rev < was.known.rev) breaks("P5: the row went back to an older one");
    if (event.kind === "changed" && saver.status === "conflict" && !applied.some((write) => write.by === "other" && write.rev > was.known.rev)) breaks("P2: a conflict with nobody else's write");
    if (saver.status === "conflict") newest = null;
    if (m.settled(saver)) {
      shown.add(saver.known.rev);
      const mine = applied.filter((write) => write.by === "me").at(-1);
      if (saver.status === "saved" && newest && (!mine || !m.sameFields(mine.fields, newest))) breaks("P1: saved, and the newest order never reached the server");
    }
    if (saver.wire && saver.wire !== was.wire) {
      if (out) breaks("two requests out at once");
      out = saver.wire;
    }
  };
  const edits: ((fields: Fields) => Fields)[] = [
    (fields) => m.withMove(fields, pick(fields.songIds.length || 1), pick(fields.songIds.length || 1)),
    (fields) => (fields.songIds.length ? m.withKeyStep(fields, fields.songIds[pick(fields.songIds.length)], pick(2) ? 1 : -1) : fields),
    (fields) => (fields.songIds.length ? m.withoutSong(fields, pick(fields.songIds.length)) : fields),
    (fields) => m.withSongs(fields, ["abcdef"[pick(6)]]),
    (fields) => ({ ...fields, name: `Set ${pick(4)}` }),
  ];
  const actions: (() => void)[] = [
    () => {
      const edit = edits[pick(edits.length)];
      // The change is worked out once, so the reducer and the walk see the same one.
      const next = edit(saver.want ?? m.fieldsOf(saver.known));
      const was = saver;
      tell({ kind: "change", edit: () => next } as object);
      if (saver !== was) newest = next;
    },
    () => {
      row = written(row, { ...m.fieldsOf(row), ...(pick(2) ? { name: `Other ${row.rev}` } : { songIds: [...row.songIds, `o${row.rev}`] }) });
      applied.push({ by: "other", rev: row.rev, fields: m.fieldsOf(row) });
    },
    () => answer("reply"),
    () => answer("reply"),
    () => answer("lost"),
    () => answer("late"),
    () => tell({ kind: "retry" }),
    () => {
      if (late.length) land(late.splice(pick(late.length), 1)[0]);
    },
    () => void reads.push(row),
    () => {
      if (reads.length) tell({ kind: "library", row: reads.splice(pick(reads.length), 1)[0] } as object);
    },
  ];
  const answer = (how: "reply" | "lost" | "late") => {
    if (!out) return;
    const wire = out;
    out = null;
    if (how === "late") late.push(wire);
    const reply = how === "late" ? null : land(wire);
    tell(how === "reply" ? reply! : { kind: "unanswered", why: "no-signal" });
  };
  for (let i = 0; i < 40 && !broken; i += 1) actions[pick(actions.length)]();
  // The signal is back and nobody writes: it settles on the server's row.
  for (let i = 0; i < 12 && !broken && !m.settled(saver); i += 1) {
    if (!out) tell({ kind: "retry" });
    answer("reply");
  }
  if (!broken && !m.settled(saver)) breaks("P6: it never settles");
  if (!broken) {
    tell({ kind: "library", row } as object);
    if (js(m.shownRow(saver)) !== js(row)) breaks("P6: the screen is not the server's row");
  }
  return broken;
}
const walks = (m: SaverModule, reading: Reading) => Array.from({ length: WALKS }, (_, i) => walk(m, SEED + i, reading));

await check(`saver-walks: ${WALKS} random walks, seed ${SEED}: no silent loss, no false conflict, no silent overwrite`, async () => {
  const m = await saverModule();
  const broken = walks(m, "ours").flatMap((what, i) => (what ? [`seed ${SEED + i}: ${what}`] : []));
  assert.deepEqual(broken, [], broken.slice(0, 3).join("; "));
});

await check("saver-walks-bite: each wrong reading of a 409 breaks its own property on the same walks", async () => {
  const m = await saverModule();
  for (const [reading, property] of [["naive", "P2"], ["deaf", "P1"], ["blind", "P4"]] as const) {
    const count = walks(m, reading).filter((what) => what.startsWith(property)).length;
    assert.ok(count > 0, `${reading} never broke ${property}`);
  }
});

await check("address-unit: the open setlist's address reads back, and only in the band's Setlists", async () => {
  const route = await bundled<{ parseHash(hash: string): Record<string, unknown>; bandSetlistHref(bandId: string, setlistId: string): string }>("route", `export { parseHash, bandSetlistHref } from "./src/route.ts";`);
  assert.equal(route.bandSetlistHref("band_a", "setlist_b"), "#/band/band_a?s=setlists&set=setlist_b");
  assert.deepEqual(route.parseHash("#/band/band_a?s=setlists&set=setlist_b"), { name: "band", bandId: "band_a", section: "setlists", setlistId: "setlist_b" });
  assert.deepEqual(route.parseHash(route.bandSetlistHref("band_a", "../x y&z")), { name: "band", bandId: "band_a", section: "setlists", setlistId: "../x y&z" }, "a malformed id is kept, so it reads as gone");
  for (const hash of ["#/band/band_a?s=setlists", "#/band/band_a?s=setlists&set="]) assert.ok(!("setlistId" in route.parseHash(hash)), hash);
  assert.ok(!("setlistId" in route.parseHash("#/band/band_a?s=chat&set=setlist_b")));
});

const { displayKeyLabel } = await bundled<{ displayKeyLabel(song: object, semitones: number): string }>("music", `export { displayKeyLabel } from "./src/music.ts";`);
rmSync(unitDir, { recursive: true, force: true, maxRetries: 5 });
if (process.env.PART === "unit") process.exit(failed > 0 ? 1 : 0);

// ---------------------------------------------------------------- Part 2: a band of three on one Worker

const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: ({ id: number; title: string; keyLabel: string } & Record<string, unknown>)[] };
const songOf = (id: number) => seed.songs.find((item) => item.id === id)!;
const content = (id: number, title?: string) => {
  const song = { ...songOf(id), id: undefined };
  return title ? { ...song, title } : song;
};
const keyOf = (id: number, semitones: number) => displayKeyLabel(songOf(id), semitones);
/** Each setlist starts with these four, in this order. */
const SET = [1, 2, 8, 4];
/** In the band and in no setlist but the long one. */
const SPARES = [9, 10, 11, 13, 14, 15];
/** In Olive's My Songs and not in the band. */
const OWN = 5;

const LIB = "leadSheetsLibraryV2";
const LIBRARY = "/api/bands/library";
const EDIT = `${LIBRARY}/edit-setlist`;
const WORDS = { saving: "Saving…", saved: "Saved", noSignal: "No signal. Not saved yet.", gone: "That setlist isn't in the band any more.", conflict: "Someone in the band changed it first." };

/**
 * Logs each `edit-setlist` a page sends and every line of words the bar shows. `__net[path]` changes what the next
 * `times` calls meet: `hang` never answers and never sends, `drop` lands and loses the reply, `hold` answers after `ms`,
 * `refuse` answers for the server.
 */
const SPY = `(() => {
  const real = window.fetch.bind(window);
  window.__edits = []; window.__net = {}; window.__words = [];
  window.fetch = async (input, init) => {
    const path = new URL(typeof input === "string" ? input : (input.url ?? String(input)), location.href).pathname;
    if (path === ${js(EDIT)}) window.__edits.push(JSON.parse(init.body));
    const way = window.__net[path];
    if (way && (way.times === undefined || way.times-- > 0)) {
      if (way.kind === "hang") return new Promise((_, stop) => init?.signal?.addEventListener("abort", () => stop(new DOMException("", "AbortError"))));
      if (way.kind === "refuse") return new Response(JSON.stringify(way.body), { status: way.status, headers: { "content-type": "application/json" } });
      const reply = await real(input, init);
      if (way.kind === "drop") { await reply.text(); throw new TypeError("Failed to fetch"); }
      await new Promise((done) => setTimeout(done, way.ms));
      return reply;
    }
    const reply = await real(input, init);
    if (!path.startsWith("/api/") || !sessionStorage.getItem("__walloff")) return reply;
    return new Response((await reply.text()).replace('"accountRequired":true', '"accountRequired":false'), { status: reply.status, headers: reply.headers });
  };
  const frame = () => {
    const words = document.querySelector(".band-setlist-saving [role=status]")?.textContent ?? "";
    if (words && window.__words.at(-1) !== words) window.__words.push(words);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})();`;

const stateDir = mkdtempSync(join(tmpdir(), "check-band-setlist-manage-"));
let apiBase = "";
const NAME = "check-band-setlist-manage";
const sites = await Promise.all([0, 1, 2, 3].map((n) => openSite(root, n ? `${NAME}-${n + 1}` : NAME, () => apiBase)));
/** Every phone opens the first site's address, the one origin the Worker takes. Each browser has its own profile. */
const origin = sites[0].origin.replace("127.0.0.1", "localhost");
type Player = Awaited<ReturnType<typeof passwordPlayer>>;
let porch = "";
const HREF = (setlistId: string) => `#/band/${porch}?s=setlists&set=${setlistId}`;
const LIST = () => `#/band/${porch}?s=setlists`;
const VIEW = `document.querySelector(".shared-setlist-open .band-setlist-view")`;

async function phoneOf(on: Site) {
  const app = await appPage(on);
  await on.send("Page.addScriptToEvaluateOnNewDocument", { source: SPY });
  await on.send("Network.enable");
  await on.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  const signIn = async (player: Player) => {
    const [name, ...value] = player.cookie.split("=");
    await on.send("Network.setCookie", { name, value: value.join("="), url: origin, httpOnly: true });
  };
  /** A phone that never ran the app: no cookie, no storage, no cached band. */
  const wipe = async () => {
    await on.send("Page.navigate", { url: "about:blank" });
    await on.send("Network.clearBrowserCookies");
    await on.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  };
  const open = async (hash: string) => {
    await on.send("Page.navigate", { url: "about:blank" });
    await on.send("Page.navigate", { url: `${origin}/${hash}` });
  };
  const start = async (player: Player) => {
    await signIn(player);
    await open("#/songs");
    await app.library();
    await app.until(`JSON.parse(localStorage.getItem("leadSheetsBackupV2") ?? "{}").account === ${js(player.userId)}`, `${player.name}'s backup on this phone`, 15000);
  };
  const goTo = (hash: string) => on.evaluate(`void (location.hash = ${js(hash)})`);
  const hash = () => on.evaluate<string>("location.hash");
  const offline = (off: boolean) => on.send("Network.emulateNetworkConditions", { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const net = (path: string, way: object | null) => on.evaluate(`void (${way ? `window.__net[${js(path)}] = ${js(way)}` : `delete window.__net[${js(path)}]`})`);
  const back = () => on.evaluate("void history.back()");
  const press = async (key: string, code = key) => {
    await on.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: { Enter: 13, Escape: 27, ArrowUp: 38, ArrowDown: 40 }[key], ...(key === "Enter" ? { text: "\r" } : {}) });
    await on.send("Input.dispatchKeyEvent", { type: "keyUp", key, code });
  };
  const middle = (element: string) => on.evaluate<{ x: number; y: number }>(`(() => { const b = ${element}.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
  /** A finger on the middle of `element`, through the browser's own touch input. */
  const touch = async (element: string) => {
    const at = await middle(element);
    await on.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await on.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  // The open setlist.
  const rowsShown = `(() => { const v = ${VIEW}; if (!v) return null; const edit = v.querySelector(".band-setlist-edit"); return edit ? [...edit.children].map((li) => li.querySelector(".band-setlist-edit-title").textContent) : [...v.querySelectorAll(".band-setlist-songs li .song-title, .band-setlist-songs li .band-library-name")].map((el) => el.textContent); })()`;
  const rows = () => on.evaluate<string[] | null>(rowsShown);
  const order = () => on.evaluate<string[]>(`[...document.querySelectorAll(".band-setlist-edit > li")].map((li) => li.dataset.song)`);
  const shows = (titles: string[], what: string, ms = 10000) => app.until(`JSON.stringify(${rowsShown}) === ${js(js(titles))}`, `${what}: ${titles.join(", ")}`, ms);
  const isOpen = (setlistId: string) => app.until(`document.querySelector(".shared-setlist-open")?.dataset.key === ${js(`${porch}/${setlistId}`)} && !!${VIEW}?.querySelector(".band-setlist-bar")`, `${setlistId} open`, 15000);
  const openSet = async (setlistId: string) => {
    await goTo(HREF(setlistId));
    await isOpen(setlistId);
  };
  const button = (words: string, within = ".band-setlist-view") => `[...document.querySelectorAll(${js(`${within} button`)})].find((b) => (b.getAttribute("aria-label") ?? b.textContent).trim() === ${js(words)})`;
  const has = (words: string, within?: string) => on.evaluate<boolean>(`!!${button(words, within)}`);
  const tap = async (words: string, within?: string) => {
    await app.until(`!!${button(words, within)} && !${button(words, within)}.disabled`, `the ${words} button`);
    await on.evaluate(`${button(words, within)}.click()`);
  };
  /** From the list, so one already open starts over with Edit off. */
  const edit = async (setlistId: string) => {
    await goTo(LIST());
    await app.until(`!document.querySelector(".shared-setlist-open") && ${bandPageReady(porch)}`, "the band's setlists", 15000);
    await openSet(setlistId);
    await tap("Edit");
    await app.until(`!!${button("Done")}`, "Edit on");
    await on.evaluate(`window.__edits.length = 0; window.__words.length = 0;`);
  };
  const says = (words: string, ms = 10000) => app.until(`document.querySelector(".band-setlist-saving [role=status]")?.textContent === ${js(words)}`, `the words "${words}"`, ms);
  const edits = () => on.evaluate<{ base: number; songIds: string[]; keys?: Record<string, number>; tags: string[]; name: string }[]>("window.__edits");
  const words = () => on.evaluate<string[]>("window.__words");
  /** Types over the name field. */
  const typeName = async (name: string) => {
    await on.evaluate(`(() => { const el = document.querySelector(".band-setlist-name-edit input"); el.focus(); el.select(); })()`);
    await on.send("Input.insertText", { text: name });
  };
  /** Holds the handle of row `from`, then moves the finger past the middle of row `to` and lifts it. */
  const drag = async (from: number, to: number, holdMs = 700) => {
    const row = (n: number) => `document.querySelectorAll(".band-setlist-edit > li")[${n}]`;
    await on.evaluate(`${row(Math.max(0, Math.min(from, to)))}.scrollIntoView({ block: "center" })`);
    await settle(60);
    const at = await middle(`${row(from)}.querySelector(".band-setlist-handle")`);
    const end = (await middle(row(to))).y + (to > from ? 6 : -6);
    await on.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await settle(holdMs);
    for (let i = 1; i <= 6; i += 1) await on.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x, y: at.y + ((end - at.y) * i) / 6 }] });
    const lifted = await on.evaluate<boolean>(`!!document.querySelector(".band-setlist-edit [data-lifted]")`);
    await on.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return lifted;
  };
  const comeBack = () => on.evaluate(`void document.dispatchEvent(new Event("visibilitychange"))`);
  const mine = () => on.evaluate<{ songs: { id: number }[]; setlists: { id: number; name: string }[] }>(`JSON.parse(localStorage.getItem(${js(LIB)}) ?? '{"songs":[],"setlists":[]}')`);
  /** Ticks each title in + Add songs. */
  const pickSongs = async (section: "In this band" | "My Songs", titles: string[]) => {
    for (const title of titles) {
      const box = `[...document.querySelectorAll(${js(`.band-song-picker section[aria-label="${section}"] li`)})].find((li) => li.querySelector(".song-title").textContent === ${js(title)})?.querySelector("input")`;
      await app.until(`!!${box}`, `${title} under ${section}`);
      await on.evaluate(`${box}.click()`);
    }
  };
  return { on, app, signIn, wipe, open, start, goTo, hash, offline, net, back, press, touch, rows, order, shows, isOpen, openSet, button, has, tap, edit, says, edits, words, typeName, drag, comeBack, mine, pickSongs };
}
type PhonePage = Awaited<ReturnType<typeof phoneOf>>;

const api = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1", MY_SONGS_PER_ACCOUNT: "1" }, stateDir);
apiBase = api.base;

try {
  const [one, two, three, four] = await Promise.all(sites.map(phoneOf));
  const [olive, mona, theo] = await Promise.all(
    [["Olive Reed", "olivereed"], ["Mona Lane", "monalane"], ["Theo Park", "theopark"]].map(([name, handle]) => passwordPlayer(apiBase, origin, name, handle)),
  );
  /** Olive signed in once more, as on her second phone. */
  const olive2 = await (async (): Promise<Player> => {
    const phone = new Phone(apiBase);
    const { salt } = (await phone.call("/api/auth/password/salt", { handle: olive.handle }, { origin })).body as { salt: string };
    const reply = await phone.call("/api/auth/password/sign-in", { handle: olive.handle, key: await passwordKey("violet tram 42 lantern", salt) }, { origin });
    assert.equal(reply.status, 200, `Olive signs in again (${js(reply.body)})`);
    return Object.assign(phone, { name: olive.name, handle: olive.handle, userId: olive.userId });
  })();
  const call = (who: Player, path: string, body: object) => who.call(path, body as never, { "X-Song-Shape": "chordpro" });
  const ok = async (who: Player, path: string, body: object) => {
    const reply = await call(who, path, body);
    assert.equal(reply.status, 200, `${path} answers 200 (${js(reply.body)})`);
    return reply.body as Record<string, unknown>;
  };
  porch = (await ok(olive, "/api/bands/create", { name: "Porch Band" })).bandId as string;
  for (const who of [mona, theo]) await ok(who, "/api/bands/join", { code: (await ok(olive, "/api/codes", { kind: "band", bandId: porch })).code });
  const share = async (id: number, title?: string) => (await ok(olive, `${LIBRARY}/share-song`, { bandId: porch, song: content(id, title), choice: "private" })).songId as string;
  const idOf = new Map<number, string>();
  for (const id of [...SET, ...SPARES]) idOf.set(id, await share(id));
  const idsOf = (ids: number[]) => ids.map((id) => idOf.get(id)!);
  const titles = (ids: number[]) => ids.map((id) => songOf(id).title);
  const leaving = await share(6, "Leaving Song");
  const ids = idsOf(SET);
  const third = ids[2];
  const shareSet = async (name: string, more: object = {}) => (await ok(olive, `${LIBRARY}/share-setlist`, { bandId: porch, name, songIds: ids, tags: [], choice: "private", ...more })).setlistId as string;
  const library = async (who = olive) => (await ok(who, LIBRARY, { bandId: porch })) as unknown as { setlists: Row[]; songs: { songId: string; song: object }[] };
  const stored = async (setlistId: string) => (await library()).setlists.find((row) => row.setlistId === setlistId)!;
  /** Olive's own write from somewhere else, as another editor's. */
  const writeElsewhere = async (setlistId: string, change: object) => {
    const row = await stored(setlistId);
    return ok(olive, EDIT, { bandId: porch, setlistId, base: row.rev, name: row.name, songIds: row.songIds, tags: row.tags, keys: row.keys ?? {}, ...change });
  };
  const SETS = ["Drag", "Arrows", "Remove", "Rename", "Band Songs", "My Song", "Address", "Editors", "Lost", "Key Lost", "Signal", "Quiet", "Words", "Going", "Barred", "Leaving", "Key", "Mine", "Switch"] as const;
  const set = {} as Record<(typeof SETS)[number], string>;
  for (const name of SETS) set[name] = await shareSet(`${name} Set`, name === "Remove" || name === "Words" ? { keys: { [ids[1]]: 2 } } : {});
  const tagged = await shareSet("Tagged Set", { tags: ["Rock", "Slow"], keys: { [third]: 3 } });
  const long = await shareSet("Long Set", { songIds: idsOf([...SET, ...SPARES]), keys: { [third]: 2 } });

  await Promise.all([one.start(olive), two.start(mona), three.start(theo), four.start(olive2)]);
  /** The member's phone has the setlist open, comes back into view, and shows what the owner saved. */
  const monaSees = async (setlistId: string, wanted: number[], what: string) => {
    await two.openSet(setlistId);
    await two.comeBack();
    await two.shows(titles(wanted), what);
  };
  const noTags = (phone: PhonePage, where: string) =>
    phone.on.evaluate<string[]>(`[...document.querySelectorAll(".shared-setlist-open label, .shared-setlist-open input, .shared-setlist-open p, .shared-setlist-open button, .shared-setlist-open h3")].filter((el) => /\\btags?\\b/i.test((el.getAttribute("aria-label") ?? "") + " " + (el.placeholder ?? "") + " " + el.textContent)).map((el) => el.outerHTML.slice(0, 80))`).then((found) => assert.deepEqual(found, [], where));
  const noBack = (phone: PhonePage, where: string) =>
    phone.on.evaluate<string[] | null>(`(() => { const open = document.querySelector(".shared-setlist-open"); return open && [...open.querySelectorAll("button, a")].filter((el) => /^(←\\s*)?back\\b/i.test((el.getAttribute("aria-label") ?? el.textContent).trim())).map((el) => el.outerHTML.slice(0, 80)); })()`).then((found) => assert.deepEqual(found, [], where));

  // -------------------------------------------------------------- Olive's first phone, and Mona's to see what a member sees
  const ownerLane = async () => {
    await check("reorder-drag: a hold and drag on a handle moves the row, one request, and Live starts at the new first song", async () => {
      await one.edit(set.Drag);
      assert.equal(await one.drag(0, 2, 40), false, "a swipe on a handle lifts nothing");
      assert.deepEqual([await one.order(), await one.edits()], [ids, []]);
      assert.equal(await one.drag(0, 2), true, "a held row lifts");
      await one.shows(titles([2, 8, 1, 4]), "the new order");
      await one.says(WORDS.saved);
      assert.equal((await one.edits()).length, 1);
      assert.deepEqual((await stored(set.Drag)).songIds, idsOf([2, 8, 1, 4]));
      await monaSees(set.Drag, [2, 8, 1, 4], "on Mona's phone");
      assert.equal(await one.drag(3, 0), true);
      await one.shows(titles([4, 2, 8, 1]), "the last row first");
      await one.tap("Live");
      await one.tap("Play Solo", ".account-sheet");
      await one.app.until(`document.querySelector(".sheet .sheet-name")?.textContent === ${js(songOf(4).title)}`, "Live at the new first song", 15000);
      assert.equal(await one.hash(), `#/live/band/${porch}/${set.Drag}/0`);
    });

    await check("reorder-keys: the arrow keys on a handle move its row, focus goes with it, one request each", async () => {
      await one.edit(set.Arrows);
      const focused = () => one.on.evaluate<string | null>(`document.activeElement?.getAttribute("aria-label") ?? null`);
      await one.on.evaluate(`document.querySelector(".band-setlist-handle").focus()`);
      assert.equal(await focused(), `Move ${songOf(1).title}, 1 of 4`);
      await one.press("ArrowUp");
      assert.deepEqual(await one.edits(), [], "the first row has nowhere up to go");
      await one.press("ArrowDown");
      await one.shows(titles([2, 1, 8, 4]), "one down");
      await one.says(WORDS.saved);
      await one.app.until(`document.activeElement?.getAttribute("aria-label") === ${js(`Move ${songOf(1).title}, 2 of 4`)}`, "focus on the moved row's handle");
      assert.equal((await one.edits()).length, 1);
      assert.deepEqual((await stored(set.Arrows)).songIds, idsOf([2, 1, 8, 4]));
    });

    await check("remove: a song and its key leave the setlist in one request, and stay in the band", async () => {
      await one.edit(set.Remove);
      await one.tap(`Remove ${songOf(2).title}`);
      await one.shows(titles([1, 8, 4]), "one song less");
      await one.says(WORDS.saved);
      const sent = await one.edits();
      assert.deepEqual([sent.length, sent[0].songIds, sent[0].keys], [1, idsOf([1, 8, 4]), {}]);
      assert.deepEqual([(await stored(set.Remove)).songIds, (await stored(set.Remove)).keys ?? {}], [idsOf([1, 8, 4]), {}]);
      assert.ok((await library()).songs.some((item) => item.songId === ids[1]), "the band keeps the song");
      await monaSees(set.Remove, [1, 8, 4], "on Mona's phone");
      for (const id of [1, 8, 4]) await one.tap(`Remove ${songOf(id).title}`);
      await one.app.until(`${VIEW}.textContent.includes("No songs in this setlist yet.")`, "the empty words");
      await one.says(WORDS.saved);
      assert.ok(await one.on.evaluate<boolean>(`${one.button("Live")}.disabled && !!${one.button("+ Add songs")}`), "Live stays, with nothing to play");
    });

    await check("rename: Enter saves the name, leaving the field does too, an empty one says so and Escape puts it back", async () => {
      await one.edit(set.Rename);
      await one.typeName("Late Set");
      await one.press("Enter");
      await one.says(WORDS.saved);
      assert.deepEqual([(await stored(set.Rename)).name, (await one.edits()).length], ["Late Set", 1]);
      await one.typeName("   ");
      await one.press("Enter");
      await one.app.until(`document.querySelector(".band-setlist-name-edit [role=alert]")?.textContent === "Give the setlist a name."`, "the empty name words");
      await one.typeName("Never");
      await one.press("Escape");
      assert.equal(await one.on.evaluate(`document.querySelector(".band-setlist-name-edit input").value`), "Late Set");
      assert.equal((await one.edits()).length, 1, "neither sent anything");
      await one.typeName("Later Set");
      await one.tap("Done");
      await one.app.until(`${VIEW}?.querySelector("h3")?.textContent === "Later Set"`, "the name as the heading");
      await one.says(WORDS.saved);
      assert.deepEqual([(await stored(set.Rename)).name, (await one.edits()).length], ["Later Set", 2]);
      await two.openSet(set.Rename);
      await two.comeBack();
      await two.app.until(`${VIEW}.querySelector("h3").textContent === "Later Set"`, "the name on Mona's phone");
    });

    await check("add-band-song: + Add songs puts a band song at the end", async () => {
      await one.edit(set["Band Songs"]);
      await one.tap("+ Add songs");
      await one.pickSongs("In this band", titles([9]));
      assert.ok(!(await one.on.evaluate<string>(`document.querySelector('.band-song-picker section[aria-label="In this band"]').textContent`)).includes(songOf(1).title), "a song already in the setlist is not offered");
      await one.tap("Add", ".band-song-picker");
      await one.shows(titles([...SET, 9]), "one song more");
      await one.says(WORDS.saved);
      assert.deepEqual([(await one.edits()).length, (await stored(set["Band Songs"])).songIds], [1, idsOf([...SET, 9])]);
      await monaSees(set["Band Songs"], [...SET, 9], "on Mona's phone");
    });

    await check("add-my-song: a song from My Songs goes into the band once, after a lost reply too, and My Songs is unchanged", async () => {
      const before = js((await one.mine()).songs);
      const named = async () => (await library()).songs.filter((item) => js(item.song).includes(songOf(OWN).title)).length;
      assert.equal(await named(), 0);
      await one.edit(set["My Song"]);
      await one.tap("+ Add songs");
      await one.pickSongs("My Songs", titles([OWN]));
      await one.net(`${LIBRARY}/share-song`, { kind: "drop", times: 1 });
      await one.tap("Add", ".band-song-picker");
      await one.app.until(`document.querySelector(".band-song-picker [role=alert]")?.textContent === "No signal. Not added yet."`, "the lost reply's words");
      await one.tap("Try again", ".band-song-picker");
      await one.shows(titles([...SET, OWN]), "one song more");
      await one.says(WORDS.saved);
      assert.equal(await named(), 1);
      await one.tap(`Remove ${songOf(OWN).title}`);
      await one.shows(titles(SET), "out again");
      await one.says(WORDS.saved);
      await one.tap("+ Add songs");
      await one.pickSongs("My Songs", titles([OWN]));
      await one.tap("Add", ".band-song-picker");
      await one.shows(titles([...SET, OWN]), "back in");
      await one.says(WORDS.saved);
      assert.equal(await named(), 1, "the same song makes no second band song");
      assert.equal(js((await one.mine()).songs), before, "My Songs is unchanged");
    });

    await check("create-new: a name makes a band setlist that opens with Edit on, one row after a lost reply, nothing in Mine", async () => {
      const before = js((await one.mine()).setlists);
      await one.goTo(LIST());
      await one.tap("+ Add setlist", ".band-page");
      await one.tap("Create new", ".band-assign");
      await one.app.until(`!!document.activeElement?.closest(".band-assign form")`, "the name field in focus");
      await one.on.send("Input.insertText", { text: "Brand New Set" });
      await one.net(`${LIBRARY}/share-setlist`, { kind: "drop", times: 1 });
      await one.tap("Create", ".band-assign");
      await one.tap("Try again", ".band-assign");
      await one.app.until(`location.hash.includes("&set=setlist_")`, "the new setlist's address");
      const made = (await library()).setlists.filter((row) => row.name === "Brand New Set");
      assert.deepEqual([made.length, made[0].songIds, made[0].sharedAs, await one.hash()], [1, [], "private", HREF(made[0].setlistId)]);
      await one.isOpen(made[0].setlistId);
      assert.ok(await one.has("Done"), "Edit is on");
      await noTags(one, "a new setlist");
      await one.tap("+ Add songs");
      await one.pickSongs("In this band", titles([1]));
      await one.tap("Add", ".band-song-picker");
      await one.says(WORDS.saved);
      assert.deepEqual((await stored(made[0].setlistId)).songIds, idsOf([1]));
      assert.equal(js((await one.mine()).setlists), before, "Mine gains nothing");
      await one.back();
      await one.app.until(`location.hash === ${js(LIST())} && !!document.querySelector('.band-setlist-row[data-name="Brand New Set"]')`, "Back to the list, with the new row");
    });

    await check("mine-edit-lands-here: Edit on a linked Mine entry opens this setlist at its address with Edit on", async () => {
      await one.open("#/songs");
      await one.app.library();
      await one.on.evaluate(`(() => {
        const lib = JSON.parse(localStorage.getItem(${js(LIB)}));
        lib.setlists.push({ id: 901, name: "Mine Set", songIds: [], refs: ${js(ids.map((id) => `${porch}/${id}`))}, band: { bandId: ${js(porch)}, setlistId: ${js(set.Mine)}, state: "linked" } });
        localStorage.setItem(${js(LIB)}, JSON.stringify(lib));
      })()`);
      await one.open("#/setlists");
      await one.tap("Mine Set", ".setlists-mine");
      await one.isOpen(set.Mine);
      assert.equal(await one.hash(), HREF(set.Mine));
      assert.ok(await one.has("Done"), "Edit is on");
      await one.back();
      await one.app.until(`location.hash === "#/setlists"`, "Back to Setlists");
    });

    await check("address: a row and Shared with me open it, Back and Escape leave it, a reload reopens it, a wrong id says it is gone", async () => {
      await one.goTo(LIST());
      const listed = `!!document.querySelector(${js(`.band-setlist-row[data-setlist="${set.Address}"]`)})`;
      await one.app.until(listed, "the list");
      const openRow = () => one.on.evaluate(`document.querySelector(${js(`.band-setlist-row[data-setlist="${set.Address}"]`)}).click()`);
      await openRow();
      await one.isOpen(set.Address);
      assert.equal(await one.hash(), HREF(set.Address));
      await one.back();
      await one.app.until(`location.hash === ${js(LIST())} && ${listed}`, "Back to the list");
      await openRow();
      await one.isOpen(set.Address);
      await one.press("Escape");
      await one.app.until(`location.hash === ${js(LIST())} && ${listed}`, "Escape to the list");
      await one.open(HREF(set.Address));
      await one.isOpen(set.Address);
      assert.ok(await one.has("Edit"), "Edit is off");
      await one.on.evaluate(`document.querySelector(".band-setlist-song").click()`);
      await one.app.until(`document.querySelector(".sheet .sheet-name")?.textContent === ${js(songOf(1).title)}`, "the first song", 15000);
      await one.back();
      await one.isOpen(set.Address);
      await one.press("Escape");
      await one.app.until(`location.hash === ${js(LIST())} && ${listed}`, "Escape from an address opened cold");
      for (const wrong of ["setlist_nobodyHasThis00", "..%2Fx%20y"]) {
        await one.goTo(`${LIST()}&set=${wrong}`);
        await one.app.until(`document.querySelector(".band-setlist-missing")?.textContent === ${js(WORDS.gone)} && ${listed}`, `the gone words for ${wrong}`);
      }
      await one.goTo("#/setlists");
      const shared = `document.querySelector(${js(`.shared-setlist-row[data-key="${porch}/${set.Address}"]`)})`;
      await one.app.until(`!!${shared}`, "the row in Shared with me", 15000);
      await one.on.evaluate(`${shared}.click()`);
      await one.isOpen(set.Address);
      assert.equal(await one.hash(), HREF(set.Address));
      await one.back();
      await one.app.until(`location.hash === "#/setlists"`, "Back to Setlists");
    });

    await check("not-trapped: with touch alone, the menu's Setlists row leaves the open setlist, and Escape shuts the menu first", async () => {
      await one.openSet(set.Address);
      await one.touch(`document.querySelector(".nav-menu-btn")`);
      const row = `document.querySelector(${js(`.nav-tree-part[href="${LIST()}"]`)})`;
      await one.app.until(`!!${row} && ${row}.getClientRects().length > 0`, "the band's Setlists row");
      await one.press("Escape");
      await one.app.until(`document.querySelector(".nav-menu-btn").getAttribute("aria-expanded") === "false"`, "the menu shut");
      await settle(200);
      assert.equal(await one.hash(), HREF(set.Address), "the setlist is still open");
      await one.touch(`document.querySelector(".nav-menu-btn")`);
      await one.app.until(`!!${row} && ${row}.getClientRects().length > 0`, "the band's Setlists row");
      await settle(250);
      await one.touch(row);
      await one.app.until(`location.hash === ${js(LIST())} && !document.querySelector(".shared-setlist-open") && !!document.querySelector(".band-setlist-row")`, "the list");
    });

    await check("no-back and no-tags: no Back and no Tags while loading, failed, open, with Edit on, or with the code shown", async () => {
      const chunk = "*/assets/shared-setlists-*";
      const note = `.shared-setlist-open .account-`;
      // The service worker holds every built file, so the page asks the network itself here.
      await one.on.send("Network.setBypassServiceWorker", { bypass: true });
      await one.on.send("Network.setCacheDisabled", { cacheDisabled: true });
      await one.on.send("Fetch.enable", { patterns: [{ urlPattern: chunk }] });
      await one.open(HREF(set.Address));
      await one.app.until(`document.querySelector("${note}note")?.textContent === "Opening this setlist…"`, "the loading words", 15000);
      await noBack(one, "loading");
      await noTags(one, "loading");
      await one.on.send("Fetch.disable");
      await one.on.send("Network.setBlockedURLs", { urls: [chunk] });
      try {
        await one.open(HREF(set.Address));
        await one.app.until(`document.querySelector("${note}error")?.textContent === "This setlist couldn't load. Check your connection and try again."`, "the failed words", 15000);
        await noBack(one, "failed");
        await noTags(one, "failed");
      } finally {
        await one.on.send("Network.setBlockedURLs", { urls: [] });
        await one.on.send("Network.setBypassServiceWorker", { bypass: false });
        await one.on.send("Network.setCacheDisabled", { cacheDisabled: false });
      }
      await one.open(HREF(set.Address));
      await one.isOpen(set.Address);
      await noBack(one, "open");
      await noTags(one, "open");
      await one.on.evaluate(`${VIEW}.querySelector(".band-setlist-top button").click()`);
      await one.app.until(`!!${one.button("Hide code")}`, "the code");
      await noBack(one, "code shown");
      await noTags(one, "code shown");
      assert.ok(await one.has("Live"), "Live stays under the code");
      await one.press("Escape");
      await one.app.until(`!${one.button("Hide code")} && !!${VIEW}`, "Escape hides the code alone");
      await one.tap("Edit");
      await one.app.until(`!!${one.button("Done")}`, "Edit on");
      await noBack(one, "Edit on");
      await noTags(one, "Edit on");
      await noTags(two, "Mona's");
    });
  };

  // -------------------------------------------------------------- Olive's second phone: what a bad line does
  const lossLane = async () => {
    await check("tags-kept: a rename and a reorder leave the stored tags, the Private choice and the keys on the server", async () => {
      await four.edit(tagged);
      await four.typeName("Tagged Again");
      await four.press("Enter");
      await four.says(WORDS.saved);
      await four.on.evaluate(`document.querySelector(".band-setlist-handle").focus()`);
      await four.press("ArrowDown");
      await four.shows(titles([2, 1, 8, 4]), "reordered");
      await four.app.until("window.__edits.length === 2", "the second save");
      await four.says(WORDS.saved);
      const row = await stored(tagged);
      assert.deepEqual([row.name, row.songIds, row.tags, row.sharedAs, row.keys], ["Tagged Again", idsOf([2, 1, 8, 4]), ["Rock", "Slow"], "private", { [third]: 3 }]);
    });

    await check("lost-reply: a save that landed with its reply lost shows no conflict words, and the next change saves", async () => {
      await four.edit(set.Lost);
      await four.net(EDIT, { kind: "drop", times: 1 });
      await four.drag(0, 1);
      await four.says(WORDS.noSignal);
      assert.deepEqual((await stored(set.Lost)).songIds, idsOf([2, 1, 8, 4]), "it landed");
      await four.tap(`Remove ${songOf(4).title}`);
      await four.says(WORDS.saved);
      assert.deepEqual((await stored(set.Lost)).songIds, idsOf([2, 1, 8]));
      const words = await four.words();
      assert.ok(!words.some((line) => line.includes(WORDS.conflict)), js(words));
      assert.equal((await four.edits()).length, 3, "the save, the same one again, and the change");
    });

    await check("key-lost-reply: the same for a key, and the next step saves", async () => {
      await four.edit(set["Key Lost"]);
      await four.net(EDIT, { kind: "drop", times: 1 });
      await four.tap(`Transpose up ${songOf(1).title}`);
      await four.says(WORDS.noSignal);
      await four.tap("Try again");
      await four.says(WORDS.saved);
      await four.tap(`Transpose up ${songOf(1).title}`);
      await four.app.until("window.__edits.length === 3", "the next step sent");
      await four.says(WORDS.saved);
      assert.deepEqual((await stored(set["Key Lost"])).keys, { [ids[0]]: 2 });
      const words = await four.words();
      assert.ok(!words.some((line) => line.includes(WORDS.conflict)), js(words));
    });

    await check("no-signal: the new order stays on screen, over a look at the list too, and coming back online sends one request", async () => {
      await four.edit(set.Signal);
      await four.offline(true);
      try {
        await four.tap(`Remove ${songOf(1).title}`);
        await four.says(WORDS.noSignal);
        assert.ok(await four.has("Try again"));
        await four.back();
        await four.app.until(`!!document.querySelector(${js(`.band-setlist-row[data-setlist="${set.Signal}"]`)})`, "the list");
        await four.openSet(set.Signal);
        await four.shows(titles([2, 8, 4]), "still the new order");
        await four.says(WORDS.noSignal);
        await four.on.evaluate("window.__edits.length = 0");
      } finally {
        await four.offline(false);
      }
      await four.says(WORDS.saved);
      assert.equal((await four.edits()).length, 1);
      assert.deepEqual((await stored(set.Signal)).songIds, idsOf([2, 8, 4]));
    });

    await check("words: a session that ended and too many changes wait with Try again, and a change the band won't take shows the latest", async () => {
      await four.edit(set.Words);
      for (const [status, error, line] of [
        [401, "signed-out", "You're signed out. Not saved yet."],
        [429, "slow-down", "Too many changes at once. Not saved yet."],
      ] as const) {
        await four.net(EDIT, { kind: "refuse", status, body: { error } });
        if (status === 401) await four.tap(`Transpose up ${songOf(1).title}`);
        else await four.tap("Try again");
        await four.says(line);
      }
      await four.net(EDIT, null);
      await four.tap("Try again");
      await four.says(WORDS.saved);
      await four.net(EDIT, { kind: "refuse", status: 400, body: { error: "bad-request" } });
      await four.tap(`Remove ${songOf(1).title}`);
      await four.says("The band didn't take that change. This is the latest.");
      await four.shows(titles(SET), "the server's order back");
      await four.net(EDIT, null);
    });

    await check("words: a song that left the band is dropped, and the line says so", async () => {
      await four.edit(set.Leaving);
      await four.tap("+ Add songs");
      await four.pickSongs("In this band", ["Leaving Song", ...titles([9])]);
      await ok(olive, `${LIBRARY}/unshare-song`, { bandId: porch, songId: leaving });
      await four.tap("Add", ".band-song-picker");
      await four.says("Saved without a song that left the band.");
      await four.shows(titles([...SET, 9]), "the other song is in");
      assert.deepEqual((await stored(set.Leaving)).songIds, idsOf([...SET, 9]));
    });

    await check("words: a setlist taken out of the band says so, and one no longer Olive's loses its controls", async () => {
      await four.edit(set.Barred);
      await four.net(EDIT, { kind: "refuse", status: 403, body: { error: "not-yours" } });
      await four.tap(`Remove ${songOf(1).title}`);
      await four.app.until(`!document.querySelector(".band-setlist-edit") && !!document.querySelector(".shared-setlist-open > [role=alert]")?.textContent`, "the controls gone and the reason");
      await four.shows(titles(SET), "the server's order");
      await four.net(EDIT, null);
      await four.edit(set.Going);
      await ok(olive, `${LIBRARY}/unshare-setlist`, { bandId: porch, setlistId: set.Going });
      await four.tap(`Remove ${songOf(1).title}`);
      await four.app.until(`[...document.querySelectorAll("[role=status], [role=alert]")].some((el) => el.textContent === ${js(WORDS.gone)}) && !document.querySelector(".band-setlist-edit")`, "the gone words on the list");
    });

    await check("key-step: two steps up send one request each, or one for both, and the row reads the new key", async () => {
      await four.edit(set.Key);
      const label = `document.querySelector(${js(`.band-setlist-edit > li[data-song="${third}"] .band-setlist-key-name`)}).textContent`;
      assert.equal(await four.on.evaluate(label), keyOf(8, 0));
      // The second lands while the first is out.
      await four.net(EDIT, { kind: "hold", ms: 400, times: 1 });
      await four.tap(`Transpose up ${songOf(8).title}`);
      await four.says(WORDS.saving);
      await four.tap(`Transpose up ${songOf(8).title}`);
      assert.equal(await four.on.evaluate(label), keyOf(8, 2), "at once, before the server answers");
      await four.says(WORDS.saved);
      assert.deepEqual((await four.edits()).map((edit) => edit.keys), [{ [third]: 1 }, { [third]: 2 }]);
      assert.deepEqual([(await stored(set.Key)).keys, await four.on.evaluate(label)], [{ [third]: 2 }, keyOf(8, 2)]);
      await four.tap("Done");
      await four.app.until(`!!${four.button("Edit")}`, "Edit off");
      assert.ok((await four.on.evaluate<string>(`document.querySelectorAll(".band-setlist-songs li")[2].textContent`)).includes(keyOf(8, 2)), "as text with Edit off");
      assert.equal(await four.on.evaluate(`document.querySelectorAll(".band-setlist-view .step").length`), 0);
    });
  };

  // -------------------------------------------------------------- Theo's phone: signed out, then a member
  const memberLane = async () => {
    await check("signed-out: with ACCOUNT_REQUIRED on the wall stands over the address, with it off a sheet that closes, then it opens", async () => {
      await three.wipe();
      await three.open(HREF(set.Address));
      await three.app.until(`!!document.querySelector(".account-sheet[data-step]")`, "the sign-in wall", 15000);
      assert.equal(await three.on.evaluate(`document.querySelectorAll(".band-page, .shared-setlist-open").length`), 0, "nothing of the band behind it");
      await three.on.evaluate(`sessionStorage.setItem("__walloff", "1")`);
      await three.open(HREF(set.Address));
      const signIn = `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Sign in" && b.getClientRects().length)`;
      await three.app.until(`!!${signIn}`, "Sign in offered", 15000);
      if (!(await three.on.evaluate(`!!document.querySelector(".account-sheet[data-step]")`))) await three.on.evaluate(`${signIn}.click()`);
      await three.app.until(`!!document.querySelector(".account-sheet[data-step] .account-close")`, "a sign-in sheet that closes");
      await three.on.evaluate(`document.querySelector(".account-sheet[data-step] .account-close").click()`);
      await three.app.until(`!document.querySelector(".account-sheet[data-step]") && !!document.querySelector(".nav-menu-btn")`, "the page after the sheet, with its menu");
      await three.on.evaluate(`sessionStorage.removeItem("__walloff")`);
      await three.signIn(theo);
      await three.on.send("Page.reload");
      await three.isOpen(set.Address);
      assert.equal(await three.hash(), HREF(set.Address));
    });

    await check("member-read-only and key-member-readonly: no Edit, handle, Remove or stepper, the key as text, and a forced edit is 403", async () => {
      await three.openSet(long);
      const found = await three.on.evaluate<number[]>(`[".band-setlist-handle", ".band-setlist-remove", ".step", ".band-setlist-edit", ".band-setlist-name-edit", ".band-setlist-saving"].map((s) => ${VIEW}.querySelectorAll(s).length)`);
      assert.deepEqual(found, [0, 0, 0, 0, 0, 0]);
      assert.deepEqual([await three.has("Edit"), await three.has("+ Add songs"), await three.has("Live")], [false, false, true]);
      assert.ok((await three.on.evaluate<string>(`document.querySelectorAll(".band-setlist-songs li")[2].textContent`)).includes(keyOf(8, 2)), "the band's key as text");
      const row = await stored(long);
      const reply = await call(theo, EDIT, { bandId: porch, setlistId: long, base: row.rev, name: row.name, songIds: row.songIds, tags: [], keys: { [third]: 5 } });
      assert.deepEqual([reply.status, (reply.body as { error: string }).error], [403, "not-yours"]);
      assert.deepEqual((await stored(long)).keys, { [third]: 2 });
    });
  };
  await Promise.all([ownerLane(), lossLane(), memberLane()]);

  // -------------------------------------------------------------- Cases that need two phones at once, and the slow one beside them
  const together = async () => {
    await check("two-editors: the second phone to save shows the conflict words and the first phone's order", async () => {
      await Promise.all([one.edit(set.Editors), four.edit(set.Editors)]);
      await one.tap(`Remove ${songOf(1).title}`);
      await one.says(WORDS.saved);
      await four.tap(`Remove ${songOf(4).title}`);
      await four.app.until(`(document.querySelector(".band-setlist-saving [role=status]")?.textContent ?? "").startsWith(${js(WORDS.conflict)})`, "the conflict words");
      await four.shows(titles([2, 8, 4]), "the first phone's order");
      assert.equal((await four.edits()).length, 1, "nothing more goes by itself");
      await four.tap(`Remove ${songOf(4).title}`);
      await four.says(WORDS.saved);
      assert.deepEqual((await stored(set.Editors)).songIds, idsOf([2, 8]), "the next change saves on top");
    });

    await check("two-editors, a name: one typed before another phone's rename came in never saves over it", async () => {
      await one.edit(set.Editors);
      await one.typeName("Typed First");
      await writeElsewhere(set.Editors, { name: "Theirs" });
      await one.comeBack();
      await one.app.until(`!!document.querySelector(".band-setlist-view")`, "the setlist");
      await settle(500);
      assert.equal(await one.on.evaluate(`document.querySelector(".band-setlist-name-edit input").value`), "Typed First", "typing goes on");
      await one.press("Enter");
      await one.app.until(`(document.querySelector(".band-setlist-name-edit [role=alert]")?.textContent ?? "").startsWith(${js(WORDS.conflict)})`, "the conflict words");
      assert.deepEqual([await one.on.evaluate(`document.querySelector(".band-setlist-name-edit input").value`), (await stored(set.Editors)).name, await one.edits()], ["Theirs", "Theirs", []]);
      await one.typeName("Mine Now");
      await one.press("Enter");
      await one.says(WORDS.saved);
      assert.equal((await stored(set.Editors)).name, "Mine Now");
    });

    await check("key-all-members: Mona and Theo open the song in the set after coming back into view, both in the new key", async () => {
      await writeElsewhere(set.Key, { keys: { [third]: 1 } });
      await Promise.all([two.openSet(set.Key), three.openSet(set.Key)]);
      await one.edit(set.Key);
      await one.comeBack();
      await one.app.until(`document.querySelector(${js(`.band-setlist-edit > li[data-song="${third}"] .band-setlist-key-name`)})?.textContent === ${js(keyOf(8, 1))}`, "the key as the band has it");
      await one.tap(`Transpose up ${songOf(8).title}`);
      await one.tap(`Transpose up ${songOf(8).title}`);
      await one.says(WORDS.saved);
      assert.deepEqual((await stored(set.Key)).keys, { [third]: 3 });
      await Promise.all(
        [two, three].map(async (phone) => {
          await phone.comeBack();
          await phone.app.until(`document.querySelectorAll(".band-setlist-songs li")[2]?.textContent.includes(${js(keyOf(8, 3))})`, "the new key on the row");
          await phone.on.evaluate(`document.querySelectorAll(".band-setlist-songs li button")[2].click()`);
          await phone.app.until(`document.querySelector(".sheet .sheet-name")?.textContent === ${js(songOf(8).title)} && document.querySelector(".controls .key-name")?.textContent === ${js(keyOf(8, 3))}`, "the song in the new key", 15000);
        }),
      );
    });

    await check("account-switch: a change Olive could not save is never sent for the next account on her phone", async () => {
      await four.edit(set.Switch);
      await four.net(EDIT, { kind: "refuse", status: 429, body: { error: "slow-down" }, times: 1 });
      await four.tap(`Remove ${songOf(1).title}`);
      await four.app.until(`!!${four.button("Try again")}`, "a change that waits");
      await four.on.evaluate(`(() => { const mark = JSON.parse(localStorage.getItem("leadSheetsBackupV2")); localStorage.setItem("leadSheetsBackupV2", JSON.stringify({ ...mark, account: ${js(mona.userId)} })); window.__edits.length = 0; window.dispatchEvent(new Event("online")); })()`);
      await settle(600);
      assert.deepEqual([await four.edits(), (await stored(set.Switch)).songIds], [[], ids]);
    });
  };
  /** Runs beside `together` on a phone it does not use while it waits out the 15 s limit. */
  const quiet = async (phone: PhonePage) =>
    check("no-answer: a save the server never answers ends in Try again, and no control locks", async () => {
      await phone.edit(set.Quiet);
      await phone.net(EDIT, { kind: "hang", times: 1 });
      await phone.tap(`Remove ${songOf(1).title}`);
      await phone.says(WORDS.saving);
      assert.ok(await phone.on.evaluate<boolean>(`[...${VIEW}.querySelectorAll("button")].every((b) => !b.disabled)`), "every control works while it is out");
      await phone.says(WORDS.noSignal, 20000);
      await phone.tap("Try again");
      await phone.says(WORDS.saved);
      assert.deepEqual((await stored(set.Quiet)).songIds, idsOf([2, 8, 4]));
    });

  await together();

  await Promise.all([
    quiet(one),
    check("widths and live-stays: 360 to 1280 px in both themes, Edit off and on and while saving: Live on screen, 44 px boxes, nothing cut", async () => {
      // A clean page: the case before this one left another account's mark on the phone.
      await four.wipe();
      await four.start(olive2);
      await four.openSet(long);
      const bad: string[] = [];
      const measure = async (label: string) => {
        for (const width of [360, 390, 768, 884, 1024, 1280]) {
          await four.on.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 1024 });
          for (const theme of ["day", "stage"]) {
            const found = await four.on.evaluate<string[]>(`(async () => {
              document.documentElement.dataset.theme = ${js(theme)};
              const paint = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
              const out = [];
              const scroller = document.getElementById("sheet-scroll");
              // Let the new width, theme and fonts lay out before the first scroll, then wait for layout that has stopped changing.
              await document.fonts.ready;
              const stable = async () => {
                const deadline = performance.now() + 5000;
                let previous = "";
                let same = 0;
                while (same < 3) {
                  await new Promise((done) => requestAnimationFrame(done));
                  const last = [...document.querySelectorAll(".band-setlist-edit > li, .band-setlist-songs > li")].at(-1);
                  const bar = document.querySelector(".band-setlist-bar");
                  const now = JSON.stringify([
                    innerWidth, innerHeight, scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight,
                    last ? last.getBoundingClientRect().bottom : null,
                    bar ? [bar.getBoundingClientRect().top, bar.getBoundingClientRect().height] : null,
                  ]);
                  same = now === previous && document.fonts.status !== "loading" ? same + 1 : 0;
                  previous = now;
                  if (same < 3 && performance.now() > deadline) throw new Error("setlist layout did not settle: " + now);
                }
              };
              await paint();
              await stable();
              for (const top of [0, 1e6]) {
                scroller.scrollTop = top;
                await paint();
                // The first resize can leave the page short of the end. Scroll to the end again, then check the layout.
                for (let tries = 0; top && tries < 3 && scroller.scrollTop < scroller.scrollHeight - scroller.clientHeight - 1; tries++) {
                  scroller.scrollTop = top;
                  await paint();
                }
                await stable();
                if (top && scroller.scrollTop < scroller.scrollHeight - scroller.clientHeight - 1) out.push("the setlist did not scroll to its end");
                const live = ${four.button("Live")};
                const box = live.getBoundingClientRect();
                const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
                if (box.top < 0 || box.bottom > innerHeight + 1 || !live.contains(hit)) out.push("Live is off screen or covered, scrolled to " + (top ? "the end" : "the top"));
                const last = [...document.querySelectorAll(".band-setlist-edit > li, .band-setlist-songs > li")].at(-1).getBoundingClientRect();
                const bar = document.querySelector(".band-setlist-bar").getBoundingClientRect();
                if (top && last.bottom > bar.top + 1) out.push("the bar covers the last row");
              }
              if (document.documentElement.scrollWidth > innerWidth + 1 || scroller.scrollWidth > scroller.clientWidth + 1) out.push("scrolls sideways");
              for (const el of ${VIEW}.querySelectorAll("button, input")) {
                const b = el.getBoundingClientRect();
                const name = (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 24);
                if (b.height < 43.5 || b.width < 43.5) out.push("small: " + name + " " + Math.round(b.width) + "x" + Math.round(b.height));
                if (b.left < 0 || b.right > innerWidth + 1) out.push("off screen: " + name);
              }
              scroller.scrollTop = 0;
              await paint();
              return out;
            })()`);
            bad.push(...found.map((what) => `${label} @${width} ${theme}: ${what}`));
            if (shots && label !== "saving" && (width === 390 || width === 1280)) await four.app.shot(join(shots, `setlist-${label}-${width}-${theme}.png`));
          }
        }
      };
      await measure("edit-off");
      await four.tap("Edit");
      await four.app.until(`!!${four.button("Done")}`, "Edit on");
      await measure("edit-on");
      await four.net(EDIT, { kind: "hang" });
      await four.tap(`Transpose down ${songOf(8).title}`);
      await four.says(WORDS.saving);
      await measure("saving");
      await four.tap("+ Add songs");
      await four.app.until(`!!document.querySelector(".band-song-picker")`, "the picker");
      await four.tap("Close", ".band-song-picker");
      await four.app.until(`!document.querySelector(".band-song-picker") && document.activeElement === ${four.button("+ Add songs")}`, "the picker closed, focus back on its button");
      assert.ok(await four.has("Live"));
      assert.deepEqual(bad, [], bad.slice(0, 6).join("; "));
    }),
  ]);

  await check("no page errors", async () => assert.deepEqual((await Promise.all([one, two, three, four].map((phone) => phone.app.errors()))).flat(), []));
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await Promise.all(sites.map((site) => site.close()));
  await api.worker.dispose().catch(() => {});
  rmSync(stateDir, { recursive: true, force: true, maxRetries: 5 });
}

if (failed > 0) {
  console.log(`${NAME}: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-setlist-manage passed");
process.exit(0);
