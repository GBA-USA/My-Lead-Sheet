import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { passwordKey } from "../src/password.ts";

/**
 * check:band-song-edit. The player who shared a band song edits its chart from the song screen, and the save is the
 * band's row. Part 1 runs the save's outcome in Node. Part 2 is a band of three on three browser profiles and one local
 * Worker with ACCOUNT_REQUIRED on: Olive made the band, Mona shared the songs, Theo is a member.
 * `SHOTS=<dir>` saves the editor and its "changed first" state at 390 and 1280 px in both themes.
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

const WORDS = {
  noSignal: "No signal. Not saved yet.",
  changed: "Someone in the band changed it first.",
  private: "This was shared with you privately.",
  signIn: "Sign in to save. Your changes are still here.",
  gone: "That isn't in the band any more.",
  notYours: "Only the person who shared it can change it.",
  out: "You're not in this band any more.",
  other: "The band couldn't take this change. Try again.",
  later: "Saved. What you typed since isn't saved yet.",
};

// ---------------------------------------------------------------- Part 1: Node

const unitDir = mkdtempSync(join(tmpdir(), "check-band-song-edit-unit-"));
type Outcome = { kind: string; row?: { rev: number } };

await check("outcome-unit: a reply is saved, changed, not yours, a Private copy, signed out, gone or no answer", async () => {
  const out = await build({
    stdin: { contents: `export { outcomeOf } from "./src/band-song-save.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const file = join(unitDir, "save.mjs");
  writeFileSync(file, out.outputFiles[0].text);
  const { outcomeOf } = (await import(pathToFileURL(file).href)) as { outcomeOf(reply: object, sent: string[]): Outcome };
  const text = (lyric: string) => `{title: Tune}\n{key: C}\n{start_of_verse: label="VERSE 1"}\n[C]${lyric}\n{end_of_verse}`;
  const row = (lyric: string, rev: number) => ({ songId: "s", rev, song: { chordpro: text(lyric) } });
  const refusal = (status: number, reason: string, current?: object) => ({ status, reason, current });
  const mine = [text("Mine")];
  assert.deepEqual(outcomeOf({ row: row("Mine", 2) }, mine), { kind: "saved", row: row("Mine", 2) });
  assert.deepEqual(outcomeOf(refusal(409, "changed", row("Theirs", 2)), mine), { kind: "changed", row: row("Theirs", 2) });
  assert.deepEqual(outcomeOf(refusal(409, "changed", row("Mine", 2)), mine), { kind: "saved", row: row("Mine", 2) }, "this phone's own save, whose reply was lost");
  assert.deepEqual(outcomeOf(refusal(409, "changed", row("Older", 2)), [text("Older"), ...mine]), { kind: "ours", row: row("Older", 2) }, "an earlier save of this editor landed unseen");
  assert.deepEqual(outcomeOf(refusal(409, "changed"), mine).kind, "refused", "a 409 with no row is no row to replace");
  for (const [status, reason, kind] of [
    [403, "not-yours", "not-yours"],
    [403, "private_copy", "private-copy"],
    [403, "private_ancestor", "private-copy"],
    [403, "not-a-member", "out"],
    [404, "no-band", "out"],
    [404, "not-found", "gone"],
    [401, "signed-out", "signed-out"],
    [0, "offline", "no-answer"],
    [0, "timed-out", "no-answer"],
    [502, "offline", "no-answer"],
    [400, "bad-request", "refused"],
    [429, "slow-down", "refused"],
  ] as const)
    assert.equal(outcomeOf(refusal(status, reason), mine).kind, kind, `${status} ${reason}`);
});
rmSync(unitDir, { recursive: true, force: true, maxRetries: 5 });

// ---------------------------------------------------------------- Part 2: a band of three on one Worker

const chart = (title: string, first: string, tempo = 90) => ({
  title,
  artist: "The Porch",
  keyLabel: "C major",
  keyRoot: "C",
  keyMode: "major",
  keyNote: "",
  tempo,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: 200,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [
    { heading: "VERSE 1", lines: [{ chords: "C            G", lyrics: first }, { chords: "Am           F", lyrics: "Second line of the verse here" }] },
    { heading: "CHORUS", lines: [{ chords: "F            C", lyrics: "Carry it over the water now" }] },
  ],
});
const LIBRARY = "/api/bands/library";
const SAVE = `${LIBRARY}/edit-song`;
/** The set's shared key for its first song. */
const UP = 2;

/**
 * Notes each chart save, and answers the next ones as told by `__mode`: `drop` never reaches the server, `lost` lands and
 * loses the reply, `hang` never answers, `slow` holds the landed reply until `__release()`, an object is that refusal.
 */
const SPY = `(() => {
  const real = window.fetch.bind(window);
  window.__saves = []; window.__mode = null; window.__release = () => {};
  window.fetch = async (input, init) => {
    const path = new URL(typeof input === "string" ? input : (input.url ?? String(input)), location.href).pathname;
    if (path !== ${js(SAVE)}) return real(input, init);
    window.__saves.push(init.body);
    const mode = window.__mode;
    if (mode === "drop") throw new TypeError("Failed to fetch");
    if (mode === "hang") return new Promise(() => {});
    if (mode && typeof mode === "object") return new Response(JSON.stringify({ error: mode.reason }), { status: mode.status, headers: { "content-type": "application/json" } });
    const reply = await real(input, init);
    if (mode === "lost") throw new TypeError("Failed to fetch");
    if (mode === "slow") await new Promise((done) => (window.__release = done));
    return reply;
  };
})();`;

const stateDir = mkdtempSync(join(tmpdir(), "check-band-song-edit-"));
let apiBase = "";
const NAME = "check-band-song-edit";
const [ownerSite, memberSite, creatorSite] = await Promise.all([openSite(root, NAME, () => apiBase), openSite(root, `${NAME}-2`, () => apiBase), openSite(root, `${NAME}-3`, () => apiBase)]);
const origin = ownerSite.origin.replace("127.0.0.1", "localhost");
type Player = Awaited<ReturnType<typeof passwordPlayer>>;
const SHEET = "#sheet-scroll .sheet";
const FORM = "form.song-editor";
const BOX = `document.querySelector(${js(`${FORM} textarea`)})`;

async function phoneOf(on: Site) {
  const app = await appPage(on);
  await on.send("Page.addScriptToEvaluateOnNewDocument", { source: SPY });
  await on.send("Network.enable");
  const cookie = async (player: Player) => {
    const [name, ...value] = player.cookie.split("=");
    await on.send("Network.setCookie", { name, value: value.join("="), url: origin, httpOnly: true });
  };
  const open = async (hash: string) => {
    await on.send("Page.navigate", { url: "about:blank" });
    await on.send("Page.navigate", { url: `${origin}/${hash}` });
  };
  const start = async (player: Player) => {
    await cookie(player);
    await open("#/songs");
    await app.library();
    await app.until(`JSON.parse(localStorage.getItem("leadSheetsBackupV2") ?? "{}").account === ${js(player.userId)}`, `${player.name}'s backup on this phone`, 15000);
  };
  const go = (hash: string) => on.evaluate(`void (location.hash = ${js(hash)})`);
  const shows = (words: string) => app.until(`(document.querySelector(${js(SHEET)})?.innerText.replace(/\\s+/g, " ") ?? "").includes(${js(words)})`, `"${words}" on the sheet`, 15000);
  const mode = (next: unknown) => on.evaluate(`void (window.__mode = ${js(next)})`);
  const saves = () => on.evaluate<string[]>("window.__saves");
  const back = () => on.evaluate(`void document.dispatchEvent(new Event("visibilitychange"))`);
  const more = async () => {
    await on.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await app.until(`!!document.querySelector(".shell-header [role=menu]")`, "the More menu");
  };
  /** What More lets this player tap. */
  const choices = async () => {
    await more();
    const items = await on.evaluate<string[]>(`[...document.querySelectorAll(".shell-header [role=menu] [role=menuitem]")].filter((el) => !el.disabled).map((el) => el.textContent.trim())`);
    await on.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    return items;
  };
  const edit = async () => {
    await more();
    await app.click("Edit", `document.querySelector(".shell-header [role=menu]")`);
    await app.until(`!!${BOX}`, "the editor");
  };
  const box = () => on.evaluate<string>(`${BOX}?.value ?? ""`);
  const setField = async (field: string, value: string) => {
    await on.evaluate(`(() => { const el = ${field}; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${js(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await settle(120);
  };
  const retype = async (from: string, to: string) => {
    const text = await box();
    assert.ok(text.includes(from), `"${from}" is in the box (${text.slice(0, 80)})`);
    await setField(BOX, text.replace(from, to));
  };
  const bpmField = `[...document.querySelectorAll(${js(`${FORM} label`)})].find((l) => l.textContent.trim() === "BPM").control`;
  const press = (name: string) => app.click(name, `document.querySelector(${js(FORM)})`);
  const says = (words: string, ms = 8000) => app.until(`(document.querySelector(${js(FORM)})?.innerText.replace(/\\s+/g, " ") ?? "").includes(${js(words)})`, `the editor to say "${words}"`, ms);
  const quiet = async (words: string) => assert.ok(!(await app.text(FORM)).includes(words), `the editor does not say "${words}"`);
  const closed = () => app.until(`!document.querySelector(${js(FORM)})`, "the editor closed", 10000);
  /** Leaves an editor a failed case left open, so the next case starts on the page. */
  const reset = async () => {
    await mode(null);
    if (!(await on.evaluate<boolean>(`!!document.querySelector(${js(FORM)})`))) return;
    await press("Cancel");
    if (await on.evaluate<boolean>(`!!document.querySelector(${js(`${FORM} .song-editor-ask`)})`)) await press("Discard changes");
    await closed();
  };
  const signIn = async (handle: string) => {
    const sheet = `document.querySelector(".account-sheet[data-step]")`;
    await app.until(`${sheet}?.dataset.step === "start"`, "the sign-in sheet", 15000);
    await app.click("Sign in with a password", sheet);
    await app.until(`${sheet}?.dataset.step === "password"`, "the password screen");
    await app.type("Your @name", handle);
    await app.type("Password", "violet tram 42 lantern");
    await app.click("Sign in", sheet);
    // The sheet that opened by itself closes by itself. One the player opened stays on the account until they close it.
    await app.until(`!${sheet} || ${sheet}.dataset.step === "account"`, "signed in", 20000);
    await on.evaluate(`document.querySelector(".account-sheet .account-close")?.click()`);
    await app.until(`!${sheet}`, "the sign-in sheet closed");
  };
  const mySongs = () => on.evaluate<string>(`JSON.stringify(Object.keys(localStorage).filter((key) => /^leadSheets(LibraryV2|Song\\.)/.test(key)).sort().map((key) => [key, localStorage.getItem(key)]))`);
  return { on, app, open, start, go, shows, mode, saves, back, choices, edit, box, setField, retype, bpmField, press, says, quiet, closed, reset, signIn, mySongs };
}
type PhonePage = Awaited<ReturnType<typeof phoneOf>>;

const api = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1", MY_SONGS_PER_ACCOUNT: "1" }, stateDir);
apiBase = api.base;

try {
  const [one, two, three] = [await phoneOf(ownerSite), await phoneOf(memberSite), await phoneOf(creatorSite)];
  const [mona, theo, olive] = await Promise.all(
    [["Mona Lane", "monalane"], ["Theo Park", "theopark"], ["Olive Reed", "olivereed"]].map(([name, handle]) => passwordPlayer(apiBase, origin, name, handle)),
  );
  /** Mona signed in once more, as on a second phone, so ending the first session leaves this one. */
  const monaTwo = await (async () => {
    const phone = new Phone(apiBase);
    const { salt } = (await phone.call("/api/auth/password/salt", { handle: mona.handle }, { origin })).body as { salt: string };
    const reply = await phone.call("/api/auth/password/sign-in", { handle: mona.handle, key: await passwordKey("violet tram 42 lantern", salt) }, { origin });
    assert.equal(reply.status, 200, "Mona signs in on a second phone");
    const call = phone.call.bind(phone);
    phone.call = (path, body, headers = {}) => call(path, body, { origin, ...headers });
    return Object.assign(phone, { name: mona.name, handle: mona.handle, userId: mona.userId }) as Player;
  })();
  const post = (who: Player, path: string, body: object) => who.call(path, body as never, { "X-Song-Shape": "chordpro" });
  const ok = async (who: Player, path: string, body: object) => {
    const reply = await post(who, path, body);
    assert.equal(reply.status, 200, `${path} answers 200 (${js(reply.body)})`);
    return reply.body as Record<string, any>;
  };
  const band = (await ok(olive, "/api/bands/create", { name: "Porch Band" })).bandId as string;
  for (const who of [mona, theo]) await ok(who, "/api/bands/join", { code: (await ok(olive, "/api/codes", { kind: "band", bandId: band })).code });
  const share = async (title: string, first: string) => (await ok(mona, `${LIBRARY}/share-song`, { bandId: band, song: chart(title, first), choice: "public" })).songId as string;
  const paper = await share("Paper Moon Mill", "Paper moon above the mill tonight");
  const river = await share("River Bend Road", "River bends beside the road again");
  const going = await share("Going Going", "Going down to where it ends");
  const set = (await ok(olive, `${LIBRARY}/share-setlist`, { bandId: band, name: "Harbor Set", songIds: [paper, river], tags: [], choice: "private", keys: { [paper]: UP } })).setlistId as string;

  type Row = { songId: string; rev: number; song: { chordpro: string }; canEdit?: boolean };
  type SetRow = { setlistId: string; rev: number; keys: Record<string, number>; songIds: string[] };
  const library = (who: Player = monaTwo) => ok(who, LIBRARY, { bandId: band }) as Promise<{ songs: Row[]; setlists: SetRow[] }>;
  const rowOf = async (songId: string) => (await library()).songs.find((item) => item.songId === songId)!;
  const setOf = async () => (await library()).setlists.find((item) => item.setlistId === set)!;
  /** A row's words with its chords taken out. */
  const words = (row: Row) => row.song.chordpro.replace(/\[[^\]]*\]/g, "");
  /** A save from Mona's second phone. */
  const elsewhere = async (songId: string, from: string, to: string) => {
    const row = await rowOf(songId);
    assert.ok(row.song.chordpro.includes(from), `"${from}" is in the row`);
    return ok(monaTwo, SAVE, { bandId: band, songId, base: row.rev, song: { chordpro: row.song.chordpro.replace(from, to) } });
  };

  const LIVE = (index: number) => `#/live/band/${band}/${set}/${index}`;
  const SONG = (songId: string) => `#/band/${band}/song/${songId}`;
  const ref = (songId: string) => `${band}/${songId}`;
  const sheetSays = async (phone: PhonePage, hash: string, line: string) => {
    await phone.go(hash);
    await phone.shows(line);
  };

  // One after another: three first page loads at once run past their time limit on a busy machine.
  await one.start(mona);
  await two.start(theo);
  await three.start(olive);

  const readsOnly = async (phone: PhonePage, who: Player) => {
    for (const hash of [LIVE(0), SONG(paper)]) {
      await sheetSays(phone, hash, "Second line of the verse here");
      assert.deepEqual(await phone.choices(), ["Song timing"], `what ${who.name} may tap in More at ${hash}`);
    }
    const before = await rowOf(paper);
    const forced = await post(who, SAVE, { bandId: band, songId: paper, base: before.rev, song: before.song });
    assert.deepEqual([forced.status, (forced.body as { error: string }).error], [403, "not-yours"]);
    assert.deepEqual(await rowOf(paper), before, "the row is as it was");
  };
  await Promise.all([
    check("member-no-edit: a member has no Edit in More, and a forced save is 403 not-yours", () => readsOnly(two, theo)),
    check("creator-not-sharer: the band's creator has no Edit on a member's song, and a forced save is 403 not-yours", () => readsOnly(three, olive)),
  ]);

  await check("owner-edits: a lyric and the tempo reach the band's row and a member's phone, and My Songs is unchanged", async () => {
    await sheetSays(two, LIVE(0), "Second line of the verse here");
    await sheetSays(one, LIVE(0), "Second line of the verse here");
    const [before, mine] = [await rowOf(paper), await one.mySongs()];
    assert.deepEqual(await one.choices(), ["Song timing", "Edit"], "what the owner may tap in More");
    await one.edit();
    assert.equal(await one.on.evaluate("location.hash"), LIVE(0), "Edit keeps the address");
    await one.retype("Second line of the verse here", "Second line the owner rewrote");
    await one.press("Song details: Paper Moon Mill · The Porch").catch(() => one.on.evaluate(`document.querySelector(".song-editor-fold").click()`));
    await one.setField(one.bpmField, "124");
    await one.press("Save");
    await one.closed();
    await one.shows("Second line the owner rewrote");
    await one.shows("Tempo: ~124");
    const after = await rowOf(paper);
    assert.equal(after.rev, before.rev + 1, "the row's rev rose by one");
    assert.ok(words(after).includes("Second line the owner rewrote") && after.song.chordpro.includes("{tempo: 124}"), after.song.chordpro);
    assert.equal(await one.mySongs(), mine, "My Songs is unchanged");
    await two.back();
    await two.shows("Second line the owner rewrote");
    await two.shows("Tempo: ~124");
    assert.equal(await one.on.evaluate(`localStorage.getItem(${js(`leadSheetsSongDraft.${ref(paper)}.${mona.userId}`)})`), null, "no personal setting was made of the band's tempo");
    await one.go("#/bands");
    await settle(500);
    assert.equal(await one.on.evaluate(`!!document.querySelector(".version-exit")`), false, "leaving asks nothing");
    const kept = (await ok(monaTwo, "/api/backup", { since: 0, changes: [] })).rows as { key: string; value: string | null }[];
    assert.deepEqual(kept.filter((row) => row.value?.includes("owner rewrote")).map((row) => row.key), [], "none of it is in Mona's own room");
  });

  await check("key-untouched: a chart save leaves the setlist's key for the song, its order and its rev as they were", async () => {
    const before = await setOf();
    await sheetSays(one, LIVE(0), "Key: D major");
    await one.edit();
    await one.retype("Carry it over the water now", "Carry it under the water now");
    await one.press("Save");
    await one.closed();
    await one.shows("Carry it under the water now");
    await one.shows("Key: D major");
    const after = await setOf();
    assert.deepEqual(after.keys, { [paper]: UP });
    assert.deepEqual([after.rev, after.songIds], [before.rev, before.songIds]);
  });

  await check("own-settings: the owner's own tempo for the song neither opens in the editor nor lands in the band's row", async () => {
    const own = `leadSheetsSongData.${ref(paper)}`;
    await one.on.evaluate(`localStorage.setItem(${js(own)}, JSON.stringify({ tempo: 61 }))`);
    await one.open(LIVE(0));
    await one.shows("Tempo: ~61");
    await one.edit();
    assert.equal(await one.on.evaluate<string>(`${one.bpmField}.value`), "124", "the band's tempo is in the editor");
    await one.retype("Carry it under the water now", "Carry it across the water now");
    await one.press("Save");
    await one.closed();
    await one.shows("Carry it across the water now");
    assert.ok((await rowOf(paper)).song.chordpro.includes("{tempo: 124}"), "the band keeps its tempo");
    assert.equal(await one.on.evaluate(`localStorage.getItem(${js(own)})`), js({ tempo: 61 }), "and Mona keeps hers");
    await one.on.evaluate(`localStorage.removeItem(${js(own)})`);
    await one.open(LIVE(0));
    await one.shows("Tempo: ~124");
  });

  await check("held-setting: a metronome that followed the band's old tempo follows the saved one", async () => {
    await one.app.click("Nashville", `document.querySelector(".controls")`);
    await one.edit();
    await one.on.evaluate(`document.querySelector(".song-editor-fold[aria-expanded=false]")?.click()`);
    await settle();
    await one.setField(one.bpmField, "98");
    await one.press("Save");
    await one.closed();
    await one.shows("Tempo: ~98");
    await one.app.until(`document.querySelector(".controls .metronome-bpm")?.textContent.trim() === "98 bpm"`, "the metronome at 98");
    await one.app.click("Chords", `document.querySelector(".controls")`);
    await one.go("#/bands");
    await settle(400);
    assert.equal(await one.on.evaluate(`!!document.querySelector(".version-exit")`), false, "and leaving asks nothing");
  });

  await check("conflict: a second phone's save is not trampled, even one this phone has read meanwhile", async () => {
    await sheetSays(one, SONG(river), "River bends beside the road again");
    await one.edit();
    await one.retype("Second line of the verse here", "Second line from the first phone");
    await elsewhere(river, "{tempo: 90}", "{tempo: 77}");
    await one.back();
    await one.shows("Tempo: ~77");
    const theirs = await rowOf(river);
    await one.press("Save");
    await one.says(WORDS.changed);
    assert.ok((await one.box()).includes("Second line from the first phone"), "the owner's text is still in the box");
    await one.app.until(`document.querySelector('.song-editor [aria-label="The latest in the band"] .meta')?.textContent.includes("77")`, "the latest beside it");
    assert.deepEqual(await rowOf(river), theirs, "the second phone's save stands");
    const sent = (await one.saves()).length;
    await one.press("Save");
    await settle(600);
    assert.equal((await one.saves()).length, sent, "a second Save sends nothing until the owner says to replace");
    await one.press("Replace with mine");
    await one.closed();
    await one.shows("Second line from the first phone");
    const after = await rowOf(river);
    assert.equal(after.rev, theirs.rev + 1);
    assert.ok(words(after).includes("Second line from the first phone"));
  });
  await one.reset();

  await check("moved-set: the set reordered under the editor, and the save still goes to the song that was opened", async () => {
    await sheetSays(one, LIVE(0), "Paper");
    await one.edit();
    await one.retype("Carry it across the water now", "Carry it around the water now");
    const [other, held] = [await rowOf(river), await setOf()];
    await ok(olive, `${LIBRARY}/edit-setlist`, { bandId: band, setlistId: set, base: held.rev, name: "Harbor Set", songIds: [river, paper], tags: [] });
    await one.back();
    await one.shows("River");
    assert.ok((await one.box()).includes("Carry it around the water now"), "the editor stays, with its text");
    await one.press("Save");
    await one.closed();
    assert.ok(words(await rowOf(paper)).includes("Carry it around the water now"));
    assert.deepEqual(await rowOf(river), other, "the song now at that place is untouched");
  });
  await one.reset();

  await check("no-signal: Try again sends the same save, and it lands once", async () => {
    await sheetSays(one, SONG(paper), "Carry it around the water now");
    const before = await rowOf(paper);
    await one.edit();
    await one.retype("Carry it around the water now", "Carry it home along the water");
    await one.on.evaluate("void (window.__saves = [])");
    await one.mode("drop");
    await one.press("Save");
    await one.says(WORDS.noSignal);
    assert.deepEqual(await rowOf(paper), before);
    await one.mode(null);
    await one.press("Try again");
    await one.closed();
    const sent = await one.saves();
    assert.equal(sent.length, 2);
    assert.equal(sent[1], sent[0], "the same request");
    assert.equal((await rowOf(paper)).rev, before.rev + 1);
  });
  await one.reset();

  await check("no-signal: a save that landed unseen raises the rev once, and reads as saved on Try again", async () => {
    const before = await rowOf(paper);
    await one.edit();
    await one.retype("Carry it home along the water", "Carry it down along the water");
    await one.mode("lost");
    await one.press("Save");
    await one.says(WORDS.noSignal);
    assert.equal((await rowOf(paper)).rev, before.rev + 1, "it landed");
    await one.mode(null);
    await one.press("Try again");
    await one.closed();
    await one.shows("Carry it down along the water");
    assert.equal((await rowOf(paper)).rev, before.rev + 1, "once, not twice");
  });
  await one.reset();

  await check("no-signal: more typed after an unseen save is not called someone else's change", async () => {
    const before = await rowOf(paper);
    await one.edit();
    await one.retype("Carry it down along the water", "Carry it up along the water");
    await one.mode("lost");
    await one.press("Save");
    await one.says(WORDS.noSignal);
    await one.mode(null);
    await one.retype("Carry it up along the water", "Carry it far along the water");
    await one.press("Try again");
    await one.closed();
    const after = await rowOf(paper);
    assert.ok(words(after).includes("Carry it far along the water"));
    assert.equal(after.rev, before.rev + 2);
  });
  await one.reset();

  await check("no-signal: a reply that never comes ends in Try again, with no control locked", async () => {
    await one.edit();
    await one.retype("Carry it far along the water", "Carry it slow along the water");
    await one.mode("hang");
    await one.press("Save");
    const locked = () => one.on.evaluate<string[]>(`[...document.querySelectorAll(${js(`${FORM} button, ${FORM} input, ${FORM} select, ${FORM} textarea`)})].filter((el) => el.matches(":disabled")).map((el) => el.textContent.trim() || el.id)`);
    assert.deepEqual(await locked(), ["Saving…"], "only Save waits");
    await one.says(WORDS.noSignal, 20000);
    assert.deepEqual(await locked(), []);
    await one.mode(null);
    await one.press("Try again");
    await one.closed();
    assert.ok(words(await rowOf(paper)).includes("Carry it slow along the water"));
  });
  await one.reset();

  await check("typed-on: what is typed while a save is out stays in the editor when the save lands", async () => {
    const before = await rowOf(paper);
    await one.edit();
    await one.retype("Carry it slow along the water", "Carry it once along the water");
    await one.mode("slow");
    await one.press("Save");
    await one.retype("Carry it once along the water", "Carry it twice along the water");
    for (const end = Date.now() + 8000; (await rowOf(paper)).rev === before.rev; await settle(100)) assert.ok(Date.now() < end, "the save lands");
    await one.on.evaluate("window.__release()");
    await one.says(WORDS.later);
    assert.ok((await one.box()).includes("Carry it twice along the water"));
    await one.mode(null);
    await one.press("Save");
    await one.closed();
    const after = await rowOf(paper);
    assert.ok(words(after).includes("Carry it twice along the water"));
    assert.equal(after.rev, before.rev + 2);
  });
  await one.reset();

  await check("no-change: Save with nothing changed closes the editor and sends nothing", async () => {
    await one.edit();
    const sent = (await one.saves()).length;
    await one.press("Save");
    await one.closed();
    assert.equal((await one.saves()).length, sent);
  });
  await one.reset();

  await check("private-paste: a chart Mona holds as a Private copy is refused with the Private words", async () => {
    await ok(theo, "/api/friends/request", { handle: mona.handle });
    await ok(monaTwo, "/api/friends/accept", { userId: theo.userId });
    const secret = { ...chart("Kept Quiet", "Nobody else should ever see this"), body: [{ heading: "VERSE 1", lines: [{ chords: "Em           D", lyrics: "Nobody else should ever see this" }] }] };
    const id = () => crypto.randomUUID().replace(/-/g, "").slice(0, 22);
    await ok(theo, "/api/chat/send-song", { userId: mona.userId, msgId: id(), shareId: id(), song: secret, versions: [], data: null, choice: "private" });
    const before = await rowOf(paper);
    await one.edit();
    await one.setField(BOX, "VERSE 1\nEm           D\nNobody else should ever see this");
    await one.press("Save");
    await one.says(WORDS.private);
    assert.ok((await one.box()).includes("Nobody else should ever see this"), "the text stays");
    assert.deepEqual(await rowOf(paper), before);
  });
  await one.reset();

  await check("refusals: each other answer shows its own words and keeps the text", async () => {
    await one.edit();
    await one.retype("Carry it twice along the water", "Carry it never along the water");
    for (const [status, reason, line] of [
      [403, "not-yours", WORDS.notYours],
      [403, "not-a-member", WORDS.out],
      [400, "bad-request", WORDS.other],
      [503, "offline", WORDS.noSignal],
    ] as const) {
      await one.mode({ status, reason });
      await one.press((await one.app.text(FORM)).includes(WORDS.noSignal) ? "Try again" : "Save");
      await one.says(line);
      assert.ok((await one.box()).includes("Carry it never along the water"));
    }
  });
  await one.reset();

  await check("removed-mid-edit: the song left the band under the editor, which keeps the text and says so on Save", async () => {
    await sheetSays(one, SONG(going), "Going down to where it ends");
    await one.edit();
    await one.retype("Going down to where it ends", "Going up to where it starts");
    await ok(monaTwo, `${LIBRARY}/unshare-song`, { bandId: band, songId: going });
    await one.back();
    await one.app.until(`!!document.querySelector(".missing")`, "the page without the song", 15000);
    assert.ok((await one.box()).includes("Going up to where it starts"), "the editor stays, with its text");
    await one.press("Save");
    await one.says(WORDS.gone);
  });
  await one.reset();

  await check("reload: an unsaved change is offered again on the song, and still knows a second phone saved since", async () => {
    await one.open(SONG(river));
    await one.shows("Second line from the first phone");
    await one.edit();
    await one.retype("Second line from the first phone", "Second line kept over a reload");
    // Replace with mine put the owner's whole chart back, tempo and all.
    await elsewhere(river, "{tempo: 90}", "{tempo: 71}");
    const theirs = await rowOf(river);
    await one.open(SONG(river));
    await one.shows("Tempo: ~71");
    await one.app.until(`!!document.querySelector(".kept-note")`, "the note of an unsaved change");
    await one.app.click("Keep editing", `document.querySelector(".kept-note")`);
    await one.app.until(`!!${BOX}`, "the editor");
    assert.ok((await one.box()).includes("Second line kept over a reload"));
    await one.says(WORDS.changed);
    await one.press("Save");
    await settle(400);
    assert.deepEqual(await rowOf(river), theirs, "Save alone does not replace it");
    await one.press("Replace with mine");
    await one.closed();
    assert.ok(words(await rowOf(river)).includes("Second line kept over a reload"));
    await settle(400);
    assert.equal(await one.on.evaluate(`!!document.querySelector(".kept-note")`), false, "nothing is left to keep");
  });
  await one.reset();

  await check("signed-out-mid-edit: Save says to sign in, on the song and in Live, and the text is there after sign-in", async () => {
    for (const [hash, songId, from, to] of [
      [SONG(river), river, "Second line kept over a reload", "Second line kept over a sign-in"],
      [LIVE(1), paper, "Carry it twice along the water", "Carry it past the sign-in sheet"],
    ] as const) {
      await sheetSays(one, hash, from);
      const before = await rowOf(songId);
      await one.edit();
      await one.retype(from, to);
      await one.on.send("Network.clearBrowserCookies");
      await one.press("Save");
      await one.says(WORDS.signIn);
      assert.deepEqual(await rowOf(songId), before);
      if (hash === LIVE(1)) await one.press("Sign in");
      await one.signIn(mona.handle);
      assert.ok((await one.box()).includes(to), "the text is still in the editor");
      await one.quiet(WORDS.signIn);
      await one.press("Save");
      await one.closed();
      assert.equal((await rowOf(songId)).rev, before.rev + 1);
      await one.shows(to);
    }
  });
  await one.reset();

  await check("account-switch: another player signs in over the open editor, sees none of its text, and it is back for its owner", async () => {
    const line = "Mona wrote this and nobody else";
    await sheetSays(one, SONG(river), "Second line kept over a sign-in");
    await one.edit();
    await one.retype("Second line kept over a sign-in", line);
    await one.on.send("Network.clearBrowserCookies");
    await one.press("Save");
    await one.signIn(olive.handle);
    await one.closed();
    await one.shows("Second line kept over a sign-in");
    assert.equal(await one.on.evaluate<boolean>(`document.body.innerText.includes(${js(line)}) || !!document.querySelector(".kept-note")`), false);
    assert.deepEqual(await one.choices(), ["Song timing"], "and has no Edit");
    await one.on.send("Network.clearBrowserCookies");
    await one.open(SONG(river));
    await one.signIn(mona.handle);
    await one.app.until(`!!document.querySelector(".kept-note")`, "Mona's change offered to her again", 15000);
    await one.app.click("Keep editing", `document.querySelector(".kept-note")`);
    await one.app.until(`!!${BOX}`, "the editor");
    assert.ok((await one.box()).includes(line));
  });
  await one.reset();

  await check("widths: the editor, plain and with the latest beside it, fits 360 to 1280 px in both themes, 44 px tap boxes", async () => {
    const bad: string[] = [];
    const measure = async (label: string, area: string, at: string) => {
      for (const width of [360, 390, 768, 884, 1024, 1280]) {
        await one.on.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 1024 });
        for (const theme of ["day", "stage"]) {
          await one.on.evaluate(`document.documentElement.dataset.theme = ${js(theme)}; document.querySelector(${js(at)}).scrollIntoView({ block: "end" }); new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
          bad.push(
            ...(await one.on.evaluate<string[]>(`(() => {
              const out = document.documentElement.scrollWidth > innerWidth + 1 ? ["scrolls sideways"] : [];
              for (const el of document.querySelectorAll(${js(area)})) {
                const box = el.getBoundingClientRect();
                if (!box.width) { out.push("hidden: " + el.className); continue; }
                if (el.tagName === "BUTTON" && (box.height < 43.5 || box.width < 43.5)) out.push("small: " + el.textContent.trim().slice(0, 24) + " " + Math.round(box.width) + "x" + Math.round(box.height));
                if (box.right > innerWidth + 1 || box.left < 0) out.push("off screen: " + el.textContent.trim().slice(0, 24));
              }
              return out;
            })()`)).map((what) => `${label} @${width} ${theme}: ${what}`),
          );
          if (shots && (width === 390 || width === 1280)) await one.app.shot(join(shots, `${label}-${width}-${theme}.png`));
        }
      }
      await one.on.evaluate(`void delete document.documentElement.dataset.theme`);
      await one.on.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    };
    await sheetSays(one, SONG(paper), "Carry it past the sign-in sheet");
    await one.edit();
    await one.retype("Carry it past the sign-in sheet", "Carry it to every width we have");
    await measure("editor", `${FORM}, ${FORM} .song-data-actions button`, `${FORM} .song-data-actions`);
    await elsewhere(paper, "{tempo: 98}", "{tempo: 87}");
    await one.press("Save");
    await one.says(WORDS.changed);
    await measure("changed", `${FORM}, ${FORM} [role=alert], ${FORM} [role=alert] button, ${FORM} [aria-label="The latest in the band"], ${FORM} .song-data-actions button`, `${FORM} .song-data-actions`);
    assert.deepEqual(bad, [], bad.slice(0, 6).join("; "));
  });
  await one.reset();

  await check("no page errors", async () => assert.deepEqual([...(await one.app.errors()), ...(await two.app.errors()), ...(await three.app.errors())], []));
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await Promise.all([ownerSite.close(), memberSite.close(), creatorSite.close()]);
  await api.worker.dispose().catch(() => {});
  rmSync(stateDir, { recursive: true, force: true, maxRetries: 5 });
}

if (failed > 0) {
  console.log(`check:band-song-edit: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-song-edit passed");
process.exit(0);
