import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { LibraryFile, Song } from "../src/types.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { BAND_SECTION_NAMES, bandPageReady, bandSectionNames, bandSectionSelected } from "./nav-band.ts";
import { sectionSelected } from "./nav-shell.ts";

/**
 * Band setlists tab retired (cook band-setlists-tab-retire). A band page has Songs, Chat, Gigs and Members. The old ways
 * into a band's Setlists (`#/band/<id>?s=setlists`, `#/band/<id>/setlists`, a band setlist code, Plan gig's "Go to
 * Setlists") open Setlists, where Shared with me marks the rows they name (`aria-current="true"`). Edit in a row's
 * read-only view follows the server's `canEdit`: the sharer gets it on a legacy row (`localId` null) and on a row shared
 * from Mine alike; a row someone else shared in their own band offers none. Real Worker (Miniflare) and headless Chrome.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

const CASES = [
  "four band tabs",
  "old links open Setlists marked",
  "gone setlist link has a way back",
  "Edit follows canEdit: on both of the sharer's rows, not on another player's",
  "the sharer's Save refused as changed shows the changed words",
  "no answer keeps the edits with Try again",
  "screens: 360, 390, 768, 1024, 1280 px, light and dark, touch and mouse",
  "a slow first sync never reads as gone",
  "a good Save keeps its name when the follow-up read fails",
  "a Save answered late keeps the newer rev on the phone",
  "a Save answered after an account switch leaves the new account's rows",
  "signed out shows the sign-in wall with no close button and no band rows",
] as const;

/** LIBRARY_MESSAGES.changed and OFFLINE, as the player reads them (src/band-library.tsx, src/bands-model.ts). */
const CHANGED = "Someone in the band changed it first. This is the latest; make your change again.";
const OFFLINE = "Can't reach the server. Check your connection and try again.";
const GONE = "That setlist isn't shared with you any more.";
const BAND_NONE = "No setlists from that band are shared with you.";

let failed = 0;
const ran = new Set<string>();
async function check(name: (typeof CASES)[number], run: () => Promise<void>) {
  ran.add(name);
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const seed = JSON.parse(readFileSync(new URL("../data/library.json", import.meta.url), "utf8")) as LibraryFile;
const chart = (index: number, title: string) => {
  const { id: _id, copy: _copy, ...song } = seed.songs[index] as Omit<Song, "ref">;
  return { ...song, title };
};

const stateDir = mkdtempSync(join(tmpdir(), "check-tab-retire-"));
let apiBase = "";
let site: Awaited<ReturnType<typeof openSite>> | null = null;
let api: Awaited<ReturnType<typeof startApi>> | null = null;

try {
  site = await openSite(root, "check-tab-retire", () => apiBase);
  api = await startApi({ APP_ORIGIN: site.origin.replace("127.0.0.1", "localhost"), RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" }, stateDir);
  apiBase = api.base;
} catch (error) {
  for (const name of CASES) console.log(`FAIL ${name}: app or Worker did not start (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  await site?.close();
  await api?.worker.dispose();
  rmSync(stateDir, { recursive: true, force: true });
  process.exit(1);
}

try {
  const s = site;
  const origin = s.origin.replace("127.0.0.1", "localhost");
  const app = await appPage(s);
  const size = async (width: number, height = 844) => {
    await s.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
    await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  await size(390);

  const appCalls = (path: string, body: object) =>
    s.evaluate<{ status: number; body: any }>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const ok = async (path: string, body: object, what: string) => {
    const reply = await appCalls(path, body);
    assert.equal(reply.status, 200, `${what} (${js(reply.body).slice(0, 200)})`);
    return reply.body;
  };
  const go = async (hash: string) => {
    await s.evaluate(`location.hash = "#/songs"`);
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await s.evaluate(`location.hash = ${js(hash)}`);
  };
  const reloadAt = async (hash: string) => {
    await s.evaluate(`window.__beforeReload = true; location.hash = ${js(hash)}; location.reload()`);
    await app.until(`!window.__beforeReload && !!document.querySelector(".shell-header [aria-label=Settings]")`, `the app after a reload at ${hash}`, 20000);
  };
  const sharedReady = `!!document.querySelector(".shared-setlists[data-ready=true]")`;
  const rowNames = `[...document.querySelectorAll(".shared-setlist-row .song-title")].map((el) => el.textContent.trim())`;
  const markedNames = () => s.evaluate<string[]>(`[...document.querySelectorAll(".shared-setlist-row[aria-current=true] .song-title")].map((el) => el.textContent.trim())`);
  const onSetlists = `location.hash.startsWith("#/setlists") && ${sectionSelected("setlists")} && !!document.querySelector(".setlists-actions")`;
  const waitRows = (names: string[], what: string) => app.until(`${onSetlists} && ${sharedReady} && ${js(names)}.every((name) => ${rowNames}.includes(name))`, what, 20000);
  const rowSelector = (name: string) => `.shared-setlist-row[data-name=${js(name)}]`;
  const openRow = async (name: string) => {
    await s.evaluate(`document.querySelector(${js(rowSelector(name))}).click()`);
    await app.until(`document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim() === ${js(name)}`, `${name} open read-only`, 15000);
  };
  const viewButtons = () => s.evaluate<string[]>(`[...document.querySelectorAll(".shared-setlist-open button")].map((b) => b.textContent.trim())`);
  const back = async () => {
    await app.click("Back", `document.querySelector(".shared-setlist-open")`);
    await app.until(`!document.querySelector(".shared-setlist-open") && ${sharedReady}`, "Shared with me again");
  };
  const setName = (text: string) =>
    s.evaluate(`(() => {
      const field = [...document.querySelectorAll(".shared-setlist-open label")].find((l) => l.textContent.trim() === "Setlist name").control;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${js(text)});
      field.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
  const nameField = () => s.evaluate<string>(`[...document.querySelectorAll(".shared-setlist-open label")].find((l) => l.textContent.trim() === "Setlist name")?.control.value ?? ""`);
  const serverSetlist = async (bandId: string, setlistId: string) =>
    ((await ok("/api/bands/library", { bandId }, "the band library")).setlists as { setlistId: string; name: string; rev: number; songIds: string[] }[]).find((item) => item.setlistId === setlistId)!;
  const tapAt = async (selector: string, how: "mouse" | "touch") => {
    const box = await s.evaluate<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector(${js(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    assert.ok(box, `${selector} to tap`);
    if (how === "mouse") {
      for (const type of ["mousePressed", "mouseReleased"]) await s.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
    } else {
      await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x, y: box.y }] });
      await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await settle(150);
  };

  // Pat signs up on this phone with Porch Set under Mine, makes Tab Band and Empty Band, and shares Legacy Set (no
  // own setlist behind it) and Porch Set (followed from Mine). Mo joins Tab Band (and can't assign a setlist there);
  // Mo also makes Mo Shared (which Pat joins as admin) and shares Mo Set there so Pat sees a legacy row shared by
  // someone else.
  await s.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall", 15000);
  await app.signUp("Pat Page");
  await app.library();
  await s.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
    lib.setlists = [...(lib.setlists || []).filter((each) => each.id < 950), { id: 951, name: "Porch Set", songIds: [] }];
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
  })()`);
  await reloadAt("#/songs");
  const patId = (await s.evaluate<{ account: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`)).account.userId;
  const bandId = (await ok("/api/bands/create", { name: "Tab Band" }, "Pat makes Tab Band")).bandId as string;
  const emptyId = (await ok("/api/bands/create", { name: "Empty Band" }, "Pat makes Empty Band")).bandId as string;
  const invite = (await ok("/api/codes", { kind: "band", bandId }, "Pat's invite")).code as string;
  const songA = (await ok("/api/bands/library/share-song", { bandId, song: chart(0, "Tab Alpha"), choice: "public", localId: null }, "Pat shares Tab Alpha")).songId as string;
  const songB = (await ok("/api/bands/library/share-song", { bandId, song: chart(1, "Tab Bravo"), choice: "public", localId: null }, "Pat shares Tab Bravo")).songId as string;
  const legacy = (await ok("/api/bands/library/share-setlist", { bandId, name: "Legacy Set", songIds: [songA, songB], tags: [], choice: "public", localId: null }, "Pat shares Legacy Set")).setlistId as string;
  await ok("/api/bands/library/share-setlist", { bandId, name: "Porch Set", songIds: [], tags: [], choice: "public", localId: 951 }, "Pat shares Porch Set from Mine");
  const mo = await passwordPlayer(api!.base, origin, "Mo Member", "momember");
  assert.equal((await mo.call("/api/bands/join", { code: invite })).status, 200, "Mo joins Tab Band");
  const songC = (await mo.call("/api/bands/library/share-song", { bandId, song: chart(2, "Tab Charlie"), choice: "public", localId: null })).body.songId as string;
  const moRefused = await mo.call("/api/bands/library/share-setlist", { bandId, name: "Mo Set", songIds: [songC], tags: [], choice: "public", localId: null });
  assert.deepEqual([moRefused.status, moRefused.body.error], [403, "not-creator"], "Mo (non-creator) can't assign a setlist to Tab Band");
  const moShared = (await mo.call("/api/bands/create", { name: "Mo Shared" })).body.bandId as string;
  const moSharedInvite = (await mo.call("/api/codes", { kind: "band", bandId: moShared })).body.code as string;
  await ok("/api/bands/join", { code: moSharedInvite }, "Pat joins Mo Shared");
  assert.equal((await mo.call("/api/bands/make-admin", { bandId: moShared, userId: patId })).status, 200, "Mo makes Pat an admin of Mo Shared");
  const songShared = (await mo.call("/api/bands/library/share-song", { bandId: moShared, song: chart(2, "Tab Charlie"), choice: "public", localId: null })).body.songId as string;
  assert.equal((await mo.call("/api/bands/library/share-setlist", { bandId: moShared, name: "Mo Set", songIds: [songShared], tags: [], choice: "public", localId: null })).status, 200, "Mo shares Mo Set in Mo Shared");
  // Mo's own band, which Pat is not in, with a setlist Pat must not see.
  const moBand = (await mo.call("/api/bands/create", { name: "Mo Band" })).body.bandId as string;
  const songD = (await mo.call("/api/bands/library/share-song", { bandId: moBand, song: chart(3, "Mo Delta"), choice: "public", localId: null })).body.songId as string;
  assert.equal((await mo.call("/api/bands/library/share-setlist", { bandId: moBand, name: "Mo Band Set", songIds: [songD], tags: [], choice: "public", localId: null })).status, 200, "Mo shares Mo Band Set");
  const BAND_ROWS = ["Legacy Set", "Porch Set"];
  const ALL_ROWS = ["Legacy Set", "Mo Set", "Porch Set"];

  await check("four band tabs", async () => {
    // Re-pin (band-page-setlists): band tabs removed; data-section tracks the open section and data-sections lists Setlists, Chat, Members.
    for (const section of ["setlists", "songs", "chat", "gigs", "members"] as const) {
      await go(`#/band/${bandId}?s=${section}`);
      await app.until(`${bandPageReady(bandId)} && ${bandSectionSelected(bandId, (section[0].toUpperCase() + section.slice(1)) as any)}`, `the band page on ${section}`, 15000);
      assert.equal(await s.evaluate<number>(`document.querySelectorAll(".band-page .band-tabs, .band-page [role=tab]").length`), 0, `no tab row on ${section}`);
      assert.deepEqual(await bandSectionNames(s), [...BAND_SECTION_NAMES], `data-sections on ${section}`);
    }
    const buttons = await s.evaluate<string[]>(`[...document.querySelectorAll(".band-page button")].map((b) => b.textContent.trim())`);
    for (const gone of ["+ Share a setlist", "+ New setlist", "Setlists"]) assert.ok(!buttons.includes(gone), `the band page has no ${gone}`);
  });

  await check("old links open Setlists marked", async () => {
    // Re-pin (band-page-setlists): #/band/<id>?s=setlists and #/band/<id>/setlists now open the band page's Setlists section;
    // #/setlists?band=<id>, the band setlist code, and Plan gig's Go to Setlists still open Setlists > Shared with me marked.
    for (const hash of [`#/band/${bandId}?s=setlists`, `#/band/${bandId}/setlists`]) {
      await go(hash);
      await app.until(`${bandPageReady(bandId)} && ${bandSectionSelected(bandId, "Setlists")} && document.querySelectorAll(".band-page .band-setlists .band-setlist-row").length === 2`, `band setlists from ${hash}`, 15000);
      assert.ok(!(await s.evaluate<boolean>(`!!document.querySelector(".shared-setlists")`)), `${hash} stays on the band page`);
    }
    await go(`#/setlists?band=${bandId}`);
    await waitRows(ALL_ROWS, `Setlists from #/setlists?band=${bandId}`);
    await app.until(`document.querySelectorAll(".shared-setlist-row[aria-current=true]").length === 2`, "the band's rows marked");
    assert.deepEqual(await markedNames(), BAND_ROWS, "#/setlists?band= marks the band's setlists");
    assert.ok(!(await s.evaluate<boolean>(`!!document.querySelector(".band-page")`)), "Setlists mark link shows no band page");
    assert.ok(!(await s.evaluate<boolean>(`!!document.querySelector(".shared-setlists-gone")`)), "Setlists mark link shows no gone words");
    const link = (await mo.call("/api/codes", { kind: "band-setlist", bandId, setlistId: legacy })).body.link as string;
    assert.ok(link, "Mo's code for Legacy Set");
    await s.send("Page.navigate", { url: link });
    await app.library();
    await waitRows(ALL_ROWS, "Setlists from the setlist code");
    await app.until(`document.querySelectorAll(".shared-setlist-row[aria-current=true]").length === 1`, "one row marked from the code");
    assert.deepEqual(await markedNames(), ["Legacy Set"], "the code marks Legacy Set");
    await go(`#/band/${emptyId}/plan/gig_tabretire`);
    await app.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Go to Setlists")`, "Plan gig's Go to Setlists", 15000);
    await app.click("Go to Setlists");
    await app.until(`${onSetlists} && location.hash.includes(${js(emptyId)})`, "Setlists from Plan gig");
    assert.ok(!(await s.evaluate<boolean>(`!!document.querySelector(".band-page")`)), "Go to Setlists shows no band page");
  });

  await check("gone setlist link has a way back", async () => {
    // Re-pin (band-page-setlists): #/band/<id>?s=setlists and /setlists now stay on the band page (where non-members land on #/bands);
    // #/setlists?band=... mark links keep the Shared with me gone words + Back to Bands.
    const gone = [
      { hash: `#/setlists?band=${bandId}&setlist=set_gone`, words: GONE },
      { hash: `#/setlists?band=band_gone&setlist=set_gone`, words: GONE },
      { hash: `#/setlists?band=${moBand}`, words: BAND_NONE },
      { hash: `#/setlists?band=band_gone`, words: BAND_NONE },
    ];
    for (const { hash, words } of gone) {
      await go(hash);
      await app.until(`${onSetlists} && ${sharedReady} && document.querySelector(".shared-setlists-gone")?.textContent.includes(${js(words)})`, `the gone words at ${hash}`);
      const way = await s.evaluate<{ text: string; href: string } | null>(`(() => { const a = document.querySelector(".shared-setlists-gone a"); return a && { text: a.textContent.trim(), href: a.getAttribute("href") }; })()`);
      assert.deepEqual(way, { text: "Back to Bands", href: "#/bands" }, `${hash} offers a way back`);
      assert.equal(await s.evaluate<number>(`document.querySelectorAll(".shared-setlist-row[aria-current=true]").length`), 0, "nothing marked");
    }
    await s.evaluate(`document.querySelector(".shared-setlists-gone a").click()`);
    await app.until(`location.hash === "#/bands" && !!document.querySelector(".bands-tab")`, "Bands after the way back");
  });

  await check("Edit follows canEdit: on both of the sharer's rows, not on another player's", async () => {
    await go("#/setlists");
    await waitRows(ALL_ROWS, "Shared with me");
    await openRow("Legacy Set");
    assert.ok((await viewButtons()).includes("Edit"), "the sharer's legacy row offers Edit");
    await back();
    // Re-pin (band-mine-link): Porch Set, which Pat shared from Mine, offers Edit too, because the server says canEdit.
    await openRow("Porch Set");
    assert.ok((await viewButtons()).includes("Edit"), "Porch Set, shared by Pat from Mine, offers Edit");
    await back();
    await openRow("Mo Set");
    assert.ok(!(await viewButtons()).includes("Edit"), "Mo Set offers no Edit");
    await back();
    await openRow("Legacy Set");
    await app.click("Edit", `document.querySelector(".shared-setlist-open")`);
    await app.until(`!!document.querySelector(".shared-setlist-open .band-library-edit")`, "the setlist editor");
    assert.equal(await nameField(), "Legacy Set", "the editor holds the setlist");
    await setName("Legacy Set Two");
    await app.click("Save", `document.querySelector(".shared-setlist-open")`);
    await app.until(`!document.querySelector(".band-library-edit") && document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim() === "Legacy Set Two"`, "the saved name in the view", 15000);
    assert.equal((await serverSetlist(bandId, legacy)).name, "Legacy Set Two", "the server holds the new name");
    await back();
    await app.until(`${rowNames}.includes("Legacy Set Two")`, "the renamed row");
  });

  await check("the sharer's Save refused as changed shows the changed words", async () => {
    await go("#/setlists");
    await waitRows(["Legacy Set Two"], "the renamed row");
    await openRow("Legacy Set Two");
    await app.click("Edit", `document.querySelector(".shared-setlist-open")`);
    await app.until(`!!document.querySelector(".shared-setlist-open .band-library-edit")`, "the setlist editor");
    await setName("Legacy Mine");
    const now = await serverSetlist(bandId, legacy);
    await ok("/api/bands/library/edit-setlist", { bandId, setlistId: legacy, base: now.rev, name: "Legacy Other", songIds: now.songIds, tags: [] }, "another phone of Pat's saves first");
    await app.click("Save", `document.querySelector(".shared-setlist-open")`);
    await app.until(`document.querySelector(".shared-setlist-open [role=alert]")?.textContent.includes(${js(CHANGED)})`, "the changed words", 15000);
    await app.until(`document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim() === "Legacy Other"`, "the latest name in the view", 15000);
    assert.equal((await serverSetlist(bandId, legacy)).name, "Legacy Other", "the refused save changed nothing");
    await back();
  });

  await check("no answer keeps the edits with Try again", async () => {
    await go("#/setlists");
    await waitRows(["Legacy Other"], "the latest row");
    await openRow("Legacy Other");
    await app.click("Edit", `document.querySelector(".shared-setlist-open")`);
    await app.until(`!!document.querySelector(".shared-setlist-open .band-library-edit")`, "the setlist editor");
    await setName("Legacy Late");
    // The save never answers, and never leaves the phone, so the first try lands nothing.
    await s.evaluate(`(() => {
      window.__hang = true; window.__edits = 0;
      const real = window.__realFetch ?? window.fetch;
      window.__realFetch = real;
      window.fetch = function (input, init) {
        if (String(input).includes("/api/bands/library/edit-setlist")) { window.__edits += 1; if (window.__hang) return new Promise(() => {}); }
        return real.call(this, input, init);
      };
    })()`);
    await app.click("Save", `document.querySelector(".shared-setlist-open")`);
    await app.until(`document.querySelector(".shared-setlist-open [role=alert]")?.textContent.includes(${js(OFFLINE)})`, "the offline words once the save times out", 25000);
    assert.equal(await nameField(), "Legacy Late", "the edits stay in the editor");
    assert.ok((await viewButtons()).includes("Try again"), "Try again is offered");
    // A change made while the save hung is what Try again sends.
    await setName("Legacy Later");
    await s.evaluate(`window.__hang = false`);
    await app.click("Try again", `document.querySelector(".shared-setlist-open")`);
    await app.until(`!document.querySelector(".band-library-edit") && !!document.querySelector(".shared-setlist-open .band-setlist-view h3")`, "the view after Try again", 15000);
    await app.until(`document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim() === "Legacy Later"`, "the view shows the name the editor held", 15000);
    assert.equal(await s.evaluate<number>("window.__edits"), 2, "one hung save and one Try again");
    assert.equal((await serverSetlist(bandId, legacy)).name, "Legacy Later", "the server holds the name the editor held at Try again");
    await s.evaluate(`window.fetch = window.__realFetch`);
    await back();
  });

  await check("screens: 360, 390, 768, 1024, 1280 px, light and dark, touch and mouse", async () => {
    for (const theme of ["day", "stage"]) {
      for (const width of [360, 390, 768, 1024, 1280]) {
        await size(width);
        await go(`#/setlists?band=${bandId}&setlist=${legacy}`);
        await waitRows(["Legacy Later"], `Setlists at ${width}`);
        await s.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await app.until(`document.querySelectorAll(".shared-setlist-row[aria-current=true]").length === 1`, `the marked row at ${width} ${theme}`);
        const seen = await s.evaluate<{ page: number; top: number; bottom: number; outline: string; color: string; height: number }>(`(() => {
          const row = document.querySelector(".shared-setlist-row[aria-current=true]");
          const r = row.getBoundingClientRect();
          const style = getComputedStyle(row);
          return { page: document.documentElement.scrollWidth, top: r.top, bottom: r.bottom, outline: style.outlineStyle, color: style.outlineColor, height: r.height };
        })()`);
        assert.ok(seen.page <= width, `no sideways scroll at ${width} ${theme} (${seen.page})`);
        assert.ok(seen.top >= 0 && seen.bottom <= 844, `the marked row is in view at ${width} ${theme}`);
        assert.equal(seen.outline, "solid", `the marked row is outlined at ${width} ${theme}`);
        assert.ok(seen.height >= 44, `the marked row is a 44 px target at ${width} ${theme}`);
        const how = width < 1024 ? "touch" : "mouse";
        await tapAt(rowSelector("Legacy Later"), how);
        await app.until(`document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim() === "Legacy Later"`, `the view by ${how} at ${width}`);
        const edit = await s.evaluate<{ w: number; h: number; right: number } | null>(`(() => { const b = [...document.querySelectorAll(".shared-setlist-open button")].find((b) => b.textContent.trim() === "Edit"); if (!b) return null; const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right }; })()`);
        assert.ok(edit && edit.right <= width, `Edit fits at ${width} ${theme}`);
        await back();
      }
    }
    await s.evaluate(`delete document.documentElement.dataset.theme`);
    await size(390);
  });

  await check("a slow first sync never reads as gone", async () => {
    // Bands and setlists shared after this phone's last sync, so only the next sync brings their rows.
    const share = async (band: string, name: string) =>
      (await ok("/api/bands/library/share-setlist", { bandId: band, name, songIds: [], tags: [], choice: "public", localId: null }, `Pat shares ${name}`)).setlistId as string;
    const late = (await ok("/api/bands/create", { name: "Late Band" }, "Pat makes Late Band")).bandId as string;
    const lateSet = await share(late, "Late Set");
    const later = (await ok("/api/bands/create", { name: "Later Band" }, "Pat makes Later Band")).bandId as string;
    await share(later, "Later Set");
    // The band sync (/api/bands, /api/bands/library) waits for the check, or fails as no signal. A watcher notes any
    // moment the gone words show.
    await s.evaluate(`(() => {
      const real = window.__realFetch ?? window.fetch;
      window.__realFetch = real;
      window.__gateMode = "open"; window.__held = 0;
      window.__release = () => {};
      window.fetch = function (input, init) {
        const path = new URL(typeof input === "string" ? input : input.url ?? String(input), location.href).pathname;
        if (path === "/api/bands" || path === "/api/bands/library") {
          if (window.__gateMode === "fail") return Promise.reject(new TypeError("Failed to fetch"));
          if (window.__gateMode === "hold") { window.__held += 1; return window.__gate.then(() => real.call(this, input, init)); }
        }
        return real.call(this, input, init);
      };
      window.__hold = () => { window.__gateMode = "hold"; window.__held = 0; window.__gate = new Promise((done) => { window.__release = () => { window.__gateMode = "open"; done(); }; }); };
      window.__goneSeen = false;
      const look = () => { if (document.querySelector(".shared-setlists-gone")) window.__goneSeen = true; };
      window.__goneWatch = new MutationObserver(look);
      window.__goneWatch.observe(document.body, { subtree: true, childList: true, characterData: true });
    })()`);
    const noGone = async (what: string) => {
      assert.ok(!(await s.evaluate<boolean>(`!!document.querySelector(".shared-setlists-gone")`)), `no gone words ${what}`);
      assert.ok(!(await s.evaluate<boolean>("window.__goneSeen")), `the gone words never showed ${what}`);
    };
    const toSongs = async () => {
      await s.evaluate(`location.hash = "#/songs"`);
      await app.until(`!!document.querySelector(".song-list")`, "My Songs");
      await s.evaluate(`window.__goneSeen = false`);
    };
    try {
      for (const { hash, name } of [
        { hash: `#/setlists?band=${late}&setlist=${lateSet}`, name: "Late Set" },
        { hash: `#/setlists?band=${later}`, name: "Later Set" },
      ]) {
        await toSongs();
        await s.evaluate(`window.__hold()`);
        await s.evaluate(`location.hash = ${js(hash)}`);
        await app.until(`${onSetlists} && ${sharedReady} && window.__held > 0`, `Setlists from ${hash} with the sync held`, 15000);
        await settle(400);
        await noGone(`while the sync for ${hash} is held`);
        await s.evaluate(`window.__release()`);
        await waitRows([name], `${name} after the sync answers`);
        await app.until(`document.querySelectorAll(".shared-setlist-row[aria-current=true]").length === 1`, `${name} marked`);
        assert.deepEqual(await markedNames(), [name], `${hash} marks ${name}`);
        await noGone(`for ${hash}`);
      }
      // A link opened while Setlists is already open and synced, for a setlist shared since. The gone words for a setlist
      // Late Band never had show only once this screen's own sync has answered.
      await s.evaluate(`location.hash = ${js(`#/setlists?band=${late}&setlist=set_gone`)}`);
      await app.until(`${onSetlists} && ${sharedReady} && document.querySelector(".shared-setlists-gone")?.textContent.includes(${js(GONE)})`, "Setlists synced: the gone words for a setlist Late Band never had", 15000);
      await s.evaluate(`window.__hold()`);
      const lateTwo = await share(late, "Late Two");
      await s.evaluate(`location.hash = ${js(`#/setlists?band=${late}&setlist=${lateTwo}`)}`);
      await app.until(`${onSetlists} && ${sharedReady} && location.hash.includes(${js(lateTwo)}) && !document.querySelector(".shared-setlists-gone")`, "the gone words leave for a link opened on Setlists while the sync is held", 15000);
      await s.evaluate(`window.__goneSeen = false`);
      await settle(600);
      assert.ok(!(await s.evaluate<string[]>(rowNames)).includes("Late Two"), "Late Two is not on the phone while the sync is held");
      await noGone("for a link opened on Setlists while the sync is held");
      await s.evaluate(`window.__release()`);
      await waitRows(["Late Two"], "Late Two after the sync answers");
      await app.until(`document.querySelectorAll(".shared-setlist-row[aria-current=true]").length === 1`, "Late Two marked");
      assert.deepEqual(await markedNames(), ["Late Two"], "the new link marks Late Two");
      await noGone("for the link opened on Setlists");
      // No signal: the phone cannot tell, so it says no signal and not gone; the signal back brings the row.
      await toSongs();
      await s.evaluate(`window.__gateMode = "fail"`);
      const off = (await ok("/api/bands/create", { name: "Off Band" }, "Pat makes Off Band")).bandId as string;
      const offSet = await share(off, "Off Set");
      await s.evaluate(`location.hash = ${js(`#/setlists?band=${off}&setlist=${offSet}`)}`);
      await app.until(`${onSetlists} && ${sharedReady} && [...document.querySelectorAll(".shared-setlists-note")].some((p) => p.textContent.includes("No signal"))`, "the no-signal words", 15000);
      await settle(400);
      assert.ok(!(await s.evaluate<string[]>(rowNames)).includes("Off Set"), "Off Set is not on the phone with no signal");
      const notes = await s.evaluate<string[]>(`[...document.querySelectorAll(".shared-setlists-note")].map((p) => p.textContent.trim())`);
      assert.ok(notes.length === 1 && notes[0].includes("No signal"), `only the No signal note shows (${js(notes)})`);
      await noGone("with no signal");
      await s.evaluate(`window.__gateMode = "open"; window.dispatchEvent(new Event("online"))`);
      await waitRows(["Off Set"], "Off Set once the signal is back");
      await app.until(`document.querySelectorAll(".shared-setlist-row[aria-current=true]").length === 1`, "Off Set marked");
      await noGone("once the signal is back");
    } finally {
      await s.evaluate(`window.__goneWatch?.disconnect(); window.__gateMode = "open"; window.__release?.(); if (window.__realFetch) window.fetch = window.__realFetch`);
    }
  });

  await check("a good Save keeps its name when the follow-up read fails", async () => {
    // Every band library read on this phone fails as no signal, from before Setlists opens, so no sync is mid-flight and
    // the save's follow-up read (`latest()`) cannot bring the new name. The server is read as Mo, off the page.
    const onServer = async () =>
      ((await mo.call("/api/bands/library", { bandId })).body.setlists as { setlistId: string; name: string }[]).find((item) => item.setlistId === legacy)!.name;
    await s.evaluate(`(() => {
      const real = window.__realFetch ?? window.fetch;
      window.__realFetch = real;
      window.__libraryFails = 0;
      window.fetch = function (input, init) {
        const path = new URL(typeof input === "string" ? input : input.url ?? String(input), location.href).pathname;
        if (path === "/api/bands/library") { window.__libraryFails += 1; return Promise.reject(new TypeError("Failed to fetch")); }
        return real.call(this, input, init);
      };
    })()`);
    try {
      await go("#/setlists");
      await waitRows(["Legacy Later"], "the row Try again saved");
      await openRow("Legacy Later");
      await app.click("Edit", `document.querySelector(".shared-setlist-open")`);
      await app.until(`!!document.querySelector(".shared-setlist-open .band-library-edit")`, "the setlist editor");
      await setName("Legacy Kept");
      await s.evaluate(`window.__libraryFails = 0`);
      // Every title the view shows from Save on: the save's reply shows at once, so the old name never comes back.
      await s.evaluate(`(() => {
        window.__titles = [];
        window.__titleWatch = new MutationObserver(() => {
          const t = document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim();
          if (t) window.__titles.push(t);
        });
        window.__titleWatch.observe(document.body, { subtree: true, childList: true, characterData: true });
      })()`);
      await app.click("Save", `document.querySelector(".shared-setlist-open")`);
      await app.until(`!document.querySelector(".band-library-edit") && window.__libraryFails > 0`, "the follow-up read after the save, failed", 15000);
      await app.until(`document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim() === "Legacy Kept"`, "the saved name in the view", 15000);
      const titles = await s.evaluate<string[]>(`(() => { window.__titleWatch.disconnect(); return window.__titles; })()`);
      assert.ok(!titles.includes("Legacy Later"), `the old name never shows after Save (${js(titles)})`);
      await settle(400);
      assert.equal(await s.evaluate<string>(`document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim() ?? ""`), "Legacy Kept", "the view keeps the saved name once the follow-up read failed");
      assert.ok((await s.evaluate<string>(`document.querySelector(".shared-setlist-saved")?.textContent ?? ""`)).includes("Saved Legacy Kept."), "the saved words");
      assert.equal(await onServer(), "Legacy Kept", "the server holds the saved name");
      await back();
      await app.until(`${rowNames}.includes("Legacy Kept") && !${rowNames}.includes("Legacy Later")`, "the row shows the saved name with the follow-up read failed", 15000);
      const after = await s.evaluate<string[]>(rowNames);
      for (const name of ["Mo Set", "Porch Set"]) assert.ok(after.includes(name), `the band's other row ${name} stays (${js(after)})`);
      // The next Edit opens the saved name and rev, so the sharer's own next save is not refused as changed.
      await openRow("Legacy Kept");
      await app.click("Edit", `document.querySelector(".shared-setlist-open")`);
      await app.until(`!!document.querySelector(".shared-setlist-open .band-library-edit")`, "the setlist editor again");
      assert.equal(await nameField(), "Legacy Kept", "the editor holds the saved name");
      await setName("Legacy Kept Two");
      await app.click("Save", `document.querySelector(".shared-setlist-open")`);
      await app.until(`!document.querySelector(".band-library-edit") && document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim() === "Legacy Kept Two"`, "the second save in the view", 15000);
      assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".shared-setlist-open [role=alert]")`), false, "the second save is not refused");
      assert.equal(await onServer(), "Legacy Kept Two", "the server holds the second save");
      await back();
    } finally {
      await s.evaluate(`if (window.__realFetch) window.fetch = window.__realFetch`);
    }
  });

  const signOut = async () => {
    await app.openMenu();
    await app.until(`[...document.querySelectorAll(".settings [role=group][aria-label=Account] button")].some((b) => b.textContent.trim() === "Account")`, "the Account row", 15000);
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the Account screen");
    await app.click("Sign out", `document.querySelector(".account-sheet")`);
    await app.until(`!localStorage.getItem("leadSheetsSignedIn")`, "signed out");
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" && !document.querySelector(".account-sheet[data-step] .account-close")`, "the sign-in wall after sign-out");
  };

  // The first edit-setlist save lands on the server, then its answer waits for `__releaseEdit()`. `__failLibrary` makes
  // every band library read fail as no signal; `__libraryReads` counts the ones that answered.
  const holdFirstEdit = `(() => {
    const real = window.__realFetch ?? window.fetch;
    window.__realFetch = real;
    window.__failLibrary = false; window.__libraryFails = 0; window.__libraryReads = 0;
    window.__holdEdit = true; window.__editLanded = false;
    window.__editGate = new Promise((done) => { window.__releaseEdit = done; });
    window.fetch = function (input, init) {
      const path = new URL(typeof input === "string" ? input : input.url ?? String(input), location.href).pathname;
      if (path === "/api/bands/library") {
        if (window.__failLibrary) { window.__libraryFails += 1; return Promise.reject(new TypeError("Failed to fetch")); }
        return real.call(this, input, init).then((r) => { window.__libraryReads += 1; return r; });
      }
      if (path === "/api/bands/library/edit-setlist" && window.__holdEdit) {
        window.__holdEdit = false;
        return real.call(this, input, init).then((r) => { window.__editLanded = true; return window.__editGate.then(() => r); });
      }
      return real.call(this, input, init);
    };
  })()`;
  const viewName = `document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim()`;
  const editRow = async (name: string, next: string) => {
    await openRow(name);
    await app.click("Edit", `document.querySelector(".shared-setlist-open")`);
    await app.until(`!!document.querySelector(".shared-setlist-open .band-library-edit")`, "the setlist editor");
    await setName(next);
    await app.click("Save", `document.querySelector(".shared-setlist-open")`);
    await app.until(`window.__editLanded`, `${next} on the server, its answer held`, 15000);
  };

  await check("a Save answered late keeps the newer rev on the phone", async () => {
    // Pat's save lands but its answer waits. Another phone of Pat's saves again, and a sync brings that newer rev onto
    // this phone. Then every band library read fails, so the follow-up read cannot mend what the late answer writes.
    await s.evaluate(holdFirstEdit);
    try {
      await go("#/setlists");
      await waitRows(["Legacy Kept Two"], "the row the last save left");
      await editRow("Legacy Kept Two", "Legacy Slow");
      await app.click("Cancel", `document.querySelector(".shared-setlist-open")`);
      const slow = await serverSetlist(bandId, legacy);
      assert.equal(slow.name, "Legacy Slow", "the held save is on the server");
      await ok("/api/bands/library/edit-setlist", { bandId, setlistId: legacy, base: slow.rev, name: "Legacy Newer", songIds: slow.songIds, tags: [] }, "another phone of Pat's saves after it");
      await s.evaluate(`window.dispatchEvent(new Event("online"))`);
      await app.until(`${viewName} === "Legacy Newer"`, "the newer rev on the phone, in the view", 15000);
      await s.evaluate(`window.__failLibrary = true; window.__releaseEdit()`);
      await app.until(`window.__libraryFails > 0`, "the follow-up read after the late answer, failed", 15000);
      await settle(400);
      assert.equal(await s.evaluate<string>(`${viewName} ?? ""`), "Legacy Newer", "the view keeps the newer rev");
      await back();
      const names = await s.evaluate<string[]>(rowNames);
      assert.ok(names.includes("Legacy Newer") && !names.includes("Legacy Slow"), `the row keeps the newer rev (${js(names)})`);
      // The next Edit carries the newer rev, so the sharer's next save is not refused as changed.
      await openRow("Legacy Newer");
      await app.click("Edit", `document.querySelector(".shared-setlist-open")`);
      await app.until(`!!document.querySelector(".shared-setlist-open .band-library-edit")`, "the setlist editor again");
      assert.equal(await nameField(), "Legacy Newer", "the editor holds the newer name");
      await setName("Legacy Last");
      await app.click("Save", `document.querySelector(".shared-setlist-open")`);
      await app.until(`!document.querySelector(".band-library-edit") && ${viewName} === "Legacy Last"`, "the next save in the view", 15000);
      assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".shared-setlist-open [role=alert]")`), false, "the next save is not refused");
      await back();
    } finally {
      await s.evaluate(`window.__releaseEdit?.(); if (window.__realFetch) window.fetch = window.__realFetch`);
    }
  });

  await check("a Save answered after an account switch leaves the new account's rows", async () => {
    // Pat's save lands but its answer waits while Pat signs out and Lee signs up on this phone, joins Tab Band and opens
    // Setlists. The answer (and its follow-up read, as Lee) then arrives: Lee's rows stay, and nothing claims the phone for Pat.
    await s.evaluate(holdFirstEdit);
    try {
      await go("#/setlists");
      await waitRows(["Legacy Last"], "the row the last save left");
      await editRow("Legacy Last", "Legacy Switch");
      const held = Date.now();
      await signOut();
      await app.signUp("Lee Late");
      await ok("/api/bands/join", { code: invite }, "Lee joins Tab Band");
      await ok("/api/bands/join", { code: moSharedInvite }, "Lee joins Mo Shared");
      await go("#/setlists");
      await waitRows(["Legacy Switch", "Mo Set", "Porch Set"], "Lee's Shared with me");
      console.log(`note the save's answer was held ${Date.now() - held} ms (the read gives up at 15000)`);
      await s.evaluate(`window.__libraryReads = 0; window.__releaseEdit()`);
      await app.until(`window.__libraryReads > 0`, "the late save's follow-up read", 15000);
      await settle(600);
      const names = await s.evaluate<string[]>(rowNames);
      for (const name of ["Legacy Switch", "Mo Set", "Porch Set"]) assert.ok(names.includes(name), `Lee's row ${name} stays (${js(names)})`);
    } finally {
      await s.evaluate(`window.__releaseEdit?.(); if (window.__realFetch) window.fetch = window.__realFetch`);
    }
  });

  await check("signed out shows the sign-in wall with no close button and no band rows", async () => {
    await signOut();
    for (const hash of [`#/band/${bandId}?s=setlists`, `#/band/${bandId}/setlists`, `#/setlists?band=${bandId}&setlist=${legacy}`]) {
      await s.evaluate(`location.hash = ${js(hash)}`);
      await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, `the sign-in wall at ${hash}`);
      assert.equal(await s.evaluate<string>("location.hash"), hash, `the wall keeps ${hash}`);
      assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, `no close button on the sign-in wall at ${hash}`);
      assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".shell-header, .shared-setlists")`), false, `nothing of the app or Setlists shows behind the wall at ${hash}`);
      assert.equal(await s.evaluate<number>(`document.querySelectorAll(".shared-setlist-row").length`), 0, "no band row signed out");
      assert.ok((await app.texts(".account-sheet[data-step] button")).includes("New here? Create an account"), `Create an account is available at ${hash}`);
    }
  });

  const errors = await app.errors();
  if (errors.length > 0) console.log(`note page errors: ${errors.slice(0, 3).join(" | ")}`);
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
} finally {
  await site?.close();
  await api?.worker.dispose();
  rmSync(stateDir, { recursive: true, force: true });
}

for (const name of CASES) if (!ran.has(name)) {
  failed += 1;
  console.log(`FAIL ${name}: did not run`);
}
process.exit(failed ? 1 : 0);
