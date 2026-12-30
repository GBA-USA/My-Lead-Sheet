import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import { Phone, startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { todayPlus } from "./gig-dates.ts";
import type { BandLibrary, BandSetlist, SongContent } from "../src/band-library-model.ts";
import { packKey } from "../src/data-kinds.ts";
import type { StoredGigPack } from "../src/gig-pack.ts";

/**
 * Only the person who shared a band song or band setlist edits or removes it, admins included, and a gig pack already on
 * a phone keeps its charts until the gig ends. Four parts:
 * 1. Edit and the new unshare routes as the sharer, an admin, a member, an outsider and a signed-out phone.
 * 2. Unshare-setlist takes the setlist and the sharer's songs that no other band setlist uses, twice, and with SQL text.
 * 3. The phone's `packToKeep` over 500+ seeded pack pairs, and once against a real pack after an unshare.
 * 4. A member's own key on a band song, in the real app, changes no one else's copy.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
let failed = 0;
async function check(name: string, run: () => void | Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
const { id: seedId, ...base } = seed.songs[0];
void seedId; // the band gives each share its own id
const chart = (title: string, artist: string, lyric: string): SongContent => ({
  ...base,
  title,
  artist,
  body: [{ heading: "Verse 1", lines: [{ chords: "G       C", lyrics: lyric }] }],
});
const chorded = (title: string, chords: string): SongContent => ({
  ...chart(title, "Dana Drums", "Ride it to the end"),
  body: [{ heading: "Verse 1", lines: [{ chords, lyrics: "Ride it to the end" }] }],
});

type Player = Awaited<ReturnType<typeof passwordPlayer>>;
type Reply = { status: number; body: Record<string, unknown> };
const refusal = (reply: Reply) => [reply.status, reply.body?.error];
const js = JSON.stringify;

async function library(who: Player, bandId: string): Promise<BandLibrary> {
  const reply = await who.call("/api/bands/library", { bandId });
  assert.equal(reply.status, 200, `${who.name} reads the band library (${js(reply.body)})`);
  return reply.body as BandLibrary;
}

async function band(admin: Player, name: string, members: Player[]) {
  const bandId = (await admin.call("/api/bands/create", { name })).body.bandId as string;
  const code = (await admin.call("/api/codes", { kind: "band", bandId })).body.code as string;
  for (const member of members) assert.equal((await member.call("/api/bands/join", { code })).status, 200, `${member.name} joins ${name}`);
  return { bandId, code };
}

async function shareSong(who: Player, bandId: string, song: SongContent) {
  const reply = await who.call("/api/bands/library/share-song", { bandId, song, choice: "public", localId: null });
  assert.equal(reply.status, 200, `${who.name} shares ${song.title} (${js(reply.body)})`);
  return reply.body as { songId: string; rev: number };
}

async function shareSetlist(who: Player, bandId: string, name: string, songIds: string[]) {
  const reply = await who.call("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null });
  assert.equal(reply.status, 200, `${who.name} shares ${name} (${js(reply.body)})`);
  return reply.body as unknown as BandSetlist;
}

/** One export of the phone's code, bundled the way the phone gets it. */
async function loadPhone<T>(contents: string, plugins: Plugin[] = []): Promise<T> {
  const bundled = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    logLevel: "silent",
    plugins,
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-share-revoke-")), "phone.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

type PackToKeep = (held: StoredGigPack | undefined, fresh: StoredGigPack, order: readonly string[] | null) => StoredGigPack;
const keepFn = (): Promise<PackToKeep> =>
  loadPhone<{ packToKeep?: PackToKeep }>(`export { packToKeep } from "./src/gig-pack.ts";`).then((found) => {
    if (typeof found.packToKeep !== "function") throw new Error("src/gig-pack.ts exports packToKeep(held, fresh, order)");
    return found.packToKeep;
  });

/**
 * The phone's real `downloadPack`, with its IndexedDB swapped for a Map and its `api` sending through `who`, so a case
 * calls it exactly as the gig view's Get ready and the live screen do: with no song order.
 */
async function packPhone(who: Phone) {
  const stubs: Record<string, string> = {
    "./phone-db": `const held = new Map();
      export const claimPhone = async () => {};
      export const getFromPhone = async (_store, key) => held.get(key);
      export const putOnPhone = async (_store, key, value) => void held.set(key, structuredClone(value));
      export const dropGigPacks = async (gone) => { for (const [key, pack] of held) if (gone(pack)) held.delete(key); };`,
    "./sign-in-methods": `export class ApiError extends Error { constructor(reason, status) { super(reason); this.reason = reason; this.status = status; } }
      export const api = async (path, body) => {
        let reply;
        try { reply = await globalThis.__packCall(path, body); } catch { throw new ApiError("offline"); }
        if (reply.status !== 200) throw new ApiError(reply.body?.error ?? "offline", reply.status);
        return reply.body;
      };`,
  };
  const stub: Plugin = {
    name: "phone-stubs",
    setup(on) {
      on.onResolve({ filter: /(phone-db|sign-in-methods)(\.ts)?$/ }, (args) =>
        args.importer.endsWith("gig-pack.ts") || args.importer === "<stdin>"
          ? { path: `./${/(phone-db|sign-in-methods)/.exec(args.path)![1]}`, namespace: "phone-stub" }
          : undefined,
      );
      on.onLoad({ filter: /.*/, namespace: "phone-stub" }, (args) => ({ contents: stubs[args.path], loader: "js" }));
    },
  };
  (globalThis as { __packCall?: unknown }).__packCall = (path: string, body: unknown) => who.call(path, body);
  type PackPhone = {
    downloadPack(userId: string, bandId: string, gigId: string): Promise<unknown>;
    settleEndedPacks(userId: string, bandId: string, gigIds: string[]): Promise<void>;
    getFromPhone(store: string, key: string): Promise<StoredGigPack | undefined>;
  };
  return loadPhone<PackPhone>(`export { downloadPack, settleEndedPacks } from "./src/gig-pack.ts"; export { getFromPhone } from "./src/phone-db.ts";`, [stub]);
}

const apiOnly = await startApi({ PASSWORD_PEPPER });
try {
  const terry = await passwordPlayer(apiOnly.base, TEST_ORIGIN, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(apiOnly.base, TEST_ORIGIN, "Mike Keys", "mikekeys");
  const dana = await passwordPlayer(apiOnly.base, TEST_ORIGIN, "Dana Drums", "danadrums");
  const lee = await passwordPlayer(apiOnly.base, TEST_ORIGIN, "Lee Sax", "leesax");
  const { bandId } = await band(dana, "The Blue Notes", [mike, terry]);
  assert.equal((await dana.call("/api/bands/make-admin", { bandId, userId: terry.userId })).status, 200, "Dana makes Terry an admin");
  const unshareSong = (who: Phone, songId: unknown) => who.call("/api/bands/library/unshare-song", { bandId, songId }) as Promise<Reply>;
  const unshareSetlist = (who: Phone, setlistId: unknown) => who.call("/api/bands/library/unshare-setlist", { bandId, setlistId }) as Promise<Reply>;

  await check("admin edit and admin unshare get 403", async () => {
    const song = await shareSong(dana, bandId, chart("Midnight Run", "Dana Drums", "Run till the morning light"));
    const set = await shareSetlist(dana, bandId, "Dana's warmup", [song.songId]);
    const before = await library(dana, bandId);
    const editSetlist = (who: Player) =>
      who.call("/api/bands/library/edit-setlist", {
        bandId,
        setlistId: set.setlistId,
        base: 1,
        name: "Warmup",
        songIds: [song.songId],
        tags: [],
      }) as Promise<Reply>;
    const editSong = (who: Player) =>
      who.call("/api/bands/library/edit-song", {
        bandId,
        songId: song.songId,
        base: 1,
        song: chart("Midnight Run", "Dana Drums", "Someone else's words"),
      }) as Promise<Reply>;
    for (const who of [terry, mike]) {
      const role = who === terry ? "the admin" : "a member";
      assert.deepEqual(refusal(await editSetlist(who)), [403, "not-yours"], `${role} can't edit Dana's setlist`);
      assert.deepEqual(refusal(await editSong(who)), [403, "not-yours"], `${role} can't edit Dana's song`);
      assert.deepEqual(refusal(await unshareSetlist(who, set.setlistId)), [403, "not-yours"], `${role} can't unshare Dana's setlist`);
      assert.deepEqual(refusal(await unshareSong(who, song.songId)), [403, "not-yours"], `${role} can't unshare Dana's song`);
    }
    assert.deepEqual(refusal(await unshareSong(lee, song.songId)), [403, "not-a-member"], "someone outside the band can't unshare");
    assert.equal((await unshareSetlist(new Phone(apiOnly.base), set.setlistId)).status, 401, "nor can a signed-out phone");
    assert.deepEqual(await library(dana, bandId), before, "every refused call left the library as it was");
    const own = await editSetlist(dana);
    assert.deepEqual([own.status, own.body.name, own.body.rev], [200, "Warmup", 2], `the sharer still edits her own setlist (${js(own.body)})`);
    assert.deepEqual(
      [(await unshareSetlist(dana, set.setlistId)).status, (await unshareSong(dana, song.songId)).status],
      [200, 200],
      "and removes her own setlist and song",
    );
  });

  let gig: { held: StoredGigPack; gigId: string; songIds: string[]; kept: string[] } | null = null;
  await check("unshared setlist is gone for the band", async () => {
    const intro = await shareSong(dana, bandId, chart("Intro Vamp", "Dana Drums", "Count it in"));
    const shared = await shareSong(dana, bandId, chart("Shared Groove", "Dana Drums", "Both sets play this"));
    const terrys = await shareSong(terry, bandId, chart("Chain Breaker", "Terry Bass", "Break every chain"));
    const friday = await shareSetlist(dana, bandId, "Friday set", [intro.songId, shared.songId, terrys.songId]);
    await shareSetlist(dana, bandId, "Sunday set", [shared.songId]); // Shared Groove is used here too, so it stays
    const plan = await terry.call("/api/bands/gig/plan", {
      bandId,
      setlistId: friday.setlistId,
      name: "Friday at the Elks",
      date: todayPlus(14),
      lineup: [mike.userId],
      leader: mike.userId,
    });
    assert.equal(plan.status, 200, `Terry plans a gig from Dana's setlist (${js(plan.body)})`);
    const gigId = (plan.body as { gig: { gigId: string } }).gig.gigId;
    const pack = await mike.call("/api/bands/gig/pack", { bandId, gigId });
    assert.equal(pack.status, 200, `Mike downloads the pack (${js(pack.body)})`);
    const held = pack.body as unknown as StoredGigPack;
    assert.equal(held.songs.length, 3, "the pack holds all three charts");

    const ok = await unshareSetlist(dana, friday.setlistId);
    assert.equal(ok.status, 200, `Dana unshares Friday set (${js(ok.body)})`);
    for (const who of [terry, mike, dana]) {
      const lib = await library(who, bandId);
      assert.deepEqual(
        lib.setlists.map((item) => item.name),
        ["Sunday set"],
        `Friday set is gone for ${who.name}`,
      );
      assert.deepEqual(
        lib.songs.map((item) => item.songId).sort(),
        [shared.songId, terrys.songId].sort(),
        `${who.name} keeps the song Sunday set uses and Terry's song, not Dana's only-here song`,
      );
    }
    assert.deepEqual(
      refusal(
        (await dana.call("/api/bands/library/edit-setlist", {
          bandId,
          setlistId: friday.setlistId,
          base: 1,
          name: "Back",
          songIds: [],
          tags: [],
        })) as Reply,
      ),
      [404, "not-found"],
      "an edit after the unshare finds nothing",
    );
    const view = (
      (await mike.call("/api/bands/gig/list", { bandId })).body as { gigs: { gig: { gigId: string }; songIds: string[]; packRev: number }[] }
    ).gigs.find((item) => item.gig.gigId === gigId)!;
    assert.equal(view.packRev, held.packRev, "the unshare does not raise the pack rev");
    gig = { held, gigId, songIds: view.songIds, kept: [intro.songId, shared.songId, terrys.songId] };
  });

  await check("a second unshare is ok, and SQL text or a long id changes nothing", async () => {
    const song = await shareSong(dana, bandId, chart("Encore", "Dana Drums", "One more time"));
    const set = await shareSetlist(dana, bandId, "Encore set", [song.songId]);
    const before = await library(terry, bandId);
    for (const id of ["x' OR '1'='1", `"); DELETE FROM band_songs; --`, "%' OR 1=1 --"]) {
      assert.equal((await unshareSetlist(dana, id)).status, 200, `unshare-setlist ${js(id)} answers ok`);
      assert.equal((await unshareSong(dana, id)).status, 200, `unshare-song ${js(id)} answers ok`);
    }
    assert.deepEqual(await library(terry, bandId), before, "and changed nothing");
    assert.deepEqual(refusal(await unshareSetlist(dana, "s".repeat(65))), [400, "bad-request"], "an id over 64 characters is refused");
    assert.deepEqual(refusal(await unshareSong(dana, 7)), [400, "bad-request"], "and so is an id that isn't text");
    for (const round of [1, 2]) assert.equal((await unshareSetlist(dana, set.setlistId)).status, 200, `unshare-setlist answers ok, call ${round}`);
    for (const round of [1, 2]) assert.equal((await unshareSong(dana, song.songId)).status, 200, `unshare-song answers ok, call ${round}`);
    const after = await library(terry, bandId);
    assert.ok(
      !after.setlists.some((item) => item.setlistId === set.setlistId) && !after.songs.some((item) => item.songId === song.songId),
      "both are gone",
    );
  });

  await check("an unshare takes the chart's hidden duplicates too", async () => {
    /** Dana shares a title twice with different chords, then edits the second to match, so the band sees one row. */
    const twice = async (title: string) => {
      const first = await shareSong(dana, bandId, chorded(title, "G       C"));
      const second = await shareSong(dana, bandId, chorded(title, "D       A"));
      assert.notEqual(first.songId, second.songId, `${title} is two band songs while the chords differ`);
      const edited = await dana.call("/api/bands/library/edit-song", {
        bandId,
        songId: second.songId,
        base: second.rev,
        song: chorded(title, "G       C"),
      });
      assert.equal(edited.status, 200, `Dana edits the second ${title} to match the first (${js(edited.body)})`);
      return { first: first.songId, second: second.songId };
    };
    const rowsOf = async (title: string) =>
      (await library(terry, bandId)).songs.filter((item) => item.song.title === title).map((item) => item.songId);

    const bus = await twice("Night Bus");
    assert.deepEqual(await rowsOf("Night Bus"), [bus.first], "Terry's library shows Night Bus once");
    assert.equal((await unshareSong(dana, bus.first)).status, 200, "Dana unshares the Night Bus she sees");
    assert.deepEqual(await rowsOf("Night Bus"), [], "Night Bus is gone, with no hidden duplicate in its place");

    const burn = await twice("Slow Burn");
    const only = await shareSetlist(dana, bandId, "Slow set", [burn.first]);
    assert.equal((await unshareSetlist(dana, only.setlistId)).status, 200, "Dana unshares Slow set");
    assert.deepEqual(await rowsOf("Slow Burn"), [], "Slow Burn leaves with the setlist, hidden duplicate and all");

    const shift = await twice("Late Shift");
    const early = await shareSetlist(dana, bandId, "Early set", [shift.first]);
    const late = await shareSetlist(dana, bandId, "Late set", [shift.second]);
    assert.equal((await unshareSetlist(dana, early.setlistId)).status, 200, "Dana unshares Early set");
    assert.deepEqual(await rowsOf("Late Shift"), [shift.first], "Late Shift stays as it was, since Late set plays it by its hidden id");
    const lateNow = (await library(terry, bandId)).setlists.find((item) => item.setlistId === late.setlistId);
    assert.deepEqual(lateNow?.songIds, [shift.first], "and Late set still lists it");
  });

  await check("a pack downloaded with no order keeps a held chart of the gig's order", async () => {
    const intro = await shareSong(dana, bandId, chart("Count Off", "Dana Drums", "One two three four"));
    const groove = await shareSong(dana, bandId, chart("Pocket Groove", "Dana Drums", "Sit in the pocket"));
    const saturday = await shareSetlist(dana, bandId, "Saturday set", [intro.songId, groove.songId]);
    const plan = await terry.call("/api/bands/gig/plan", {
      bandId,
      setlistId: saturday.setlistId,
      name: "Saturday at the Elks",
      date: todayPlus(13),
      lineup: [mike.userId],
      leader: mike.userId,
    });
    assert.equal(plan.status, 200, `Terry plans a gig from Saturday set (${js(plan.body)})`);
    const gigId = (plan.body as { gig: { gigId: string } }).gig.gigId;
    const phone = await packPhone(mike);
    await phone.downloadPack(mike.userId, bandId, gigId);
    const held = await phone.getFromPhone("gigPacks", packKey(bandId, gigId));
    assert.deepEqual(
      held?.songs.map((item) => item.songId),
      [intro.songId, groove.songId],
      "Mike's phone holds both charts",
    );

    assert.equal((await unshareSong(dana, intro.songId)).status, 200, "Dana unshares Count Off");
    const lineup = await terry.call("/api/bands/gig/lineup", { bandId, gigId, lineup: [mike.userId, dana.userId] });
    assert.equal(lineup.status, 200, `Terry adds Dana to the lineup (${js(lineup.body)})`);
    const view = ((await mike.call("/api/bands/gig/list", { bandId })).body as { gigs: { gig: { gigId: string }; packRev: number }[] }).gigs.find(
      (item) => item.gig.gigId === gigId,
    )!;
    assert.ok(view.packRev > held!.packRev, `the lineup change raises the pack rev (${held!.packRev} to ${view.packRev})`);

    await phone.downloadPack(mike.userId, bandId, gigId);
    const kept = await phone.getFromPhone("gigPacks", packKey(bandId, gigId));
    assert.equal(kept?.packRev, view.packRev, "Get ready stores the new pack rev");
    assert.deepEqual(
      kept?.songs.map((item) => item.songId),
      [intro.songId, groove.songId],
      "Count Off stays on Mike's phone until the gig ends",
    );
  });

  await check("a gig planned by a hidden duplicate's id keeps its chart and pack rev through the unshare", async () => {
    const first = await shareSong(dana, bandId, chorded("Last Train", "G       C"));
    const second = await shareSong(dana, bandId, chorded("Last Train", "D       A"));
    const set = await shareSetlist(dana, bandId, "Station set", [second.songId]);
    const plan = await terry.call("/api/bands/gig/plan", {
      bandId,
      setlistId: set.setlistId,
      name: "Station bar",
      date: todayPlus(12),
      lineup: [mike.userId],
      leader: mike.userId,
    });
    assert.equal(plan.status, 200, `Terry plans a gig from Station set (${js(plan.body)})`);
    const gigId = (plan.body as { gig: { gigId: string } }).gig.gigId;
    const phone = await packPhone(mike);
    await phone.downloadPack(mike.userId, bandId, gigId);
    assert.deepEqual((await phone.getFromPhone("gigPacks", packKey(bandId, gigId)))?.songs.map((item) => item.songId), [second.songId], "Mike holds the second Last Train");

    const edited = await dana.call("/api/bands/library/edit-song", { bandId, songId: second.songId, base: second.rev, song: chorded("Last Train", "G       C") });
    assert.equal(edited.status, 200, `Dana edits the second Last Train to match the first (${js(edited.body)})`);
    await phone.downloadPack(mike.userId, bandId, gigId);
    const held = await phone.getFromPhone("gigPacks", packKey(bandId, gigId));
    assert.deepEqual(held?.songs.map((item) => item.songId), [first.songId], "Mike's phone now holds the one Last Train the band sees");

    assert.equal((await unshareSong(dana, first.songId)).status, 200, "Dana unshares Last Train");
    const view = ((await mike.call("/api/bands/gig/list", { bandId })).body as { gigs: { gig: { gigId: string }; packRev: number }[] }).gigs.find(
      (item) => item.gig.gigId === gigId,
    )!;
    assert.equal(view.packRev, held!.packRev, `the unshare does not raise the pack rev (${held!.packRev} to ${view.packRev})`);
    await phone.downloadPack(mike.userId, bandId, gigId);
    const kept = await phone.getFromPhone("gigPacks", packKey(bandId, gigId));
    assert.deepEqual(
      [kept?.packRev, kept?.songs.map((item) => item.songId)],
      [held!.packRev, [first.songId]],
      "Last Train stays on Mike's phone until the gig ends",
    );

    assert.equal((await terry.call("/api/bands/gig/end", { bandId, gigId })).status, 200, "Terry the admin ends the planned gig");
    await phone.downloadPack(mike.userId, bandId, gigId);
    assert.deepEqual((await phone.getFromPhone("gigPacks", packKey(bandId, gigId)))?.songs, [], "after the end Last Train leaves the phone");
  });

  await check("a settle with no signal, a 5xx or a signed-out session keeps the held pack", async () => {
    const intro = await shareSong(dana, bandId, chart("Doors Open", "Dana Drums", "Lights down low"));
    const groove = await shareSong(dana, bandId, chart("Last Call", "Dana Drums", "One more round"));
    const set = await shareSetlist(dana, bandId, "Closing set", [intro.songId, groove.songId]);
    const plan = await terry.call("/api/bands/gig/plan", {
      bandId,
      setlistId: set.setlistId,
      name: "Closing night",
      date: todayPlus(9),
      lineup: [mike.userId],
      leader: mike.userId,
    });
    assert.equal(plan.status, 200, `Terry plans a gig with Mike on the lineup (${js(plan.body)})`);
    const gigId = (plan.body as { gig: { gigId: string } }).gig.gigId;
    const phone = await packPhone(mike);
    await phone.downloadPack(mike.userId, bandId, gigId);
    const held = await phone.getFromPhone("gigPacks", packKey(bandId, gigId));
    assert.deepEqual(held?.songs.map((item) => item.songId), [intro.songId, groove.songId], "Mike's phone holds both charts");
    assert.equal((await unshareSong(dana, intro.songId)).status, 200, "Dana unshares Doors Open");
    assert.equal((await terry.call("/api/bands/gig/end", { bandId, gigId })).status, 200, "Terry ends the gig");

    const replies: [string, () => Promise<Reply>][] = [
      ["no signal", () => Promise.reject(new TypeError("Failed to fetch"))],
      ["a 503 with no body", async () => ({ status: 503, body: {} })],
      ["a 500 refusal", async () => ({ status: 500, body: { error: "server-error" } })],
      ["a signed-out session", async () => ({ status: 401, body: { error: "signed-out" } })],
    ];
    const call = (globalThis as { __packCall?: unknown }).__packCall;
    try {
      for (const [what, reply] of replies) {
        (globalThis as { __packCall?: unknown }).__packCall = reply;
        await phone.settleEndedPacks(mike.userId, bandId, [gigId]);
        assert.deepEqual(await phone.getFromPhone("gigPacks", packKey(bandId, gigId)), held, `with ${what} the held pack stays as it was`);
      }
    } finally {
      (globalThis as { __packCall?: unknown }).__packCall = call;
    }
    await phone.settleEndedPacks(mike.userId, bandId, [gigId]);
    const settled = await phone.getFromPhone("gigPacks", packKey(bandId, gigId));
    assert.deepEqual(
      [settled?.gig.status, settled?.songs.map((item) => item.songId)],
      ["ended", [groove.songId]],
      "with the signal back the settle takes the ended pack, without Doors Open",
    );
  });

  await check("500 seeds: held chart stays until the gig ends", async () => {
    const packToKeep = await keepFn();
    const runs = fuzzKeep(packToKeep, 600);
    assert.ok(runs >= 500, `${runs} pack pairs`);

    assert.ok(gig, "the gig from the unshare case");
    const { held, gigId, songIds, kept } = gig;
    const fresh = (await mike.call("/api/bands/gig/pack", { bandId, gigId })).body as unknown as StoredGigPack;
    assert.deepEqual(
      fresh.songs.map((item) => item.songId),
      [kept[1], kept[2]],
      "the server's pack now leaves out Intro Vamp, which left the band",
    );
    const keptPack = packToKeep(held, fresh, songIds);
    assert.deepEqual(
      keptPack.songs.map((item) => item.songId),
      kept,
      "the phone keeps every held chart of the gig's order",
    );
    assert.deepEqual(
      packToKeep(held, fresh, null).songs.map((item) => item.songId),
      kept,
      "and so it does with no order, since the pack rev did not move",
    );
    assert.equal((await terry.call("/api/bands/gig/end", { bandId, gigId })).status, 200, "Terry the admin ends the planned gig");
    const ended = (await mike.call("/api/bands/gig/pack", { bandId, gigId })).body as unknown as StoredGigPack;
    assert.equal(ended.gig.status, "ended", "the pack after the end says so");
    assert.deepEqual(
      packToKeep(keptPack, ended, songIds).songs.map((item) => item.songId),
      [kept[1], kept[2]],
      "after the end the unshared chart is deleted",
    );
  });
} finally {
  await apiOnly.worker.dispose();
}

/** A seeded generator: Math.imul keeps the arithmetic in 32 bits, so a seed replays the same packs. */
function rng(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5;
    state ^= state + Math.imul(state ^ (state >>> 7), 0x297a2d39);
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
}

/** Runs `count` seeded held/fresh pairs through `packToKeep` and checks the rule on each. Throws naming the first failing seed. */
function fuzzKeep(packToKeep: PackToKeep, count: number): number {
  const ids = Array.from({ length: 8 }, (_, index) => `song_${index}`);
  const statuses = ["planned", "live", "ended"] as const;
  for (let seedNo = 1; seedNo <= count; seedNo += 1) {
    const next = rng(seedNo);
    const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)];
    const subset = () => ids.filter(() => next() < 0.6).sort(() => next() - 0.5);
    const pack = (songIds: string[], tag: string, packRev: number, status: (typeof statuses)[number]): StoredGigPack => ({
      gig: {
        gigId: "gig_1",
        bandId: "band_1",
        setlistId: "set_1",
        name: "Gig",
        date: "2026-12-31",
        lineup: ["u"],
        leader: "u",
        backup: null,
        route: "auto",
        status,
      },
      songs: songIds.map((songId) => ({ songId, song: { chordpro: `{title: ${tag} ${songId}}` }, bandTiming: null })),
      scrollWithLeader: false,
      secret: tag,
      packRev,
      expiresAt: null,
    });
    const heldRev = 1 + Math.floor(next() * 3);
    const held = pack(subset(), "held", heldRev, pick(["planned", "live"] as const));
    const order = subset();
    const freshRev = heldRev + pick([-1, 0, 0, 1]);
    const fresh = pack(
      order.filter(() => next() < 0.6),
      "fresh",
      freshRev,
      pick(statuses),
    );
    const before = js({ held, fresh, order });
    const out = packToKeep(held, fresh, order);
    const fail = (why: string) =>
      new Error(
        `seed ${seedNo}: ${why} (held ${js(held.songs.map((s) => s.songId))} rev ${heldRev}, fresh ${js(fresh.songs.map((s) => s.songId))} rev ${freshRev} ${fresh.gig.status}, order ${js(order)}, kept ${js(out.songs.map((s) => s.songId))})`,
      );
    if (js({ held, fresh, order }) !== before) throw fail("packToKeep changed its inputs");
    const outIds = out.songs.map((item) => item.songId);
    if (new Set(outIds).size !== outIds.length) throw fail("a song twice");
    const chartOf = (p: StoredGigPack, id: string) => js(p.songs.find((item) => item.songId === id)?.song);
    if (freshRev < heldRev) {
      if (js(out) !== js(held)) throw fail("an older pack replaced a newer one");
      continue;
    }
    if (out.packRev !== fresh.packRev || out.secret !== fresh.secret || js(out.gig) !== js(fresh.gig))
      throw fail("the new pack's plan, rev or secret was not kept");
    for (const item of fresh.songs) if (chartOf(out, item.songId) !== js(item.song)) throw fail(`fresh chart ${item.songId} missing or stale`);
    if (fresh.gig.status === "ended") {
      if (js(outIds) !== js(fresh.songs.map((item) => item.songId))) throw fail("after the end, a chart the server no longer has was kept");
      continue;
    }
    for (const item of held.songs) {
      if (!order.includes(item.songId) || fresh.songs.some((s) => s.songId === item.songId)) continue;
      if (chartOf(out, item.songId) !== js(item.song)) throw fail(`held chart ${item.songId} of the gig's order was removed`);
    }
    for (const id of outIds) if (!order.includes(id)) throw fail(`${id} is not in the gig's order`);
    const positions = outIds.map((id) => order.indexOf(id));
    if (positions.some((at, index) => index > 0 && at < positions[index - 1])) throw fail("songs out of the gig's order");
  }
  return count;
}

let apiBase = "";
const site = await openSite(root, "check-share-revoke", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const browserApi = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = browserApi.base;
try {
  const app = await appPage(site);
  await check("member key changes no other copy", async () => {
    const terry = await passwordPlayer(browserApi.base, origin, "Terry Bass", "terrybass2");
    const dana = await passwordPlayer(browserApi.base, origin, "Dana Drums", "danadrums2");
    const { bandId, code } = await band(terry, "Porch Band", [dana]);
    const song = await shareSong(terry, bandId, chart("Chain Breaker", "Terry Bass", "Break every chain tonight"));
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
    await app.signUp("Mike Keys");
    const joined = await site.evaluate<number>(
      `fetch("/api/bands/join", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ code }))} }).then((r) => r.status)`,
    );
    assert.equal(joined, 200, "Mike joins Porch Band on his phone");
    const owner = await library(terry, bandId);
    const second = await library(dana, bandId);
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}?s=songs`)}`);
    await app.until(
      `[...document.querySelectorAll(".band-library-songs li .band-library-name")].some((n) => n.textContent.trim() === "Chain Breaker")`,
      "Chain Breaker in the band's Songs",
      15000,
    );
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}/song/${song.songId}`)}`);
    const keyName = `document.querySelector(".key-readout .key-name")?.textContent.trim() ?? ""`;
    await app.until(`!!document.querySelector(".key-readout")`, "the band song's key", 15000);
    const was = await site.evaluate<string>(keyName);
    await site.evaluate(
      `window.__writes = []; { const plain = window.fetch; window.fetch = (input, init) => { const url = String(input?.url ?? input); if (/\\/api\\/bands\\/library\\/./.test(url)) window.__writes.push(url); return plain(input, init); }; }`,
    );
    for (const tap of [1, 2])
      assert.ok(
        await site.evaluate<boolean>(`(() => { const up = document.querySelector("[aria-label='Transpose up']"); up?.click(); return !!up; })()`),
        `Transpose up to tap, tap ${tap}`,
      );
    await app.until(`(${keyName}) !== ${js(was)}`, "Mike's own key");
    const now = await site.evaluate<string>(keyName);
    assert.notEqual(now, was, `Mike's phone shows his key (${was} to ${now})`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.deepEqual(await site.evaluate<string[]>(`window.__writes`), [], "his key sends no band library write");
    assert.deepEqual(await library(terry, bandId), owner, "Terry's chart, rev and all, is unchanged");
    assert.deepEqual(await library(dana, bandId), second, "and so is Dana's copy");
    assert.deepEqual(await app.errors(), [], "no page errors");
  });

  const packOnPhone = (key: string) => `(async () => {
      if (!(await indexedDB.databases()).some((db) => db.name === "mls-phone")) return null;
      const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      try {
        if (!db.objectStoreNames.contains("gigPacks")) return null;
        return await new Promise((done, fail) => { const r = db.transaction("gigPacks").objectStore("gigPacks").get(${js(key)}); r.onsuccess = () => done(r.result ?? null); r.onerror = () => fail(r.error); });
      } finally { db.close(); }
    })()`;
  const packShows = (key: string, status: string, songIds: string[]) =>
    `${packOnPhone(key)}.then((pack) => pack?.gig.status === ${js(status)} && JSON.stringify(pack.songs.map((item) => item.songId)) === ${js(js(songIds))})`;

  await check("once the gig ends the band page drops the unshared chart from the phone", async () => {
    const me = await site.evaluate<{ account?: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`);
    assert.ok(me.account?.userId, "Mike is signed in on this phone from the case above");
    const mikeId = me.account!.userId;
    const terry = await passwordPlayer(browserApi.base, origin, "Terry Bass", "terrybass3");
    const dana = await passwordPlayer(browserApi.base, origin, "Dana Drums", "danadrums3");
    const { bandId, code } = await band(dana, "Late Band", [terry]);
    assert.equal((await dana.call("/api/bands/make-admin", { bandId, userId: terry.userId })).status, 200, "Dana makes Terry an admin");
    const joined = await site.evaluate<number>(
      `fetch("/api/bands/join", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ code }))} }).then((r) => r.status)`,
    );
    assert.equal(joined, 200, "Mike joins Late Band on his phone");
    const intro = await shareSong(dana, bandId, chart("Count Off", "Dana Drums", "One two three four"));
    const groove = await shareSong(dana, bandId, chart("Pocket Groove", "Dana Drums", "Sit in the pocket"));
    const set = await shareSetlist(dana, bandId, "Sunday set", [intro.songId, groove.songId]);
    const plan = await terry.call("/api/bands/gig/plan", {
      bandId,
      setlistId: set.setlistId,
      name: "Sunday brunch",
      date: todayPlus(10),
      lineup: [mikeId],
      leader: mikeId,
    });
    assert.equal(plan.status, 200, `Terry plans a gig with Mike on the lineup (${js(plan.body)})`);
    const gigId = (plan.body as { gig: { gigId: string } }).gig.gigId;

    await site.evaluate(`location.hash = ${js(`#/band/${bandId}`)}`);
    await app.until(packShows(packKey(bandId, gigId), "planned", [intro.songId, groove.songId]), "the band page downloading both charts to the phone", 15000);
    assert.equal((await dana.call("/api/bands/library/unshare-song", { bandId, songId: intro.songId })).status, 200, "Dana unshares Count Off");
    await site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.ok(
      await site.evaluate<boolean>(packShows(packKey(bandId, gigId), "planned", [intro.songId, groove.songId])),
      "before the end Count Off stays on the phone",
    );

    assert.equal((await terry.call("/api/bands/gig/end", { bandId, gigId })).status, 200, "Terry ends the gig");
    await site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await app.until(packShows(packKey(bandId, gigId), "ended", [groove.songId]), "the phone's pack to say ended and hold only Pocket Groove", 15000);
    assert.deepEqual(await app.errors(), [], "no page errors");
  });

  await check("taken off the lineup, the phone's pack leaves once the gig ends", async () => {
    const me = await site.evaluate<{ account?: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`);
    assert.ok(me.account?.userId, "Mike is signed in on this phone from the cases above");
    const mikeId = me.account!.userId;
    const terry = await passwordPlayer(browserApi.base, origin, "Terry Bass", "terrybass4");
    const dana = await passwordPlayer(browserApi.base, origin, "Dana Drums", "danadrums4");
    const { bandId, code } = await band(dana, "Night Band", [terry]);
    assert.equal((await dana.call("/api/bands/make-admin", { bandId, userId: terry.userId })).status, 200, "Dana makes Terry an admin");
    const joined = await site.evaluate<number>(
      `fetch("/api/bands/join", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ code }))} }).then((r) => r.status)`,
    );
    assert.equal(joined, 200, "Mike joins Night Band on his phone");
    const intro = await shareSong(dana, bandId, chart("Count In", "Dana Drums", "Five six seven eight"));
    const groove = await shareSong(dana, bandId, chart("Back Beat", "Dana Drums", "Lay it on two and four"));
    const set = await shareSetlist(dana, bandId, "Late set", [intro.songId, groove.songId]);
    const plan = await terry.call("/api/bands/gig/plan", {
      bandId,
      setlistId: set.setlistId,
      name: "Late show",
      date: todayPlus(11),
      lineup: [terry.userId, mikeId],
      leader: terry.userId,
    });
    assert.equal(plan.status, 200, `Terry plans a gig with Mike on the lineup (${js(plan.body)})`);
    const gigId = (plan.body as { gig: { gigId: string } }).gig.gigId;

    await site.evaluate(`location.hash = ${js(`#/band/${bandId}`)}`);
    await app.until(packShows(packKey(bandId, gigId), "planned", [intro.songId, groove.songId]), "the band page downloading both charts to the phone", 15000);
    assert.equal((await dana.call("/api/bands/library/unshare-song", { bandId, songId: intro.songId })).status, 200, "Dana unshares Count In");
    const lineup = await terry.call("/api/bands/gig/lineup", { bandId, gigId, lineup: [terry.userId] });
    assert.equal(lineup.status, 200, `Terry takes Mike off the lineup (${js(lineup.body)})`);
    assert.equal((await terry.call("/api/bands/gig/end", { bandId, gigId })).status, 200, "Terry ends the gig");
    assert.equal(
      await site.evaluate<number>(
        `fetch("/api/bands/gig/pack", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ bandId, gigId }))} }).then((r) => r.status)`,
      ),
      403,
      "the server now refuses Mike the pack",
    );
    assert.ok(
      await site.evaluate<boolean>(packShows(packKey(bandId, gigId), "planned", [intro.songId, groove.songId])),
      "until the band page looks again, the phone still holds Count In",
    );
    await site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await app.until(`${packOnPhone(packKey(bandId, gigId))}.then((pack) => pack === null)`, "the refused pack, Count In and all, to leave the phone", 15000);
    assert.deepEqual(await app.errors(), [], "no page errors");
  });
} finally {
  await site.close();
  await browserApi.worker.dispose();
}

console.log(failed ? `check:share-revoke: ${failed} failed` : "check:share-revoke passed");
process.exit(failed ? 1 : 0);
