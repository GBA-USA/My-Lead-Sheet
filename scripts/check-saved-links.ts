import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import type { ChatMessage } from "../src/chat-model.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle, WIDTH } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * check:saved-links (share-revoke-phone). A friend's song or setlist is kept on the phone as a read-only saved link,
 * not a copy: the stored copy mark gains `link: true`, the card button reads "Save link", then "Saved", and the item
 * shows "From <friend>". When the friend stops sharing, the phone asks `POST /api/shares/live` (200 ids a call) and
 * drops each saved link the server names gone, from My Songs and from every setlist row, with no reload. An older copy
 * (no `link`), a band copy and an own song are never asked about and never removed. No signal, a failed or malformed
 * reply, an account switch mid-call or a signed-out phone removes nothing.
 *
 * Part 1 runs `src/saved-links.ts` and `src/storage.ts` in Node with a Map-backed localStorage (600 seeded libraries,
 * old saved shapes, failures, state transitions, batching). Part 2 runs the app in Edge or Chrome against a local
 * Worker: Terry by API, Sam signed up in the page.
 */

type Reply = { status: number; body: Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Mark = { id: string; canSendOn: boolean; from?: { name: string }; link?: unknown };
type Library = {
  songs: { id: number; title: string; ref: string; copy?: Mark }[];
  setlists: { id: number; name: string; songRefs: string[]; copy?: Mark }[];
};
type Outcome = "signed-out" | "none-held" | "offline" | "failed" | "switched" | "away" | "kept" | "removed";
type Deps = {
  ask?: (ids: string[]) => Promise<unknown>;
  online?: () => boolean;
  account?: () => string | null;
  route?: () => string | null;
};
type Unit = {
  loadLibrary(): Library;
  removeSavedLinks(gone: ReadonlySet<string>): { songIds: number[]; setlistIds: number[] } | null;
  savedLinkIds(library: Library): string[];
  pruneSavedLinks(deps?: Deps): Promise<Outcome>;
  requestPrune(deps?: Deps): Promise<Outcome>;
  ownLibraryItems(raw: string | null): Map<string, string>;
  withOwnLibraryItems(raw: string | null, changes: Map<string, string | null>): string;
  LIVE_BATCH: number;
  LIBRARY_KEY: string;
  BACKUP_KEY: string;
  SONG_SETTING_KEYS: string[];
};

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const newId = () => crypto.randomUUID().replace(/-/g, "");
const refusal = (reply: Reply) => [reply.status, reply.body.error];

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

function ok(reply: Reply, what: string) {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
}

// ---------------------------------------------------------------- Part 1: Node, Map-backed localStorage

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
const memory = new MemoryStorage();
(globalThis as { localStorage?: unknown }).localStorage = memory;

let unit: Unit | null = null;
let unitError = "";
try {
  const bundle = await build({
    stdin: {
      contents: [
        `export { pruneSavedLinks, requestPrune, savedLinkIds, LIVE_BATCH } from "./src/saved-links.ts";`,
        `export { loadLibrary, removeSavedLinks, ownLibraryItems, withOwnLibraryItems, LIBRARY_KEY, BACKUP_KEY } from "./src/storage.ts";`,
        `export { SONG_SETTING_KEYS } from "./src/backup-keys.ts";`,
      ].join("\n"),
      resolveDir: root,
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  unit = (await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`)) as Unit;
} catch (error) {
  unitError = `src/saved-links.ts and storage.removeSavedLinks do not load (${(error instanceof Error ? error.message : String(error)).split("\n")[0]})`;
}
const need = () => {
  if (!unit) throw new Error(unitError);
  return unit;
};

const ACCOUNT = "acct-sam";
const chordpro = (title: string, from = "Terry") => `{title: ${title}}\n{artist: ${from}}\n{key: G}\n\n[G]Sing it ${title.toLowerCase()} [C]now\n`;
const linkMark = (id: string, name = "Terry"): Mark => ({ id, canSendOn: true, from: { name }, link: true });
const isLink = (copy: Mark | undefined) => copy?.link === true && copy.from !== undefined;

/** A fresh phone: the seed library written, signed in as `account`, then `change` applied to the stored text. */
function phone(
  change: (stored: { songs: Record<string, unknown>[]; setlists: Record<string, unknown>[]; seedPrints: unknown }) => void,
  account: string | null = ACCOUNT,
) {
  const u = need();
  memory.clear();
  if (account) memory.setItem(u.BACKUP_KEY, js({ account }));
  u.loadLibrary();
  const stored = JSON.parse(memory.getItem(u.LIBRARY_KEY)!);
  change(stored);
  memory.setItem(u.LIBRARY_KEY, js(stored));
  u.loadLibrary();
  return memory.getItem(u.LIBRARY_KEY)!;
}

/** Math.imul LCG, so a seed always builds the same library. */
const lcg = (seed: number) => {
  let state = (seed * 2654435761) >>> 0 || 1;
  return (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % n;
  };
};

const SEEDS = 600;
const loop = { removedSeeds: 0, keptSeeds: 0, problems: [] as string[], agreeProblems: [] as string[] };
if (unit) {
  const u = unit;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const pick = lcg(seed);
    const pool = Array.from({ length: 8 }, (_, i) => `share${i}`);
    let nextId = 500;
    const songIds: number[] = [];
    const keyed: number[] = [];
    const raw = phone((stored) => {
      const add = (copy?: Mark) => {
        const id = nextId++;
        stored.songs.push({ id, ...(copy ? { copy } : {}), chordpro: chordpro(`Seed ${seed} song ${id}`) });
        songIds.push(id);
        return id;
      };
      for (let i = pick(4); i > 0; i -= 1) add();
      for (let i = pick(3); i > 0; i -= 1) add({ id: pool[pick(pool.length)], canSendOn: true });
      for (let i = pick(3); i > 0; i -= 1) add({ id: pool[pick(pool.length)], canSendOn: pick(2) === 0, from: { name: "Dana" } });
      for (let i = pick(2); i > 0; i -= 1) add({ id: pool[pick(pool.length)], canSendOn: true, from: { name: "Dana" }, link: "yes" });
      for (let i = pick(6); i > 0; i -= 1) add(linkMark(pool[pick(pool.length)]));
      const any = () => (songIds.length === 0 ? 1 : pick(3) === 0 ? 1 + pick(15) : songIds[pick(songIds.length)]);
      let setlistId = 300;
      for (let i = pick(4); i > 0; i -= 1) {
        const ids = Array.from({ length: pick(5) }, any);
        const band = pick(3) === 0;
        stored.setlists.push({
          id: setlistId++,
          name: `Own ${i}`,
          songIds: ids,
          ...(band ? { refs: [...ids.map((id) => `local/${id}`), "room9/song9"] } : {}),
        });
      }
      for (let i = pick(3); i > 0; i -= 1)
        stored.setlists.push({
          id: setlistId++,
          name: `Link ${i}`,
          songIds: Array.from({ length: pick(3) }, any),
          copy: linkMark(pool[pick(pool.length)]),
        });
      if (pick(2) === 0)
        stored.setlists.push({
          id: setlistId,
          name: "Old copy",
          songIds: Array.from({ length: pick(3) }, any),
          copy: { id: pool[pick(pool.length)], canSendOn: true, from: { name: "Dana" } },
        });
      if (pick(2) === 0)
        stored.setlists[0] = {
          ...stored.setlists[0],
          songIds: [...(stored.setlists[0].songIds as number[]), ...Array.from({ length: 1 + pick(3) }, any)],
        };
      for (const id of songIds) if (pick(2) === 0) keyed.push(id);
    });
    for (const id of keyed) memory.setItem(`${u.SONG_SETTING_KEYS[seed % u.SONG_SETTING_KEYS.length]}.${id}`, `"kept-${id}"`);
    const before = u.loadLibrary();
    const gone = new Set(pool.filter(() => pick(3) === 0));
    if (pick(5) === 0) gone.add("not-held");
    const removedSongs = before.songs.filter((song) => isLink(song.copy) && gone.has(song.copy!.id));
    const removedSetlists = before.setlists.filter((setlist) => isLink(setlist.copy) && gone.has(setlist.copy!.id));
    const goneRefs = new Set(removedSongs.map((song) => song.ref));
    const result = u.removeSavedLinks(gone);
    const after = u.loadLibrary();
    const where = `seed ${seed} gone=${js([...gone])}`;
    try {
      if (removedSongs.length + removedSetlists.length === 0) {
        loop.keptSeeds += 1;
        try {
          assert.equal(result, null, "nothing to remove answers null");
          assert.equal(memory.getItem(u.LIBRARY_KEY), raw, "the stored text is byte-identical to the old code's");
        } catch (error) {
          loop.agreeProblems.push(`${where}: ${(error as Error).message}`);
        }
        continue;
      }
      loop.removedSeeds += 1;
      assert.deepEqual(
        [result?.songIds.slice().sort(), result?.setlistIds.slice().sort()],
        [removedSongs.map((song) => song.id).sort(), removedSetlists.map((setlist) => setlist.id).sort()],
        "the removed ids are exactly the saved links whose share is gone",
      );
      assert.deepEqual(
        after.songs,
        before.songs.filter((song) => !removedSongs.includes(song)),
        "every other song, own, band copy, old copy or live link, is untouched",
      );
      assert.deepEqual(
        after.setlists,
        before.setlists
          .filter((setlist) => !removedSetlists.includes(setlist))
          .map((setlist) => ({ ...setlist, songRefs: setlist.songRefs.filter((ref) => !goneRefs.has(ref)) })),
        "every other setlist keeps its name and order and loses only the removed songs' rows",
      );
      for (const id of keyed) {
        const key = `${u.SONG_SETTING_KEYS[seed % u.SONG_SETTING_KEYS.length]}.${id}`;
        assert.equal(
          memory.getItem(key) === null,
          removedSongs.some((song) => song.id === id),
          `${key} goes only with its removed song`,
        );
      }
    } catch (error) {
      loop.problems.push(`${where}: ${(error as Error).message}`);
    }
  }
}

await check("500 seeds: only gone ids removed", () => {
  need();
  assert.deepEqual(loop.problems.slice(0, 3), [], `${loop.problems.length} of ${SEEDS} seeds went wrong`);
  assert.ok(loop.removedSeeds >= 200, `at least 200 seeds removed something (${loop.removedSeeds})`);
});

await check("old and new code agree when no id is gone", () => {
  need();
  assert.deepEqual(loop.agreeProblems.slice(0, 3), [], `${loop.agreeProblems.length} seeds changed storage with nothing gone`);
  assert.ok(loop.keptSeeds >= 100, `at least 100 seeds had nothing to remove (${loop.keptSeeds})`);
});

/** A library with own songs, a band copy, an old friend copy and `links` saved links, plus a setlist of all of them. */
function mixed(links = 3) {
  return phone((stored) => {
    stored.songs.push({ id: 600, chordpro: chordpro("Own Song") });
    stored.songs.push({ id: 601, copy: { id: "shareA", canSendOn: true }, chordpro: chordpro("Band Copy") });
    stored.songs.push({ id: 602, copy: { id: "shareA", canSendOn: true, from: { name: "Dana" } }, chordpro: chordpro("Old Copy") });
    for (let i = 0; i < links; i += 1)
      stored.songs.push({ id: 610 + i, copy: linkMark(i === 0 ? "shareA" : `link${i}`), chordpro: chordpro(`Link ${i}`) });
    stored.setlists.push({ id: 400, name: "Gig", songIds: [1, 600, 601, 602, ...Array.from({ length: links }, (_, i) => 610 + i)] });
  });
}

await check("old saved shapes load and are never removed", async () => {
  const u = need();
  const legacy = (JSON.parse(readFileSync(`${root}data/library.json`, "utf8")) as { songs: Record<string, unknown>[] }).songs[0];
  assert.ok(!("chordpro" in legacy), "the fixture is a legacy JSON song");
  const raw = phone((stored) => {
    stored.songs.push({ ...legacy, id: 950, copy: { id: "legacyCopy", canSendOn: true, from: { name: "Dana" } } });
    stored.songs.push({ id: 951, copy: { id: "cpCopy", canSendOn: false, from: { name: "Dana" } }, chordpro: chordpro("Old Friend Copy") });
    stored.songs.push({ id: 952, copy: { id: "yesCopy", canSendOn: true, from: { name: "Dana" }, link: "yes" }, chordpro: chordpro("Odd Link") });
    stored.setlists.push({ id: 450, name: "Dana Set", songIds: [951, 952], copy: { id: "danaSet", canSendOn: true, from: { name: "Dana" } } });
  });
  const library = u.loadLibrary();
  assert.ok(
    [950, 951, 952].every((id) => library.songs.some((song) => song.id === id)) && library.setlists.some((setlist) => setlist.id === 450),
    "the old copies load",
  );
  assert.deepEqual(u.savedLinkIds(library), [], "none of them reads as a saved link");
  assert.equal(u.removeSavedLinks(new Set(["legacyCopy", "cpCopy", "yesCopy", "danaSet"])), null, "naming their ids gone removes nothing");
  assert.equal(memory.getItem(u.LIBRARY_KEY), raw, "and leaves the stored text as it was");
  let asked = 0;
  const outcome = await u.pruneSavedLinks({
    account: () => ACCOUNT,
    online: () => true,
    ask: async () => ((asked += 1), { live: [], gone: ["cpCopy"], unknown: [] }),
  });
  assert.deepEqual([outcome, asked], ["none-held", 0], "a prune asks the server nothing");
});

await check("no signal removes nothing", async () => {
  const u = need();
  const raw = mixed();
  let asked = 0;
  const outcome = await u.pruneSavedLinks({
    account: () => ACCOUNT,
    online: () => false,
    ask: async (ids) => ((asked += 1), { live: [], gone: ids, unknown: [] }),
  });
  assert.deepEqual([outcome, asked], ["offline", 0], "offline asks nothing");
  assert.equal(memory.getItem(u.LIBRARY_KEY), raw, "and removes nothing");
});

await check("a failed live call removes nothing", async () => {
  const u = need();
  const raw = mixed();
  const tries: [string, (ids: string[]) => Promise<unknown>][] = [
    ["a thrown error", async () => Promise.reject(new Error("offline"))],
    ["a 500 reply", async () => Promise.reject(Object.assign(new Error("server"), { status: 500, reason: "offline" }))],
    ["no reply body", async () => undefined],
    ["live as a string", async (ids) => ({ live: "x", gone: ids, unknown: [] })],
    ["gone with a number", async (ids) => ({ live: [], gone: [...ids, 7], unknown: [] })],
    ["no unknown list", async (ids) => ({ live: [], gone: ids })],
  ];
  for (const [what, ask] of tries) {
    const outcome = await u.pruneSavedLinks({ account: () => ACCOUNT, online: () => true, ask });
    assert.equal(outcome, "failed", `${what} reads failed`);
    assert.equal(memory.getItem(u.LIBRARY_KEY), raw, `${what} removes nothing`);
  }
  const big = mixed(250);
  let calls = 0;
  const outcome = await u.pruneSavedLinks({
    account: () => ACCOUNT,
    online: () => true,
    ask: async (ids) => {
      calls += 1;
      if (calls === 2) throw new Error("the second batch fails");
      return { live: [], gone: ids, unknown: [] };
    },
  });
  assert.deepEqual([outcome, calls], ["failed", 2], "250 links: the second batch fails");
  assert.equal(memory.getItem(u.LIBRARY_KEY), big, "so not even the first batch's gone ids are removed");
});

await check("an own song is never removed", async () => {
  const u = need();
  mixed();
  const outcome = await u.pruneSavedLinks({
    account: () => ACCOUNT,
    online: () => true,
    ask: async (ids) => ({ live: ["link2"], gone: [...ids, "600", "local/600", "shareA", "link2", "danaSet"], unknown: [] }),
  });
  assert.equal(outcome, "removed", "the prune removes the gone links");
  const library = u.loadLibrary();
  const has = (id: number) => library.songs.some((song) => song.id === id);
  assert.deepEqual([has(600), has(601), has(602)], [true, true, true], "the own song, the band copy and the old copy with the same share id stay");
  assert.deepEqual([has(610), has(611), has(612)], [false, false, true], "links shareA and link1 go; link2, named live too, stays");
  assert.deepEqual(
    library.setlists.find((setlist) => setlist.id === 400)?.songRefs,
    ["local/1", "local/600", "local/601", "local/602", "local/612"],
    "the Gig setlist keeps every other row in order",
  );
});

await check("a double request runs one call, then one rerun", async () => {
  const u = need();
  mixed();
  const answers: ((reply: unknown) => void)[] = [];
  const ask = (ids: string[]) => new Promise<unknown>((done) => answers.push(() => done({ live: ids, gone: [], unknown: [] })));
  const deps = { account: () => ACCOUNT, online: () => true, ask };
  const first = u.requestPrune(deps);
  const second = u.requestPrune(deps);
  const third = u.requestPrune(deps);
  await settle(20);
  assert.equal(answers.length, 1, "three taps while one call is out make one call");
  answers[0](null);
  await settle(20);
  assert.equal(answers.length, 2, "then exactly one rerun");
  answers[1](null);
  assert.deepEqual(await Promise.all([first, second, third]), ["kept", "kept", "kept"], "every request hears the last outcome");
  await settle(20);
  assert.equal(answers.length, 2, "and nothing more runs");
});

await check("an account switch mid-call removes nothing", async () => {
  const u = need();
  const raw = mixed();
  let account = ACCOUNT;
  const outcome = await u.pruneSavedLinks({
    account: () => account,
    online: () => true,
    ask: async (ids) => {
      account = "acct-other";
      return { live: [], gone: ids, unknown: [] };
    },
  });
  assert.equal(outcome, "switched", "an answer for the old account is dropped");
  assert.equal(memory.getItem(u.LIBRARY_KEY), raw, "and removes nothing");
  const signedOut = await u.pruneSavedLinks({
    account: () => (account === "acct-other" ? ((account = ""), ACCOUNT) : null),
    online: () => true,
    ask: async (ids) => ({ live: [], gone: ids, unknown: [] }),
  });
  assert.equal(signedOut, "switched", "a sign-out mid-call is a switch too");
  assert.equal(memory.getItem(u.LIBRARY_KEY), raw, "and removes nothing");
});

await check("a reply after leaving My Songs and Setlists removes nothing", async () => {
  const u = need();
  const raw = mixed(250);
  for (const away of ["song", "live", "gig"]) {
    let route = "songs";
    let calls = 0;
    const outcome = await u.pruneSavedLinks({
      account: () => ACCOUNT,
      online: () => true,
      route: () => route,
      ask: async (ids) => {
        calls += 1;
        route = away;
        return { live: [], gone: ids, unknown: [] };
      },
    });
    assert.deepEqual([outcome, calls], ["away", 1], `opening ${away} while the first of 2 calls is out stops the prune there`);
    assert.equal(memory.getItem(u.LIBRARY_KEY), raw, `and with ${away} open nothing is removed`);
  }
  let asked = 0;
  const fromSong = await u.pruneSavedLinks({
    account: () => ACCOUNT,
    online: () => true,
    route: () => "song",
    ask: async (ids) => ((asked += 1), { live: [], gone: ids, unknown: [] }),
  });
  assert.deepEqual([fromSong, asked], ["away", 0], "a prune asked on a song page asks nothing");
  let route = "songs";
  const moved = await u.pruneSavedLinks({
    account: () => ACCOUNT,
    online: () => true,
    route: () => route,
    ask: async (ids) => ((route = "setlists"), { live: [], gone: ids, unknown: [] }),
  });
  assert.equal(moved, "removed", "going from My Songs to Setlists mid-call still removes the gone links");
});

await check("signed out asks nothing", async () => {
  const u = need();
  mixed();
  let asked = 0;
  assert.equal(
    await u.pruneSavedLinks({ account: () => null, online: () => true, ask: async () => ((asked += 1), null) }),
    "signed-out",
    "no account reads signed-out",
  );
  memory.removeItem(u.BACKUP_KEY);
  assert.equal(
    await u.pruneSavedLinks({ online: () => true, ask: async () => ((asked += 1), null) }),
    "signed-out",
    "and by default the backup account decides",
  );
  assert.equal(asked, 0, "the server is never asked");
});

await check("450 links ask in 3 calls of 200 at most", async () => {
  const u = need();
  mixed(450);
  const sizes: number[] = [];
  const seen = new Set<string>();
  const outcome = await u.pruneSavedLinks({
    account: () => ACCOUNT,
    online: () => true,
    ask: async (ids) => {
      sizes.push(ids.length);
      ids.forEach((id) => seen.add(id));
      return { live: ids, gone: [], unknown: [] };
    },
  });
  assert.equal(u.LIVE_BATCH, 200, "the batch matches the server's 200-id cap");
  assert.deepEqual([outcome, sizes, seen.size], ["kept", [200, 200, 50], 450], "each link is asked once");
});

await check("a saved link restores on a second phone as a saved link", async () => {
  const u = need();
  const first = phone((stored) => {
    stored.songs.push({ id: 960, copy: linkMark("restoreSong"), chordpro: chordpro("Restore Me") });
    stored.songs.push({ id: 961, copy: { id: "restoreOld", canSendOn: true, from: { name: "Dana" } }, chordpro: chordpro("Old Restore") });
    stored.setlists.push({ id: 460, name: "Restore Set", songIds: [960, 961], copy: linkMark("restoreSet") });
  });
  // The second phone: fresh seed library, same account, then the backup's library items written the way backup.ts restores them.
  const items = u.ownLibraryItems(first);
  memory.clear();
  memory.setItem(u.BACKUP_KEY, js({ account: ACCOUNT }));
  u.loadLibrary();
  memory.setItem(u.LIBRARY_KEY, u.withOwnLibraryItems(memory.getItem(u.LIBRARY_KEY), items));
  const library = u.loadLibrary();
  assert.deepEqual(u.savedLinkIds(library).sort(), ["restoreSet", "restoreSong"], "the song and setlist links come back as saved links");
  assert.deepEqual(
    library.songs.find((song) => song.id === 961)?.copy,
    { id: "restoreOld", canSendOn: true, from: { name: "Dana" } },
    "and the older copy comes back as a plain copy",
  );
  const outcome = await u.pruneSavedLinks({
    account: () => ACCOUNT,
    online: () => true,
    ask: async (ids) => ({ live: [], gone: ids, unknown: [] }),
  });
  const after = u.loadLibrary();
  assert.deepEqual(
    [
      outcome,
      after.songs.some((song) => song.id === 960),
      after.setlists.some((setlist) => setlist.id === 460),
      after.songs.some((song) => song.id === 961),
    ],
    ["removed", false, false, true],
    "so a stop removes them on the second phone too, and never the older copy",
  );
});

// ---------------------------------------------------------------- Part 2: the app in the browser

let apiBase = "";
const site = await openSite(root, "check-saved-links", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;

const chart = (title: string, lyric: string): SongContent =>
  ({
    title,
    artist: "Terry",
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
    body: [{ heading: "Verse 1", lines: [{ chords: "G       C", lyrics: lyric }] }],
  }) as unknown as SongContent;

try {
  const app = await appPage(site);
  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const me = () =>
    site.evaluate<{ account?: { userId: string; handle: string } }>(`fetch("/api/me").then((r) => r.json())`).then((reply) => reply.account);
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const sendSong = async (title: string, lyric: string, to: string, updateOf: string | null = null) => {
    const body = {
      userId: to,
      msgId: newId(),
      shareId: newId(),
      song: chart(title, lyric),
      versions: [],
      data: null,
      choice: "public",
      updateOf,
    };
    ok(await terry.call("/api/chat/send-song", body), `Terry sends ${title}`);
    return body.shareId;
  };
  const dmWith = async (userId: string) => ok(await terry.call("/api/chat/dm", { userId }), "Terry's DM").roomId as string;
  const thread = async (roomId: string) => ok(await terry.call("/api/chat/open", { roomId }), "Terry's thread").messages as ChatMessage[];

  /** The stored library, titles read from each song's ChordPro. */
  const stored = () =>
    site.evaluate<{
      songs: { id: number; title: string; copy?: Mark }[];
      setlists: { id: number; name: string; songIds: number[]; refs?: string[]; copy?: Mark }[];
    }>(`(() => {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}");
      const title = (s) => typeof s.chordpro === "string" ? (/\\{(?:title|t):\\s*([^}]*)\\}/.exec(s.chordpro)?.[1] ?? "").trim() : s.title;
      return { songs: (lib.songs ?? []).map((s) => ({ id: s.id, title: title(s), copy: s.copy })), setlists: lib.setlists ?? [] };
    })()`);
  const songNamed = async (title: string) => (await stored()).songs.find((song) => song.title === title);
  const until = app.until;
  const openDm = async () => {
    await app.openMenu();
    await app.pick("Messages");
    await until(
      `location.hash === "#/messages" && !!document.querySelector(".messages") && !document.querySelector(".messages").textContent.includes("Loading")`,
      "the Messages list",
      15000,
    );
    const found = await site.evaluate<boolean>(
      `(() => { const row = [...document.querySelectorAll(".messages .chat-row")].find((b) => b.querySelector(".chat-row-title")?.textContent === "Terry Bass"); row?.click(); return !!row; })()`,
    );
    assert.ok(found, "a Terry Bass row on the Messages list");
    await until(`location.hash.startsWith("#/messages/") && !!document.querySelector(".room .chat-composer")`, "the Terry Bass thread");
  };
  const cardSel = (title: string) => `[...document.querySelectorAll(".room .song-card")].find((c) => c.textContent.includes(${js(title)}))`;
  /** A button's box and accessible name, scrolled into view. */
  const box = (find: string) =>
    site.evaluate<{ x: number; y: number; w: number; h: number; name: string } | null>(`(() => {
      const el = ${find};
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, name: (el.getAttribute("aria-label") || el.textContent || "").trim() };
    })()`);
  const cardButton = (title: string, label: string) =>
    `[...(${cardSel(title)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(label)})`;
  const touchTap = async (x: number, y: number) => {
    await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await site.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await settle();
  };
  const mouseClick = async (x: number, y: number) => {
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
      await site.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await settle();
  };
  const hitBox = (seen: { w: number; h: number; name: string } | null, label: string) => {
    assert.ok(seen, `a ${label} button`);
    assert.ok(seen.w >= 44 && seen.h >= 44, `${label} has a 44 px hit box (${js(seen)})`);
    assert.equal(seen.name, label, `${label} has an accessible name`);
  };
  const songMenus = async () => {
    const found: Record<string, string[]> = {};
    for (const label of ["More", "Song actions"]) {
      const opened = await site.evaluate<boolean>(
        `(() => { const b = document.querySelector('[aria-label=${js(label)}]'); b?.click(); return !!b; })()`,
      );
      if (!opened) continue;
      await until(`!!document.querySelector("[role=menu]")`, `the ${label} menu`);
      // The More menu always lists Edit and Delete; for a song you did not make they are disabled under a note.
      found[label] = await site.evaluate<string[]>(
        `[...document.querySelectorAll("[role=menu] [role=menuitem]")].filter((b) => !b.disabled).map((b) => b.textContent.trim())`,
      );
      found[`${label} note`] = await site.evaluate<string[]>(
        `[...document.querySelectorAll("[role=menu] .menu-note")].map((p) => p.textContent.trim())`,
      );
      await app.closeMenu();
    }
    return found;
  };
  const escape = async () => {
    await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await settle();
  };
  const openSetlists = async () => {
    await site.evaluate(
      `[...document.querySelectorAll("[role=tab]")].find((t) => t.textContent.trim() === "Setlists")?.click() ?? (location.hash = "#/setlists")`,
    );
    await until(`location.hash === "#/setlists" && !!document.querySelector(".setlists-new-btn")`, "the Setlists tab");
  };
  const openBuilder = async (name: string) => {
    const opened = await site.evaluate<boolean>(
      `(() => { const b = [...document.querySelectorAll(".setlist-name-btn")].find((b) => b.textContent.trim() === ${js(name)}); b?.click(); return !!b; })()`,
    );
    assert.ok(opened, `a ${name} row in Mine`);
    await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === ${js(name)}`, `the ${name} builder`);
  };
  const mineRows = (name: string) =>
    site.evaluate<string[]>(
      `[...document.querySelectorAll(".setlists-mine .setlist")].find((s) => s.getAttribute("aria-label") === ${js(name)})?.querySelectorAll(".setlist-row") ? [...[...document.querySelectorAll(".setlists-mine .setlist")].find((s) => s.getAttribute("aria-label") === ${js(name)}).querySelectorAll(".setlist-row")].map((r) => r.textContent) : null`,
    );
  const builderRows = () =>
    site.evaluate<string[]>(`[...document.querySelectorAll(".setlist-builder .setlist-builder-row")].map((r) => r.textContent)`);
  const nudge = () => site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);

  // Sam signs up in the browser, and Terry is Sam's friend.
  await site.send("Network.enable");
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await site.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
  if (!(await site.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await site.send("Page.reload");
  await until("!!navigator.serviceWorker?.controller", "the service worker to take control of the page", 60000);
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  const sam = await me();
  assert.ok(sam, "Sam is signed in on the phone");
  ok(await terry.call("/api/friends/request", { handle: sam!.handle }), "Terry asks Sam");
  ok(await appCalls("/api/friends/accept", { userId: terry.userId }), "Sam accepts Terry");
  const samDm = await dmWith(sam!.userId);

  // An old friend copy from before saved links (no `link`), which must stay an editable copy, and a fetch wrapper
  // that counts /api/shares/live calls and can answer them 500.
  await site.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
    const copy = { id: "copy-old-dana-1", canSendOn: true, from: { name: "Dana" } };
    lib.songs.push({ id: 900, copy, chordpro: ${js(chordpro("Dana Waltz", "Dana"))} });
    lib.setlists.push({ id: 900, name: "Dana Set", songIds: [900, 1], copy });
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
  })()`);
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__liveCalls = 0; window.__liveFail = false; { const real = window.fetch.bind(window); window.fetch = (input, init) => { const url = String(input && input.url ? input.url : input); if (url.includes("/api/shares/live")) { window.__liveCalls += 1; if (window.__liveFail) return Promise.resolve(new Response(JSON.stringify({ error: "boom" }), { status: 500, headers: { "content-type": "application/json" } })); } return real(input, init); }; }`,
  });
  await site.send("Page.reload");
  await app.library();

  const lantern = await sendSong("Lantern Hill", "Up the lantern hill tonight", sam!.userId);
  let lanternId = 0;

  await check("card saves a read-only link", async () => {
    await openDm();
    await until(`!!(${cardButton("Lantern Hill", "Save link")})`, "Lantern Hill's card with Save link", 15000);
    const seen = await box(cardButton("Lantern Hill", "Save link"));
    hitBox(seen, "Save link");
    await touchTap(seen!.x, seen!.y);
    await until(`${cardSel("Lantern Hill")}?.textContent.includes("Saved")`, "the card to read Saved");
    assert.equal(await site.evaluate<number>(`${cardSel("Lantern Hill")}.querySelectorAll("button").length`), 0, "a saved card has no button left");
    const song = await songNamed("Lantern Hill");
    assert.ok(song, "Lantern Hill is on the phone");
    lanternId = song!.id;
    assert.deepEqual(
      song!.copy,
      { id: lantern, canSendOn: true, from: { name: "Terry Bass" }, link: true },
      "stored as a saved link to Terry's share, not a plain copy",
    );
    await site.evaluate(`location.hash = "#/songs"`);
    await until(
      `[...document.querySelectorAll(".song-row")].some((r) => r.textContent.includes("Lantern Hill") && r.textContent.includes("From Terry Bass"))`,
      "My Songs to show Lantern Hill From Terry Bass",
    );
    await site.evaluate(`location.hash = "#/song/${lanternId}"`);
    await until(`!!document.querySelector('[aria-label="Song actions"], [aria-label="More"]')`, "Lantern Hill's page");
    const menus = await songMenus();
    assert.deepEqual(
      Object.values(menus)
        .flat()
        .filter((item) => /^(Edit|Delete|Rename)$/.test(item)),
      [],
      `a saved link has no enabled Edit or Delete (${js(menus)})`,
    );
    assert.ok(Object.values(menus).flat().includes("Only songs you made can be edited."), `the menu says why (${js(menus)})`);
  });

  await check("the send sheet and the code sheet say read-only link", async () => {
    await site.evaluate(`location.hash = "#/song/1"`);
    await until(`!!document.querySelector('[aria-label="Song actions"], [aria-label="More"]')`, "song 1's page");
    let started = false;
    for (const label of ["More", "Song actions"]) {
      const opened = await site.evaluate<boolean>(
        `(() => { const b = document.querySelector('[aria-label=${js(label)}]'); b?.click(); return !!b; })()`,
      );
      if (!opened) continue;
      await until(`!!document.querySelector("[role=menu]")`, `the ${label} menu`);
      started = await site.evaluate<boolean>(
        `(() => { const b = [...document.querySelectorAll("[role=menu] [role=menuitem]")].find((b) => b.textContent.trim() === "Send to a friend…"); b?.click(); return !!b; })()`,
      );
      if (started) break;
      await app.closeMenu();
    }
    assert.ok(started, "Send to a friend… on song 1");
    await until(`[...document.querySelectorAll("[role=dialog] button")].some((b) => b.textContent.includes("Terry Bass"))`, "the friend list", 15000);
    await site.evaluate(`[...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent.includes("Terry Bass")).click()`);
    await until(
      `[...document.querySelectorAll("[role=dialog] .account-note")].some((p) => p.textContent.includes("read-only link"))`,
      "the send sheet's note",
      15000,
    );
    const note = await site.evaluate<string>(
      `[...document.querySelectorAll("[role=dialog] .account-note")].find((p) => p.textContent.includes("read-only link")).textContent`,
    );
    assert.equal(note, "Terry Bass gets a read-only link. You can stop sharing it any time.", "the send sheet says what Terry gets");
    await escape();
    await site.evaluate(`location.hash = "#/songs"`);
    await openSetlists();
    await openBuilder("Dana Set");
    const code = await site.evaluate<boolean>(
      `(() => { const b = [...document.querySelectorAll(".setlist-builder button")].find((b) => b.textContent.trim() === "Show code"); b?.click(); return !!b; })()`,
    );
    assert.ok(code, "Show code on an own setlist");
    await until(`!!document.querySelector(".setlist-code-sheet")`, "the code sheet");
    const words = await site.evaluate<string>(
      `[...document.querySelectorAll(".setlist-code-sheet .account-note")].map((p) => p.textContent).join(" | ")`,
    );
    assert.ok(
      words.includes("A friend who scans this gets a read-only link to the songs you tick. You can stop sharing it any time."),
      `the code sheet says read-only link (${words})`,
    );
    await escape();
  });

  const porchCode = ok(
    await terry.call("/api/codes", {
      kind: "my-setlist",
      choice: "public",
      name: "Porch Set",
      songs: [
        { song: chart("Porch Swing", "Swinging on the porch"), copyId: null },
        { song: chart("Porch Lamp", "Leave the porch lamp lit"), copyId: null },
      ],
      setlistCopyId: null,
    }),
    "Terry makes a copy code",
  ).code as string;

  await check("received setlist has no edit control", async () => {
    ok(await appCalls("/api/chat/setlist-code", { code: porchCode }), "Sam's phone scans Terry's code");
    await openDm();
    await until(`!!(${cardButton("Porch Set", "Save link")})`, "the Porch Set card with Save link", 15000);
    const seen = await box(cardButton("Porch Set", "Save link"));
    hitBox(seen, "Save link");
    await mouseClick(seen!.x, seen!.y);
    await until(`${cardSel("Porch Set")}?.textContent.includes("Saved")`, "the setlist card to read Saved", 15000);
    const library = await stored();
    const porch = library.setlists.find((setlist) => setlist.name === "Porch Set");
    assert.ok(porch && porch.copy?.link === true && porch.copy.from?.name === "Terry Bass", `the setlist is a saved link (${js(porch)})`);
    const songs = library.songs.filter((song) => ["Porch Swing", "Porch Lamp"].includes(song.title));
    assert.deepEqual(
      songs.map((song) => [song.title, song.copy?.link]),
      [
        ["Porch Swing", true],
        ["Porch Lamp", true],
      ],
      "and so is each of its songs",
    );
    await site.evaluate(`location.hash = "#/songs"`);
    await openSetlists();
    await openBuilder("Porch Set");
    const controls = await site.evaluate<Record<string, unknown>>(`(() => {
      const sheet = document.querySelector(".setlist-builder");
      const buttons = [...sheet.querySelectorAll("button")].map((b) => b.textContent.trim());
      return { name: !!sheet.querySelector("input.setlist-builder-name"), inputs: sheet.querySelectorAll("input").length, handles: sheet.querySelectorAll(".setlist-builder-handle").length,
        removes: sheet.querySelectorAll(".setlist-builder-remove").length, add: buttons.includes("+ Add songs"), rows: sheet.querySelectorAll(".setlist-builder-row").length, text: sheet.textContent };
    })()`);
    assert.deepEqual(
      [controls.name, controls.inputs, controls.handles, controls.removes, controls.add, controls.rows],
      [false, 0, 0, 0, false, 2],
      `no rename, reorder, add or remove on a saved link (${js(controls)})`,
    );
    assert.ok(String(controls.text).includes("From Terry Bass"), "the sheet says who it is from");
    const order = await builderRows();
    const row = await box(`document.querySelector(".setlist-builder .setlist-builder-row")`);
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: row!.x, y: row!.y, button: "left", clickCount: 1 });
    await settle(700);
    await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: row!.x, y: row!.y + 80, button: "left" });
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: row!.x, y: row!.y + 80, button: "left", clickCount: 1 });
    await settle(400);
    assert.deepEqual(await builderRows(), order, "a hold and drag moves nothing");
    await escape();
    await openBuilder("Dana Set");
    const old = await site.evaluate<Record<string, unknown>>(`(() => {
      const sheet = document.querySelector(".setlist-builder");
      return { name: !!sheet.querySelector("input.setlist-builder-name"), handles: sheet.querySelectorAll(".setlist-builder-handle").length, removes: sheet.querySelectorAll(".setlist-builder-remove").length, add: [...sheet.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ Add songs") };
    })()`);
    assert.deepEqual(old, { name: true, handles: 2, removes: 2, add: true }, "an older copy, from before saved links, stays editable");
    await escape();
  });

  await check("Shared with me says a saved link is read-only", async () => {
    await site.evaluate(`location.hash = "#/songs"`);
    await openSetlists();
    const notes = async (name: string) => {
      await until(`!!document.querySelector('.shared-setlist-row[data-name=${js(name)}]')`, `${name} under Shared with me`, 15000);
      await site.evaluate(`document.querySelector('.shared-setlist-row[data-name=${js(name)}]').click()`);
      await until(`document.querySelector(".shared-setlist-open h3")?.textContent.trim() === ${js(name)}`, `${name} open read-only`);
      const words = await site.evaluate<string[]>(
        `[...document.querySelectorAll(".shared-setlist-open .account-note")].map((p) => p.textContent.trim())`,
      );
      await escape();
      await until(`!document.querySelector(".shared-setlist-open")`, `${name} to close`);
      return words;
    };
    const porch = await notes("Porch Set");
    assert.ok(
      porch.includes("A read-only link. It stays under Mine until Terry Bass stops sharing it."),
      `Porch Set says it is a read-only link (${js(porch)})`,
    );
    assert.ok(!porch.some((line) => line.includes("change it")), `and never that it can be changed (${js(porch)})`);
    const dana = await notes("Dana Set");
    assert.ok(dana.includes("Your copy is under Mine, where you can change it."), `an older copy still says it can be changed (${js(dana)})`);
  });

  await check("the sender's line says a link went", async () => {
    const samCode = ok(
      await appCalls("/api/codes", {
        kind: "my-setlist",
        choice: "public",
        name: "Sam Set",
        songs: [{ song: chart("Sam Song", "Sam sings the song"), copyId: null }],
        setlistCopyId: null,
      }),
      "Sam makes a copy code",
    ).code as string;
    ok(await terry.call("/api/chat/setlist-code", { code: samCode }), "Terry scans Sam's code");
    await openDm();
    const line = `[...document.querySelectorAll(".room .chat-bubble")].find((b) => b.textContent.includes("Sam Set"))`;
    await until(`!!(${line})`, "Sam's own Sam Set line", 15000);
    assert.equal(await site.evaluate<string>(`${line}.textContent`), "📋 Shared a link to Sam Set (1 song)", "Sam's own line says a link went");
  });

  await check("the card and the read-only setlist fit at 360 to 1280 px in light and dark", async () => {
    await sendSong("Harbor Light", "Down by the harbor light", sam!.userId);
    for (const width of [360, 390, 768, 1024, 1280]) {
      for (const theme of ["day", "stage"]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 700 });
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        const where = `${width} px ${theme}`;
        if (!(await site.evaluate<boolean>(`!!document.querySelector(".room .chat-composer")`))) await openDm();
        await until(`!!(${cardButton("Harbor Light", "Save link")})`, `Harbor Light's Save link at ${where}`, 15000);
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        hitBox(await box(cardButton("Harbor Light", "Save link")), "Save link");
        const card = await site.evaluate<{ left: number; right: number; page: number; view: number }>(
          `(() => { const r = ${cardSel("Harbor Light")}.getBoundingClientRect(); return { left: r.left, right: r.right, page: document.documentElement.scrollWidth, view: innerWidth }; })()`,
        );
        assert.ok(card.left >= 0 && card.right <= card.view + 0.5 && card.page <= card.view, `the card fits at ${where} (${js(card)})`);
        await app.shot(shots && `${shots}/card-${width}-${theme === "day" ? "light" : "dark"}.png`);
        await site.evaluate(`location.hash = "#/songs"`);
        await openSetlists();
        await openBuilder("Porch Set");
        const sheet = await site.evaluate<{ left: number; right: number; page: number; view: number; head: number }>(
          `(() => { const s = document.querySelector(".setlist-builder"); const r = s.getBoundingClientRect(); const h = s.querySelector("h2").getBoundingClientRect(); return { left: r.left, right: r.right, page: document.documentElement.scrollWidth, view: innerWidth, head: h.right - r.right }; })()`,
        );
        assert.ok(
          sheet.left >= 0 && sheet.right <= sheet.view + 0.5 && sheet.page <= sheet.view && sheet.head <= 0.5,
          `the read-only setlist fits at ${where} (${js(sheet)})`,
        );
        await app.shot(shots && `${shots}/read-only-setlist-${width}-${theme === "day" ? "light" : "dark"}.png`);
        await escape();
        await openDm();
      }
    }
    await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 844, deviceScaleFactor: 2, mobile: true });
  });

  // An own setlist, Gig, holding built-in song 1 and the Lantern Hill link, stored before Terry stops sharing.
  // Gig takes the next free id: a hard-coded one can match the Porch Set's, and one of two rows with an id is dropped.
  // Old Barn is a copy of a Terry send kept before saved links (no `link`), under the next free song id.
  const oldBarn = await sendSong("Old Barn", "Out by the old barn", sam!.userId);
  const { gigId, barnId } = await site.evaluate<{ gigId: number; barnId: number }>(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
    const gigId = Math.max(900, ...lib.setlists.map((setlist) => setlist.id)) + 1;
    lib.setlists.push({ id: gigId, name: "Gig", songIds: [1, ${lanternId}] });
    const barnId = Math.max(900, ...lib.songs.map((song) => song.id)) + 1;
    lib.songs.push({ id: barnId, copy: { id: ${js(oldBarn)}, canSendOn: true, from: { name: "Terry Bass" } }, chordpro: ${js(chordpro("Old Barn", "Terry"))} });
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    return { gigId, barnId };
  })()`);
  await site.evaluate(`location.hash = "#/setlists"`);
  await site.send("Page.reload");
  await app.library();

  await check("taking an update keeps an older copy editable", async () => {
    const update = await sendSong("Old Barn", "Out by the old barn, second verse", sam!.userId, oldBarn);
    await openDm();
    const card = `[...document.querySelectorAll(".room .song-card")].find((c) => c.textContent.includes("Old Barn") && c.textContent.includes("sent an update"))`;
    const take = `[...(${card}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Take Terry Bass's")`;
    await until(`!!(${take})`, "the Old Barn update with Take Terry Bass's", 15000);
    const seen = await box(take);
    hitBox(seen, "Take Terry Bass's");
    await mouseClick(seen!.x, seen!.y);
    await until(
      `JSON.parse(localStorage.getItem("leadSheetsLibraryV2")).songs.some((s) => s.id === ${barnId} && s.copy?.id === ${js(update)})`,
      "Old Barn to take the update in place",
      15000,
    );
    const barn = (await stored()).songs.find((song) => song.id === barnId);
    assert.deepEqual(
      barn?.copy,
      { id: update, canSendOn: true, from: { name: "Terry Bass" } },
      "the older copy stays a plain copy, not a saved link",
    );
  });

  await check("taking an update to a saved link keeps it a link, so a stop still removes it", async () => {
    const first = await sendSong("Mill Road", "Down the mill road", sam!.userId);
    await openDm();
    await until(`!!(${cardButton("Mill Road", "Save link")})`, "Mill Road's card with Save link", 15000);
    const saved = await box(cardButton("Mill Road", "Save link"));
    await mouseClick(saved!.x, saved!.y);
    await until(`${cardSel("Mill Road")}?.lastElementChild?.textContent === "Saved"`, "Mill Road's card to read Saved");
    const millId = (await songNamed("Mill Road"))!.id;
    const update = await sendSong("Mill Road", "Down the mill road, second verse", sam!.userId, first);
    await openDm();
    const card = `[...document.querySelectorAll(".room .song-card")].find((c) => c.textContent.includes("Mill Road") && c.textContent.includes("sent an update"))`;
    const take = `[...(${card}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Take Terry Bass's")`;
    await until(`!!(${take})`, "the Mill Road update with Take Terry Bass's", 15000);
    const seen = await box(take);
    hitBox(seen, "Take Terry Bass's");
    await mouseClick(seen!.x, seen!.y);
    await until(
      `JSON.parse(localStorage.getItem("leadSheetsLibraryV2")).songs.some((s) => s.id === ${millId} && s.copy?.id === ${js(update)})`,
      "Mill Road to take the update in place",
      15000,
    );
    const mill = (await stored()).songs.find((song) => song.id === millId);
    assert.deepEqual(
      mill?.copy,
      { id: update, canSendOn: true, from: { name: "Terry Bass" }, link: true },
      "the taken update stays a saved link",
    );
    ok(await terry.call("/api/chat/unsend-song", { userId: sam!.userId, shareId: update }), "Terry stops sharing the Mill Road update");
    await site.evaluate(`location.hash = "#/songs"`);
    await until(`location.hash === "#/songs" && document.querySelectorAll(".song-row").length > 0`, "My Songs");
    await until(
      `!JSON.parse(localStorage.getItem("leadSheetsLibraryV2")).songs.some((s) => s.id === ${millId})`,
      "the stop to remove the taken Mill Road at the next My Songs open",
      15000,
    );
    assert.ok(
      !(await site.evaluate<boolean>(`[...document.querySelectorAll(".song-row")].some((r) => r.textContent.includes("Mill Road"))`)),
      "Mill Road is gone from My Songs",
    );
  });

  await check("no signal and a failed live call keep the link", async () => {
    await openSetlists();
    await openBuilder("Gig");
    assert.ok(
      (await builderRows()).some((row) => row.includes("Lantern Hill")),
      "Gig's builder lists Lantern Hill",
    );
    await site.evaluate("window.__sameScreen = true");
    ok(await terry.call("/api/chat/unsend-song", { userId: sam!.userId, shareId: lantern }), "Terry stops sharing Lantern Hill");
    await site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const probe = await site.evaluate<string>(`fetch("/api/me").then(() => "reached", () => "no network")`);
    assert.equal(probe, "no network", "the phone has no signal");
    const callsBefore = await site.evaluate<number>("window.__liveCalls");
    await nudge();
    await settle(1500);
    assert.equal(await site.evaluate<number>("window.__liveCalls"), callsBefore, "with no signal the phone asks nothing");
    assert.ok((await songNamed("Lantern Hill")) && (await builderRows()).some((row) => row.includes("Lantern Hill")), "and keeps Lantern Hill");
    await site.evaluate("window.__liveFail = true");
    await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await nudge();
    await until(`window.__liveCalls > ${callsBefore}`, "a live call once the signal is back");
    await settle(1000);
    assert.ok(
      (await songNamed("Lantern Hill")) && (await builderRows()).some((row) => row.includes("Lantern Hill")),
      "a 500 from /api/shares/live removes nothing",
    );
  });

  await check("stopped share leaves both screens", async () => {
    await site.evaluate("window.__liveFail = false");
    await nudge();
    await until(
      `![...document.querySelectorAll(".setlist-builder .setlist-builder-row")].some((r) => r.textContent.includes("Lantern Hill"))`,
      "Gig's builder to drop Lantern Hill",
      15000,
    );
    assert.ok((await builderRows()).length === 1, "the builder keeps song 1");
    const mine = await mineRows("Gig");
    assert.ok(
      mine && mine.length === 1 && !mine.some((row) => row.includes("Lantern Hill")),
      `the Gig row under the sheet drops it too (${js(mine)})`,
    );
    assert.equal(await site.evaluate<boolean>("window.__sameScreen === true"), true, "with no reload");
    await escape();
    await site.evaluate(`[...document.querySelectorAll("[role=tab]")].find((t) => t.textContent.trim() === "My Songs").click()`);
    await until(`location.hash === "#/songs" && document.querySelectorAll(".song-row").length > 0`, "My Songs");
    assert.ok(
      !(await site.evaluate<boolean>(`[...document.querySelectorAll(".song-row")].some((r) => r.textContent.includes("Lantern Hill"))`)),
      "Lantern Hill is gone from My Songs",
    );
    const library = await stored();
    assert.deepEqual(library.setlists.find((setlist) => setlist.id === gigId)?.songIds, [1], "Gig holds song 1 only");
    assert.ok(
      library.songs.some((song) => song.id === 900) && library.songs.some((song) => song.title === "Porch Swing"),
      "the old copy and the live Porch Set links stay",
    );
    assert.ok(
      library.setlists.some((setlist) => setlist.name === "Porch Set" && setlist.copy?.link === true),
      "the Porch Set link is still stored before Terry stops it",
    );
    assert.equal(await site.evaluate<boolean>("window.__sameScreen === true"), true, "still with no reload");
  });

  let porchStopped = false;
  const stopPorch = async () => {
    const card = (await thread(samDm)).find((m) => m.kind === "setlist" && m.text.includes("Porch Set"));
    assert.ok(card, "Terry's side holds the Porch Set card");
    ok(await terry.call("/api/chat/unsend-setlist", { shareId: (card!.ref ?? "").split("/")[0] }), "Terry stops the Porch Set code");
    porchStopped = true;
  };
  const wake = async () => {
    await nudge();
    await site.evaluate(`window.dispatchEvent(new Event("online"))`);
    await settle(1500);
  };
  const pageText = () => site.evaluate<string>(`document.querySelector("main")?.textContent ?? document.body.textContent`);

  await check("a stop leaves the open song page and Live alone until the next open", async () => {
    const night = await sendSong("Night Train", "Riding the night train home", sam!.userId);
    await openDm();
    await until(`!!(${cardButton("Night Train", "Save link")})`, "Night Train's card with Save link", 15000);
    const seen = await box(cardButton("Night Train", "Save link"));
    await mouseClick(seen!.x, seen!.y);
    await until(`${cardSel("Night Train")}?.lastElementChild?.textContent === "Saved"`, "Night Train's card to read Saved");
    const nightId = (await songNamed("Night Train"))!.id;
    await site.evaluate(`location.hash = "#/song/${nightId}"`);
    await until(`document.body.textContent.includes("Riding the night train home")`, "Night Train's page");
    ok(await terry.call("/api/chat/unsend-song", { userId: sam!.userId, shareId: night }), "Terry stops sharing Night Train");
    await wake();
    let text = await pageText();
    assert.ok(
      text.includes("Riding the night train home") && !text.includes("isn't in this library"),
      `the song page stays while it is open (${text.slice(0, 160)})`,
    );
    assert.ok(await songNamed("Night Train"), "and the phone still holds Night Train");

    const porchId = (await stored()).setlists.find((setlist) => setlist.name === "Porch Set")!.id;
    await site.evaluate(`location.hash = "#/live/${porchId}/0"`);
    await until(`document.body.textContent.includes("Swinging on the porch")`, "Live on Porch Set");
    await stopPorch();
    await wake();
    text = await pageText();
    assert.ok(text.includes("Swinging on the porch") && !text.includes("isn't in this library"), `Live stays mid-set (${text.slice(0, 160)})`);
    assert.ok(
      (await stored()).setlists.some((setlist) => setlist.name === "Porch Set"),
      "and the phone still holds Porch Set until the next open",
    );
  });

  await check("a slow live reply after leaving My Songs removes nothing", async () => {
    await site.evaluate(
      `window.__liveHeld = 0; window.__liveSlow = true; window.__liveRelease = () => {}; { const inner = window.fetch; window.fetch = (input, init) => { const url = String(input && input.url ? input.url : input); if (!url.includes("/api/shares/live") || window.__liveSlow !== true) return inner(input, init); return inner(input, init).then((reply) => new Promise((done) => { window.__liveHeld += 1; const before = window.__liveRelease; window.__liveRelease = () => { before(); done(reply); }; })); }; }`,
    );
    const nightId = (await songNamed("Night Train"))!.id;
    await site.evaluate(`location.hash = "#/songs"`);
    await until("window.__liveHeld > 0", "a live call whose reply is held", 15000);
    await site.evaluate(`location.hash = "#/song/${nightId}"`);
    await until(`document.body.textContent.includes("Riding the night train home")`, "Night Train's page");
    await site.evaluate("window.__liveSlow = false; window.__liveRelease()");
    await settle(1500);
    const text = await pageText();
    assert.ok(
      text.includes("Riding the night train home") && !text.includes("isn't in this library"),
      `the song page opened before the reply landed stays (${text.slice(0, 160)})`,
    );
    const library = await stored();
    assert.ok(
      library.songs.some((song) => song.title === "Night Train") && library.setlists.some((setlist) => setlist.name === "Porch Set"),
      "and the late reply removes nothing, so the stops wait for the next open",
    );
    assert.equal(await site.evaluate<boolean>("window.__sameScreen === true"), true, "with no reload");
  });

  await check("a stopped copy code takes the setlist and its songs at the next open", async () => {
    if (!porchStopped) await stopPorch();
    await openSetlists();
    await until(
      `![...document.querySelectorAll(".setlist-name-btn")].some((b) => b.textContent.trim() === "Porch Set")`,
      "Porch Set to leave Setlists",
      15000,
    );
    const library = await stored();
    assert.deepEqual(
      library.songs.filter((song) => ["Porch Swing", "Porch Lamp"].includes(song.title)),
      [],
      "its songs leave My Songs",
    );
    assert.ok(!library.songs.some((song) => song.title === "Night Train"), "and so does Night Train, at the same open");
    assert.ok(
      library.setlists.some((setlist) => setlist.name === "Dana Set") && library.songs.some((song) => song.id === 900),
      "the old Dana copy is never removed",
    );
    assert.equal(await site.evaluate<boolean>("window.__sameScreen === true"), true, "with no reload");
    assert.deepEqual(
      refusal(await terry.call("/api/chat/unsend-song", { userId: sam!.userId, shareId: lantern })).slice(0, 1),
      [200],
      "a repeat stop answers ok",
    );
  });

  await check("a library write in another tab shows here with no reload", async () => {
    await site.evaluate(`location.hash = "#/songs"`);
    await until(`location.hash === "#/songs" && document.querySelectorAll(".song-row").length > 0`, "My Songs");
    const otherTab = (change: string) =>
      site.evaluate(`(() => {
        const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
        ${change}
        localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
        window.dispatchEvent(new StorageEvent("storage", { key: "leadSheetsLibraryV2" }));
      })()`);
    const shown = `[...document.querySelectorAll(".song-row")].some((r) => r.textContent.includes("Other Tab Tune"))`;
    await otherTab(`lib.songs.push({ id: 990, chordpro: ${js(chordpro("Other Tab Tune"))} });`);
    await until(shown, "a song another tab saved to show in My Songs", 5000);
    await otherTab("lib.songs = lib.songs.filter((song) => song.id !== 990);");
    await until(`!(${shown})`, "the song another tab's prune removed to leave My Songs", 5000);
    assert.equal(await site.evaluate<boolean>("window.__sameScreen === true"), true, "with no reload");
  });

  await check("a tab on another build that rewrites the library gets no write back, so the two tabs settle", async () => {
    await site.evaluate(`location.hash = "#/songs"`);
    await until(`location.hash === "#/songs" && document.querySelectorAll(".song-row").length > 0`, "My Songs");
    const trade = await site.evaluate<{ echoes: number; kept: boolean }>(`new Promise((done) => {
      const KEY = "leadSheetsLibraryV2";
      const set = Storage.prototype.setItem;
      let echoes = 0;
      let theirs = "";
      const otherBuild = () => {
        theirs = JSON.stringify(JSON.parse(localStorage.getItem(KEY)), null, 1);
        set.call(localStorage, KEY, theirs);
        window.dispatchEvent(new StorageEvent("storage", { key: KEY }));
      };
      Storage.prototype.setItem = function (key, value) {
        set.call(this, key, value);
        if (this === localStorage && key === KEY && value !== theirs) {
          echoes += 1;
          if (echoes < 20) setTimeout(otherBuild, 0);
        }
      };
      otherBuild();
      setTimeout(() => {
        Storage.prototype.setItem = set;
        done({ echoes, kept: localStorage.getItem(KEY) === theirs });
      }, 1500);
    })`);
    assert.deepEqual(trade, { echoes: 0, kept: true }, "this tab never writes back what the other tab wrote");
    await until(`document.querySelectorAll(".song-row").length > 0`, "My Songs to still list the songs", 5000);
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "the page logged no errors"));
} finally {
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
