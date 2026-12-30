import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import type { ChatMessage } from "../src/chat-model.ts";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle, WIDTH } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * Stop sharing a song or setlist sent to a friend (share-revoke-server). One case per pass condition, named by it. The
 * cases fix this contract:
 *
 * `POST /api/chat/unsend-song { userId, shareId }`: `userId` is the friend the song went to, `shareId` the card's share.
 * Only the card's author may stop it (`403 not-yours` for the friend, `404 not-found` for anyone outside the DM). The
 * card's text becomes `{ stopped: true, shareId, title }`: the title and no chart. A second call answers `{ ok: true }`.
 * A card and its updates (`updateOf`) are one share: stopping any of them stops them all.
 * `POST /api/chat/unsend-setlist { shareId }`: the `sent_…` id of the caller's own copy code. Only its owner may stop it.
 * `POST /api/shares/live { ids }` (200 at most): `{ live, gone, unknown }`, the caller's copy ids sorted by their source.
 * `POST /api/shares/mine`: `{ band, friends, codes, skipped }`, what the caller shares and still shares.
 * Every route: `401 signed-out`, `400 bad-request` for an id of the wrong type or length.
 *
 * On the phone: a stopped song card reads "No longer shared" for both people, with no button and no chart.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each route answers its own shape, read loosely here
type Reply = { status: number; body: Record<string, any> };
type Player = Awaited<ReturnType<typeof passwordPlayer>>;
type Stopped = { stopped: true; shareId: string; title: string };

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const newId = () => crypto.randomUUID().replace(/-/g, "");
const refusal = (reply: Reply) => [reply.status, reply.body.error];

const modelBundle = await build({
  entryPoints: [join(root, "src/send-song-model.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  logLevel: "silent",
});
const model = (await import(`data:text/javascript;base64,${Buffer.from(modelBundle.outputFiles[0].text).toString("base64")}`)) as {
  songMessageIn(text: string): { song: SongContent } | null;
};
const chatBundle = await build({
  entryPoints: [join(root, "worker/room-chat.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  logLevel: "silent",
  external: ["cloudflare:*"],
});
const chat = (await import(`data:text/javascript;base64,${Buffer.from(chatBundle.outputFiles[0].text).toString("base64")}`)) as {
  cardTitle(text: string): string;
};
type ShareState = "live" | "gone" | "unknown";
const sharesBundle = await build({
  entryPoints: [join(root, "worker/shares.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  logLevel: "silent",
  external: ["cloudflare:*", "node:*"],
});
const shares = (await import(`data:text/javascript;base64,${Buffer.from(sharesBundle.outputFiles[0].text).toString("base64")}`)) as {
  ask(states: Map<string, ShareState>, ids: string[], sharing: () => Promise<string[]>): Promise<void>;
  mineReply(
    roomCount: number,
    answers: PromiseSettledResult<{ band: unknown[]; friends: unknown[] }>[],
    codes: PromiseSettledResult<unknown[]>,
  ): { band: unknown[]; friends: unknown[]; codes: unknown[]; skipped: number };
};

const seed = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as { songs: (SongContent & { id: number })[] };
const content = (song: SongContent & { id: number }): SongContent => {
  const copy: Partial<SongContent & { id: number }> = { ...song };
  delete copy.id;
  return copy as SongContent;
};
const chart = (title: string, lyric: string, chords = "G       C"): SongContent => ({
  ...content(seed.songs[0]),
  title,
  artist: "Terry",
  body: [{ heading: "Verse 1", lines: [{ chords, lyrics: lyric }] }],
});

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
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

/** A phone nobody is signed in on, sending the app's Origin like a browser does. */
function signedOutPhone(base: string, origin: string): Phone {
  const phone = new Phone(base);
  const call = phone.call.bind(phone);
  phone.call = (path, body, headers = {}) => call(path, body, { origin, ...headers });
  return phone;
}

async function friends(a: Player, b: Player) {
  ok(await a.call("/api/friends/request", { handle: b.handle }), `${a.name} asks ${b.name}`);
  ok(await b.call("/api/friends/accept", { userId: a.userId }), `${b.name} accepts ${a.name}`);
}

const LONG = "a".repeat(5000);

let apiBase = "";
const site = await openSite(root, "check-share-revoke-friend", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
try {
  const app = await appPage(site);
  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const me = () =>
    site.evaluate<{ account?: { userId: string; handle: string } }>(`fetch("/api/me").then((r) => r.json())`).then((reply) => reply.account);

  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const ann = await passwordPlayer(base, origin, "Ann Horn", "annhorn");
  const eve = await passwordPlayer(base, origin, "Eve Stranger", "evestranger");
  await friends(terry, mike);
  await friends(terry, ann);

  const sendSong = (
    from: Player,
    to: { userId: string },
    song: SongContent | { chordpro: string },
    choice = "public",
    updateOf: string | null = null,
    headers: Record<string, string> = {},
  ) => {
    const body = { userId: to.userId, msgId: newId(), shareId: newId(), song, versions: [], data: null, choice, updateOf };
    return from.call("/api/chat/send-song", body, headers).then((reply) => ({ reply, shareId: body.shareId }));
  };
  const unsendSong = (who: Phone, userId: string, shareId: string) => who.call("/api/chat/unsend-song", { userId, shareId });
  const unsendSetlist = (who: Phone, shareId: string) => who.call("/api/chat/unsend-setlist", { shareId });
  const live = (who: Phone, ids: unknown) => who.call("/api/shares/live", { ids });
  const mine = (who: Phone) => who.call("/api/shares/mine", {});
  const dmOf = async (a: Phone, b: { userId: string }) => ok(await a.call("/api/chat/dm", { userId: b.userId }), "the DM opens").roomId as string;
  const thread = async (who: Phone, roomId: string, headers: Record<string, string> = {}) =>
    ok(await who.call("/api/chat/open", { roomId }, headers), "the thread opens").messages as ChatMessage[];
  const cardFor = async (who: Phone, roomId: string, shareId: string) =>
    (await thread(who, roomId)).find((m) => m.kind === "song" && m.ref === shareId);

  // A band with a song and a setlist Terry shared, two songs Terry sent Mike, and a copy code Mike scanned.
  const bandId = ok(await terry.call("/api/bands/create", { name: "Share Band" }), "Terry makes the band").bandId as string;
  const invite = ok(await terry.call("/api/codes", { kind: "band", bandId }), "Terry's invite").code as string;
  ok(await mike.call("/api/bands/join", { code: invite }), "Mike joins");
  const bandSong = ok(
    await terry.call("/api/bands/library/share-song", { bandId, song: chart("Band Anthem", "We play it loud"), choice: "public", localId: null }),
    "Terry shares Band Anthem",
  ).songId as string;
  const bandSetlist = ok(
    await terry.call("/api/bands/library/share-setlist", {
      bandId,
      name: "Band Night",
      songIds: [bandSong],
      tags: [],
      choice: "public",
      localId: null,
    }),
    "Terry shares Band Night",
  ).setlistId as string;
  const lantern = chart("Lantern Hill", "Up the lantern hill tonight", "Am      F");
  const sentA = await sendSong(terry, mike, lantern);
  ok(sentA.reply, "Terry sends Mike Lantern Hill");
  const sentB = await sendSong(terry, mike, chart("Harbor Light", "Down by the harbor light"));
  ok(sentB.reply, "Terry sends Mike Harbor Light");
  const terryMike = await dmOf(terry, mike);
  const code = ok(
    await terry.call("/api/codes", {
      kind: "my-setlist",
      choice: "public",
      name: "Porch Set",
      songs: [{ song: chart("Porch Swing", "Swinging on the porch"), copyId: null }],
      setlistCopyId: null,
    }),
    "Terry makes a copy code",
  ).code as string;
  ok(await mike.call("/api/chat/setlist-code", { code }), "Mike scans Terry's copy code");
  const setlistCard = (await thread(mike, terryMike)).find((m) => m.kind === "setlist");
  assert.ok(setlistCard, "the Porch Set card is in the thread");
  const setlistCopyId = JSON.parse(setlistCard!.text).copyId as string;
  const songCopyId = ok(await mike.call("/api/chat/setlist-copy", { copyId: setlistCopyId }), "Mike opens the Porch Set").songs[0].copyId as string;
  const sentId = setlistCopyId.split("/")[0];

  await check("friend and stranger cannot unsend", async () => {
    assert.deepEqual(
      refusal(await unsendSong(mike, terry.userId, sentA.shareId)),
      [403, "not-yours"],
      "Mike, who got the song, can't stop Terry's share",
    );
    assert.deepEqual(refusal(await unsendSong(eve, mike.userId, sentA.shareId)), [404, "not-found"], "a stranger naming Mike can't");
    assert.deepEqual(refusal(await unsendSong(eve, terry.userId, sentA.shareId)), [404, "not-found"], "a stranger naming Terry can't");
    assert.deepEqual(refusal(await unsendSong(ann, terry.userId, sentA.shareId)), [404, "not-found"], "Terry's other friend, outside this DM, can't");
    assert.deepEqual(refusal(await unsendSetlist(mike, sentId)), [403, "not-yours"], "Mike can't stop Terry's copy code");
    assert.deepEqual(refusal(await unsendSetlist(eve, sentId)), [404, "not-found"], "nor can a stranger");
    const card = await cardFor(mike, terryMike, sentA.shareId);
    assert.ok(card?.text.includes("Up the lantern hill tonight"), "the card still holds Terry's chart");
    ok(await mike.call("/api/chat/setlist-copy", { copyId: setlistCopyId }), "and the copy code still opens for Mike");
  });

  await check("a signed-out caller is refused on every share route", async () => {
    const out = signedOutPhone(base, origin);
    assert.deepEqual(refusal(await unsendSong(out, mike.userId, sentA.shareId)), [401, "signed-out"], "unsend-song");
    assert.deepEqual(refusal(await unsendSetlist(out, sentId)), [401, "signed-out"], "unsend-setlist");
    assert.deepEqual(refusal(await live(out, [sentA.shareId])), [401, "signed-out"], "live");
    assert.deepEqual(refusal(await mine(out)), [401, "signed-out"], "mine");
  });

  await check("a raw request with a 5,000-char id gets 400", async () => {
    const bad = (reply: Reply, what: string) => assert.deepEqual(refusal(reply), [400, "bad-request"], what);
    bad(await unsendSong(terry, mike.userId, LONG), "a 5,000-char shareId");
    bad(await unsendSong(terry, LONG, sentA.shareId), "a 5,000-char userId");
    bad(await terry.call("/api/chat/unsend-song", { userId: mike.userId, shareId: 1234567890123456 }), "a number for shareId");
    bad(await terry.call("/api/chat/unsend-song", { shareId: sentA.shareId }), "no userId");
    bad(await unsendSetlist(terry, LONG), "a 5,000-char setlist shareId");
    bad(await unsendSetlist(terry, ["sent_x"] as unknown as string), "a list for the setlist shareId");
    bad(await live(terry, [LONG]), "a 5,000-char id in live");
    bad(await live(terry, sentA.shareId), "live ids that are not a list");
    bad(await live(terry, [42]), "a number in live ids");
    bad(
      await live(
        terry,
        Array.from({ length: 201 }, (_, i) => `id${i}`),
      ),
      "201 ids",
    );
    ok(
      await live(
        terry,
        Array.from({ length: 200 }, (_, i) => `id${i}`),
      ),
      "200 ids are fine",
    );
    const card = await cardFor(mike, terryMike, sentA.shareId);
    assert.ok(card?.text.includes("Up the lantern hill tonight"), "and nothing was stopped");
  });

  await check("stopped card holds no chart", async () => {
    const reply = ok(await unsendSong(terry, mike.userId, sentA.shareId), "Terry stops Lantern Hill");
    assert.equal(reply.ok, true, "the reply says ok");
    for (const [who, name] of [
      [mike, "Mike"],
      [terry, "Terry"],
    ] as const) {
      const card = await cardFor(who, terryMike, sentA.shareId);
      assert.ok(card, `${name}'s thread still has the card`);
      const body = JSON.parse(card!.text) as Stopped & Record<string, unknown>;
      assert.deepEqual(body, { stopped: true, shareId: sentA.shareId, title: "Lantern Hill" }, `${name} sees the title and the stop, nothing else`);
      for (const piece of ["Up the lantern hill tonight", "Am      F", "Verse 1", "chordpro", "versions"])
        assert.ok(!card!.text.includes(piece), `${name}'s card holds no ${js(piece)}`);
    }
    const other = await cardFor(mike, terryMike, sentB.shareId);
    assert.ok(other?.text.includes("Down by the harbor light"), "Harbor Light, still shared, keeps its chart");
  });

  await check("a second unsend is ok", async () => {
    const before = await cardFor(mike, terryMike, sentA.shareId);
    assert.equal(ok(await unsendSong(terry, mike.userId, sentA.shareId), "Terry stops Lantern Hill again").ok, true, "a second unsend answers ok");
    const after = await thread(mike, terryMike);
    assert.deepEqual(
      after.filter((m) => m.ref === sentA.shareId),
      [before],
      "the one card is as it was",
    );
  });

  await check("a phone that reconnects after a stop gets the stopped card", async () => {
    const sentC = await sendSong(terry, mike, chart("Gone Tomorrow", "Here today and gone tomorrow"));
    ok(sentC.reply, "Terry sends Mike Gone Tomorrow");
    const held = await thread(mike, terryMike);
    const card = held.find((m) => m.ref === sentC.shareId);
    assert.ok(card?.text.includes("Here today and gone tomorrow"), "Mike's phone holds the card with its chart");
    const last = Math.max(...held.map((m) => m.seq));
    ok(await unsendSong(terry, mike.userId, sentC.shareId), "Terry stops Gone Tomorrow while Mike's phone is away");
    const gap = ok(await mike.call("/api/chat/open", { roomId: terryMike, after: last }), "Mike's phone reconnects past its last message")
      .messages as ChatMessage[];
    const stopped = gap.find((m) => m.ref === sentC.shareId);
    assert.ok(stopped, `the reconnect carries the stopped card (${js(gap.map((m) => m.seq))})`);
    assert.equal(stopped!.seq, card!.seq, "under the same seq, so it replaces the card the phone held");
    assert.deepEqual(JSON.parse(stopped!.text), { stopped: true, shareId: sentC.shareId, title: "Gone Tomorrow" }, "the title and no chart");
    assert.ok(!gap.some((m) => m.ref === sentB.shareId), "a card still shared is not sent again");
  });

  await check("live names the stopped id", async () => {
    const ids = [sentA.shareId, sentB.shareId, setlistCopyId, songCopyId, "NoSuchShare1234567890", "orig_nothing"];
    const answer = ok(await live(mike, ids), "Mike asks which copies are live");
    assert.deepEqual(answer.gone, [sentA.shareId], "Lantern Hill is gone");
    assert.deepEqual([...answer.live].sort(), [sentB.shareId, setlistCopyId, songCopyId].sort(), "Harbor Light and the Porch Set copies are live");
    assert.deepEqual([...answer.unknown].sort(), ["NoSuchShare1234567890", "orig_nothing"].sort(), "ids Mike doesn't hold are unknown");
    const theirs = ok(await live(eve, ids), "a stranger asks about Mike's ids");
    assert.deepEqual([theirs.live, theirs.gone], [[], []], "a stranger learns nothing of Mike's copies");
    const sender = ok(await live(terry, [sentB.shareId]), "Terry asks about his own send");
    assert.deepEqual(sender.live, [], "a copy id is only live for the friend who holds it");
  });

  await check("mine lists band, friend and code shares", async () => {
    const terrys = ok(await mine(terry), "Terry asks what he shares");
    const band = terrys.band as { bandId: string; bandName: string; kind: string; id: string; title: string }[];
    assert.ok(
      band.some(
        (item) =>
          item.bandId === bandId && item.bandName === "Share Band" && item.kind === "song" && item.id === bandSong && item.title === "Band Anthem",
      ),
      `Band Anthem is listed (${js(band)})`,
    );
    assert.ok(
      band.some((item) => item.bandId === bandId && item.kind === "setlist" && item.id === bandSetlist && item.title === "Band Night"),
      "Band Night is listed",
    );
    const sent = terrys.friends as { userId: string; name: string; shareId: string; title: string }[];
    assert.deepEqual(
      sent.map((item) => [item.userId, item.name, item.shareId, item.title]),
      [[mike.userId, "Mike Keys", sentB.shareId, "Harbor Light"]],
      "only Harbor Light to Mike, since Lantern Hill was stopped",
    );
    const codes = terrys.codes as { shareId: string; name: string }[];
    assert.deepEqual(
      codes.map((item) => [item.shareId, item.name]),
      [[sentId, "Porch Set"]],
      "the Porch Set copy code",
    );
    assert.equal(terrys.skipped, 0, "no room was skipped");
    const mikes = ok(await mine(mike), "Mike asks what he shares");
    assert.deepEqual(
      [mikes.band, mikes.friends, mikes.codes],
      [[], [], []],
      "Mike shares nothing, though he holds Terry's band song, songs and code",
    );
  });

  await check("only the code's owner stops a setlist code, and a stopped code gives nothing more", async () => {
    assert.deepEqual(refusal(await unsendSetlist(mike, sentId)), [403, "not-yours"], "Mike can't stop it");
    const held = await thread(mike, terryMike);
    const last = Math.max(...held.map((m) => m.seq));
    assert.equal(ok(await unsendSetlist(terry, sentId), "Terry stops the Porch Set code").ok, true, "the owner's stop answers ok");
    assert.equal(ok(await unsendSetlist(terry, sentId), "Terry stops it again").ok, true, "and a second stop answers ok");
    assert.deepEqual(
      refusal(await mike.call("/api/chat/setlist-copy", { copyId: setlistCopyId })),
      [410, "code-stopped"],
      "Mike's card no longer opens the charts, and says the code was stopped",
    );
    const marker = { stopped: true, shareId: setlistCopyId, title: "Porch Set" };
    for (const [who, name] of [
      [mike, "Mike"],
      [terry, "Terry"],
    ] as const) {
      const card = (await thread(who, terryMike)).find((m) => m.kind === "setlist" && m.ref === setlistCopyId);
      assert.deepEqual(card && JSON.parse(card.text), marker, `${name}'s setlist card reads stopped, with the name only`);
      assert.ok(!card!.text.includes("Porch Swing"), `${name}'s stopped card lists no songs`);
    }
    const gap = ok(await mike.call("/api/chat/open", { roomId: terryMike, after: last }), "Mike's phone reconnects past its last message")
      .messages as ChatMessage[];
    const pushed = gap.find((m) => m.ref === setlistCopyId);
    assert.deepEqual(pushed && JSON.parse(pushed.text), marker, "a phone that was away gets the stopped setlist card on reconnect");
    assert.equal(pushed!.seq, setlistCard!.seq, "under the card's own seq, so it replaces the card the phone held");
    assert.equal((await ann.call("/api/chat/setlist-code", { code })).status, 410, "a new scan of the code is refused");
    const answer = ok(await live(mike, [setlistCopyId, songCopyId, sentB.shareId]), "Mike asks again");
    assert.deepEqual(
      [[...answer.gone].sort(), answer.live],
      [[setlistCopyId, songCopyId].sort(), [sentB.shareId]],
      "the Porch Set copies are gone, Harbor Light is live",
    );
    assert.deepEqual(ok(await mine(terry), "Terry's list").codes, [], "and the code is off Terry's list");
  });

  await check("a stopped copy cannot be sent on, by its copy id or by its chart", async () => {
    await friends(mike, ann);
    const refused = (reply: Reply, what: string) => assert.deepEqual(refusal(reply), [410, "share-stopped"], what);
    const toAnn = await sendSong(mike, ann, lantern, "public", null);
    refused(toAnn.reply, "Mike sends Ann the stopped Lantern Hill by its chart");
    const named = { userId: ann.userId, msgId: newId(), shareId: newId(), song: lantern, versions: [], data: null, choice: "public", copyId: sentA.shareId };
    refused(await mike.call("/api/chat/send-song", named), "Mike sends Ann the stopped Lantern Hill by its copy id");
    refused(
      await mike.call("/api/codes", {
        kind: "my-setlist",
        choice: "public",
        name: "Mike Set",
        songs: [{ song: lantern, copyId: sentA.shareId }],
        setlistCopyId: null,
      }),
      "Mike puts the stopped Lantern Hill in a copy code",
    );
    refused(
      await mike.call("/api/bands/library/share-song", { bandId, song: lantern, choice: "public", localId: null, copyId: sentA.shareId }),
      "Mike shares the stopped Lantern Hill into the band",
    );
    assert.deepEqual(ok(await live(ann, [toAnn.shareId, named.shareId]), "Ann asks about the ids").live, [], "Ann holds no copy of it");
    const ahead = { ...named, msgId: newId(), shareId: newId(), song: chart("Harbor Light", "Down by the harbor light"), copyId: sentB.shareId };
    ok(await mike.call("/api/chat/send-song", ahead), "Mike sends Ann Harbor Light, still shared, by its copy id");
    assert.deepEqual(ok(await live(ann, [ahead.shareId]), "Ann asks about Harbor Light").live, [ahead.shareId], "and Ann's copy is live");
  });

  await check("a chart held through a stopped and a live Public share goes on, in either order, until both stop", async () => {
    const cara = await passwordPlayer(base, origin, "Cara Drum", "caradrum");
    await friends(mike, cara);
    for (const [title, first] of [
      ["Lake", "terry"],
      ["Pier", "ann"],
    ] as const) {
      const song = chart(title, `Down at the ${title.toLowerCase()} tonight`);
      const order = first === "terry" ? [terry, ann] : [ann, terry];
      const sent = new Map<Player, string>();
      for (const from of order) {
        const send = await sendSong(from, mike, song);
        ok(send.reply, `${from.name} sends Mike ${title}`);
        sent.set(from, send.shareId);
      }
      ok(await unsendSong(terry, mike.userId, sent.get(terry)!), `Terry stops ${title}`);
      const answer = ok(await live(mike, [sent.get(terry), sent.get(ann)]), `Mike asks about his two ${title} copies`);
      assert.deepEqual([answer.live, answer.gone], [[sent.get(ann)], [sent.get(terry)]], `Terry's ${title} is gone, Ann's is live`);
      const onward = await sendSong(mike, cara, song);
      assert.equal(onward.reply.status, 200, `${first} first: Mike sends Cara ${title} by its chart, through Ann's live share (${js(refusal(onward.reply))})`);
      ok(await unsendSong(ann, mike.userId, sent.get(ann)!), `Ann stops ${title} too`);
      assert.deepEqual(refusal((await sendSong(mike, cara, song)).reply), [410, "share-stopped"], `${first} first: with both stopped, Mike can't send ${title} on`);
    }
  });

  await check("the band screen says why a stopped share can't go into the band", async () => {
    const bundle = await build({
      stdin: {
        contents: `export { message } from "./src/bands-sheet.tsx"; export { ApiError } from "./src/sign-in-methods.ts"; export { SEND_MESSAGES } from "./src/send-song.tsx";`,
        resolveDir: root,
        loader: "ts",
      },
      bundle: true,
      write: false,
      format: "esm",
      platform: "neutral",
      mainFields: ["module", "main"],
      loader: { ".css": "empty" },
      logLevel: "silent",
    });
    const sheet = (await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`)) as {
      message(error: unknown): string;
      ApiError: new (reason: string, status: number) => Error;
      SEND_MESSAGES: Record<string, string>;
    };
    const words = sheet.message(new sheet.ApiError("share-stopped", 410));
    assert.notEqual(words, "Something went wrong. Try again.", "the band sheet does not invite a retry that can't work");
    assert.equal(words, sheet.SEND_MESSAGES["share-stopped"], "and says what the DM and copy-code screens say");
  });

  await check("an update chain is one entry on mine, named by its latest card", async () => {
    const ids: string[] = [];
    for (const [i, lyric] of ["The line goes in", "The line goes out", "The line holds"].entries()) {
      const sent = await sendSong(terry, mike, chart("Tide Line", lyric), "public", ids[i - 1] ?? null);
      ok(sent.reply, `Terry sends Mike Tide Line, card ${i + 1}`);
      ids.push(sent.shareId);
    }
    const listed = (ok(await mine(terry), "Terry's list").friends as { shareId: string; shareIds?: string[]; title: string; userId: string }[]).filter(
      (item) => ids.includes(item.shareId),
    );
    assert.deepEqual(
      listed.map((item) => [item.userId, item.shareId, item.shareIds, item.title]),
      [[mike.userId, ids[2], ids, "Tide Line"]],
      "one entry for the chain, its latest card's id, and every card's id oldest first",
    );
  });

  await check("a source room that fails leaves its ids unknown, and mine counts it skipped", async () => {
    const states = new Map<string, ShareState>([
      ["a", "unknown"],
      ["b", "unknown"],
    ]);
    await shares.ask(states, ["a", "b"], async () => {
      throw new Error("room down");
    });
    assert.deepEqual([...states], [
      ["a", "unknown"],
      ["b", "unknown"],
    ], "a failing room leaves every id it was asked about unknown, never gone");
    await shares.ask(states, ["a", "b"], async () => ["a"]);
    assert.deepEqual([...states], [
      ["a", "live"],
      ["b", "gone"],
    ], "a room that answers sorts its ids into live and gone");
    const reply = shares.mineReply(
      3,
      [
        { status: "fulfilled", value: { band: ["band item"], friends: ["friend item"] } },
        { status: "rejected", reason: new Error("room down") },
      ],
      { status: "rejected", reason: new Error("self room down") },
    );
    assert.deepEqual(
      reply,
      { band: ["band item"], friends: ["friend item"], codes: [], skipped: 3 },
      "a failed room, a room past the cap and a failed code list are each counted skipped; the rest still list",
    );
  });

  await check("an old build with no X-Song-Shape header still reads the thread", async () => {
    const old = await thread(mike, terryMike);
    const stopped = old.find((m) => m.ref === sentA.shareId);
    assert.ok(stopped && JSON.parse(stopped.text).stopped === true, "the stopped card arrives");
    assert.equal(
      model.songMessageIn(stopped!.text),
      null,
      "and the song-card reader every build has reads it as a card it can't show, never as a chart",
    );
    const harbor = JSON.parse(old.find((m) => m.ref === sentB.shareId)!.text);
    assert.ok(typeof harbor.song.title === "string" && Array.isArray(harbor.song.body), "a live card still carries the old song shape");
    const fresh = await thread(mike, terryMike, { "X-Song-Shape": "chordpro" });
    assert.deepEqual(
      fresh.map((m) => m.seq),
      old.map((m) => m.seq),
      "and a new build reads the same thread",
    );
  });

  await check("the stopped title reads either card shape the way the phone does", async () => {
    const chordpro = "{title: Chordy Tune}\n{artist: Terry}\n\n{start_of_verse: Verse 1}\n[G]Up the [C]chordy road\n{end_of_verse}\n";
    const shapes: [string, object][] = [
      ["ChordPro", { chordpro }],
      ["the old object", chart("Object Tune", "Old object road")],
      ["ChordPro text beside an old title", { ...chart("Stale Object Title", "Old object road"), chordpro }],
    ];
    for (const [shape, song] of shapes) {
      const text = js({ song, versions: [], data: null, shareId: newId(), updateOf: null, sharedAs: "public", reshareable: true });
      const phone = model.songMessageIn(text)?.song.title;
      assert.ok(phone, `the phone reads a title from ${shape}`);
      assert.equal(chat.cardTitle(text), phone, `the Worker's card title for ${shape} is the one the phone shows`);
    }
  });

  await check("a ChordPro card from the current app is listed and stopped under its title", async () => {
    const chordpro = "{title: Chordy Tune}\n{artist: Terry}\n\n{start_of_verse: Verse 1}\n[G]Up the [C]chordy road\n{end_of_verse}\n";
    const sent = await sendSong(terry, mike, { chordpro }, "public", null, { "X-Song-Shape": "chordpro" });
    ok(sent.reply, "Terry's current app sends Mike Chordy Tune");
    const card = await cardFor(mike, terryMike, sent.shareId);
    assert.equal(typeof JSON.parse(card!.text).song.chordpro, "string", "the card holds the ChordPro shape");
    assert.equal(JSON.parse(card!.text).song.title, undefined, "and no old title field");
    const listed = (ok(await mine(terry), "Terry's list").friends as { shareId: string; title: string }[]).find(
      (item) => item.shareId === sent.shareId,
    );
    assert.equal(listed?.title, "Chordy Tune", "mine lists it under the ChordPro title");
    ok(await unsendSong(terry, mike.userId, sent.shareId), "Terry stops Chordy Tune");
    assert.deepEqual(
      JSON.parse((await cardFor(mike, terryMike, sent.shareId))!.text),
      { stopped: true, shareId: sent.shareId, title: "Chordy Tune" },
      "the stopped card keeps the ChordPro title",
    );
  });

  /** A room socket like an open phone holds: every card the Room pushes, in order. */
  async function listen(who: Player, roomId: string) {
    const ws = new WebSocket(who.socketUrl(roomId), { headers: { origin, cookie: who.cookie } } as unknown as string[]);
    const pushed: ChatMessage[] = [];
    const hello = new Promise<boolean>((resolve) => {
      const timer = setTimeout(resolve, 10000, false);
      ws.addEventListener("message", (event) => {
        const data = JSON.parse(String(event.data)) as { kind: string; message?: ChatMessage };
        if (data.kind === "message" && data.message) pushed.push(data.message);
        if (data.kind !== "hello") return;
        clearTimeout(timer);
        resolve(true);
      });
      ws.addEventListener("close", () => {
        clearTimeout(timer);
        resolve(false);
      });
    });
    assert.ok(await hello, "Mike's phone holds the thread open");
    return { pushed, close: () => ws.close() };
  }

  await check("stopping any card of an update chain stops every card in it", async () => {
    for (const [stop, at] of [
      ["the original", 0],
      ["the middle update", 1],
      ["the latest update", 2],
    ] as const) {
      const ids: string[] = [];
      for (const [i, lyric] of ["The tide comes in", "The tide goes out", "The tide turns"].entries()) {
        const sent = await sendSong(terry, mike, chart(`Tide ${at}`, lyric), "public", ids[i - 1] ?? null);
        ok(sent.reply, `Terry sends Mike Tide ${at}, card ${i + 1}`);
        ids.push(sent.shareId);
      }
      assert.deepEqual(ok(await live(mike, ids), "Mike asks about his three copies").live, ids, "all three copies are live first");
      const phone = await listen(mike, terryMike);
      try {
        ok(await unsendSong(terry, mike.userId, ids[at]), `Terry stops ${stop}`);
        for (const [i, shareId] of ids.entries()) {
          const card = await cardFor(mike, terryMike, shareId);
          assert.deepEqual(
            JSON.parse(card!.text),
            { stopped: true, shareId, title: `Tide ${at}` },
            `stopping ${stop} stops card ${i + 1}, title only`,
          );
        }
        const answer = ok(await live(mike, ids), "Mike asks again");
        assert.deepEqual([answer.live, answer.gone], [[], ids], `after stopping ${stop} no copy of the chain answers live`);
        const listed = (ok(await mine(terry), "Terry's list").friends as { shareId: string }[]).map((item) => item.shareId);
        assert.ok(!ids.some((id) => listed.includes(id)), `after stopping ${stop} none of the chain is on Terry's list`);
        const until = Date.now() + 5000;
        while (Date.now() < until && !ids.every((id) => phone.pushed.some((m) => m.ref === id))) await settle(50);
        assert.deepEqual(
          ids.map((id) => phone.pushed.some((m) => m.ref === id && JSON.parse(m.text).stopped === true)),
          [true, true, true],
          `Mike's open thread is sent every card stopping ${stop} stopped`,
        );
      } finally {
        phone.close();
      }
    }
    const other = await cardFor(mike, terryMike, sentB.shareId);
    assert.ok(other?.text.includes("Down by the harbor light"), "Harbor Light, not in the chain, keeps its chart");
  });

  // The phone: Sam signs up in the browser and is Terry's friend.
  await site.send("Network.enable");
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await site.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
  if (!(await site.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await site.send("Page.reload");
  await app.until("!!navigator.serviceWorker?.controller", "the service worker to take control of the page", 60000);
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  const sam = await me();
  assert.ok(sam, "Sam is signed in on the phone");
  ok(await terry.call("/api/friends/request", { handle: sam!.handle }), "Terry asks Sam");
  ok(await appCalls("/api/friends/accept", { userId: terry.userId }), "Sam accepts Terry");
  const lanternToSam = await sendSong(terry, { userId: sam!.userId }, lantern);
  ok(lanternToSam.reply, "Terry sends Sam Lantern Hill");

  const cardText = (title: string) =>
    site.evaluate<string>(`[...document.querySelectorAll(".room .song-card")].find((c) => c.textContent.includes(${js(title)}))?.textContent ?? ""`);
  const cardButtons = (title: string) =>
    site.evaluate<number>(
      `[...document.querySelectorAll(".room .song-card")].find((c) => c.textContent.includes(${js(title)}))?.querySelectorAll("button, a, [role=button]").length ?? -1`,
    );

  await check("the friend's open thread shows No longer shared without a reload", async () => {
    await app.openMenu();
    await app.pick("Messages");
    await app.until(
      `location.hash === "#/messages" && !!document.querySelector(".messages") && !document.querySelector(".messages").textContent.includes("Loading")`,
      "the Messages list",
      15000,
    );
    const found = await site.evaluate<boolean>(
      `(() => { const row = [...document.querySelectorAll(".messages .chat-row")].find((b) => b.querySelector(".chat-row-title")?.textContent === "Terry Bass"); row?.click(); return !!row; })()`,
    );
    assert.ok(found, "a Terry Bass row on the Messages list");
    await app.until(`location.hash.startsWith("#/messages/") && !!document.querySelector(".room .chat-composer")`, "the Terry Bass thread");
    await app.until(
      `[...document.querySelectorAll(".room .song-card")].some((c) => c.textContent.includes("Lantern Hill") && [...c.querySelectorAll("button")].some((b) => b.textContent.trim() === "Save link"))`,
      "Lantern Hill with Save link",
      15000,
    );
    await site.evaluate("window.__sameScreen = true");
    ok(await unsendSong(terry, sam!.userId, lanternToSam.shareId), "Terry stops Lantern Hill for Sam");
    await app.until(
      `[...document.querySelectorAll(".room .song-card")].some((c) => c.textContent.includes("No longer shared"))`,
      "the card to read No longer shared",
      15000,
    );
    assert.equal(await site.evaluate<boolean>("window.__sameScreen === true"), true, "the screen was not reloaded");
    const text = await cardText("Lantern Hill");
    assert.ok(
      text.includes("Lantern Hill") && text.includes("No longer shared"),
      `the card names the song and says it is no longer shared (${js(text)})`,
    );
    assert.equal(await cardButtons("Lantern Hill"), 0, "and has no button");
    assert.ok(!text.includes("Terry ·") && !text.includes("from Terry") && !text.includes("Save link"), "nor the sender line or Add");
  });

  await check("the sender's own card reads No longer shared too", async () => {
    const porch = chart("Porch Light", "Leave the porch light on");
    const shareId = newId();
    ok(
      await appCalls("/api/chat/send-song", {
        userId: terry.userId,
        msgId: newId(),
        shareId,
        song: porch,
        versions: [],
        data: null,
        choice: "public",
      }),
      "Sam sends Terry Porch Light",
    );
    await app.until(
      `[...document.querySelectorAll(".room .song-card")].some((c) => c.textContent.includes("Porch Light") && c.textContent.includes("Sent"))`,
      "Sam's Porch Light card marked Sent",
      15000,
    );
    assert.deepEqual(
      refusal(await terry.call("/api/chat/unsend-song", { userId: sam!.userId, shareId })),
      [403, "not-yours"],
      "Terry can't stop Sam's share",
    );
    ok(await appCalls("/api/chat/unsend-song", { userId: terry.userId, shareId }), "Sam stops Porch Light");
    await app.until(
      `[...document.querySelectorAll(".room .song-card")].some((c) => c.textContent.includes("Porch Light") && c.textContent.includes("No longer shared"))`,
      "Sam's own card to read No longer shared",
      15000,
    );
    assert.equal(await cardButtons("Porch Light"), 0, "with no button");
    assert.ok(!(await cardText("Porch Light")).includes("Sent"), "and no Sent mark");
    const terrys = JSON.parse((await cardFor(terry, await dmOf(terry, { userId: sam!.userId }), shareId))!.text);
    assert.deepEqual(terrys, { stopped: true, shareId, title: "Porch Light" }, "Terry's side holds the title only");
  });

  await check("a stopped copy code's setlist card reads No longer shared in the open thread", async () => {
    const samCode = ok(
      await terry.call("/api/codes", {
        kind: "my-setlist",
        choice: "public",
        name: "Sam Set",
        songs: [{ song: chart("Sam Song", "Sing it for Sam"), copyId: null }],
        setlistCopyId: null,
      }),
      "Terry makes a copy code for Sam",
    ).code as string;
    ok(await appCalls("/api/chat/setlist-code", { code: samCode }), "Sam's phone scans it");
    await app.until(
      `[...document.querySelectorAll(".room .song-card")].some((c) => c.textContent.includes("Sam Set") && [...c.querySelectorAll("button")].some((b) => b.textContent.trim() === "Save link"))`,
      "Sam Set with Save link",
      15000,
    );
    await site.evaluate("window.__sameScreen = true");
    const card = (await thread(terry, await dmOf(terry, { userId: sam!.userId }))).find((m) => m.kind === "setlist" && m.text.includes("Sam Set"));
    assert.ok(card, "Terry's side of the DM holds the Sam Set card");
    ok(await unsendSetlist(terry, (card!.ref ?? "").split("/")[0]), "Terry stops the Sam Set code");
    await app.until(
      `[...document.querySelectorAll(".room .song-card")].some((c) => c.textContent.includes("Sam Set") && c.textContent.includes("No longer shared"))`,
      "the Sam Set card to read No longer shared",
      15000,
    );
    assert.equal(await site.evaluate<boolean>("window.__sameScreen === true"), true, "the screen was not reloaded");
    assert.equal(await cardButtons("Sam Set"), 0, "the stopped setlist card has no button");
    assert.ok(!(await cardText("Sam Set")).includes("Sam Song"), "and lists no songs");
  });

  await check("the stopped card fits at 360, 390, 768, 1024, 1280 and 1440 px in light and dark", async () => {
    const longName = "Porchlight".repeat(6);
    const longCode = ok(
      await terry.call("/api/codes", { kind: "my-setlist", choice: "public", name: longName, songs: [{ song: chart("Long Song", "A long way home"), copyId: null }], setlistCopyId: null }),
      "Terry makes a copy code with a 60-character name",
    ).code as string;
    ok(await appCalls("/api/chat/setlist-code", { code: longCode }), "Sam's phone scans it");
    const longCard = (await thread(terry, await dmOf(terry, { userId: sam!.userId }))).find((m) => m.kind === "setlist" && m.text.includes(longName));
    assert.ok(longCard, "Terry's side holds the long setlist card");
    ok(await unsendSetlist(terry, (longCard!.ref ?? "").split("/")[0]), "Terry stops the long copy code");
    await app.until(
      `[...document.querySelectorAll(".room .song-card")].some((c) => c.textContent.includes(${js(longName)}) && c.textContent.includes("No longer shared"))`,
      "the 60-character setlist card to read No longer shared",
      15000,
    );
    for (const width of [360, 390, 768, 1024, 1280, 1440]) {
      for (const theme of ["day", "stage"]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 700 });
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await settle(200);
        for (const [title, what] of [
          ["Lantern Hill", "song card"],
          [longName, "60-character setlist card"],
        ]) {
          await site.evaluate(
            `[...document.querySelectorAll(".room .song-card")].find((c) => c.textContent.includes(${js(title)}))?.scrollIntoView({ block: "center" })`,
          );
          await settle(100);
          const seen = await site.evaluate<{
            left: number;
            right: number;
            titleRight: number;
            textRight: number;
            page: number;
            view: number;
            text: string;
            color: string;
            bg: string;
            height: number;
          }>(`(() => {
            const card = [...document.querySelectorAll(".room .song-card")].find((c) => c.textContent.includes(${js(title)}));
            const r = card.getBoundingClientRect();
            const name = card.querySelector(".song-card-title").getBoundingClientRect();
            const words = document.createRange();
            words.selectNodeContents(card.querySelector(".song-card-title"));
            const note = [...card.querySelectorAll("*")].find((el) => el.textContent.trim() === "No longer shared");
            return { left: r.left, right: r.right, titleRight: name.right, textRight: words.getBoundingClientRect().right, page: document.documentElement.scrollWidth, view: innerWidth, text: card.textContent, color: note ? getComputedStyle(note).color : "", bg: getComputedStyle(card).backgroundColor, height: r.height };
          })()`);
          const where = `${width} px ${theme}`;
          assert.ok(seen.left >= 0 && seen.right <= seen.view + 0.5, `the stopped ${what} sits inside the screen at ${where} (${js(seen)})`);
          assert.ok(seen.titleRight <= seen.right + 0.5, `the stopped ${what}'s name stays inside the card at ${where} (${js(seen)})`);
          assert.ok(seen.textRight <= seen.right + 0.5, `the stopped ${what}'s name wraps inside the card, not past it, at ${where} (${js(seen)})`);
          assert.ok(seen.page <= seen.view, `the page does not scroll sideways at ${where}`);
          assert.ok(seen.height > 0 && seen.color !== "", `"No longer shared" shows on the ${what} at ${where}`);
          assert.equal(await cardButtons(title), 0, `no button on the ${what} at ${where}`);
        }
        await app.shot(shots && `${shots}/stopped-card-${width}-${theme === "day" ? "light" : "dark"}.png`);
      }
    }
    await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 844, deviceScaleFactor: 2, mobile: true });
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
console.log("check:share-revoke-friend passed");
