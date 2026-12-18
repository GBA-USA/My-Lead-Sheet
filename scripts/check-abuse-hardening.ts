/**
 * check:abuse-hardening (docs/cooks/abuse-hardening.md, EC-249). Five guards, each a named case:
 * - "made-up room": a socket or chat call to a room with no band meta, no DM pair, not the caller's own room and not a
 *   live Test with a bandmate room is refused `no-room` 404. The caller's band, DM, own room and a live `sync-<codeId>`
 *   room still open. A bad session still hears `signed-out` 401 first.
 * - "slow down": 30 chat messages a minute per user per room, and 20 friend requests an hour per user, held in the
 *   Directory. Over it is `slow-down` 429 with `waitMs`. Another user, or the same user in another room, is not slowed.
 * - "invisible": chat text, setlist names and song titles lose zero-width characters and bidi controls on the server
 *   (never a U+200D that holds an emoji together); a message left empty is `bad-request`. A seeded loop of 500 random
 *   strings runs through the Worker's one clean helper (`dropHidden` in worker/refused.ts).
 * - "same gig id": a phone keeps gig packs under band id plus gig id, so two bands with one gig id each keep their own
 *   pack. A pack under the old gig-id-only key is read once and written under the new key; the old row is not deleted.
 * - "chart owner": the band song page (`useBandPlay`, src/band-setlist-view.tsx) shows a cached band chart only when the
 *   phone's band data is the signed-in account's.
 *
 * Part 1 runs a real Worker under Miniflare. Part 2 runs the phone's real src/gig-pack.ts, src/phone-db.ts and
 * `useBandPlay` in headless Chrome on the app's own origin, with real IndexedDB and localStorage, and `api` answered here.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { request as httpRequest } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import { TEST_ORIGIN, startApi } from "./api-session.ts";
import { PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite } from "./chrome.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const seed = JSON.parse(readFileSync(join(root, "data", "library.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
const content = (song: SongContent & { id: number }, title = song.title): SongContent => {
  const copy: Partial<typeof song> = { ...song, title };
  delete copy.id;
  return copy as SongContent;
};
const titleOf = (song: { title?: string; chordpro?: string } | undefined) => song?.title ?? /\{(?:title|t):\s*([^}]*?)\s*\}/.exec(song?.chordpro ?? "")?.[1];

type Player = Awaited<ReturnType<typeof passwordPlayer>>;

/** A socket upgrade to `/api/rooms/<room>` as the phone sends it: 101 when the room lets it in, else the refusal's status and word. */
function upgrade(base: string, room: string, cookie: string): Promise<{ status: number; error?: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(new URL(`/api/rooms/${room}`, base), {
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
        "Sec-WebSocket-Version": "13",
        Origin: TEST_ORIGIN,
        ...(cookie ? { Cookie: cookie } : {}),
      },
    });
    req.on("upgrade", (_res, socket) => {
      socket.destroy();
      resolve({ status: 101 });
    });
    req.on("response", (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => {
        let error: string | undefined;
        try {
          error = (JSON.parse(text) as { error?: string }).error;
        } catch {
          error = text;
        }
        resolve({ status: res.statusCode ?? 0, error });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

const madeUpId = (kind: "band" | "dm") => `${kind}_${randomBytes(16).toString("base64url")}`;

/** The clean rule worked out code point by code point, as check:display-name-clean does, with no trim or space collapse. */
const BIDI = ["\u202A", "\u202B", "\u202C", "\u202D", "\u202E", "\u2066", "\u2067", "\u2068", "\u2069", "\u200E", "\u200F", "\u061C"];
const ZERO_WIDTH = ["\u200B", "\u200C", "\u2060", "\uFEFF"];
const HIDDEN = new Set([...BIDI, ...ZERO_WIDTH]);
const ZWJ = "\u200D";
const PICT = /^\p{Extended_Pictographic}$/u;
const MODIFIER = /^(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])$/u;
function joinsEmoji(chars: string[], at: number) {
  let before = at - 1;
  if (before >= 0 && MODIFIER.test(chars[before])) before -= 1;
  return before >= 0 && PICT.test(chars[before]) && at + 1 < chars.length && PICT.test(chars[at + 1]);
}
function expected(text: string) {
  const chars = [...text].filter((ch) => !HIDDEN.has(ch));
  return chars.filter((ch, at) => ch !== ZWJ || joinsEmoji(chars, at)).join("");
}
function mulberry32(start: number) {
  let a = start >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hex = (text: string) => [...text].map((ch) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`).join(" ");

// Part 1: a real Worker.
{
  const api = await startApi({ PASSWORD_PEPPER });
  const base = api.base;
  try {
    const terry = await passwordPlayer(base, TEST_ORIGIN, "Terry Bass", "abuseterry");
    const sam = await passwordPlayer(base, TEST_ORIGIN, "Sam Drums", "abusesam");
    const dana = await passwordPlayer(base, TEST_ORIGIN, "Dana Keys", "abusedana");
    const lee = await passwordPlayer(base, TEST_ORIGIN, "Lee Sax", "abuselee");

    const made = await terry.call("/api/bands/create", { name: "Abuse Band" });
    assert.equal(made.status, 200, `Terry makes a band (${js(made.body)})`);
    const bandId = made.body.bandId as string;
    const invite = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
    assert.equal((await sam.call("/api/bands/join", { code: invite })).status, 200, "Sam joins the band");
    assert.equal((await terry.call("/api/friends/request", { handle: "abusedana" })).status, 200, "Terry asks Dana");
    assert.equal((await dana.call("/api/friends/accept", { userId: terry.userId })).status, 200, "Dana accepts");
    const dm = await terry.call("/api/chat/dm", { userId: dana.userId });
    assert.equal(dm.status, 200, `Terry opens a DM with Dana (${js(dm.body)})`);
    const dmId = dm.body.roomId as string;

    await check("made-up room: a socket or chat call to a room nobody made is no-room 404; band, DM, own and live sync rooms open", async () => {
      for (const room of ["made-up-room", "band-a", "copy-room", `sync-${randomBytes(12).toString("base64url")}`]) {
        assert.deepEqual(await upgrade(base, room, terry.cookie), { status: 404, error: "no-room" }, `a socket to ${room} is no-room`);
        const peek = await terry.call(`/api/rooms/${room}`);
        assert.deepEqual([peek.status, peek.body.error], [404, "no-room"], `a GET of ${room} is no-room`);
      }
      assert.deepEqual(await upgrade(base, "made-up-room", ""), { status: 401, error: "signed-out" }, "no session is still signed-out first");
      assert.deepEqual(await upgrade(base, "made-up-room", `${terry.cookie}x`), { status: 401, error: "signed-out" }, "a bad session is still signed-out first");

      const dmChat = await terry.call("/api/chat/send", { roomId: madeUpId("dm"), msgId: "madeup0001", text: "hi" });
      assert.deepEqual([dmChat.status, dmChat.body.error], [404, "no-room"], "chat to a dm_ id nobody made is no-room");
      const dmOpen = await terry.call("/api/chat/open", { roomId: madeUpId("dm") });
      assert.deepEqual([dmOpen.status, dmOpen.body.error], [404, "no-room"], "opening a dm_ id nobody made is no-room");
      const bandChat = await terry.call("/api/chat/send", { roomId: madeUpId("band"), msgId: "madeup0002", text: "hi" });
      assert.deepEqual([bandChat.status, bandChat.body.error], [404, "no-band"], "chat to a band_ id nobody made keeps no-band 404");

      assert.equal((await upgrade(base, bandId, terry.cookie)).status, 101, "Terry's socket enters his band");
      assert.equal((await upgrade(base, bandId, sam.cookie)).status, 101, "Sam's socket enters the band he joined");
      assert.deepEqual(await upgrade(base, bandId, lee.cookie), { status: 403, error: "not-a-member" }, "someone outside the band is still not-a-member");
      assert.equal((await upgrade(base, dmId, dana.cookie)).status, 101, "Dana's socket enters her DM with Terry");
      const own = await terry.call("/api/backup", { since: 0, changes: [] });
      assert.equal(own.status, 200, `Terry's own room still syncs his backup (${js(own.body)})`);

      const code = await terry.call("/api/codes", { kind: "sync-check" });
      assert.equal(code.status, 200, `Terry shows a Test with a bandmate code (${js(code.body)})`);
      const scanned = await sam.call("/api/codes/sync-check", { code: code.body.code });
      assert.equal(scanned.status, 200, `Sam scans it (${js(scanned.body)})`);
      const syncRoom = scanned.body.room as string;
      assert.match(syncRoom, /^sync-[A-Za-z0-9_-]{16}$/);
      assert.equal((await upgrade(base, syncRoom, sam.cookie)).status, 101, "Sam's socket enters the live sync room");
      assert.equal((await upgrade(base, syncRoom, terry.cookie)).status, 101, "Terry's socket enters the live sync room");
      assert.equal((await terry.call("/api/codes/stop", { code: code.body.code })).status, 200, "Terry stops the code");
      assert.deepEqual(await upgrade(base, syncRoom, sam.cookie), { status: 404, error: "no-room" }, "a stopped code's sync room is no-room");
    });

    await check("slow down: the 31st chat message a minute and the 21st friend request an hour are slow-down 429 with waitMs", async () => {
      for (let i = 1; i <= 30; i += 1) {
        const sent = await terry.call("/api/chat/send", { roomId: bandId, msgId: `pace${String(i).padStart(6, "0")}`, text: `message ${i}` });
        assert.equal(sent.status, 200, `chat message ${i} of 30 goes (${js(sent.body)})`);
      }
      const over = await terry.call("/api/chat/send", { roomId: bandId, msgId: "pace000031", text: "message 31" });
      assert.deepEqual([over.status, over.body.error], [429, "slow-down"], `the 31st message in a minute is slow-down (${js(over.body)})`);
      assert.ok(typeof over.body.waitMs === "number" && over.body.waitMs > 0 && over.body.waitMs <= 60_000, `waitMs is within a minute (${js(over.body.waitMs)})`);
      assert.equal((await sam.call("/api/chat/send", { roomId: bandId, msgId: "samsays001", text: "hi" })).status, 200, "another user is not slowed");
      assert.equal((await terry.call("/api/chat/send", { roomId: dmId, msgId: "dmpace0001", text: "hi" })).status, 200, "Terry in another room is not slowed");

      for (let i = 1; i <= 20; i += 1) {
        const asked = await lee.call("/api/friends/request", { handle: "abusesam" });
        assert.equal(asked.status, 200, `friend request ${i} of 20 goes (${js(asked.body)})`);
      }
      const tooMany = await lee.call("/api/friends/request", { handle: "abusesam" });
      assert.deepEqual([tooMany.status, tooMany.body.error], [429, "slow-down"], `the 21st friend request in an hour is slow-down (${js(tooMany.body)})`);
      assert.ok(typeof tooMany.body.waitMs === "number" && tooMany.body.waitMs > 0 && tooMany.body.waitMs <= 3_600_000, `waitMs is within an hour (${js(tooMany.body.waitMs)})`);
      assert.equal((await sam.call("/api/friends/request", { handle: "abuselee" })).status, 200, "another user's friend request is not slowed");
    });

    await check("invisible: zero-width and bidi characters leave chat, setlist names and song titles; an empty message is bad-request", async () => {
      const ab = await sam.call("/api/chat/send", { roomId: bandId, msgId: "invis00001", text: "a\u200Bb" });
      assert.equal(ab.status, 200, `"a\\u200Bb" is sent (${js(ab.body)})`);
      assert.equal(ab.body.message.text, "ab", "and stored as ab");
      const read = await sam.call("/api/chat/open", { roomId: bandId });
      assert.equal(read.body.messages.find((m: { msgId: string }) => m.msgId === "invis00001")?.text, "ab", "the room holds ab");
      for (const only of ["\u200B", " \u200B\u202E \u2066 ", "\u200D"]) {
        const empty = await sam.call("/api/chat/send", { roomId: bandId, msgId: `empty${only.length}0000`, text: only });
        assert.deepEqual([empty.status, empty.body.error], [400, "bad-request"], `a message of only ${hex(only)} is bad-request`);
      }
      const coder = await sam.call("/api/chat/send", { roomId: bandId, msgId: "invis00002", text: "\u{1F469}\u200D\u{1F4BB} ok\u202E" });
      assert.equal(coder.body.message?.text, "\u{1F469}\u200D\u{1F4BB} ok", "an emoji's joiner stays, the RLO goes");

      const setlist = await sam.call("/api/bands/library/share-setlist", { bandId, name: "\u202EGig\u200B night", songIds: [], tags: [], choice: "public", localId: null });
      assert.equal(setlist.status, 200, `a setlist with an RLO in its name is shared (${js(setlist.body)})`);
      assert.equal(setlist.body.name, "Gig night", "the RLO and zero-width space leave the setlist name");
      const onlyHidden = await sam.call("/api/bands/library/share-setlist", { bandId, name: "\u202E\u200B", songIds: [], tags: [], choice: "public", localId: null });
      assert.deepEqual([onlyHidden.status, onlyHidden.body.error], [400, "bad-name"], "a setlist name of only hidden characters is bad-name");

      const song = await sam.call("/api/bands/library/share-song", { bandId, song: content(seed.songs[0], `Fire\u200B Away\u2066`), choice: "public", localId: null });
      assert.equal(song.status, 200, `a song with hidden characters in its title is shared (${js(song.body).slice(0, 200)})`);
      assert.equal(titleOf(song.body.song), "Fire Away", "the hidden characters leave the song title");

      const bundle = await build({ entryPoints: [join(root, "worker/refused.ts")], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
      const { dropHidden } = (await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`)) as { dropHidden?: (text: string) => string };
      assert.equal(typeof dropHidden, "function", "worker/refused.ts exports the one clean helper, dropHidden");
      const POOL = [...HIDDEN, ZWJ, "a", "Z", " ", "é", "\u{1F469}", "\u{1F4BB}", "\u{1F3B8}", "\uFE0F", "\u{1F3FD}", "\u05D0", "7"];
      for (let s = 1; s <= 500; s += 1) {
        const rand = mulberry32(s);
        const text = Array.from({ length: 1 + Math.floor(rand() * 24) }, () => POOL[Math.floor(rand() * POOL.length)]).join("");
        const got = dropHidden!(text);
        if (got !== expected(text)) throw new Error(`seed ${s}: ${hex(text)} gave ${hex(got)}, want ${hex(expected(text))}`);
      }
    });
  } finally {
    await api.worker.dispose();
  }
}

// Part 2: the phone's real code in headless Chrome.
const LOADERS = { ".woff2": "empty", ".woff": "empty", ".svg": "dataurl", ".png": "dataurl", ".css": "empty" } as const;
const stubApi: Plugin = {
  name: "phone-api",
  setup(on) {
    on.onResolve({ filter: /sign-in-methods(\.ts)?$/ }, (args) => (args.importer.endsWith("gig-pack.ts") ? { path: "api", namespace: "phone-api" } : undefined));
    on.onLoad({ filter: /.*/, namespace: "phone-api" }, () => ({
      loader: "js",
      contents: `export class ApiError extends Error { constructor(reason, status) { super(reason); this.reason = reason; this.status = status; } }
        export const api = async (path, body) => {
          const reply = await window.__answer(path, body);
          if (reply.status !== 200) throw new ApiError(reply.body?.error ?? "offline", reply.status);
          return structuredClone(reply.body);
        };`,
    }));
  },
};
const HARNESS = `
import { createElement, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { downloadPack, packToShow, packsOnPhone } from "./src/gig-pack.ts";
import { allOnPhone, claimPhone, getFromPhone, holdBandSongs, putOnPhone } from "./src/phone-db.ts";
import { useBandPlay } from "./src/band-setlist-view.tsx";
function play(bandId, songId, userId) {
  return new Promise((resolve) => {
    const div = document.createElement("div");
    document.body.append(div);
    const root = createRoot(div);
    function Probe() {
      const seen = useBandPlay({ name: "band-song", bandId, songId }, userId);
      useEffect(() => {
        if (!seen.ready) return;
        resolve({ title: seen.song ? seen.song.title : null });
        setTimeout(() => root.unmount());
      }, [seen.ready, seen.song]);
      return null;
    }
    root.render(createElement(Probe));
  });
}
window.__h = { downloadPack, packToShow, packsOnPhone, allOnPhone, claimPhone, getFromPhone, holdBandSongs, putOnPhone, play };
`;

{
  const bundled = await build({
    stdin: { contents: HARNESS, resolveDir: root, loader: "tsx", sourcefile: "abuse-harness.tsx" },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    plugins: [stubApi],
    nodePaths: [join(root, "node_modules")],
    loader: LOADERS,
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const script = bundled.outputFiles.find((file) => file.path.endsWith(".js"))?.text ?? bundled.outputFiles[0].text;
  const site = await openSite(root, "check-abuse-hardening");
  const { send, evaluate } = site;
  try {
    await send("Page.enable");
    /** The app's own origin with its script held back, then the harness: real IndexedDB and localStorage the app never ran on. */
    const fresh = async () => {
      await send("Emulation.setScriptExecutionDisabled", { value: true });
      const loaded = new Promise((resolve) => setTimeout(resolve, 1500));
      await send("Page.navigate", { url: `${site.origin}/?abuse-hardening` });
      await loaded;
      await send("Emulation.setScriptExecutionDisabled", { value: false });
      await evaluate(`(async () => {
        localStorage.clear();
        await new Promise((done) => { const r = indexedDB.deleteDatabase("mls-phone"); r.onsuccess = r.onerror = r.onblocked = () => done(); });
        document.open(); document.write('<!doctype html><html><body></body></html>'); document.close();
      })()`);
      await send("Runtime.evaluate", { expression: script });
      await evaluate(`window.__packs = {}; window.__answer = async (path, body) => (path === "/api/bands/gig/pack" ? { status: 200, body: window.__packs[body.bandId + "|" + body.gigId] } : { status: 404, body: { error: "not-found" } })`);
    };
    const packOf = (bandId: string, gigId: string, song: SongContent & { id: number }, packRev = 1) => ({
      gig: { gigId, bandId, setlistId: "set", name: `${bandId} gig`, date: "2030-01-01", lineup: ["me"], leader: "me", backup: null, route: "server", status: "planned" },
      songIds: ["s1"],
      songs: [{ songId: "s1", song: content(song), bandTiming: null }],
      scrollWithLeader: false,
      secret: null,
      packRev,
      expiresAt: null,
    });
    const BAND_A = "band_AAAAAAAAAAAAAAAAAAAAAA";
    const BAND_B = "band_BBBBBBBBBBBBBBBBBBBBBB";
    const [songA, songB, songC] = [seed.songs[0], seed.songs[1], seed.songs[2]];

    await check("same gig id: two bands with one gig id each keep their own pack; an old gig-id-only pack is moved once", async () => {
      await fresh();
      const gig = "gig_SAMESAMESAMESAMESAMESA";
      await evaluate(`window.__packs = ${js({ [`${BAND_A}|${gig}`]: packOf(BAND_A, gig, songA), [`${BAND_B}|${gig}`]: packOf(BAND_B, gig, songB) })}`);
      await evaluate(`window.__h.downloadPack("me", ${js(BAND_A)}, ${js(gig)})`);
      await evaluate(`window.__h.downloadPack("me", ${js(BAND_B)}, ${js(gig)})`);
      const shown = await evaluate<(string | null)[]>(`Promise.all([${js(BAND_A)}, ${js(BAND_B)}].map((band) => window.__h.packToShow(band, ${js(gig)}).then((pack) => pack && pack.songs[0].song.title)))`);
      assert.deepEqual(shown, [songA.title, songB.title], "band A's gig shows band A's song and band B's shows band B's, both on one phone");
      const listed = await evaluate<string[]>(`window.__h.packsOnPhone("me", ${js(BAND_A)}, [${js(gig)}]).then((found) => Object.values(found).map((pack) => pack.songs[0].song.title))`);
      assert.deepEqual(listed, [songA.title], "packsOnPhone finds band A's pack");
      assert.ok(await evaluate<boolean>(`window.__h.getFromPhone("gigPacks", ${js(`${BAND_A}/${gig}`)}).then(Boolean)`), "the pack is stored under bandId/gigId");

      const old = "gig_OLDOLDOLDOLDOLDOLDOLD";
      await evaluate(`window.__h.putOnPhone("gigPacks", ${js(old)}, ${js(packOf(BAND_A, old, songA))})`);
      assert.equal(await evaluate<string | null>(`window.__h.packToShow(${js(BAND_A)}, ${js(old)}).then((pack) => pack && pack.songs[0].song.title)`), songA.title, "an old gig-id-only pack still shows");
      assert.ok(await evaluate<boolean>(`window.__h.getFromPhone("gigPacks", ${js(`${BAND_A}/${old}`)}).then(Boolean)`), "and is written under bandId/gigId");
      assert.ok(await evaluate<boolean>(`window.__h.getFromPhone("gigPacks", ${js(old)}).then(Boolean)`), "the old row is not deleted");
      await evaluate(`window.__h.putOnPhone("gigPacks", ${js(old)}, ${js(packOf(BAND_A, old, songC, 9))})`);
      assert.equal(await evaluate<string | null>(`window.__h.packToShow(${js(BAND_A)}, ${js(old)}).then((pack) => pack && pack.songs[0].song.title)`), songA.title, "the old key is read once: the moved pack wins after");
      assert.equal(await evaluate<string | null>(`window.__h.packToShow(${js(BAND_B)}, ${js(old)}).then((pack) => pack && pack.songs[0].song.title)`), null, "band A's old pack is no pack for band B");
      const every = await evaluate<string[]>(`window.__h.allOnPhone("gigPacks").then((rows) => rows.filter((pack) => pack.gig.gigId === ${js(old)}).map((pack) => pack.songs[0].song.title))`);
      assert.deepEqual(every, [songA.title], "a reader of every pack sees the moved pack once, never the old row beside it");
    });

    await check("chart owner: the band song page shows a cached chart only to the account whose band data the phone holds", async () => {
      await fresh();
      const wire = { songId: "s1", song: content(songA), sharedAs: "public", updatedAt: 1 };
      await evaluate(`window.__h.holdBandSongs("user-a", ${js(BAND_A)}, "Band A", [${js(wire)}])`);
      assert.deepEqual(await evaluate(`window.__h.play(${js(BAND_A)}, "s1", "user-a")`), { title: songA.title }, "the account that cached it sees its chart");
      assert.deepEqual(await evaluate(`window.__h.play(${js(BAND_A)}, "s1", "user-b")`), { title: null }, "another account on the phone does not see the cached chart");
      await evaluate(`window.__h.claimPhone("user-b")`);
      assert.equal(await evaluate<number>(`window.__h.allOnPhone("bandSongs").then((rows) => rows.length)`), 0, "once another account takes the phone the cached charts are gone");
    });
  } finally {
    await site.close();
  }
}

await sleep(0);
if (failed > 0) {
  console.log(`check:abuse-hardening: ${failed} failed`);
  process.exit(1);
}
console.log("check:abuse-hardening passed");
process.exit(0);
