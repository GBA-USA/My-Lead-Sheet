import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { appPage, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * Keyboard focus in the song editor (VET3 V3-19). The editor opens with the dialog itself focused, so no field takes
 * the cursor and no phone keyboard opens by itself, and one Tab reaches its first control. Tab and Shift+Tab go round
 * inside it and never reach the page behind. Cancel, Escape or Save gives focus back to what opened the editor, or to
 * More when that is gone. A paste the app could not read still puts the cursor in the chart box.
 *
 * Real headless Chrome (`CHROME`) against the built app and a stub `/api/me`, with real Tab, Shift+Tab and Escape keys.
 * Songs are seeded straight into this phone's library. Every title, artist and chart here is made up for this check.
 * `SONG_EDITOR_FOCUS_SHOTS=<folder>` saves a screenshot of the open editor at each width and look.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const CASES = [
  "1. open focus: + Add a song and Edit on a saved song each open with the dialog itself focused (no input, select or textarea, so no phone keyboard opens), nothing scrolled, and one Tab reaches the editor's first control; a paste with an unreadable clipboard keeps the chart box focused, from the song page's Paste what you copied and from Paste a sheet",
  "2. 40 tabs: in a new and a saved song's editor, 40 Tabs never take focus out of the dialog and come round from Save to its first control; Shift+Tab from the dialog or its first control wraps to Save, and 40 Shift+Tabs stay inside",
  "3. return focus: Cancel, Escape and Save give focus back to the control that opened the editor (+ Add a song), or to More when it is gone (Edit from the More menu, a new song saved onto its own page, a phone tap that focused nothing)",
  "4. screens: at 360, 390, 768, 1024 and 1280 px, light and dark, and with reduced motion: the editor opens focused with no ring drawn round it and nothing scrolled, 40 Tabs stay inside, and Cancel gives focus back to More; no page errors in the whole run",
];

/** The account `/api/me` names, as the Worker's `accountView` does. */
const ACCOUNT = { userId: "u-editor-focus", handle: "tabkeys", displayName: "Tab Keys", ways: [] };
const api = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  response.writeHead(path === "/api/me" ? 200 : 404, { "content-type": "application/json" });
  response.end(js(path === "/api/me" ? { account: ACCOUNT } : { error: "not-found" }));
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const apiAddress = api.address();
const apiBase = `http://127.0.0.1:${typeof apiAddress === "object" && apiAddress ? apiAddress.port : 0}`;

/** Lookups the editor makes outside the app answer "nothing found" here, so no request leaves this machine. */
const STAND_INS = `(() => {
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init = {}) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, location.href);
    if (url.origin === location.origin || url.port === ${js(new URL(apiBase).port)}) return realFetch(input, init);
    return Promise.resolve(new Response(JSON.stringify({ created: "2026-12-15T00:00:00.000Z", count: 0, offset: 0, recordings: [], results: [] }), { status: 200, headers: { "content-type": "application/json" } }));
  };
})();`;

const TITLE = "Willow Tab Waltz";
const ARTIST = "The Pretend Keys";
const SHOTS = process.env.SONG_EDITOR_FOCUS_SHOTS;

const song = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  title: TITLE,
  artist: ARTIST,
  keyLabel: "D major",
  keyRoot: "D",
  keyMode: "major",
  keyNote: "",
  tempo: 88,
  tempoNote: "",
  timeSignature: "3/4",
  officialRuntimeSec: 190,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [
    {
      heading: "VERSE 1",
      lines: [
        { chords: "D               G", lyrics: "Willow branches tap the glass" },
        { chords: "A               D", lyrics: "Counting one two three" },
      ],
    },
    { heading: "CHORUS", lines: [{ chords: "G        D", lyrics: "Waltz me round the yard" }] },
  ],
  ...overrides,
});
/** A song with a chart (Edit opens on it), and an own song with none yet (its page shows the start panel). */
const SAVED = 801;
const BLANK = 802;

let site: Site | null = null;
try {
  site = await openSite(root, "check-song-editor-focus", () => apiBase);
} catch (error) {
  for (const name of CASES) {
    failed += 1;
    console.log(`FAIL ${name}: the app or Chrome did not start (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  }
}

if (site) {
  const s = site;
  try {
    const app = await appPage(s);
    await s.send("Page.addScriptToEvaluateOnNewDocument", { source: STAND_INS });
    const HEIGHT = 780;
    const phone = async (width: number, height = HEIGHT) => {
      await s.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
      await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    };
    const until = (expression: string, what: string, ms = 10000) => app.until(expression, what, ms);
    const editor = `document.querySelector(".song-editor[role=dialog]")`;
    const more = `document.querySelector('.shell-header [aria-label="More"]')`;
    const addButton = `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ Add a song")`;
    const buttonIn = (scope: string, text: string) =>
      `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled)`;
    /** The controls Tab stops at inside the editor, in page order, as the browser sees them. */
    const stops = `[...${editor}.querySelectorAll("button, a[href], input, select, textarea, [tabindex]")].filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0)`;
    const inEditor = `(() => { const d = ${editor}; return !!d && (document.activeElement === d || d.contains(document.activeElement)); })()`;
    /** The focused element in a few words, for a failure message. */
    const focused = () =>
      s.evaluate<string>(`(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return "the page body";
        if (el === ${editor}) return "the editor dialog";
        const label = el.getAttribute("aria-label") || (el.labels && el.labels[0] ? el.labels[0].textContent.trim() : "") || el.textContent.trim().slice(0, 40);
        return el.tagName.toLowerCase() + (label ? " " + JSON.stringify(label) : "") + (el.closest(".song-editor") ? " (in the editor)" : " (outside the editor)");
      })()`);
    const isFocused = (expression: string) =>
      s.evaluate<boolean>(`(() => { const el = ${expression}; return !!el && document.activeElement === el; })()`);
    const key = async (name: "Tab" | "Escape", shift = false) => {
      const code = name === "Tab" ? 9 : 27;
      const base = { key: name, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: shift ? 8 : 0 };
      await s.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...base });
      await s.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
      await settle(40);
    };
    const field = (label: string) => `[...(${editor}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === ${js(label)})?.control`;
    const fill = async (label: string, value: string) => {
      const done = await s.evaluate<boolean>(`(() => {
        const el = ${field(label)};
        if (!el) return false;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${js(value)});
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()`);
      assert.ok(done, `a ${label} field in the editor`);
      await settle(150);
    };
    /** A keyboard press of a button: focus on it, then its click, as Enter or Space gives it. */
    const press = async (scope: string, text: string) => {
      const pressed = await s.evaluate<boolean>(
        `(() => { const el = ${buttonIn(scope, text)}; if (!el) return false; el.focus(); el.click(); return true; })()`,
      );
      assert.ok(pressed, `a ${text} button to press`);
      await settle(250);
    };
    const isOpen = () => s.evaluate<boolean>(`!!${editor}`);
    const seed = (entry: Record<string, unknown>) =>
      s.evaluate(`(() => {
        const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
        lib.songs = (lib.songs || []).filter((each) => each.id !== ${js(entry.id)});
        lib.songs.push(${js(entry)});
        lib.lastSongId = Math.max(lib.lastSongId || 0, ${js(entry.id)});
        localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
      })()`);
    const onSong = (id: number) => `location.hash === ${js(`#/song/${id}`)} && !!document.querySelector(".sheet .sheet-name")`;
    const openSong = async (id: number) => {
      await s.evaluate(`location.hash = "#/songs"`);
      await settle(100);
      await s.evaluate(`location.hash = ${js(`#/song/${id}`)}`);
      await until(onSong(id), `song ${id}`);
      await settle(150);
    };
    /** Edit from the More menu, pressed as a keyboard player does: the menu item goes away as the editor opens. */
    const openEdit = async (id: number) => {
      await openSong(id);
      await s.evaluate(`${more}.focus(); ${more}.click()`);
      await until(`!!document.querySelector("[role=menu]")`, "the More menu");
      await press(`document.querySelector("[role=menu]")`, "Edit");
      await until(`!!${editor}`, "the editor");
      await settle(250);
    };
    const openAdd = async () => {
      await s.evaluate(`location.hash = "#/songs"`);
      await until(`location.hash === "#/songs" && !!${addButton}`, "+ Add a song on My Songs", 15000);
      await s.evaluate(`${addButton}.focus(); ${addButton}.click()`);
      await until(`!!${editor}`, "the New song editor");
      await settle(250);
    };
    /** Closes any open editor, throwing its change away, so a case starts with none. */
    const clean = async () => {
      if (await isOpen()) {
        await press(editor, "Cancel");
        const ask = `${editor}?.querySelector(".song-editor-ask")`;
        if (await s.evaluate<boolean>(`!!${ask}`))
          await press(ask, (await s.evaluate<boolean>(`!!${buttonIn(ask, "Discard changes")}`)) ? "Discard changes" : "Discard");
      }
      await until(`!${editor}`, "the editor to close");
    };
    /** Where the page and the editor sit, to tell a scroll jump. */
    const scrolled = () =>
      s.evaluate<{ page: number; editor: number }>(
        `({ page: Math.round(scrollY), editor: Math.round(document.querySelector(".song-editor-backdrop")?.scrollTop ?? 0) })`,
      );
    /** Opened: the dialog itself holds focus, no text field or menu does, and one Tab lands on its first control. */
    const openedFocused = async (what: string) => {
      assert.equal(await isFocused(editor), true, `${what} opens with the editor dialog focused, not ${await focused()}`);
      assert.equal(
        await s.evaluate<boolean>(`document.activeElement?.matches("input, select, textarea") ?? false`),
        false,
        `${what}: no field is focused, so no keyboard opens`,
      );
      await key("Tab");
      assert.equal(
        await s.evaluate<boolean>(`document.activeElement === ${stops}[0]`),
        true,
        `${what}: one Tab reaches the first control, not ${await focused()}`,
      );
    };
    /** 40 Tabs (or Shift+Tabs) from where focus is: each lands inside the editor. Gives back the stops it saw, in order. */
    const tabAround = async (what: string, shift = false) => {
      const seen: string[] = [];
      for (let i = 1; i <= 40; i += 1) {
        await key("Tab", shift);
        if (!(await s.evaluate<boolean>(inEditor))) assert.fail(`${what}: ${shift ? "Shift+Tab" : "Tab"} ${i} took focus to ${await focused()}`);
        seen.push(await s.evaluate<string>(`String(${stops}.indexOf(document.activeElement))`));
      }
      return seen;
    };

    await phone(390);
    await s.send("Page.navigate", { url: `${s.origin}/#/songs` });
    await app.library();
    await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);
    await seed(song(SAVED));
    await seed(song(BLANK, { title: "Fence Post Reel", body: [] }));
    await s.send("Page.reload");
    await app.library();
    await until(`!!${addButton}`, "+ Add a song, signed in", 15000);

    await check(CASES[0], async () => {
      const before = await scrolled();
      await openAdd();
      assert.deepEqual(await scrolled(), before, "+ Add a song scrolls nothing");
      await openedFocused("+ Add a song");
      await clean();
      await openSong(SAVED);
      const onPage = await scrolled();
      await openEdit(SAVED);
      assert.deepEqual(await scrolled(), { page: onPage.page, editor: 0 }, "Edit scrolls nothing");
      await openedFocused("Edit on a saved song");
      // Paste a sheet with a clipboard the app may not read: the chart box waits for the paste, with the cursor in it.
      await s.evaluate(
        `Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: () => Promise.reject(new Error("no clipboard")) } })`,
      );
      await press(editor, "Paste a sheet");
      await until(`!!${editor}?.querySelector(".song-editor-hint[role=status] strong")`, "the place to paste");
      await settle(200);
      assert.equal(await isFocused(field("Chart")), true, `Paste a sheet keeps the chart box focused, not ${await focused()}`);
      await clean();
      // The song page's Paste what you copied, with nothing it can read: the editor opens on the box, cursor in it.
      await openSong(BLANK);
      await until(`!!document.querySelector("#sheet-scroll .song-search-start")`, "the start panel");
      await s.evaluate(
        `Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: () => Promise.reject(new Error("no clipboard")) } })`,
      );
      await press(`document.querySelector("#sheet-scroll .song-search-start")`, "Paste what you copied");
      await until(`!!${editor}`, "the editor on the paste");
      await settle(300);
      assert.equal(await isFocused(field("Chart")), true, `a waiting paste keeps the chart box focused on open, not ${await focused()}`);
      await clean();
    });

    await check(CASES[1], async () => {
      for (const [what, open] of [
        ["a new song", openAdd],
        ["a saved song", () => openEdit(SAVED)],
      ] as const) {
        await open();
        const count = await s.evaluate<number>(`${stops}.length`);
        assert.ok(count > 2, `${what}: the editor has controls to Tab through (${count})`);
        const forward = await tabAround(`${what}, forward`);
        const last = String(count - 1);
        const wrap = forward.findIndex((at, i) => at === last && forward[i + 1] === "0");
        assert.ok(wrap >= 0, `${what}: Tab from Save comes round to the first control (${forward.join(" ")})`);
        // Shift+Tab from the dialog itself, and from its first control, goes to Save.
        await s.evaluate(`${editor}.focus()`);
        await key("Tab", true);
        assert.equal(
          await s.evaluate<boolean>(`document.activeElement === ${stops}.at(-1)`),
          true,
          `${what}: Shift+Tab from the dialog goes to Save, not ${await focused()}`,
        );
        await s.evaluate(`${stops}[0].focus()`);
        await key("Tab", true);
        assert.equal(
          await s.evaluate<boolean>(`document.activeElement === ${stops}.at(-1)`),
          true,
          `${what}: Shift+Tab from the first control goes to Save, not ${await focused()}`,
        );
        await tabAround(`${what}, backward`, true);
        await clean();
      }
    });

    await check(CASES[2], async () => {
      // Opened from + Add a song, which stays on My Songs: Cancel, then Escape, give focus back to it.
      await openAdd();
      await press(editor, "Cancel");
      assert.equal(await isOpen(), false, "Cancel closes an empty new song");
      assert.equal(await isFocused(addButton), true, `Cancel gives focus back to + Add a song, not ${await focused()}`);
      await openAdd();
      await s.evaluate(`${field("Artist")}.focus()`);
      await key("Escape");
      assert.equal(await isOpen(), false, "Escape closes an empty new song");
      assert.equal(await isFocused(addButton), true, `Escape gives focus back to + Add a song, not ${await focused()}`);
      // Edit from the More menu: the menu item is gone, so More takes focus.
      await openEdit(SAVED);
      await press(editor, "Cancel");
      assert.equal(await isOpen(), false, "Cancel closes an unchanged saved song");
      assert.equal(await isFocused(more), true, `Cancel after Edit gives focus to More, not ${await focused()}`);
      await openEdit(SAVED);
      await fill("Artist", "The Pretend Keys Trio");
      await press(editor, "Save");
      assert.equal(await isOpen(), false, "Save closes the saved song's editor");
      assert.equal(await isFocused(more), true, `Save after Edit gives focus to More, not ${await focused()}`);
      // A new song saved goes to its own page, where + Add a song is gone: More takes focus.
      await openAdd();
      await fill("Title", "Porch Swing Tabs");
      await fill("Chart", "VERSE 1\nG               C\nSwinging on the porch at night");
      await press(editor, "Save");
      await until(`/^#\\/song\\/\\d+/.test(location.hash) && !${editor}`, "the new song's page");
      await settle(250);
      assert.equal(await isFocused(more), true, `Save on a new song gives focus to More on its page, not ${await focused()}`);
      // A phone tap focuses nothing, so the page body had focus as the editor opened: More takes focus on close.
      await openSong(BLANK);
      const startPanel = `document.querySelector("#sheet-scroll .song-search-start")`;
      await until(`!!${startPanel}`, "the start panel");
      await s.evaluate(
        `Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: () => Promise.reject(new Error("no clipboard")) } })`,
      );
      await s.evaluate(`document.activeElement?.blur(); ${buttonIn(startPanel, "Paste what you copied")}.click()`);
      await until(`!!${editor}`, "the editor on a tapped paste");
      await settle(300);
      await press(editor, "Cancel");
      assert.equal(await isOpen(), false, "Cancel closes the editor with nothing pasted");
      assert.equal(await isFocused(more), true, `Cancel after a tap that focused nothing gives focus to More, not ${await focused()}`);
    });

    await check(CASES[3], async () => {
      if (SHOTS) mkdirSync(SHOTS, { recursive: true });
      const problems: string[] = [];
      try {
        for (const motion of ["no-preference", "reduce"]) {
          await s.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion }] });
          for (const width of [360, 390, 768, 1024, 1280]) {
            for (const theme of ["day", "stage"]) {
              if (motion === "reduce" && width !== 360) continue;
              const at = `${width} px ${theme}${motion === "reduce" ? " reduced motion" : ""}`;
              await phone(width, width >= 1024 ? 800 : HEIGHT);
              await s.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
              await openSong(SAVED);
              const onPage = await scrolled();
              await openEdit(SAVED);
              if (!(await isFocused(editor))) problems.push(`${at}: the editor opens with ${await focused()} focused`);
              const look = await s.evaluate<{ outline: string; page: number; editor: number; wide: number; inner: number }>(`(() => {
                const style = getComputedStyle(${editor});
                return { outline: style.outlineStyle, page: Math.round(scrollY), editor: Math.round(document.querySelector(".song-editor-backdrop").scrollTop), wide: document.documentElement.scrollWidth, inner: innerWidth };
              })()`);
              if (look.outline !== "none") problems.push(`${at}: a ${look.outline} ring is drawn round the whole editor`);
              if (look.page !== onPage.page || look.editor !== 0)
                problems.push(`${at}: opening scrolled (page ${onPage.page} -> ${look.page}, editor ${look.editor})`);
              if (look.wide > look.inner) problems.push(`${at}: the page scrolls sideways (${look.wide} > ${look.inner})`);
              if (SHOTS) await app.shot(join(SHOTS, `editor-${width}-${theme}${motion === "reduce" ? "-reduced" : ""}.png`));
              try {
                await tabAround(at);
              } catch (error) {
                problems.push(error instanceof Error ? error.message.split("\n")[0] : String(error));
              }
              await press(editor, "Cancel");
              if (await isOpen()) {
                problems.push(`${at}: Cancel did not close the editor`);
                await clean();
              } else if (!(await isFocused(more))) problems.push(`${at}: Cancel gave focus to ${await focused()}, not More`);
            }
          }
        }
      } finally {
        await s.send("Emulation.setEmulatedMedia", { features: [] });
        await s.evaluate(`delete document.documentElement.dataset.theme`);
        await phone(390);
      }
      assert.deepEqual(problems, [], problems.join("; "));
      assert.deepEqual(await app.errors(), [], "no page errors in the whole run");
    });
  } catch (error) {
    failed += 1;
    console.log(`FAIL the browser run stopped: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  } finally {
    await s.close();
  }
}
api.close();

if (failed) {
  console.log(`check:song-editor-focus: ${failed} failed`);
  process.exit(1);
}
console.log("check:song-editor-focus passed");
