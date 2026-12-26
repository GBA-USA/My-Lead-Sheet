import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bandMenuHref, setlistsHref } from "../src/route.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * The expandable Bands tree inside the ☰ menu (src/nav-bands.tsx, src/nav-menu.tsx, src/nav-menu.css),
 * verified against the built app and a local Worker in real headless Chrome.
 *
 * - T1 Bands opens to account's bands (server sort order); band opens to Setlists, Chat, Members, and Invite only
 *      when created is true (hides Invite when false or missing); empty shows "No bands yet."; guest pass has no Bands row.
 * - T2 addresses match bandMenuHref; tapping band name or a sub-row navigates and closes the menu.
 * - T3 toggle button expands/collapses without navigating; name link navigates without expanding; state resets when menu closes.
 * - T4 on band Chat: Bands + active band open by default (other bands closed), Chat carries aria-current="page"; on #/bands only Bands is open.
 * - T5 unread count on Chat row comes from App's inbox (no extra /api/chat request on menu open) and clears when read.
 * - T6 signed out: no /api/bands request, plain Bands button; session ended with no signal (kept): cached list, no request.
 * - T7 offline first open: plain Bands button, no error text; back online: list loads.
 * - T8 account switch: zero frames of prior player's bands.
 * - T9 removed from band while menu closed: gone on next open after quiet refresh.
 * - T10 20 bands at 344x600: menu scrolls inside itself, top three rows reachable and My Songs tappable, every row/button >= 44 px.
 * - T11 keyboard: Tab order through rows and toggles, Enter/Space toggles branches, Escape closes and returns focus to ☰.
 * - T12 a failed refresh (offline, 500, 429, or a 200 page with no list in it) keeps the cached bands and shows no error.
 * - T13 the menu left open while the signal returns: the list updates in place, still open.
 * - UI proof: 360/390/768/1024/1280 px, light and dark, tap boxes >= 44 px, no horizontal scroll, left rule & indent,
 *      for Bands closed, open, and one band open across 1, 3, and 20 bands.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const shots = process.env.SHOTS ?? "";
if (shots) mkdirSync(shots, { recursive: true });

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
const BANDS_BTN = `${PANEL}?.querySelector("[data-nav=bands]")`;
const BANDS_TOGGLE = `${BANDS_BTN}?.parentElement?.querySelector("button[aria-expanded][aria-controls]")`;
const BANDS_BOX = `(() => { const t = ${BANDS_TOGGLE}; const id = t?.getAttribute("aria-controls"); return id ? document.getElementById(id) : null; })()`;
const bandRowExpr = (bandId: string) =>
  `(() => { const box = ${BANDS_BOX}; if (!box) return null; const a = [...box.querySelectorAll("a[href]")].find((el) => el.getAttribute("href") === ${js(bandMenuHref(bandId, "setlists"))} && el.parentElement?.querySelector("button[aria-expanded][aria-controls]")); return a ? a.parentElement : null; })()`;
const bandLinkExpr = (bandId: string) => `(${bandRowExpr(bandId)})?.querySelector("a[href]")`;
const bandToggleExpr = (bandId: string) => `(${bandRowExpr(bandId)})?.querySelector("button[aria-expanded][aria-controls]")`;
const bandPartsBoxExpr = (bandId: string) =>
  `(() => { const t = ${bandToggleExpr(bandId)}; const id = t?.getAttribute("aria-controls"); return id ? document.getElementById(id) : null; })()`;

let apiBase = "";
const site = await openSite(root, "check-nav-bands-tree", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const vars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
const open = await startApi({ ...vars, ACCOUNT_REQUIRED: "" });
apiBase = open.base;

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const hash = () => evaluate<string>("location.hash");
  const until = (expression: string, what: string, ms = 10000) => app.until(expression, what, ms);

  const viewport = async (width: number, height = 780) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 768 });
    await evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const setOffline = async (offline: boolean) => {
    await site.send("Network.emulateNetworkConditions", {
      offline,
      latency: 0,
      downloadThroughput: offline ? 0 : -1,
      uploadThroughput: offline ? 0 : -1,
    });
    await evaluate(`window.dispatchEvent(new Event(${js(offline ? "offline" : "online")}))`);
    await settle(150);
  };
  const fresh = async (url: string) => {
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
    await site.send("Page.navigate", { url });
  };
  const go = async (to: string, ready: string, what: string) => {
    await evaluate(`location.hash = ${js(to)}`);
    await until(ready, what, 15000);
  };
  const openMenu = async () => {
    if (!(await evaluate<boolean>(OPEN))) {
      assert.ok(await evaluate<boolean>(`!!${BUTTON}`), `☰ button present at ${await hash()}`);
      await evaluate(`${BUTTON}.click()`);
    }
    await until(OPEN, "the menu open");
  };
  const closeMenu = async () => {
    if (await evaluate<boolean>(OPEN)) {
      await evaluate(`${BUTTON}.click()`);
      await until(SHUT, "the menu shut");
    }
  };
  const key = async (name: "Tab" | "Escape" | "Enter" | " ", shift = false) => {
    const code = name === "Tab" ? 9 : name === "Escape" ? 27 : name === "Enter" ? 13 : 32;
    const keyCode = name === " " ? "Space" : name;
    const text = name === "Enter" ? "\r" : name === " " ? " " : undefined;
    await site.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: name,
      code: keyCode,
      windowsVirtualKeyCode: code,
      ...(text ? { text, unmodifiedText: text } : {}),
      modifiers: shift ? 8 : 0,
    });
    await site.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: name,
      code: keyCode,
      windowsVirtualKeyCode: code,
      modifiers: shift ? 8 : 0,
    });
    await settle(60);
  };
  const appCall = (path: string, body: object) =>
    evaluate<{ status: number; body: any }>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const ok = (reply: { status: number; body: any }, what: string) => {
    assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
    return reply.body;
  };
  const bandsRequests = () =>
    evaluate<number>(`performance.getEntriesByType("resource").filter((e) => new URL(e.name).pathname === "/api/bands").length`);
  const chatRequests = () =>
    evaluate<number>(`performance.getEntriesByType("resource").filter((e) => new URL(e.name).pathname === "/api/chat").length`);
  const visibleBandNames = () =>
    evaluate<string[]>(
      `(() => { const box = ${BANDS_BOX}; if (!box || box.getClientRects().length === 0) return []; return [...box.querySelectorAll("button[aria-expanded][aria-controls]")].map((t) => t.parentElement?.querySelector("a[href]")?.textContent.trim() ?? "").filter(Boolean); })()`,
    );
  const visibleParts = (bandId: string) =>
    evaluate<{ label: string; href: string | null; current: boolean; badge: string | null }[]>(
      `(() => { const box = ${bandPartsBoxExpr(bandId)}; if (!box || box.getClientRects().length === 0) return []; return [...box.querySelectorAll("a[href]")].map((a) => { const badge = a.querySelector(".chat-badge")?.textContent.trim() ?? null; const clone = a.cloneNode(true); clone.querySelectorAll(".chat-badge").forEach((n) => n.remove()); return { label: clone.textContent.trim(), href: a.getAttribute("href"), current: a.getAttribute("aria-current") === "page", badge }; }); })()`,
    );

  const SONG_LIST = `!!document.querySelector("#sheet-scroll .song-list")`;
  const BANDS_TAB = `!!document.querySelector("#sheet-scroll .bands-tab")`;

  // ---------------------------------------------------------------- T6 (signed out)
  await viewport(390, 780);
  await fresh(`${origin}/#/songs`);
  await until(`!!document.querySelector(".shell-header") && ${SONG_LIST}`, "My Songs signed out", 20000);

  await check("T6 signed out: no /api/bands request, plain Bands link without toggle", async () => {
    const before = await bandsRequests();
    await openMenu();
    await settle(400);
    const after = await bandsRequests();
    assert.equal(after, before, `no /api/bands request while signed out (${before} -> ${after})`);
    assert.ok(await evaluate<boolean>(`!!${BANDS_BTN}`), "Bands row exists");
    assert.equal(await evaluate<boolean>(`!!${BANDS_TOGGLE}`), false, "no toggle button on Bands while signed out");
    await closeMenu();
  });

  // ---------------------------------------------------------------- Sign up Pat (0 bands -> empty state)
  await app.signUp("Pat Keys");
  await until(`!!localStorage.getItem("leadSheetsSignedIn") && !document.querySelector(".account-sheet[data-step]")`, "Pat signed in", 15000);

  await check("T1 empty state: signed in with 0 bands expands to No bands yet.", async () => {
    await openMenu();
    await until(`!!${BANDS_TOGGLE}`, "Bands toggle button once empty list loads");
    await evaluate(`${BANDS_TOGGLE}.click()`);
    await until(`${BANDS_TOGGLE}?.getAttribute("aria-expanded") === "true" && (${BANDS_BOX}?.textContent ?? "").includes("No bands yet.")`, "No bands yet. shown");
    await closeMenu();
  });

  // ---------------------------------------------------------------- T7 offline first open -> back online
  await check("T7 offline first open: plain link, no error; back online: list loads", async () => {
    const firstBand = ok(await appCall("/api/bands/create", { name: "Porch Lights" }), "Pat creates Porch Lights").bandId as string;
    // Reload so the in-memory band cache is empty while Pat stays signed in.
    await evaluate(`window.__navReloadMark = true`);
    await site.send("Page.reload");
    await until(`!window.__navReloadMark && !!document.querySelector(".shell-header") && ${SONG_LIST}`, "reloaded My Songs", 15000);
    await settle(400);
    await setOffline(true);
    try {
      await openMenu();
      await settle(500);
      assert.equal(await evaluate<boolean>(`!!${BANDS_TOGGLE}`), false, "offline first open renders plain Bands link with no toggle");
      const panelText = await evaluate<string>(`${PANEL}?.textContent ?? ""`);
      assert.ok(!/can't reach|error|offline|try again/i.test(panelText), `no blocking error text in menu: ${js(panelText)}`);
      assert.equal(await evaluate<number>(`${PANEL}?.querySelectorAll("[role=alert]").length ?? 0`), 0, "no alert inside menu");
    } finally {
      await closeMenu();
      await setOffline(false);
    }
    await openMenu();
    await until(`!!${BANDS_TOGGLE}`, "Bands toggle loads once back online");
    await evaluate(`${BANDS_TOGGLE}.click()`);
    await until(`(${BANDS_BOX}?.textContent ?? "").includes("Porch Lights")`, "Porch Lights loads back online");
    const names = await visibleBandNames();
    assert.deepEqual(names, ["Porch Lights"], `loaded bands after back online (created ${firstBand})`);
    await closeMenu();
  });

  // ---------------------------------------------------------------- Add a non-created band (Terry's Blue Notes) + third band (Zebra Echo)
  const terry = await passwordPlayer(open.base, origin, "Terry Bass", "terrybass");
  const blueId = ok(await terry.call("/api/bands/create", { name: "Blue Notes" }), "Terry creates Blue Notes").bandId as string;
  const blueCode = ok(await terry.call("/api/codes", { kind: "band", bandId: blueId }), "Terry makes Blue Notes code").code as string;
  ok(await appCall("/api/bands/join", { code: blueCode }), "Pat joins Blue Notes");
  const porchId = (ok(await evaluate(`fetch("/api/bands").then(async (r) => ({ status: r.status, body: await r.json() }))`), "list Pat bands").bands as { bandId: string; name: string }[]).find((b) => b.name === "Porch Lights")!.bandId;
  const zebraId = ok(await appCall("/api/bands/create", { name: "Zebra Echo" }), "Pat creates Zebra Echo").bandId as string;

  await check("T1 Bands opens to account's bands in server order; Invite shown only when created is true (hidden when false or missing)", async () => {
    await openMenu();
    await until(`!!${BANDS_TOGGLE}`, "Bands toggle");
    await evaluate(`${BANDS_TOGGLE}.click()`);
    await until(`(${BANDS_BOX}?.textContent ?? "").includes("Zebra Echo") && (${BANDS_BOX}?.textContent ?? "").includes("Blue Notes")`, "all 3 bands listed");
    assert.deepEqual(await visibleBandNames(), ["Blue Notes", "Porch Lights", "Zebra Echo"], "server sort order preserved");

    // Expand creator band (Porch Lights): 4 items including Invite
    await evaluate(`${bandToggleExpr(porchId)}.click()`);
    await until(`${bandToggleExpr(porchId)}?.getAttribute("aria-expanded") === "true"`, "Porch Lights expanded");
    const porchParts = await visibleParts(porchId);
    assert.deepEqual(porchParts.map((p) => p.label), ["Setlists", "Chat", "Members", "Invite"], "creator band shows Setlists, Chat, Members, Invite");

    // Expand non-creator band (Blue Notes): 3 items, no Invite
    await evaluate(`${bandToggleExpr(blueId)}.click()`);
    await until(`${bandToggleExpr(blueId)}?.getAttribute("aria-expanded") === "true"`, "Blue Notes expanded");
    const blueParts = await visibleParts(blueId);
    assert.deepEqual(blueParts.map((p) => p.label), ["Setlists", "Chat", "Members"], "non-creator band hides Invite");
    await closeMenu();

    // Missing `created` property from server also hides Invite
    await evaluate(`(() => {
      const realFetch = window.fetch.bind(window);
      window.__restoreBandsFetch = () => { window.fetch = realFetch; };
      window.fetch = async (input, init) => {
        const res = await realFetch(input, init);
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (new URL(url, location.href).pathname === "/api/bands" && (!init?.method || init.method === "GET")) {
          const data = await res.clone().json();
          const stripped = { bands: (data.bands ?? []).map(({ created, ...rest }) => rest) };
          return new Response(JSON.stringify(stripped), { status: 200, headers: { "content-type": "application/json" } });
        }
        return res;
      };
    })()`);
    try {
      await openMenu();
      await evaluate(`${BANDS_TOGGLE}.click()`);
      await until(`${bandToggleExpr(porchId)} !== null`, "Porch Lights row");
      await settle(400);
      await evaluate(`${bandToggleExpr(porchId)}.click()`);
      await until(`${bandToggleExpr(porchId)}?.getAttribute("aria-expanded") === "true"`, "Porch Lights expanded with missing created");
      const missingCreatedParts = await visibleParts(porchId);
      assert.deepEqual(missingCreatedParts.map((p) => p.label), ["Setlists", "Chat", "Members"], "missing created hides Invite");
      await closeMenu();
    } finally {
      await evaluate(`window.__restoreBandsFetch?.(); delete window.__restoreBandsFetch;`);
    }
    // Reopen once so cache refreshes back with real `created: true`
    await openMenu();
    await settle(400);
    await closeMenu();
  });

  await check("T2 addresses match bandMenuHref; tap navigates and closes menu", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await openMenu();
    await evaluate(`${BANDS_TOGGLE}.click()`);
    await until(`!!${bandToggleExpr(porchId)}`, "Porch Lights row");
    assert.equal(await evaluate<string | null>(`${bandLinkExpr(porchId)}?.getAttribute("href")`), bandMenuHref(porchId, "setlists"), "band name href matches bandMenuHref(id, setlists)");
    await evaluate(`${bandToggleExpr(porchId)}.click()`);
    await until(`${bandToggleExpr(porchId)}?.getAttribute("aria-expanded") === "true"`, "Porch Lights expanded");
    const parts = await visibleParts(porchId);
    assert.deepEqual(
      parts.map((p) => [p.label, p.href]),
      [
        ["Setlists", bandMenuHref(porchId, "setlists")],
        ["Chat", bandMenuHref(porchId, "chat")],
        ["Members", bandMenuHref(porchId, "members")],
        ["Invite", bandMenuHref(porchId, "invite")],
      ],
      "every sub-row href matches bandMenuHref",
    );
    // Tap Chat -> navigates to bandMenuHref(porchId, "chat") and closes menu
    await evaluate(`[...${bandPartsBoxExpr(porchId)}.querySelectorAll("a[href]")].find((a) => a.getAttribute("href") === ${js(bandMenuHref(porchId, "chat"))}).click()`);
    await until(`location.hash === ${js(bandMenuHref(porchId, "chat"))} && ${SHUT}`, "Chat link navigated and closed menu");

    // Tap band name link -> navigates to bandMenuHref(blueId, "setlists") (or its Setlists redirect until band-page-setlists lands) and closes menu
    await openMenu();
    await until(`!!${bandLinkExpr(blueId)}`, "Blue Notes link");
    assert.equal(await evaluate<string | null>(`${bandLinkExpr(blueId)}?.getAttribute("href")`), bandMenuHref(blueId, "setlists"), "Blue Notes link href matches bandMenuHref");
    await evaluate(`${bandLinkExpr(blueId)}.click()`);
    await until(`(location.hash === ${js(bandMenuHref(blueId, "setlists"))} || location.hash === ${js(setlistsHref(blueId))}) && ${SHUT}`, "band name link navigated to setlists and closed menu");
  });

  await check("T3 toggle button expands without navigating; name link navigates without expanding; state resets on close", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await openMenu();
    assert.equal(await evaluate<string | null>(`${BANDS_TOGGLE}?.getAttribute("aria-expanded")`), "false", "Bands starts closed on My Songs");
    await evaluate(`${BANDS_TOGGLE}.click()`);
    await until(`${BANDS_TOGGLE}?.getAttribute("aria-expanded") === "true"`, "Bands toggled open");
    assert.equal(await hash(), "#/songs", "Bands toggle did not navigate");
    assert.ok(await evaluate<boolean>(OPEN), "menu stayed open after Bands toggle");

    assert.equal(await evaluate<string | null>(`${bandToggleExpr(porchId)}?.getAttribute("aria-expanded")`), "false", "band starts closed");
    await evaluate(`${bandToggleExpr(porchId)}.click()`);
    await until(`${bandToggleExpr(porchId)}?.getAttribute("aria-expanded") === "true"`, "band toggled open");
    assert.equal(await hash(), "#/songs", "band toggle did not navigate");
    assert.ok(await evaluate<boolean>(OPEN), "menu stayed open after band toggle");

    // Close and reopen: state resets to closed
    await closeMenu();
    await openMenu();
    assert.equal(await evaluate<string | null>(`${BANDS_TOGGLE}?.getAttribute("aria-expanded")`), "false", "Bands reset to closed after menu close");

    // Tapping Bands name button navigates to #/bands without expanding first
    await evaluate(`${BANDS_BTN}.click()`);
    await until(`location.hash === "#/bands" && ${BANDS_TAB} && ${SHUT}`, "Bands name link navigated to #/bands and closed menu");
  });

  await check("T4 on band Chat: Bands + active band open by default, Chat has aria-current=page", async () => {
    // On #/bands: Bands is open by default, all individual bands closed
    await go("#/bands", BANDS_TAB, "Bands tab");
    await openMenu();
    assert.equal(await evaluate<string | null>(`${BANDS_TOGGLE}?.getAttribute("aria-expanded")`), "true", "Bands open by default on #/bands");
    assert.equal(await evaluate<string | null>(`${bandToggleExpr(porchId)}?.getAttribute("aria-expanded")`), "false", "individual band closed by default on #/bands");
    await closeMenu();

    // On band Chat: Bands + active band open, other bands closed, Chat carries aria-current="page"
    await go(bandMenuHref(porchId, "chat"), `!!document.querySelector(".band-page")`, "Porch Lights Chat");
    await openMenu();
    assert.equal(await evaluate<string | null>(`${BANDS_TOGGLE}?.getAttribute("aria-expanded")`), "true", "Bands open on band Chat");
    assert.equal(await evaluate<string | null>(`${bandToggleExpr(porchId)}?.getAttribute("aria-expanded")`), "true", "active band open on band Chat");
    assert.equal(await evaluate<string | null>(`${bandToggleExpr(blueId)}?.getAttribute("aria-expanded")`), "false", "inactive band closed on band Chat");
    const parts = await visibleParts(porchId);
    assert.deepEqual(parts.filter((p) => p.current).map((p) => p.label), ["Chat"], "Chat carries aria-current=page");

    // Collapse active band, close menu, reopen -> default-open restored
    await evaluate(`${bandToggleExpr(porchId)}.click()`);
    await until(`${bandToggleExpr(porchId)}?.getAttribute("aria-expanded") === "false"`, "collapsed active band");
    await closeMenu();
    await openMenu();
    assert.equal(await evaluate<string | null>(`${bandToggleExpr(porchId)}?.getAttribute("aria-expanded")`), "true", "reopening restores active band open");
    await closeMenu();
  });

  await check("T5 unread count on Chat row uses inbox (no new /api/chat request) and clears when read", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    ok(await terry.call("/api/chat/send", { roomId: blueId, msgId: "nav_msg_1", text: "Soundcheck at 7" }), "Terry sends message 1");
    ok(await terry.call("/api/chat/send", { roomId: blueId, msgId: "nav_msg_2", text: "Bring spare cables" }), "Terry sends message 2");
    // Trigger visibilitychange so App's useInbox refreshes /api/chat while on My Songs.
    await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await until(`Number(document.querySelector(".settings-door .chat-badge")?.dataset.count ?? 0) >= 2`, "App inbox reflects 2 unread messages");

    const chatBefore = await chatRequests();
    await openMenu();
    await evaluate(`${BANDS_TOGGLE}.click()`);
    await until(`!!${bandToggleExpr(blueId)}`, "Blue Notes row");
    await evaluate(`${bandToggleExpr(blueId)}.click()`);
    await until(`${bandToggleExpr(blueId)}?.getAttribute("aria-expanded") === "true"`, "Blue Notes expanded");
    const partsUnread = await visibleParts(blueId);
    assert.equal(partsUnread.find((p) => p.label === "Chat")?.badge, "2", "Chat row displays unread count 2");
    assert.equal(await chatRequests(), chatBefore, "opening menu made no new /api/chat request");

    // Tap Chat row to read the thread, then verify badge clears
    await evaluate(`[...${bandPartsBoxExpr(blueId)}.querySelectorAll("a[href]")].find((a) => a.getAttribute("href") === ${js(bandMenuHref(blueId, "chat"))}).click()`);
    await until(`location.hash === ${js(bandMenuHref(blueId, "chat"))} && !!document.querySelector(".band-page") && document.body.textContent.includes("Bring spare cables")`, "Blue Notes chat read", 15000);
    await until(`!document.querySelector(".settings-door .chat-badge")`, "unread count cleared in inbox");
    await openMenu();
    const partsRead = await visibleParts(blueId);
    assert.equal(partsRead.find((p) => p.label === "Chat")?.badge, null, "Chat row unread badge cleared after reading");
    await closeMenu();
  });

  await check("T6 session ended with no signal (kept): cached list shown, no /api/bands request", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    // Ensure cache is populated for Pat
    await openMenu();
    await settle(400);
    await closeMenu();

    // End Pat's session on the server (clear cookies + trigger visibilitychange -> 401 -> endSession sets leadSheetsSessionEnded)
    await site.send("Network.clearBrowserCookies");
    await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await until(`localStorage.getItem("leadSheetsSessionEnded") !== null`, "session ended marked", 15000);
    await setOffline(true);
    try {
      // With no signal, forced sign-in sheet closes (`kept` is true)
      await until(`!document.querySelector(".account-sheet[data-step]")`, "forced sheet hidden while offline (kept)", 10000);
      const before = await bandsRequests();
      await openMenu();
      await settle(300);
      assert.equal(await bandsRequests(), before, "no /api/bands request while session ended and offline (kept)");
      assert.ok(await evaluate<boolean>(`!!${BANDS_TOGGLE}`), "cached Bands toggle shown while kept");
      await evaluate(`${BANDS_TOGGLE}.click()`);
      assert.deepEqual(await visibleBandNames(), ["Blue Notes", "Porch Lights", "Zebra Echo"], "cached bands shown while kept");
      await closeMenu();
    } finally {
      await setOffline(false);
    }
    // Wait for forced sheet, sign back in as Pat via fresh session so later tests continue cleanly
    await fresh(`${origin}/#/songs`);
    await until(`!!document.querySelector(".shell-header") && ${SONG_LIST}`, "fresh My Songs", 20000);
  });

  // ---------------------------------------------------------------- Re-sign in as Pat2 for T9, T8, T11, T10, UI proof
  await app.signUp("Pat Two");
  await until(`!!localStorage.getItem("leadSheetsSignedIn") && !document.querySelector(".account-sheet[data-step]")`, "Pat Two signed in", 15000);
  const patTwoId = await evaluate<string>(`localStorage.getItem("leadSheetsSignedIn")`);
  const patOnlyId = ok(await appCall("/api/bands/create", { name: "Pat Only Band" }), "Pat Two creates Pat Only Band").bandId as string;
  const blueCode2 = ok(await terry.call("/api/codes", { kind: "band", bandId: blueId }), "Terry code for Pat Two").code as string;
  ok(await appCall("/api/bands/join", { code: blueCode2 }), "Pat Two joins Blue Notes");

  await check("T9 removed from band while menu closed: gone on next open", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await openMenu();
    await until(`!!${BANDS_TOGGLE}`, "Bands toggle");
    await evaluate(`${BANDS_TOGGLE}.click()`);
    await until(`(${BANDS_BOX}?.textContent ?? "").includes("Blue Notes") && (${BANDS_BOX}?.textContent ?? "").includes("Pat Only Band")`, "both bands visible");
    await closeMenu();

    // Terry removes Pat Two from Blue Notes while menu is closed
    ok(await terry.call("/api/bands/remove", { bandId: blueId, userId: patTwoId }), "Terry removes Pat Two from Blue Notes");

    await openMenu();
    await evaluate(`${BANDS_TOGGLE}.click()`);
    await until(`!(${BANDS_BOX}?.textContent ?? "").includes("Blue Notes") && (${BANDS_BOX}?.textContent ?? "").includes("Pat Only Band")`, "removed band disappears after quiet refresh");
    assert.deepEqual(await visibleBandNames(), ["Pat Only Band"], "only remaining band shown");
    await closeMenu();
  });

  // ---------------------------------------------------------------- T12, T13: the refresh fails, or comes back, with a cached list
  type Canned = { status: number; type: string; body: string };
  /** Records how each of the app's GET /api/bands reads ended (its status, or "unreachable"). While `__bandsCanned` is set, that reply answers instead of the Worker. */
  const watchBandsReads = () =>
    evaluate(`(() => {
      const realFetch = window.fetch.bind(window);
      window.__bandsReads = [];
      window.__bandsCanned = null;
      window.__unwatchBandsReads = () => { window.fetch = realFetch; };
      window.fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (new URL(url, location.href).pathname !== "/api/bands") return realFetch(input, init);
        const canned = window.__bandsCanned;
        try {
          const reply = canned ? new Response(canned.body, { status: canned.status, headers: { "content-type": canned.type } }) : await realFetch(input, init);
          window.__bandsReads.push(reply.status);
          return reply;
        } catch (error) {
          window.__bandsReads.push("unreachable");
          throw error;
        }
      };
    })()`);
  const unwatchBandsReads = () => evaluate(`window.__unwatchBandsReads?.()`);
  const answerBandsWith = (canned: Canned | null) => evaluate(`(window.__bandsReads = [], window.__bandsCanned = ${js(canned)}, true)`);
  const bandsRead = async (what: string) => {
    await until(`window.__bandsReads.length > 0`, `a /api/bands read ended (${what})`);
    await settle(200);
    return evaluate<number | string>(`window.__bandsReads.at(-1)`);
  };

  await check("T12 a failed refresh keeps the cached bands: offline, 500, 429, and a 200 page with no list", async () => {
    const json = "application/json";
    const failures: { name: string; ends: number | string; offline?: true; canned: Canned | null }[] = [
      { name: "offline", ends: "unreachable", offline: true, canned: null },
      { name: "500", ends: 500, canned: { status: 500, type: json, body: js({ error: "server" }) } },
      { name: "429", ends: 429, canned: { status: 429, type: json, body: js({ error: "slow-down" }) } },
      { name: "200 sign-in page from the Wi-Fi", ends: 200, canned: { status: 200, type: "text/html", body: "<html><body>Sign in to this Wi-Fi</body></html>" } },
    ];
    const seen: object[] = [];
    await go("#/songs", SONG_LIST, "My Songs");
    await watchBandsReads();
    try {
      for (const { name, offline, canned } of failures) {
        await answerBandsWith(null);
        await openMenu();
        assert.equal(await bandsRead(`${name}: the good read before it`), 200, `${name}: the list was cached first`);
        await closeMenu();

        await answerBandsWith(canned);
        if (offline) await setOffline(true);
        try {
          await openMenu();
          const ends = await bandsRead(name);
          await evaluate(`${BANDS_TOGGLE}?.click()`);
          await settle(100);
          seen.push({
            name,
            ends,
            bands: await visibleBandNames(),
            saysNoBands: await evaluate<boolean>(`${PANEL}.textContent.includes("No bands yet.")`),
            alerts: await evaluate<number>(`${PANEL}.querySelectorAll("[role=alert]").length`),
          });
          await closeMenu();
        } finally {
          if (offline) await setOffline(false);
        }
      }
    } finally {
      await unwatchBandsReads();
    }
    assert.deepEqual(
      seen,
      failures.map(({ name, ends }) => ({ name, ends, bands: ["Pat Only Band"], saysNoBands: false, alerts: 0 })),
      `every failed refresh keeps the cached band (saw ${js(seen)})`,
    );
  });

  await check("T13 back online with the menu left open: the list updates in place", async () => {
    const quietId = ok(await terry.call("/api/bands/create", { name: "Quiet Hour" }), "Terry creates Quiet Hour").bandId as string;
    const quietCode = ok(await terry.call("/api/codes", { kind: "band", bandId: quietId }), "Terry makes Quiet Hour code").code as string;
    ok(await appCall("/api/bands/join", { code: quietCode }), "Pat Two joins Quiet Hour");
    await go("#/songs", SONG_LIST, "My Songs");
    try {
      await openMenu();
      await until(`!!${BANDS_TOGGLE}`, "Bands toggle");
      await evaluate(`${BANDS_TOGGLE}.click()`);
      await until(`(${BANDS_BOX}?.textContent ?? "").includes("Quiet Hour")`, "Quiet Hour listed");
      await setOffline(true);
      try {
        ok(await terry.call("/api/bands/remove", { bandId: quietId, userId: patTwoId }), "Terry removes Pat Two from Quiet Hour");
        await settle(400);
        assert.deepEqual(await visibleBandNames(), ["Pat Only Band", "Quiet Hour"], "still the cached list while offline");
      } finally {
        await setOffline(false);
      }
      await until(`!(${BANDS_BOX}?.textContent ?? "").includes("Quiet Hour")`, "the open menu's list updated once back online");
      assert.ok(await evaluate<boolean>(OPEN), "the menu stayed open");
      assert.deepEqual(await visibleBandNames(), ["Pat Only Band"], "Bands stayed expanded with the new list");
    } finally {
      await closeMenu();
    }
  });

  await check("T11 keyboard: Tab order, Enter/Space toggle, Escape closes", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await openMenu();
    // Focus starts on My Songs (first focusable in panel)
    const activeInfo = () =>
      evaluate<{ tag: string; nav: string | null; text: string; expanded: string | null; href: string | null }>(
        `(() => { const el = document.activeElement; return { tag: el?.tagName ?? "", nav: el?.getAttribute?.("data-nav") ?? null, text: el?.textContent?.trim() ?? "", expanded: el?.getAttribute?.("aria-expanded") ?? null, href: el?.getAttribute?.("href") ?? null }; })()`,
      );
    assert.equal((await activeInfo()).nav, "songs", "focus starts on My Songs");
    await key("Tab");
    assert.equal((await activeInfo()).nav, "setlists", "Tab 1 -> Setlists");
    await key("Tab");
    assert.equal((await activeInfo()).nav, "bands", "Tab 2 -> Bands");
    await key("Tab");
    assert.equal((await activeInfo()).expanded, "false", "Tab 3 -> Bands toggle (collapsed)");

    // Press Enter on Bands toggle -> expands Bands without navigating
    await key("Enter");
    assert.equal((await activeInfo()).expanded, "true", "Enter expanded Bands");
    assert.equal(await hash(), "#/songs", "Enter on toggle did not navigate");

    await key("Tab");
    assert.equal((await activeInfo()).text, "Pat Only Band", "Tab -> first band name link");
    assert.equal((await activeInfo()).href, bandMenuHref(patOnlyId, "setlists"), "band link href");
    await key("Tab");
    assert.equal((await activeInfo()).expanded, "false", "Tab -> band toggle (collapsed)");

    // Press Space on band toggle -> expands band
    await key(" ");
    assert.equal((await activeInfo()).expanded, "true", "Space expanded band");
    assert.equal(await hash(), "#/songs", "Space on band toggle did not navigate");

    // Tab through Setlists, Chat, Members, Invite
    const subOrder: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      await key("Tab");
      subOrder.push((await activeInfo()).text);
    }
    assert.deepEqual(subOrder, ["Setlists", "Chat", "Members", "Invite"], "Tab order through band sub-links");

    // Escape closes menu and returns focus to ☰
    await key("Escape");
    await until(SHUT, "Escape closed menu");
    assert.ok(await evaluate<boolean>(`document.activeElement === ${BUTTON}`), "focus returned to ☰ after Escape");
  });

  await check("T8 account switch: zero frames of prior player's bands", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    // Ensure Pat Two's band is cached in memory
    await openMenu();
    await settle(250);
    await closeMenu();

    // Sign out Pat Two via Account sheet, then sign up Sam Switch on the same page (no reload)
    await app.openMenu();
    await app.pick("Account");
    await until(`[...document.querySelectorAll(".account-sheet[data-step=account] button")].some((b) => b.textContent.trim() === "Sign out")`, "Sign out button");
    await evaluate(`[...document.querySelectorAll(".account-sheet[data-step=account] button")].find((b) => b.textContent.trim() === "Sign out").click()`);
    await until(`localStorage.getItem("leadSheetsSignedIn") === null && document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "Pat Two signed out", 15000);
    await app.signUp("Sam Switch");
    await until(`!!localStorage.getItem("leadSheetsSignedIn") && !document.querySelector(".account-sheet[data-step]")`, "Sam signed in", 15000);
    if (await evaluate<boolean>(`!!document.querySelector(".settings")`)) await app.closeMenu();

    const samBandId = ok(await appCall("/api/bands/create", { name: "Sam Only Band" }), "Sam creates Sam Only Band").bandId as string;
    void samBandId;

    // On #/bands, Bands opens by default on frame 0, so any uncleared prior-account cache would flash immediately.
    await go("#/bands", BANDS_TAB, "Sam on Bands tab");
    await evaluate(`(() => {
      window.__priorLeak = false;
      const checkPanel = () => {
        const txt = document.querySelector(".nav-menu-panel")?.textContent ?? "";
        if (txt.includes("Pat Only Band")) window.__priorLeak = true;
      };
      checkPanel();
      window.__leakObserver = new MutationObserver(checkPanel);
      window.__leakObserver.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    })()`);
    await openMenu();
    await until(`!!${BANDS_TOGGLE} && (${BANDS_BOX}?.textContent ?? "").includes("Sam Only Band")`, "Sam Only Band visible");
    const leaked = await evaluate<boolean>(`(window.__leakObserver.disconnect(), window.__priorLeak)`);
    assert.equal(leaked, false, "zero frames of Pat Only Band ever appeared after switching to Sam");
    assert.deepEqual(await visibleBandNames(), ["Sam Only Band"], "only Sam's band is listed");
    await closeMenu();
  });

  // ---------------------------------------------------------------- UI proof helper & T10 (1, 3, and 20 bands)
  const verifyUiLayout = async (countLabel: string, expandBandId: string) => {
    const WIDTHS = [360, 390, 768, 1024, 1280];
    const THEMES = ["day", "stage"] as const;
    for (const width of WIDTHS) {
      await viewport(width, 780);
      for (const theme of THEMES) {
        await evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
        await closeMenu();
        await openMenu();
        await until(`!!${BANDS_TOGGLE}`, "Bands toggle");
        for (const state of ["closed", "open", "band-open"] as const) {
          if (state === "open") {
            await evaluate(`${BANDS_TOGGLE}.click()`);
            await until(`${BANDS_TOGGLE}?.getAttribute("aria-expanded") === "true"`, "Bands open");
          }
          if (state === "band-open") {
            await evaluate(`${bandToggleExpr(expandBandId)}.click()`);
            await until(`${bandToggleExpr(expandBandId)}?.getAttribute("aria-expanded") === "true"`, "band open");
          }
          const metrics = await evaluate<{
            docOverflow: boolean;
            panelOverflowX: boolean;
            panelRight: number;
            innerW: number;
            tooSmall: { text: string; w: number; h: number }[];
            indented: boolean;
            hasLeftRule: boolean;
          }>(`(() => {
            const panel = ${PANEL};
            const pr = panel.getBoundingClientRect();
            const controls = [...panel.querySelectorAll("button, a[href]")].filter((el) => el.getClientRects().length > 0);
            const tooSmall = controls
              .map((el) => { const r = el.getBoundingClientRect(); return { text: el.textContent.trim() || el.getAttribute("aria-label") || el.tagName, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; })
              .filter((b) => b.w < 44 || b.h < 44);
            let indented = true;
            let hasLeftRule = true;
            if (${js(state)} === "band-open") {
              const bandLink = ${bandLinkExpr(expandBandId)};
              const partsBox = ${bandPartsBoxExpr(expandBandId)};
              const firstPart = partsBox?.querySelector("a[href]");
              if (!bandLink || !partsBox || !firstPart) {
                indented = false;
                hasLeftRule = false;
              } else {
                indented = firstPart.getBoundingClientRect().left > bandLink.getBoundingClientRect().left;
                hasLeftRule = parseFloat(getComputedStyle(partsBox).borderLeftWidth) >= 1;
              }
            }
            return {
              docOverflow: document.documentElement.scrollWidth > window.innerWidth,
              panelOverflowX: panel.scrollWidth > panel.clientWidth + 1,
              panelRight: pr.right,
              innerW: window.innerWidth,
              tooSmall,
              indented,
              hasLeftRule,
            };
          })()`);
          assert.equal(metrics.docOverflow, false, `${countLabel} ${width}px ${theme} ${state}: no horizontal page scroll`);
          assert.equal(metrics.panelOverflowX, false, `${countLabel} ${width}px ${theme} ${state}: no horizontal panel scroll`);
          assert.ok(metrics.panelRight <= metrics.innerW + 0.5, `${countLabel} ${width}px ${theme} ${state}: panel fits inside viewport (${metrics.panelRight} <= ${metrics.innerW})`);
          assert.deepEqual(metrics.tooSmall, [], `${countLabel} ${width}px ${theme} ${state}: all tap boxes >= 44px`);
          assert.ok(metrics.indented && metrics.hasLeftRule, `${countLabel} ${width}px ${theme} ${state}: band sub-items indented with left rule`);
          if (shots && width === 390 && state === "band-open") {
            const { data } = await site.send("Page.captureScreenshot", { format: "png" });
            writeFileSync(join(shots, `nav-bands-${countLabel}-${width}-${theme}-${state}.png`), Buffer.from(data, "base64"));
          }
        }
      }
    }
    await evaluate(`document.documentElement.dataset.theme = "stage"`);
    await closeMenu();
  };

  // Sam currently has 1 band ("Sam Only Band")
  const samBands1 = ok(await evaluate(`fetch("/api/bands").then(async (r) => ({ status: r.status, body: await r.json() }))`), "Sam bands").bands as { bandId: string; name: string }[];
  await check("UI proof (1 band): 360/390/768/1024/1280 light & dark, closed/open/band-open", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await verifyUiLayout("1-band", samBands1[0].bandId);
  });

  // Add 2 more bands -> 3 bands
  ok(await appCall("/api/bands/create", { name: "Brass Section" }), "band 2");
  ok(await appCall("/api/bands/create", { name: "Velvet Groove" }), "band 3");
  await check("UI proof (3 bands): 360/390/768/1024/1280 light & dark, closed/open/band-open", async () => {
    await openMenu();
    await settle(300);
    await closeMenu();
    await verifyUiLayout("3-bands", samBands1[0].bandId);
  });

  // Add 17 more bands -> 20 bands total
  for (let i = 4; i <= 20; i += 1) {
    ok(await appCall("/api/bands/create", { name: `Band Number ${String(i).padStart(2, "0")}` }), `band ${i}`);
  }

  await check("T10 20 bands at 344x600: menu scrolls inside itself, top three rows reachable, My Songs tappable, every row/button >= 44 px", async () => {
    await viewport(344, 600);
    await go("#/bands", BANDS_TAB, "Bands tab");
    await openMenu();
    await until(`(${BANDS_BOX}?.querySelectorAll("button[aria-expanded][aria-controls]").length ?? 0) === 20`, "all 20 bands loaded");
    await evaluate(`${bandToggleExpr(samBands1[0].bandId)}.click()`);
    await until(`${bandToggleExpr(samBands1[0].bandId)}?.getAttribute("aria-expanded") === "true"`, "first band expanded among 20");

    const layout = await evaluate<{
      scrollHeight: number;
      clientHeight: number;
      panelBottom: number;
      docOverflow: boolean;
      panelOverflowX: boolean;
      topThreeInView: boolean;
      scrolledDown: number;
      tooSmall: { text: string; w: number; h: number }[];
    }>(`(() => {
      const panel = ${PANEL};
      const pr = panel.getBoundingClientRect();
      const topThree = ["songs", "setlists", "bands"].map((n) => panel.querySelector("[data-nav=" + n + "]")?.getBoundingClientRect());
      const topThreeInView = topThree.every((r) => r && r.top >= pr.top - 1 && r.bottom <= pr.bottom + 1 && r.bottom <= 600);
      const controls = [...panel.querySelectorAll("button, a[href]")].filter((el) => el.getClientRects().length > 0);
      const tooSmall = controls
        .map((el) => { const r = el.getBoundingClientRect(); return { text: el.textContent.trim() || el.getAttribute("aria-label") || el.tagName, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; })
        .filter((b) => b.w < 44 || b.h < 44);
      panel.scrollTop = 400;
      const scrolledDown = panel.scrollTop;
      panel.scrollTop = 0;
      return {
        scrollHeight: panel.scrollHeight,
        clientHeight: panel.clientHeight,
        panelBottom: pr.bottom,
        docOverflow: document.documentElement.scrollWidth > window.innerWidth,
        panelOverflowX: panel.scrollWidth > panel.clientWidth + 1,
        topThreeInView,
        scrolledDown,
        tooSmall,
      };
    })()`);
    assert.ok(layout.scrollHeight > layout.clientHeight, `menu overflows vertically to scroll (${layout.scrollHeight} > ${layout.clientHeight})`);
    assert.ok(layout.scrolledDown > 0, `menu scrolls inside itself (scrollTop reached ${layout.scrolledDown})`);
    assert.ok(layout.panelBottom <= 600, `menu stays inside 600 px viewport height (${layout.panelBottom})`);
    assert.equal(layout.docOverflow, false, "no horizontal scroll on page at 344x600");
    assert.equal(layout.panelOverflowX, false, "no horizontal scroll inside menu at 344x600");
    assert.ok(layout.topThreeInView, "My Songs, Setlists, and Bands are reachable at top of menu");
    assert.deepEqual(layout.tooSmall, [], "every row and toggle button is >= 44x44 px");

    // My Songs is tappable and navigates cleanly
    await evaluate(`${PANEL}.querySelector("[data-nav=songs]").click()`);
    await until(`location.hash === "#/songs" && ${SONG_LIST} && ${SHUT}`, "My Songs tapped from 20-band menu");
  });

  await check("UI proof (20 bands): 360/390/768/1024/1280 light & dark, closed/open/band-open", async () => {
    await go("#/songs", SONG_LIST, "My Songs");
    await verifyUiLayout("20-bands", samBands1[0].bandId);
  });

  // ---------------------------------------------------------------- Guest pass: no Bands row at all
  await check("T1 guest pass: no Bands row at all and no /api/bands request", async () => {
    const today = new Date().toLocaleDateString("en-CA");
    const guestSong = ok(await terry.call("/api/bands/library/share-song", { bandId: blueId, song: { title: "Guest Tune", artist: "Terry", key: "G", tempo: 120, officialRuntimeSec: 180, body: [{ heading: "Verse", lines: [{ chords: "G", lyrics: "Hello stage" }] }] }, choice: "public", localId: null }), "Terry shares song").songId as string;
    const guestSet = ok(await terry.call("/api/bands/library/share-setlist", { bandId: blueId, name: "Guest Set", songIds: [guestSong], tags: [], choice: "public", localId: null }), "Terry shares setlist").setlistId as string;
    const guestGig = ok(await terry.call("/api/bands/gig/plan", { bandId: blueId, setlistId: guestSet, name: "Tonight", date: today, lineup: [terry.userId], leader: terry.userId }), "Terry plans gig").gig.gigId as string;
    const pass = ok(await terry.call("/api/bands/guests/create", { bandId: blueId, gigId: guestGig, passId: `pass_${"b".repeat(22)}`, name: "Guest Player", canSeeChat: false, canSeeSetlists: false }), "Terry creates guest pass") as { link: string };

    await viewport(390, 780);
    await fresh(`${origin}/#/songs`);
    await until(`!!document.querySelector(".shell-header")`, "fresh phone", 20000);
    await site.send("Page.navigate", { url: pass.link });
    await until(`(document.querySelector(".guest-pass-sheet")?.textContent ?? "").includes("Join")`, "guest pass sheet", 15000);
    await evaluate(`[...document.querySelectorAll(".guest-pass-sheet button")].find((b) => b.textContent.trim().startsWith("Join as a guest")).click()`);
    await until(`!!document.querySelector(".gig-view")`, "guest gig view", 15000);

    const before = await bandsRequests();
    await openMenu();
    await settle(300);
    assert.equal(await bandsRequests(), before, "no /api/bands request on guest pass");
    assert.equal(await evaluate<boolean>(`!!${BANDS_BTN}`), false, "no Bands row on guest pass");
    assert.equal(await evaluate<number>(`${PANEL}?.querySelectorAll("button[aria-expanded]").length ?? 0`), 0, "no tree toggles on guest pass");
    await closeMenu();
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "the page logged no errors"));
} catch (error) {
  failed += 1;
  console.log(`FAIL the run stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  await site.close();
  await open.worker.dispose();
}

if (failed > 0) {
  console.log(`check:nav-bands-tree: ${failed} failed`);
  process.exit(1);
}
console.log("check:nav-bands-tree passed");
