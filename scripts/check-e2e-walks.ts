import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { existingLibrary, newPhones, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openHeadless, type Headless } from "./headless.ts";
import { todayPlus } from "./gig-dates.ts";
import { BAND_SECTION_NAMES, type BandSectionName, bandSectionNames, bandSectionSelected, openBandSection } from "./nav-band.ts";
import { leaveScreen, openSection } from "./nav-shell.ts";

/**
 * Four end-to-end walks of the main player paths, each at Galaxy Z Fold 7 folded (344x882) and unfolded (884x1104)
 * sizes, mobile touch, on the real app against the real Worker. Every step presses the real control by its accessible
 * name through the test driver (`VITE_GROOVIST_TEST=1`) and settles through `idle()`; nothing sleeps.
 *
 *   1. Start: a new phone sees the sign-in wall with no close button, then a player signs in with a password (the route
 *      `check:password` uses) and the song list shows. Twins: a wrong password is refused; an offline start shows the
 *      sign-in wall with the offline note and Try again.
 *   2. Song: a made-up song opens with its title, chords and lyrics, and a reload keeps it. Twin: an unknown song link
 *      fails kindly.
 *   3. Setlist: a setlist of three songs is built, one is reordered, it is saved and the page reloaded, and storage holds
 *      the same order. Twin: a setlist with no name is refused and nothing is stored.
 *   4. Live: Live starts from that setlist, steps to the next song and ends, with no error text. Twin: an empty setlist
 *      cannot start Live.
 *   5. Band: from the Bands tab a new band is made and opens on Members; a bandmate joins; Songs, Setlists, Chat, Gigs
 *      and Members each show their own section (Walk Set shared in, a chat line sent, no gigs yet, both members); a gig
 *      is planned from Gigs through the setlist and sent; a second plan is cancelled; Back leaves to the Bands list,
 *      the band is opened again and, after a reload, Gigs and the server hold the one gig as sent. Twin: a signed-out
 *      visitor opening the band's invite link sees the sign-in wall with no close button, nothing of the band, and
 *      joins once after sign-in.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

type Size = { name: string; width: number; height: number };
const SIZES: Size[] = [
  { name: "Fold 7 folded 344x882", width: 344, height: 882 },
  { name: "Fold 7 unfolded 884x1104", width: 884, height: 1104 },
];

const PASSWORD = "violet tram 42 lantern";
const WRONG_PASSWORD = "violet tram 42 lanterns";
const OFFLINE_NOTE = "Can't reach the server. Check your connection and try again.";
const WRONG_NOTE = "That @name and password don't match. Check both and try again.";
const SET_NAME = "Walk Set";
const NO_BANDS = "No bands yet. Make one, or scan a bandmate's code.";
const GIG = { name: "Walk Night at the Mill", date: todayPlus(7) };
const CHAT_LINE = "Walk band: soundcheck at six";

/** Made-up songs: invented titles and lyrics, never real ones. */
const SONGS = [
  { title: "Alder Lantern Walk", lyric: "Alder lantern by the gate", second: "Tin cups ringing late" },
  { title: "Birch Kettle Walk", lyric: "Birch kettle on the stove", second: "Window fog and cloves" },
  { title: "Cedar Ladder Walk", lyric: "Cedar ladder to the loft", second: "Feet are quick and soft" },
];
const chartOf = (song: (typeof SONGS)[number]) =>
  ["VERSE 1", "G       C", song.lyric, "D       G", song.second, "", "CHORUS", "C       G", "Sing the walking chorus"].join("\n");

let failed = 0;
const times: { walk: string; size: string; seconds: number }[] = [];
async function check(name: string, size: Size, run: () => Promise<void>) {
  const label = `${name} @ ${size.name}`;
  const start = performance.now();
  try {
    await run();
    console.log(`ok   ${label}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${label}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
    // What the player had in front of them, so a red walk says where it stopped.
    const seen = await page
      ?.evaluate<string>(`location.hash + " | " + [...document.querySelectorAll("button, a[href]")].filter((el) => el.getClientRects().length).map((el) => (el.getAttribute("aria-label") ?? el.textContent).trim()).slice(0, 16).join(", ")`)
      .catch(() => "");
    if (seen) console.log(`     on screen: ${seen}`);
  } finally {
    times.push({ walk: name, size: size.name, seconds: (performance.now() - start) / 1000 });
  }
}

let apiBase = "";
let page: Headless | null = null;
let worker: Awaited<ReturnType<typeof startApi>>["worker"] | null = null;

try {
  page = await openHeadless(root, { name: "check-e2e-walks", apiBase: () => apiBase, width: SIZES[0].width, height: SIZES[0].height, mobile: true });
  const p = page;
  await newPhones(p.site);
  // The Worker's sign-in cookie and Origin check want the app on localhost, as every other sign-in check runs it.
  const origin = p.origin.replace("127.0.0.1", "localhost");
  const api = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
  worker = api.worker;
  apiBase = api.base;

  const hash = async () => (await p.route.current()).hash;
  const signedInMark = () => p.evaluate<string | null>(`localStorage.getItem("leadSheetsSignedIn")`);
  const noErrors = async (what: string) => {
    assert.deepEqual(await p.ui.alerts(), [], `${what}: no error text on screen`);
    assert.deepEqual(await p.errors(), [], `${what}: no page errors`);
  };

  /** A phone that never ran the app: no storage, no cookies, at this size, on the song list. A new query makes it a full load. */
  let loads = 0;
  const fresh = async (size: Size) => {
    await p.site.send("Network.clearBrowserCookies");
    await p.site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await p.setViewport(size.width, size.height, true);
    await p.goto(`${origin}/?walk=${(loads += 1)}#/songs`);
  };

  /** Sign in with a password from the sign-in wall (or from Settings if already in the app): the route `check:password` uses. */
  const signIn = async (handle: string, password: string) => {
    if ((await count(".account-sheet[data-step=start]")) === 0) {
      await p.ui.press("Settings", { within: ".shell-header" });
      await p.ui.press("Sign in", { within: ".settings [role=group][aria-label=Account]" });
      await p.ui.until(".account-sheet[data-step=start]");
    }
    await p.ui.press("Sign in with a password", { within: ".account-sheet" });
    await p.ui.until(".account-sheet[data-step=password]");
    await p.ui.fill("Your @name", handle, { within: ".account-sheet" });
    await p.ui.fill("Password", password, { within: ".account-sheet" });
    await p.ui.press("Sign in", { within: ".account-sheet" });
    await p.ui.until(".shell-header, .account-sheet[data-step=account], .account-sheet [role=alert]");
  };

  /** Closes the account sheet and Settings if open, back to the song list. */
  const backToSongs = async () => {
    if ((await count(".account-sheet[data-step]")) > 0) await p.ui.press("Close", { within: ".account-sheet" });
    if ((await count(".settings")) > 0) await leaveScreen(p);
    assert.equal(await hash(), "#/songs", "Back from Settings lands on the song list");
  };

  /** The words of every visible `selector`, as written. */
  const shownTexts = (selector: string) =>
    p.evaluate<string[]>(`[...document.querySelectorAll(${js(selector)})].filter((el) => el.getClientRects().length > 0).map((el) => el.textContent.trim())`);
  const count = (selector: string) => p.evaluate<number>(`document.querySelectorAll(${js(selector)}).length`);

  /**
   * Which band sections are on screen, each by what only it shows: Songs its "Band songs stay here." note, Chat the inline
   * band room, Gigs its gig cards or "No gigs planned yet.", Members the list. The band's setlists are under Setlists.
   */
  const bandSectionsShown = () =>
    p.evaluate<string[]>(`(() => {
      const page = document.querySelector(".band-page");
      if (!page) return [];
      const shown = (el) => el.getClientRects().length > 0;
      const any = (selector) => [...page.querySelectorAll(selector)].some(shown);
      const worded = (selector, words) => [...page.querySelectorAll(selector)].some((el) => shown(el) && el.textContent.trim() === words);
      const marks = {
        Setlists: any(".band-setlists, .band-setlists-empty"),
        Songs: any(".band-library-stay"),
        Chat: any(".room[data-inline]"),
        Gigs: any(".gig-card[data-gig]") || worded(".account-note", "No gigs planned yet."),
        Members: any(".bands-members"),
      };
      return Object.keys(marks).filter((name) => marks[name]);
    })()`);

  const songRows = () => p.evaluate<number>(`[...document.querySelectorAll(".song-list a.song-row[href]")].filter((a) => a.getClientRects().length > 0).length`);

  for (const size of SIZES) {
    const tag = size.width <= 400 ? "fold" : "open";
    const handle = `walk${tag}${size.width}`;
    const player = await passwordPlayer(apiBase, origin, `Walk ${tag}`, handle);
    // The player has one song on the server already, so what walk 1 lists on a new phone came with the account.
    const own = { ...(JSON.parse((await existingLibrary()).text) as { songs: object[] }).songs[0], id: 501, title: `Walk Opener ${tag}` };
    const kept = await player.call("/api/backup", { since: 0, changes: [{ key: "leadSheetsSong.501", kind: "library", value: js({ item: own }), base: 0 }] });
    assert.equal(kept.status, 200, `the player's song is kept (${js(kept.body)})`);
    const songRefs: string[] = [];
    let setlistId = -1;

    // -------------------------------------------------------------------------------------------- walk 1: Start
    await check("walk 1 start twin: offline start shows the sign-in wall with the offline note and Try again", size, async () => {
      await fresh(size);
      await p.site.send("Network.enable");
      await p.site.send("Network.setBlockedURLs", { urls: ["*/api/*"] });
      try {
        await p.reload({ hash: "#/songs" });
        await p.ui.until(".account-sheet[data-step=start]");
        await p.ui.until(".account-sheet", OFFLINE_NOTE);
        assert.equal(await count(".account-sheet[data-step] .account-close"), 0, "offline, the sign-in wall has no close button");
        assert.equal(await count(".shell-header"), 0, "offline, nothing of the app shows behind the wall");
        assert.equal(await songRows(), 0, "offline, no song list shows behind the wall");
        assert.ok((await p.ui.text(".account-sheet")).includes(OFFLINE_NOTE), "the sign-in wall shows the offline note");
        assert.ok(
          await p.evaluate<boolean>(`[...document.querySelectorAll(".account-sheet button")].some((b) => b.textContent.trim() === "Try again")`),
          "the sign-in wall offers Try again",
        );
        assert.equal(await signedInMark(), null, "nothing signs in while offline");
      } finally {
        await p.site.send("Network.setBlockedURLs", { urls: [] });
        await p.site.send("Network.disable");
      }
    });

    await check("walk 1 start twin: wrong password refused", size, async () => {
      await fresh(size);
      await signIn(handle, WRONG_PASSWORD);
      assert.deepEqual(await p.ui.alerts(), [WRONG_NOTE], "a wrong password is refused in plain words");
      assert.equal(await p.evaluate<string>(`document.querySelector(".account-sheet")?.dataset.step ?? ""`), "password", "the sheet stays on the password step");
      assert.equal(await signedInMark(), null, "the phone is not signed in");
      assert.equal((await p.evaluate<number>(`document.querySelectorAll('.account-sheet input[type=password]').length`)) > 0, true, "the password field is still there to try again");
    });

    await check("walk 1 start", size, async () => {
      await fresh(size);
      await p.ui.until(".account-sheet[data-step=start]");
      assert.equal(await count(".account-sheet[data-step] .account-close"), 0, "login wall: no close button on the sign-in screen");
      assert.equal(await count(".shell-header"), 0, "login wall: nothing of the app behind the sign-in screen");
      assert.equal(await songRows(), 0, "login wall: no songs show before sign-in");
      await signIn(handle, PASSWORD);
      assert.deepEqual(await p.ui.alerts(), [], "the right password is not refused");
      await backToSongs();
      assert.equal(await signedInMark(), player.userId, "the phone is signed in as the player");
      await p.ui.until(".song-list a.song-row[href]");
      assert.deepEqual((await p.songs.list()).map((song) => song.title), [own.title], "the song list shows the player's own song and no other");
      assert.equal(await songRows(), 1, "in one row on screen");
      await noErrors("start");
    });

    // -------------------------------------------------------------------------------------------- walk 2: Song
    await check("walk 2 song", size, async () => {
      for (const song of SONGS) {
        // Saving a new song opens it, so each one starts from the My Songs tab.
        await openSection(p, "songs");
        assert.equal(await hash(), "#/songs", "the My Songs tab opens the list");
        await p.edit.openNew();
        await p.edit.set({ title: song.title, artist: "Walk Trio", chart: chartOf(song) });
        const saved = await p.edit.save();
        assert.equal(saved.ok, true, `${song.title} saves (${js(saved)})`);
      }
      const listed = await p.songs.list();
      for (const song of SONGS) {
        const found = listed.find((item) => item.title === song.title);
        assert.ok(found, `${song.title} is stored`);
        songRefs.push(found.ref);
      }
      const opened = await p.songs.open(songRefs[0]);
      const songHash = await hash();
      assert.equal(songHash, `#/song/${opened.id}`, "the song opens at its own address");
      const sheet = async () => ({
        title: await p.ui.text("article.sheet .sheet-name"),
        chords: await p.ui.text("article.sheet .chords"),
        lyrics: await p.ui.text("article.sheet .lyrics"),
      });
      const shown = await sheet();
      assert.equal(shown.title, SONGS[0].title, "the sheet shows the title");
      assert.match(shown.chords, /\bG\b.*\bC\b/, "the sheet shows the chords");
      assert.ok(shown.lyrics.includes(SONGS[0].lyric), "the sheet shows the lyrics");
      await p.reload();
      assert.equal(await hash(), songHash, "a reload keeps the same song address");
      assert.deepEqual(await sheet(), shown, "a reload shows the same song");
      await noErrors("song");
    });

    await check("walk 2 song twin: unknown song link fails kindly", size, async () => {
      await p.reload({ hash: "#/song/987654" });
      assert.equal((await p.ui.text(".missing p")).trim(), "That song isn't in this library.", "an unknown song says so in plain words");
      assert.equal(await p.evaluate<number>(`document.querySelectorAll("article.sheet").length`), 0, "no sheet for a song that is not there");
      await p.ui.press("Back to My Songs", { within: ".missing" });
      assert.equal(await hash(), "#/songs", "the way back lands on the song list");
      assert.ok((await songRows()) > 0, "and the list shows");
      await noErrors("unknown song");
    });

    // -------------------------------------------------------------------------------------------- walk 3: Setlist
    await check("walk 3 setlist twin: a setlist with no name is refused", size, async () => {
      await p.route.go("#/setlists");
      await p.ui.press("+ New setlist");
      await p.ui.fill("Setlist name", "   ", { within: "[role=dialog]" });
      await p.ui.press("Save", { within: "[role=dialog]" });
      assert.deepEqual(await p.ui.alerts(), ["Give the setlist a name."], "a blank name is refused in plain words");
      assert.equal((await p.saved.setlists()).length, 0, "nothing is stored");
      await p.ui.press("Close", { within: "[role=dialog]" });
      assert.equal(await p.evaluate<number>(`document.querySelectorAll("[role=dialog]").length`), 0, "the sheet closes");
    });

    await check("walk 3 setlist", size, async () => {
      assert.equal(songRefs.length, SONGS.length, "walk 2 made the songs");
      await p.route.go("#/setlists");
      await p.ui.press("+ New setlist");
      await p.ui.fill("Setlist name", SET_NAME, { within: "[role=dialog]" });
      await p.ui.press("Save", { within: "[role=dialog]" });
      await p.ui.until("[role=dialog] .setlist-builder-footer");
      await p.ui.press("+ Add songs", { within: "[role=dialog]" });
      for (const song of SONGS) await p.ui.press(song.title, { within: "[role=dialog]", role: "checkbox", match: "start" });
      await p.ui.press("Add", { within: "[role=dialog]" });
      const built = await p.saved.setlists();
      assert.deepEqual(built.map((s) => [s.name, s.titles]), [[SET_NAME, SONGS.map((s) => s.title)]], "the three songs are in the setlist in the order picked");
      await p.ui.key(`Reorder ${SONGS[2].title}`, "ArrowUp", { within: "[role=dialog]" });
      const want = [SONGS[0].title, SONGS[2].title, SONGS[1].title];
      assert.deepEqual(
        await p.evaluate<string[]>(`[...document.querySelectorAll("[role=dialog] .setlist-builder-handle")].map((b) => b.getAttribute("aria-label").replace(/^Reorder /, ""))`),
        want,
        "the builder shows the new order",
      );
      await p.ui.press("Close", { within: "[role=dialog]" });
      await p.reload({ hash: "#/setlists" });
      const stored = await p.saved.setlists();
      assert.deepEqual(stored.map((s) => [s.name, s.titles]), [[SET_NAME, want]], "after a reload, storage holds the same order");
      setlistId = stored[0].id;
      assert.deepEqual(
        await p.evaluate<string[]>(`[...document.querySelectorAll(${js(`section.setlist[aria-label="${SET_NAME}"] li .song-title`)})].map((el) => el.textContent.trim())`),
        want,
        "and the Setlists tab lists it in that order",
      );
      await noErrors("setlist");
    });

    // -------------------------------------------------------------------------------------------- walk 4: Live
    await check("walk 4 live", size, async () => {
      assert.ok(setlistId >= 0, "walk 3 saved the setlist");
      await p.route.go("#/setlists");
      await p.ui.press("Live", { within: `section.setlist[aria-label="${SET_NAME}"]` });
      assert.equal(await hash(), `#/live/${setlistId}/0`, "Live starts at the first song");
      assert.equal(await p.ui.text("article.sheet .sheet-name"), SONGS[0].title, "Live shows the first song");
      await p.ui.press("Next song", { within: ".live-nav" });
      assert.equal(await hash(), `#/live/${setlistId}/1`, "Next steps to the second song");
      assert.equal(await p.ui.text("article.sheet .sheet-name"), SONGS[2].title, "Live shows the reordered second song");
      await p.ui.press("Next song", { within: ".live-nav" });
      assert.equal(await hash(), `#/live/${setlistId}/2`, "Next steps to the last song");
      await assert.rejects(p.ui.press("Next song", { within: ".live-nav" }), /Next song is disabled/, "a tap past the last song does nothing: Next is off");
      assert.equal(await hash(), `#/live/${setlistId}/2`, "and Live stays on the last song");
      await noErrors("live");
      await leaveScreen(p);
      assert.equal(await hash(), "#/setlists", "ending Live returns to Setlists");
      assert.equal(await p.evaluate<number>(`document.querySelectorAll(".live-nav").length`), 0, "the Live bar is gone");
      assert.equal(await p.evaluate<number>(`document.querySelectorAll(".missing").length`), 0, "no missing-setlist note");
      await noErrors("end live");
    });

    await check("walk 4 live twin: empty setlist cannot start Live", size, async () => {
      await p.route.go("#/setlists");
      await p.ui.press("+ New setlist");
      await p.ui.fill("Setlist name", "Walk Empty", { within: "[role=dialog]" });
      await p.ui.press("Save", { within: "[role=dialog]" });
      await p.ui.until("[role=dialog] .setlist-builder-footer");
      await p.ui.press("Close", { within: "[role=dialog]" });
      await p.ui.press("Live", { within: `section.setlist[aria-label="Walk Empty"]` });
      assert.match(await hash(), /^#\/live\/\d+\/0$/, "the Live link opens");
      assert.equal((await p.ui.text(".missing p")).trim(), "This setlist is empty.", "an empty setlist says so");
      assert.equal(await p.evaluate<number>(`document.querySelectorAll("article.sheet, .live-nav").length`), 0, "no sheet and no Live bar to step through");
      await p.ui.press("Back to Setlists", { within: ".missing" });
      assert.equal(await hash(), "#/setlists", "the way back lands on Setlists");
      await noErrors("empty setlist");
    });

    // -------------------------------------------------------------------------------------------- walk 5: Band
    const bandName = `Walk Band ${tag}`;
    const mate = await passwordPlayer(apiBase, origin, `Walk Mate ${tag}`, `walkmate${tag}${size.width}`);
    const setOrder = [SONGS[0].title, SONGS[2].title, SONGS[1].title];
    let bandId = "";
    let bandLink = "";
    const onBandAt = async (section: string) =>
      assert.equal(await hash(), section === "setlists" ? `#/band/${bandId}` : `#/band/${bandId}?s=${section}`, `the band page is on ${section}`);
    /** Opens a section and checks the address, data-section and that only that section is on screen. */
    const visit = async (label: BandSectionName) => {
      await openBandSection(p, bandId, label);
      await onBandAt(label.toLowerCase());
      assert.equal(await p.evaluate<boolean>(bandSectionSelected(bandId, label)), true, `${label} is the open section`);
      assert.deepEqual(await bandSectionsShown(), [label], `${label} shows its own section and no other`);
    };
    const bandNotice = () => p.ui.text(".band-page .bands-notice");
    const gigCards = () => p.evaluate<string[]>(`[...document.querySelectorAll(".band-page .gig-card[data-gig]:not(.gig-card-past)")].filter((el) => el.getClientRects().length > 0).map((el) => el.getAttribute("aria-label"))`);
    const memberRows = () => shownTexts(".band-page .bands-members li > span:first-child");
    const serverGigs = async () => {
      const listed = await player.call("/api/bands/gig/list", { bandId });
      assert.equal(listed.status, 200, `the server lists the band's gigs (${js(listed.body)})`);
      return (listed.body.gigs as { gig: { name: string; date: string; setlistId: string; lineup: string[] } }[]).map(({ gig }) => [gig.name, gig.date, gig.setlistId, [...gig.lineup].sort()]);
    };

    await check("walk 5 band", size, async () => {
      assert.ok(setlistId >= 0, "walk 3 saved the setlist");
      await p.route.go("#/songs");
      await openSection(p, "bands");
      assert.equal(await hash(), "#/bands", "the Bands tab opens");
      await p.ui.until(".bands-tab .bands-tab-note", NO_BANDS);
      await p.ui.press("+ New band", { within: ".bands-tab" });
      await p.ui.until(".bands-sheet[data-view=list]");
      await p.ui.fill("New band", bandName, { within: ".bands-sheet" });
      await p.ui.press("Create band", { within: ".bands-sheet" });
      await p.ui.until(".band-page[data-section=setlists]");
      const made = /^#\/band\/([^?/]+)$/.exec(await hash());
      assert.ok(made, `the new band opens on Setlists (${await hash()})`);
      bandId = made[1];
      assert.equal(await count(".bands-sheet"), 0, "the New band sheet has closed");
      assert.equal(await p.ui.text(".band-page .band-page-top h2"), bandName, "the band page shows the band's name");
      assert.deepEqual(await bandSectionNames(p), [...BAND_SECTION_NAMES], "the menu sections are Setlists, Chat and Members");
      assert.deepEqual(await bandSectionsShown(), ["Setlists"], "Setlists shows and no other section");
      await visit("Members");
      assert.deepEqual(await memberRows(), [`${player.name}Admin`], "the maker is the band's one member, as admin");

      const invite = await player.call("/api/codes", { kind: "band", bandId });
      assert.equal(invite.status, 200, `the band's invite link is made (${js(invite.body)})`);
      bandLink = invite.body.link as string;
      assert.equal((await mate.call("/api/bands/join", { code: invite.body.code })).status, 200, "a bandmate joins with it");

      await visit("Songs");
      assert.ok((await shownTexts(".band-page .account-note")).includes("No songs yet. Share one from My Songs."), "a new band has no songs");

      // The band's setlists live under Setlists > Shared with me; Mine's builder shares one (cook band-setlists-tab-retire).
      await p.route.go("#/setlists");
      await p.ui.until(".shared-setlists[data-ready=true]");
      assert.ok(!(await shownTexts(".shared-setlists .shared-setlist-by")).some((by) => by.endsWith(bandName)), "and no setlists");
      await p.ui.press(SET_NAME, { within: ".setlists-mine", match: "start" });
      await p.ui.press("Share with a band", { within: ".setlist-builder" });
      await p.ui.press(bandName, { within: ".setlist-builder", match: "start" });
      await p.ui.press("Public", { within: ".setlist-builder" });
      await p.ui.press("Share", { within: ".setlist-builder" });
      await p.ui.until(".setlist-builder-shares", `Shared with ${bandName}`);
      assert.ok((await p.ui.text(".setlist-builder-shares")).includes(`Shared with ${bandName}`), "sharing says so");
      await p.evaluate(`document.querySelector(".setlist-builder-close").click()`);
      // Shared with me reads the band's setlists when Setlists opens, so open it again to see the share.
      await p.route.go("#/songs");
      await p.route.go("#/setlists");
      await p.ui.until(".shared-setlists[data-ready=true] .shared-setlist-row", SET_NAME);
      assert.deepEqual(await shownTexts(".shared-setlists .shared-setlist-row .song-title"), [SET_NAME], "the band's Setlists lists the shared set");
      const bandSetlistId = await p.evaluate<string>(`document.querySelector(".shared-setlist-row[data-name=${js(SET_NAME).replace(/"/g, '\\"')}]").dataset.key.split("/")[1]`);
      await p.ui.press(SET_NAME, { within: ".shared-setlists", match: "start" });
      await p.ui.until(".shared-setlist-open .band-setlist-songs li", setOrder[2]);
      assert.equal((await shownTexts(".shared-setlist-open .band-setlist-songs .band-library-name")).join(", "), setOrder.join(", "), "in the order it was saved");
      await p.route.go(`#/band/${bandId}?s=members`);
      await p.ui.until(".band-page[data-section=members]");

      await visit("Songs");
      assert.deepEqual((await shownTexts(".band-page .band-library-songs .band-library-name")).sort(), SONGS.map((s) => s.title).sort(), "the set's songs came into the band with it");

      await visit("Chat");
      await p.ui.fill("Message", CHAT_LINE, { within: ".band-page .room" });
      await p.ui.press("Send", { within: ".band-page .room" });
      await p.ui.until(".band-page .chat-messages .chat-bubble", CHAT_LINE);
      assert.equal(await count(".band-page .chat-waiting"), 0, "the line is sent, not waiting for signal");
      const heard = await mate.call("/api/chat/open", { roomId: bandId });
      assert.ok((heard.body.messages as { text?: string }[]).some((m) => m.text === CHAT_LINE), "the bandmate's phone reads the line");

      await visit("Gigs");
      assert.deepEqual(await gigCards(), [], "no gig cards yet");
      assert.ok((await shownTexts(".band-page .account-note")).includes("No gigs planned yet."), "Gigs says none are planned");

      // Plan a gig: from Gigs to the setlist to pick, then the form, then Send to band.
      // import-setlist (Dec 10, 2026): Plan a gig opens the plan route on its Setlist step; the band set is picked there.
      await p.ui.press("Plan a gig", { within: ".band-page" });
      await p.ui.until(".plan-gig .gig-setlist-pick");
      assert.ok((await hash()).startsWith(`#/band/${bandId}/plan/`), `Gigs opens the plan's Setlist step (${await hash()})`);
      await p.ui.press(SET_NAME, { within: '.plan-gig .gig-setlist-pick [data-group="band"]', match: "start" });
      await p.ui.until(".plan-gig form.gig-plan");
      assert.ok((await hash()).startsWith(`#/band/${bandId}/plan/`) && (await hash()).endsWith(`?setlist=${bandSetlistId}`), `Plan gig opens from the set (${await hash()})`);
      assert.equal(await p.ui.text(".plan-gig .gig-plan > p.account-note"), `From ${SET_NAME}`, "the form names the set it plans from");
      await p.ui.fill("Gig name", GIG.name, { within: ".plan-gig" });
      await p.ui.fill("Date", GIG.date, { within: ".plan-gig" });
      await p.ui.press("Send to band", { within: ".plan-gig" });
      await p.ui.until(".band-page .gig-card[data-gig]");
      await onBandAt("gigs");
      assert.equal(await bandNotice(), `Sent ${GIG.name} to the band.`, "Send to band says so");
      assert.deepEqual(await gigCards(), [GIG.name], "Gigs shows the planned gig");
      assert.deepEqual(await bandSectionsShown(), ["Gigs"], "and only Gigs");

      // Backing out of a second plan sends nothing.
      await p.ui.press("Plan a gig", { within: ".band-page" });
      await p.ui.until(".plan-gig .gig-setlist-pick");
      await p.ui.press(SET_NAME, { within: '.plan-gig .gig-setlist-pick [data-group="band"]', match: "start" });
      await p.ui.until(".plan-gig form.gig-plan");
      assert.equal(await p.evaluate<string>(`[...document.querySelectorAll(".plan-gig input")].find((el) => el.labels?.[0]?.textContent.trim() === "Gig name")?.value ?? "missing"`), "", "a new plan starts blank");
      await p.ui.fill("Gig name", "Walk Cancelled Gig", { within: ".plan-gig" });
      await p.ui.press("Cancel", { within: ".plan-gig" });
      await p.ui.until(".band-page[data-section]");
      assert.equal(await count(".plan-gig"), 0, "Cancel leaves the form");
      assert.ok((await hash()).startsWith(`#/band/${bandId}`) && !(await hash()).includes("/plan/"), `and lands on the band page (${await hash()})`);
      await visit("Gigs");
      assert.deepEqual(await gigCards(), [GIG.name], "the cancelled plan made no gig");

      // Back out to the Bands list, open the band again, reload: what was saved is still there.
      await leaveScreen(p);
      assert.equal(await hash(), "#/bands", "Back from the band lands on the Bands list");
      await p.ui.until(".bands-tab .song-row", bandName);
      assert.deepEqual(await shownTexts(".bands-tab .song-row"), [`${bandName} ★2 members · 1 setlist`], "the list shows the band, its creator star and counts");
      await p.ui.press(bandName, { within: ".bands-tab", match: "start" });
      await p.ui.until(".band-page[data-section=setlists]");
      await onBandAt("setlists");
      await visit("Gigs");
      await p.reload();
      await p.ui.until(".band-page .gig-card[data-gig]");
      await onBandAt("gigs");
      assert.deepEqual(await gigCards(), [GIG.name], "after a reload Gigs still shows the one gig");
      assert.deepEqual(await bandSectionsShown(), ["Gigs"], "and only Gigs");
      assert.deepEqual(await serverGigs(), [[GIG.name, GIG.date, bandSetlistId, [player.userId, mate.userId].sort()]], "the server holds the gig as sent: name, date, set and both members on the lineup");
      await visit("Members");
      assert.deepEqual(await memberRows(), [`${player.name}Admin`, mate.name], "Members lists the maker as admin and the bandmate who joined");
      await visit("Setlists");
      await p.ui.until(".band-page .band-setlist-row", SET_NAME);
      assert.deepEqual(await shownTexts(".band-page .band-setlist-row .band-setlist-name"), [SET_NAME], "Setlists still holds the shared set");
      await visit("Chat");
      await p.ui.until(".band-page .chat-messages .chat-bubble", CHAT_LINE);
      await visit("Songs");
      assert.equal((await shownTexts(".band-page .band-library-songs .band-library-name")).length, SONGS.length, "Songs still holds the set's songs");
      await noErrors("band");
    });

    await check("walk 5 band twin: a signed-out visitor opening the band link sees the sign-in wall, nothing of the band, and joins once after sign-in", size, async () => {
      assert.ok(bandId && bandLink, "walk 5 made the band and its link");
      await fresh(size);
      await p.goto(bandLink);
      await p.ui.until(".account-sheet[data-step=start]");
      assert.equal(await count(".account-sheet[data-step] .account-close"), 0, "the sign-in wall has no close button");
      assert.equal(await count(".shell-header"), 0, "nothing of the app shows behind the wall");
      assert.equal(await signedInMark(), null, "the visitor is still signed out");
      assert.equal(await count(".band-page"), 0, "and shows no band page");
      const words = await p.evaluate<string>("document.body.innerText");
      assert.ok(!words.includes(bandName) && !words.includes(GIG.name) && !words.includes(CHAT_LINE), "nothing of the band shows to a signed-out visitor");
      const band = await player.call("/api/bands/open", { bandId });
      assert.equal((band.body.members as unknown[]).length, 2, "the link joined no one while signed out");

      // The band page and Bands tab themselves, opened signed out, stay on the sign-in wall.
      for (const route of [`#/band/${bandId}?s=gigs`, "#/bands"]) {
        await p.route.go(route);
        await p.ui.until(".account-sheet[data-step=start]");
        assert.equal(await count(".account-sheet[data-step] .account-close"), 0, `${route}: the wall has no close button`);
        assert.equal(await count(".shell-header, .band-page, .bands-tab"), 0, `${route}: nothing of the app or band shows`);
      }

      const visitorHandle = `walkvis${tag}${size.width}`;
      const visitor = await passwordPlayer(apiBase, origin, `Walk Vis ${tag}`, visitorHandle);
      await signIn(visitorHandle, PASSWORD);
      await p.ui.until(".band-page");
      assert.equal(await p.ui.text(".band-page h2"), bandName, "after sign-in the kept band link opens the band");
      const after = await player.call("/api/bands/open", { bandId });
      assert.equal((after.body.members as unknown[]).length, 3, "the kept band link joined the visitor once");
      assert.equal(await signedInMark(), visitor.userId, "the visitor is signed in");
      await noErrors("signed-out band link");
    });
  }
} catch (error) {
  failed += 1;
  console.log(`FAIL e2e walks could not run: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
} finally {
  await page?.close().catch(() => undefined);
  await worker?.dispose().catch(() => undefined);
}

const bySize = new Map<string, number>();
for (const { walk, size, seconds } of times) {
  console.log(`time ${seconds.toFixed(2)}s  ${walk} @ ${size}`);
  bySize.set(size, (bySize.get(size) ?? 0) + seconds);
}
for (const [size, seconds] of bySize) console.log(`time ${seconds.toFixed(2)}s  all walks @ ${size}`);
console.log(failed ? `check:e2e-walks: ${failed} failed` : "check:e2e-walks passed: five walks and their failure twins at Fold 7 folded and unfolded");
process.exit(failed ? 1 : 0);
