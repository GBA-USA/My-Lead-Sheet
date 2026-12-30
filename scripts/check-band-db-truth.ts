import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import type { BandLibrary, BandSetlist, BandSong, SongContent } from "../src/band-library-model.ts";
import { Phone, startApi } from "./api-session.ts";

/**
 * check:band-db-truth: the Worker decides who may change a band row, makes a setlist create safe to repeat, and keeps
 * one shared key per song in a band setlist.
 *
 * Players: Terry made the band. Mike is an admin. Dana is a member who shared setlists before only the creator could.
 * Lee shared one too, then left. Ann was removed. Gus holds a guest pass.
 *
 * The Worker is stopped once after the set-up. The band's saved room then gets the older setlists and loses the
 * `song_keys` column, so every case runs on a room made before this change.
 *
 * BDT_ONLY=<regex> runs the matching cases. BDT_PERF_BASE_MS=<ms> fails the perf case above 1.25 times that median,
 * which is measured by this same script on the branch point.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
type Reply = { status: number; body: Json };
type Player = Phone & { name: string; userId: string };
type Keys = Record<string, number>;

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const newId = () => randomBytes(16).toString("base64url");

let failed = 0;
const only = process.env.BDT_ONLY ? new RegExp(process.env.BDT_ONLY) : null;
async function check(name: string, run: () => void | Promise<void>) {
  if (only && !only.test(name)) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n").slice(0, 12).join(" ") : String(error)}`);
  }
}

const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};
const refusal = (reply: Reply) => [reply.status, reply.body.error];

// ---------------------------------------------------------------------------------------------------------------------
// Unit: the two rules as pure functions
// ---------------------------------------------------------------------------------------------------------------------

type Caller = { userId: string; createdBy: string; active: boolean };
type Rules = {
  mayChangeSetlist?: (sharedBy: string, caller: Caller) => boolean;
  mayChangeSong?: (sharedBy: string, caller: Caller) => boolean;
  keysIn?: (value: unknown, songIds: string[]) => Keys;
};

/** Bundles the Worker's library module for node, with `cloudflare:workers` as a stub. */
async function loadRules(): Promise<Rules> {
  const stub: Plugin = {
    name: "cloudflare-stub",
    setup(b) {
      b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cloudflare-workers", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class DurableObject {}", loader: "js" }));
    },
  };
  const bundled = await build({
    stdin: { contents: `export * from "./worker/room-library.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    plugins: [stub],
    logLevel: "silent",
  });
  const dir = mkdtempSync(join(tmpdir(), "check-band-db-truth-"));
  try {
    const file = join(dir, "bundle.mjs");
    writeFileSync(file, bundled.outputFiles[0].text);
    return (await import(pathToFileURL(file).href)) as Rules;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const rules = await loadRules();

await check("unit may-change: a setlist by its sharer or the band's creator, a chart by its sharer alone, nobody who is out", () => {
  const { mayChangeSetlist, mayChangeSong } = rules;
  assert.ok(mayChangeSetlist && mayChangeSong, "worker/room-library.ts exports mayChangeSetlist and mayChangeSong");
  const sharedBy = "dana";
  const by = (userId: string, active = true): Caller => ({ userId, createdBy: "terry", active });
  const table: [who: string, caller: Caller, setlist: boolean, song: boolean][] = [
    ["the sharer", by("dana"), true, true],
    ["the creator", by("terry"), true, false],
    ["an admin who is neither", by("mike"), false, false],
    ["a member", by("sam"), false, false],
    ["a removed member", by("ann", false), false, false],
    ["the sharer after leaving", by("dana", false), false, false],
    ["the creator after leaving", by("terry", false), false, false],
    ["a guest", by("gus", false), false, false],
  ];
  for (const [who, caller, setlist, song] of table) {
    assert.equal(mayChangeSetlist(sharedBy, caller), setlist, `${who} and the setlist`);
    assert.equal(mayChangeSong(sharedBy, caller), song, `${who} and the chart`);
  }
});

await check("unit keys: whole numbers from -11 to 11 for listed songs are kept, any other value is refused, an unlisted song is dropped", () => {
  const { keysIn } = rules;
  assert.ok(keysIn, "worker/room-library.ts exports keysIn");
  assert.deepEqual(keysIn({ a: -11, b: 11, c: 0 }, ["a", "b", "c"]), { a: -11, b: 11, c: 0 }, "both ends and zero");
  assert.deepEqual(keysIn({ a: 2, gone: 3 }, ["a", "b"]), { a: 2 }, "an id off the list");
  assert.deepEqual(keysIn({}, ["a"]), {}, "no keys");
  for (const bad of [12, -12, 1.5, "2", null, true, NaN, [2]]) {
    assert.throws(() => keysIn({ a: bad }, ["a"]), { message: "bad-request" }, `${String(js(bad))} is not a key`);
  }
  for (const bad of [null, [], "a", 3]) assert.throws(() => keysIn(bad, ["a"]), { message: "bad-request" }, `${js(bad)} is not a set of keys`);
});

// ---------------------------------------------------------------------------------------------------------------------
// Live: the real Worker under Miniflare
// ---------------------------------------------------------------------------------------------------------------------

const seedSong = (JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: (SongContent & { id: number })[] }).songs[0];
const chart = (title: string): SongContent => {
  const { id: _id, ...song } = seedSong;
  return { ...song, title, artist: "Band Original", body: [{ heading: "Verse 1", lines: [{ chords: "G       C", lyrics: `${title} all night long` }] }] };
};

const state = mkdtempSync(join(tmpdir(), "check-band-db-truth-state-"));
let api: Awaited<ReturnType<typeof startApi>> | null = await startApi({}, state);
const phones: Player[] = [];

async function player(name: string): Promise<Player> {
  const phone = new Phone(api!.base);
  const made = ok(await phone.createAccount(name), `${name} signs up`);
  const who = Object.assign(phone, { name, userId: made.account.userId as string });
  phones.push(who);
  return who;
}

async function makeBand(creator: Player, name: string, members: Player[]): Promise<string> {
  const bandId = ok(await creator.call("/api/bands/create", { name }), `${creator.name} makes ${name}`).bandId as string;
  const code = ok(await creator.call("/api/codes", { kind: "band", bandId }), "an invite").code as string;
  for (const member of members) ok(await member.call("/api/bands/join", { code }), `${member.name} joins`);
  return bandId;
}

const shareSong = async (who: Player, bandId: string, title: string) =>
  ok(await who.call("/api/bands/library/share-song", { bandId, song: chart(title), choice: "public", localId: null }), `${who.name} shares ${title}`) as BandSong;
const library = async (who: Player, bandId: string) => ok(await who.call("/api/bands/library", { bandId }), `${who.name} reads the library`) as BandLibrary;
const setlistIn = async (who: Player, bandId: string, setlistId: string) => (await library(who, bandId)).setlists.find((row) => row.setlistId === setlistId);

type Fields = { name?: string; songIds?: string[]; tags?: string[]; keys?: unknown };
const share = (who: Player, bandId: string, fields: Fields & { shareId?: unknown; localId?: number; choice?: string } = {}) =>
  who.call("/api/bands/library/share-setlist", { bandId, name: "Set", songIds: [], tags: [], choice: "public", localId: null, ...fields });
const edit = (who: Player, bandId: string, setlistId: string, base: number, fields: Fields) =>
  who.call("/api/bands/library/edit-setlist", { bandId, setlistId, base, name: "Set", songIds: [], tags: [], ...fields });
const remove = (who: Player, bandId: string, setlistId: string) => who.call("/api/bands/library/unshare-setlist", { bandId, setlistId });

/** Runs `work` on `bandId`'s saved room while the Worker is stopped, then starts the Worker again. */
async function onSavedRoom(bandId: string, work: (db: DatabaseSync) => void) {
  await api!.worker.dispose();
  api = null;
  const files = (readdirSync(state, { recursive: true }) as string[]).filter((name) => name.endsWith(".sqlite"));
  const opened = files.filter((name) => {
    const db = new DatabaseSync(join(state, name));
    try {
      if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'shares'`).get()) return false;
      if (!db.prepare(`SELECT 1 FROM shares WHERE id LIKE ? || '/%' AND id NOT LIKE '%/%/%'`).get(bandId)) return false;
      if (!db.prepare(`SELECT 1 FROM band_songs WHERE share_id LIKE ? || '/%'`).get(bandId)) return false;
      work(db);
      return true;
    } finally {
      db.close();
    }
  });
  assert.equal(opened.length, 1, `one saved room for the band (${files.length} files)`);
  api = await startApi({}, state);
  for (const phone of phones) Object.assign(phone, { base: api.base });
}

const setlistColumns = (db: DatabaseSync) => (db.prepare(`PRAGMA table_info(band_setlists)`).all() as { name: string }[]).map((column) => column.name);

try {
  const terry = await player("Terry Bass");
  const mike = await player("Mike Keys");
  const dana = await player("Dana Drums");
  const lee = await player("Lee Sax");
  const ann = await player("Ann Horn");
  const gus = await player("Gus Guest");
  const band = await makeBand(terry, "The Blue Notes", [mike, dana, lee, ann]);
  ok(await terry.call("/api/bands/make-admin", { bandId: band, userId: mike.userId }), "Mike is an admin");
  const a = await shareSong(terry, band, "Alpha Road");
  const b = await shareSong(terry, band, "Bravo Lane");
  const danas = await shareSong(dana, band, "Dana's Tune");
  const onlyHere = await shareSong(terry, band, "Only Here");

  // Setlists members shared before only the creator could share one. No route makes them today, so they are stored here.
  const legacy = { flags: `setlist_${newId()}`, edits: `setlist_${newId()}`, left: `setlist_${newId()}`, refused: `setlist_${newId()}` };
  let columnsBefore: string[] = [];
  await onSavedRoom(band, (db) => {
    if (setlistColumns(db).includes("song_keys")) db.exec(`ALTER TABLE band_setlists DROP COLUMN song_keys`);
    columnsBefore = setlistColumns(db);
    const rows: [string, string, Player, string[]][] = [
      [legacy.flags, "Dana's old set", dana, [a.songId, danas.songId]],
      [legacy.edits, "Dana's stuck set", dana, [onlyHere.songId, danas.songId]],
      [legacy.left, "Lee's old set", lee, [a.songId]],
      [legacy.refused, "Dana's third set", dana, [a.songId]],
    ];
    rows.forEach(([setlistId, name, sharer, songIds], index) => {
      db.prepare(`INSERT INTO shares (id, owner_id, parent_id, choice) VALUES (?, ?, NULL, 'public')`).run(`orig_${setlistId}`, sharer.userId);
      db.prepare(`INSERT INTO shares (id, owner_id, parent_id, choice) VALUES (?, ?, ?, 'public')`).run(`${band}/${setlistId}`, sharer.userId, `orig_${setlistId}`);
      db.prepare(
        `INSERT INTO band_setlists (setlist_id, share_id, name, song_ids, tags, shared_by, local_id, shared_at, updated_by, updated_at, rev) VALUES (?, ?, ?, ?, '["old"]', ?, NULL, ?, ?, ?, 1)`,
      ).run(setlistId, `${band}/${setlistId}`, name, js(songIds), sharer.userId, 1000 + index, sharer.userId, 1000 + index);
    });
  });

  let gigId = "";
  /** Lets `who` in as a guest who may see the band's setlists. */
  const letIn = async (who: Player) => {
    if (!gigId) {
      const date = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const plan = { bandId: band, setlistId: legacy.refused, name: "Friday", date, lineup: [terry.userId], leader: terry.userId };
      gigId = ok(await terry.call("/api/bands/gig/plan", plan), "a gig").gig.gigId;
    }
    const pass = { bandId: band, gigId, passId: `pass_${newId()}`, name: who.name, canSeeChat: false, canSeeSetlists: true };
    const made = ok(await terry.call("/api/bands/guests/create", pass), "a guest pass");
    ok(await who.call("/api/guest/claim", { code: made.code }), `${who.name} takes the pass`);
  };

  await check("keys-old-room: a room whose table lacks song_keys reads keys as {} and then stores them", async () => {
    assert.equal(columnsBefore.includes("song_keys"), false, "the saved room had no song_keys column");
    const row = await setlistIn(terry, band, legacy.flags);
    assert.deepEqual(row?.keys, {}, "an old row has no keys");
    const saved = ok(await edit(dana, band, legacy.flags, 1, { name: row!.name, songIds: row!.songIds, tags: row!.tags, keys: { [a.songId]: 4 } }), "Dana saves a key in the old room");
    assert.deepEqual(saved.keys, { [a.songId]: 4 }, "and it is stored");
  });

  await check("can-edit-flags: the creator, the sharer, an admin, a member and a guest each see the rights the Worker would grant", async () => {
    const own = ok(await share(terry, band, { name: "Terry's set", songIds: [a.songId] }), "Terry shares a setlist") as BandSetlist;
    await letIn(gus);
    const table: [Player, { own: boolean; legacy: boolean; terrysSong: boolean; danasSong: boolean }][] = [
      [terry, { own: true, legacy: true, terrysSong: true, danasSong: false }],
      [dana, { own: false, legacy: true, terrysSong: false, danasSong: true }],
      [mike, { own: false, legacy: false, terrysSong: false, danasSong: false }],
      [ann, { own: false, legacy: false, terrysSong: false, danasSong: false }],
      [gus, { own: false, legacy: false, terrysSong: false, danasSong: false }],
    ];
    for (const [who, expected] of table) {
      const lib = await library(who, band);
      const setlist = (id: string) => lib.setlists.find((row) => row.setlistId === id)?.canEdit;
      const song = (id: string) => lib.songs.find((row) => row.songId === id)?.canEdit;
      assert.deepEqual({ own: setlist(own.setlistId), legacy: setlist(legacy.flags), terrysSong: song(a.songId), danasSong: song(danas.songId) }, expected, `${who.name}'s flags`);
      for (const row of [...lib.setlists, ...lib.songs]) assert.equal(typeof row.canEdit, "boolean", `${who.name}: every row carries canEdit`);
    }
    assert.equal(own.canEdit, true, "the share's own reply says so too");
  });

  await check("creator-edits-legacy: the creator renames and removes a member's older setlist, an admin and a member get not-yours", async () => {
    const before = await setlistIn(ann, band, legacy.edits);
    for (const who of [mike, ann]) {
      assert.deepEqual(refusal(await edit(who, band, legacy.edits, 1, { name: "Hijacked" })), [403, "not-yours"], `${who.name} can't rename it`);
      assert.deepEqual(refusal(await remove(who, band, legacy.edits)), [403, "not-yours"], `${who.name} can't remove it`);
    }
    assert.deepEqual(await setlistIn(ann, band, legacy.edits), before, "and the row is unchanged");
    const renamed = ok(await edit(terry, band, legacy.edits, 1, { name: "Friday set", songIds: before!.songIds, tags: before!.tags }), "Terry renames it");
    assert.deepEqual([renamed.name, renamed.rev, renamed.sharedBy, renamed.canEdit], ["Friday set", 2, dana.userId, true], "it is still Dana's share");
    assert.equal((await setlistIn(dana, band, legacy.edits))?.name, "Friday set", "Dana sees the new name");
    ok(await remove(terry, band, legacy.edits), "Terry removes it");
    ok(await remove(terry, band, legacy.edits), "a repeated remove answers the same");
    const after = await library(dana, band);
    assert.equal(after.setlists.some((row) => row.setlistId === legacy.edits), false, "it is gone for Dana");
    const songs = after.songs.map((row) => row.songId);
    assert.ok(songs.includes(danas.songId) && songs.includes(onlyHere.songId), "and no chart left the band with it, not even one no other setlist has");
  });

  await check("left-member-row: the creator removes the setlist of a member who left, who can't touch it", async () => {
    ok(await lee.call("/api/bands/leave", { bandId: band }), "Lee leaves");
    assert.deepEqual(refusal(await edit(lee, band, legacy.left, 1, { name: "Mine" })), [403, "not-a-member"], "Lee is out");
    await letIn(lee);
    assert.equal((await setlistIn(lee, band, legacy.left))?.canEdit, false, "back as a guest, Lee reads the old setlist but may not change it");
    assert.deepEqual(refusal(await edit(lee, band, legacy.left, 1, { name: "Mine" })), [403, "guest"], "and the Worker refuses");
    assert.equal((await setlistIn(terry, band, legacy.left))?.canEdit, true, "Terry may change it");
    ok(await remove(terry, band, legacy.left), "Terry removes it");
    assert.equal(await setlistIn(terry, band, legacy.left), undefined, "the row is gone");
  });

  await check("chart-sharer-only: the creator can't edit or remove a member's chart", async () => {
    const before = (await library(terry, band)).songs.find((row) => row.songId === danas.songId);
    assert.deepEqual(refusal(await terry.call("/api/bands/library/edit-song", { bandId: band, songId: danas.songId, base: 1, song: chart("Terry's Tune") })), [403, "not-yours"], "no edit");
    assert.deepEqual(refusal(await terry.call("/api/bands/library/unshare-song", { bandId: band, songId: danas.songId })), [403, "not-yours"], "no remove");
    assert.deepEqual((await library(terry, band)).songs.find((row) => row.songId === danas.songId), before, "and the chart is unchanged");
  });

  await check("removed-member: a removed member may change nothing", async () => {
    ok(await terry.call("/api/bands/remove", { bandId: band, userId: ann.userId }), "Terry removes Ann");
    assert.deepEqual(refusal(await edit(ann, band, legacy.refused, 1, { keys: {} })), [403, "not-a-member"], "no edit");
    assert.deepEqual(refusal(await remove(ann, band, legacy.refused)), [403, "not-a-member"], "no remove");
  });

  await check("create-once: the same shareId twice is one setlist, and with no shareId each call makes one", async () => {
    const count = async () => (await library(terry, band)).setlists.length;
    const start = await count();
    const shareId = newId();
    const first = ok(await share(terry, band, { name: "Once", songIds: [a.songId], shareId }), "the first send");
    const again = ok(await share(terry, band, { name: "Once", songIds: [a.songId], shareId }), "the retry");
    assert.equal(first.setlistId, `setlist_${shareId}`, "the id comes from the shareId");
    assert.deepEqual(again, first, "the retry answers with the same row");
    const pair = await Promise.all([1, 2].map(() => share(terry, band, { name: "Pair", shareId: "p".repeat(43) })));
    assert.deepEqual(pair.map((reply) => reply.body.setlistId), Array(2).fill(`setlist_${"p".repeat(43)}`), "two sends at once are one row");
    assert.equal(await count(), start + 2, "two rows in all");
    const loose = [ok(await share(terry, band, { name: "Loose" }), "no shareId"), ok(await share(terry, band, { name: "Loose" }), "no shareId again")];
    assert.notEqual(loose[0].setlistId, loose[1].setlistId, "without a shareId each call is its own setlist");
    for (const bad of ["short", "x".repeat(15), "x".repeat(44), `${"x".repeat(16)}/`, `${"x".repeat(16)} `, 7, null]) {
      assert.deepEqual(refusal(await share(terry, band, { shareId: bad })), [400, "bad-request"], `${js(bad)} is no shareId`);
    }
    assert.equal(await count(), start + 4, "a refused shareId stores nothing");
  });

  await check("create-once-other: the same shareId from another caller is refused and changes nothing", async () => {
    const before = await setlistIn(terry, band, legacy.refused);
    assert.deepEqual(refusal(await share(terry, band, { name: "Taken", shareId: legacy.refused.slice("setlist_".length) })), [403, "not-yours"], "Dana's id is hers");
    assert.deepEqual(refusal(await share(dana, band, { name: "Taken", shareId: newId() })), [403, "not-creator"], "a member still can't share one");
    assert.deepEqual(await setlistIn(terry, band, legacy.refused), before, "Dana's row is unchanged");
  });

  await check("create-after-remove: a late retry doesn't bring a removed setlist back", async () => {
    const shareId = newId();
    const made = ok(await share(terry, band, { name: "Short lived", shareId }), "made");
    ok(await remove(terry, band, made.setlistId), "removed");
    assert.deepEqual(refusal(await share(terry, band, { name: "Short lived", shareId, choice: "private" })), [404, "not-found"], "the retry hears it is gone");
    assert.equal(await setlistIn(terry, band, made.setlistId), undefined, "and it stays gone");
  });

  await check("stale-base: an edit from an old rev is 409 changed with the current row", async () => {
    const made = ok(await share(terry, band, { name: "Stale", songIds: [a.songId], keys: { [a.songId]: 1 } }), "made");
    ok(await edit(terry, band, made.setlistId, 1, { name: "Newer", songIds: [a.songId] }), "one edit");
    const late = await edit(terry, band, made.setlistId, 1, { name: "Older", songIds: [a.songId], keys: { [a.songId]: 9 } });
    assert.deepEqual(refusal(late), [409, "changed"], "the late edit");
    assert.deepEqual([late.body.current.name, late.body.current.rev, late.body.current.canEdit, late.body.current.keys], ["Newer", 2, true, { [a.songId]: 1 }], "carries the row as it is");
  });

  // -------------------------------------------------------------------------------------------------------------------
  // Shared keys
  // -------------------------------------------------------------------------------------------------------------------

  /** A new setlist of songs a and b with keys 2 and -3, saved by an edit. */
  const keyed = async (name: string, songIds = [a.songId, b.songId], keys: Keys = { [a.songId]: 2, [b.songId]: -3 }) => {
    const made = ok(await share(terry, band, { name, songIds }), `${name} is made`);
    return ok(await edit(terry, band, made.setlistId, 1, { name, songIds, keys }), `${name} gets its keys`) as BandSetlist;
  };

  await check("keys-roundtrip: the creator's keys reach a member's library read", async () => {
    const row = await keyed("Roundtrip");
    assert.deepEqual(row.keys, { [a.songId]: 2, [b.songId]: -3 }, "the save's reply");
    assert.deepEqual((await setlistIn(mike, band, row.setlistId))?.keys, { [a.songId]: 2, [b.songId]: -3 }, "Mike's read");
    for (const other of (await library(mike, band)).setlists) assert.equal(typeof other.keys, "object", "every setlist carries keys");
  });

  await check("keys-member-refused: a member who is neither sharer nor creator can't set a key", async () => {
    const row = await keyed("Guarded");
    const before = await setlistIn(mike, band, row.setlistId);
    for (const who of [dana, mike]) {
      assert.deepEqual(refusal(await edit(who, band, row.setlistId, 2, { name: "Guarded", songIds: row.songIds, keys: { [a.songId]: 7 } })), [403, "not-yours"], `${who.name} is refused`);
    }
    assert.deepEqual(await setlistIn(mike, band, row.setlistId), before, "the row is unchanged");
  });

  await check("keys-kept: an edit with no keys field renames the setlist and keeps its keys", async () => {
    const row = await keyed("Kept");
    const renamed = ok(await edit(terry, band, row.setlistId, 2, { name: "Kept, renamed", songIds: [b.songId, a.songId] }), "a rename and reorder from an old script");
    assert.equal(renamed.rev, 3, "the rev rose by one");
    const read = await setlistIn(mike, band, row.setlistId);
    assert.deepEqual([read?.name, read?.songIds, read?.keys], ["Kept, renamed", [b.songId, a.songId], { [a.songId]: 2, [b.songId]: -3 }], "Mike's read");
    const cleared = ok(await edit(terry, band, row.setlistId, 3, { name: "Kept", songIds: row.songIds, keys: {} }), "an edit that sends no key at all");
    assert.deepEqual(cleared.keys, {}, "clears them");
  });

  await check("keys-pruned: a song taken off the list loses its key, and comes back as written", async () => {
    const row = await keyed("Pruned");
    const cut = ok(await edit(terry, band, row.setlistId, 2, { songIds: [a.songId] }), "b goes");
    assert.deepEqual(cut.keys, { [a.songId]: 2 }, "with its key");
    const back = ok(await edit(terry, band, row.setlistId, 3, { songIds: [a.songId, b.songId] }), "b comes back");
    assert.deepEqual(back.keys, { [a.songId]: 2 }, "as written");
    const gone = await shareSong(terry, band, "Passing Through");
    const holder = await keyed("Holder", [a.songId, gone.songId], { [a.songId]: 5, [gone.songId]: 6 });
    ok(await terry.call("/api/bands/library/unshare-song", { bandId: band, songId: gone.songId }), "a chart leaves the band");
    const read = await setlistIn(mike, band, holder.setlistId);
    assert.deepEqual([read?.songIds, read?.keys], [[a.songId], { [a.songId]: 5 }], "and takes its key with it");
    const late = await edit(terry, band, holder.setlistId, 2, { songIds: [a.songId] });
    assert.deepEqual([...refusal(late), late.body.current?.keys], [409, "changed", { [a.songId]: 5 }], "a stale edit is shown no key for it either");
  });

  await check("keys-bad: 12, 1.5 and \"2\" are bad-request, a key for a song off the list is dropped", async () => {
    const row = await keyed("Bad");
    for (const bad of [12, 1.5, "2"]) {
      assert.deepEqual(refusal(await edit(terry, band, row.setlistId, 2, { name: "Bad", songIds: row.songIds, keys: { [a.songId]: bad } })), [400, "bad-request"], `an edit with ${js(bad)}`);
      assert.deepEqual(refusal(await share(terry, band, { name: "Bad share", songIds: [a.songId], keys: { [a.songId]: bad } })), [400, "bad-request"], `a share with ${js(bad)}`);
    }
    const lib = await library(mike, band);
    assert.deepEqual(lib.setlists.find((item) => item.setlistId === row.setlistId), { ...row, canEdit: false, localId: null }, "nothing was saved");
    assert.equal(lib.setlists.some((item) => item.name === "Bad share"), false, "or made");
    const dropped = ok(await edit(terry, band, row.setlistId, 2, { name: "Bad", songIds: [a.songId], keys: { [a.songId]: 1, [b.songId]: 4 } }), "a key for b, which is off the list");
    assert.deepEqual(dropped.keys, { [a.songId]: 1 }, "is dropped");
  });

  await check("share-with-keys: a share with keys and a shareId, sent twice, is one row with those keys", async () => {
    const shareId = newId();
    const fields = { name: "Keyed share", songIds: [a.songId, b.songId], keys: { [a.songId]: -11, [b.songId]: 11, off_list: 1 }, shareId };
    const first = ok(await share(terry, band, fields), "the first send");
    const again = ok(await share(terry, band, fields), "the retry");
    assert.deepEqual(first.keys, { [a.songId]: -11, [b.songId]: 11 }, "the keys, without the one off the list");
    assert.deepEqual(again, first, "the retry answers with the same row");
    const rows = (await library(mike, band)).setlists.filter((row) => row.name === "Keyed share");
    assert.deepEqual(rows.map((row) => row.keys), [first.keys], "one row");
  });

  await check("keys-duplicate-chart: when two rows become one chart, the setlist's key follows the row that is shown", async () => {
    const older = await shareSong(terry, band, "Twin");
    const newer = await shareSong(terry, band, "Twin Two");
    const row = await keyed("Twins", [newer.songId, a.songId], { [newer.songId]: 3 });
    ok(await terry.call("/api/bands/library/edit-song", { bandId: band, songId: newer.songId, base: 1, song: chart("Twin") }), "the newer row becomes the same chart");
    const read = await setlistIn(mike, band, row.setlistId);
    assert.deepEqual([read?.songIds, read?.keys], [[older.songId, a.songId], { [older.songId]: 3 }], "the key is on the shown id");
    ok(await edit(terry, band, row.setlistId, 2, { name: "Twins, renamed", songIds: read!.songIds }), "an old script saves the list it was shown");
    assert.deepEqual((await setlistIn(mike, band, row.setlistId))?.keys, { [older.songId]: 3 }, "and the key is still there");
  });

  // -------------------------------------------------------------------------------------------------------------------
  // Perf
  // -------------------------------------------------------------------------------------------------------------------

  await check("perf: the median of 50 library reads, 30 setlists and 200 songs", async () => {
    const big = await makeBand(terry, "Big Book", [mike, dana]);
    const songIds: string[] = [];
    for (let n = 0; n < 200; n += 1) songIds.push((await shareSong(n % 2 ? dana : terry, big, `Song ${n}`)).songId);
    for (let n = 0; n < 30; n += 1) {
      const list = Array.from({ length: 20 }, (_, at) => songIds[(n * 7 + at) % 200]);
      ok(await share(terry, big, { name: `Set ${n}`, songIds: list, keys: Object.fromEntries(list.map((id, at) => [id, (at % 23) - 11])) }), `Set ${n}`);
    }
    const lib = await library(mike, big);
    assert.deepEqual([lib.songs.length, lib.setlists.length], [200, 30], "the band under test");
    for (let n = 0; n < 10; n += 1) await library(mike, big);
    const times: number[] = [];
    for (let n = 0; n < 50; n += 1) {
      const start = performance.now();
      await library(mike, big);
      times.push(performance.now() - start);
    }
    times.sort((x, y) => x - y);
    const median = (times[24] + times[25]) / 2;
    const base = Number(process.env.BDT_PERF_BASE_MS) || null;
    console.log(`     perf library read: median ${median.toFixed(2)} ms, p10 ${times[4].toFixed(2)}, p90 ${times[44].toFixed(2)}, ${js(lib).length} chars${base ? `, base ${base} ms, ${(median / base).toFixed(2)}x` : ""}`);
    if (base) assert.ok(median <= base * 1.25, `median ${median.toFixed(2)} ms is over 1.25 times the base ${base} ms`);
  });
} finally {
  await api?.worker.dispose();
  rmSync(state, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
