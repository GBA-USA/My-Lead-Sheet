import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { bandPageReady } from "./nav-band.ts";

/**
 * check:band-assign. Inside a band, its creator adds one of their own setlists from one sheet, or builds a new one, and
 * can take one out of the band again. Members see and play. Two phones, Sam (creator) and Mike (member), each its own
 * Chrome, on one local Worker.
 *
 * A1 the button is the creator's only.          A2 the sheet's rows, counts and order; no saved link.
 * A3 one tap, one share, on both phones.        A4 Edit from the row menu reaches the band copy, linked by localId.
 * A5 Remove from this band; Mine is untouched.  A6 Create new: save adds, close without saving adds nothing.
 * A7 one setlist in two bands.                  A8 Added, blocked words, double tap.
 * A9 offline, lost reply and refusals in words. A10 a member's direct share is refused.
 * A11 the empty band's words.                   A12 a row shared before the creator rule, and band-only rows.
 * A13 an account switch with the sheet open.    A14 Shared with me and the builder's own share view are as before.
 * UI  360/390/768/1024/1280 px, light and dark. `SHOTS=<dir>` also saves each state as a PNG.
 */

type Reply = { status: number; body: Record<string, any> };
type BandRow = { setlistId: string; name: string; songIds: string[]; sharedBy: string; localId: number | null; rev: number; sharedAs: string };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const seed = JSON.parse(readFileSync(join(root, "data", "library.json"), "utf8")) as { songs: ({ id: number; title: string } & Record<string, unknown>)[] };
const content = ({ id: _id, ...song }: { id: number } & Record<string, unknown>) => song;

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n").slice(0, 6).join(" ") : String(error)}`);
  }
}

const SHARE = "/api/bands/library/share-setlist";
const UNSHARE = "/api/bands/library/unshare-setlist";
const LIB = "leadSheetsLibraryV2";

/** Each new page logs its API calls and can drop a reply after it landed, refuse a path, or hold one until released. */
const SPY = `(() => {
  const real = window.fetch.bind(window);
  window.__calls = [];
  window.__lose = null; window.__refuse = {}; window.__gate = null; window.__release = () => {};
  window.fetch = async (input, init) => {
    const path = new URL(typeof input === "string" ? input : (input.url ?? String(input)), location.href).pathname;
    window.__calls.push({ path, body: typeof init?.body === "string" ? init.body : "" });
    const refusal = window.__refuse[path];
    if (refusal) return new Response(JSON.stringify({ error: refusal.reason }), { status: refusal.status, headers: { "content-type": "application/json" } });
    if (window.__gate === path) await new Promise((done) => (window.__release = done));
    const reply = await real(input, init);
    if (window.__lose === path) { window.__lose = null; throw new TypeError("Failed to fetch"); }
    return reply;
  };
})();`;

const stateDir = mkdtempSync(join(tmpdir(), "check-band-assign-"));
let apiBase = "";
const site = await openSite(root, "check-band-assign", () => apiBase);
const memberSite = await openSite(root, "check-band-assign-member", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const vars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" };
let api = await startApi(vars, stateDir);
apiBase = api.base;

/** One phone: the page driver, its own account's API calls and what the band page shows on it. */
async function phoneOf(on: Site) {
  const app = await appPage(on);
  await on.send("Page.addScriptToEvaluateOnNewDocument", { source: SPY });
  await on.send("Network.enable");
  const page = (bandId: string) => `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;
  const call = (path: string, body: object) =>
    on.evaluate<Reply>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
  const ok = async (path: string, body: object) => {
    const reply = await call(path, body);
    assert.equal(reply.status, 200, `${path} answers 200 (${js(reply.body)})`);
    return reply.body;
  };
  const go = (hash: string) => on.evaluate(`void (location.hash = ${js(hash)})`);
  const openBand = async (bandId: string) => {
    await go("#/songs");
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await go(`#/band/${bandId}`);
    await app.until(`${bandPageReady(bandId)} && !${page(bandId)}.textContent.includes("Loading")`, "the band page", 15000);
  };
  const rows = (bandId: string) => on.evaluate<string[]>(`[...(${page(bandId)}?.querySelectorAll(".band-setlist-row") ?? [])].map((el) => el.dataset.name)`);
  const untilRows = (bandId: string, names: string[], what: string) =>
    app.until(`JSON.stringify([...(${page(bandId)}?.querySelectorAll(".band-setlist-row") ?? [])].map((el) => el.dataset.name)) === ${js(js(names))}`, `${what}: ${js(names)}`, 25000);
  return { on, app, page, call, ok, go, openBand, rows, untilRows, back: () => on.evaluate(`void document.dispatchEvent(new Event("visibilitychange"))`) };
}
type PhoneUi = Awaited<ReturnType<typeof phoneOf>>;

try {
  const sam = await phoneOf(site);
  const mike = await phoneOf(memberSite);
  const { app } = sam;
  for (const [phone, name] of [[sam, "Sam Rivera"], [mike, "Mike Keys"]] as const) {
    await phone.on.send("Page.navigate", { url: `${origin}/#/songs` });
    await phone.app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall", 30000);
    await phone.app.signUp(name);
    await phone.app.library();
  }
  const idOf = (phone: PhoneUi) => phone.on.evaluate<string>(`fetch("/api/me").then((r) => r.json()).then((r) => r.account.userId)`);
  const samId = await idOf(sam);
  const mikeId = await idOf(mike);

  const band = async (name: string) => {
    const bandId = (await sam.ok("/api/bands/create", { name })).bandId as string;
    await mike.ok("/api/bands/join", { code: (await sam.ok("/api/codes", { kind: "band", bandId })).code });
    return bandId;
  };
  const porch = await band("Porch Band");
  const side = await band("Side Band");
  const adminBand = await band("Admin Band");
  await sam.ok("/api/bands/make-admin", { bandId: adminBand, userId: mikeId });
  const old = await band("Old Band");
  /** A band's library as `phone` reads it. The server tells `localId` only to the row's own sharer, so those asserts read as Sam. */
  const lib = async (bandId: string, phone = mike) => (await phone.ok("/api/bands/library", { bandId })) as { songs: { songId: string }[]; setlists: BandRow[] };

  // A12: "Mike's old set" was shared by Mike before only a creator could. The row is rewritten in the band's own database.
  const oldSong = (await mike.ok("/api/bands/library/share-song", { bandId: old, song: content(seed.songs[10]), choice: "public", localId: null })).songId as string;
  const mikesOld = (await sam.ok(SHARE, { bandId: old, name: "Mike's old set", songIds: [oldSong], tags: [], choice: "public", localId: null })).setlistId as string;
  await sam.ok(SHARE, { bandId: old, name: "Band only set", songIds: [oldSong], tags: [], choice: "public", localId: null });
  await api.worker.dispose();
  let rewritten = 0;
  for (const name of (readdirSync(stateDir, { recursive: true }) as string[]).filter((file) => file.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(stateDir, name));
    if (db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'band_setlists'`).get())
      rewritten += Number(db.prepare(`UPDATE band_setlists SET shared_by = ? WHERE setlist_id = ?`).run(mikeId, mikesOld).changes);
    db.close();
  }
  assert.equal(rewritten, 1, "one old row rewritten as Mike's");
  api = await startApi(vars, stateDir);
  apiBase = api.base;

  const SHEET = `document.querySelector(".band-assign[role=dialog]")`;
  const BUILDER = `document.querySelector(".setlist-builder[role=dialog]")`;
  const ADD = (bandId: string) => `[...(${sam.page(bandId)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "+ Add setlist")`;
  const openSheet = async (bandId: string) => {
    await app.until(`!!${ADD(bandId)}`, "+ Add setlist", 6000);
    await site.evaluate(`${ADD(bandId)}.click()`);
    await app.until(`!!${SHEET}`, "the add sheet");
  };
  const closeSheet = async () => {
    await site.evaluate(`${SHEET}?.querySelector(".account-close")?.click()`);
    await app.until(`!${SHEET}`, "the add sheet to close");
  };
  /** Ends whatever a failed case left open, so the next case starts clean. */
  const fresh = async (bandId: string) => {
    await site.evaluate(`window.__refuse = {}; window.__lose = null; window.__gate = null; window.__release(); void 0`);
    for (const left of [BUILDER, SHEET]) await site.evaluate(`${left}?.querySelector(".account-close")?.click()`);
    await sam.openBand(bandId);
  };
  type SheetRow = { name: string; count: string; state: string; why: string; off: boolean };
  const sheetRows = () =>
    site.evaluate<SheetRow[]>(`[...(${SHEET}?.querySelectorAll(".band-assign-row") ?? [])].map((b) => {
      const said = (part) => b.querySelector(".band-assign-" + part)?.textContent.trim() ?? "";
      return { name: said("name"), count: said("count"), state: said("state"), why: said("why"), off: b.disabled };
    })`);
  const ROW = (name: string) => `[...(${SHEET}?.querySelectorAll(".band-assign-row") ?? [])].find((b) => b.querySelector(".band-assign-name")?.textContent.trim() === ${js(name)})`;
  const tapOwn = async (name: string) => {
    assert.ok(await site.evaluate<boolean>(`(() => { const b = ${ROW(name)}; if (!b || b.disabled) return false; b.click(); return true; })()`), `a ${name} row to tap`);
  };
  const said = (words: string, what = words) => app.until(`(document.querySelector(".band-setlists-notice")?.textContent ?? "").trim() === ${js(words)}`, what, 25000);
  const problem = (words: string) => app.until(`(${SHEET}?.querySelector("[role=alert]")?.textContent ?? "").trim() === ${js(words)}`, `the words "${words}"`, 30000);
  const sent = (path: string) => site.evaluate<{ path: string; body: string }[]>(`window.__calls.filter((c) => c.path === ${js(path)})`);
  const forget = () => site.evaluate(`void (window.__calls = [])`);
  const assign = async (bandId: string, name: string) => {
    await openSheet(bandId);
    await tapOwn(name);
    await said(`Added ${name}.`);
  };
  const ITEM = (bandId: string, name: string) => `[...(${sam.page(bandId)}?.querySelectorAll(".band-setlist-row") ?? [])].find((b) => b.dataset.name === ${js(name)})`;
  /** The row's menu items after a right-click, a real press of the menu key, or a real finger held on the row. */
  const menuOf = async (bandId: string, name: string, how: "right-click" | "menu key" | "hold" = "right-click") => {
    const item = ITEM(bandId, name);
    if (how === "right-click") await site.evaluate(`${item}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
    if (how === "menu key") {
      await site.evaluate(`${item}.focus()`);
      for (const type of ["rawKeyDown", "keyUp"]) await site.send("Input.dispatchKeyEvent", { type, key: "ContextMenu", code: "ContextMenu", windowsVirtualKeyCode: 93 });
    }
    if (how === "hold") {
      const spot = await site.evaluate<{ x: number; y: number }>(`(() => { const r = ${item}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...spot, id: 1 }] });
      await settle(800);
      await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await settle(250);
    return app.texts(".band-page .hold-menu .hold-menu-item");
  };
  const closeMenu = async () => {
    await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    await app.until(`!document.querySelector(".hold-menu")`, "Escape to close the row menu", 5000);
  };
  const ask = () => app.text(".band-page .hold-menu-ask");
  /** A row has its menu once the band view has said who created the band. */
  const ownRow = (bandId: string, name: string) => app.until(`!!${ITEM(bandId, name)}?.classList.contains("hold-menu-row")`, `${name} as Sam's own row`, 10000);
  const openRemove = async (bandId: string, name: string) => {
    await ownRow(bandId, name);
    await menuOf(bandId, name);
    await app.click("Remove from this band", `document.querySelector(".hold-menu")`);
  };
  const YES = "Yes, remove";
  const remove = async (bandId: string, name: string) => {
    await openRemove(bandId, name);
    await app.click(YES, `document.querySelector(".hold-menu")`);
    await app.until(`!${ITEM(bandId, name)}`, `${name} to leave the band page`, 20000);
  };
  const mineRaw = () => site.evaluate<string>(`localStorage.getItem(${js(LIB)}) ?? ""`);
  const mineNames = async () => (JSON.parse(await mineRaw()).setlists as { name: string }[]).map((row) => row.name);
  const nameIn = (value: string) =>
    site.evaluate(`(() => { const el = ${BUILDER}.querySelector(".setlist-builder-name"); el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${js(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  const network = (off: boolean) => site.send("Network.emulateNetworkConditions", { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  /** Sam's library as stored, changed in place, then loaded again. */
  const stock = async (change: string) => {
    await site.evaluate(`(() => { const lib = JSON.parse(localStorage.getItem(${js(LIB)})); ${change}; localStorage.setItem(${js(LIB)}, JSON.stringify(lib)); })()`);
    await site.send("Page.reload");
    await app.library();
  };

  const layout: string[] = [];
  /** The state on screen now, at every width, light and dark: no sideways scroll, nothing past the edge, 44 px tap boxes. */
  const measure = async (label: string, phone = sam) => {
    for (const width of [360, 390, 768, 1024, 1280]) {
      await phone.on.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 1024 });
      for (const theme of ["day", "stage"]) {
        await phone.on.evaluate(`document.documentElement.dataset.theme = ${js(theme)}; new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
        const bad = await phone.on.evaluate<string[]>(`(() => {
          const out = [];
          if (document.documentElement.scrollWidth > innerWidth + 1) out.push("page scrolls sideways");
          for (const root of [document.querySelector(".band-assign"), document.querySelector(".band-page")]) {
            if (!root) continue;
            if (root.scrollWidth > root.clientWidth + 1) out.push(root.className + " scrolls sideways");
            for (const el of root.querySelectorAll("button, a[href]")) {
              if (!el.getClientRects().length) continue;
              const r = el.getBoundingClientRect();
              if (r.height < 43.5 || r.width < 43.5) out.push("small: " + el.textContent.trim().slice(0, 24) + " " + Math.round(r.width) + "x" + Math.round(r.height));
              if (r.right > innerWidth + 1 || r.left < -1) out.push("off screen: " + el.textContent.trim().slice(0, 24));
            }
          }
          const sheet = document.querySelector(".band-assign")?.getBoundingClientRect();
          if (sheet && (sheet.top < 0 || sheet.bottom > innerHeight + 1)) out.push("sheet leaves the screen");
          return out;
        })()`);
        layout.push(...bad.map((what) => `${label} @${width} ${theme}: ${what}`));
        if (shots) await phone.app.shot(join(shots, `${label}-${width}-${theme}.png`));
      }
    }
    await phone.on.evaluate(`void delete document.documentElement.dataset.theme`);
    await phone.on.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  };
  let measured = 0;
  const state = async (label: string, phone = sam) => {
    await measure(label, phone);
    measured += 1;
  };

  await check("A11 an empty band: the creator's words and button, a member's words alone", async () => {
    await sam.openBand(porch);
    await mike.openBand(porch);
    await app.until(`!!${ADD(porch)}`, "the creator's + Add setlist", 6000);
    const order = await site.evaluate<boolean>(`(() => { const words = ${sam.page(porch)}.querySelector(".band-setlists-empty"); return words?.textContent.trim() === "No setlists yet." && !!(words.compareDocumentPosition(${ADD(porch)}) & 4); })()`);
    assert.ok(order, `the button is under "No setlists yet."`);
    await settle(500);
    const seen = await memberSite.evaluate<{ words: string; add: boolean }>(`({ words: ${mike.page(porch)}.querySelector(".band-setlists-empty")?.textContent.trim() ?? "", add: ${mike.page(porch)}.textContent.includes("Add setlist") })`);
    assert.deepEqual(seen, { words: "No setlists yet.", add: false }, "the member sees the words alone");
    await state("band-empty-creator");
    await state("band-empty-member", mike);
  });

  await check("A2 with no own setlists the sheet says so under Create new", async () => {
    await fresh(porch);
    await openSheet(porch);
    assert.deepEqual(await sheetRows(), [], "no own rows (the built-in samples are not Sam's)");
    assert.equal(await app.text(".band-assign-empty"), "No setlists yet. Create new to start one.");
    assert.equal(await site.evaluate<string>(`${SHEET}.querySelector("ul button")?.textContent.trim()`), "Create new", "Create new is there");
    await state("sheet-0");
    await closeSheet();
  });

  // Sam's own setlists: two plain ones, one with a song kept Private, and a friend's saved link that must never show.
  await stock(`
    lib.songs.push({ ...lib.songs.find((s) => s.id === 9), id: 950, copy: { id: "copy-950", canSendOn: false } });
    lib.setlists.push(
      { id: 901, name: "Porch set", songIds: [1, 2, 3] },
      { id: 902, name: "Bar set", songIds: [4] },
      { id: 903, name: "Quiet set", songIds: [950] },
      { id: 904, name: "Dana Picks", songIds: [1, 2], copy: { id: "copy-dana", canSendOn: true, from: { name: "Dana" }, link: true } })`);

  await check("A1 the creator has the button; a member and an admin who is not the creator do not", async () => {
    await sam.openBand(adminBand);
    await app.until(`!!${ADD(adminBand)}`, "the creator's button", 6000);
    for (const bandId of [porch, adminBand]) {
      await mike.openBand(bandId);
      await settle(700);
      assert.equal(await memberSite.evaluate<boolean>(`${mike.page(bandId)}.textContent.includes("Add setlist")`), false, "no button for Mike");
    }
    assert.equal((await mike.ok("/api/bands/open", { bandId: adminBand })).role, "admin", "Mike is an admin of Admin Band");
  });

  await check("A2 the sheet lists Create new, then own setlists with counts, and no saved link", async () => {
    await fresh(porch);
    await openSheet(porch);
    assert.equal(await site.evaluate<string>(`${SHEET}.querySelector("h2").textContent.trim()`), "Add a setlist to Porch Band");
    assert.equal(await site.evaluate<string>(`${SHEET}.querySelector("ul button").textContent.trim()`), "Create new", "Create new is the first row");
    const listed = await sheetRows();
    assert.deepEqual(listed.map((row) => [row.name, row.count]), [["Porch set", "3 songs"], ["Bar set", "1 song"], ["Quiet set", "1 song"]]);
    assert.ok(!(await app.text(".band-assign")).includes("Dana Picks"), "a friend's saved link is not listed");
    assert.ok(!/private or public|as:/i.test(await app.text(".band-assign")), "no Private or Public question");
    await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    await app.until(`!${SHEET}`, "Escape closes the sheet");
  });

  await check("A3 one tap adds: one share, the row here, and the row on the member's phone when it comes back", async () => {
    await fresh(porch);
    await mike.openBand(porch);
    await openSheet(porch);
    await forget();
    await site.evaluate(`void (window.__gate = ${js(SHARE)})`);
    await tapOwn("Bar set");
    await app.until(`window.__calls.some((c) => c.path === ${js(SHARE)})`, "the share request", 15000);
    assert.equal((await sheetRows()).find((row) => row.name === "Bar set")?.state, "Adding…", "the row says Adding… while it runs");
    await site.evaluate(`window.__gate = null; window.__release(); void 0`);
    await said("Added Bar set.");
    assert.equal(await site.evaluate<boolean>(`!!${SHEET}`), false, "the sheet closed");
    await sam.untilRows(porch, ["Bar set"], "Sam's band page");
    const shares = await sent(SHARE);
    assert.equal(shares.length, 1, "one share-setlist request");
    assert.equal(JSON.parse(shares[0].body).choice, "private", "sent as private with no question");
    assert.deepEqual(await mike.rows(porch), [], "Mike's phone has not read again yet");
    await mike.back();
    await mike.untilRows(porch, ["Bar set"], "Mike's band page on return");
  });

  await check("A8 Added and blocked rows are off and say why; a double tap sends one request", async () => {
    await fresh(porch);
    await openSheet(porch);
    const listed = await sheetRows();
    assert.deepEqual(listed.map((row) => [row.name, row.state, row.off]), [["Porch set", "", false], ["Bar set", "Added", true], ["Quiet set", "", true]]);
    assert.equal(listed[2].why, "Can't be added: it has a song someone shared with you as Private.");
    await state("sheet-3-added-blocked");
    await forget();
    await site.evaluate(`${ROW("Bar set")}.click(); ${ROW("Quiet set")}.click(); ${ROW("Porch set")}.click(); ${ROW("Porch set")}.click()`);
    await said("Added Porch set.");
    await settle(1500);
    assert.equal((await sent(SHARE)).length, 1, "one share-setlist request for the double tap");
    assert.deepEqual((await lib(porch)).setlists.map((row) => row.name), ["Bar set", "Porch set"], "one band row each");
    await state("band-creator");
    await mike.back();
    await mike.untilRows(porch, ["Bar set", "Porch set"], "Mike's band page");
    await state("band-member", mike);
  });

  await check("A4 Edit from the row menu opens the Mine copy, and its rename, added song and new order reach the band", async () => {
    await fresh(porch);
    const before = (await lib(porch, sam)).setlists.find((row) => row.name === "Bar set")!;
    assert.equal(before.localId, 902, "the band row is linked by Sam's own id");
    await ownRow(porch, "Bar set");
    // The hold goes last: useHold drops a contextmenu within a second of a hold as that hold's echo.
    for (const how of ["menu key", "right-click", "hold"] as const) {
      if (how !== "menu key") await closeMenu();
      assert.deepEqual(await menuOf(porch, "Bar set", how), ["Edit", "Remove from this band"], `${how} opens the menu`);
    }
    await app.click("Edit", `document.querySelector(".hold-menu")`);
    await app.until(`${BUILDER}?.querySelector("h2")?.textContent.trim() === "Bar set"`, "the builder on Bar set", 15000);
    await nameIn("Late set");
    await site.evaluate(`${BUILDER}.querySelector(".setlist-builder-name").blur()`);
    await app.until(`${BUILDER}?.querySelector("h2")?.textContent.trim() === "Late set"`, "the new name");
    await app.click("+ Add songs", BUILDER);
    await site.evaluate(`[...${BUILDER}.querySelectorAll(".setlist-picker-check")].find((box) => !box.disabled).click()`);
    await settle();
    await site.evaluate(`[...${BUILDER}.querySelectorAll("button")].find((b) => /^Add\\b/.test(b.textContent.trim()) && !b.disabled).click()`);
    await app.until(`${BUILDER}?.querySelectorAll("[data-builder-row]").length === 2`, "two songs in the builder");
    await site.evaluate(`${BUILDER}.querySelectorAll(".setlist-builder-handle")[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }))`);
    await settle();
    const titles = await site.evaluate<string[]>(`[...${BUILDER}.querySelectorAll("[data-builder-row] .song-title")].map((el) => el.textContent.trim())`);
    await site.evaluate(`${BUILDER}.querySelector(".setlist-builder-close").click()`);
    await app.until(`!${BUILDER}`, "the builder to close");
    await sam.untilRows(porch, ["Late set", "Porch set"], "Sam's band page after the edit");
    await mike.back();
    await mike.untilRows(porch, ["Late set", "Porch set"], "Mike's band page after the edit");
    await memberSite.evaluate(`${mike.page(porch)}.querySelector('.band-setlist-row[data-name="Late set"]').click()`);
    await mike.app.until(`${mike.page(porch)}.querySelectorAll(".band-setlist-songs li").length === 2`, "two songs on Mike's phone", 15000);
    const seen = await mike.app.texts(".band-page .band-setlist-songs li");
    assert.equal(titles.length, 2, "the builder names both songs");
    assert.ok(seen[0].includes(titles[0]) && seen[1].includes(titles[1]), `Mike sees Sam's order (${js(titles)} / ${js(seen)})`);
    const after = (await lib(porch, sam)).setlists.find((row) => row.name === "Late set")!;
    assert.deepEqual([after.setlistId, after.localId], [before.setlistId, 902], "the same band row, still linked to Sam's 902");
    assert.notEqual(after.setlistId, String(after.localId), "the band copy has its own id");
  });

  await check("A5 Remove from this band asks, takes the row off both phones and leaves Mine alone", async () => {
    await fresh(porch);
    await mike.openBand(porch);
    const mine = await mineRaw();
    const songsBefore = (await lib(porch)).songs.length;
    await openRemove(porch, "Porch set");
    assert.equal(await ask(), "Remove Porch set from Porch Band? It stays in your Setlists.");
    await state("remove-question");
    await app.click("Cancel", `document.querySelector(".hold-menu")`);
    assert.equal((await lib(porch)).setlists.length, 2, "Cancel removes nothing");
    await forget();
    await remove(porch, "Porch set");
    await said("Removed Porch set.");
    await mike.back();
    await mike.untilRows(porch, ["Late set"], "Mike's band page after the remove");
    await settle(1500);
    assert.equal((await sent(UNSHARE)).length, 1, "one unshare-setlist request");
    assert.equal((await sent(SHARE)).length, 0, "nothing puts it back");
    assert.equal(await mineRaw(), mine, "Sam's own library is byte for byte the same");
    const left = await lib(porch);
    assert.deepEqual(left.setlists.map((row) => row.name), ["Late set"], "the band holds Late set only");
    assert.ok(left.songs.length < songsBefore, `band songs no setlist uses went too (${songsBefore} to ${left.songs.length})`);
    assert.ok(left.setlists[0].songIds.every((id) => left.songs.some((song) => song.songId === id)), "Late set keeps its songs");
  });

  await check("A6 Create new: closing adds nothing; Save adds the new setlist", async () => {
    await fresh(porch);
    const before = await mineNames();
    await openSheet(porch);
    await forget();
    const create = `${SHEET}.querySelector("ul button")`;
    await site.evaluate(`${create}.click()`);
    await app.until(`${BUILDER}?.querySelector("h2")?.textContent.trim() === "New setlist"`, "the builder", 15000);
    await nameIn("Never saved");
    await site.evaluate(`${BUILDER}.querySelector(".setlist-builder-close").click()`);
    await app.until(`!${BUILDER} && !!${SHEET}`, "back on the sheet");
    await site.evaluate(`${create}.click()`);
    await app.until(`!!${BUILDER}`, "the builder again");
    await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    await app.until(`!${BUILDER} && !!${SHEET}`, "Escape goes back to the sheet, not past it");
    await settle(1500);
    assert.deepEqual(await mineNames(), before, "no empty setlist left in Mine");
    assert.equal((await sent(SHARE)).length, 0, "nothing was added");
    await site.evaluate(`${create}.click()`);
    await app.until(`!!${BUILDER}`, "the builder a third time");
    await nameIn("Friday set");
    await app.click("Save", BUILDER);
    await said("Added Friday set.");
    assert.equal(await site.evaluate<boolean>(`!!${BUILDER} || !!${SHEET}`), false, "back on the band page");
    await sam.untilRows(porch, ["Late set", "Friday set"], "Sam's band page");
    assert.equal((await sent(SHARE)).length, 1, "one share-setlist request");
    assert.deepEqual(await mineNames(), [...before, "Friday set"], "one new setlist in Mine");
  });

  await check("A7 one setlist in two bands; removing it from one leaves the other", async () => {
    await fresh(porch);
    await assign(porch, "Porch set");
    await sam.openBand(side);
    await assign(side, "Porch set");
    const kept = (await lib(side, sam)).setlists;
    assert.deepEqual(kept.map((row) => [row.name, row.localId]), [["Porch set", 901]]);
    await sam.openBand(porch);
    await remove(porch, "Porch set");
    await settle(1500);
    assert.ok(!(await lib(porch, sam)).setlists.some((row) => row.localId === 901), "gone from Porch Band");
    assert.deepEqual((await lib(side, sam)).setlists, kept, "Side Band's row is as it was");
  });

  const OFFLINE = "Can't reach the server. Check your connection and try again.";
  await check("A9 offline and refusals say so and change nothing; back online one tap makes one row, a lost reply too", async () => {
    await fresh(porch);
    const before = (await lib(porch)).setlists;
    await openSheet(porch);
    await network(true);
    try {
      await tapOwn("Porch set");
      await problem(OFFLINE);
      assert.deepEqual(await sam.rows(porch), before.map((row) => row.name), "the list is as it was");
      assert.deepEqual((await lib(porch)).setlists, before, "the band is as it was");
      await closeSheet();
      await openRemove(porch, "Late set");
      await app.click(YES, `document.querySelector(".hold-menu")`);
      await app.until(`(document.querySelector(".hold-menu [role=alert]")?.textContent ?? "").trim() === ${js(OFFLINE)}`, "the remove's offline words", 20000);
      assert.deepEqual(await sam.rows(porch), before.map((row) => row.name), "the row is still there");
    } finally {
      await network(false);
    }
    await settle(4000);
    assert.deepEqual((await lib(porch)).setlists.map((row) => row.name), before.map((row) => row.name), "nothing was queued");
    await fresh(porch);
    await openSheet(porch);
    for (const [status, reason, words] of [
      [403, "not-creator", "Only a band's creator can add setlists to it."],
      [401, "signed-out", "You're signed out. Sign in and try again."],
    ] as const) {
      await site.evaluate(`void (window.__refuse = { ${js(SHARE)}: { status: ${status}, reason: ${js(reason)} } })`);
      await tapOwn("Porch set");
      await problem(words);
      assert.deepEqual((await lib(porch)).setlists.map((row) => row.name), before.map((row) => row.name), `${reason}: the band is as it was`);
    }
    await site.evaluate(`window.__refuse = {}; window.__lose = ${js(SHARE)}; void 0`);
    await tapOwn("Porch set");
    await said("Added Porch set.");
    await settle(1500);
    assert.equal((await lib(porch, sam)).setlists.filter((row) => row.localId === 901).length, 1, "one band row after a lost reply");
  });

  await check("A10 a member's direct share is refused not-creator and the page is unchanged", async () => {
    await mike.openBand(porch);
    const before = await mike.rows(porch);
    const reply = await mike.call(SHARE, { bandId: porch, name: "Sneaky", songIds: [], tags: [], choice: "private", localId: 1 });
    assert.equal(reply.status, 403);
    assert.equal(reply.body.error ?? reply.body.reason, "not-creator", js(reply.body));
    await mike.back();
    await settle(1200);
    assert.deepEqual(await mike.rows(porch), before);
    assert.ok(before.length > 0, "Mike sees the band's setlists");
    assert.ok(!(await mike.app.text(".band-page")).includes("Add setlist"));
    await memberSite.evaluate(`${mike.page(porch)}.querySelector(".band-setlist-row").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
    await settle();
    assert.equal(await memberSite.evaluate<boolean>(`!!document.querySelector(".hold-menu")`), false, "no menu and no remove for a member");
  });

  await check("A12 a row shared before the creator rule names its sharer and has no menu; a band-only row never says it stays", async () => {
    await fresh(old);
    await sam.untilRows(old, ["Mike's old set", "Band only set"], "Old Band");
    await app.until(`${ITEM(old, "Mike's old set")}.textContent.includes("Shared by Mike Keys")`, "Shared by Mike Keys", 6000);
    assert.ok(!(await site.evaluate<string>(`${ITEM(old, "Band only set")}.textContent`)).includes("Shared by"), "Sam's own row does not say it");
    await ownRow(old, "Band only set");
    assert.deepEqual(await menuOf(old, "Mike's old set"), [], "no menu on Mike's row");
    assert.deepEqual(await menuOf(old, "Band only set"), ["Remove from this band"], "no Mine copy, so no Edit");
    await app.click("Remove from this band", `document.querySelector(".hold-menu")`);
    assert.equal(await ask(), "Remove Band only set from Old Band? It isn't in your Setlists, so this deletes it.");
    await app.click("Cancel", `document.querySelector(".hold-menu")`);
    await site.evaluate(`${ITEM(old, "Mike's old set")}.click()`);
    await app.until(`!!${sam.page(old)}.querySelector(".shared-setlist-open h3")`, "a tap still opens it", 15000);
  });

  await check("A14 Shared with me and the builder's own Share with a band are as before", async () => {
    await mike.go("#/songs");
    await mike.app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await mike.go(`#/setlists?band=${old}`);
    await mike.app.until(`!!document.querySelector(${js(`.shared-setlists[data-ready=true] .shared-setlist-row[data-key^="${old}/"]`)})`, "Shared with me", 15000);
    await sam.go("#/setlists");
    await app.until(`[...document.querySelectorAll(".setlist-name-btn")].some((b) => b.textContent.trim() === "Quiet set")`, "Mine", 15000);
    await site.evaluate(`[...document.querySelectorAll(".setlist-name-btn")].find((b) => b.textContent.trim() === "Porch set").click()`);
    await app.until(`!!${BUILDER}`, "the builder", 15000);
    await app.click("Share with a band", BUILDER);
    await app.until(`${BUILDER}.querySelectorAll(".setlist-builder-band").length === 4`, "Sam's four bands", 15000);
    assert.ok((await app.text(".setlist-builder")).includes("Pick a band. Your later changes in Mine reach it too."));
    await site.evaluate(`[...${BUILDER}.querySelectorAll(".setlist-builder-band")].find((b) => b.textContent.includes("Admin Band")).click()`);
    await settle();
    const buttons = await app.texts(".setlist-builder button");
    assert.ok(["Private", "Public", "Share", "Cancel"].every((word) => buttons.includes(word)), `the question is still asked there (${js(buttons)})`);
    await site.evaluate(`${BUILDER}.querySelector(".setlist-builder-close").click()`);
  });

  await check("UI the sheet with 30 setlists scrolls inside itself", async () => {
    await stock(`for (let i = 1; i <= 26; i += 1) lib.setlists.push({ id: 1000 + i, name: i === 26 ? "Zydeco and swamp pop for the long Sunday afternoon porch party" : "Set " + i, songIds: [1] })`);
    await sam.openBand(porch);
    await openSheet(porch);
    assert.equal((await sheetRows()).length, 30, "30 own setlists");
    await state("sheet-30");
    await site.evaluate(`${ROW("Zydeco and swamp pop for the long Sunday afternoon porch party")}.scrollIntoView({ block: "nearest" })`);
    const box = await site.evaluate<{ close: boolean; last: boolean }>(`(() => { const seen = (el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }; return { close: seen(${SHEET}.querySelector(".account-close")), last: seen(${ROW("Zydeco and swamp pop for the long Sunday afternoon porch party")}) }; })()`);
    assert.deepEqual(box, { close: true, last: true }, "the last row is reachable with Close still on screen");
    await closeSheet();
  });

  await check("A13 an account switch with the sheet open shows and adds nothing of the first player's", async () => {
    await fresh(porch);
    const before = (await lib(porch)).setlists;
    await openSheet(porch);
    await site.evaluate(`void (window.__gate = "/api/bands")`);
    await tapOwn("Set 1");
    await app.until(`(${ROW("Set 1")}?.textContent ?? "").includes("Adding…")`, "the add in flight");
    await app.openMenu();
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "account"`, "the Account sheet");
    await app.click("Sign out", `document.querySelector(".account-sheet[data-step]")`);
    await app.until(`!localStorage.getItem("leadSheetsSignedIn") && document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "signed out", 20000);
    assert.equal(await site.evaluate<boolean>(`!!${SHEET}`), false, "the sheet is gone");
    await site.evaluate(`window.__gate = null; window.__release(); void 0`);
    await app.signUp("Lee Switch");
    await app.library();
    const leeBand = (await sam.ok("/api/bands/create", { name: "Lee Band" })).bandId as string;
    await sam.openBand(leeBand);
    await openSheet(leeBand);
    const shown = await app.text(".band-assign");
    for (const name of ["Porch set", "Late set", "Quiet set", "Friday set", "Set 1"]) assert.ok(!shown.includes(name), `${name} is not shown to Lee`);
    assert.equal(await app.text(".band-assign-empty"), "No setlists yet. Create new to start one.");
    await settle(2500);
    assert.deepEqual((await lib(porch)).setlists, before, "nothing was added to Porch Band");
    assert.deepEqual((await sam.ok("/api/bands/library", { bandId: leeBand })).setlists, [], "nothing in Lee's band");
  });

  await check("UI 360/390/768/1024/1280 px, light and dark: no sideways scroll, 44 px tap boxes", async () => {
    assert.equal(measured, 8, `all 8 states measured (${measured})`);
    assert.deepEqual(layout, [], layout.slice(0, 8).join("; "));
  });

  await check("no page errors", async () => assert.deepEqual([...(await app.errors()), ...(await mike.app.errors())], []));
  assert.notEqual(samId, mikeId);
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await site.close();
  await memberSite.close();
  await api.worker.dispose().catch(() => {});
  rmSync(stateDir, { recursive: true, force: true, maxRetries: 5 });
}

if (failed > 0) {
  console.log(`check:band-assign: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-assign passed");
