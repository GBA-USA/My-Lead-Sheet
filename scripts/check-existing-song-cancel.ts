import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { appPage, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * Cancel or Escape in Edit on a song already saved, with a change not saved (VET3 V3-1): the editor asks first, with
 * Keep editing and Discard changes, as a typed new song asks Keep draft or Discard. Keep editing, or Escape while the
 * question is up, takes the question back with the change still in the editor. Discard changes throws the change and
 * its kept copy away and closes, and the saved song stays as it was. An editor with no change, or one changed back to
 * the saved song, closes at once with no question. A typed new song still asks Keep draft or Discard.
 *
 * Real headless Chrome (`CHROME`) against the built app and a stub `/api/me`. Songs are seeded straight into this
 * phone's library. Every title, artist and chart here is made up for this check.
 * `EXISTING_SONG_CANCEL_SHOTS=<folder>` saves a screenshot of the question at each width and look.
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
  "1. escape asks: a title changed in Edit on a saved song, then Escape: the editor stays and asks Keep editing or Discard changes (said out loud, Keep editing focused); Keep editing keeps the typed title, and Escape with the question up takes it back with the change intact and still kept on this phone",
  "2. discard: Cancel on a changed saved song asks the same; Discard changes closes the editor, drops the kept copy, and a reload shows the saved song as it was with no unsaved-change note",
  "3. discard after a paste: Paste what you copied from the song page's start panel, then Cancel, asks Keep editing or Discard changes; Discard changes leaves the song as it was, start panel and all",
  "4. no edits: Escape and Cancel on an unchanged saved song close at once with no question; a change typed back to the saved title closes at once too",
  "5. new song unchanged: Cancel and Escape on a typed new song still ask Keep draft or Discard, and an empty new song closes with no question",
  "6. screens: the question fits at 360, 390, 768, 1024 and 1280 px, light and dark, and with reduced motion: on the screen, no sideways scroll, Keep editing and Discard changes on one line, each at least 44 px tall and the top element at its center, Keep editing in the accent colours, no motion; no page errors in the whole run",
];

/** The account `/api/me` names, as the Worker's `accountView` does. */
const ACCOUNT = { userId: "u-cancel-ask", handle: "lenkeys", displayName: "Len Keys", ways: [] };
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
    return Promise.resolve(new Response(JSON.stringify({ created: "2026-12-14T00:00:00.000Z", count: 0, offset: 0, recordings: [], results: [] }), { status: 200, headers: { "content-type": "application/json" } }));
  };
})();`;

const TITLE = "Cedar Porch Lights";
const ARTIST = "The Pretend Pines";
const CHANGED = "Cedar Porch Lights (slow)";
const PASTE = [
  "[Verse 1]",
  "G           C",
  "Lanterns on the cedar porch",
  "Em          D",
  "Crickets in the yard",
  "",
  "[Chorus]",
  "C        G",
  "Stay a while, stay a while",
].join("\n");
const SHOTS = process.env.EXISTING_SONG_CANCEL_SHOTS;

const song = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  title: TITLE,
  artist: ARTIST,
  keyLabel: "G major",
  keyRoot: "G",
  keyMode: "major",
  keyNote: "",
  tempo: 96,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: 200,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [
    {
      heading: "VERSE 1",
      lines: [
        { chords: "G               C", lyrics: "Cedar porch lights in the evening" },
        { chords: "D               G", lyrics: "Moths around the screen door" },
      ],
    },
    { heading: "CHORUS", lines: [{ chords: "C        G", lyrics: "Leave the light on, leave it on" }] },
  ],
  ...overrides,
});
/** A song with a chart (Edit opens on it), and an own song with none yet (its page shows the start panel). */
const SAVED = 701;
const BLANK = 702;

let site: Site | null = null;
try {
  site = await openSite(root, "check-existing-song-cancel", () => apiBase);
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
    const ask = `${editor}?.querySelector(".song-editor-ask")`;
    const panel = `document.querySelector("#sheet-scroll .song-search-start")`;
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
      await settle(200);
    };
    const value = (label: string) => s.evaluate<string>(`${field(label)}?.value ?? ""`);
    const tap = async (scope: string, text: string) => {
      const tapped = await s.evaluate<boolean>(
        `(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled); el?.click(); return !!el; })()`,
      );
      assert.ok(tapped, `a ${text} button to tap`);
      await settle(200);
    };
    const buttonsIn = (scope: string) => s.evaluate<string[]>(`[...(${scope}?.querySelectorAll("button") ?? [])].map((b) => b.textContent.trim())`);
    const escape = async () => {
      await s.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
      await settle(200);
    };
    const isOpen = () => s.evaluate<boolean>(`!!${editor}`);
    const asking = () => s.evaluate<boolean>(`!!${ask}`);
    const keptKey = (id: number) => `leadSheetsEditDraft.${id}.${ACCOUNT.userId}`;
    const kept = (id: number) =>
      s.evaluate<Record<string, string> | null>(`JSON.parse(localStorage.getItem(${js(keptKey(id))}) ?? "null")?.form ?? null`);
    const storedRow = (id: number) =>
      s.evaluate<string>(
        `JSON.stringify((JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}").songs ?? []).find((each) => each.id === ${id}) ?? null)`,
      );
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
    const openEdit = async (id: number) => {
      await openSong(id);
      await s.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
      await until(`!!document.querySelector("[role=menu]")`, "the More menu");
      await tap(`document.querySelector("[role=menu]")`, "Edit");
      await until(`!!${editor}`, "the editor");
      await settle(200);
    };
    const reload = async (id: number) => {
      await s.evaluate("window.__beforeReload = true");
      await s.send("Page.reload");
      await until(`!window.__beforeReload && ${onSong(id)}`, `song ${id} after a reload`, 15000);
      await settle(600);
    };
    /** Closes any open editor, throwing its change away, so a case starts with none. Works on the old Cancel too. */
    const clean = async () => {
      if (await isOpen()) {
        await tap(editor, "Cancel");
        if (await asking()) {
          const buttons = await buttonsIn(ask);
          await tap(ask, buttons.includes("Discard changes") ? "Discard changes" : "Discard");
        }
      }
      await until(`!${editor}`, "the editor to close");
    };
    const unsavedNote = `[...document.querySelectorAll("[role=status]")].some((el) => !el.closest(".song-editor") && /haven.t saved/i.test(el.textContent))`;
    const addButton = `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ Add a song")`;
    const openAdd = async () => {
      await s.evaluate(`location.hash = "#/songs"`);
      await until(`location.hash === "#/songs" && !!${addButton}`, "+ Add a song on My Songs", 15000);
      await s.evaluate(`${addButton}.click()`);
      await until(`!!${editor}`, "the New song editor");
      await settle(200);
    };

    await phone(390);
    await s.send("Page.navigate", { url: `${s.origin}/#/songs` });
    await app.library();
    await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);
    await seed(song(SAVED));
    await seed(song(BLANK, { title: "Lantern Yard", body: [] }));
    await s.send("Page.reload");
    await app.library();
    await until(`!!${addButton}`, "+ Add a song, signed in", 15000);

    await check(CASES[0], async () => {
      await openEdit(SAVED);
      assert.equal(await value("Title"), TITLE, "Edit opens on the saved title");
      await fill("Title", CHANGED);
      assert.equal((await kept(SAVED))?.title, CHANGED, "the change is kept on this phone as it is typed");
      await escape();
      assert.equal(await isOpen(), true, "Escape on a changed saved song keeps the editor open");
      assert.ok(await asking(), "and asks");
      assert.deepEqual(await buttonsIn(ask), ["Keep editing", "Discard changes"], "Keep editing or Discard changes");
      assert.equal(await s.evaluate<string | null>(`${ask}.getAttribute("role")`), "alert", "said out loud");
      assert.equal(await s.evaluate<boolean>(`document.activeElement?.textContent.trim() === "Keep editing"`), true, "with Keep editing focused");
      await tap(ask, "Keep editing");
      assert.equal(await asking(), false, "Keep editing takes the question back");
      assert.equal(await isOpen(), true, "and the editor stays");
      assert.equal(await value("Title"), CHANGED, "with the typed title");
      await escape();
      assert.ok(await asking(), "Escape asks again");
      await escape();
      assert.equal(await asking(), false, "Escape with the question up takes it back");
      assert.equal(await isOpen(), true, "the editor still open");
      assert.equal(await value("Title"), CHANGED, "with the change intact");
      assert.equal((await kept(SAVED))?.title, CHANGED, "and still kept on this phone");
      await clean();
    });

    await check(CASES[1], async () => {
      await openEdit(SAVED);
      const before = await storedRow(SAVED);
      assert.notEqual(before, "null", "the saved song is stored");
      await fill("Title", CHANGED);
      await fill("Chart", "VERSE 1\nA               D\nA whole new verse nobody saved");
      await tap(editor, "Cancel");
      assert.equal(await isOpen(), true, "Cancel on a changed saved song keeps the editor open");
      assert.deepEqual(await buttonsIn(ask), ["Keep editing", "Discard changes"], "and asks Keep editing or Discard changes");
      await tap(ask, "Discard changes");
      assert.equal(await isOpen(), false, "Discard changes closes the editor");
      assert.equal(await kept(SAVED), null, "and drops the kept copy");
      assert.equal(await storedRow(SAVED), before, "the saved song is as it was");
      await reload(SAVED);
      assert.equal(await isOpen(), false, "a reload opens no editor");
      assert.equal(await app.text(".sheet .sheet-name"), TITLE, "and shows the saved title");
      assert.equal(await s.evaluate<boolean>(unsavedNote), false, "with no unsaved-change note");
      assert.equal(await storedRow(SAVED), before, "the stored song is unchanged");
      await openEdit(SAVED);
      assert.equal(await value("Title"), TITLE, "Edit opens on the saved title again");
      await clean();
    });

    await check(CASES[2], async () => {
      await openSong(BLANK);
      await until(`!!${panel}`, "the start panel");
      const before = await storedRow(BLANK);
      await s.evaluate(
        `Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: () => Promise.resolve(${js(PASTE)}) } })`,
      );
      await tap(panel, "Paste what you copied");
      await until(`!!${editor}`, "the editor on the paste");
      await settle(300);
      await tap(editor, "Cancel");
      assert.equal(await isOpen(), true, "Cancel after a paste keeps the editor open");
      assert.deepEqual(await buttonsIn(ask), ["Keep editing", "Discard changes"], "and asks Keep editing or Discard changes");
      await tap(ask, "Discard changes");
      assert.equal(await isOpen(), false, "Discard changes closes the editor");
      assert.equal(await kept(BLANK), null, "nothing is kept");
      assert.equal(await storedRow(BLANK), before, "the song is stored as it was");
      assert.equal(await s.evaluate<number>(`document.querySelectorAll(".sheet .chart-heading").length`), 0, "its sheet has no chart");
      assert.ok(await s.evaluate<boolean>(`!!${panel}`), "and the start panel is still there");
    });

    await check(CASES[3], async () => {
      await openEdit(SAVED);
      await escape();
      assert.equal(await isOpen(), false, "Escape with no change closes at once");
      await openEdit(SAVED);
      await tap(editor, "Cancel");
      assert.equal(await isOpen(), false, "Cancel with no change closes at once");
      assert.equal(await kept(SAVED), null, "nothing is kept");
      await openEdit(SAVED);
      await fill("Title", CHANGED);
      await tap(editor, "Cancel");
      assert.ok(await asking(), "a change asks");
      await tap(ask, "Keep editing");
      await fill("Title", TITLE);
      assert.equal(await asking(), false, "typing takes the question away");
      await tap(editor, "Cancel");
      assert.equal(await isOpen(), false, "a title typed back to the saved one closes at once");
      assert.equal(await kept(SAVED), null, "with nothing kept");
      await clean();
    });

    await check(CASES[4], async () => {
      await openAdd();
      await escape();
      assert.equal(await isOpen(), false, "Escape on an empty new song closes it");
      await openAdd();
      await fill("Title", "Kitchen Radio Shuffle");
      await escape();
      assert.ok(await asking(), "Escape on a typed new song asks");
      assert.deepEqual(await buttonsIn(ask), ["Keep draft", "Discard"], "Keep draft or Discard, as before");
      assert.equal(await s.evaluate<boolean>(`document.activeElement?.textContent.trim() === "Keep draft"`), true, "with Keep draft focused");
      await escape();
      assert.equal(await asking(), false, "a second Escape takes the question back");
      await tap(editor, "Cancel");
      assert.deepEqual(await buttonsIn(ask), ["Keep draft", "Discard"], "Cancel asks the same");
      await tap(ask, "Discard");
      assert.equal(await isOpen(), false, "Discard closes the New song editor");
      assert.equal(
        await s.evaluate<string | null>(`localStorage.getItem(${js(`leadSheetsEditDraft.new/song.${ACCOUNT.userId}`)})`),
        null,
        "and keeps no draft",
      );
    });

    await check(CASES[5], async () => {
      if (SHOTS) mkdirSync(SHOTS, { recursive: true });
      const problems: string[] = [];
      try {
        for (const motion of ["no-preference", "reduce"]) {
          await s.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion }] });
          for (const width of [360, 390, 768, 1024, 1280]) {
            for (const theme of ["day", "stage"]) {
              if (motion === "reduce" && width !== 360) continue;
              await phone(width, width >= 1024 ? 800 : HEIGHT);
              await s.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
              await openEdit(SAVED);
              await fill("Title", CHANGED);
              await tap(editor, "Cancel");
              await settle(300);
              const at = `${width} px ${theme}${motion === "reduce" ? " reduced motion" : ""}`;
              if (!(await asking())) {
                problems.push(`${at}: no question`);
                await clean();
                continue;
              }
              const seen = await s.evaluate<{
                left: number;
                right: number;
                top: number;
                bottom: number;
                inner: number;
                innerH: number;
                scroll: number;
                moving: string;
                buttons: { text: string; height: number; lineHeight: number; top: number; atTop: boolean; bg: string; color: string }[];
                accent: string;
                onAccent: string;
              }>(`(() => {
                const el = ${ask};
                const box = el.getBoundingClientRect();
                const probe = document.createElement("span");
                probe.style.background = "var(--accent)";
                probe.style.color = "var(--on-accent)";
                document.body.append(probe);
                const accent = getComputedStyle(probe).backgroundColor;
                const onAccent = getComputedStyle(probe).color;
                probe.remove();
                const style = getComputedStyle(el);
                return {
                  left: box.left, right: box.right, top: box.top, bottom: box.bottom, inner: innerWidth, innerH: innerHeight, scroll: document.documentElement.scrollWidth,
                  moving: style.animationName !== "none" ? "animation " + style.animationName : "",
                  buttons: [...el.querySelectorAll("button")].map((b) => {
                    const r = b.getBoundingClientRect();
                    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                    const range = document.createRange();
                    range.selectNodeContents(b);
                    return {
                      text: b.textContent.trim(), height: r.height, lineHeight: range.getClientRects().length, top: r.top, atTop: hit === b || b.contains(hit),
                      bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color,
                    };
                  }),
                  accent, onAccent,
                };
              })()`);
              if (seen.left < 0 || seen.right > seen.inner + 0.5)
                problems.push(`${at}: the question runs off the side (${seen.left}..${seen.right} of ${seen.inner})`);
              if (seen.top < 0 || seen.bottom > seen.innerH + 0.5)
                problems.push(`${at}: the question is off the screen (${seen.top}..${seen.bottom} of ${seen.innerH})`);
              if (seen.scroll > seen.inner) problems.push(`${at}: the page scrolls sideways (${seen.scroll} > ${seen.inner})`);
              if (motion === "reduce" && seen.moving) problems.push(`${at}: the question moves (${seen.moving})`);
              const texts = seen.buttons.map((button) => button.text);
              if (js(texts) !== js(["Keep editing", "Discard changes"])) problems.push(`${at}: the buttons are ${js(texts)}`);
              if (new Set(seen.buttons.map((button) => Math.round(button.top))).size > 1) problems.push(`${at}: the buttons are not on one line`);
              for (const button of seen.buttons) {
                if (button.height < 44) problems.push(`${at}: ${button.text} is ${button.height} px tall`);
                if (button.lineHeight > 1) problems.push(`${at}: ${button.text} wraps onto ${button.lineHeight} lines`);
                if (!button.atTop) problems.push(`${at}: ${button.text} is covered at its center`);
              }
              const keep = seen.buttons.find((button) => button.text === "Keep editing");
              if (!keep || keep.bg !== seen.accent || keep.color !== seen.onAccent)
                problems.push(`${at}: Keep editing is not in the accent colours (${js(keep)} vs ${seen.accent}/${seen.onAccent})`);
              if (SHOTS) await app.shot(join(SHOTS, `ask-${width}-${theme}${motion === "reduce" ? "-reduced" : ""}.png`));
              await tap(ask, "Discard changes");
              await until(`!${editor}`, "the editor to close");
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
  console.log(`check:existing-song-cancel: ${failed} failed`);
  process.exit(1);
}
console.log("check:existing-song-cancel passed");
