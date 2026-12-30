/**
 * check:back-sweep (cook band-back-sweep, Dec 26 PLAN 4.3 and 5.8):
 *
 * No page shows a Back button outside a `[role="dialog"]`. A friend's setlist (`#/setlists?friend=<id>`)
 * and Band settings (`#/band/<bandId>/settings`) get their own addresses, so the phone's Back, the menu
 * button and Escape each leave them (and Members too). Plan a gig loses its Back on a healthy screen. A band song
 * opened from a My Songs search result has none either: the same three ways return to the results as they were.
 * Step-back buttons inside modal sheets (setlist builder, Import, sign-in) and "Back to …" links on
 * failed or empty screens stay.
 *
 * Unit checks run first (EC-161). Set `BACK_SWEEP_UNIT_ONLY=1` to run only those pure route checks;
 * normal `npm run check:back-sweep` runs the full live headless Chrome + Miniflare suite.
 * Set `SHOTS=<dir>` to save 390 and 1280 px day/stage screenshots of the three screens.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as route from "../src/route.ts";
import type { SongContent } from "../src/band-library-model.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const js = (value: unknown) => JSON.stringify(value);
const settle = (ms = 250) => new Promise((done) => setTimeout(done, ms));

let failed = 0;
async function check(name: string, run: () => void | Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

// ---------------------------------------------------------------- Unit: parseHash & helpers (EC-161)

const { parseHash, backHref, navSection } = route;
const friendSetlistHref = (route as Record<string, unknown>).friendSetlistHref as ((id: number | string) => string) | undefined;
const bandSettingsHref = (route as Record<string, unknown>).bandSettingsHref as ((bandId: string) => string) | undefined;

await check("unit: friendSetlistHref and bandSettingsHref print and parseHash round-trips, with unknown and malformed ids (EC-161)", () => {
  assert.equal(typeof friendSetlistHref, "function", "src/route.ts exports friendSetlistHref");
  assert.equal(typeof bandSettingsHref, "function", "src/route.ts exports bandSettingsHref");

  const fHref = friendSetlistHref!(909);
  assert.equal(fHref, "#/setlists?friend=909", "friendSetlistHref prints #/setlists?friend=<id>");
  assert.deepEqual(parseHash(fHref), { name: "setlists", friendId: "909" }, "parseHash parses friend's setlist address");
  assert.equal(navSection(parseHash(fHref)), "setlists", "friend's setlist belongs to setlists nav section");
  assert.equal(backHref(parseHash(fHref)), null, "friend's setlist has no header Back");

  // Unknown numeric id still parses as setlists+friendId so the screen shows gone words, not a blank page.
  assert.deepEqual(parseHash("#/setlists?friend=999999"), { name: "setlists", friendId: "999999" }, "unknown numeric friend id parses");

  // Malformed friend ids fail kindly to the missing route under setlists (EC-161).
  for (const bad of ["#/setlists?friend=", "#/setlists?friend=abc", "#/setlists?friend=-1", "#/setlists?friend=909x", "#/setlists?friend=../1"]) {
    assert.deepEqual(parseHash(bad), { name: "missing", from: "setlists", link: false }, `malformed friend id ${js(bad)}`);
  }

  // Band settings prints and round-trips.
  const sHref = bandSettingsHref!("band_abc-123");
  assert.equal(sHref, "#/band/band_abc-123/settings", "bandSettingsHref prints #/band/<id>/settings");
  assert.deepEqual(parseHash(sHref), { name: "band", bandId: "band_abc-123", section: "members", settings: true }, "parseHash parses band settings address");
  assert.equal(navSection(parseHash(sHref)), "bands", "band settings belongs to bands nav section");
  assert.equal(backHref(parseHash(sHref)), "#/bands", "band settings backHref is #/bands");

  // Trailing slash and settings layer both work.
  assert.deepEqual(parseHash("#/band/band_abc-123/settings/"), { name: "band", bandId: "band_abc-123", section: "members", settings: true }, "trailing slash on band settings");
  assert.deepEqual(parseHash("#/settings/band/band_abc-123/settings"), { name: "band", bandId: "band_abc-123", section: "members", settings: true }, "layered settings over band settings");

  // Unknown well-formed band id parses so BandPage shows gone words / redirect.
  assert.deepEqual(parseHash("#/band/band_missing0000000000/settings"), { name: "band", bandId: "band_missing0000000000", section: "members", settings: true }, "unknown well-formed band id parses");

  // Malformed band ids fail kindly to missing (EC-161).
  for (const bad of ["#/band//settings", "#/band/a!b/settings", "#/band/a%20b/settings", "#/band/x/y/settings"]) {
    assert.equal(parseHash(bad).name, "missing", `malformed band settings id ${js(bad)}`);
  }
});

await check("unit: EC-181 no bare Back button label in owned source files (excluding modal dialogs)", () => {
  // Check exact button labels, never arbitrary attribute values or page prose.
  const friendSource = readFileSync(join(root, "src/shared-setlists.ts"), "utf8");
  const friendFn = friendSource.slice(friendSource.indexOf("function FriendOpen("), friendSource.indexOf("const stay ="));
  assert.ok(!/h\("button",\s*\{[^}]*\},\s*"Back"\s*\)/.test(friendFn), "FriendOpen renders no Back button");

  const libSource = readFileSync(join(root, "src/library-lists.tsx"), "utf8");
  const openNoteFn = libSource.slice(libSource.indexOf("function SharedOpenNote("), libSource.indexOf("const HOLD ="));
  assert.ok(!/<button[^>]*>\s*Back\s*<\/button>/.test(openNoteFn), "SharedOpenNote renders no Back button");

  const bandSource = readFileSync(join(root, "src/band-page.tsx"), "utf8");
  assert.ok(!/\bconst backToBand\b/.test(bandSource), "band-page.tsx removes backToBand");
  assert.ok(!/<button[^>]*>\s*Back\s*<\/button>/.test(bandSource), "band-page.tsx renders no Back button");
});

if (process.env.BACK_SWEEP_UNIT_ONLY === "1") {
  console.log(failed ? `check:back-sweep unit FAILED (${failed})` : "check:back-sweep unit passed");
  process.exit(failed ? 1 : 0);
}

// ---------------------------------------------------------------- Live headless Chrome + Miniflare Worker

const { startApi } = await import("./api-session.ts");
const { appPage, PASSWORD_PEPPER, passwordPlayer } = await import("./app-page.ts");
const { openSite } = await import("./chrome.ts");
const { bandSectionSelected, openBandSection } = await import("./nav-band.ts");
const { leaveScreen } = await import("./nav-shell.ts");

const seed = JSON.parse(readFileSync(join(root, "scripts/fixtures/seed-15.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
const content = ({ id: _id, ...song }: SongContent & { id: number }): SongContent => song;
const FIRST_SONGS = seed.songs.slice(0, 2).map(content);

const FRIEND_MARK = { id: "copy-shared-909", canSendOn: false, from: { name: "Dana" } };
const FRIEND_SETLIST_ID = 909;
const FRIEND_HREF = `#/setlists?friend=${FRIEND_SETLIST_ID}`;

/** Returns visible buttons outside `[role="dialog"]` whose accessible name is exactly `"Back"` (EC-181). */
const FIND_BACK_BUTTONS = `(() => {
  const nameOf = (el) => (el.getAttribute("aria-label") || el.textContent || "").trim();
  return [...document.querySelectorAll("button, [role=button]")]
    .filter((el) => !el.closest('[role="dialog"]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden")
    .filter((el) => nameOf(el) === "Back")
    .map((el) => ({ tag: el.tagName, cls: el.className, text: (el.textContent || "").trim(), label: el.getAttribute("aria-label") || "" }));
})()`;

/** Returns visible buttons/links inside `.plan-gig` whose accessible name is Back or Back to the band. */
const FIND_PLAN_BACK = `(() => {
  const root = document.querySelector(".plan-gig");
  if (!root) return [];
  const nameOf = (el) => (el.getAttribute("aria-label") || el.textContent || "").trim();
  return [...root.querySelectorAll("button, a[href]")]
    .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden")
    .map(nameOf)
    .filter((name) => name === "Back" || name === "Back to the band");
})()`;

async function shareSetlist(who: Awaited<ReturnType<typeof passwordPlayer>>, bandId: string, name: string) {
  const songIds: string[] = [];
  for (const song of FIRST_SONGS) {
    const res = await who.call("/api/bands/library/share-song", { bandId, song, choice: "public" });
    assert.equal(res.status, 200, `share song ${song.title}`);
    songIds.push(res.body.songId);
  }
  const setRes = await who.call("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public" });
  assert.equal(setRes.status, 200, `share setlist ${name}`);
  return { setlistId: setRes.body.setlistId as string, songId: songIds[0] };
}

async function seedFriendSetlist(site: Awaited<ReturnType<typeof openSite>>) {
  await site.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
    lib.setlists = [...(lib.setlists || []).filter((each) => each.id !== ${FRIEND_SETLIST_ID}), { id: ${FRIEND_SETLIST_ID}, name: "Dana Set", songIds: [1, 2], copy: ${js(FRIEND_MARK)} }];
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
  })()`);
}

async function pressEscape(site: Awaited<ReturnType<typeof openSite>>) {
  await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await settle(250);
}

// ---------------------------------------------------------------- Primary Worker (ACCOUNT_REQUIRED="1")

let apiBase = "";
const site = await openSite(root, "check-back-sweep", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

try {
  const app = await appPage(site);
  const hash = () => site.evaluate<string>("location.hash");
  const go = async (target: string, ready: string, what: string, ms = 15000) => {
    await site.evaluate(`location.hash = ${js(target)}`);
    await app.until(ready, what, ms);
    await settle(150);
  };
  const setTheme = async (look: "day" | "stage") => {
    await site.evaluate(`document.documentElement.dataset.theme = ${js(look)}`);
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const shot = async (name: string) => {
    if (!shots) return;
    mkdirSync(shots, { recursive: true });
    const reply = await site.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(shots, `${name}.png`), Buffer.from(reply.data, "base64"));
  };

  // Seed a second player & band so we can test creator and member views.
  const dana = await passwordPlayer(base, origin, "Dana Keys", "danakeys");
  const otherBandId = (await dana.call("/api/bands/create", { name: "Member Band" })).body.bandId as string;
  const otherCode = (await dana.call("/api/codes", { kind: "band", bandId: otherBandId })).body.code as string;
  const otherSet = await shareSetlist(dana, otherBandId, "Dana Night");

  // Sign up Sam as creator of Sam's Band, and join Dana's Member Band as a member.
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "sign-in wall (ACCOUNT_REQUIRED=1)");

  await check("signed-out (ACCOUNT_REQUIRED=1): new addresses show locked sign-in wall with no close button (EC-250)", async () => {
    for (const target of [FRIEND_HREF, `#/band/${otherBandId}/settings`, `#/band/${otherBandId}?s=members`]) {
      await site.evaluate(`location.hash = ${js(target)}`);
      await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, `wall at ${target}`);
      assert.equal(await hash(), target, `wall preserves ${target}`);
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, `no close button on wall at ${target}`);
    }
    await site.evaluate(`location.hash = "#/songs"`);
  });

  await app.signUp("Sam Rivera");
  await app.library();
  // The running app keeps its library in memory, so it reads the kept setlist on the next load.
  await seedFriendSetlist(site);
  await site.send("Page.reload");
  await app.library();

  const appCall = (path: string, body: object) =>
    site.evaluate<{ status: number; body: any }>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);

  const ownBandId = (await appCall("/api/bands/create", { name: "Sam's Band" })).body.bandId as string;
  assert.equal((await appCall("/api/bands/join", { code: otherCode })).status, 200, "Sam joins Member Band");
  const ownSet = await shareSetlist(
    {
      call: (path: string, body: object) => appCall(path, body),
    } as Awaited<ReturnType<typeof passwordPlayer>>,
    ownBandId,
    "Friday Set",
  );
  const settingsHref = `#/band/${ownBandId}/settings`;
  const membersHref = `#/band/${ownBandId}?s=members`;
  const openSetlistHref = `#/band/${ownBandId}?s=setlists&set=${encodeURIComponent(ownSet.setlistId)}`;
  const gigId = `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
  const samId = await site.evaluate<string>(`fetch("/api/me").then((r) => r.json()).then((me) => me.account.userId)`);
  const gigDate = new Date(Date.now() + 86400_000 * 3).toISOString().slice(0, 10);
  const planned = await appCall("/api/bands/gig/plan", { bandId: ownBandId, setlistId: ownSet.setlistId, gigId, name: "Friday Gig", date: gigDate, lineup: [samId], leader: samId });
  assert.equal(planned.status, 200, "Sam plans a gig");

  const SEARCH_BOX = `document.querySelector("input[aria-label='Search songs']")`;
  const SONG_TITLE = FIRST_SONGS[0].title;
  const HELD_SONG = `document.querySelector(".search-open .sheet")`;
  const heldRow = `[...document.querySelectorAll(".search-group button.song-row")].find((b) => b.textContent.includes(${js(SONG_TITLE)}))`;
  /** What the player sees of the search: the words in the box, the chips pressed, and the results by group. */
  const results = () =>
    site.evaluate<{ query: string | null; pressed: string[]; rows: string[] }>(`({
      query: ${SEARCH_BOX}?.value ?? null,
      pressed: [...document.querySelectorAll(".search-chip[aria-pressed=true]")].map((b) => b.textContent.trim()),
      rows: [...document.querySelectorAll(".search-group")].flatMap((g) => [...g.querySelectorAll(".song-row")].map((row) => g.getAttribute("aria-label") + ": " + row.textContent.trim())),
    })`);
  /** Setlists saves the band's songs on this phone, then My Songs finds one and a tap opens it. Returns the results left behind. */
  const openHeldSong = async () => {
    await go("#/setlists", `!!document.querySelector('.shared-setlists[data-ready=true] .shared-setlist-row[data-name="Friday Set"]')`, "Sam's band setlist on this phone");
    await go("#/songs", `!!${SEARCH_BOX}`, "the My Songs search box");
    await site.evaluate(`${SEARCH_BOX}.focus()`);
    await site.send("Input.insertText", { text: SONG_TITLE });
    await app.until(`!!${heldRow}`, `${SONG_TITLE} from the band in the results`);
    await app.click("Sam's Band", `document.querySelector(".search-chips")`);
    const left = await results();
    assert.equal(left.query, SONG_TITLE, "the search words");
    assert.deepEqual(left.pressed, ["Sam's Band"], "the band chip");
    assert.ok(left.rows.length > 0, "the band's song is a result");
    await site.evaluate(`${heldRow}.click()`);
    await app.until(`!!${HELD_SONG}`, "the band song from search");
    return left;
  };

  await check("sweep: no page reachable by a signed-in creator or member shows a Back button outside [role=dialog] (EC-181)", async () => {
    const pages: [string, string, string, (() => Promise<unknown>)?][] = [
      ["My Songs", "#/songs", `!!document.querySelector(".song-list")`],
      ["Setlists", "#/setlists", `!!document.querySelector(".setlists-actions")`],
      ["Band song from a My Songs search", "#/songs", `!!document.querySelector(".song-list")`, openHeldSong],
      ["Friend setlist", FRIEND_HREF, `!!document.querySelector(".shared-setlist-open .band-setlist-view")`],
      ["Bands", "#/bands", `!!document.querySelector(".bands-tab")`],
      ["Song", "#/song/1", `!!document.querySelector(".sheet")`],
      ["Live", "#/live/1/0", `!!document.querySelector(".sheet")`],
      ["Settings", "#/settings", `!!document.querySelector(".settings")`],
      ["Messages", "#/messages", `!!document.querySelector(".messages")`],
      ["Creator band Setlists", `#/band/${ownBandId}`, `!!document.querySelector('.band-page[data-section="setlists"]')`],
      ["Creator band Chat", `#/band/${ownBandId}?s=chat`, `!!document.querySelector('.band-page[data-section="chat"]')`],
      ["Creator band Members", membersHref, `!!document.querySelector('.band-page[data-section="members"]')`],
      ["Creator band Songs", `#/band/${ownBandId}?s=songs`, `!!document.querySelector('.band-page[data-section="songs"]')`],
      ["Creator band Gigs", `#/band/${ownBandId}?s=gigs`, `!!document.querySelector('.band-page[data-section="gigs"]')`],
      ["Creator open band setlist", openSetlistHref, `!!document.querySelector(".shared-setlist-open .band-setlist-view")`],
      ["Creator Band settings", settingsHref, `document.querySelector(".band-page")?.dataset.view === "settings"`],
      ["Creator band song", `#/band/${ownBandId}/song/${ownSet.songId}`, `!!document.querySelector(".sheet")`],
      ["Creator band live", `#/live/band/${ownBandId}/${ownSet.setlistId}/0`, `!!document.querySelector(".sheet")`],
      ["Creator gig view", `#/gig/${ownBandId}/${gigId}`, `!!document.querySelector(".gig-view, .band-page")`],
      ["Member band Setlists", `#/band/${otherBandId}`, `!!document.querySelector('.band-page[data-section="setlists"]')`],
      ["Member band Members", `#/band/${otherBandId}?s=members`, `!!document.querySelector('.band-page[data-section="members"]')`],
      ["Member open band setlist", `#/band/${otherBandId}?s=setlists&set=${encodeURIComponent(otherSet.setlistId)}`, `!!document.querySelector(".shared-setlist-open .band-setlist-view")`],
      ["Missing page", "#/not-a-route", `!!document.querySelector(".missing")`],
    ];
    const found: string[] = [];
    for (const [label, target, ready, open] of pages) {
      await go(target, ready, label);
      await open?.();
      const backs = await site.evaluate<{ tag: string; cls: string; text: string; label: string }[]>(FIND_BACK_BUTTONS);
      if (backs.length) found.push(`${label} (${target}): ${js(backs)}`);
    }
    assert.deepEqual(found, [], `Back buttons outside [role=dialog]: ${found.join("; ")}`);
  });

  await check("ways-out: phone Back, menu button and Escape each leave Friend's setlist, Band settings and Members (signed in)", async () => {
    // Friend's setlist
    for (const way of ["phone-back", "menu", "escape"] as const) {
      await go("#/setlists", `!!document.querySelector(".setlists-actions")`, "Setlists");
      await go(FRIEND_HREF, `!!document.querySelector(".shared-setlist-open .band-setlist-view")`, `friend setlist (${way})`);
      if (way === "phone-back") await site.evaluate("history.back()");
      else if (way === "menu") await leaveScreen(site);
      else await pressEscape(site);
      await app.until(`location.hash === "#/setlists" && !document.querySelector(".shared-setlist-open")`, `left friend setlist via ${way}`);
    }

    // Band settings
    for (const way of ["phone-back", "menu", "escape"] as const) {
      await go(membersHref, bandSectionSelected(ownBandId, "Members"), "Members before Band settings");
      await app.click("Band settings", `document.querySelector(${js(`.band-page[data-band="${ownBandId}"]`)})`);
      await app.until(`location.hash === ${js(settingsHref)} && document.querySelector(".band-page")?.dataset.view === "settings"`, `Band settings (${way})`);
      if (way === "phone-back") await site.evaluate("history.back()");
      else if (way === "menu") await leaveScreen(site);
      else await pressEscape(site);
      await app.until(`location.hash !== ${js(settingsHref)} && document.querySelector(".band-page")?.dataset.view !== "settings"`, `left Band settings via ${way}`);
    }

    // Members
    for (const way of ["phone-back", "menu", "escape"] as const) {
      await go(`#/band/${ownBandId}`, bandSectionSelected(ownBandId, "Setlists"), "Band Setlists before Members");
      await openBandSection(site, ownBandId, "Members");
      await app.until(bandSectionSelected(ownBandId, "Members"), `Members (${way})`);
      if (way === "phone-back") await site.evaluate("history.back()");
      else if (way === "menu") await leaveScreen(site);
      else await pressEscape(site);
      await app.until(`location.hash !== ${js(membersHref)}`, `left Members via ${way}`);
    }
  });

  await check("search-song: phone Back, menu button and Escape each return from a band song to the same My Songs results", async () => {
    const back = `!document.querySelector(".search-open") && !!${heldRow}`;
    for (const way of ["phone-back", "menu", "escape"] as const) {
      const left = await openHeldSong();
      if (way === "phone-back") await site.evaluate("history.back()");
      else if (way === "menu") await leaveScreen(site);
      else await pressEscape(site);
      await app.until(back, `the results after ${way}`);
      assert.equal(await hash(), "#/songs", `${way} stays on My Songs`);
      assert.deepEqual(await results(), left, `the same search after ${way}`);
      // A second opening of the same song, and the phone's Forward, work like the first.
      await site.evaluate(`${heldRow}.click()`);
      await app.until(`!!${HELD_SONG}`, `the band song again after ${way}`);
      await site.evaluate("history.back()");
      await app.until(back, `the results again after ${way}`);
      await site.evaluate("history.forward()");
      await app.until(`!!${HELD_SONG}`, `the band song on Forward after ${way}`);
      await site.evaluate("history.back()");
      await app.until(back, `the results after Forward, ${way}`);
    }

    // Escape belongs to what is over the song: the menu, then Settings. The song stays.
    await openHeldSong();
    const menuOpen = `document.querySelector(".nav-menu-btn")?.getAttribute("aria-expanded") === "true"`;
    await site.evaluate(`document.querySelector(".nav-menu-btn").click()`);
    await app.until(menuOpen, "the menu open over the song");
    await pressEscape(site);
    await app.until(`!(${menuOpen})`, "Escape closes the menu over the song");
    assert.ok(await site.evaluate<boolean>(`!!${HELD_SONG}`), "Escape over the menu keeps the song");
    await site.evaluate(`document.querySelector(".shell-header [aria-label=Settings]").click()`);
    await app.until(`!!document.querySelector(".settings-panel")`, "Settings over the song");
    assert.ok(await site.evaluate<boolean>(`!!${HELD_SONG}`), "the song stays under Settings");
    await pressEscape(site);
    await app.until(`!document.querySelector(".settings-panel")`, "Escape closes Settings over the song");
    assert.ok(await site.evaluate<boolean>(`!!${HELD_SONG}`), "Escape over Settings keeps the song");
    await pressEscape(site);
    await app.until(back, "the results after Escape on the song");

    // A reload drops the search, as it always has. It lands on My Songs, and a new search does not open a song by itself.
    await openHeldSong();
    await site.send("Page.reload");
    await app.library();
    await app.until(`!!document.querySelector(".song-list") && !document.querySelector(".search-open")`, "My Songs after a reload");
    await site.evaluate(`${SEARCH_BOX}.focus()`);
    await site.send("Input.insertText", { text: SONG_TITLE });
    await app.until(back, "the results after a reload");
    await settle(500);
    assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".search-open")`), false, "a search after a reload opens no song");
    await site.evaluate(`${heldRow}.click()`);
    await app.until(`!!${HELD_SONG}`, "the band song tapped after a reload");
    await pressEscape(site);
    await app.until(back, "the results after a reload and Escape");
  });

  await check("escape-owner: a tapped friend row gets focus back, and Escape over an open menu closes only the menu (EC-77, EC-153)", async () => {
    const row = `document.querySelector('.shared-setlist-row[data-key="friend/${FRIEND_SETLIST_ID}"]')`;
    for (const way of ["phone-back", "escape"] as const) {
      await go("#/setlists", `!!${row}`, "the friend's row in Setlists");
      await site.evaluate(`${row}.click()`);
      await app.until(`location.hash === ${js(FRIEND_HREF)} && !!document.querySelector(".shared-setlist-open .band-setlist-view")`, "the friend's setlist from its row");
      if (way === "phone-back") await site.evaluate("history.back()");
      else await pressEscape(site);
      await app.until(`location.hash === "#/setlists" && document.activeElement === ${row}`, `focus back on the row after ${way}`);
    }

    const menuOpen = `document.querySelector(".nav-menu-btn")?.getAttribute("aria-expanded") === "true"`;
    for (const [target, ready] of [
      [FRIEND_HREF, `!!document.querySelector(".shared-setlist-open .band-setlist-view")`],
      [settingsHref, `document.querySelector(".band-page")?.dataset.view === "settings"`],
      [membersHref, bandSectionSelected(ownBandId, "Members")],
    ]) {
      await go(target, ready, target);
      await site.evaluate(`document.querySelector(".nav-menu-btn").click()`);
      await app.until(menuOpen, `the menu open over ${target}`);
      await pressEscape(site);
      await app.until(`!(${menuOpen})`, `Escape closes the menu over ${target}`);
      assert.equal(await hash(), target, "Escape over the menu stays on the page");
    }

    const otherMembers = `#/band/${otherBandId}?s=members`;
    await go(otherMembers, `!!document.querySelector(".band-member-more")`, "a member's ⋮");
    await site.evaluate(`document.querySelector(".band-member-more").click()`);
    await app.until(`!!document.querySelector(".hold-menu")`, "the member's menu");
    await pressEscape(site);
    await app.until(`!document.querySelector(".hold-menu")`, "Escape closes the member's menu");
    assert.equal(await hash(), otherMembers, "Escape over a member's menu stays on Members");
  });

  await check("plan-gig: no Back on a healthy screen (Setlist step and form), and phone Back leaves it", async () => {
    const planAGig = async () => {
      const bandPage = `document.querySelector(${js(`.band-page[data-band="${ownBandId}"]`)})`;
      await app.until(`[...(${bandPage}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Plan a gig" && !b.disabled)`, "the Plan a gig button");
      await app.click("Plan a gig", bandPage);
    };
    await go(`#/band/${ownBandId}?s=gigs`, bandSectionSelected(ownBandId, "Gigs"), "Gigs");
    await planAGig();
    await app.until(`location.hash.includes("/plan/") && !!document.querySelector(".plan-gig .gig-setlist-pick")`, "Plan a gig Setlist step");
    assert.deepEqual(await site.evaluate<string[]>(FIND_PLAN_BACK), [], "no Back on healthy Setlist step");
    await site.evaluate("history.back()");
    await app.until(`!location.hash.includes("/plan/")`, "phone Back leaves Plan a gig Setlist step");

    await planAGig();
    await app.until(`!!document.querySelector(".plan-gig .gig-setlist-pick [data-group=band] button")`, "Plan a gig Setlist rows");
    await site.evaluate(`document.querySelector(".plan-gig .gig-setlist-pick [data-group=band] button").click()`);
    await app.until(`!!document.querySelector(".plan-gig form")`, "Plan a gig form");
    assert.deepEqual(await site.evaluate<string[]>(FIND_PLAN_BACK), [], "no Back on healthy Plan a gig form");
    await site.evaluate("history.back()");
    await app.until(`!location.hash.includes("/plan/")`, "phone Back leaves Plan a gig form");
  });

  await check("kind-links and wrong-link: failed/empty screens and unknown ids keep named links and gone words", async () => {
    // Missing song
    await go("#/song/99999", `!!document.querySelector(".missing a[href='#/songs']")`, "missing song link");
    assert.equal(await app.text(".missing a[href='#/songs']"), "Back to My Songs");

    // Missing live setlist
    await go("#/live/99999/0", `!!document.querySelector(".missing a[href='#/setlists']")`, "missing live setlist link");
    assert.equal(await app.text(".missing a[href='#/setlists']"), "Back to Setlists");

    // Missing route
    await go("#/not-a-route", `!!document.querySelector(".missing a[href='#/songs']")`, "missing route link");
    assert.equal(await app.text(".missing a[href='#/songs']"), "Back to My Songs");

    // Malformed band id on Band settings -> gone / Back to bands
    await go("#/band/abc/settings", `document.body.innerText.includes("Back to bands")`, "malformed Band settings id");
    assert.ok((await site.evaluate<string>("document.body.innerText")).trim().length > 0, "not blank");

    // Unknown friend setlist id -> gone words + Back to Setlists
    await go("#/setlists?friend=99999", `!!document.querySelector(".shared-setlists-gone")`, "gone friend setlist words");
    assert.match(await app.text(".shared-setlists-gone"), /Back to Setlists/);

    // Unknown band setlist id -> gone words
    await go(`#/band/${ownBandId}?s=setlists&set=setlist_missing0000000000`, `!!document.querySelector(".band-setlist-missing")`, "gone band setlist words");

    // Gone band mark in Shared with me -> Back to Bands
    await go(`#/setlists?band=band_missing0000000000&setlist=setlist_missing0000000000`, `!!document.querySelector(".shared-setlists-gone a[href='#/bands']")`, "gone shared setlist link");
    assert.equal(await app.text(".shared-setlists-gone a[href='#/bands']"), "Back to Bands");

    // Non-admin Plan a gig -> refusal + Back to the band
    await go(`#/band/${otherBandId}/plan/gig_noaccess?setlist=${otherSet.setlistId}`, `document.body.innerText.includes("Only a band admin can do that.")`, "member Plan a gig refusal");
    assert.ok((await site.evaluate<string[]>(FIND_PLAN_BACK)).includes("Back to the band"), "failed Plan a gig keeps Back to the band");
  });

  await check("sheets-keep-steps: Setlist builder, Import and sign-in keep their step-back buttons inside [role=dialog]", async () => {
    // Setlist builder Back button inside dialog
    const nameBtn = `[...document.querySelectorAll(".setlists-mine section.setlist")].find((el) => el.getAttribute("aria-label") === "Dana Set")?.querySelector(".setlist-name-btn")`;
    await go("#/setlists", `!!${nameBtn}`, "Dana Set in Mine");
    await site.evaluate(`${nameBtn}.click()`);
    await app.until(`!!document.querySelector('[role="dialog"].setlist-builder')`, "the setlist builder");
    await app.click("+ Add songs", `document.querySelector(".setlist-builder")`);
    const stepBack = `document.querySelector('[role="dialog"] .setlist-builder-back[aria-label="Back"]')`;
    await app.until(`!!${stepBack}`, "setlist builder Back button inside dialog");
    await site.evaluate(`${stepBack}.click()`);
    await app.until(`!!document.querySelector('[role="dialog"].setlist-builder') && !${stepBack}`, "the builder's Back steps to its songs and keeps the sheet open");
    await site.evaluate(`document.querySelector('[role="dialog"] [aria-label="Close"]')?.click()`);
    await app.until(`!document.querySelector(".setlist-builder")`, "setlist builder closed");

    // Import sheet keeps Back to the list (source verified + dialog check)
    const importSrc = readFileSync(join(root, "src/song-import.tsx"), "utf8");
    assert.ok(importSrc.includes('role="dialog"') && importSrc.includes("Back to the list"), "Import sheet keeps Back to the list inside dialog");

    // Sign-in sheet keeps Back step-back (source verified in account-email.tsx)
    const emailSrc = readFileSync(join(root, "src/account-email.tsx"), "utf8");
    assert.ok(emailSrc.includes("<LinkButton onClick={() => go({ name: \"start\" })}>Back</LinkButton>"), "sign-in email sheet keeps Back step-back");
  });

  await check("widths: Friend's setlist, Band settings and Members fit at 360, 390, 768, 884, 1024 and 1280 px in day and stage", async () => {
    const screens: [string, string, string][] = [
      ["friend-setlist", FRIEND_HREF, `!!document.querySelector(".shared-setlist-open .band-setlist-view")`],
      ["band-settings", settingsHref, `document.querySelector(".band-page")?.dataset.view === "settings"`],
      ["members", membersHref, bandSectionSelected(ownBandId, "Members")],
    ];
    for (const [label, target, ready] of screens) {
      await go(target, ready, label);
      for (const look of ["day", "stage"] as const) {
        await setTheme(look);
        for (const width of [360, 390, 768, 884, 1024, 1280]) {
          await site.send("Emulation.setDeviceMetricsOverride", { width, height: width < 600 ? 844 : 800, deviceScaleFactor: 2, mobile: width < 600 });
          await settle(150);
          const overflow = await site.evaluate<number>("document.documentElement.scrollWidth - window.innerWidth");
          assert.ok(overflow <= 1, `${label} ${look} at ${width}px overflows by ${overflow}px`);
          if (width === 390 || width === 1280) await shot(`${label}-${width}-${look}`);
        }
      }
    }
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await setTheme("day");
  });

  assert.deepEqual(await app.errors(), [], "no page errors (ACCOUNT_REQUIRED=1)");
} finally {
  await site.close();
  await worker.dispose();
}

// ---------------------------------------------------------------- Second Worker (ACCOUNT_REQUIRED="") for signed-out + EC-250

let openApiBase = "";
const openSiteTab = await openSite(root, "check-back-sweep-open", () => openApiBase);
const openOrigin = openSiteTab.origin.replace("127.0.0.1", "localhost");
const openApi = await startApi({ APP_ORIGIN: openOrigin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "" });
openApiBase = openApi.base;

try {
  const app = await appPage(openSiteTab);
  const hash = () => openSiteTab.evaluate<string>("location.hash");
  const go = async (target: string) => {
    await openSiteTab.evaluate(`location.hash = ${js(target)}`);
    await settle(250);
  };

  // Seed a band via API so the signed-out URL points at a real band.
  const creator = await passwordPlayer(openApi.base, openOrigin, "Pat Lead", "patlead");
  const openBandId = (await creator.call("/api/bands/create", { name: "Open Band" })).body.bandId as string;

  await openSiteTab.send("Page.navigate", { url: `${openOrigin}/#/songs` });
  await app.library();
  await seedFriendSetlist(openSiteTab);

  await check("signed-out (ACCOUNT_REQUIRED=''): new addresses offer sign in or close, and ways-out work signed out (EC-250)", async () => {
    const targets: [string, string][] = [
      ["friend setlist", FRIEND_HREF],
      ["Band settings", `#/band/${openBandId}/settings`],
      ["Members", `#/band/${openBandId}?s=members`],
    ];
    for (const [label, target] of targets) {
      for (const way of ["phone-back", "menu", "escape"] as const) {
        await go("#/songs");
        await app.until(`!!document.querySelector(".song-list")`, "My Songs before signed-out open");
        await go(target);
        await app.until(`location.hash === ${js(target)} && !!document.querySelector(${js(label === "friend setlist" ? ".setlists-sign-in" : ".bands-tab-button")})`, `${label} signed-out prompt (${way})`);
        if (way === "phone-back") await openSiteTab.evaluate("history.back()");
        else if (way === "menu") await leaveScreen(openSiteTab);
        else await pressEscape(openSiteTab);
        await app.until(`location.hash !== ${js(target)}`, `left signed-out ${label} via ${way}`);
      }
    }

    // Open sign-in sheet from signed-out Band settings, verify Close works, then sign in and verify Band settings opens.
    await go(`#/band/${openBandId}/settings`);
    await app.until(`!!document.querySelector(".bands-tab-button")`, "signed-out Band settings prompt");
    await app.click("Sign in", `document.querySelector("#sheet-scroll")`);
    await app.until(`!!document.querySelector(".account-sheet[data-step] .account-close")`, "Close button available when ACCOUNT_REQUIRED=''");
    await openSiteTab.evaluate(`document.querySelector(".account-sheet[data-step] .account-close").click()`);
    await app.until(`!document.querySelector(".account-sheet[data-step]")`, "sign-in sheet closed");

    // Sign in and verify friend setlist address opens.
    await app.signUp("Alex Guest");
    await go(FRIEND_HREF);
    await app.until(`!!document.querySelector(".shared-setlist-open .band-setlist-view")`, "friend setlist opens after signing in");
    assert.equal(await hash(), FRIEND_HREF);
  });

  assert.deepEqual(await app.errors(), [], "no page errors (ACCOUNT_REQUIRED='')");
} finally {
  await openSiteTab.close();
  await openApi.worker.dispose();
}

console.log(failed ? `check:back-sweep FAILED (${failed})` : "check:back-sweep passed");
process.exit(failed ? 1 : 0);
