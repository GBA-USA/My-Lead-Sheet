import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, returningPhone, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { openHeadless } from "./headless.ts";
import * as backupKeys from "../src/backup-keys.ts";
import * as dataKinds from "../src/data-kinds.ts";

/**
 * check:hold-tip — the one "Hold for more" tip (src/hold-menu.tsx HoldTip, shown by src/library-lists.tsx). A new phone
 * shows it once, above My Songs or Setlists (Band Songs and Members show none). Its close button or the first hold
 * menu anywhere in the app puts it away for good on this phone, for every account. The flag is the phone's own
 * (`leadSheetsSeenHoldTip`, src/data-kinds.ts HOLD_TIP_KEY), described on the privacy page and never backed up. A write
 * the browser refuses puts it away for the rest of the visit, with one write and no retry (EC-29).
 *
 * Every other check opens a phone that has seen the tip (scripts/chrome.ts openSite seeds the flag); this one opts out.
 * Real Worker (Miniflare) and headless Edge/Chrome, with CDP touch for finger cases.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Reply = { status: number; body: Record<string, Loose> };
type Box = { x: number; y: number; w: number; h: number; top: number; bottom: number; left: number; right: number; hit: boolean };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.HOLD_SHOTS ?? "";
// Read through the namespace, so a tree without the export fails by case name instead of at import.
const KEY: string = (dataKinds as Loose).HOLD_TIP_KEY ?? "leadSheetsSeenHoldTip";
const WORDS = { tip: "Hold for more", close: "Close tip" };
const TIP = `document.querySelector(".hold-tip")`;
const CLOSE = `document.querySelector(".hold-tip .hold-tip-close")`;
const WIDTHS = [360, 390, 768, 1024, 1280];

let failed = 0;
/** TIP_ONLY=<regex> runs only the cases it names (setup still runs), for a quick rerun of one case. */
const only = process.env.TIP_ONLY ? new RegExp(process.env.TIP_ONLY) : null;
async function check(name: string, run: () => Promise<void>) {
  if (only && !only.test(name)) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const decode = (html: string) =>
  html.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'" })[name] ?? "");

// ---- static: the flag is the phone's own, and never a backup key
await check("the flag is not a backup key", async () => {
  assert.equal((dataKinds as Loose).HOLD_TIP_KEY, "leadSheetsSeenHoldTip", "src/data-kinds.ts exports HOLD_TIP_KEY = leadSheetsSeenHoldTip");
  assert.equal(backupKeys.backupKindOf(KEY), undefined, "backupKindOf names no backup kind for the flag");
  assert.equal(backupKeys.backupKindOf(`${KEY}.x`), undefined, "nor for a suffixed flag");
  const owners = backupKeys.BACKUP_KINDS.filter((kind) => KEY === kind.key || KEY.startsWith(`${kind.key}.`) || kind.key.startsWith(KEY));
  assert.deepEqual(owners, [], "no BACKUP_KINDS row owns the flag");
});

let apiBase = "";
const site = await openSite(root, "check-hold-tip", () => apiBase, [], { showHoldTip: true } as Loose);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

try {
  const app = await appPage(site);
  const until = app.until;
  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const size = async (width: number, height = 844) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const theme = (look: "day" | "stage") => site.evaluate(`document.documentElement.dataset.theme = ${js(look)}`);

  // Page-side: count writes of the flag, and refuse them while sessionStorage.refuseTip is set (private mode).
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__tipWrites = 0; { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (this === window.localStorage && key === ${js(KEY)}) { window.__tipWrites += 1; if (sessionStorage.getItem("refuseTip") === "1") throw new DOMException("refused", "QuotaExceededError"); } return real.call(this, key, value); }; }`,
  });
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  // ---- finders and reads
  const songRow = (title: string) =>
    `[...document.querySelectorAll(".song-list .song-row")].find((r) => r.querySelector(".song-title")?.textContent.trim() === ${js(title)})`;
  const setlistRow = `document.querySelector(".setlists .setlist-name-btn")`;
  const bandSongRow = `document.querySelector(".band-library-songs .band-library-row")`;
  const tips = () => site.evaluate<number>(`document.querySelectorAll(".hold-tip").length`);
  const stored = () => site.evaluate<string | null>(`localStorage.getItem(${js(KEY)})`);
  const menuCount = () => site.evaluate<number>(`document.querySelectorAll(".hold-menu").length`);
  const hash = () => site.evaluate<string>("location.hash");
  const writes = () => site.evaluate<number>("window.__tipWrites");

  const box = (find: string, scroll = true) =>
    site.evaluate<Box | null>(`(() => {
      const el = ${find};
      if (!el) return null;
      ${scroll ? `el.scrollIntoView({ block: "center" });` : ""}
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return { x, y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right, hit: el.contains(document.elementFromPoint(x, y)) };
    })()`);
  /** Where to press `find`: on screen and still in the same place 120 ms later. */
  const at = async (find: string, what: string) => {
    let found = await box(find);
    for (const end = Date.now() + 5000; Date.now() < end;) {
      await settle(120);
      const again = await box(find, false);
      const steady = !!found && !!again && Math.abs(again.x - found.x) < 1 && Math.abs(again.y - found.y) < 1;
      found = again;
      if (steady && found) break;
    }
    assert.ok(found, `${what} on screen`);
    assert.ok(found.hit, `${what} is the top element under the press (${js(found)})`);
    return found;
  };

  // ---- input
  const touch = (type: "touchStart" | "touchEnd", x = 0, y = 0) =>
    site.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
  const tap = async (find: string, what: string, how: "touch" | "mouse" = "touch") => {
    const spot = await at(find, what);
    if (how === "touch") {
      await touch("touchStart", spot.x, spot.y);
      await touch("touchEnd");
    } else
      for (const type of ["mousePressed", "mouseReleased"])
        await site.send("Input.dispatchMouseEvent", { type, x: spot.x, y: spot.y, button: "left", clickCount: 1 });
    await settle(250);
  };
  const hold = async (find: string, what: string) => {
    const spot = await at(find, what);
    await touch("touchStart", spot.x, spot.y);
    await settle(800);
    await touch("touchEnd");
    await settle(250);
  };
  const rightClick = async (find: string, what: string) => {
    const spot = await at(find, what);
    for (const type of ["mousePressed", "mouseReleased"])
      await site.send("Input.dispatchMouseEvent", { type, x: spot.x, y: spot.y, button: "right", clickCount: 1 });
    await settle(250);
  };
  const key = async (name: string, code: number) => {
    await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: name, code: name, windowsVirtualKeyCode: code });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
    await settle(200);
  };
  const shot = (name: string) => {
    if (!SHOTS) return Promise.resolve();
    mkdirSync(SHOTS, { recursive: true });
    return site
      .send("Page.captureScreenshot", { format: "png" })
      .then((reply: { data: string }) => writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(reply.data, "base64")));
  };

  // ---- app moves
  const seen = async () =>
    site.evaluate<string>(
      `location.hash + " | " + (document.querySelector("main")?.innerText ?? document.body.innerText).slice(0, 200).replace(/\\s+/g, " ")`,
    );
  const openSongs = async () => {
    if ((await hash()) !== "#/songs") await site.evaluate(`location.hash = "#/songs"`);
    await until(`location.hash === "#/songs" && document.querySelectorAll(".song-list .song-row").length > 0`, "My Songs", 15000).catch(
      async (error) => {
        throw new Error(`${error instanceof Error ? error.message : error} (saw ${await seen()})`);
      },
    );
    await settle(150);
  };
  const openSetlists = async () => {
    if ((await hash()) !== "#/setlists") await site.evaluate(`location.hash = "#/setlists"`);
    await until(`location.hash === "#/setlists" && !!(${setlistRow})`, "Setlists", 15000).catch(async (error) => {
      throw new Error(`${error instanceof Error ? error.message : error} (saw ${await seen()})`);
    });
    await settle(150);
  };
  const reload = async () => {
    await site.send("Page.reload");
    await app.library();
  };
  /** A phone that never saw the tip: the flag gone, then a reload on `where`. */
  const newPhone = async (where: "#/songs" | "#/setlists" = "#/songs") => {
    for (let i = 0; i < 3 && (await menuCount()) > 0; i++) await key("Escape", 27);
    await site.evaluate(`localStorage.removeItem(${js(KEY)}); location.hash = ${js(where)}`);
    await reload();
    if (where === "#/songs") await openSongs();
    else await openSetlists();
    assert.equal(await stored(), null, "the flag is gone before the case");
  };
  /** The tip on screen, above the list it sits on, with its words and a 44 px close button. */
  const tipShown = async (list: string, what: string) => {
    await until(`!!${TIP}`, `the tip on ${what}`, 5000);
    assert.equal(await tips(), 1, `one tip on ${what}`);
    const view = await site.evaluate<{ words: string; close: string; above: boolean; before: boolean }>(`(() => {
      const tip = ${TIP}, list = document.querySelector(${js(list)});
      const words = [...tip.childNodes].filter((n) => !(n instanceof HTMLButtonElement)).map((n) => n.textContent).join("").trim();
      return {
        words,
        close: ${CLOSE}?.getAttribute("aria-label") ?? "",
        above: !!list && tip.getBoundingClientRect().bottom <= list.getBoundingClientRect().top + 0.5,
        before: !!list && !!(tip.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING),
      };
    })()`);
    assert.equal(view.words, WORDS.tip, `the tip reads ${WORDS.tip} (${js(view)})`);
    assert.equal(view.close, WORDS.close, `its close button is named ${WORDS.close}`);
    assert.ok(view.above && view.before, `the tip sits above ${list} (${js(view)})`);
    const close = await box(CLOSE);
    assert.ok(close && close.w >= 44 && close.h >= 44, `the close button is at least 44 px (${js(close)})`);
  };

  // ---- boot, signed in, on a phone that never saw the tip
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall", 15000);
  await app.signUp("Pat Tip");
  await app.library();
  await openSongs();

  await check("privacy page describes the key", async () => {
    const row = dataKinds.DATA_KINDS.find((kind) => kind.key === KEY);
    assert.ok(row, `a DATA_KINDS row for ${KEY}`);
    assert.equal(row.place, "phone", "the flag is kept on the phone");
    assert.ok(!/['"&<>]/.test(row.what), `the words need no HTML escape, so the page shows them as written (${row.what})`);
    assert.ok(
      /once/.test(row.what) && /never backed up/.test(row.what) && /not to an account/.test(row.what),
      `the words say once, not per account and never backed up (${row.what})`,
    );
    const page = await fetch(`${site.origin}/${dataKinds.PRIVACY_HREF}`);
    const html = await page.text();
    assert.ok(page.ok, `the built privacy page answers (${page.status})`);
    assert.ok(html.includes(row.what), "the built privacy page holds the words as written");
    const items = [...html.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((found) =>
      decode(found[1].replace(/<[^>]+>/g, ""))
        .replace(/\s+/g, " ")
        .trim(),
    );
    assert.ok(
      items.includes(`${row.what} ${KEY}`),
      `one decoded privacy item reads the words then the key (${items.find((item) => item.includes(KEY)) ?? "none"})`,
    );
  });

  await check("tip shows once, gone after reload", async () => {
    await tipShown(".song-list", "My Songs");
    await shot("tip-songs-390-stage");
    assert.equal(await stored(), null, "showing the tip writes nothing");
    await tap(CLOSE, "the tip's close button");
    await until(`!${TIP}`, "the tip to go on close", 3000);
    assert.equal(await stored(), "1", "closing stores the flag");
    assert.equal(await writes(), 1, "one write");
    await reload();
    await openSongs();
    assert.equal(await tips(), 0, "no tip after a reload");
    await openSetlists();
    assert.equal(await tips(), 0, "no tip on Setlists either");
  });

  await check("first hold menu hides the tip", async () => {
    try {
      await newPhone("#/songs");
      await tipShown(".song-list", "My Songs");
      await hold(songRow("Fire Away"), "Fire Away");
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the hold menu on Fire Away", 3000);
      assert.equal(await tips(), 0, "the tip goes as the first hold menu opens");
      assert.equal(await stored(), "1", "the hold stores the flag");
      await key("Escape", 27);
      assert.equal(await tips(), 0, "closing the menu does not bring it back");
      await reload();
      await openSongs();
      assert.equal(await tips(), 0, "no tip after a reload");

      // Setlists: the tip above Mine, and a right-click (mouse) opens the first menu there.
      await newPhone("#/setlists");
      await tipShown(".setlists", "Setlists");
      await shot("tip-setlists-390-stage");
      await rightClick(setlistRow, "the first setlist");
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the setlist hold menu", 3000);
      assert.equal(await tips(), 0, "the tip goes as the setlist menu opens");
      assert.equal(await stored(), "1", "the right-click stores the flag");
      await key("Escape", 27);
      await openSongs();
      assert.equal(await tips(), 0, "My Songs shows none after the Setlists menu");
    } finally {
      for (let i = 0; i < 3 && (await menuCount()) > 0; i++) await key("Escape", 27);
    }
  });

  await check("a refused write does not loop", async () => {
    try {
      await site.evaluate(`sessionStorage.setItem("refuseTip", "1")`);
      await newPhone("#/songs");
      await tipShown(".song-list", "My Songs");
      await tap(CLOSE, "the tip's close button");
      await until(`!${TIP}`, "the tip to go on close though the write is refused", 3000);
      assert.equal(await stored(), null, "the browser refused the flag");
      assert.equal(await writes(), 1, "one write, refused");
      await settle(1500);
      assert.equal(await writes(), 1, "no retry while the page sits");
      await openSetlists();
      assert.equal(await tips(), 0, "Setlists shows no tip for the rest of the visit");
      await openSongs();
      assert.equal(await tips(), 0, "My Songs shows none on coming back (no reread of storage)");
      await hold(songRow("Fire Away"), "Fire Away");
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the hold menu", 3000);
      await key("Escape", 27);
      assert.equal(await writes(), 1, "a hold menu after a refused write writes nothing more");
      assert.deepEqual(await app.errors(), [], "no page errors");
      // A new visit asks again, once: the flag was never stored.
      await reload();
      await openSongs();
      assert.equal(await tips(), 1, "a reload shows the tip once more, since nothing was stored");
    } finally {
      await site.evaluate(`sessionStorage.removeItem("refuseTip")`);
    }
  });

  const search = (label: string, text: string) =>
    site.evaluate(`(() => {
      const input = document.querySelector(${js(`input[aria-label="${label}"]`)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${js(text)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
  const NO_MATCH = "zzqx no such title";

  await check("no tip on a list with no rows; one above search results", async () => {
    try {
      await newPhone("#/songs");
      await tipShown(".song-list", "My Songs");
      await search("Search songs", NO_MATCH);
      await until(`document.querySelector(".search-empty")?.textContent.includes("Nothing matches")`, "Nothing matches on My Songs", 3000);
      assert.equal(await tips(), 0, "a My Songs search with no match shows no tip");
      await search("Search songs", "Fire Away");
      await until(`!!document.querySelector(".search-group .song-row")`, "a search group for Fire Away", 3000);
      await tipShown(".search-group", "the My Songs search results");
      await search("Search songs", "");

      await openSetlists();
      await tipShown(".setlists", "Setlists");
      await search("Search setlists", NO_MATCH);
      await until(`document.querySelector(".setlists-mine .search-empty")?.textContent.includes("No setlists match")`, "No setlists match", 3000);
      assert.equal(await tips(), 0, "a Setlists search with no match shows no tip");
      await search("Search setlists", "");
      await tipShown(".setlists", "Setlists once the search is cleared");
      assert.equal(await stored(), null, "a list with no rows writes nothing");
    } finally {
      await search("Search setlists", "").catch(() => undefined);
    }
  });

  await check("the tip fits every screen, light and dark, touch and mouse", async () => {
    try {
      for (const list of ["#/songs", "#/setlists"] as const) {
        await newPhone(list);
        for (const width of WIDTHS)
          for (const look of ["stage", "day"] as const) {
            await size(width);
            await theme(look);
            await site.evaluate(`${TIP}?.scrollIntoView({ block: "center" })`);
            await settle(120);
            const view = await site.evaluate<Loose>(`(() => {
              const tip = ${TIP}, close = ${CLOSE};
              if (!tip || !close) return null;
              const t = tip.getBoundingClientRect(), c = close.getBoundingClientRect();
              const rgb = (text) => (text.match(/[\\d.]+/g) ?? []).map(Number);
              const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
              const style = getComputedStyle(tip), bg = rgb(style.backgroundColor), fg = rgb(style.color);
              const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
              const x = c.left + c.width / 2, y = c.top + c.height / 2;
              return {
                left: t.left, right: t.right, height: t.height, inner: innerWidth, page: document.documentElement.scrollWidth,
                closeW: c.width, closeH: c.height, closeInside: c.left >= t.left - 0.5 && c.right <= t.right + 0.5,
                hit: close.contains(document.elementFromPoint(x, y)), solid: bg.length === 3 || bg[3] === 1, contrast: (hi + 0.05) / (lo + 0.05),
              };
            })()`);
            const at = `${list} ${width} px ${look}`;
            assert.ok(view, `the tip on ${at}`);
            assert.ok(view.left >= 0 && view.right <= view.inner + 0.5 && view.page <= view.inner, `fits the width at ${at} (${js(view)})`);
            assert.ok(view.height <= 64, `one line at ${at} (${view.height} px)`);
            assert.ok(
              view.closeW >= 44 && view.closeH >= 44 && view.closeInside && view.hit,
              `a 44 px close button you can press at ${at} (${js(view)})`,
            );
            assert.ok(view.solid, `a solid surface at ${at}`);
            assert.ok(view.contrast >= 4.5, `text contrast ${view.contrast.toFixed(2)}:1 at ${at}`);
            if (width === 360 || width === 1280) await shot(`tip-${list.slice(2)}-${width}-${look}`);
          }
      }
      // A mouse click closes it at desktop width.
      await size(1280);
      await tap(CLOSE, "the tip's close button", "mouse");
      await until(`!${TIP}`, "the tip to go on a mouse click", 3000);
      assert.equal(await stored(), "1", "the mouse click stores the flag");
    } finally {
      await size(390);
      await theme("stage");
    }
  });

  // ---- signed in: two accounts on this phone, and a band with songs and members
  await check("second list and second account show no tip", async () => {
    await newPhone("#/songs");
    await tipShown(".song-list", "My Songs");
    await tap(CLOSE, "the tip's close button");
    await until(`!${TIP}`, "the tip to go", 3000);
    await openSetlists();
    assert.equal(await tips(), 0, "the second list shows no tip");
    await app.openMenu();
    await app.pick("Account");
    await until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the account screen");
    await app.click("Sign out");
    await until(`document.querySelector(".account-sheet")?.dataset.step === "start"`, "signed out");
    await app.signUp("Sam Rivera");
    await openSongs();
    assert.equal(await tips(), 0, "the first account shows no tip on My Songs");
    await openSetlists();
    assert.equal(await tips(), 0, "nor on Setlists");
    await app.openMenu();
    await app.pick("Account");
    await until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the account screen");
    await app.click("Sign out");
    await until(`document.querySelector(".account-sheet")?.dataset.step === "start"`, "signed out");
    assert.equal(await stored(), "1", "signing out keeps the flag");
    await app.signUp("Dana Lee");
    await reload();
    await openSongs();
    assert.equal(await tips(), 0, "a second account shows no tip on My Songs");
    await openSetlists();
    assert.equal(await tips(), 0, "nor on Setlists");
    assert.equal(await stored(), "1", "the flag is the phone's, not the account's");
  });

  await check("Band Songs and Members show no tip; their hold menu puts it away too", async () => {
    const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
    const made = await terry.call("/api/bands/create", { name: "Porch Band" });
    assert.equal(made.status, 200, `Terry makes Porch Band (${js(made.body)})`);
    const porch = made.body.bandId as string;
    const code = (await terry.call("/api/codes", { kind: "band", bandId: porch })).body.code as string;
    const shared = await terry.call("/api/bands/library/share-song", {
      bandId: porch,
      song: { chordpro: "{title: Porch Light}\n{artist: Terry}\n\n[G]Leave the porch light [C]on\n" },
      choice: "public",
      localId: 1,
      shareId: "porch-light",
    });
    assert.equal(shared.status, 200, `Terry shares Porch Light (${js(shared.body)})`);
    const joined = await appCalls("/api/bands/join", { code });
    assert.equal(joined.status, 200, `Dana joins Porch Band (${js(joined.body)})`);

    await site.evaluate(`localStorage.removeItem(${js(KEY)}); location.hash = ${js(`#/band/${porch}?s=songs`)}`);
    await reload();
    await until(`!!(${bandSongRow})`, "Porch Light on Band Songs", 20000);
    await settle(300);
    assert.equal(await tips(), 0, "Band Songs shows no tip");
    await site.evaluate(`location.hash = ${js(`#/band/${porch}?s=members`)}`);
    await until(`document.querySelectorAll(".band-page .bands-members li").length >= 2`, "the Members list", 15000);
    assert.equal(await tips(), 0, "Members shows no tip");
    assert.equal(await stored(), null, "the flag is still unset");
    await site.evaluate(`location.hash = ${js(`#/band/${porch}?s=songs`)}`);
    await until(`!!(${bandSongRow})`, "Porch Light on Band Songs again", 15000);
    await hold(bandSongRow, "Porch Light");
    await until(`document.querySelectorAll(".hold-menu").length === 1`, "the band song hold menu", 3000);
    assert.equal(await stored(), "1", "a Band Songs hold menu stores the flag");
    await key("Escape", 27);
    await reload();
    await openSongs();
    assert.equal(await tips(), 0, "so My Songs shows no tip after it");
  });
} finally {
  await site.close();
  await worker.dispose();
}

// ---- the helper seed: every other check opens a phone that has seen the tip
await check("the helper seed hides the tip from every other check", async () => {
  const plain = await openSite(root, "check-hold-tip-seeded");
  try {
    await returningPhone(plain);
    const app = await appPage(plain);
    await plain.send("Page.navigate", { url: `${plain.origin}/#/songs` });
    await app.library();
    await app.until(`document.querySelectorAll(".song-list .song-row").length > 0`, "My Songs", 15000);
    await settle(300);
    assert.equal(await plain.evaluate<number>(`document.querySelectorAll(".hold-tip").length`), 0, "openSite: no tip on a new profile");
    assert.equal(await plain.evaluate<string | null>(`localStorage.getItem(${js(KEY)})`), "1", "openSite seeds the flag");
    await plain.evaluate(`localStorage.clear()`);
    await plain.send("Page.reload");
    await app.library();
    await app.until(`document.querySelectorAll(".song-list .song-row").length > 0`, "My Songs after a clear", 15000);
    await settle(300);
    assert.equal(
      await plain.evaluate<number>(`document.querySelectorAll(".hold-tip").length`),
      0,
      "openSite: no tip after a check clears storage and reloads",
    );
  } finally {
    await plain.close();
  }
  // Stub `/api/me` as a signed-in account (and 404 for everything else), so the headless phone opens the app in required mode.
  const stub = createServer((request, response) => {
    const me = new URL(request.url ?? "/", "http://localhost").pathname === "/api/me";
    response.writeHead(me ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify(me ? { account: { userId: "u-tip", displayName: "Tip", handle: "tip", ways: [] } } : { error: "not-found" }));
  });
  await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
  const stubAddress = stub.address();
  const stubBase = `http://127.0.0.1:${typeof stubAddress === "object" && stubAddress ? stubAddress.port : 0}`;
  try {
    for (const showHoldTip of [false, true]) {
      const page = await openHeadless(root, { name: `check-hold-tip-headless-${showHoldTip}`, apiBase: () => stubBase, ...({ showHoldTip } as Loose) });
      try {
        await page.ui.until(".song-list .song-row");
        await settle(300);
        const count = await page.site.evaluate<number>(`document.querySelectorAll(".hold-tip").length`);
        assert.equal(
          count,
          showHoldTip ? 1 : 0,
          `openHeadless${showHoldTip ? " with showHoldTip" : ""}: ${showHoldTip ? "the tip shows" : "no tip"} (${count})`,
        );
      } finally {
        await page.close();
      }
    }
  } finally {
    stub.close();
  }
});

console.log(failed === 0 ? "check:hold-tip passed" : `check:hold-tip: ${failed} case(s) failed`);
process.exit(failed === 0 ? 0 : 1);
