import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { startApi } from "./api-session.ts";
import { appPage, existingLibrary, PASSWORD_PEPPER, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { bandPageReady, openBandSection } from "./nav-band.ts";

/**
 * check:band-assign. Inside a band, its creator adds one of their own setlists from one sheet, or builds a new one, and
 * can take one out of the band again. Members see and play. Two phones, Sam (creator) and Mike (member), each its own
 * Chrome, on one local Worker.
 *
 * A1 the button is the creator's only.          A2 the sheet's rows, counts and order; no saved link.
 * A3 one tap, one share, on both phones.        A4 Edit from the row menu opens the band row, the one Mine shows.
 * A5 Remove from this band; Mine keeps it, plain.  A6 Create new: a name makes the band row alone, closing adds nothing.
 * A7 one setlist is in one band.                A8 Added, blocked words, double tap.
 * A9 offline, lost reply and refusals in words. A10 a member's direct share is refused.
 * A11 the empty band's words.                   A12 a row shared before the creator rule, and band-only rows.
 * A13 an account switch with the sheet open.    A14 Shared with me and the builder's own share view are as before.
 * A15 each refused remove and its retry.       A16 a refused add is plain again, an unclear one is tried again.
 * A17 Create new needs no builder code.         A18 a row whose sharer left the band.
 * A19 an add refused after its sheet closed.   A20 a first band view read that failed is tried again.
 * A21 the sheet's keyboard and backdrop, Edit.  A22 the "Added" and "Removed" line goes on the next step.
 * A23 a remove whose reply never comes.        A24 a create on its way makes nothing in Mine and lands once.
 * A25 Edit names a band's song by its title.    A26 an Added row shows the band's songs, not this phone's.
 * A28 an address for a setlist that is not here.
 * A27 a setlist another band holds is not Added to a band Sam is no longer in.
 * WORDS every line the two files can say was on a screen in this run.
 * UI  360/390/768/1024/1280 px, light and dark. `SHOTS=<dir>` also saves each state as a PNG.
 */

type Reply = { status: number; body: Record<string, any> };
type BandRow = { setlistId: string; name: string; songIds: string[]; sharedBy: string; rev: number; sharedAs: string };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: ({ id: number; title: string } & Record<string, unknown>)[] };
const content = ({ id: _id, ...song }: { id: number } & Record<string, unknown>) => song;

let failed = 0;
/** Keeps the lines each phone has shown so far. A reload drops the page's own list, so it runs after every case. */
let keepSaid = async () => {};
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n").slice(0, 6).join(" ") : String(error)}`);
  }
  await keepSaid();
}

const SHARE = "/api/bands/library/share-setlist";
const UNSHARE = "/api/bands/library/unshare-setlist";
const LIB = "leadSheetsLibraryV2";

type Place = "page" | "sheet";
/** Notes every line of text shown on the band page or in one of its sheets, however short its stay. */
const LISTEN = `(() => {
  window.__said = { page: new Set(), sheet: new Set() };
  const hear = (node) => {
    if (node.nodeType !== 1 && node.nodeType !== 3) return;
    const at = node.nodeType === 3 ? node.parentElement : node;
    const place = at?.closest(".band-page") ? "page" : at?.closest(".band-assign, .account-sheet:not([data-step])") ? "sheet" : null;
    const line = node.nodeType === 3 ? node.data : node.getAttribute("aria-label");
    if (place && line) window.__said[place].add(line.trim());
    node.childNodes.forEach(hear);
  };
  new MutationObserver((changes) => changes.forEach((change) => (change.type === "characterData" ? [change.target] : change.addedNodes).forEach(hear)))
    .observe(document, { childList: true, characterData: true, subtree: true });
})();`;

/** The lines a file's `WORDS` can show, each as a pattern whose groups are the parts filled in. A blank line is no words at all. */
function linesOf(file: string) {
  const source = readFileSync(join(root, "src", file), "utf8").match(/^const WORDS = (\{[\s\S]*?^\});/m)?.[1];
  assert.ok(source, `${file} has its WORDS`);
  const words = new Function(ts.transpile(`return ${source}`))() as Record<string, string | ((...parts: string[]) => string)>;
  return Object.entries(words).map(([key, value]) => {
    const line = typeof value === "string" ? value : value(...Array<string>(value.length).fill("\u0001"));
    assert.ok(line.trim(), `${file} WORDS.${key} is blank`);
    return { key, pattern: new RegExp(`^${line.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll("\u0001", "(.+)")}$`) };
  });
}

/**
 * Each new page logs its API calls and can drop a reply after it landed, refuse a path, or hold one until released: the
 * call before it is sent (`__gate`), or its reply after it landed (`__late`). A
 * refusal can let the write land first (`lands`), keep to one band (`only`), set the refusals that follow it (`then`), or
 * never answer at all (`hangs`). A
 * held call looks for its refusal once released, so a test can refuse it after the page has moved on.
 */
const SPY = `(() => {
  const real = window.fetch.bind(window);
  window.__calls = [];
  window.__lose = null; window.__refuse = {}; window.__gate = null; window.__late = null; window.__release = () => {};
  window.fetch = async (input, init) => {
    const path = new URL(typeof input === "string" ? input : (input.url ?? String(input)), location.href).pathname;
    window.__calls.push({ path, body: typeof init?.body === "string" ? init.body : "" });
    if (window.__gate === path) await new Promise((done) => (window.__release = done));
    const refusal = window.__refuse[path];
    if (refusal && (!refusal.only || String(init?.body).includes(refusal.only))) {
      if (refusal.lands) await real(input, init);
      if (refusal.then) window.__refuse = refusal.then;
      if (refusal.hangs) await new Promise(() => {});
      return new Response(JSON.stringify({ error: refusal.reason }), { status: refusal.status, headers: { "content-type": "application/json" } });
    }
    const reply = await real(input, init);
    if (window.__late === path) await new Promise((done) => (window.__release = done));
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
  // A new player's phone: three starter songs and no setlist, so every own row in the sheet is one this check made.
  const app = await appPage(on, { newPhone: true });
  await on.send("Page.addScriptToEvaluateOnNewDocument", { source: SPY });
  await on.send("Page.addScriptToEvaluateOnNewDocument", { source: LISTEN });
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
  const heard: Record<Place, Set<string>> = { page: new Set(), sheet: new Set() };
  keepSaid = async () => {
    for (const phone of [sam, mike]) {
      const said = await phone.on.evaluate<Record<Place, string[]>>(`({ page: [...window.__said.page], sheet: [...window.__said.sheet] })`);
      for (const place of ["page", "sheet"] as const) for (const line of said[place]) heard[place].add(line);
    }
  };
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
  /** A band's library as `phone` reads it. */
  const lib = async (bandId: string, phone = mike) => (await phone.ok("/api/bands/library", { bandId })) as { songs: { songId: string }[]; setlists: BandRow[] };

  // A12: "Mike's old set" was shared by Mike before only a creator could. The row is rewritten in the band's own database.
  const oldSong = (await mike.ok("/api/bands/library/share-song", { bandId: old, song: content(seed.songs[10]), choice: "public" })).songId as string;
  const mikesOld = (await sam.ok(SHARE, { bandId: old, name: "Mike's old set", songIds: [oldSong], tags: [], choice: "public" })).setlistId as string;
  await sam.ok(SHARE, { bandId: old, name: "Band only set", songIds: [oldSong], tags: [], choice: "public" });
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
    await site.evaluate(`window.__refuse = {}; window.__lose = null; window.__gate = null; window.__late = null; window.__release(); void 0`);
    for (const left of [BUILDER, SHEET]) await site.evaluate(`${left}?.querySelector(".account-close")?.click()`);
    await sam.openBand(bandId);
  };
  /** The words under "+ Add setlist" once its sheet is closed, or "". */
  const underAdd = (bandId: string) => site.evaluate<string>(`(() => { const next = ${ADD(bandId)}?.nextElementSibling; return next?.getAttribute("role") === "alert" ? next.textContent.trim() : ""; })()`);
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
  type Mine = { id: number; name: string; songIds: number[]; refs?: string[]; band?: { bandId: string; setlistId: string; state: string } };
  const mineOf = async (id: number) => (JSON.parse(await mineRaw()).setlists as Mine[]).find((row) => row.id === id)!;
  /** The name field of the open setlist, there while Edit is on. */
  const NAME_FIELD = (bandId: string) => `[...(${VIEW(bandId)}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === "Setlist name")?.control`;
  /** The open setlist has no Back of its own: the phone's Back leaves it. */
  const leaveView = async (bandId: string) => {
    await site.evaluate("void history.back()");
    await app.until(`!${VIEW(bandId)}`, "the band's setlists after the phone's Back", 15000);
  };
  /** The band setlist opened on the band page. */
  const VIEW = (bandId: string) => `${sam.page(bandId)}?.querySelector(".shared-setlist-open")`;
  const viewed = (bandId: string, name: string) =>
    app.until(`${NAME_FIELD(bandId)}?.value === ${js(name)} && [...${VIEW(bandId)}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Done")`, `${name} opened, with Edit on`, 15000);
  const NEW_NAME = `${SHEET}?.querySelector("form input")`;
  const nameIn = (value: string) =>
    site.evaluate(`(() => { const el = ${NEW_NAME}; el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${js(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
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

  const { text: existingText } = await existingLibrary();
  // The 15 songs this check picks from, as Sam's own, and the setlists: two plain ones, one with a song kept Private, and a friend's saved link that must never show.
  await stock(`
    lib.songs.unshift(...${js((JSON.parse(existingText) as { songs: object[] }).songs)});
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
    assert.equal(await site.evaluate<boolean>(`${SHEET}.querySelector(".band-assign-new").disabled`), true, "Create new is off while the add runs");
    assert.deepEqual((await sheetRows()).filter((row) => !row.off).map((row) => row.name), [], "every setlist row is off while the add runs");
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

  await check("A4 Edit from the row menu opens the band's row, and its rename, added song and new order reach both phones and Mine", async () => {
    await fresh(porch);
    const before = (await lib(porch, sam)).setlists.find((row) => row.name === "Bar set")!;
    assert.equal((await mineOf(902)).band?.setlistId, before.setlistId, "Sam's 902 in Mine is this row");
    await ownRow(porch, "Bar set");
    // The hold goes last: useHold drops a contextmenu within a second of a hold as that hold's echo.
    for (const how of ["menu key", "right-click", "hold"] as const) {
      if (how !== "menu key") await closeMenu();
      assert.deepEqual(await menuOf(porch, "Bar set", how), ["Edit", "Remove from this band"], `${how} opens the menu`);
    }
    await app.click("Edit", `document.querySelector(".hold-menu")`);
    await viewed(porch, "Bar set");
    const landed = async (what: string, fits: (row: { name: string; songIds: string[] }) => boolean) => {
      for (const end = Date.now() + 15000; ; await settle(100)) {
        const row = (await lib(porch, sam)).setlists.find((item) => item.setlistId === before.setlistId)!;
        if (fits(row)) return row;
        assert.ok(Date.now() < end, `${what} on the server`);
      }
    };
    await site.evaluate(`(() => {
      const el = ${NAME_FIELD(porch)};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "Late set");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await settle();
    await site.evaluate(`${NAME_FIELD(porch)}.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
    await landed("the new name", (row) => row.name === "Late set");
    const PICKER = `document.querySelector(".band-song-picker")`;
    await app.click("+ Add songs", VIEW(porch));
    await app.until(`!!${PICKER}?.querySelector('section[aria-label="In this band"] input')`, "the band's songs to add");
    await site.evaluate(`${PICKER}.querySelector('section[aria-label="In this band"] input').click()`);
    await settle();
    await app.click("Add", PICKER);
    await app.until(`${VIEW(porch)}.querySelectorAll(".band-setlist-edit li").length === 2`, "two songs in the setlist");
    const added = await landed("the added song", (row) => row.songIds.length === 2);
    await site.evaluate(`${VIEW(porch)}.querySelectorAll(".band-setlist-handle")[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))`);
    await landed("the new order", (row) => row.songIds[0] === added.songIds[1]);
    const titles = await site.evaluate<string[]>(`[...${VIEW(porch)}.querySelectorAll(".band-setlist-edit-title")].map((el) => el.textContent.trim())`);
    await leaveView(porch);
    await sam.untilRows(porch, ["Late set", "Porch set"], "Sam's band page after the edit");
    await mike.back();
    await mike.untilRows(porch, ["Late set", "Porch set"], "Mike's band page after the edit");
    await memberSite.evaluate(`${mike.page(porch)}.querySelector('.band-setlist-row[data-name="Late set"]').click()`);
    await mike.app.until(`${mike.page(porch)}.querySelectorAll(".band-setlist-songs li").length === 2`, "two songs on Mike's phone", 15000);
    const seen = await mike.app.texts(".band-page .band-setlist-songs li");
    assert.equal(titles.length, 2, "Edit names both songs");
    assert.ok(seen[0].includes(titles[0]) && seen[1].includes(titles[1]), `Mike sees Sam's order (${js(titles)} / ${js(seen)})`);
    const after = (await lib(porch, sam)).setlists.find((row) => row.name === "Late set")!;
    assert.equal(after.setlistId, before.setlistId, "the same band row");
    await app.until(`JSON.parse(localStorage.getItem(${js(LIB)})).setlists.find((row) => row.id === 902).name === "Late set"`, "the new name in Mine", 10000);
    const mine = await mineOf(902);
    assert.deepEqual([mine.band?.setlistId, mine.refs], [after.setlistId, after.songIds.map((id) => `${porch}/${id}`)], "Mine shows the same row, songs and order");
  });

  await check("A5 Remove from this band asks, takes the row off both phones and leaves it plain in Mine, with its own songs", async () => {
    await fresh(porch);
    await mike.openBand(porch);
    const mine = await mineNames();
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
    assert.deepEqual(await mineNames(), mine, "Mine lists the same setlists");
    const kept = await mineOf(901);
    assert.deepEqual([kept.band, kept.refs, kept.songIds], [undefined, undefined, [1, 2, 3]], "Porch set is Sam's alone again, with Sam's own songs");
    const left = await lib(porch);
    assert.deepEqual(left.setlists.map((row) => row.name), ["Late set"], "the band holds Late set only");
    assert.ok(left.songs.length < songsBefore, `band songs no setlist uses went too (${songsBefore} to ${left.songs.length})`);
    assert.ok(left.setlists[0].songIds.every((id) => left.songs.some((song) => song.songId === id)), "Late set keeps its songs");
  });

  await check("A6 Create new: closing adds nothing; a name makes the band's setlist, open with Edit on, and nothing in Mine", async () => {
    await fresh(porch);
    const before = await mineNames();
    await openSheet(porch);
    await forget();
    const create = `${SHEET}.querySelector("ul button")`;
    const closed = (how: string) => app.until(`!${SHEET} && document.activeElement === ${ADD(porch)}`, `the sheet closed by ${how}, the focus on + Add setlist`);
    await site.evaluate(`${create}.click()`);
    await app.until(`!!${NEW_NAME} && document.activeElement === ${NEW_NAME}`, "the name field, in focus");
    await nameIn("Never saved");
    await site.evaluate(`${SHEET}.querySelector(".account-close").click()`);
    await closed("Close");
    await openSheet(porch);
    await site.evaluate(`${create}.click()`);
    await app.until(`!!${NEW_NAME}`, "the name field again");
    await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    await closed("Escape");
    await settle(1500);
    assert.deepEqual(await mineNames(), before, "no empty setlist left in Mine");
    assert.equal((await sent(SHARE)).length, 0, "nothing was added");
    await openSheet(porch);
    await site.evaluate(`${create}.click()`);
    await app.until(`!!${NEW_NAME}`, "the name field a third time");
    await app.click("Create", SHEET);
    await problem("Give the setlist a name of up to 60 letters.");
    await nameIn("Friday set");
    await settle();
    await app.click("Create", SHEET);
    await viewed(porch, "Friday set");
    assert.equal(await site.evaluate<boolean>(`!!${BUILDER} || !!${SHEET}`), false, "no sheet over it");
    await leaveView(porch);
    await sam.untilRows(porch, ["Late set", "Friday set"], "Sam's band page");
    assert.equal((await sent(SHARE)).length, 1, "one share-setlist request");
    assert.deepEqual(await mineNames(), before, "nothing new in Mine");
  });

  await check("A7 a setlist that is one band's is off in another band's sheet and says why; once removed it can go there", async () => {
    await fresh(porch);
    await assign(porch, "Porch set");
    await sam.openBand(side);
    await openSheet(side);
    await forget();
    const listed = (await sheetRows()).find((row) => row.name === "Porch set");
    assert.deepEqual([listed?.off, listed?.state, listed?.why], [true, "", "Can't be added: it is already a band's setlist."]);
    await site.evaluate(`${ROW("Porch set")}.click()`);
    await settle(500);
    assert.equal((await sent(SHARE)).length, 0, "nothing was sent");
    await closeSheet();
    await sam.openBand(porch);
    await remove(porch, "Porch set");
    await sam.openBand(side);
    await assign(side, "Porch set");
    assert.deepEqual((await lib(side, sam)).setlists.map((row) => row.name), ["Porch set"]);
    assert.ok(!(await lib(porch, sam)).setlists.some((row) => row.name === "Porch set"), "gone from Porch Band");
  });

  const OFFLINE = "Can't reach the server. Check your connection and try again.";
  await check("A9 offline and refusals say so and change nothing; back online Try again makes one row, after a lost reply too", async () => {
    await stock(`lib.setlists.push({ id: 921, name: "Rain set", songIds: [5] })`);
    await fresh(porch);
    const before = (await lib(porch)).setlists;
    await openSheet(porch);
    await network(true);
    try {
      await tapOwn("Rain set");
      await problem(OFFLINE);
      assert.deepEqual(await sam.rows(porch), before.map((row) => row.name), "the list is as it was");
      assert.deepEqual((await lib(porch)).setlists, before, "the band is as it was");
      assert.equal((await sheetRows()).find((row) => row.name === "Rain set")?.state, "Try again", "the add waits for another try");
      await closeSheet();
      await site.evaluate(`${ADD(porch)}.click()`);
      assert.equal(await underAdd(porch), "No signal. Adding a setlist needs one.");
      assert.equal(await site.evaluate<boolean>(`!!${SHEET}`), false, "the sheet stays shut with no signal");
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
      await tapOwn("Rain set");
      await problem(words);
      assert.deepEqual((await lib(porch)).setlists.map((row) => row.name), before.map((row) => row.name), `${reason}: the band is as it was`);
    }
    await site.evaluate(`window.__refuse = {}; window.__lose = ${js(SHARE)}; void 0`);
    await tapOwn("Rain set");
    await problem(OFFLINE);
    await tapOwn("Rain set");
    await said("Added Rain set.");
    await settle(1500);
    assert.equal((await lib(porch, sam)).setlists.filter((row) => row.name === "Rain set").length, 1, "one band row after a lost reply");
  });

  await check("A10 a member's direct share is refused not-creator and the page is unchanged", async () => {
    await mike.openBand(porch);
    const before = await mike.rows(porch);
    const reply = await mike.call(SHARE, { bandId: porch, name: "Sneaky", songIds: [], tags: [], choice: "private" });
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

  await check("A12 a row shared before the creator rule names its sharer; the creator may change it, and no band-only row says it stays", async () => {
    await fresh(old);
    await sam.untilRows(old, ["Mike's old set", "Band only set"], "Old Band");
    await app.until(`${ITEM(old, "Mike's old set")}.textContent.includes("Shared by Mike Keys")`, "Shared by Mike Keys", 6000);
    assert.ok(!(await site.evaluate<string>(`${ITEM(old, "Band only set")}.textContent`)).includes("Shared by"), "Sam's own row does not say it");
    await ownRow(old, "Band only set");
    for (const name of ["Mike's old set", "Band only set"]) {
      assert.deepEqual(await menuOf(old, name), ["Edit", "Remove from this band"], `the server lets the creator change ${name}`);
      await app.click("Remove from this band", `document.querySelector(".hold-menu")`);
      assert.equal(await ask(), `Remove ${name} from Old Band? This deletes it for everyone in the band.`);
      await app.click("Cancel", `document.querySelector(".hold-menu")`);
    }
    await site.evaluate(`${ITEM(old, "Mike's old set")}.click()`);
    await app.until(`!!${sam.page(old)}.querySelector(".shared-setlist-open h3")`, "a tap still opens it", 15000);
  });

  await check("A14 Shared with me is as before, and the builder's own Share with a band still asks Private or Public", async () => {
    await mike.go("#/songs");
    await mike.app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await mike.go(`#/setlists?band=${old}`);
    await mike.app.until(`!!document.querySelector(${js(`.shared-setlists[data-ready=true] .shared-setlist-row[data-key^="${old}/"]`)})`, "Shared with me", 15000);
    await stock(`lib.setlists.push({ id: 922, name: "Share set", songIds: [6] })`);
    await sam.go("#/setlists");
    await app.until(`[...document.querySelectorAll(".setlist-name-btn")].some((b) => b.textContent.trim() === "Quiet set")`, "Mine", 15000);
    await site.evaluate(`[...document.querySelectorAll(".setlist-name-btn")].find((b) => b.textContent.trim() === "Share set").click()`);
    await app.until(`!!${BUILDER}`, "the builder", 15000);
    await app.click("Share with a band", BUILDER);
    await app.until(`${BUILDER}.querySelectorAll(".setlist-builder-band").length === 4`, "Sam's four bands", 15000);
    assert.ok((await app.text(".setlist-builder")).includes("Pick a band. It becomes the band's setlist, and Mine shows the same one."));
    await site.evaluate(`[...${BUILDER}.querySelectorAll(".setlist-builder-band")].find((b) => b.textContent.includes("Admin Band")).click()`);
    await settle();
    const buttons = await app.texts(".setlist-builder button");
    assert.ok(["Private", "Public", "Share", "Cancel"].every((word) => buttons.includes(word)), `the question is still asked there (${js(buttons)})`);
    await site.evaluate(`${BUILDER}.querySelector(".setlist-builder-close").click()`);
  });

  type Refusal = { status: number; reason: string; only?: string; lands?: boolean; hangs?: boolean; then?: Record<string, Refusal> };
  const refuse = (paths: Record<string, Refusal>) => site.evaluate(`void (window.__refuse = ${js(paths)})`);
  const SIGNED_OUT = "You're signed out. Sign in and try again.";
  const REFUSED = "The band didn't take the setlist. Try again later.";

  await check("A15 a refused remove says why and keeps the row; Try again then removes that one row", async () => {
    await fresh(porch);
    const before = (await lib(porch)).setlists;
    const MENU = `document.querySelector(".hold-menu")`;
    await openRemove(porch, "Late set");
    let button = YES;
    for (const [status, reason, words] of [
      [401, "signed-out", SIGNED_OUT],
      [403, "not-yours", "Only the person who shared this can remove it."],
      [400, "bad-request", "Couldn't remove it right now. Try again."],
      [503, "busy", OFFLINE],
    ] as const) {
      await refuse({ [UNSHARE]: { status, reason } });
      await app.click(button, MENU);
      await app.until(`(${MENU}?.querySelector("[role=alert]")?.textContent ?? "").trim() === ${js(words)}`, `${status} ${reason}: "${words}"`);
      button = "Try again";
      assert.deepEqual(await app.texts(".hold-menu button"), [button, "Cancel"], `${reason}: the button offers another try`);
      assert.deepEqual(await sam.rows(porch), before.map((row) => row.name), `${reason}: the row is still there`);
      assert.deepEqual((await lib(porch)).setlists, before, `${reason}: the band is as it was`);
    }
    await refuse({});
    await forget();
    await app.click(button, MENU);
    await said("Removed Late set.");
    await sam.untilRows(porch, before.map((row) => row.name).filter((name) => name !== "Late set"), "Sam's band page after the retry");
    assert.equal((await sent(UNSHARE)).length, 1, "one unshare-setlist request");
    assert.deepEqual((await lib(porch)).setlists.map((row) => row.setlistId), before.filter((row) => row.name !== "Late set").map((row) => row.setlistId), "one band row went");
  });

  await check("A16 a refused add leaves the setlist plain, an unclear one waits for Try again, and one that landed makes no second row", async () => {
    await fresh(porch);
    const before = (await lib(porch)).setlists.map((row) => row.name);
    const SONG = "/api/bands/library/share-song";
    await openSheet(porch);
    for (const [what, share, words, state] of [
      ["refused", { status: 400, reason: "bad-request" }, REFUSED, ""],
      ["signed out", { status: 401, reason: "signed-out" }, SIGNED_OUT, "Try again"],
      ["the server is down", { status: 503, reason: "busy" }, OFFLINE, "Try again"],
      ["refused on the retry", { status: 400, reason: "bad-request" }, REFUSED, ""],
    ] as [string, Refusal, string, string][]) {
      await refuse({ [SHARE]: share });
      await tapOwn("Late set");
      await problem(words);
      await refuse({});
      await app.until(`(${ROW("Late set")}?.querySelector(".band-assign-state")?.textContent ?? "").trim() === ${js(state)}`, `${what}: the row says "${state}"`);
      assert.deepEqual((await lib(porch)).setlists.map((row) => row.name), before, `${what}: the band is as it was`);
    }
    await site.evaluate(`${SHEET}.querySelector(".band-assign-new").click()`);
    await app.until(`!!${NEW_NAME}`, "the name field");
    assert.equal(await site.evaluate<boolean>(`!!${SHEET}.querySelector("[role=alert]")`), false, "Create new clears the last refusal's words");
    await closeSheet();
    await openSheet(porch);
    const account = (id: string) =>
      site.evaluate(`(() => { const kept = JSON.parse(localStorage.getItem("leadSheetsBackupV2")); kept.account = ${js(id)}; localStorage.setItem("leadSheetsBackupV2", JSON.stringify(kept)); })()`);
    await forget();
    await site.evaluate(`void (window.__gate = ${js(SONG)})`);
    await tapOwn("Late set");
    await app.until(`window.__calls.some((c) => c.path === ${js(SONG)})`, "the add in flight");
    await account(mikeId);
    await site.evaluate(`window.__gate = null; window.__release(); void 0`);
    try {
      await problem("You switched accounts. Nothing was added.");
    } finally {
      await account(samId);
    }
    assert.equal((await sent(SHARE)).length, 0, "switched: the setlist was not sent");
    await sam.openBand(porch);
    await openSheet(porch);
    await refuse({ [SHARE]: { status: 503, reason: "busy", lands: true } });
    await tapOwn("Late set");
    await problem(OFFLINE);
    await refuse({});
    await tapOwn("Late set");
    await said("Added Late set.");
    assert.equal(await underAdd(porch), "", "the last refusal's words are gone once an add lands");
    await sam.untilRows(porch, [...before, "Late set"], "Sam's band page after the add");
    assert.equal((await lib(porch, sam)).setlists.filter((row) => row.name === "Late set").length, 1, "one band row");
  });

  await check("A17 Create new asks for the name with the builder's code blocked, and closing leaves the band page", async () => {
    const code = "*/assets/setlist-builder-*";
    await site.send("Network.setBypassServiceWorker", { bypass: true });
    await site.send("Network.setBlockedURLs", { urls: [code] });
    try {
      await keepSaid();
      await site.send("Page.reload");
      await app.library();
      await sam.openBand(porch);
      await openSheet(porch);
      await site.evaluate(`${SHEET}.querySelector("ul button").click()`);
      await app.until(`!!${NEW_NAME}`, "the name field with no builder code");
      await closeSheet();
    } finally {
      await site.send("Network.setBlockedURLs", { urls: [] });
      await site.send("Network.setBypassServiceWorker", { bypass: false });
    }
  });

  await check("A18 a row whose sharer left the band says so, and the creator may still change it", async () => {
    await mike.ok("/api/bands/leave", { bandId: old });
    await fresh(old);
    await ownRow(old, "Band only set");
    // The row follows its own canEdit; this line waits for the band's member list.
    await app.until(`${ITEM(old, "Mike's old set")}?.querySelector(".band-setlist-by")?.textContent.trim() === "Shared by someone who left the band"`, "Shared by someone who left the band", 6000);
    assert.deepEqual(await menuOf(old, "Mike's old set"), ["Edit", "Remove from this band"]);
    await closeMenu();
  });

  await check("A19 an add refused after its sheet closed says so under the button; opening the sheet again clears it", async () => {
    await fresh(porch);
    await remove(porch, "Late set");
    await fresh(side);
    const before = (await lib(side)).setlists;
    const under = () => underAdd(side);
    await openSheet(side);
    await forget();
    await site.evaluate(`void (window.__gate = ${js(SHARE)})`);
    await tapOwn("Late set");
    await app.until(`window.__calls.some((c) => c.path === ${js(SHARE)})`, "the share request", 15000);
    await closeSheet();
    assert.equal(await under(), "", "nothing to say while the add still runs");
    await refuse({ [SHARE]: { status: 403, reason: "not-creator" } });
    await site.evaluate(`window.__gate = null; window.__release(); void 0`);
    await app.until(`${ADD(side)}?.nextElementSibling?.getAttribute("role") === "alert"`, "an alert under + Add setlist", 15000);
    assert.equal(await under(), "Only a band's creator can add setlists to it.");
    assert.equal(await site.evaluate<boolean>(`!!${SHEET}`), false, "the sheet stays closed");
    await refuse({});
    assert.deepEqual(await sam.rows(side), before.map((row) => row.name), "the list is as it was");
    assert.deepEqual((await lib(side)).setlists, before, "the band is as it was");
    await openSheet(side);
    assert.equal(await site.evaluate<boolean>(`!!${SHEET}.querySelector("[role=alert]")`), false, "the sheet opens with no old words");
    const row = (await sheetRows()).find((item) => item.name === "Late set");
    assert.deepEqual([row?.state, row?.off], ["", false], "the row can be tapped again");
    await closeSheet();
    assert.equal(await under(), "", "the words are gone from under the button");
  });

  await check("A20 the section's first band view read fails: no button until the next library read brings it; the row menus follow the row", async () => {
    const OPEN = "/api/bands/open";
    await fresh(side);
    await ownRow(side, "Porch set");
    // The page keeps its own band view through a section switch, so the one read on the way back is the section's.
    await openBandSection(site, side, "Members");
    await refuse({ [OPEN]: { status: 503, reason: "busy", only: side } });
    await forget();
    await openBandSection(site, side, "Setlists");
    await app.until(`window.__calls.some((c) => c.path === ${js(OPEN)})`, "the section's band view read");
    await settle(700);
    assert.equal((await sent(OPEN)).length, 1, "one band view read, the section's");
    assert.deepEqual(await sam.rows(side), ["Porch set"], "the page still shows the band's setlists");
    assert.equal(await site.evaluate<boolean>(`!!${ADD(side)}`), false, "no button without the band view");
    assert.equal(await site.evaluate<boolean>(`${ITEM(side, "Porch set")}.classList.contains("hold-menu-row")`), true, "the row says itself that Sam may change it");
    await refuse({});
    await sam.back();
    await app.until(`!!${ADD(side)}`, "+ Add setlist after the library is read again", 15000);
    await ownRow(side, "Porch set");
  });

  await check("A21 the sheet takes the focus, keeps Tab inside, closes on its backdrop and hands the focus back; Edit closes the row menu", async () => {
    await fresh(side);
    await ownRow(side, "Porch set");
    const at = () =>
      site.evaluate<string>(`(() => { const el = document.activeElement; return !${SHEET}?.contains(el) ? "outside the sheet" : el === ${SHEET} ? "the sheet" : (el.getAttribute("aria-label") ?? el.querySelector(".band-assign-name")?.textContent ?? el.textContent).trim(); })()`);
    const tab = async (back = false) => {
      for (const type of ["rawKeyDown", "keyUp"]) await site.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: back ? 8 : 0 });
      return at();
    };
    await app.until(`!!${ADD(side)}`, "+ Add setlist once the band view has answered", 10000);
    await site.evaluate(`${ADD(side)}.focus()`);
    await openSheet(side);
    await settle();
    assert.notEqual(await at(), "outside the sheet", "opening the sheet moves the focus into it");
    const stops = ["Close", "Create new", ...(await sheetRows()).filter((row) => !row.off).map((row) => row.name)];
    const walked: string[] = [];
    for (let i = 0; i <= stops.length; i += 1) walked.push(await tab());
    assert.deepEqual(walked, [...stops, "Close"], "Tab goes through the sheet and round to its first button");
    assert.equal(await tab(true), stops.at(-1), "Shift+Tab from the first button goes to the last");
    const spot = { x: 195, y: 20 };
    assert.ok(await site.evaluate<boolean>(`document.elementFromPoint(${spot.x}, ${spot.y}) === ${SHEET}.parentElement`), "a spot on the backdrop, outside the sheet");
    for (const type of ["mousePressed", "mouseReleased"]) await site.send("Input.dispatchMouseEvent", { type, ...spot, button: "left", clickCount: 1 });
    await app.until(`!${SHEET}`, "a tap on the backdrop to close the sheet");
    assert.ok(await site.evaluate<boolean>(`document.activeElement === ${ADD(side)}`), "the focus is back on + Add setlist");
    await menuOf(side, "Porch set");
    await app.click("Edit", `document.querySelector(".hold-menu")`);
    await viewed(side, "Porch set");
    const menuLeft = () => site.evaluate<boolean>(`!!document.querySelector(".hold-menu")`);
    assert.equal(await menuLeft(), false, "Edit closes the row menu");
    await leaveView(side);
    await sam.untilRows(side, ["Porch set"], "back on the band page");
    assert.equal(await menuLeft(), false, "no row menu after the view");
  });

  await check("A22 the Added or Removed line goes when a setlist or the add sheet opens", async () => {
    await fresh(side);
    const notice = () => app.text(".band-setlists-notice");
    await assign(side, "Late set");
    await sam.untilRows(side, ["Porch set", "Late set"], "Sam's band page");
    await site.evaluate(`${ITEM(side, "Porch set")}.click()`);
    await app.until(`!!${sam.page(side)}.querySelector(".shared-setlist-open h3")`, "Porch set's view", 15000);
    await leaveView(side);
    await sam.untilRows(side, ["Porch set", "Late set"], "back on the band page");
    assert.equal(await notice(), "", "no old Added line after opening a setlist");
    await remove(side, "Late set");
    await said("Removed Late set.");
    await openSheet(side);
    assert.equal(await notice(), "", "no old Removed line behind the add sheet");
    await closeSheet();
    assert.equal(await notice(), "", "nor once it closes");
  });

  await check("A23 a remove whose reply never comes gives up with the offline words, and Try again finishes it", async () => {
    await fresh(side);
    const MENU = `document.querySelector(".hold-menu")`;
    const before = await sam.rows(side);
    const off = () => site.evaluate<boolean[]>(`[...${MENU}.querySelectorAll("button")].map((b) => b.disabled)`);
    await openRemove(side, "Porch set");
    await site.evaluate(`void (window.__late = ${js(UNSHARE)})`);
    await app.click(YES, MENU);
    assert.deepEqual(await app.texts(".hold-menu button"), ["Removing…", "Cancel"], "the remove is on its way");
    assert.deepEqual(await off(), [true, true], "both buttons are off while it runs");
    await app.until(`(${MENU}?.querySelector("[role=alert]")?.textContent ?? "").trim() === ${js(OFFLINE)}`, "the offline words once the 15 s limit is past", 20000);
    assert.deepEqual(await app.texts(".hold-menu button"), ["Try again", "Cancel"], "the button offers another try");
    assert.deepEqual(await off(), [false, false], "both buttons are on again");
    assert.deepEqual(await sam.rows(side), before, "the row is still there");
    await site.evaluate(`window.__late = null; window.__release(); window.__gate = ${js(UNSHARE)}; void 0`);
    await app.click("Try again", MENU);
    await app.until(`${MENU}?.querySelector("button")?.textContent.trim() === "Removing…"`, "the retry on its way");
    assert.equal(await site.evaluate<boolean>(`!!${MENU}.querySelector("[role=alert]")`), false, "the retry clears the old words");
    await site.evaluate(`window.__gate = null; window.__release(); void 0`);
    await said("Removed Porch set.");
    await sam.untilRows(side, before.filter((name) => name !== "Porch set"), "Sam's band page after the retry");
    assert.ok(!(await lib(side, sam)).setlists.some((row) => row.name === "Porch set"), "gone from Side Band");
  });

  await check("UI the sheet with 32 setlists scrolls inside itself", async () => {
    await stock(`for (let i = 1; i <= 27; i += 1) lib.setlists.push({ id: 1000 + i, name: i === 27 ? "Zydeco and swamp pop for the long Sunday afternoon porch party" : "Set " + i, songIds: [1] })`);
    await sam.openBand(porch);
    await openSheet(porch);
    assert.equal((await sheetRows()).length, 32, "32 own setlists");
    await state("sheet-30");
    await site.evaluate(`${ROW("Zydeco and swamp pop for the long Sunday afternoon porch party")}.scrollIntoView({ block: "nearest" })`);
    const box = await site.evaluate<{ close: boolean; last: boolean }>(`(() => { const seen = (el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }; return { close: seen(${SHEET}.querySelector(".account-close")), last: seen(${ROW("Zydeco and swamp pop for the long Sunday afternoon porch party")}) }; })()`);
    assert.deepEqual(box, { close: true, last: true }, "the last row is reachable with Close still on screen");
    await closeSheet();
  });

  await check("A24 a new setlist whose create is on its way makes nothing in Mine, takes no second tap, and lands once", async () => {
    await fresh(porch);
    const before = (await lib(porch)).setlists.map((row) => row.name);
    await openSheet(porch);
    await site.evaluate(`${SHEET}.querySelector(".band-assign-new").click()`);
    await app.until(`!!${NEW_NAME}`, "the name field", 15000);
    const mine = await mineNames();
    await nameIn("Loud set");
    await settle();
    await forget();
    await site.evaluate(`void (window.__gate = ${js(SHARE)})`);
    await app.click("Create", SHEET);
    await app.until(`window.__calls.some((c) => c.path === ${js(SHARE)})`, "the create in flight", 15000);
    const button = `${SHEET}.querySelector("form button")`;
    await app.until(`${button}.disabled && ${button}.textContent.trim() === "Creating…"`, "the button says it is on its way");
    await site.evaluate(`${button}.click(); ${SHEET}.querySelector("form").requestSubmit()`);
    assert.deepEqual(await mineNames(), mine, "nothing in Mine while it is out");
    await site.evaluate(`window.__gate = null; window.__release(); void 0`);
    await viewed(porch, "Loud set");
    assert.equal((await sent(SHARE)).length, 1, "one create");
    await leaveView(porch);
    const after = (await lib(porch)).setlists;
    assert.deepEqual(after.map((row) => row.name), [...before, "Loud set"]);
    assert.deepEqual(await mineNames(), mine, "nothing in Mine once it landed");
  });

  await check("A25 Edit from the band page shows a band song by its title", async () => {
    const title = seed.songs.find((song) => song.id === 5)!.title;
    const rain = (await lib(porch, sam)).setlists.find((row) => row.name === "Rain set")!;
    await stock(`lib.setlists.push({ id: 990, name: "Band mix", songIds: [], refs: [${js(`${porch}/${rain.songIds[0]}`)}] })`);
    await sam.openBand(porch);
    await assign(porch, "Band mix");
    assert.deepEqual((await lib(porch, sam)).setlists.find((row) => row.name === "Band mix")!.songIds, rain.songIds, "the band's own song, not a second copy");
    await ownRow(porch, "Band mix");
    await menuOf(porch, "Band mix");
    await app.click("Edit", `document.querySelector(".hold-menu")`);
    await viewed(porch, "Band mix");
    await app.until(`(${VIEW(porch)}?.querySelector(".band-setlist-edit li")?.textContent ?? "").includes(${js(title)})`, `the band song's title, ${title}`);
    await leaveView(porch);
  });

  await check("A26 a setlist in the band says Added alone and shows the band's songs, whatever was written into this phone's copy", async () => {
    await stock(`lib.setlists.push({ id: 991, name: "Mixed set", songIds: [1] })`);
    await sam.openBand(porch);
    await assign(porch, "Mixed set");
    await stock(`lib.setlists.find((item) => item.id === 991).refs.push("local/950")`);
    await sam.openBand(porch);
    await openSheet(porch);
    const listed = (await sheetRows()).filter((row) => ["Mixed set", "Quiet set"].includes(row.name));
    assert.deepEqual(listed, [
      { name: "Quiet set", count: "1 song", state: "", why: "Can't be added: it has a song someone shared with you as Private.", off: true },
      { name: "Mixed set", count: "1 song", state: "Added", why: "", off: true },
    ]);
    await closeSheet();
  });

  await check("A27 an add to a band Sam left on another phone is refused in words, and the setlist is plain again", async () => {
    const solo = (await sam.ok("/api/bands/create", { name: "Solo Band" })).bandId as string;
    const held = async () => (await lib(porch, sam)).setlists;
    const before = await held();
    await fresh(solo);
    await openSheet(solo);
    await sam.ok("/api/bands/leave", { bandId: solo });
    await forget();
    await tapOwn("Set 1");
    await problem(REFUSED);
    assert.equal((await sent(SHARE)).length, 0, "nothing was sent");
    assert.deepEqual(await held(), before, "Porch Band is as it was");
    assert.equal((await mineOf(1001)).band, undefined);
  });

  await check("A28 an address naming a setlist that is not here says so over the band's rows, with and with no signal", async () => {
    const names = (await lib(porch, sam)).setlists.map((row) => row.name);
    const says = (words: string) => app.until(`${sam.page(porch)}?.querySelector(".band-setlist-missing")?.textContent.trim() === ${js(words)}`, `"${words}"`, 15000);
    const gone = `#/band/${porch}?s=setlists&set=setlist_neverwasneverwas00`;
    await fresh(porch);
    await sam.go(gone);
    await says("That setlist isn't in the band any more.");
    await sam.untilRows(porch, names, "the band's rows under the words");
    await sam.go("#/songs");
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await network(true);
    try {
      await sam.go(gone);
      await says("That setlist isn't on this phone.");
      await sam.untilRows(porch, names, "the rows this phone holds");
    } finally {
      await network(false);
    }
  });

  await check("A13 an account switch with the sheet open shows and adds nothing of the first player's", async () => {
    await fresh(porch);
    const before = (await lib(porch)).setlists;
    await openSheet(porch);
    await site.evaluate(`void (window.__gate = "/api/bands/library/share-song")`);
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

  await check("WORDS every line these two files can say was on a screen in this run", async () => {
    // These three came with the read-only section, before this check.
    const before = ["offlineEmpty", "opening", "notLoaded"];
    const unsaid: string[] = [];
    for (const [file, places, skip] of [["band-assign.tsx", ["page", "sheet"], []], ["band-setlists.tsx", ["page"], before]] as [string, Place[], string[]][]) {
      const lines = linesOf(file);
      const shown = new Set(places.flatMap((place) => [...heard[place]]));
      // A line can fill in another, as "someone who left the band" does "Shared by …".
      for (const line of [...shown]) for (const { pattern } of lines) for (const part of pattern.exec(line)?.slice(1) ?? []) shown.add(part);
      unsaid.push(...lines.filter(({ key, pattern }) => !skip.includes(key) && ![...shown].some((line) => pattern.test(line))).map(({ key }) => `${file} WORDS.${key}`));
    }
    assert.deepEqual(unsaid, [], `no case shows ${unsaid.join(", ")}`);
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
