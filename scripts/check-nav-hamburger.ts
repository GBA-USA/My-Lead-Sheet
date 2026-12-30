import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { APP_NAME } from "../src/data-kinds.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * The ☰ menu that replaced the header Back arrow and the top tabs (src/nav-menu.tsx), on the built app with a local Worker.
 *
 * - N1 a bare address lands on My Songs titled "Groovist – My Songs", ☰ left, the Settings door right, no tab row.
 * - N2 the rows are My Songs, Setlists, Bands in that order; the screen's own section carries aria-current="page"; each section's title.
 * - N3 ☰ is the header's first control on all 15 route kinds, and no header control is labelled or reads Back.
 * - N4 the current row leaves a song for the list it was opened from (My Songs or Setlists); a changed song asks Save once.
 * - N5 the phone's Back with the menu open closes it at the same address; Back after a pick returns to the screen it was opened on.
 * - N6 ✕, a tap outside and Escape close it; Tab and Shift+Tab stay inside; focus returns to ☰.
 * - N7 an inline lyric edit, then the menu opened and closed: the typed words are kept, and the Save question waits for a real route change.
 * - N8 the context row (Messages in a room, the band on a band song and the gig screen, Tonight's gig on a gig sheet); a guest-pass
 *   phone's rows are Guest pass and Tonight's gig only; the Guest door has the word and no ☰.
 * - N9 signed out where no account is required the menu works and Bands offers Sign in; on the wall nothing of the menu is on the page.
 * - N10 a 40-letter band name at 344 px: the title is cut with an ellipsis, carries the full text in `title`, and overlaps neither ☰ nor the door.
 * - N11 an account switch on the same phone leaves the menu shut and the last account's band name out of the title.
 * - N12 the menu closed twice before the browser has stepped back (✕, the dim, Escape, ✕ then the current row) steps back once: the
 *   screen stays, also when it was opened straight from a link, and two taps on a shut ☰ leave no extra history entry.
 * - N13 an /api/bands reply that lands while the menu is open: focus on Bands stays on Bands and Tab goes on from there; focus
 *   anywhere else is not moved.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
type SeedSong = { id: number; title: string; body: unknown[] } & Record<string, unknown>;
const seed = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as { songs: SeedSong[]; setlists: { id: number }[] };
const SONG = seed.songs[1];
const SETLIST = seed.setlists[0];
const DASH = " – ";
const titled = (name: string) => `${APP_NAME}${DASH}${name}`;
const SECTIONS = ["My Songs", "Setlists", "Bands"];
const ASK = "Save this as your version?";
const LONG_NAME = "The Extraordinarily Long Named Band Crew";
const today = () => new Date().toLocaleDateString("en-CA");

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

const BUTTON = `document.querySelector(".shell-header .nav-menu-btn")`;
const PANEL = `document.querySelector(".nav-menu-panel")`;
const OPEN = `(${BUTTON}?.getAttribute("aria-expanded") === "true" && !!${PANEL} && ${PANEL}.getClientRects().length > 0)`;
const SHUT = `(!!${BUTTON} && ${BUTTON}.getAttribute("aria-expanded") === "false" && !(${PANEL}?.getClientRects().length > 0))`;
const QUESTIONS = `[...document.querySelectorAll("[role=dialog]")].filter((d) => d.querySelector("h2")?.textContent.trim() === ${js(ASK)} && d.getClientRects().length > 0).length`;

let apiBase = "";
const site = await openSite(root, "check-nav-hamburger", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const vars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
const open = await startApi({ ...vars, ACCOUNT_REQUIRED: "" });
const walled = await startApi({ ...vars, ACCOUNT_REQUIRED: "1" });
apiBase = open.base;
try {
  const app = await appPage(site);
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const hash = () => evaluate<string>("location.hash");
  const until = (expression: string, what: string, ms = 10000) => app.until(expression, what, ms);
  const go = async (to: string, ready: string, what: string) => {
    await evaluate(`location.hash = ${js(to)}`);
    await until(ready, what, 15000);
  };
  const width = (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: 780, deviceScaleFactor: 2, mobile: true });
  const fresh = async (url: string) => {
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
    await site.send("Page.navigate", { url });
  };
  const titleText = () => evaluate<string>(`document.querySelector(".shell-header .shell-title")?.textContent.trim() ?? ""`);
  /** The menu's rows as the player sees them, in order. */
  const rows = () =>
    evaluate<{ text: string; nav: string; current: boolean }[]>(
      `[...(${PANEL}?.querySelectorAll("[data-nav]") ?? [])].filter((r) => r.getClientRects().length > 0).map((r) => ({ text: r.textContent.trim(), nav: r.dataset.nav, current: r.getAttribute("aria-current") === "page" }))`,
    );
  const openMenu = async () => {
    if (!(await evaluate<boolean>(OPEN))) {
      assert.ok(await evaluate<boolean>(`!!${BUTTON}`), `a ☰ button in the header at ${await hash()}`);
      await evaluate(`${BUTTON}.click()`);
    }
    await until(OPEN, "the menu open");
  };
  const pick = async (text: string) => {
    await openMenu();
    const tapped = await evaluate<boolean>(`(() => { const r = [...${PANEL}.querySelectorAll("[data-nav]")].find((el) => el.textContent.trim() === ${js(text)}); r?.click(); return !!r; })()`);
    assert.ok(tapped, `a ${text} row to tap at ${await hash()}`);
    await settle(300);
  };
  const box = (expression: string) =>
    evaluate<{ left: number; right: number; top: number; bottom: number; width: number; height: number } | null>(
      `(() => { const el = ${expression}; if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; })()`,
    );
  const mouseAt = async (x: number, y: number, clickCount = 1) => {
    for (const type of ["mousePressed", "mouseReleased"]) await site.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount });
  };
  const key = async (name: "Tab" | "Escape", shift = false) => {
    const code = name === "Tab" ? 9 : 27;
    for (const type of ["keyDown", "keyUp"]) await site.send("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 });
    await settle(40);
  };
  const appCall = (path: string, body: object) =>
    evaluate<{ status: number; body: any }>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const ok = (reply: { status: number; body: any }, what: string) => {
    assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
    return reply.body;
  };
  const SONG_LIST = `!!document.querySelector("#sheet-scroll .song-list")`;
  const SETLISTS = `!!document.querySelector("#sheet-scroll .setlists-actions")`;
  const SHEET = `!!document.querySelector("#sheet-scroll article.sheet")`;
  /** True at `to`, or at `to` with a query the screen added (a band page names its section). */
  const at = (to: string) => `(location.hash === ${js(to)} || location.hash.startsWith(${js(`${to}?`)}))`;

  // ---------------------------------------------------------------- signed out, no account required
  await width(390);
  await fresh(`${origin}/`);
  await until(`!!document.querySelector(".shell-header")`, "the app on a new phone", 20000);

  await check("N1 a bare address lands on My Songs titled Groovist – My Songs, ☰ left, the door right, no tab row", async () => {
    await until(`location.hash === "#/songs" && ${SONG_LIST}`, "My Songs from a bare address");
    assert.equal(await titleText(), titled("My Songs"), "the header title");
    const menu = await box(BUTTON);
    const title = await box(`document.querySelector(".shell-header .shell-title")`);
    const door = await box(`document.querySelector(".shell-header [aria-label=Settings]")`);
    assert.ok(menu && title && door, "☰, the title and the door are in the header");
    assert.ok(menu!.right <= title!.left + 1 && title!.right <= door!.left + 1, `☰ ${js(menu)} left of the title ${js(title)} left of the door ${js(door)}`);
    assert.equal(await evaluate<string | null>(`${BUTTON}.getAttribute("aria-label")`), "Menu", "☰ is named Menu");
    assert.equal(await evaluate<number>(`document.querySelectorAll(".tabs, [role=tablist], [role=tab], #tab-songs").length`), 0, "no tab row on the page");
    assert.equal(await evaluate<string | null>(`document.getElementById("sheet-scroll").getAttribute("role")`), null, "#sheet-scroll is no tabpanel");
    assert.equal(await evaluate<string | null>(`document.getElementById("sheet-scroll").getAttribute("aria-label")`), "My Songs", "#sheet-scroll is labelled with the section");
  });

  await check("N9 signed out with no account required: the menu opens, Bands offers Sign in, and My Songs comes back", async () => {
    await pick("Bands");
    await until(`location.hash === "#/bands" && document.body.textContent.includes("Sign in to see your bands.")`, "Bands offering sign-in");
    assert.ok(await evaluate<boolean>(`[...document.querySelectorAll("#sheet-scroll button")].some((b) => b.textContent.trim() === "Sign in")`), "a Sign in button on Bands");
    assert.equal(await titleText(), titled("Bands"));
    await pick("My Songs");
    await until(`location.hash === "#/songs" && ${SONG_LIST}`, "My Songs again");
  });

  const SONG_AT = `#/song/${SONG.id}`;
  const ROW = `${PANEL}.querySelector("[aria-current=page]")`;
  const ESCAPE = `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`;
  const DIM = `document.querySelector(".nav-menu-dim").click()`;
  /** Runs `acts` in one task, so the second comes before the first one's popstate, then waits out every history step they asked for. */
  const inOneTask = async (...acts: string[]) => {
    await evaluate(`(() => { ${acts.join("; ")}; })()`);
    await settle(600);
  };
  const stayed = async (address: string, before: string) => {
    assert.equal(await hash(), address, "the address after the double close");
    assert.ok(await evaluate<boolean>(SHUT), "the menu is shut");
    await evaluate("history.back()");
    await until(`location.hash === ${js(before)}`, `one Back from ${address} reaching ${before}`);
  };
  for (const [name, act] of [["✕", `${BUTTON}.click()`], ["the dim", DIM], ["Escape", ESCAPE]]) {
    await check(`N12 closed twice in one task by ${name}, the menu shuts and the song stays`, async () => {
      await go("#/songs", SONG_LIST, "My Songs");
      await go(SONG_AT, SHEET, "the song");
      await openMenu();
      await inOneTask(act, act);
      await stayed(SONG_AT, "#/songs");
    });
  }
  await check("N12 ✕ and then the current row in one task, the menu shuts and My Songs stays", async () => {
    await go("#/setlists", SETLISTS, "Setlists");
    await go("#/songs", SONG_LIST, "My Songs");
    await openMenu();
    await inOneTask(`${BUTTON}.click()`, `${ROW}.click()`);
    await stayed("#/songs", "#/setlists");
  });
  await check("N12 a shut ☰ tapped twice in one task ends shut with no extra history entry", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await go(SONG_AT, SHEET, "the song");
    await inOneTask(`${BUTTON}.click()`, `${BUTTON}.click()`);
    await stayed(SONG_AT, "#/songs");
  });
  await check("N12 on a song opened straight from a link, a double close stays in the app", async () => {
    await fresh(`${origin}/${SONG_AT}`);
    await until(`!!document.querySelector(".shell-header") && ${SHEET}`, "the song from a link", 20000);
    await openMenu();
    await inOneTask(`${BUTTON}.click()`, `${BUTTON}.click()`);
    assert.equal(await evaluate<string>("location.href"), `${origin}/${SONG_AT}`, "the address after the double close");
    assert.ok(await evaluate<boolean>(SHUT), "the menu is shut");
  });
  await fresh(`${origin}/#/songs`);
  await until(`!!document.querySelector(".shell-header") && ${SONG_LIST}`, "My Songs on a new phone", 20000);

  // ---------------------------------------------------------------- signed in as Pat, with two bands, a song, a setlist and tonight's gig
  await app.signUp("Pat Keys");
  await until(`!!localStorage.getItem("leadSheetsSignedIn") && !document.querySelector(".account-sheet[data-step]")`, "Pat signed in", 15000);
  const me = await evaluate<string>(`localStorage.getItem("leadSheetsSignedIn")`);
  const bandId = ok(await appCall("/api/bands/create", { name: "Porch Lights" }), "Pat makes Porch Lights").bandId as string;
  const longId = ok(await appCall("/api/bands/create", { name: LONG_NAME }), "Pat makes the long-named band").bandId as string;
  const { id: _id, ...chart } = SONG;
  const songId = ok(await appCall("/api/bands/library/share-song", { bandId, song: chart, choice: "public", localId: null }), "Pat shares a song").songId as string;
  const setlistId = ok(await appCall("/api/bands/library/share-setlist", { bandId, name: "Friday set", songIds: [songId], tags: [], choice: "public", localId: null }), "Pat shares a setlist")
    .setlistId as string;
  const gigId = ok(await appCall("/api/bands/gig/plan", { bandId, setlistId, name: "Friday at the Elks", date: today(), lineup: [me], leader: me }), "Pat plans tonight's gig").gig.gigId as string;
  await go(`#/band/${bandId}`, `!!document.querySelector(".band-page")`, "the band page");

  await check("N2 rows are My Songs, Setlists, Bands in order; the screen's section is aria-current; each section's title", async () => {
    for (const [to, name, ready] of [["#/songs", "My Songs", SONG_LIST], ["#/setlists", "Setlists", SETLISTS], ["#/bands", "Bands", `!!document.querySelector(".bands-tab")`]] as const) {
      await go(to, ready, name);
      assert.equal(await titleText(), titled(name), `the title on ${name}`);
      await openMenu();
      const seen = await rows();
      assert.deepEqual(seen.map((row) => row.text), SECTIONS, `the rows on ${name}`);
      assert.deepEqual(seen.filter((row) => row.current).map((row) => row.text), [name], `only ${name} is aria-current`);
      await key("Escape");
      await until(SHUT, "the menu shut");
    }
    await go(`#/band/${bandId}`, `document.querySelector(".shell-header .shell-title")?.textContent === ${js(titled("Porch Lights"))}`, "the band page titled with the band");
    await openMenu();
    assert.deepEqual((await rows()).filter((row) => row.current).map((row) => row.text), ["Bands"], "a band page belongs to Bands");
    await key("Escape");
    await until(SHUT, "the menu shut");
  });

  await check("N3 ☰ is the header's first control on all 15 route kinds; no header control is labelled or reads Back", async () => {
    const kinds = [
      "#/songs", "#/setlists", "#/bands", `#/song/${SONG.id}`, `#/live/${SETLIST.id}/0`, "#/settings", "#/messages", `#/messages/${bandId}`, `#/band/${bandId}`,
      `#/band/${bandId}/song/${songId}`, `#/band/${bandId}/plan/${gigId}`, `#/live/band/${bandId}/${setlistId}/0`, `#/gig/${bandId}/${gigId}`, `#/gig/${bandId}/${gigId}/0`, "#/no-such-page",
    ];
    assert.equal(kinds.length, 15);
    for (const to of kinds) {
      await go(to, `${at(to)} && !!document.querySelector(".shell-header")`, to);
      await settle(150);
      const seen = await evaluate<{ first: string | null; back: string[] }>(`(() => {
        const header = document.querySelector(".shell-header");
        const controls = [...header.querySelectorAll("button, a[href]")];
        return {
          first: controls[0]?.classList.contains("nav-menu-btn") ? controls[0].getAttribute("aria-label") : (controls[0]?.outerHTML.slice(0, 80) ?? null),
          back: controls.filter((c) => /^back$/i.test((c.getAttribute("aria-label") ?? c.textContent).trim())).map((c) => c.outerHTML.slice(0, 80)),
        };
      })()`);
      assert.equal(seen.first, "Menu", `${to}: the header's first control is ☰`);
      assert.deepEqual(seen.back, [], `${to}: no header control labelled Back`);
      assert.ok(await evaluate<boolean>(`${BUTTON}.getClientRects().length > 0 && !${BUTTON}.disabled`), `${to}: ☰ is shown and on`);
    }
  });

  await check("N4 the current row leaves a song for the list it came from; a changed song asks Save once", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await evaluate(`document.querySelector(${js(`#sheet-scroll a.song-row[href="#/song/${SONG.id}"]`)}).click()`);
    await until(`location.hash === ${js(`#/song/${SONG.id}`)} && ${SHEET}`, "the song from My Songs");
    await openMenu();
    assert.deepEqual((await rows()).filter((row) => row.current).map((row) => row.text), ["My Songs"], "a song from My Songs belongs to My Songs");
    await pick("My Songs");
    await until(`location.hash === "#/songs" && ${SONG_LIST}`, "My Songs after the song");
    await go(`#/song/${SONG.id}?from=setlists`, SHEET, "the song from Setlists");
    await openMenu();
    assert.deepEqual((await rows()).filter((row) => row.current).map((row) => row.text), ["Setlists"], "a song from Setlists belongs to Setlists");
    await pick("Setlists");
    await until(`location.hash === "#/setlists" && ${SETLISTS}`, "Setlists after the song");
    await go(`#/song/${SONG.id}`, SHEET, "the song again");
    await evaluate(`[...document.querySelectorAll(".controls button")].find((b) => b.getAttribute("aria-label") === "Transpose up").click()`);
    await settle(300);
    await pick("My Songs");
    await until(`location.hash === "#/songs" && ${QUESTIONS} > 0`, "the Save question after leaving a changed song");
    await settle(400);
    assert.equal(await evaluate<number>(QUESTIONS), 1, "asked once");
    await evaluate(`[...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent.trim() === "Don't save").click()`);
    await until(`${QUESTIONS} === 0`, "the question answered");
  });

  await check("N5 Back with the menu open shuts it at the same address; Back after a pick returns to the screen it was opened on", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await go(`#/song/${SONG.id}`, SHEET, "the song");
    const before = await evaluate<number>("history.length");
    await openMenu();
    assert.equal(await evaluate<number>("history.length"), before + 1, "opening adds one history entry");
    assert.equal(await hash(), `#/song/${SONG.id}`, "at the same address");
    await evaluate("history.back()");
    await until(SHUT, "Back shutting the menu");
    await settle(300);
    assert.equal(await hash(), `#/song/${SONG.id}`, "Back kept the address");
    assert.ok(await evaluate<boolean>(SHEET), "the song is still on screen");
    await pick("Setlists");
    await until(`location.hash === "#/setlists" && ${SETLISTS}`, "Setlists picked");
    await evaluate("history.back()");
    await until(`location.hash === ${js(`#/song/${SONG.id}`)} && ${SHEET}`, "Back after the pick returning to the song");
    assert.ok(await evaluate<boolean>(SHUT), "the menu stays shut");
  });

  const BANDS_ROW = `${PANEL}?.querySelector("[data-nav=bands]")`;
  const BANDS_TOGGLE = `${PANEL}?.querySelector("button[aria-label='Expand Bands']")`;
  /** Reloads for a phone with no band list in memory. The old page is marked, so it cannot answer for the new one. */
  const reloaded = async (ready: string) => {
    await evaluate("window.__nhOld = true");
    await site.send("Page.reload");
    await until(`!window.__nhOld && !!document.querySelector(".shell-header") && ${SONG_LIST} && ${ready}`, "My Songs after a reload", 20000);
  };
  /** Opens the menu with the /api/bands reply held, puts focus somewhere, then lets the reply land and the band list show. */
  const bandsLandAfter = async (focus: () => Promise<void>, focused: string, what: string) => {
    await go("#/songs", SONG_LIST, "My Songs");
    const hook = await site.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => {
        const real = window.fetch;
        const held = [];
        window.__nhBands = { held, release: () => held.splice(0).forEach((go) => go()) };
        window.fetch = async (...args) => {
          const reply = await real(...args);
          const url = args[0] instanceof Request ? args[0].url : String(args[0]);
          if (new URL(url, location.href).pathname === "/api/bands") await new Promise((go) => held.push(go));
          return reply;
        };
      })()`,
    });
    try {
      await reloaded("!!window.__nhBands");
      await openMenu();
      await until("window.__nhBands.held.length > 0", "the band list asked for");
      await focus();
      assert.ok(await evaluate<boolean>(`document.activeElement === ${focused}`), `focus on ${what} before the reply`);
      assert.ok(await evaluate<boolean>(`!${BANDS_TOGGLE}`), "no band list before the reply");
      await evaluate("window.__nhBands.release()");
      await until(`!!${BANDS_TOGGLE}`, "the band list after the reply");
      const at = await evaluate<string>("document.activeElement.textContent.trim().slice(0, 40) + ' <' + document.activeElement.tagName + '>'");
      assert.ok(await evaluate<boolean>(`document.activeElement === ${focused}`), `focus still on ${what} after the reply, not on ${at}`);
    } finally {
      await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: hook.identifier });
    }
  };
  const tabs = (count: number) => async () => {
    for (let n = 0; n < count; n += 1) await key("Tab");
  };
  await check("N13 an /api/bands reply that lands after Tab 2 keeps focus on Bands, and the next Tab goes on from there", async () => {
    await bandsLandAfter(tabs(2), BANDS_ROW, "Bands");
    await key("Tab");
    assert.ok(await evaluate<boolean>(`document.activeElement === ${BANDS_TOGGLE}`), "Tab from Bands reaches the band list's toggle");
  });
  await check("N13 an /api/bands reply that lands with focus on Setlists, or on nothing, does not move it", async () => {
    await bandsLandAfter(tabs(1), `${PANEL}.querySelector("[data-nav=setlists]")`, "Setlists");
    await bandsLandAfter(async () => void (await evaluate("document.activeElement.blur()")), "document.body", "nothing");
  });
  await reloaded("!window.__nhBands");

  await check("N6 ✕, a tap outside and Escape shut it; Tab and Shift+Tab stay inside; focus returns to ☰", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await openMenu();
    assert.ok(await evaluate<boolean>(`!!${BUTTON}.querySelector("[data-icon=close]") && !${BUTTON}.querySelector("[data-icon=menu]")`), "☰ shows ✕ while open");
    assert.ok(await evaluate<boolean>(`document.querySelector(".nav-menu").contains(document.activeElement)`), "focus moved into the menu");
    for (const shift of [false, true]) {
      for (let n = 0; n < 8; n += 1) {
        await key("Tab", shift);
        assert.ok(await evaluate<boolean>(`document.querySelector(".nav-menu").contains(document.activeElement)`), `${shift ? "Shift+" : ""}Tab ${n + 1} stays in the menu`);
      }
    }
    await key("Escape");
    await until(SHUT, "Escape shutting the menu");
    assert.ok(await evaluate<boolean>(`document.activeElement === ${BUTTON}`), "focus back on ☰ after Escape");
    await openMenu();
    await evaluate(`${BUTTON}.click()`);
    await until(SHUT, "✕ shutting the menu");
    assert.ok(await evaluate<boolean>(`!!${BUTTON}.querySelector("[data-icon=menu]")`), "✕ is ☰ again");
    assert.ok(await evaluate<boolean>(`document.activeElement === ${BUTTON}`), "focus back on ☰ after ✕");
    await openMenu();
    const row = await box(`document.querySelector("#sheet-scroll a.song-row:last-of-type")`);
    await mouseAt(200, Math.min(700, row ? row.top + row.height / 2 : 600));
    await until(SHUT, "a tap outside shutting the menu");
    await settle(300);
    assert.equal(await hash(), "#/songs", "the tap outside opened nothing under it");
    assert.ok(await evaluate<boolean>(`document.activeElement === ${BUTTON}`), "focus back on ☰ after the tap outside");
  });

  await check("N7 an inline lyric edit, then the menu opened and shut: the words are kept, and Save waits for a real route change", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await go(`#/song/${SONG.id}`, `!!document.querySelector(".chart .pair .lyrics")`, "the song's lyrics");
    const at = await evaluate<{ x: number; y: number }>(`(() => {
      const el = [...document.querySelectorAll(".chart .pair .lyrics")].find((l) => l.textContent.trim().length > 3);
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + Math.min(12, r.width / 2), y: r.top + r.height / 2 };
    })()`);
    await mouseAt(at.x, at.y, 1);
    await mouseAt(at.x, at.y, 2);
    await until(`!!document.querySelector(".chart input")`, "the inline lyric editor");
    await site.send("Input.insertText", { text: "zq " });
    await settle(100);
    const menu = (await box(BUTTON))!;
    await mouseAt(menu.left + menu.width / 2, menu.top + menu.height / 2);
    await until(OPEN, "the menu open over the edit");
    await until(`!document.querySelector(".chart input")`, "the edit ended by the tap on ☰");
    assert.ok(await evaluate<boolean>(`document.querySelector(".chart").textContent.includes("zq ")`), "the typed words are in the chart");
    assert.equal(await evaluate<number>(QUESTIONS), 0, "no Save question with the menu open");
    await mouseAt(menu.left + menu.width / 2, menu.top + menu.height / 2);
    await until(SHUT, "✕ shutting the menu");
    await settle(400);
    assert.equal(await hash(), `#/song/${SONG.id}`, "still on the song");
    assert.ok(await evaluate<boolean>(`document.querySelector(".chart").textContent.includes("zq ")`), "the typed words survived the menu's history step");
    assert.equal(await evaluate<number>(QUESTIONS), 0, "no Save question after the menu shut");
    await pick("My Songs");
    await until(`location.hash === "#/songs" && ${QUESTIONS} === 1`, "the Save question on the real route change");
    await evaluate(`[...document.querySelectorAll("[role=dialog] button")].find((b) => b.textContent.trim() === "Don't save").click()`);
    await until(`${QUESTIONS} === 0`, "the question answered");
  });

  await check("N8 context rows: Messages in a room, the band on a band song and the gig screen, Tonight's gig on a gig sheet", async () => {
    const cases: [string, string, string][] = [
      [`#/messages/${bandId}`, "Messages", "#/messages"],
      [`#/band/${bandId}/song/${songId}`, "Porch Lights", `#/band/${bandId}`],
      [`#/live/band/${bandId}/${setlistId}/0`, "Porch Lights", `#/band/${bandId}`],
      [`#/band/${bandId}/plan/${gigId}`, "Porch Lights", `#/band/${bandId}`],
      [`#/gig/${bandId}/${gigId}/0`, "Tonight's gig", `#/gig/${bandId}/${gigId}`],
      [`#/gig/${bandId}/${gigId}`, "Porch Lights", `#/band/${bandId}`],
    ];
    for (const [from, name, to] of cases) {
      await go(from, `location.hash === ${js(from)} && !!${BUTTON}`, from);
      await openMenu();
      const seen = await rows();
      assert.deepEqual(seen.map((row) => row.text), [name, ...SECTIONS], `${from}: the rows`);
      assert.equal(seen[0].nav, "context", `${from}: ${name} is the context row`);
      assert.ok(!seen.some((row) => /^back$/i.test(row.text)), `${from}: no row called Back`);
      await pick(name);
      await until(at(to), `${name} landing on ${to}`);
    }
    await go("#/messages", `!!${BUTTON}`, "Messages");
    await openMenu();
    assert.deepEqual((await rows()).map((row) => row.text), SECTIONS, "Messages has the three sections and no context row");
    await key("Escape");
    await until(SHUT, "the menu shut");
  });

  await check("N10 a 40-letter band name at 344 px: the title is cut, carries the full text, and overlaps neither ☰ nor the door", async () => {
    assert.equal(LONG_NAME.length, 40);
    await width(344);
    await go(`#/band/${longId}`, `document.querySelector(".shell-header .shell-title")?.textContent === ${js(titled(LONG_NAME))}`, "the long band's title");
    await settle(300);
    const seen = await evaluate<{ cut: boolean; full: string | null; style: string; page: number; view: number }>(`(() => {
      const t = document.querySelector(".shell-header .shell-title");
      const s = getComputedStyle(t);
      return { cut: t.scrollWidth > t.clientWidth, full: t.getAttribute("title"), style: s.textOverflow + " " + s.whiteSpace, page: document.documentElement.scrollWidth, view: innerWidth };
    })()`);
    assert.ok(seen.cut, "the title is cut");
    assert.equal(seen.style, "ellipsis nowrap", "on one line, with an ellipsis");
    assert.equal(seen.full, titled(LONG_NAME), "the full text is in title");
    assert.ok(seen.page <= seen.view, `no sideways scroll (${seen.page} > ${seen.view})`);
    const title = (await box(`document.querySelector(".shell-header .shell-title")`))!;
    const menu = (await box(BUTTON))!;
    const door = (await box(`document.querySelector(".shell-header [aria-label=Settings]")`))!;
    assert.ok(menu.right <= title.left + 0.5 && title.right <= door.left + 0.5, `title ${js(title)} clear of ☰ ${js(menu)} and the door ${js(door)}`);
    assert.ok(menu.width >= 44 && menu.height >= 44, `☰ is at least 44 px (${menu.width}×${menu.height})`);
    await openMenu();
    const boxes = await evaluate<{ w: number; h: number; right: number }[]>(
      `[...${PANEL}.querySelectorAll("[data-nav]")].map((r) => { const b = r.getBoundingClientRect(); return { w: b.width, h: b.height, right: b.right }; })`,
    );
    assert.ok(boxes.length === 3 && boxes.every((b) => b.w >= 44 && b.h >= 44 && b.right <= 344), `rows at least 44 px and on screen: ${js(boxes)}`);
    await key("Escape");
    await until(SHUT, "the menu shut");
    await width(390);
  });

  await check("N11 an account switch on the same phone leaves the menu shut and the last account's band name out of the title", async () => {
    await go(`#/band/${longId}`, `document.querySelector(".shell-header .shell-title")?.textContent === ${js(titled(LONG_NAME))}`, "Pat's long band");
    await go("#/songs", SONG_LIST, "My Songs");
    await app.openMenu();
    await app.pick("Account");
    await until(`[...document.querySelectorAll(".account-sheet[data-step=account] button")].some((b) => b.textContent.trim() === "Sign out")`, "Sign out");
    await evaluate(`[...document.querySelectorAll(".account-sheet[data-step=account] button")].find((b) => b.textContent.trim() === "Sign out").click()`);
    await until(`localStorage.getItem("leadSheetsSignedIn") === null && document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-out", 15000);
    await app.signUp("Sam Other");
    await until(`!!localStorage.getItem("leadSheetsSignedIn") && !document.querySelector(".account-sheet[data-step]")`, "Sam signed in", 15000);
    if (await evaluate<boolean>(`!!document.querySelector(".settings")`)) await app.closeMenu();
    assert.ok(await evaluate<boolean>(SHUT), "the menu is shut after the switch");
    // Sam is not in Pat's band, so the band page may send him on to #/bands as soon as the room refuses. Every title the
    // header shows while the address is Pat's band is recorded, so the case holds however fast that refusal comes.
    await evaluate(`(() => {
      window.__nhSeen = [];
      const note = () => { if (${at(`#/band/${longId}`)}) __nhSeen.push({ title: document.querySelector(".shell-header .shell-title")?.textContent ?? null, menu: !!${BUTTON} }); };
      window.__nhWatch = new MutationObserver(note);
      __nhWatch.observe(document.body, { subtree: true, childList: true, characterData: true });
      window.addEventListener("hashchange", () => requestAnimationFrame(note));
    })()`);
    await go(`#/band/${longId}`, `__nhSeen.length > 0 && (location.hash === "#/bands" || ${at(`#/band/${longId}`)})`, "Pat's band address as Sam");
    await settle(1500);
    const seen = await evaluate<{ title: string | null; menu: boolean }[]>(`(__nhWatch.disconnect(), __nhSeen)`);
    const titles = [...new Set(seen.map((s) => s.title))];
    assert.ok(titles.every((t) => !t?.includes(LONG_NAME)), `Sam's title never shows Pat's band: ${js(titles)}`);
    assert.equal(seen.at(-1)?.title, titled("Bands"), `Pat's band address as Sam is titled Bands: ${js(titles)}`);
    assert.ok(seen.at(-1)?.menu, "☰ is in the header on Pat's band address as Sam");
    const title = await titleText();
    assert.ok(!title.includes(LONG_NAME), `Sam's title does not show Pat's band: ${js(title)}`);
    assert.equal(title, titled("Bands"));
  });

  // ---------------------------------------------------------------- a guest-pass phone
  const terry = await passwordPlayer(open.base, origin, "Terry Bass", "terrybass");
  const guestBand = ok(await terry.call("/api/bands/create", { name: "The Blue Notes" }), "Terry makes The Blue Notes").bandId as string;
  const guestSong = ok(await terry.call("/api/bands/library/share-song", { bandId: guestBand, song: chart, choice: "public", localId: null }), "Terry shares a song").songId as string;
  const guestSet = ok(await terry.call("/api/bands/library/share-setlist", { bandId: guestBand, name: "Elks set", songIds: [guestSong], tags: [], choice: "public", localId: null }), "Terry's set").setlistId as string;
  const guestGig = ok(await terry.call("/api/bands/gig/plan", { bandId: guestBand, setlistId: guestSet, name: "Friday at the Elks", date: today(), lineup: [terry.userId], leader: terry.userId }), "Terry's gig").gig
    .gigId as string;
  const pass = ok(await terry.call("/api/bands/guests/create", { bandId: guestBand, gigId: guestGig, passId: `pass_${"a".repeat(22)}`, name: "Robin", canSeeChat: false, canSeeSetlists: false }), "a pass") as {
    link: string;
  };

  await check("N8 a guest-pass phone's menu holds Guest pass, and Tonight's gig on a gig sheet, never My Songs, Setlists or Bands; the Guest door has the word and no ☰", async () => {
    await fresh(`${origin}/#/songs`);
    await until(`!!document.querySelector(".shell-header")`, "the app on a new phone", 20000);
    await site.send("Page.navigate", { url: pass.link });
    await until(`(document.querySelector(".guest-pass-sheet")?.textContent ?? "").includes("Join")`, "the pass sheet", 15000);
    await evaluate(`[...document.querySelectorAll(".guest-pass-sheet button")].find((b) => b.textContent.trim().startsWith("Join as a guest")).click()`);
    const gigScreen = `#/gig/${guestBand}/${guestGig}`;
    await until(`location.hash === ${js(gigScreen)} && !!document.querySelector(".gig-view")`, "the gig view", 15000);
    const door = await evaluate<{ text: string; icons: number }>(`(() => { const d = document.querySelector(".shell-header [aria-label=Settings]"); return { text: d.textContent.trim(), icons: d.querySelectorAll("svg").length }; })()`);
    assert.deepEqual(door, { text: "Guest", icons: 0 }, "the Guest door has the word and no ☰");
    await openMenu();
    assert.deepEqual((await rows()).map((row) => row.text), ["Guest pass"], "the gig view's rows");
    await key("Escape");
    await until(SHUT, "the menu shut");
    await go(`${gigScreen}/0`, `!!${BUTTON}`, "the gig sheet");
    await openMenu();
    assert.deepEqual((await rows()).map((row) => row.text), ["Tonight's gig", "Guest pass"], "the gig sheet's rows");
    await pick("Tonight's gig");
    await until(`location.hash === ${js(gigScreen)} && !!document.querySelector(".gig-view")`, "Tonight's gig landing on the gig view");
    await pick("Guest pass");
    await until(`!!document.querySelector(".guest-home")`, "Guest pass landing on the guest home");
    await openMenu();
    const home = await rows();
    assert.deepEqual(home.map((row) => [row.text, row.current]), [["Guest pass", true]], "the guest home's one row is the current one");
    assert.equal(await evaluate<number>(`document.querySelectorAll("[data-nav=songs], [data-nav=setlists], [data-nav=bands]").length`), 0, "no section rows anywhere on a guest-pass phone");
    await key("Escape");
    await until(SHUT, "the menu shut");
  });

  // ---------------------------------------------------------------- the wall
  await check("N9 on the wall (account required, no account) nothing of the menu or header is on the page", async () => {
    apiBase = walled.base;
    await fresh(`${origin}/#/songs`);
    await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall", 20000);
    await settle(500);
    assert.equal(await evaluate<number>(`document.querySelectorAll(".shell-header, .nav-menu, .nav-menu-btn, .nav-menu-panel, .nav-menu-dim, [data-nav]").length`), 0, "no header and no menu on the wall");
    apiBase = open.base;
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "the page logged no errors"));
} catch (error) {
  failed += 1;
  console.log(`FAIL the run stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  await site.close();
  await open.worker.dispose();
  await walled.worker.dispose();
}

if (failed > 0) {
  console.log(`check:nav-hamburger: ${failed} failed`);
  process.exit(1);
}
console.log("check:nav-hamburger passed");
