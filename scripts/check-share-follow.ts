import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import { Phone as ApiPhone, startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { fakeDom } from "./fake-dom.ts";

/**
 * check:share-follow. The owner shares a setlist with a band from the builder; the band's copy follows the owner's
 * later edits in Mine, and a deleted setlist or song leaves the band. Part 1 runs `src/share-sync.ts` in Node against
 * the Worker's own band library code (`worker/room-library.ts`) on node:sqlite: 500+ seeded libraries, lost replies,
 * offline, a stale base, an account switch, old saved shapes. Part 2 runs the app in Edge or Chrome (`CHROME`) against
 * a local Worker: Sam signs up in the page, Terry is the bandmate by API. Paths come from fileURLToPath and join.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---------------------------------------------------------------- Part 1: Node

class MemoryStorage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  clear() {
    this.items.clear();
  }
}
Object.assign(globalThis, { localStorage: new MemoryStorage() });

const stubWorkers: Plugin = {
  name: "stub-cloudflare-workers",
  setup(on) {
    on.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cloudflare:workers", namespace: "stub" }));
    on.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class DurableObject {}; export const env = {};", loader: "js" }));
  },
};

async function bundle<T>(contents: string, platform: "browser" | "node", dir = root): Promise<T> {
  const bundled = await build({
    stdin: { contents, resolveDir: dir, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform,
    jsx: "automatic",
    loader: { ".css": "empty" },
    plugins: [stubWorkers],
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-share-follow-")), "bundle.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

type Choice = "private" | "public";
type Song = SongContent & { id: number; ref: string; copy?: { id: string; canSendOn: boolean } };
type Setlist = { id: number; name: string; songRefs: string[]; copy?: { id: string; canSendOn: boolean } };
type Library = { songs: Song[]; setlists: Setlist[] };
type WireSong = {
  songId: string;
  song: { chordpro: string } | SongContent;
  sharedBy: string;
  localId: number | null;
  rev: number;
  sharedAs: Choice;
  canSendOn: boolean;
};
type WireSetlist = {
  setlistId: string;
  name: string;
  songIds: string[];
  tags: string[];
  sharedBy: string;
  localId: number | null;
  rev: number;
  sharedAs: Choice;
};
type WireLibrary = { songs: WireSong[]; setlists: WireSetlist[]; aliases?: Record<string, string> };
type Step = { kind: string; [key: string]: unknown };
type Plan = { steps: Step[]; blocked: Record<number, string> };
type Foreign = { songs: number[]; setlists: number[] };
type Want = { setlistId: number; bandId: string; choice: Choice };
type Result = {
  outcome: string;
  sent: number;
  shared: Record<number, { bandId: string; name: string }[]>;
  blocked: Record<number, { bandId: string; reason: string }[]>;
  refusal?: string;
};
type Deps = {
  api: <T>(path: string, body?: object) => Promise<T>;
  account: () => string | null;
  own: () => { own: Library; foreign: Foreign };
  wait?: (ms: number) => Promise<void>;
  newId?: () => string;
};
type Phone = {
  planShare(input: { me: string; bandId: string; own: Library; foreign?: Foreign; library: WireLibrary; want?: Want }): Plan;
  follow(deps: Deps, owner: string, want?: Want): Promise<Result>;
  requestFollow(owner: string, want: Want | undefined, deps: Deps): Promise<Result>;
  shareBlock(setlist: Setlist, songs: Song[], bandId: string): string | null;
  ApiError: new (reason: string, status?: number) => Error;
  songToChordPro(song: SongContent): string;
  chordProToSong(text: string): SongContent;
};

let phone: Phone | null = null;
let phoneProblem = "";
try {
  phone = await bundle<Phone>(
    `export * from "./src/share-sync.ts"; export { ApiError } from "./src/sign-in-methods.ts"; export { songToChordPro, chordProToSong } from "./src/chordpro.ts";`,
    "browser",
  );
} catch (error) {
  phoneProblem = `src/share-sync.ts does not load: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`;
}
const need = (): Phone => {
  assert.ok(phone, phoneProblem || "src/share-sync.ts");
  return phone;
};

/** The Worker code bundled at run time. Check scripts are never type-checked; this names its surface loosely: any member, callable. */
type Loose = { [key: string]: Loose } & ((...args: unknown[]) => Loose);
const w = await bundle<Loose>(
  `export { createLibraryTables, bandLibrary, songIn, printOf, storedChordPro } from "./worker/room-library.ts";
   export { createMemberTables, bandRoom } from "./worker/room-members.ts";
   export { createGigTables } from "./worker/room-gig.ts";
   export { chartStamp } from "./src/chart-key.ts";`,
  "node",
);
const { DatabaseSync } = await import("node:sqlite");

const OWNER = "u-own";
const MATE = "u-mate";
const BAND = "band_PorchBand000000000000";
const SIDE = "band_SideBand0000000000000";

/** One band room on node:sqlite, run by the Worker's own member and library code. */
function bandRoomOf(bandId: string, name: string) {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query: string, ...bindings: unknown[]) {
      const statement = db.prepare(query);
      const reads = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(query) || /\bRETURNING\b/i.test(query);
      const rows = reads ? (statement.all(...(bindings as never[])) as Record<string, unknown>[]) : [];
      if (!reads) statement.run(...(bindings as never[]));
      return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() };
    },
  };
  const band = { sql, bandId };
  w.createMemberTables(sql);
  w.createLibraryTables(sql);
  w.createGigTables(sql);
  w.bandRoom.create(band, { userId: MATE, name: "Terry" }, name, 1);
  w.bandRoom.join(band, { userId: OWNER, name: "Sam" }, { inviterId: MATE, madeAt: 2 }, 3);
  return { band, name, sql };
}

type Fault = "offline" | "lost" | null;

/** The Worker's library routes for one user, with a hook that drops a call before it runs (offline) or after (a lost reply). */
class Server {
  rooms = new Map<string, ReturnType<typeof bandRoomOf>>();
  now = 1_700_000_000_000;
  calls: string[] = [];
  constructor(...bands: [string, string][]) {
    for (const [bandId, name] of bands) this.rooms.set(bandId, bandRoomOf(bandId, name));
  }
  api(userId: string, fault: (path: string, at: number) => Fault = () => null): Deps["api"] {
    return async (path, body = {}) => {
      const at = this.calls.push(path) - 1;
      const dropped = fault(path, at);
      if (dropped === "offline") throw new (need().ApiError)("offline", 0);
      const reply = await this.route(userId, path, body as Record<string, Loose>);
      if (dropped === "lost") throw new (need().ApiError)("offline", 0);
      return JSON.parse(js(reply));
    };
  }
  async route(userId: string, path: string, body: Record<string, Loose>): Promise<unknown> {
    if (path === "/api/bands") return { bands: [...this.rooms.values()].map((room) => w.bandRoom.summary(room.band, userId)).filter(Boolean) };
    const room = this.rooms.get(body.bandId);
    if (!room) throw new (need().ApiError)("not-a-member", 403);
    const band = room.band;
    const now = (this.now += 1000);
    const shaped = (item: Loose) => ({ ...item, song: w.storedChordPro(item.song) });
    try {
      switch (path) {
        case "/api/bands/library": {
          const lib = w.bandLibrary.view(band, userId);
          return { ...lib, songs: lib.songs.map(shaped) };
        }
        case "/api/bands/library/share-song": {
          const song = w.songIn(body.song);
          const print = await w.printOf(song);
          const share = {
            song,
            print,
            localId: Number.isSafeInteger(body.localId) ? body.localId : null,
            choice: body.choice,
            sentId: body.shareId ?? null,
          };
          return shaped(w.bandLibrary.shareSong(band, userId, share, null, now, w.chartStamp(song) !== "[]"));
        }
        case "/api/bands/library/share-setlist":
          return w.bandLibrary.shareSetlist(
            band,
            userId,
            { name: String(body.name).trim(), songIds: body.songIds, tags: body.tags, localId: body.localId ?? null, choice: body.choice },
            now,
          );
        case "/api/bands/library/edit-song": {
          const song = w.songIn(body.song);
          const saved = w.bandLibrary.editSong(band, userId, body.songId, body.base, { song, print: await w.printOf(song) }, now);
          if (saved.changed) throw new (need().ApiError)("changed", 409);
          return shaped(saved.item);
        }
        case "/api/bands/library/edit-setlist": {
          const saved = w.bandLibrary.editSetlist(
            band,
            userId,
            body.setlistId,
            body.base,
            { name: String(body.name).trim(), songIds: body.songIds, tags: body.tags },
            now,
          );
          if (saved.changed) throw new (need().ApiError)("changed", 409);
          return saved.item;
        }
        case "/api/bands/library/unshare-song":
          w.bandLibrary.unshareSong(band, userId, body.songId, now);
          return { ok: true };
        case "/api/bands/library/unshare-setlist":
          w.bandLibrary.unshareSetlist(band, userId, body.setlistId, now);
          return { ok: true };
      }
    } catch (error) {
      if (error instanceof Error && error.constructor.name !== "ApiError" && error.message !== "changed")
        throw new (need().ApiError)(error.message, 400);
      throw error;
    }
    throw new (need().ApiError)("not_found", 404);
  }
  view(userId: string, bandId = BAND): WireLibrary {
    const lib = w.bandLibrary.view(this.rooms.get(bandId)!.band, userId);
    return JSON.parse(js({ ...lib, songs: lib.songs.map((item: Loose) => ({ ...item, song: w.storedChordPro(item.song) })) }));
  }
  /** Every stored band song row the owner made, hidden duplicates too. */
  storedSongs(bandId = BAND) {
    return this.rooms.get(bandId)!.sql.exec(`SELECT song_id, local_id FROM band_songs WHERE shared_by = ?`, OWNER).toArray() as {
      song_id: string;
      local_id: number | null;
    }[];
  }
  storedSetlists(bandId = BAND) {
    return this.rooms.get(bandId)!.sql.exec(`SELECT setlist_id, local_id FROM band_setlists WHERE shared_by = ?`, OWNER).toArray() as {
      setlist_id: string;
      local_id: number | null;
    }[];
  }
}

const BASE: Omit<SongContent, "title" | "body"> = {
  artist: "Sam",
  keyLabel: "G",
  keyRoot: "G",
  keyMode: "major",
  keyNote: "",
  tempo: 100,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: null,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
} as Omit<SongContent, "title" | "body">;
const BODIES: SongContent["body"][] = [
  [],
  [{ heading: "Verse 1", lines: [{ chords: "G       C", lyrics: "Down by the river" }] }],
  [{ heading: "Verse 1", lines: [{ chords: "Am      F", lyrics: "Down by the river" }] }],
  [{ heading: "Chorus", lines: [{ chords: "D       G", lyrics: "Light on the water" }] }],
];
const TITLES = ["Ash Road", "Birch Lane", "Cedar Hill", "Dune Walk", "Elm Street", "Fern Gully"];

const songOf = (id: number, title: string, body: number, copy?: Song["copy"]): Song => {
  const p = need();
  const parsed = p.chordProToSong(p.songToChordPro({ ...BASE, title, body: BODIES[body] } as SongContent));
  return { ...parsed, id, ref: `local/${id}`, ...(copy ? { copy } : {}) } as Song;
};
const titlesOf = (lib: WireLibrary, setlist: WireSetlist | undefined) => {
  const p = need();
  const byId = new Map(lib.songs.map((row) => [row.songId, row]));
  return (setlist?.songIds ?? []).map((id) => {
    const row = byId.get(id);
    return row ? ("chordpro" in row.song ? p.chordProToSong(row.song.chordpro).title : row.song.title) : "?";
  });
};
const ownTitles = (own: Library, setlist: Setlist) => setlist.songRefs.flatMap((ref) => own.songs.find((song) => song.ref === ref)?.title ?? []);
const clone = <T>(value: T): T => structuredClone(value);
const depsFor = (
  server: Server,
  own: () => Library,
  fault?: (path: string, at: number) => Fault,
  foreign: Foreign = { songs: [], setlists: [] },
  account = () => OWNER as string | null,
): Deps => {
  let n = 0;
  return {
    api: server.api(OWNER, fault),
    account,
    own: () => ({ own: clone(own()), foreign }),
    wait: async () => {},
    newId: () => `sent-${(n += 1)}-${Math.random().toString(36).slice(2)}`,
  };
};
const setlistRow = (lib: WireLibrary, localId: number) => lib.setlists.find((row) => row.sharedBy === OWNER && row.localId === localId);

/** A small library: four songs, a setlist of three. */
function starter(): Library {
  const songs = [songOf(1, "Ash Road", 1), songOf(2, "Birch Lane", 2), songOf(3, "Cedar Hill", 3), songOf(4, "Dune Walk", 1)];
  return { songs, setlists: [{ id: 1, name: "Friday Set", songRefs: ["local/1", "local/2", "local/3"] }] };
}

await check("a shared setlist reaches the band, and the same input twice sends nothing", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"]);
  const own = starter();
  const first = await p.follow(
    depsFor(server, () => own),
    OWNER,
    { setlistId: 1, bandId: BAND, choice: "public" },
  );
  assert.equal(first.outcome, "done", js(first));
  assert.deepEqual(
    first.shared[1]?.map((item) => item.name),
    ["Porch Band"],
    "the result names the band",
  );
  const mate = server.view(MATE);
  assert.deepEqual(titlesOf(mate, mate.setlists[0]), ["Ash Road", "Birch Lane", "Cedar Hill"], "the bandmate sees the setlist in order");
  const again = await p.follow(
    depsFor(server, () => own),
    OWNER,
  );
  assert.equal(again.sent, 0, `a second run sends nothing (${js(again)})`);
  assert.equal(p.planShare({ me: OWNER, bandId: BAND, own, library: server.view(OWNER) }).steps.length, 0, "and plans nothing");
});

await check("the bandmate sees a reorder, an added song, an edited chart and a rename (planner)", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"]);
  const own = starter();
  await p.follow(
    depsFor(server, () => own),
    OWNER,
    { setlistId: 1, bandId: BAND, choice: "private" },
  );
  own.setlists[0] = { ...own.setlists[0], name: "Friday Late", songRefs: ["local/3", "local/1", "local/2", "local/4"] };
  own.songs[0] = songOf(1, "Ash Road", 3);
  const result = await p.follow(
    depsFor(server, () => own),
    OWNER,
  );
  assert.equal(result.outcome, "done", js(result));
  const mate = server.view(MATE);
  assert.equal(mate.setlists[0].name, "Friday Late");
  assert.equal(mate.setlists[0].sharedAs, "private", "the choice made once stays");
  assert.deepEqual(titlesOf(mate, mate.setlists[0]), ["Cedar Hill", "Ash Road", "Birch Lane", "Dune Walk"]);
  const ash = mate.songs.find((row) => "chordpro" in row.song && row.song.chordpro.includes("Ash Road"))!;
  const lyrics = p
    .chordProToSong((ash.song as { chordpro: string }).chordpro)
    .body.flatMap((section) => section.lines.map((line) => line.lyrics.trim()));
  assert.deepEqual(lyrics, ["Light on the water"], "the edited chart reached the band");
});

await check("a deleted setlist and a deleted song leave the band (planner)", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"]);
  const own = starter();
  own.setlists.push({ id: 2, name: "Sunday Set", songRefs: ["local/4", "local/2"] });
  await p.follow(
    depsFor(server, () => own),
    OWNER,
    { setlistId: 1, bandId: BAND, choice: "public" },
  );
  await p.follow(
    depsFor(server, () => own),
    OWNER,
    { setlistId: 2, bandId: BAND, choice: "public" },
  );
  own.songs = own.songs.filter((song) => song.id !== 2);
  for (const setlist of own.setlists) setlist.songRefs = setlist.songRefs.filter((ref) => ref !== "local/2");
  own.setlists = own.setlists.filter((setlist) => setlist.id !== 1);
  const result = await p.follow(
    depsFor(server, () => own),
    OWNER,
  );
  assert.equal(result.outcome, "done", js(result));
  const mate = server.view(MATE);
  assert.deepEqual(
    mate.setlists.map((row) => row.name),
    ["Sunday Set"],
    "the deleted setlist is gone",
  );
  assert.deepEqual(titlesOf(mate, mate.setlists[0]), ["Dune Walk"]);
  assert.ok(!mate.songs.some((row) => "chordpro" in row.song && row.song.chordpro.includes("Birch Lane")), "the deleted song is gone");
  assert.ok(
    !mate.songs.some((row) => "chordpro" in row.song && row.song.chordpro.includes("Ash Road")),
    "a song only the deleted setlist used is gone",
  );
});

await check("a lost reply and retry make one row", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"]);
  const own = starter();
  let lostSong = false;
  let lostSetlist = false;
  const fault = (path: string): Fault => {
    if (path.endsWith("/share-song") && !lostSong) return ((lostSong = true), "lost");
    if (path.endsWith("/share-setlist") && !lostSetlist) return ((lostSetlist = true), "lost");
    return null;
  };
  const result = await p.follow(
    depsFor(server, () => own, fault),
    OWNER,
    { setlistId: 1, bandId: BAND, choice: "public" },
  );
  assert.ok(lostSong && lostSetlist, "both replies were lost");
  assert.equal(result.outcome, "done", js(result));
  assert.equal(server.storedSetlists().length, 1, `one band setlist (${js(server.storedSetlists())})`);
  assert.deepEqual(
    server
      .storedSongs()
      .map((row) => row.local_id)
      .sort(),
    [1, 2, 3],
    "one band song per own song",
  );
  assert.equal(p.planShare({ me: OWNER, bandId: BAND, own, library: server.view(OWNER) }).steps.length, 0);
});

await check("an offline edit follows after reconnect, no duplicate band song (EC-04)", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"]);
  const own = starter();
  await p.follow(
    depsFor(server, () => own),
    OWNER,
    { setlistId: 1, bandId: BAND, choice: "public" },
  );
  own.setlists[0].songRefs = ["local/2", "local/4", "local/1", "local/3"];
  const before = server.view(MATE);
  const offline = await p.follow(
    depsFor(
      server,
      () => own,
      () => "offline",
    ),
    OWNER,
  );
  assert.equal(offline.outcome, "offline", js(offline));
  assert.equal(offline.sent, 0);
  assert.deepEqual(server.view(MATE), before, "nothing changed while offline");
  const back = await p.follow(
    depsFor(server, () => own),
    OWNER,
  );
  assert.equal(back.outcome, "done", js(back));
  const mate = server.view(MATE);
  assert.deepEqual(titlesOf(mate, mate.setlists[0]), ["Birch Lane", "Dune Walk", "Ash Road", "Cedar Hill"]);
  assert.deepEqual(
    server
      .storedSongs()
      .map((row) => row.local_id)
      .sort(),
    [1, 2, 3, 4],
    "no duplicate band song",
  );
});

await check("a stale base hears changed and the next round converges", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"]);
  const own = starter();
  await p.follow(
    depsFor(server, () => own),
    OWNER,
    { setlistId: 1, bandId: BAND, choice: "public" },
  );
  own.setlists[0].songRefs = ["local/3", "local/2", "local/1"];
  let bumped = false;
  const fault = (path: string): Fault => {
    if (path.endsWith("/edit-setlist") && !bumped) {
      bumped = true;
      // Another phone of the owner's edits the band row first.
      const row = setlistRow(server.view(OWNER), 1)!;
      w.bandLibrary.editSetlist(
        server.rooms.get(BAND)!.band,
        OWNER,
        row.setlistId,
        row.rev,
        { name: "Other Phone", songIds: row.songIds, tags: [] },
        (server.now += 1000),
      );
    }
    return null;
  };
  const result = await p.follow(
    depsFor(server, () => own, fault),
    OWNER,
  );
  assert.ok(bumped, "the base went stale");
  assert.equal(result.outcome, "done", js(result));
  const mate = server.view(MATE);
  assert.equal(mate.setlists[0].name, "Friday Set");
  assert.deepEqual(titlesOf(mate, mate.setlists[0]), ["Cedar Hill", "Birch Lane", "Ash Road"]);
});

await check("an account switch mid-run stops before the next write", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"]);
  const own = starter();
  let account: string | null = OWNER;
  const deps = depsFor(
    server,
    () => own,
    (path) => {
      if (path.endsWith("/share-song")) account = "u-other";
      return null;
    },
    { songs: [], setlists: [] },
    () => account,
  );
  const result = await p.follow(deps, OWNER, { setlistId: 1, bandId: BAND, choice: "public" });
  assert.equal(result.outcome, "switched", js(result));
  assert.equal(server.storedSetlists().length, 0, "no setlist went out");
  assert.ok(server.storedSongs().length <= 1, "at most the write already on its way");
});

await check(
  "old shapes: a band row with no localId, a legacy song object, no aliases, and a row another account left are never touched",
  async () => {
    const p = need();
    const own = starter();
    const legacy = { ...BASE, title: "Ash Road", body: BODIES[2] } as SongContent;
    const base = { sharedBy: OWNER, rev: 1, sharedAs: "public" as const, canSendOn: true };
    const library: WireLibrary = {
      songs: [
        { ...base, songId: "song_old", song: legacy, localId: null },
        { ...base, songId: "song_left", song: { chordpro: p.songToChordPro(legacy) }, localId: 77 },
      ],
      setlists: [
        { ...base, setlistId: "setlist_old", name: "Old Share", songIds: ["song_old"], tags: ["old"], localId: null },
        { ...base, setlistId: "setlist_left", name: "Left Here", songIds: ["song_left"], tags: [], localId: 55 },
      ],
    };
    const plan = p.planShare({ me: OWNER, bandId: BAND, own, foreign: { songs: [77], setlists: [55] }, library });
    assert.deepEqual(plan.steps, [], "nothing to send");
    const unknown = p.planShare({ me: OWNER, bandId: BAND, own, library });
    assert.deepEqual(
      unknown.steps.map((step) => step.kind).sort(),
      ["unshare-setlist", "unshare-song"],
      "without the left-here mark they are the owner's own, gone",
    );
  },
);

await check("a setlist with a song from another band says why and sends nothing", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"], [SIDE, "Side Band"]);
  const own = starter();
  own.setlists[0].songRefs.push(`${SIDE}/song_side`);
  own.setlists.push({ id: 2, name: "Copy Set", songRefs: ["local/9"] });
  own.songs.push(songOf(9, "Fern Gully", 2, { id: "copy_9", canSendOn: false }));
  assert.equal(p.shareBlock(own.setlists[0], own.songs, BAND), "other-band");
  assert.equal(p.shareBlock(own.setlists[0], own.songs, SIDE), null, "the band the song is from can take it");
  assert.equal(p.shareBlock(own.setlists[1], own.songs, BAND), "private-song");
  const result = await p.follow(
    depsFor(server, () => own),
    OWNER,
    { setlistId: 1, bandId: BAND, choice: "public" },
  );
  assert.deepEqual(result.blocked[1], [{ bandId: BAND, name: "Porch Band", reason: "other-band" }], js(result));
  assert.equal(result.sent, 0);
  assert.equal(server.storedSetlists().length + server.storedSongs().length, 0);
});

await check("two share taps make one band setlist", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"]);
  const own = starter();
  const deps = depsFor(server, () => own);
  const want: Want = { setlistId: 1, bandId: BAND, choice: "public" };
  const [a, b] = await Promise.all([p.requestFollow(OWNER, want, deps), p.requestFollow(OWNER, want, deps)]);
  assert.equal(a.outcome, "done", js(a));
  assert.equal(b.outcome, "done", js(b));
  assert.equal(server.storedSetlists().length, 1);
  assert.equal(b.sent, 0, "the second tap finds the band row and sends nothing");
});

await check(
  "a write that never answers ends the share as offline, the next share never writes over it (setlist or chordless song), and the band keeps one copy once it lands",
  async () => {
    const p = need();
    const within = <T>(run: Promise<T>, what: string) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error(`${what} still waits after 3 s`)), 3000)));
      return Promise.race([run, late]).finally(() => clearTimeout(timer));
    };
    // A chordless song has no print for the server to fold a second copy into, so only the phone can keep it to one row.
    for (const route of ["/share-setlist", "/share-song"]) {
      const server = new Server([BAND, "Porch Band"]);
      const own = starter();
      own.songs[0] = songOf(1, "Ash Road", 0);
      const want: Want = { setlistId: 1, bandId: BAND, choice: "public" };
      let release = () => {};
      const held = new Promise<void>((done) => (release = done));
      const stalled = depsFor(server, () => own);
      const send = stalled.api;
      let stalls = 0;
      stalled.api = async (path, body) => {
        if (path.endsWith(route) && stalls++ === 0) await held;
        return send(path, body);
      };
      // The values while the write is held are asserted after the end state, so a red run names the duplicate first.
      let second!: Awaited<ReturnType<typeof p.requestFollow>>;
      let heldSetlists = -1;
      try {
        const first = await within(p.requestFollow(OWNER, want, { ...stalled, runLimitMs: 200 } as Deps), `${route}: the share with a stalled write`);
        assert.equal(first.outcome, "offline", `${route}: the stalled share says it can't reach the server (${js(first)})`);
        assert.ok(stalls >= 1, `${route}: the held write was sent`);
        second = await within(
          p.requestFollow(OWNER, want, { ...depsFor(server, () => own), runLimitMs: 200 } as Deps),
          `${route}: the next share while the first write is still on its way`,
        );
        heldSetlists = server.storedSetlists().length;
      } finally {
        release();
      }
      await new Promise((done) => setTimeout(done, 50));
      const third = await within(p.requestFollow(OWNER, want, depsFor(server, () => own)), `${route}: the share once the write landed`);
      assert.equal(third.outcome, "done", `${route}: ${js(third)}`);
      assert.equal(server.storedSetlists().length, 1, `${route}: the band holds the setlist once`);
      assert.deepEqual(
        server
          .storedSongs()
          .map((row) => row.local_id)
          .sort(),
        [1, 2, 3],
        `${route}: the band holds each song once`,
      );
      assert.equal(p.planShare({ me: OWNER, bandId: BAND, own, library: server.view(OWNER) }).steps.length, 0, `${route}: and plans nothing more`);
      assert.equal(second.outcome, "offline", `${route}: the next share waits for the write on its way, not over it (${js(second)})`);
      assert.equal(second.sent, 0, `${route}: the next share sent nothing while the first write was on its way`);
      assert.equal(heldSetlists, 0, `${route}: no band setlist yet`);
    }
  },
);

await check("500 seeds: second plan is empty", async () => {
  const p = need();
  const SEEDS = 520;
  const seen = { faults: 0, blocked: 0, deletes: 0, folded: 0, order: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    let state = seed >>> 0;
    const rnd = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const pick = <T>(items: T[]): T => items[Math.floor(rnd() * items.length)];
    const server = new Server([BAND, "Porch Band"], [SIDE, "Side Band"]);
    const own: Library = { songs: [], setlists: [] };
    let nextSong = 1;
    const addSong = () => {
      const copy = rnd() < 0.08 ? { id: `copy_${nextSong}`, canSendOn: rnd() < 0.5 } : undefined;
      const song = songOf(nextSong++, pick(TITLES), Math.floor(rnd() * BODIES.length), copy);
      own.songs.push(song);
      return song;
    };
    for (let i = 0, n = 2 + Math.floor(rnd() * 5); i < n; i += 1) addSong();
    for (let id = 1, n = 1 + Math.floor(rnd() * 3); id <= n; id += 1) {
      const refs = own.songs.filter(() => rnd() < 0.6).map((song) => song.ref);
      if (rnd() < 0.08) refs.splice(Math.floor(rnd() * (refs.length + 1)), 0, `${SIDE}/song_elsewhere`);
      own.setlists.push({ id, name: `Set ${id}`, songRefs: refs });
    }
    // Rows from before share-follow: a song shared from Bands > Songs with no localId, and one whose own song is long gone.
    if (rnd() < 0.2)
      await server.api(OWNER)("/api/bands/library/share-song", {
        bandId: BAND,
        song: { chordpro: p.songToChordPro(pick(own.songs)) },
        choice: "public",
        localId: null,
        shareId: `old-${seed}`,
      });
    if (rnd() < 0.15)
      await server.api(OWNER)("/api/bands/library/share-song", {
        bandId: BAND,
        song: { chordpro: p.songToChordPro(songOf(999, "Gone Song", 1)) },
        choice: "public",
        localId: 999,
        shareId: `gone-${seed}`,
      });
    const choice: Choice = rnd() < 0.5 ? "public" : "private";
    const what = () =>
      `seed ${seed}: ${js(own.setlists)} songs ${js(own.songs.map((song) => [song.id, song.title, song.body.length, song.copy?.canSendOn]))}`;
    const first = await p.follow(
      depsFor(server, () => own),
      OWNER,
      { setlistId: 1, bandId: BAND, choice },
    );
    if (first.blocked[1]) seen.blocked += 1;
    for (let i = 0, n = 1 + Math.floor(rnd() * 5); i < n; i += 1) {
      const setlist = own.setlists.length ? pick(own.setlists) : null;
      const op = Math.floor(rnd() * 9);
      if (op === 0 && setlist && setlist.songRefs.length > 1) {
        const from = Math.floor(rnd() * setlist.songRefs.length);
        const [ref] = setlist.songRefs.splice(from, 1);
        setlist.songRefs.splice(Math.floor(rnd() * (setlist.songRefs.length + 1)), 0, ref);
      } else if (op === 1 && setlist) {
        const song = pick(own.songs);
        if (song && !setlist.songRefs.includes(song.ref)) setlist.songRefs.push(song.ref);
      } else if (op === 2 && setlist && setlist.songRefs.length) setlist.songRefs.splice(Math.floor(rnd() * setlist.songRefs.length), 1);
      else if (op === 3 && own.songs.length) {
        const at = Math.floor(rnd() * own.songs.length);
        own.songs[at] = songOf(
          own.songs[at].id,
          rnd() < 0.5 ? pick(TITLES) : own.songs[at].title,
          Math.floor(rnd() * BODIES.length),
          own.songs[at].copy,
        );
      } else if (op === 4 && own.songs.length) {
        const gone = pick(own.songs);
        own.songs = own.songs.filter((song) => song !== gone);
        for (const other of own.setlists) other.songRefs = other.songRefs.filter((ref) => ref !== gone.ref);
        seen.deletes += 1;
      } else if (op === 5 && setlist) {
        own.setlists = own.setlists.filter((other) => other !== setlist);
        seen.deletes += 1;
      } else if (op === 6 && setlist) setlist.name = `${pick(TITLES)} Night`;
      else if (op === 7 && setlist) setlist.songRefs.push(addSong().ref);
      else if (op === 8 && own.songs.length > 1) {
        const [a, b] = [pick(own.songs), pick(own.songs)];
        own.songs[own.songs.indexOf(a)] = songOf(
          a.id,
          b.title,
          BODIES.findIndex((body) => js(body) === js(b.body)),
          a.copy,
        );
        seen.folded += 1;
      }
    }
    if (rnd() < 0.3) {
      seen.faults += 1;
      const lose = Math.floor(rnd() * 8);
      const kind: Fault = rnd() < 0.5 ? "lost" : "offline";
      const start = server.calls.length;
      await p.follow(
        depsFor(
          server,
          () => own,
          (path, at) => (at - start === lose && path !== "/api/bands" ? kind : null),
        ),
        OWNER,
      );
    }
    const run = await p.follow(
      depsFor(server, () => own),
      OWNER,
    );
    const library = server.view(OWNER);
    const plan = p.planShare({ me: OWNER, bandId: BAND, own, library });
    if (plan.steps.length > 0) throw new Error(`${what()} run ${js(run)} second plan ${js(plan.steps)}`);
    const rows = library.setlists.filter((row) => row.sharedBy === OWNER && row.localId !== null);
    if (new Set(rows.map((row) => row.localId)).size !== rows.length) throw new Error(`${what()}: two band rows for one setlist ${js(rows)}`);
    if (rows.some((row) => !own.setlists.some((setlist) => setlist.id === row.localId)))
      throw new Error(`${what()}: a deleted setlist stayed in the band`);
    const mate = server.view(MATE);
    for (const setlist of own.setlists) {
      const row = setlistRow(mate.setlists.length ? library : library, setlist.id);
      if (!row || p.shareBlock(setlist, own.songs, BAND)) continue;
      const titles = ownTitles(own, setlist);
      if (new Set(titles).size !== titles.length) continue;
      const shown = titlesOf(
        mate,
        mate.setlists.find((other) => other.setlistId === row.setlistId),
      );
      if (js(shown) !== js(titles)) throw new Error(`${what()}: the bandmate sees ${js(shown)}, the owner has ${js(titles)}`);
      seen.order += 1;
    }
    const quiet = await p.follow(
      depsFor(server, () => own),
      OWNER,
    );
    if (quiet.sent !== 0) throw new Error(`${what()}: a third run sent ${quiet.sent}`);
  }
  console.log(
    `     ${SEEDS} seeds: ${seen.faults} with a dropped call, ${seen.blocked} blocked, ${seen.deletes} deletes, ${seen.folded} folded charts, ${seen.order} orders matched`,
  );
  assert.ok(seen.faults > 50 && seen.deletes > 100 && seen.order > 200 && seen.blocked > 5, `the seeds cover each path (${js(seen)})`);
});

await check("a refused write is sent once a run, not once a round", async () => {
  const p = need();
  const server = new Server([BAND, "Porch Band"]);
  const own = starter();
  await p.follow(
    depsFor(server, () => own),
    OWNER,
    { setlistId: 1, bandId: BAND, choice: "public" },
  );
  own.setlists[0] = { ...own.setlists[0], name: "Friday Late" };
  const deps = depsFor(server, () => own);
  const real = deps.api;
  let edits = 0;
  deps.api = async (path, body) => {
    if (path.endsWith("/edit-setlist")) {
      edits += 1;
      throw new (need().ApiError)("too-many-setlists", 403);
    }
    return real(path, body);
  };
  const result = await p.follow(deps, OWNER);
  assert.equal(result.outcome, "refused", js(result));
  assert.equal(result.refusal, "too-many-setlists");
  assert.equal(edits, 1, `the refused edit went once (${edits} times)`);
});

type Storage = {
  BACKUP_KEY: string;
  LIBRARY_KEY: string;
  SETLIST_ROW: string;
  addOwnSetlist(setlist: { name: string; songIds: number[] }): number | null;
  removeOwnSetlist(id: number): boolean;
  saveOwnSetlist(id: number, name: string, refs: string[]): boolean;
  loadLibrary(): { setlists: { id: number; name: string; songRefs: string[] }[] };
};
const storage = await bundle<Storage>(`export * from "./src/storage.ts";`, "browser");

await check("a deleted setlist's id never goes to a new setlist", () => {
  localStorage.clear();
  const a = storage.addOwnSetlist({ name: "Friday Set", songIds: [1] })!;
  const b = storage.addOwnSetlist({ name: "Encore", songIds: [1] })!;
  assert.ok(a > 0 && b > a, `two ids (${a}, ${b})`);
  // A setlist reaches a band only after a backup sent it, so the account's backup state names it. A deleted row stays named.
  const synced: Record<string, [number, string]> = { [`${storage.SETLIST_ROW}.${a}`]: [1, "a"], [`${storage.SETLIST_ROW}.${b}`]: [2, "b"] };
  const backup = () => localStorage.setItem(storage.BACKUP_KEY, js({ account: OWNER, pulled: 3, synced, at: null }));
  backup();
  assert.ok(storage.removeOwnSetlist(b), "Encore is deleted");
  const c = storage.addOwnSetlist({ name: "Wedding (private)", songIds: [1] })!;
  assert.ok(c > b, `the new setlist gets a fresh id, not Encore's (${b} then ${c})`);
  synced[`${storage.SETLIST_ROW}.${c + 5}`] = [3, "gone"];
  backup();
  const d = storage.addOwnSetlist({ name: "Sunday", songIds: [1] })!;
  assert.ok(d > c + 5, `a setlist id a backup reply names stays taken (${c + 5} then ${d})`);
  localStorage.clear();
});

await check("a library an older build saved still loads, and the next setlist id is past its highest", () => {
  localStorage.clear();
  const old = {
    songs: [],
    setlists: [{ id: 7, name: "Old Set", songIds: [1] }],
    seedPrints: { songs: {}, setlists: {} },
    lastSongId: 12,
  };
  localStorage.setItem("leadSheetsLibraryV2", js(old));
  assert.ok(
    storage.loadLibrary().setlists.some((setlist) => setlist.id === 7 && setlist.name === "Old Set"),
    "the old setlist loads",
  );
  const next = storage.addOwnSetlist({ name: "New Set", songIds: [1] })!;
  assert.equal(next, 8, "the next setlist id follows the highest stored one");
  localStorage.clear();
});

/** The build before shared refs (fe8bf11): it picks a new setlist id from the setlists it holds, so it reuses a deleted newest one. */
const OLD_BUILD = "fe8bf116e4803f131acb7882c07b896766ab0c25";
const realFetch = globalThis.fetch;
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9)";

/** Puts this phone's storage, cookie and user agent in place, as account-library's Device does. */
const phoneOnAt = (base: string) => (device: ApiPhone, store: MemoryStorage, agent: string) => () => {
  Object.assign(globalThis, { localStorage: store });
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: agent }, configurable: true });
  globalThis.fetch = (path, init) =>
    realFetch(new URL(String(path), base), { ...init, headers: { ...(init?.headers as Record<string, string>), origin: TEST_ORIGIN, ...(device.cookie ? { cookie: device.cookie } : {}) } });
};

await check("an old-shape phone reuses a deleted setlist id once, and phone B takes it and backs up over it", async () => {
  type App = Storage & { backupOn(account: string): void; movePhoneSongs(): boolean; syncBackup(): Promise<{ ok: boolean }> };
  const app = await bundle<App>(`export * from "./src/backup.ts"; export * from "./src/storage.ts";`, "browser");
  const tree = mkdtempSync(join(tmpdir(), "share-follow-old-build-"));
  let old: Storage;
  try {
    execFileSync("tar", ["-x"], { cwd: tree, input: execFileSync("git", ["archive", "--format=tar", OLD_BUILD, "src", "data"], { cwd: root, maxBuffer: 1 << 28 }) });
    old = await bundle<Storage>(`export * from "./src/storage.ts";`, "browser", tree);
  } finally {
    rmSync(tree, { recursive: true, force: true });
  }
  const { worker, base } = await startApi();
  const ownStore = localStorage;
  const agentWas = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const phoneOn = phoneOnAt(base);
  const setlistRow = async (device: ApiPhone, id: number) => {
    const reply = await device.call("/api/backup", { since: 0, changes: [] }, { "x-song-shape": "chordpro" });
    const rows = (reply.body as { rows?: { key: string; value: string | null }[] }).rows ?? [];
    return rows.find((row) => row.key === `${app.SETLIST_ROW}.${id}`)?.value ?? null;
  };
  try {
    const phoneA = new ApiPhone(base);
    const onA = phoneOn(phoneA, new MemoryStorage(), "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)");
    onA();
    app.loadLibrary();
    const oldId = app.addOwnSetlist({ name: "Newest Old Set", songIds: [1, 2] })!;
    const userId = (await phoneA.createAccount("Sam Rivera")).body.account.userId as string;
    onA();
    app.backupOn(userId);
    // Re-pin (signin-move-songs fix round 1): Newest Old Set was made before the account, so phone A taps Move them before it backs up.
    assert.ok(app.movePhoneSongs(), "phone A taps Move them for the setlist made before the account");
    assert.ok((await app.syncBackup()).ok, "phone A backs up Newest Old Set");

    const phoneB = new ApiPhone(base, phoneA.authenticator);
    const onB = phoneOn(phoneB, new MemoryStorage(), "Mozilla/5.0 (Linux; Android 15; Pixel 9)");
    onB();
    app.loadLibrary();
    assert.equal((await phoneB.signIn()).status, 200, "phone B signs in to the same account");
    onB();
    app.backupOn(userId);
    assert.ok((await app.syncBackup()).ok, "phone B syncs");
    assert.ok(app.loadLibrary().setlists.some((setlist) => setlist.id === oldId && setlist.name === "Newest Old Set"), "phone B has Newest Old Set");

    onA();
    assert.ok(app.removeOwnSetlist(oldId), "phone A deletes Newest Old Set");
    assert.ok((await app.syncBackup()).ok, "phone A backs up the delete");
    assert.equal(old.addOwnSetlist({ name: "Fresh Replacement", songIds: [3, 4] }), oldId, "the old-shape phone reuses the deleted newest id once");
    assert.ok((await app.syncBackup()).ok, "phone A backs up Fresh Replacement");

    onB();
    assert.ok((await app.syncBackup()).ok, "phone B takes the reused id");
    const bLibrary = app.loadLibrary();
    assert.equal(bLibrary.setlists.some((setlist) => setlist.name === "Newest Old Set"), false, "phone B has nothing of Newest Old Set");
    const fresh = bLibrary.setlists.find((setlist) => setlist.id === oldId);
    assert.deepEqual([fresh?.name, fresh?.songRefs], ["Fresh Replacement", ["local/3", "local/4"]], `phone B holds Fresh Replacement and its songs under ${oldId}`);
    assert.ok(app.saveOwnSetlist(oldId, "Fresh Replacement (B)", ["local/4", "local/3"]), "phone B edits it");
    assert.ok((await app.syncBackup()).ok, "phone B backs up over the reused id");

    onA();
    assert.ok((await app.syncBackup()).ok, "phone A syncs");
    const aLibrary = app.loadLibrary();
    const aFresh = aLibrary.setlists.find((setlist) => setlist.id === oldId);
    assert.deepEqual([aFresh?.name, aFresh?.songRefs], ["Fresh Replacement (B)", ["local/4", "local/3"]], "phone A gets phone B's edit");
    assert.equal(aLibrary.setlists.some((setlist) => setlist.name === "Newest Old Set"), false, "phone A has nothing of Newest Old Set");
    const row = await setlistRow(phoneA, oldId);
    assert.equal(row === null ? null : JSON.parse(row).item.name, "Fresh Replacement (B)", "the account's row holds phone B's edit");
  } finally {
    globalThis.fetch = realFetch;
    Object.assign(globalThis, { localStorage: ownStore });
    if (agentWas) Object.defineProperty(globalThis, "navigator", agentWas);
    await worker.dispose();
  }
});

await check("a second phone signs in with Setlists open and its follow leaves the band's rows as they were (EC-129)", async () => {
  type App = Storage & {
    backupOn(account: string): void;
    syncBackup(): Promise<{ ok: boolean }>;
    addOwnSong(song: object): number | null;
    requestFollow(owner: string, want?: Want): Promise<Result>;
    useShareFollow(owner: string | null, stored: unknown, setlistsOpen: boolean, resync: () => Promise<unknown>): void;
    createElement(type: () => null): unknown;
    createRoot(container: unknown): { render(element: unknown): void; unmount(): void };
    flushSync(run: () => void): void;
  };
  // The app's own modules, the hook included, so a run goes through the same backup-first order the app uses.
  const app = await bundle<App>(
    `export * from "./src/backup.ts"; export * from "./src/storage.ts"; export * from "./src/share-sync.ts";
     export { createElement } from "react"; export { createRoot } from "react-dom/client"; export { flushSync } from "react-dom";`,
    "browser",
  );
  const { worker, base } = await startApi();
  const ownStore = localStorage;
  const agentWas = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const phoneOn = phoneOnAt(base);
  const dom = fakeDom();
  const listen = { addEventListener: () => {}, removeEventListener: () => {} };
  let mounted: { unmount(): void } | null = null;
  try {
    // Phone A: the owner's first phone shares Porch Night, a built-in song and an own song, with a band.
    const phoneA = new ApiPhone(base);
    const onA = phoneOn(phoneA, new MemoryStorage(), IPHONE);
    onA();
    app.loadLibrary();
    const userId = (await phoneA.createAccount("Sam Rivera")).body.account.userId as string;
    onA();
    app.backupOn(userId);
    const own = app.addOwnSong({ ...BASE, title: "Porch Original", body: BODIES[3] })!;
    const setlistId = app.addOwnSetlist({ name: "Porch Night", songIds: [1, own] })!;
    assert.ok((await app.syncBackup()).ok, "phone A backs up Porch Night");
    const bandId = (await phoneA.call("/api/bands/create", { name: "Porch Band" })).body.bandId as string;
    const shared = await app.requestFollow(userId, { setlistId, bandId, choice: "public" });
    assert.equal(shared.outcome, "done", `phone A shares Porch Night (${js(shared)})`);
    const band = async () => {
      const lib = (await phoneA.call("/api/bands/library", { bandId }, { "x-song-shape": "chordpro" })).body as WireLibrary;
      return {
        songs: lib.songs.map((row) => [row.songId, row.localId, row.rev, row.sharedBy]).sort(),
        setlists: lib.setlists.map((row) => [row.setlistId, row.localId, row.rev, row.name, row.songIds]),
      };
    };
    const before = await band();
    assert.equal(before.setlists.length, 1, `the band holds Porch Night (${js(before)})`);
    assert.equal(before.songs.length, 2, `the band holds its two songs (${js(before)})`);

    // Phone B: a fresh phone signs in to the same account. It has not pulled anything when Setlists opens.
    const phoneB = new ApiPhone(base, phoneA.authenticator);
    const onB = phoneOn(phoneB, new MemoryStorage(), ANDROID);
    onB();
    app.loadLibrary();
    assert.equal((await phoneB.signIn()).status, 200, "phone B signs in to the same account");
    onB();
    app.backupOn(userId);
    const holds = () => app.loadLibrary().setlists.some((setlist) => setlist.name === "Porch Night");
    assert.equal(holds(), false, "phone B has not pulled Porch Night yet");
    Object.assign(globalThis, { window: { document: dom.document, event: undefined, HTMLIFrameElement: class {}, ...listen }, document: dom.document, ...listen });
    const stored = app.loadLibrary();
    const resync = () => app.syncBackup();
    const PhoneB = () => {
      app.useShareFollow(userId, stored, true, resync);
      return null;
    };
    const root = app.createRoot(dom.container);
    mounted = root;
    // A sync render runs the hook's effects at once: the Setlists-open follow is asked for before anything else here.
    app.flushSync(() => root.render(app.createElement(PhoneB)));
    const first = await app.requestFollow(userId);
    // The follow 800 ms after the library first shows runs too.
    await new Promise((done) => setTimeout(done, 1200));
    const last = await app.requestFollow(userId);

    assert.deepEqual(await band(), before, "the band's rows are as phone A left them");
    assert.equal(first.sent + last.sent, 0, `phone B sends nothing (${js({ first, last })})`);
    assert.equal(holds(), true, "phone B pulled Porch Night before it planned");
  } finally {
    mounted?.unmount();
    // React finishes the unmount on its scheduler, which still reads window.
    await new Promise((done) => setTimeout(done, 100));
    for (const name of ["window", "document", "addEventListener", "removeEventListener"]) delete (globalThis as Record<string, unknown>)[name];
    globalThis.fetch = realFetch;
    Object.assign(globalThis, { localStorage: ownStore });
    if (agentWas) Object.defineProperty(globalThis, "navigator", agentWas);
    await worker.dispose();
  }
});

await check("on a shared phone, the owner signs in while the last account's backup is still on its way, and the band keeps its rows", async () => {
  type App = Storage & {
    backupOn(account: string): void;
    backupOff(): void;
    syncBackup(): Promise<{ ok: boolean }>;
    addOwnSong(song: object): number | null;
    requestFollow(owner: string, want?: Want): Promise<Result>;
    useShareFollow(owner: string | null, stored: unknown, setlistsOpen: boolean, resync: () => Promise<unknown>): void;
    createElement(type: () => null): unknown;
    createRoot(container: unknown): { render(element: unknown): void; unmount(): void };
    flushSync(run: () => void): void;
  };
  const app = await bundle<App>(
    `export * from "./src/backup.ts"; export * from "./src/storage.ts"; export * from "./src/share-sync.ts";
     export { createElement } from "react"; export { createRoot } from "react-dom/client"; export { flushSync } from "react-dom";`,
    "browser",
  );
  const { worker, base } = await startApi();
  const ownStore = localStorage;
  const agentWas = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const phoneOn = phoneOnAt(base);
  const dom = fakeDom();
  const listen = { addEventListener: () => {}, removeEventListener: () => {} };
  let mounted: { unmount(): void } | null = null;
  let release = () => {};
  try {
    // Phone A: owner Sam shares Porch Night, a built-in song and an own song, with a band.
    const phoneA = new ApiPhone(base);
    const onA = phoneOn(phoneA, new MemoryStorage(), IPHONE);
    onA();
    app.loadLibrary();
    const sam = (await phoneA.createAccount("Sam Rivera")).body.account.userId as string;
    onA();
    app.backupOn(sam);
    const own = app.addOwnSong({ ...BASE, title: "Porch Original", body: BODIES[3] })!;
    const setlistId = app.addOwnSetlist({ name: "Porch Night", songIds: [1, own] })!;
    assert.ok((await app.syncBackup()).ok, "phone A backs up Porch Night");
    const bandId = (await phoneA.call("/api/bands/create", { name: "Porch Band" })).body.bandId as string;
    const shared = await app.requestFollow(sam, { setlistId, bandId, choice: "public" });
    assert.equal(shared.outcome, "done", `phone A shares Porch Night (${js(shared)})`);
    const band = async () => {
      const lib = (await phoneA.call("/api/bands/library", { bandId }, { "x-song-shape": "chordpro" })).body as WireLibrary;
      return {
        songs: lib.songs.map((row) => [row.songId, row.localId, row.rev, row.sharedBy]).sort(),
        setlists: lib.setlists.map((row) => [row.setlistId, row.localId, row.rev, row.name, row.songIds]),
      };
    };
    const before = await band();
    assert.equal(before.setlists.length, 1, `the band holds Porch Night (${js(before)})`);

    // Shared phone P: Yan is signed in and backed up.
    const storeP = new MemoryStorage();
    const phoneY = new ApiPhone(base);
    const onY = phoneOn(phoneY, storeP, ANDROID);
    onY();
    app.loadLibrary();
    const yan = (await phoneY.createAccount("Yan Other")).body.account.userId as string;
    onY();
    app.backupOn(yan);
    assert.ok((await app.syncBackup()).ok, "Yan backs up on phone P");

    // Yan's next backup is on a slow network, its reply held, when Yan signs out and Sam signs in on P with Setlists open.
    const held = new Promise<void>((done) => (release = done));
    const yanFetch = globalThis.fetch;
    globalThis.fetch = async (path, init) => {
      if (String(path).includes("/api/backup")) await held;
      return yanFetch(path, init);
    };
    const yanSync = app.syncBackup();
    app.backupOff();
    const phoneX = new ApiPhone(base, phoneA.authenticator);
    const onX = phoneOn(phoneX, storeP, ANDROID);
    onX();
    assert.equal((await phoneX.signIn()).status, 200, "Sam signs in on phone P");
    onX();
    app.backupOn(sam);
    // App.onAccount runs the sign-in backup right after backupOn.
    const signInSync = app.syncBackup();
    Object.assign(globalThis, { window: { document: dom.document, event: undefined, HTMLIFrameElement: class {}, ...listen }, document: dom.document, ...listen });
    const stored = app.loadLibrary();
    const resync = () => app.syncBackup();
    const PhoneP = () => {
      app.useShareFollow(sam, stored, true, resync);
      return null;
    };
    const root = app.createRoot(dom.container);
    mounted = root;
    app.flushSync(() => root.render(app.createElement(PhoneP)));
    setTimeout(release, 300);
    await yanSync;
    await signInSync;
    const first = await app.requestFollow(sam);
    await new Promise((done) => setTimeout(done, 1200));
    const last = await app.requestFollow(sam);

    assert.deepEqual(await band(), before, `the band's rows are as phone A left them (${js({ first, last })})`);
    assert.equal(first.sent + last.sent, 0, `phone P sends nothing (${js({ first, last })})`);
    assert.equal(
      app.loadLibrary().setlists.some((setlist) => setlist.name === "Porch Night"),
      true,
      "phone P pulled Sam's Porch Night, not a result of Yan's backup",
    );
  } finally {
    release();
    mounted?.unmount();
    await new Promise((done) => setTimeout(done, 100));
    for (const name of ["window", "document", "addEventListener", "removeEventListener"]) delete (globalThis as Record<string, unknown>)[name];
    globalThis.fetch = realFetch;
    Object.assign(globalThis, { localStorage: ownStore });
    if (agentWas) Object.defineProperty(globalThis, "navigator", agentWas);
    await worker.dispose();
  }
});

// ---------------------------------------------------------------- Part 2: the app in the browser

let apiBase = "";
const site = await openSite(root, "check-share-follow", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;

type Reply = { status: number; body: Record<string, Loose> };
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};

try {
  const app = await appPage(site);
  const until = app.until;
  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const makeBand = async (name: string) => {
    const bandId = ok(await terry.call("/api/bands/create", { name }), `Terry makes ${name}`).bandId as string;
    const code = ok(await terry.call("/api/codes", { kind: "band", bandId }), "a band code").code as string;
    ok(await appCalls("/api/bands/join", { code }), `Sam joins ${name}`);
    return bandId;
  };
  /** What Terry, the bandmate, sees of a band setlist: its song titles in order, or null when it is not there. */
  const terrySees = async (bandId: string, name: string) => {
    const lib = ok(await terry.call("/api/bands/library", { bandId }), "Terry's band library") as WireLibrary;
    const row = lib.setlists.find((item) => item.name === name);
    return row ? { titles: titlesOf(lib, row), sharedAs: row.sharedAs, songs: lib.songs } : null;
  };
  const ownOrder = (name: string) =>
    site.evaluate<string[]>(`(() => {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}");
      const title = (s) => typeof s.chordpro === "string" ? (/\\{(?:title|t):\\s*([^}]*)\\}/.exec(s.chordpro)?.[1] ?? "").trim() : s.title;
      const set = (lib.setlists ?? []).find((s) => s.name === ${js(name)});
      return set ? set.songIds.map((id) => title(lib.songs.find((s) => s.id === id) ?? {})) : [];
    })()`);
  const waitFor = async (what: string, test: () => Promise<boolean>, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle(300)) if (await test()) return;
    throw new Error(`timed out waiting for ${what}`);
  };
  const button = (label: string, scope = ".setlist-builder") =>
    `[...document.querySelectorAll(${js(`${scope} button`)})].find((b) => b.textContent.trim() === ${js(label)} || b.getAttribute("aria-label") === ${js(label)})`;
  const tap = async (label: string, scope?: string) => {
    const done = await site.evaluate<boolean>(
      `(() => { const b = ${button(label, scope)}; if (!b || b.disabled) return false; b.click(); return true; })()`,
    );
    assert.ok(done, `a ${label} button to tap`);
    await settle();
  };
  const box = (find: string) =>
    site.evaluate<{ x: number; y: number; w: number; h: number; name: string } | null>(`(() => {
      const el = ${find};
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, name: (el.getAttribute("aria-label") || el.textContent || "").trim() };
    })()`);
  const openSetlists = async () => {
    await site.evaluate(`location.hash = "#/setlists"`);
    await until(`location.hash === "#/setlists" && !!document.querySelector(".setlists-new-btn")`, "the Setlists tab");
  };
  const openBuilder = async (name: string) => {
    const opened = await site.evaluate<boolean>(
      `(() => { const b = [...document.querySelectorAll(".setlist-name-btn")].find((b) => b.textContent.trim() === ${js(name)}); b?.click(); return !!b; })()`,
    );
    assert.ok(opened, `a ${name} row in Mine`);
    await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === ${js(name)}`, `the ${name} builder`);
  };
  const closeBuilder = async () => {
    await site.evaluate(`document.querySelector(".setlist-builder-close")?.click()`);
    await until(`!document.querySelector(".setlist-builder")`, "the builder to close");
  };
  const key = async (name: "ArrowDown" | "ArrowUp") => {
    const code = name === "ArrowDown" ? 40 : 38;
    await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: name, code: name, windowsVirtualKeyCode: code });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
    await settle();
  };
  const sharedLine = () => site.evaluate<string>(`document.querySelector(".setlist-builder-shares")?.textContent.trim() ?? ""`);

  await site.send("Network.enable");
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await site.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
  if (!(await site.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await site.send("Page.reload");
  await until("!!navigator.serviceWorker?.controller", "the service worker to take control of the page", 60000);
  await app.library();

  await check("signed out, the builder has no Share with a band", async () => {
    await openSetlists();
    await openBuilder("Worship Set");
    assert.ok(await site.evaluate<boolean>(`!!${button("+ Add songs")}`), "the builder is open and editable");
    assert.equal(await site.evaluate<boolean>(`!!${button("Share with a band")}`), false, "no Share with a band while signed out");
    await closeBuilder();
    await site.evaluate(`location.hash = "#/songs"`);
    await app.library();
  });

  await app.signUp("Sam Rivera");

  await check("signed in with no band, Share with a band says how to get one", async () => {
    await openSetlists();
    await openBuilder("Worship Set");
    await tap("Share with a band");
    await until(`/not in a band yet/.test(document.querySelector(".setlist-builder [role=status]")?.textContent ?? "")`, "the no-band line");
    assert.match(
      await site.evaluate<string>(`document.querySelector(".setlist-builder [role=status]").textContent`),
      /You're not in a band yet\. Start or join one in Bands\./,
    );
    assert.equal(await site.evaluate<boolean>(`!!${button("Share")}`), false, "no Share button");
    await tap("Cancel");
    await closeBuilder();
  });

  const porch = await makeBand("Porch Band");
  const side = await makeBand("Side Band");
  const sideSong = ok(
    await terry.call("/api/bands/library/share-song", {
      bandId: side,
      song: { chordpro: "{title: Side Tune}\n{artist: Terry}\n\n[G]Side by side\n" },
      choice: "public",
      localId: 1,
      shareId: "side-tune",
    }),
    "Terry shares Side Tune",
  ).songId as string;

  // Sam makes Friday Set in the builder with the first three songs of My Songs.
  await openSetlists();
  await site.evaluate(`document.querySelector(".setlists-new-btn").click()`);
  await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "New setlist"`, "the new setlist sheet");
  await site.evaluate(`document.querySelector(".setlist-builder .setlist-builder-name").focus()`);
  await site.send("Input.insertText", { text: "Friday Set" });
  await tap("Save");
  await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "Friday Set"`, "the Friday Set builder");
  await tap("+ Add songs");
  await until(`document.querySelectorAll(".setlist-picker-check").length >= 4`, "the song picker");
  await site.evaluate(`[...document.querySelectorAll(".setlist-picker-check")].slice(0, 3).forEach((box) => box.click())`);
  await settle();
  await tap("Add");
  await until(`document.querySelectorAll(".setlist-builder .setlist-builder-row").length === 3`, "three rows");

  await check("builder shares a setlist with a band", async () => {
    await tap("Share with a band");
    await until(`!!${button("Porch Band")}`, "the band list");
    await tap("Porch Band");
    await tap("Public");
    await tap("Share");
    await until(`document.querySelector(".setlist-builder-shares")?.textContent.includes("Shared with Porch Band")`, "Shared with Porch Band", 20000);
    const seen = await terrySees(porch, "Friday Set");
    assert.ok(seen, "Terry sees Friday Set");
    assert.deepEqual(seen.titles, await ownOrder("Friday Set"), "in Sam's order");
    assert.equal(seen.sharedAs, "public");
    assert.equal(await site.evaluate<boolean>(`!!${button("Share")}`), false, "the share view closed");
  });

  await check("bandmate sees the owner's new order", async () => {
    await site.evaluate(`document.querySelectorAll(".setlist-builder .setlist-builder-handle")[0].focus()`);
    await key("ArrowDown");
    await tap("+ Add songs");
    await until(`document.querySelectorAll(".setlist-picker-check:not(:disabled)").length >= 1`, "the song picker");
    await site.evaluate(`document.querySelector(".setlist-picker-check:not(:disabled)").click()`);
    await settle();
    await tap("Add");
    await until(`document.querySelectorAll(".setlist-builder .setlist-builder-row").length === 4`, "four rows");
    const order = await ownOrder("Friday Set");
    assert.equal(order.length, 4);
    await waitFor(`Terry to see ${js(order)}`, async () => js((await terrySees(porch, "Friday Set"))?.titles) === js(order));
    assert.match(await sharedLine(), /Shared with Porch Band/, "the builder still says where it is shared");
  });

  await check("an offline edit in the builder follows after reconnect, no duplicate band song (EC-04)", async () => {
    const before = (await terrySees(porch, "Friday Set"))!;
    await site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await site.evaluate(`document.querySelectorAll(".setlist-builder .setlist-builder-handle")[1].focus()`);
    await key("ArrowDown");
    const order = await ownOrder("Friday Set");
    assert.notDeepEqual(order, before.titles, "the order changed on the phone");
    await settle(2500);
    assert.deepEqual((await terrySees(porch, "Friday Set"))!.titles, before.titles, "the band kept the old order while offline");
    await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await waitFor(`Terry to see ${js(order)} after reconnect`, async () => js((await terrySees(porch, "Friday Set"))?.titles) === js(order));
    const after = (await terrySees(porch, "Friday Set"))!;
    const titles = after.songs
      .filter((row) => row.sharedBy !== terry.userId)
      .map((row) => titlesOf({ songs: [row], setlists: [] }, { songIds: [row.songId] } as WireSetlist)[0]);
    assert.equal(new Set(titles).size, titles.length, `no duplicate band song (${js(titles)})`);
  });

  await check("opening Setlists runs the follow and puts back a band copy changed elsewhere", async () => {
    await closeBuilder();
    await site.evaluate(`location.hash = "#/songs"`);
    await app.library();
    await settle(1500);
    const lib = ok(await appCalls("/api/bands/library", { bandId: porch }), "Sam's band library") as unknown as WireLibrary;
    const row = lib.setlists.find((item) => item.name === "Friday Set");
    assert.ok(row, "the band has Friday Set");
    ok(
      await appCalls("/api/bands/library/edit-setlist", { bandId: porch, setlistId: row.setlistId, base: row.rev, name: "Hijacked", songIds: row.songIds, tags: row.tags }),
      "Sam's other phone renames the band copy",
    );
    await settle(2500);
    assert.ok(await terrySees(porch, "Hijacked"), "nothing puts it back while Setlists is closed");
    await openSetlists();
    await waitFor("Terry to see Friday Set again", async () => (await terrySees(porch, "Friday Set")) !== null && (await terrySees(porch, "Hijacked")) === null);
  });

  await check("offline, the share view says it can't reach the server, and the bands come back online", async () => {
    // Friday Set already went to Porch Band, so its row reads "Porch Band" then "Shared".
    const porchRow = `[...document.querySelectorAll(".setlist-builder .setlist-builder-band")].find((b) => b.textContent.trim().startsWith("Porch Band"))`;
    await site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      await site.send("Page.reload");
      await app.library();
      await openSetlists();
      await openBuilder("Friday Set");
      await tap("Share with a band");
      await until(`/Can't reach the server/.test(document.querySelector(".setlist-builder [role=status]")?.textContent ?? "")`, "the offline line");
      assert.equal(await site.evaluate<boolean>(`!!${porchRow}`), false, "no band list offline");
    } finally {
      await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    }
    await until(`!!${porchRow} && !document.querySelector(".setlist-builder [role=status]")`, "the band list back online", 20000);
    await tap("Cancel");
    await closeBuilder();
  });

  await check("a setlist with a song from another band says why in the builder", async () => {
    await closeBuilder();
    await site.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
      const first = lib.songs[0].id;
      lib.setlists.push({ id: 4242, name: "Side Mix", songIds: [first], refs: ["local/" + first, ${js(`${side}/${sideSong}`)}] });
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    })()`);
    await site.send("Page.reload");
    await app.library();
    await openSetlists();
    await openBuilder("Side Mix");
    await tap("Share with a band");
    await until(`!!${button("Porch Band")}`, "the band list");
    await tap("Porch Band");
    const said = await site.evaluate<string>(`document.querySelector(".setlist-builder [role=alert]")?.textContent ?? ""`);
    assert.match(said, /It can't be shared: it has a song from another band/);
    assert.equal(await site.evaluate<boolean>(`!!${button("Share")}`), false, "no Share button");
    assert.equal(await terrySees(porch, "Side Mix"), null, "the band has no Side Mix");
    await tap("Cancel");
    await closeBuilder();
  });

  await check("share screens fit at 360, 390, 768, 1024, 1280 and 1440 px, light and dark, with 44 px named controls", async () => {
    await openBuilder("Friday Set");
    const colors = new Map<string, string>();
    for (const width of [360, 390, 768, 1024, 1280, 1440]) {
      for (const theme of ["day", "stage"]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: width > 800 ? 900 : 844, deviceScaleFactor: 2, mobile: width < 1024 });
        await site.evaluate(`document.documentElement.setAttribute("data-theme", ${js(theme)})`);
        await settle();
        const share = await box(button("Share with a band"));
        assert.ok(share && share.w >= 44 && share.h >= 44, `Share with a band is 44 px at ${width} ${theme} (${js(share)})`);
        await tap("Share with a band");
        await until(`!!${button("Side Band")}`, "the band list");
        await tap("Side Band");
        for (const label of ["Porch Band", "Side Band", "Private", "Public", "Cancel"]) {
          // A band row the setlist already went to reads "Porch Band" then "Shared", so band rows match on the name they start with.
          const band = `[...document.querySelectorAll(".setlist-builder .setlist-builder-band")].find((b) => b.textContent.trim().startsWith(${js(label)}))`;
          const seen = await box(label.endsWith("Band") ? band : button(label));
          assert.ok(seen && seen.w >= 44 && seen.h >= 44, `${label} has a 44 px box at ${width} ${theme} (${js(seen)})`);
          assert.ok(seen.name.startsWith(label), `${label} has an accessible name (${seen.name})`);
        }
        await tap("Private");
        const sharing = await box(button("Share"));
        assert.ok(sharing && sharing.w >= 44 && sharing.h >= 44, `Share has a 44 px box at ${width} ${theme}`);
        const fit = await site.evaluate<{ page: number; left: number; right: number }>(
          `(() => { const r = document.querySelector(".setlist-builder").getBoundingClientRect(); return { page: document.documentElement.scrollWidth, left: r.left, right: r.right }; })()`,
        );
        assert.ok(fit.page <= width && fit.left >= 0 && fit.right <= width + 0.5, `the sheet fits ${width} px (${js(fit)})`);
        // The pressed Private reads --on-accent, the same in both looks; the unpressed Public reads --text.
        colors.set(theme, await site.evaluate<string>(`getComputedStyle(${button("Public")}).color`));
        if (shots) await app.shot(join(shots, `share-${width}-${theme}.png`));
        await tap("Cancel");
      }
      assert.notEqual(colors.get("day"), colors.get("stage"), `light and dark differ at ${width}`);
    }
    await site.evaluate(`document.documentElement.removeAttribute("data-theme")`);
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await settle();
  });

  await check("touch and mouse taps open the share view", async () => {
    for (const how of ["touch", "mouse"]) {
      const at = await box(button("Share with a band"));
      assert.ok(at, "a Share with a band button");
      if (how === "touch") {
        await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
        await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] });
        await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await site.send("Emulation.setTouchEmulationEnabled", { enabled: false });
      } else
        for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
          await site.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
      await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "Share with a band"`, `the share view by ${how}`);
      await tap("Cancel");
      await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "Friday Set"`, "back to Friday Set");
    }
  });

  await check("deleted setlist leaves the band", async () => {
    await tap("Delete setlist");
    const ask = await site.evaluate<string>(`document.querySelector(".setlist-builder-confirm")?.textContent ?? ""`);
    assert.match(ask, /It also stops sharing with Porch Band\./, `the confirm says the band loses it (${ask})`);
    await tap("Yes, delete");
    await waitFor("Friday Set to leave Porch Band", async () => (await terrySees(porch, "Friday Set")) === null);
    const lib = ok(await terry.call("/api/bands/library", { bandId: porch }), "Terry's band library") as WireLibrary;
    assert.equal(lib.songs.filter((row) => row.sharedBy !== terry.userId).length, 0, "the songs only Friday Set used left too");
  });

  /** Sam's band song rows in Porch Band, as Terry reads them. */
  const samSongs = async () => {
    const lib = ok(await terry.call("/api/bands/library", { bandId: porch }), "Terry's band library") as WireLibrary;
    return lib.songs.filter((row) => row.sharedBy !== terry.userId).map((row) => js(row.song));
  };

  await check("a song shared from Bands > Songs says Mine changes reach it, and a Mine edit does", async () => {
    await closeBuilder();
    await site.evaluate(`location.hash = ${js(`#/band/${porch}?s=songs`)}`);
    await until(`!!${button("+ Add songs", "")}`, "the band's Songs tab");
    await app.click("+ Add songs");
    await app.type("Find a song", "Neon Moon");
    const picked = await site.evaluate<boolean>(
      `(() => { const row = [...document.querySelectorAll(".band-library-pick-row")].find((b) => b.firstChild.textContent === "Neon Moon" && !b.disabled); row?.click(); return !!row; })()`,
    );
    assert.ok(picked, "Neon Moon to pick");
    await settle();
    const words = await app.text(".band-library-share");
    assert.match(words, /The band gets a copy\. Changes you make in Mine reach it too\./, `the sheet says Mine changes reach the band (${words})`);
    assert.doesNotMatch(words, /won't change it/, "and does not say they won't");
    await app.click("Private");
    await app.click("Share");
    await waitFor("Neon Moon in Porch Band", async () => (await samSongs()).some((song) => song.includes("Neon Moon")));
    await site.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
      const song = lib.songs.find((s) => s.id === 2);
      if (typeof song.chordpro === "string") song.chordpro += "\\nFollow me home\\n";
      else song.body[song.body.length - 1].lines.push({ chords: "", lyrics: "Follow me home" });
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    })()`);
    await site.send("Page.reload");
    await app.library();
    await waitFor("the Mine edit to reach the band's Neon Moon", async () =>
      (await samSongs()).some((song) => song.includes("Neon Moon") && song.includes("Follow me home")),
    );
  });

  await check("a setlist made offline after deleting a shared one never reaches the band (id reuse)", async () => {
    const newSetlist = async (name: string) => {
      await openSetlists();
      await site.evaluate(`document.querySelector(".setlists-new-btn").click()`);
      await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "New setlist"`, "the new setlist sheet");
      await site.evaluate(`document.querySelector(".setlist-builder .setlist-builder-name").focus()`);
      await site.send("Input.insertText", { text: name });
      await tap("Save");
      await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === ${js(name)}`, `the ${name} builder`);
      await tap("+ Add songs");
      await until(`document.querySelectorAll(".setlist-picker-check:not(:disabled)").length >= 1`, "the song picker");
      await site.evaluate(`document.querySelector(".setlist-picker-check:not(:disabled)").click()`);
      await settle();
      await tap("Add");
      await until(`document.querySelectorAll(".setlist-builder .setlist-builder-row").length === 1`, "one row");
    };
    await newSetlist("Encore");
    await tap("Share with a band");
    await until(`!!${button("Porch Band")}`, "the band list");
    await tap("Porch Band");
    await tap("Public");
    await tap("Share");
    await until(`document.querySelector(".setlist-builder-shares")?.textContent.includes("Shared with Porch Band")`, "Shared with Porch Band", 20000);
    await waitFor("Terry to see Encore", async () => (await terrySees(porch, "Encore")) !== null);
    await site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      await tap("Delete setlist");
      await tap("Yes, delete");
      await closeBuilder();
      await newSetlist("Wedding (private)");
      await closeBuilder();
    } finally {
      await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    }
    let leaked = false;
    await waitFor("Encore to leave Porch Band", async () => {
      leaked ||= (await terrySees(porch, "Wedding (private)")) !== null;
      return (await terrySees(porch, "Encore")) === null;
    });
    await settle(3000);
    leaked ||= (await terrySees(porch, "Wedding (private)")) !== null;
    assert.equal(leaked, false, "Terry never sees Wedding (private)");
  });

  await check("no page errors", async () => {
    assert.deepEqual(await app.errors(), []);
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL the browser part stopped: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("all share-follow checks passed");
process.exit(0);
