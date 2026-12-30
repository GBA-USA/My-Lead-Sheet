import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Phone, startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle, WIDTH } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import type { BandLibrary, BandSetlist, SongContent } from "../src/band-library-model.ts";
import { answerMemberAsk, BAND_SECTION_NAMES, type BandSectionName, bandSectionNames, openBandSection, pickMemberAction } from "./nav-band.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
/** Set SHOTS to a folder to save the band library screens at phone size. */
const shots = process.env.SHOTS;
const pass = (message: string) => console.log(`ok   ${message}`);

const seed = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as { songs: (SongContent & { id: number })[]; setlists: { id: number; name: string; songIds: number[] }[] };
const content = ({ id: _id, ...song }: SongContent & { id: number }): SongContent => song;
const chart = (title: string, artist: string, lyric: string): SongContent => ({
  ...content(seed.songs[0]),
  title,
  artist,
  body: [{ heading: "Verse 1", lines: [{ chords: "G       C", lyrics: lyric }] }],
});

type Player = Awaited<ReturnType<typeof passwordPlayer>>;

const library = async (who: Player, bandId: string) => {
  const reply = await who.call("/api/bands/library", { bandId });
  assert.equal(reply.status, 200, `${who.name} reads the band library (${JSON.stringify(reply.body)})`);
  return reply.body as BandLibrary;
};
const songIn = (lib: BandLibrary, title: string) => lib.songs.find((item) => item.song.title === title)!;
const refusal = (reply: { status: number; body: Record<string, unknown> }) => [reply.status, reply.body.error];

async function band(admin: Player, name: string, members: Player[]) {
  const bandId = (await admin.call("/api/bands/create", { name })).body.bandId as string;
  const code = (await admin.call("/api/codes", { kind: "band", bandId })).body.code as string;
  for (const member of members) assert.equal((await member.call("/api/bands/join", { code })).status, 200, `${member.name} joins ${name}`);
  return bandId;
}

async function apiChecks(base: string, origin: string) {
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const dana = await passwordPlayer(base, origin, "Dana Drums", "danadrums");
  const ann = await passwordPlayer(base, origin, "Ann Horn", "annhorn");
  const lee = await passwordPlayer(base, origin, "Lee Sax", "leesax");
  const blue = await band(terry, "The Blue Notes", [mike, dana]);
  const side = await band(mike, "Side Project", [ann, terry]);

  const chainBreaker = chart("Chain Breaker", "Terry Bass", "Break every chain tonight");
  const midnight = chart("Midnight Run", "Dana Drums", "Run till the morning light");
  const share = (who: Player, bandId: string, song: SongContent, choice: unknown, extra: Record<string, unknown> = {}) =>
    who.call("/api/bands/library/share-song", { bandId, song, choice, localId: 101, ...extra });

  assert.equal((await new Phone(base).call("/api/bands/library", { bandId: blue })).status, 401, "a signed-out phone can't read a band library");
  assert.deepEqual(refusal(await lee.call("/api/bands/library", { bandId: blue })), [403, "not-a-member"], "nor can someone outside the band");
  assert.deepEqual(refusal(await share(lee, blue, chainBreaker, "public")), [403, "not-a-member"], "or share into it");
  assert.deepEqual(refusal(await share(terry, blue, chainBreaker, null)), [400, "choice_required"], "a share with no Private or Public answer is refused");
  assert.deepEqual(refusal(await share(terry, blue, chainBreaker, "friends")), [400, "choice_required"], "and so is any other answer");
  assert.deepEqual(refusal(await share(terry, blue, { ...chainBreaker, body: "lyrics" as unknown as SongContent["body"] }, "private")), [400, "bad-request"], "a chart that isn't one is refused");
  assert.deepEqual((await library(terry, blue)).songs, [], "nothing was stored");
  pass("only members share, and only after answering Private or Public");

  const shared = await share(terry, blue, chainBreaker, "private");
  assert.equal(shared.status, 200, `Terry shares Chain Breaker into The Blue Notes as Private (${JSON.stringify(shared.body)})`);
  assert.deepEqual([shared.body.sharedAs, shared.body.canSendOn, shared.body.localId, shared.body.rev], ["private", true, null, 1], "Terry, who shared it, can still send it on");
  for (const member of [mike, dana]) {
    const seen = songIn(await library(member, blue), "Chain Breaker");
    assert.deepEqual(seen.song, { ...chainBreaker, bassNotes: [] }, `${member.name} gets the whole chart`);
    assert.deepEqual([seen.sharedByName, seen.sharedAs, seen.canSendOn, seen.localId], ["Terry Bass", "private", false, null], `${member.name} sees it is Terry's Private share and can't send it on`);
  }
  assert.deepEqual(refusal(await mike.call("/api/bands/library/copy-song", { bandId: blue, songId: shared.body.songId })), [403, "band-only"], "Mike can't copy it out into My Songs: band songs stay in the band");
  pass("a Private share can be used by every member: read, and kept in the band");

  assert.deepEqual(refusal(await share(dana, side, chainBreaker, "public")), [403, "not-a-member"], "Dana can't share it into a band she isn't in");
  assert.deepEqual((await library(ann, side)).songs, [], "Side Project still has no songs");
  const terrysOwn = await share(terry, side, chainBreaker, "public");
  assert.deepEqual([terrysOwn.status, terrysOwn.body.sharedAs], [200, "public"], "Terry, who shared it, can send it on, and he picks again");
  pass("a Private band song has no way out for a member; the person who shared it can still send it on");

  const danas = await share(dana, blue, midnight, "public");
  assert.deepEqual([danas.status, songIn(await library(mike, blue), "Midnight Run").canSendOn], [200, true], "Dana shares Midnight Run as Public, so members may send it on");
  assert.deepEqual(refusal(await mike.call("/api/bands/library/copy-song", { bandId: blue, songId: danas.body.songId })), [403, "band-only"], "even a Public band song can't be copied out into My Songs");
  pass("a band song can't be copied out to pass it on");

  for (const [earlier, earlierBand, later, laterBand, laterBandName, builtIn] of [
    [terry, blue, mike, side, "Side Project", content(seed.songs[1])],
    [mike, side, terry, blue, "The Blue Notes", content(seed.songs[2])],
  ] as const) {
    assert.equal((await share(earlier, earlierBand, builtIn, "private")).status, 200, `${earlier.name} shares the built-in ${builtIn.title} as Private`);
    const own = await share(later, laterBand, builtIn, "private");
    assert.equal(own.status, 200, `${later.name} shares the same built-in ${builtIn.title}, which every phone has, into ${laterBandName} (${JSON.stringify(own.body)})`);
    assert.equal(own.body.canSendOn, true, `and it is ${later.name}'s own to send on`);
  }
  const theMiddle = content(seed.songs[3]);
  const terrysMiddle = await share(terry, blue, theMiddle, "private");
  assert.deepEqual(refusal(await mike.call("/api/bands/library/copy-song", { bandId: blue, songId: terrysMiddle.body.songId })), [403, "band-only"], `Mike can't copy Terry's Private ${theMiddle.title} out of the band`);
  const ownMiddle = await share(mike, side, theMiddle, "public");
  assert.equal(ownMiddle.status, 200, `but his own built-in ${theMiddle.title} is still his to share after Terry shared it Private (${JSON.stringify(ownMiddle.body)})`);
  pass("a built-in song every phone has stays each player's own, whoever shared it Private first");

  const riverRoad = chart("River Road", "Ann Horn", "Down along the river road");
  assert.equal((await share(mike, side, riverRoad, "private")).status, 200, "Mike types Ann's River Road into Side Project as Private");
  const horns = await band(ann, "Horn Section", []);
  for (const [bandId, where] of [
    [horns, "her own band"],
    [side, "Side Project, beside Mike's Private copy"],
  ] as const) {
    const authors = await share(ann, bandId, riverRoad, "public");
    assert.deepEqual([authors.status, authors.body.canSendOn], [200, true], `Ann, who wrote River Road, shares it into ${where} (${JSON.stringify(authors.body)})`);
  }
  pass("a chart stays its author's to send after a bandmate shares the same chart Private");

  const openRoad = chart("Open Road", "Terry Bass", "Miles to go before the show");
  const retried = [await share(terry, blue, openRoad, "public", { shareId: "share_retry_1" }), await share(terry, blue, openRoad, "public", { shareId: "share_retry_1" })];
  assert.deepEqual(retried.map((reply) => reply.status), [200, 200], `a share sent twice with the same phone-made share id is accepted both times (${JSON.stringify(retried.map((reply) => reply.body))})`);
  assert.equal((await library(terry, blue)).songs.filter((item) => item.song.title === "Open Road").length, 1, "and the band holds one copy of it, not two");
  pass("a retried share with the same share id makes one band song");

  const [first, second] =[songIn(await library(terry, blue), "Midnight Run"), songIn(await library(terry, blue), "Chain Breaker")];
  const setlist = { bandId: blue, name: "Friday at Elks", songIds: [second.songId, first.songId], tags: ["Bar"], choice: "private", localId: 7 };
  assert.deepEqual(refusal(await terry.call("/api/bands/library/share-setlist", { ...setlist, choice: undefined })), [400, "choice_required"], "a setlist share asks Private or Public too");
  assert.deepEqual(
    refusal(await terry.call("/api/bands/library/share-setlist", { ...setlist, songIds: [second.songId, "song_nope"] })),
    [400, "not-a-band-song"],
    "a band setlist only points at band songs",
  );
  const friday = await terry.call("/api/bands/library/share-setlist", setlist);
  assert.deepEqual([friday.status, friday.body.name, friday.body.songIds, friday.body.rev], [200, "Friday at Elks", setlist.songIds, 1], "Terry shares a setlist into the band");
  const fridayForMike = (await library(mike, blue)).setlists[0];
  assert.deepEqual([fridayForMike.name, fridayForMike.sharedAs, fridayForMike.canSendOn], ["Friday at Elks", "private", false], "members see the Private setlist and can't send it on");

  const edit = (who: Player, base: number, name: string) =>
    who.call("/api/bands/library/edit-setlist", { bandId: blue, setlistId: friday.body.setlistId, base, name, songIds: setlist.songIds, tags: ["Bar"] });
  assert.deepEqual(refusal(await edit(mike, 1, "Mike's night")), [403, "not-yours"], "a member can't edit someone else's setlist");
  const racing = await Promise.all([edit(terry, 1, "Friday early"), edit(terry, 1, "Friday late")]);
  assert.deepEqual(racing.map((reply) => reply.status).sort(), [200, 409], "two edits from the same base: one is saved, the other is told it changed");
  const winner = racing.find((reply) => reply.status === 200)!.body as BandSetlist;
  const loser = racing.find((reply) => reply.status === 409)!.body;
  assert.equal(loser.error, "changed", "the late edit gets 'changed'");
  assert.deepEqual([loser.current.name, loser.current.rev], [winner.name, 2], "with the saved setlist, so the phone can show it");
  assert.deepEqual([(await library(dana, blue)).setlists[0].name], [winner.name], "and the band keeps the first edit, not the stale one");
  assert.equal((await edit(terry, 2, "Friday at Elks")).body.rev, 3, "an edit from the latest rev is saved");
  assert.deepEqual(
    refusal(await dana.call("/api/bands/library/share-setlist", { ...setlist, name: "Dana's warmup", choice: "public" })),
    [403, "not-creator"],
    "a non-creator member can't share a setlist into the band",
  );
  assert.equal((await mike.call("/api/bands/make-admin", { bandId: side, userId: terry.userId })).status, 200, "Mike makes Terry an admin of Side Project");
  const sideSong = songIn(await library(mike, side), "Chain Breaker");
  const mikesSet = (await mike.call("/api/bands/library/share-setlist", { bandId: side, name: "Mike's warmup", songIds: [sideSong.songId], tags: [], choice: "public", localId: null })).body as BandSetlist;
  const adminEdit = await terry.call("/api/bands/library/edit-setlist", { bandId: side, setlistId: mikesSet.setlistId, base: 1, name: "Warmup", songIds: [sideSong.songId], tags: [] });
  assert.deepEqual([adminEdit.status, adminEdit.body.error, (await library(mike, side)).setlists.find((item) => item.setlistId === mikesSet.setlistId)?.name], [403, "not-yours", "Mike's warmup"], "an admin is refused on another sharer's setlist, and it keeps its name");

  const songEdit = (who: Player, base: number, lyric: string) =>
    who.call("/api/bands/library/edit-song", { bandId: blue, songId: second.songId, base, song: chart("Chain Breaker", "Terry Bass", lyric) });
  assert.deepEqual(refusal(await songEdit(dana, 1, "Dana's words")), [403, "not-yours"], "a member can't edit someone else's song");
  assert.equal((await songEdit(terry, 1, "Break every chain, every night")).body.rev, 2, "Terry updates his song");
  const stale = await songEdit(terry, 1, "An older take");
  assert.deepEqual([stale.status, stale.body.current.song.body[0].lines[0].lyrics], [409, "Break every chain, every night"], "an edit from an old rev is refused with the saved song");
  const backAlley = chart("Back Alley", "Mike Keys", "Nobody walks the back alley");
  assert.equal((await share(mike, side, backAlley, "private")).status, 200, "Mike shares Back Alley into Side Project as Private");
  assert.deepEqual(refusal(await terry.call("/api/bands/library/copy-song", { bandId: side, songId: songIn(await library(terry, side), "Back Alley").songId })), [403, "band-only"], "Terry can't copy Back Alley out of Side Project");
  const staleAlley = await terry.call("/api/bands/library/edit-song", { bandId: blue, songId: second.songId, base: 1, song: backAlley });
  assert.deepEqual(
    [staleAlley.status, staleAlley.body.error, staleAlley.body.current?.rev],
    [409, "changed", 2],
    `a stale edit is told the song changed, even when it pastes in a chart Terry can't send on (${JSON.stringify(staleAlley.body)})`,
  );
  assert.equal(songIn(await library(terry, blue), "Chain Breaker").song.body[0].lines[0].lyrics, "Break every chain, every night", "and the band song is untouched");
  pass("edits check the base rev, and only the sharer edits, not even an admin");

  await terry.call("/api/bands/remove", { bandId: blue, userId: dana.userId });
  assert.deepEqual(refusal(await dana.call("/api/bands/library", { bandId: blue })), [403, "not-a-member"], "a removed member can't read the library");
  assert.deepEqual(refusal(await dana.call("/api/bands/library/copy-song", { bandId: blue, songId: second.songId })), [403, "band-only"], "or copy from it");
  assert.equal(songIn(await library(mike, blue), "Midnight Run").sharedByName, "Dana Drums", "what she shared stays with the band");
  pass("a removed member is out of the band library");
}

async function appChecks(site: Awaited<ReturnType<typeof openSite>>, base: string, origin: string) {
  const app = await appPage(site);
  const view = (name: string) =>
    app.until(`document.querySelector(".bands-sheet, .band-page")?.dataset.view === ${JSON.stringify(name)} && !document.querySelector(".bands-sheet, .band-page").textContent.includes("Loading")`, `the ${name} view`, 15000);
  const noticed = (pattern: string) => app.until(`new RegExp(${JSON.stringify(pattern)}).test(document.querySelector(".bands-notice")?.textContent ?? "")`, `the notice ${pattern}`);
  const rows = (list: string) => app.texts(`.band-library-${list} li .band-library-name`);
  const row = (list: string, name: string) =>
    `[...document.querySelectorAll(".band-library-${list} li")].find((li) => li.querySelector(".band-library-name")?.textContent.trim() === ${JSON.stringify(name)})`;
  const fitsPhone = async (what: string) => {
    const fit = await app.fits();
    assert.ok(fit.page <= WIDTH && fit.left >= 0 && fit.right <= WIDTH, `${what} fits the phone with no sideways scroll (${JSON.stringify(fit)})`);
  };
  const tab = (name: BandSectionName) => openBandSection(site, null, name);
  // The band's setlists live under Setlists > Shared with me (cook band-setlists-tab-retire); Mine's builder shares one.
  const sharedNames = () => app.texts(".shared-setlist-row .song-title");
  const inBuilder = (label: string) => `[...document.querySelectorAll(".setlist-builder button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)`;
  const builderTap = async (label: string) => {
    await app.until(`!!${inBuilder(label)}`, `${label} in the builder`, 15000);
    await site.evaluate(`${inBuilder(label)}.click()`);
    await settle();
  };
  const openShared = async (name: string) => {
    await site.evaluate(`location.hash = "#/songs"`);
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await site.evaluate(`location.hash = "#/setlists"`);
    await app.until(`!!document.querySelector(".shared-setlists[data-ready=true] .shared-setlist-row[data-name=${JSON.stringify(name).replace(/"/g, '\\"')}]")`, `${name} in Shared with me`, 20000);
    await site.evaluate(`document.querySelector(".shared-setlist-row[data-name=${JSON.stringify(name).replace(/"/g, '\\"')}]").click()`);
    await app.until(`!!document.querySelector(".shared-setlist-open .band-setlist-view")`, `${name} open`, 15000);
  };
  const typeShared = async (label: string, text: string) => {
    await site.evaluate(`[...document.querySelectorAll(".shared-setlist-open label")].find((l) => l.textContent.trim() === ${JSON.stringify(label)}).control.focus()`);
    await site.send("Input.insertText", { text });
  };
  const setField = async (by: "label" | "select", target: string, value: string) => {
    const field =
      by === "label"
        ? `[...document.querySelectorAll("[role=dialog] label, .band-page label")].find((l) => l.textContent.trim() === ${JSON.stringify(target)}).control`
        : `document.querySelector(${JSON.stringify(target)})`;
    await site.evaluate(
      `(() => { const field = ${field}; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, ${JSON.stringify(value)}); field.dispatchEvent(new Event(field.tagName === "SELECT" ? "change" : "input", { bubbles: true })); })()`,
    );
    await settle();
  };
  const pickMine = async (title: string) => {
    const picked = await site.evaluate<boolean>(
      `(() => { const row = [...document.querySelectorAll(".band-library-pick-row")].find((b) => b.firstChild.textContent === ${JSON.stringify(title)} && !b.disabled); row?.click(); return !!row; })()`,
    );
    assert.ok(picked, `${title} to pick`);
    await settle();
  };

  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys2");
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  await app.openBands();
  await view("list");
  await app.type("New band", "Porch Band");
  await app.click("Create band");
  await view("band");
  const bandId = await site.evaluate<string>(`document.querySelector(".bands-sheet, .band-page").dataset.band`);
  assert.deepEqual(await bandSectionNames(site), BAND_SECTION_NAMES, "the band screen has Songs, Chat, Gigs and Members tabs");

  const fireAway = seed.songs[0].title;
  await tab("Songs");
  assert.match(await app.text(".band-library-songs-empty"), /No songs yet/, "a new band has no songs");
  await app.click("+ Add songs");
  await app.type("Find a song", fireAway);
  await pickMine(fireAway);
  assert.equal(
    await site.evaluate<boolean>(`[...document.querySelectorAll(".band-library-share button")].find((b) => b.textContent.trim() === "Share").disabled`),
    true,
    "Share stays off until Private or Public is picked",
  );
  assert.match(await app.text(".band-library-share"), /The band gets its own copy\. Change it in the band\./, "the question says the band gets a copy");
  await app.shot(shots && `${shots}/band-library-share.png`);
  await fitsPhone("the Private or Public question");
  await app.click("Private");
  await app.click("Share");
  await noticed(`Shared ${fireAway} as Private`);
  assert.deepEqual(await rows("songs"), [fireAway], "the shared song is on the band's Songs");
  pass("Share a song asks Private or Public, then puts a copy in the band");

  const invite = await site.evaluate<string>(
    `(async () => (await (await fetch("/api/codes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "band", bandId: ${JSON.stringify(bandId)} }) })).json()).code)()`,
  );
  assert.equal((await mike.call("/api/bands/join", { code: invite })).status, 200, "Mike joins Porch Band");
  const mikesView = songIn(await library(mike, bandId), fireAway);
  assert.deepEqual([mikesView.song.body, mikesView.canSendOn], [seed.songs[0].body, false], "Mike gets Sam's whole chart, and can't send it on");
  const mikeSide = (await mike.call("/api/bands/create", { name: "Mike's Duo" })).body.bandId as string;
  assert.deepEqual(refusal(await mike.call("/api/bands/library/copy-song", { bandId, songId: mikesView.songId })), [403, "band-only"], "Mike can't copy Sam's Private song out of the band");
  assert.equal(
    (await mike.call("/api/bands/library/share-song", { bandId: mikeSide, song: mikesView.song, choice: "public", localId: 1 })).status,
    200,
    "Fire Away is a built-in every phone has, so with no copy taken Mike's own Fire Away is still his to share",
  );

  const mikesPrivate = chart("Back Porch Blues", "Mike Keys", "Sitting on the back porch");
  const mikesPublic = chart("Alley Cat", "Mike Keys", "Down the alley late");
  for (const [song, choice] of [
    [mikesPublic, "public"],
    [mikesPrivate, "private"],
  ] as const) {
    assert.equal((await mike.call("/api/bands/library/share-song", { bandId, song, choice, localId: 5 })).status, 200, `Mike shares ${song.title} as ${choice}`);
  }
  await tab("Gigs");
  await tab("Songs");
  await app.until(`document.querySelectorAll(".band-library-songs li").length === 3`, "Mike's songs on Sam's screen");
  assert.deepEqual(await rows("songs"), ["Alley Cat", "Back Porch Blues", fireAway], "songs list A-Z");
  assert.match(await site.evaluate<string>(`${row("songs", "Back Porch Blues")}.textContent`), /Mike Keys · Private/, "a Private share says who shared it and that it is Private");
  assert.equal(await site.evaluate<boolean>(`!!${row("songs", "Back Porch Blues")}.querySelector("[aria-label='Private']")`), true, "with a lock");
  await app.type("Search band songs", "porch");
  assert.deepEqual(await rows("songs"), ["Back Porch Blues"], "the search box filters band songs");
  await setField("label", "Search band songs", "");
  await setField("select", ".band-library-sort", "newest");
  assert.deepEqual(await rows("songs"), ["Back Porch Blues", "Alley Cat", fireAway], "Newest puts the latest share first");
  await app.shot(shots && `${shots}/band-library-songs.png`);
  await fitsPhone("the band's Songs");
  pass("band Songs: who shared it, a lock on Private shares, search and sort");

  assert.equal(await site.evaluate<boolean>(`[...document.querySelectorAll(".band-page button")].some((b) => b.textContent.trim() === "Save link")`), false, "no band song row has Save link");
  const porch = songIn(await library(mike, bandId), "Back Porch Blues");
  const tried = await site.evaluate<{ status: number; body: Record<string, unknown> }>(
    `fetch("/api/bands/library/copy-song", { method: "POST", headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify({ bandId, songId: porch.songId }))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
  );
  assert.deepEqual(refusal(tried), [403, "band-only"], "and Sam's direct copy-song is refused");
  assert.equal(
    await site.evaluate<number>(`JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? '{"songs":[]}').songs.filter((song) => song.title === "Back Porch Blues" || (typeof song.chordpro === "string" && song.chordpro.includes("{title: Back Porch Blues}"))).length`),
    0,
    "nothing of it is in My Songs",
  );
  pass("a band song has no Save link and a direct copy-song is 403 band-only");

  await app.openBands();
  await view("list");
  await app.click("Open");
  await view("band");
  const worship = seed.setlists[0];
  await site.evaluate(`location.hash = "#/setlists"`);
  await app.until(`!!document.querySelector(".setlists-actions") && [...document.querySelectorAll(".setlist-name-btn")].some((b) => b.textContent.trim() === ${JSON.stringify(worship.name)})`, "Mine");
  await site.evaluate(`[...document.querySelectorAll(".setlist-name-btn")].find((b) => b.textContent.trim() === ${JSON.stringify(worship.name)}).click()`);
  await builderTap("Share with a band");
  await builderTap("Porch Band");
  await builderTap("Public");
  await builderTap("Share");
  await app.until(`document.querySelector(".setlist-builder-shares")?.textContent.includes("Shared with Porch Band")`, `Shared ${worship.name} as Public`, 20000);
  await site.evaluate(`document.querySelector(".setlist-builder-close")?.click()`);
  await app.until(`!document.querySelector(".setlist-builder")`, "the builder to close");
  // Shared with me reads the band's setlists when Setlists opens, so open it again to see the share.
  await site.evaluate(`location.hash = "#/songs"`);
  await app.until(`!!document.querySelector(".song-list")`, "My Songs");
  await site.evaluate(`location.hash = "#/setlists"`);
  await app.until(`!!document.querySelector(".shared-setlists[data-ready=true] .shared-setlist-row")`, "Shared with me", 20000);
  assert.deepEqual(await sharedNames(), [worship.name], "the setlist is on the band's Setlists");
  const afterSet = await library(mike, bandId);
  const bandSet = afterSet.setlists[0];
  assert.deepEqual(
    bandSet.songIds.map((id) => afterSet.songs.find((item) => item.songId === id)!.song.title),
    worship.songIds.map((id) => seed.songs.find((song) => song.id === id)!.title),
    "every song in it was copied into the band, in order",
  );
  pass("Share a setlist copies its songs into the band and asks Private or Public");

  // A legacy band setlist (no setlist of Sam's behind it), which only its sharer edits, from Shared with me.
  const legacy = (await site.evaluate<{ setlistId: string }>(`fetch("/api/bands/library/share-setlist", { method: "POST", headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify({ bandId, name: "Porch Worship", songIds: bandSet.songIds, tags: [], choice: "public", localId: null }))} }).then((r) => r.json())`)).setlistId;
  const latest = await mike.call("/api/bands/library/edit-setlist", { bandId, setlistId: legacy, base: 1, name: "Mike's rename", songIds: bandSet.songIds, tags: [] });
  assert.equal(latest.body.error, "not-yours", "Mike can't rename Sam's setlist");
  await site.evaluate(`location.hash = ${JSON.stringify(`#/band/${bandId}?s=members`)}`);
  await view("band");
  await tab("Members");
  const mikeRow = "document.querySelectorAll('.bands-members li')[1]";
  await pickMemberAction(site, mikeRow, "Make admin");
  await answerMemberAsk(site, mikeRow, "Yes, make admin");
  await noticed("Mike Keys is now an admin\\.");
  await openShared("Porch Worship");
  await app.click("Edit", `document.querySelector(".shared-setlist-open")`);
  const renamed = await mike.call("/api/bands/library/edit-setlist", { bandId, setlistId: legacy, base: 1, name: "Sunday Worship", songIds: bandSet.songIds.slice(1), tags: ["Church"] });
  assert.deepEqual([renamed.status, renamed.body.error, (renamed.body = await site.evaluate(`fetch("/api/bands/library/edit-setlist", { method: "POST", headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify({ bandId, setlistId: legacy, base: 1, name: "Sunday Worship", songIds: bandSet.songIds.slice(1), tags: ["Church"] }))} }).then((r) => r.json())`)).name], [403, "not-yours", "Sunday Worship"], "Mike, now an admin, is refused, so Sam makes the same edit from his other phone meanwhile");
  await typeShared("Setlist name", " (late)");
  // The setlist's name is a field on its own screen, and Enter saves it (cook band-setlist-manage).
  const nameField = `document.querySelector(".shared-setlist-open .band-setlist-name-edit input")`;
  await site.evaluate(`${nameField}.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
  await app.until(`/changed it first/.test(document.querySelector(".shared-setlist-open .band-setlist-saving [role=status]")?.textContent ?? "")`, "the changed-first message");
  await app.until(`${nameField}?.value === "Sunday Worship"`, "the latest in the name field", 15000);
  assert.equal(await site.evaluate<string>(`${nameField}.value`), "Sunday Worship", "Sam's stale edit is not saved, and Sam sees Mike's version");
  assert.equal((await library(mike, bandId)).setlists.find((item) => item.setlistId === legacy)!.name, "Sunday Worship", "the server kept Mike's edit");
  await site.evaluate(`document.querySelector(".band-setlist-edit .band-setlist-handle").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))`);
  await app.until(`document.querySelector(".shared-setlist-open .band-setlist-saving [role=status]")?.textContent.trim() === "Saved"`, "Saved in the bar");
  const saved = (await library(mike, bandId)).setlists.find((item) => item.setlistId === legacy)!;
  assert.deepEqual([saved.rev, saved.songIds], [3, [renamed.body.songIds[1], renamed.body.songIds[0], ...renamed.body.songIds.slice(2)]], "an edit from the latest rev moves the song");
  // The band Setlists tab's filters went with the tab (pin list F): no Church tag chip, no Shared by me chip.
  assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".band-library-chips, .band-library-chip")`), false, "no Church tag chip: the band's filters went with the tab");
  assert.equal(await site.evaluate<boolean>(`[...document.querySelectorAll(".shared-setlist-open button")].some((b) => b.textContent.trim() === "Shared by me")`), false, "and no Shared by me chip in the view");
  await app.shot(shots && `${shots}/band-library-setlists.png`);
  await fitsPhone("the band's Setlists");
  pass("setlist edits from an old rev are refused and the phone shows the latest");

  await site.evaluate(`location.hash = ${JSON.stringify(`#/band/${bandId}?s=members`)}`);
  await view("band");
  await tab("Members");
  assert.deepEqual(await app.texts(".bands-members li > span:first-child"), ["Mike KeysAdmin", "Sam RiveraAdmin"], "Members still lists the band");
  await settle();
  assert.deepEqual(await app.errors(), [], "no page errors");
}

const apiOnly = await startApi({ PASSWORD_PEPPER });
try {
  await apiChecks(apiOnly.base, TEST_ORIGIN);
} finally {
  await apiOnly.worker.dispose();
}

let apiBase = "";
const site = await openSite(root, "check-band-library", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
try {
  await appChecks(site, base, origin);
} finally {
  await site.close();
  await worker.dispose();
}
console.log("check:band-library passed");
