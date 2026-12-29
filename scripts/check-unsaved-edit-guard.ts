import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { appPage, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * Unsaved chart and title edits in the song editor (DataMuse battery + chaos, Nov 29 2026: B4, B5, and A9 as the
 * same loss). A reload, or leaving the song, while Edit holds an unsaved change keeps the change on this phone for
 * this account, and the song page says so: a status line that says the player hasn't saved, with Keep editing and
 * Discard changes. Two tabs on one song cannot overwrite each other with no word: a Save over a song that was saved
 * after this editor opened says the song changed and keeps the other save until the player taps Replace with mine,
 * and a tab whose stored unsaved change belongs to another tab says the song is open in another tab and leaves it.
 *
 * Real headless Chrome (`CHROME`) against the built app and a stub `/api/me`, at 360 px (and 390 px for the fit).
 * The second tab is a real second window of the same browser, opened by the first, so both share one localStorage.
 * What is stored is read straight from localStorage and decoded here, not through the app. Every chart and title
 * here is made up for this check.
 *
 * Cases 1, 2, 4, 5, 6 and 13 (one tab: the reload restore, leave and return, no false warn, signed out, empty chart
 * with Cancel and Discard, Delete) run in check:headless-edit as HE1, HE2, HE4, HE5, HE6 and HE13, at 360 and 390 px.
 * docs/check-trim-ledger.md maps each of their old asserts to its line there.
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
  "3a. B5: tabs A and B open Edit on one song; A saves, then B saves another change: B says the song changed, A's save stays until B taps Replace with mine",
  "3b. B5: tabs A and B both change one song: B's change does not replace A's kept change (B says the song is open in another tab), and a reload of A brings back A's",
  "7. the note fits at 360 px and 390 px: on screen, no sideways scroll, each button at least 44 px tall",
  "8. no page errors in tab A (tab B's own are checked at the end of 3a and 3b)",
  "9. the Edit sheet loads apart from the main script, so the main script keeps its size (check:song-import perf 1), and with no signal Edit still opens on the kept change",
  "10. when the Edit sheet's script cannot load, Edit says so and Close leaves, and the next Edit once it can load opens the editor",
  "11. tab B is on the song page while tab A's Edit holds an unsaved change, and B taps Discard changes: tab A keeps its change again with no keystroke, tab B's note comes back with no reload of B, and a reload of A still offers it",
  "12. tab B takes tab A's kept change over (Keep editing, then types): A says the song is open in another tab with no keystroke and leaving A asks first; B cancels, A's change is kept again, and A's reload asks nothing and offers it",
  "14. a full phone: the editor says it couldn't keep a copy, nothing is stored, and a reload asks first; with room again the next keystroke keeps the change, and a reload asks nothing and offers it",
  "15. the account changes while Edit is open (to another account, and to signed out): the editor says it couldn't keep a copy, leaving asks first, and the change is never stored for the new account or the signed-out player",
  "16. Edit opened before the phone can name its account: the editor says it couldn't keep a copy and leaving asks first; once the account is named the change is kept for it and leaving asks nothing",
  "18. tab B stays on the song page while tab A edits: with no reload of B, its note leaves when A cancels, comes when A's next change is kept, and leaves when A saves",
  "19. P2-1: the note is on screen and Scroll is on, at 360, 390, 768 and 1280 px: the speed chip opens, then Scroll slower, the speed readout, Scroll faster, Keep editing and Discard changes are each the top element at their center, and a real tap on Scroll slower and on the readout changes the speed and keeps the unsaved change",
];
const CODEC_CASE =
  "17. the stored text of an unsaved change: 2,200 seeded made-up texts (whole ones with odd letters and extra fields, and the same cut short, with a field gone or of the wrong type, a bad keyMode, one letter changed, and noise) never make the reader throw, and it answers nothing kept or a whole change";

/** The account the Worker's `/api/me` sends (`worker/directory-account.ts` `accountView`), so every screen reads it as it would a real one. */
const ACCOUNT = { userId: "u-unsaved-edit", handle: "robinkeys", displayName: "Robin Keys", ways: [] };
/** Another account on this phone, in the same shape. */
const OTHER = { userId: "u-other-player", handle: "samstrings", displayName: "Sam Strings", ways: [] };
const TITLE = "Lantern Road";
const ARTIST = "The Made Up Band";
const OLD_LINE = "Lantern light is flickering on the water";
const CHART = ["VERSE 1", "G               C", "Paper boats are drifting down the river", "D               G", OLD_LINE, "", "CHORUS", "C        G", "Hold the line, hold the line"].join("\n");

let signedIn = true;
/** The account `/api/me` names while signed in. */
let named = ACCOUNT;
/** While this is a list, each `/api/me` answer waits in it, so a case chooses what the phone learns once Edit is open. */
let held: Array<() => void> | null = null;
const api = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const me = path === "/api/me";
  const answer = () => {
    response.writeHead(me ? (signedIn ? 200 : 401) : 404, { "content-type": "application/json" });
    response.end(js(me ? (signedIn ? { account: named } : { error: "signed-out" }) : { error: "not-found" }));
  };
  if (me && held) held.push(answer);
  else answer();
});
/** Sends the `/api/me` answers that waited, as the stub stands now, and holds no more. */
function release() {
  const waiting = held ?? [];
  held = null;
  for (const answer of waiting) answer();
}
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const apiAddress = api.address();
const apiBase = `http://127.0.0.1:${typeof apiAddress === "object" && apiAddress ? apiAddress.port : 0}`;

type Line = { chords?: string; lyrics?: string };
type Stored = { id: number; title: string; body: { heading: string; lines: Line[] }[] };
const codec = await build({ entryPoints: [join(root, "src/chordpro.ts")], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
const { chordProToSong } = (await import(`data:text/javascript;base64,${Buffer.from(codec.outputFiles[0].text).toString("base64")}`)) as {
  chordProToSong(text: string): Omit<Stored, "id">;
};

let site: Site | null = null;
try {
  site = await openSite(root, "check-unsaved-edit-guard", () => apiBase);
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
    const HEIGHT = 780;
    const phone = async (width: number) => {
      await s.send("Emulation.setDeviceMetricsOverride", { width, height: HEIGHT, deviceScaleFactor: 2, mobile: true });
      await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    };
    /** `w` is the window an expression runs in: this tab's, or tab B's. */
    const A = "window";
    const B = "window.__tabB";
    const until = (expression: string, what: string, ms = 10000) => app.until(expression, what, ms);
    const editor = (w: string) => `${w}.document.querySelector(".song-editor[role=dialog]")`;
    const field = (w: string, label: string) => `[...(${editor(w)}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === ${js(label)})?.control`;
    const fill = async (w: string, label: string, value: string) => {
      const done = await s.evaluate<boolean>(`(() => {
        const el = ${field(w, label)};
        if (!el) return false;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${js(value)});
        el.dispatchEvent(new ${w}.Event("input", { bubbles: true }));
        return true;
      })()`);
      assert.ok(done, `a ${label} field in the editor`);
      await settle(200);
    };
    const value = (w: string, label: string) => s.evaluate<string>(`${field(w, label)}?.value ?? ""`);
    const tap = async (w: string, scope: string, text: string) => {
      const tapped = await s.evaluate<boolean>(
        `(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled); el?.click(); return !!el; })()`,
      );
      assert.ok(tapped, `a ${text} button to tap${w === B ? " in tab B" : ""}`);
      await settle(200);
    };
    /** The song page's word that an unsaved change is kept: a status line, outside the editor, that says it isn't saved. */
    const note = (w: string) => `[...${w}.document.querySelectorAll("[role=status]")].find((el) => !el.closest(".song-editor") && /haven.t saved/i.test(el.textContent))`;
    const hasNote = (w: string) => s.evaluate<boolean>(`!!(${note(w)})`);
    const editorText = (w: string) => s.evaluate<string>(`${editor(w)}?.textContent ?? ""`);
    const alertText = (w: string) => s.evaluate<string>(`[...(${editor(w)}?.querySelectorAll("[role=alert]") ?? [])].map((el) => el.textContent).join(" ")`);
    const stored = async (): Promise<Stored[]> => {
      const raw = await s.evaluate<Array<Record<string, unknown>>>(`JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}").songs ?? []`);
      return raw.map((entry) => (typeof entry.chordpro === "string" ? { ...chordProToSong(entry.chordpro), id: entry.id as number } : (entry as unknown as Stored)));
    };
    const song = async (id: number) => {
      const found = (await stored()).find((each) => each.id === id);
      assert.ok(found, `song ${id} is stored`);
      return { title: found.title, lyrics: found.body.flatMap((section) => section.lines.map((line) => line.lyrics ?? "")) };
    };
    const songPage = (w: string, id: number) => `${w}.location.hash === ${js(`#/song/${id}`)} && !!${w}.document.querySelector(".sheet .sheet-name")`;
    const openSong = async (id: number) => {
      await s.evaluate(`location.hash = ${js(`#/song/${id}`)}`);
      await until(songPage(A, id), `song ${id} on screen`);
    };
    const openEdit = async (w: string) => {
      await s.evaluate(`${w}.document.querySelector('.shell-header [aria-label="More"]').click()`);
      await until(`!!${w}.document.querySelector("[role=menu]")`, "the More menu");
      await tap(w, `${w}.document.querySelector("[role=menu]")`, "Edit");
      await until(`!!${editor(w)}`, "the editor");
    };
    const reload = async (id: number) => {
      await s.send("Page.reload");
      await until(songPage(A, id), `song ${id} after a reload`, 15000);
      await settle(300);
    };
    const cancel = async (w: string) => {
      if (await s.evaluate<boolean>(`!!${editor(w)}`)) await tap(w, editor(w), "Cancel");
      // Cancel on a changed saved song asks first (existing-song-cancel-ask); this helper throws the change away.
      if (await s.evaluate<boolean>(`!!${editor(w)}?.querySelector(".song-editor-ask")`))
        await tap(w, `${editor(w)}.querySelector(".song-editor-ask")`, "Discard changes");
      await until(`!${editor(w)}`, "the editor to close");
    };

    await phone(360);
    await s.send("Page.navigate", { url: `${s.origin}/#/songs` });
    await app.library();
    await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);
    await s.send("Page.reload");
    await app.library();
    await until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ Add a song")`, "+ Add a song, signed in", 15000);

    // The song every case edits, written the way a player writes one.
    await app.click("+ Add a song");
    await until(`!!${editor(A)}`, "the New song editor");
    await fill(A, "Title", TITLE);
    await fill(A, "Artist", ARTIST);
    await fill(A, "Chart", CHART);
    await tap(A, editor(A), "Save");
    await until(`/^#\\/song\\/\\d+/.test(location.hash) && !${editor(A)}`, "the new song's page");
    const id = Number(await s.evaluate<string>(`location.hash.match(/^#\\/song\\/(\\d+)/)[1]`));
    const saved = await song(id);
    assert.equal(saved.title, TITLE, "the song is stored");
    const songCount = (await stored()).length;

    const openB = async () => {
      await s.send("Runtime.evaluate", { expression: `window.__tabB = window.open(${js(`${s.origin}/#/song/${id}`)}, "tabB"); true`, userGesture: true });
      await until(`!!${B} && !!${B}.document && ${songPage(B, id)}`, "tab B on the song", 15000);
      // Tab B's own page keeps its errors, so they outlive a reload of tab A.
      await s.evaluate(
        `window.__tabB.eval('window.__errors = []; addEventListener("error", (e) => __errors.push(String(e.message))); addEventListener("unhandledrejection", (e) => __errors.push(String(e.reason))); true')`,
      );
      await settle(300);
    };
    const errorsB = () => s.evaluate<string[]>(`window.__tabB.__errors`);
    const closeB = async () => {
      await s.evaluate(`window.__tabB && window.__tabB.close(); window.__tabB = null; true`);
      await settle(300);
    };

    await check(CASES[0], async () => {
      await openSong(id);
      const before = await song(id);
      await openB();
      try {
        await openEdit(A);
        await openEdit(B);
        await fill(A, "Chart", (await value(A, "Chart")).replace("Paper boats are drifting down the river", "Paper boats from tab A go drifting down"));
        await tap(A, editor(A), "Save");
        await until(`!${editor(A)}`, "tab A's editor to close on Save");
        assert.ok((await song(id)).lyrics.includes("Paper boats from tab A go drifting down"), "tab A's Save is stored");
        await fill(B, "Chart", (await value(B, "Chart")).replace("Hold the line, hold the line", "Tab B holds the line"));
        await tap(B, editor(B), "Save");
        const kept = await song(id);
        assert.ok(kept.lyrics.includes("Paper boats from tab A go drifting down") && !kept.lyrics.includes("Tab B holds the line"), "tab B's Save does not overwrite tab A's save with no word (on the head the last Save wins)");
        assert.ok(await s.evaluate<boolean>(`!!${editor(B)}`), "tab B's editor stays open with its change");
        assert.match(await alertText(B), /changed/i, "tab B says the song changed");
        assert.ok((await value(B, "Chart")).includes("Tab B holds the line"), "tab B still holds its own change");
        await tap(B, editor(B), "Replace with mine");
        await until(`!${editor(B)}`, "tab B's editor to close once the player says replace");
        const replaced = await song(id);
        assert.ok(replaced.lyrics.includes("Tab B holds the line") && !replaced.lyrics.includes("Paper boats from tab A go drifting down"), "after Replace with mine, tab B's chart is stored");
        assert.equal(replaced.title, before.title, "with the title it had");
        assert.equal((await stored()).length, songCount, "and no second song");
        assert.deepEqual(await errorsB(), [], "no page errors in tab B");
      } finally {
        await closeB();
      }
    });

    await check(CASES[1], async () => {
      await openSong(id);
      const before = await song(id);
      await openB();
      try {
        await openEdit(A);
        await openEdit(B);
        await fill(A, "Title", "Lantern Road (tab A)");
        await fill(B, "Title", "Lantern Road (tab B)");
        assert.match(await editorText(B), /another tab/i, "tab B says the song is open in another tab");
        await reload(id);
        assert.ok(await hasNote(A), "tab A's change is still kept after tab B typed (on the head a reload keeps nothing)");
        await tap(A, note(A), "Keep editing");
        await until(`!!${editor(A)}`, "tab A's editor from Keep editing");
        assert.equal(await value(A, "Title"), "Lantern Road (tab A)", "tab A gets back its own change, not tab B's");
        assert.deepEqual(await song(id), before, "neither tab stored anything");
        await cancel(A);
        // The reload dropped tab A's handle on tab B; the named window is still open.
        await s.send("Runtime.evaluate", { expression: `window.__tabB = window.open("", "tabB"); true`, userGesture: true });
        await until(`!!${editor(B)}`, "tab B's editor, still open");
        await cancel(B);
        assert.deepEqual(await errorsB(), [], "no page errors in tab B");
      } finally {
        await closeB();
      }
    });

    await check(CASES[2], async () => {
      await openSong(id);
      await openEdit(A);
      await fill(A, "Title", "Lantern Road, a title long enough to wrap on a small phone screen");
      await reload(id);
      for (const width of [360, 390]) {
        await phone(width);
        const box = await s.evaluate<{ left: number; right: number; top: number; bottom: number; page: number; inner: number; buttons: number[] } | null>(`(() => {
          const el = ${note(A)};
          if (!el || !el.getClientRects().length) return null;
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, page: document.documentElement.scrollWidth, inner: innerWidth, buttons: [...el.querySelectorAll("button")].map((b) => b.getBoundingClientRect().height) };
        })()`);
        assert.ok(box, `the note is on screen at ${width} px`);
        assert.ok(box.left >= -0.5 && box.right <= box.inner + 0.5 && box.top >= -0.5 && box.bottom <= HEIGHT + 0.5, `the note fits at ${width} px (${box.left}..${box.right}, ${box.top}..${box.bottom})`);
        assert.ok(box.page <= box.inner + 0.5, `no sideways scroll at ${width} px (${box.page})`);
        assert.equal(box.buttons.length, 2, "Keep editing and Discard changes");
        for (const height of box.buttons) assert.ok(height >= 44, `each button is at least 44 px tall at ${width} px (${height})`);
      }
      await phone(360);
      await tap(A, note(A), "Discard changes");
    });

    await check(CASES[3], async () => {
      assert.deepEqual(await app.errors(), [], "no page errors in tab A");
    });

    // After the page errors check: it reloads the page with no signal.
    await check(CASES[4], async () => {
      const main = await s.evaluate<{ src: string; text: string }>(`(async () => {
        const src = document.querySelector('script[type=module][src*="/assets/index-"]')?.src ?? "";
        return { src, text: src ? await (await fetch(src, { cache: "no-store" })).text() : "" };
      })()`);
      assert.ok(main.src && main.text.length > 0, "the page names one main script");
      for (const words of ["Replace with mine", "BPM must be a whole number the metronome can play"]) {
        assert.equal(main.text.includes(words), false, `the main script ${main.src.split("/").pop()} holds the Edit sheet's words "${words}"`);
      }

      await openSong(id);
      await openEdit(A);
      await fill(A, "Title", "Lantern Road with No Signal");
      await until(`!!navigator.serviceWorker?.controller`, "the service worker in control", 15000);
      await s.send("Network.enable");
      await s.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      try {
        const probe = () => s.evaluate<string>(`fetch("/api/no-such-route-" + Math.random(), { cache: "no-store" }).then((r) => "answered " + r.status, () => "no network")`);
        assert.equal(await probe(), "no network", "the phone has no signal");
        await reload(id);
        assert.equal(await probe(), "no network", "still no signal after the reload");
        assert.ok(await hasNote(A), "with no signal the song page says the change isn't saved");
        await tap(A, note(A), "Keep editing");
        await until(`!!${editor(A)}`, "the editor with no signal, opened from Keep editing");
        assert.equal(await value(A, "Title"), "Lantern Road with No Signal", "Keep editing brings back the unsaved title with no signal");
        assert.equal(await s.evaluate<boolean>(`!!document.querySelector("[role=alertdialog]")`), false, "no couldn't-load sheet");
        await cancel(A);
        assert.equal(await hasNote(A), false, "Cancel throws the change away with no signal");
        await openEdit(A);
        assert.equal(await value(A, "Title"), (await song(id)).title, "More > Edit opens with no signal, on the saved title");
        await cancel(A);
      } finally {
        await s.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
        await s.send("Network.disable");
      }
    });

    await check(CASES[5], async () => {
      await openSong(id);
      await s.send("Network.enable");
      await s.send("Network.setBypassServiceWorker", { bypass: true });
      await s.send("Network.setBlockedURLs", { urls: ["*/assets/song-editor-*"] });
      try {
        await reload(id);
        await s.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
        await until(`!!document.querySelector("[role=menu]")`, "the More menu");
        await tap(A, `document.querySelector("[role=menu]")`, "Edit");
        await until(`/couldn.t load/i.test(document.querySelector("[role=alertdialog]")?.textContent ?? "")`, "the song editor's couldn't-load words");
        assert.equal(await s.evaluate<boolean>(`!!${editor(A)}`), false, "no editor while its script cannot load");
        await tap(A, `document.querySelector("[role=alertdialog]")`, "Close");
        await until(`!document.querySelector("[role=alertdialog]")`, "Close leaves the couldn't-load sheet");
        await s.send("Network.setBlockedURLs", { urls: [] });
        await openEdit(A);
        assert.equal(await value(A, "Title"), (await song(id)).title, "the next Edit opens the editor on the saved song");
        await cancel(A);
      } finally {
        await s.send("Network.setBlockedURLs", { urls: [] });
        await s.send("Network.setBypassServiceWorker", { bypass: false });
        await s.send("Network.disable");
      }
    });

    /** Where an owner's unsaved change to a song is stored. `owner` null is the signed-out player. */
    const keptKey = (songId: number, owner: string | null) => `leadSheetsEditDraft.${songId}${owner === null ? "" : `.${owner}`}`;
    const keptRaw = (songId: number, owner: string | null) => s.evaluate<string | null>(`localStorage.getItem(${js(keptKey(songId, owner))})`);
    /** The title in that stored change, or null when none is stored. */
    const keptTitle = async (songId: number, owner: string | null) => {
      const raw = await keptRaw(songId, owner);
      return raw === null ? null : (JSON.parse(raw) as { form: { title: string } }).form.title;
    };
    /** Every key that holds an unsaved change to the song, whoever's it is. */
    const keptKeys = (songId: number) =>
      s.evaluate<string[]>(`Object.keys(localStorage).filter((key) => key === ${js(keptKey(songId, null))} || key.startsWith(${js(`${keptKey(songId, null)}.`)})).sort()`);
    const says = (w: string, words: RegExp) => `${words}.test(${editor(w)}?.textContent ?? "")`;
    const COULD_NOT_KEEP = /couldn.t keep a copy/i;
    const mark = (value: string) => s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(value)})`);
    /** The browser asks before leaving only a page the player has touched. */
    const touch = () => s.send("Runtime.evaluate", { expression: "true", userGesture: true });
    /** Whether leaving tab A now would ask first: a `beforeunload` fired at the page comes back cancelled. */
    const asksToStay = () => s.evaluate<boolean>(`!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`);
    /**
     * A real reload of tab A by a player who has touched the page. True when the browser asked "Leave site?" first,
     * answered here with Stay, so the page is still the one it was. False when it asked nothing and reloaded.
     */
    const reloadAsks = async () => {
      await touch();
      s.send("Page.reload").catch(() => undefined);
      for (const end = Date.now() + 10000; Date.now() < end; await settle(100)) {
        if (await s.send("Page.handleJavaScriptDialog", { accept: false }).then(() => true, () => false)) return true;
      }
      return false;
    };
    /** Tab A's handle on tab B after a reload of A dropped it; the named window is still open. */
    const findB = () => s.send("Runtime.evaluate", { expression: `window.__tabB = window.open("", "tabB"); true`, userGesture: true });
    /**
     * Takes the beforeunload listeners off tab A's page, so it asks nothing when it is left. The cases whose editor can
     * say its change is not kept end with it: one that failed while leaving still asked would leave the next case's
     * reload waiting on "Leave site?" for ever. `getEventListeners` is DevTools' own, hence `includeCommandLineAPI`.
     */
    const stopAsking = () =>
      s.send("Runtime.evaluate", {
        expression: `for (const { listener, useCapture } of getEventListeners(window).beforeunload ?? []) removeEventListener("beforeunload", listener, useCapture); true`,
        includeCommandLineAPI: true,
      });

    await check(CASES[6], async () => {
      const mine = "Lantern Road (tab A, still open)";
      await openSong(id);
      await reload(id);
      await openEdit(A);
      await fill(A, "Title", mine);
      // Tab A's page notes each key another tab removes, so the case can tell tab B's Discard changes took the kept change away.
      await s.evaluate(`window.__removedElsewhere = []; addEventListener("storage", (event) => { if (event.newValue === null) window.__removedElsewhere.push(event.key); }); true`);
      await openB();
      try {
        assert.ok(await hasNote(B), "tab B's song page says there is an unsaved change, the one tab A is typing");
        await tap(B, note(B), "Discard changes");
        await until(`window.__removedElsewhere.includes(${js(keptKey(id, ACCOUNT.userId))})`, "tab A's page to hear that tab B took the kept change away");
        assert.equal(await value(A, "Title"), mine, "tab A's editor still shows its change");
        await until(`localStorage.getItem(${js(keptKey(id, ACCOUNT.userId))}) !== null`, "tab A to keep its change again after tab B's Discard changes (before this fix it stays gone, and a reload of A loses it with no word)");
        assert.equal(await keptTitle(id, ACCOUNT.userId), mine, "what is kept again is tab A's change");
        await until(`!!(${note(B)})`, "tab B's note to come back with no reload of B, since tab A's Edit still holds the change (before this fix B shows no note until it reloads)");
        assert.equal(await asksToStay(), false, "kept again, so leaving tab A asks nothing");
        assert.deepEqual(await app.errors(), [], "no page errors in tab A before its reload");
        await touch();
        await reload(id);
        assert.ok(await hasNote(A), "after a reload, tab A's song page still offers the change");
        await tap(A, note(A), "Keep editing");
        await until(`!!${editor(A)}`, "tab A's editor from Keep editing");
        assert.equal(await value(A, "Title"), mine, "Keep editing brings back tab A's change");
        await cancel(A);
        assert.deepEqual(await keptKeys(id), [], "Cancel leaves nothing kept");
        await findB();
        assert.deepEqual(await errorsB(), [], "no page errors in tab B");
        assert.deepEqual(await app.errors(), [], "no page errors in tab A");
      } finally {
        await stopAsking();
        await closeB();
      }
    });

    await check(CASES[7], async () => {
      const mine = "Lantern Road (tab A's own)";
      const theirs = "Lantern Road (tab B took it over)";
      await openSong(id);
      await reload(id);
      await openEdit(A);
      await fill(A, "Title", mine);
      await openB();
      try {
        await tap(B, note(B), "Keep editing");
        await until(`!!${editor(B)}`, "tab B's editor from Keep editing");
        await fill(B, "Title", theirs);
        assert.equal(await keptTitle(id, ACCOUNT.userId), theirs, "what is kept is now tab B's change");
        await until(says(A, /another tab/i), "tab A's word that the song is open in another tab, with no keystroke in A (before this fix A says nothing, and a reload of A loses its change with no word)");
        assert.equal(await asksToStay(), true, "a beforeunload fired at tab A comes back cancelled");
        assert.equal(await reloadAsks(), true, "a real reload of tab A asks first");
        assert.equal(await value(A, "Title"), mine, "Stay keeps tab A's editor and its change");
        assert.equal(await keptTitle(id, ACCOUNT.userId), theirs, "and tab A has not written over tab B's kept change");
        await cancel(B);
        await until(`!!${editor(A)} && !${says(A, /another tab/i)}`, "tab A's another-tab line to leave once tab B cancels");
        assert.equal(await keptTitle(id, ACCOUNT.userId), mine, "tab A's change is kept again");
        assert.equal(await asksToStay(), false, "and leaving tab A asks nothing");
        assert.deepEqual(await app.errors(), [], "no page errors in tab A before its reload");
        await touch();
        await reload(id);
        assert.ok(await hasNote(A), "after a reload, tab A's song page offers the change");
        await tap(A, note(A), "Keep editing");
        await until(`!!${editor(A)}`, "tab A's editor from Keep editing");
        assert.equal(await value(A, "Title"), mine, "Keep editing brings back tab A's change, not tab B's");
        await cancel(A);
        assert.deepEqual(await keptKeys(id), [], "Cancel leaves nothing kept");
        await findB();
        assert.deepEqual(await errorsB(), [], "no page errors in tab B");
        assert.deepEqual(await app.errors(), [], "no page errors in tab A");
      } finally {
        await stopAsking();
        await closeB();
      }
    });

    await check(CASES[8], async () => {
      const FULL = "checkUnsavedEditGuardFull";
      await openSong(id);
      await reload(id);
      await openEdit(A);
      try {
        // The phone's storage fills to the last letter, so no copy fits.
        const filled = await s.evaluate<number>(`(() => {
          let filler = "";
          for (let size = 1 << 23; size >= 1; size >>= 1) {
            try {
              localStorage.setItem(${js(FULL)}, filler + "x".repeat(size));
              filler += "x".repeat(size);
            } catch {}
          }
          return filler.length;
        })()`);
        assert.ok(filled > 0, "the phone's storage is full");
        await fill(A, "Title", "Lantern Road on a Full Phone");
        assert.match(await editorText(A), COULD_NOT_KEEP, "on a full phone the editor says it couldn't keep a copy");
        assert.deepEqual(await keptKeys(id), [], "and nothing is stored");
        assert.equal(await asksToStay(), true, "a beforeunload fired at the page comes back cancelled");
        assert.equal(await reloadAsks(), true, "a real reload asks first");
        assert.equal(await value(A, "Title"), "Lantern Road on a Full Phone", "Stay keeps the editor and the change");
        // Room again: the next keystroke keeps the change.
        await s.evaluate(`localStorage.removeItem(${js(FULL)})`);
        await fill(A, "Title", "Lantern Road with Room Again");
        assert.doesNotMatch(await editorText(A), COULD_NOT_KEEP, "with room again the couldn't-keep line is gone");
        assert.equal(await keptTitle(id, ACCOUNT.userId), "Lantern Road with Room Again", "and the change is kept");
        assert.equal(await asksToStay(), false, "so leaving asks nothing");
        assert.deepEqual(await app.errors(), [], "no page errors before the reload");
        await touch();
        await reload(id);
        assert.ok(await hasNote(A), "the reload goes through and the song page offers the change");
        await tap(A, note(A), "Discard changes");
        assert.deepEqual(await keptKeys(id), [], "Discard changes leaves nothing kept");
      } finally {
        await stopAsking();
        await s.evaluate(`localStorage.removeItem(${js(FULL)})`);
      }
    });

    await check(CASES[9], async () => {
      await openSong(id);
      try {
        for (const next of [OTHER, null]) {
          const mine = `Lantern Road (Robin's, before ${next ? "another account" : "the sign-out"})`;
          // The phone remembers Robin and has not yet heard from the server who is signed in.
          signedIn = true;
          named = ACCOUNT;
          await mark(ACCOUNT.userId);
          held = [];
          await reload(id);
          await openEdit(A);
          await fill(A, "Title", mine);
          assert.equal(await keptTitle(id, ACCOUNT.userId), mine, "the change is kept for the account this phone remembers");
          const before = await keptRaw(id, ACCOUNT.userId);
          // The server answers: another account, or nobody.
          signedIn = next !== null;
          named = next ?? ACCOUNT;
          release();
          await until(next ? says(A, COULD_NOT_KEEP) : `localStorage.getItem("leadSheetsSessionEnded") !== null`, next ? "the editor's word that it couldn't keep a copy once another account is signed in" : "the launch 401 to end the session");
          await fill(A, "Title", `${mine}, and more`);
          if (next) assert.match(await editorText(A), COULD_NOT_KEEP, "it still says so after more typing");
          else assert.doesNotMatch(await editorText(A), COULD_NOT_KEEP, "after the session ends the editor still keeps the change, so it never says it couldn't keep a copy");
          assert.deepEqual(await keptKeys(id), [keptKey(id, ACCOUNT.userId)], next ? "nothing is stored for the new account" : "after a launch 401 the change is kept under the remembered account's key only");
          if (next) assert.equal(await keptRaw(id, ACCOUNT.userId), before, "and the first account's kept change is as it was");
          else assert.equal(await keptTitle(id, ACCOUNT.userId), `${mine}, and more`, "and it holds the change typed after the 401");
          assert.equal(await asksToStay(), next !== null, next ? "leaving asks first" : "the change is kept, so leaving asks nothing");
          assert.deepEqual(await app.errors(), [], "no page errors");
          await cancel(A);
        }
      } finally {
        release();
        signedIn = true;
        named = ACCOUNT;
        await stopAsking();
        await mark(ACCOUNT.userId);
      }
      await reload(id);
      if (await hasNote(A)) await tap(A, note(A), "Discard changes");
    });

    await check(CASES[10], async () => {
      const mine = "Lantern Road (before the phone knows who)";
      await openSong(id);
      try {
        // An older build's mark: signed in, to an account this phone cannot name until the server answers.
        signedIn = true;
        named = ACCOUNT;
        await mark("1");
        held = [];
        await reload(id);
        await openEdit(A);
        await fill(A, "Title", mine);
        assert.match(await editorText(A), COULD_NOT_KEEP, "with no account named yet the editor says it couldn't keep a copy");
        assert.deepEqual(await keptKeys(id), [], "and nothing is stored under any owner");
        assert.equal(await asksToStay(), true, "leaving asks first");
        release();
        await until(`!!${editor(A)} && !${says(A, COULD_NOT_KEEP)}`, "the couldn't-keep line to leave once the account is named");
        assert.equal(await keptTitle(id, ACCOUNT.userId), mine, "the change is kept for the account");
        assert.deepEqual(await keptKeys(id), [keptKey(id, ACCOUNT.userId)], "and for nobody else");
        assert.equal(await asksToStay(), false, "so leaving asks nothing");
        await cancel(A);
        assert.deepEqual(await keptKeys(id), [], "Cancel leaves nothing kept");
        assert.deepEqual(await app.errors(), [], "no page errors");
      } finally {
        release();
        await stopAsking();
        await mark(ACCOUNT.userId);
      }
    });

    await check(CASES[11], async () => {
      const mine = "Lantern Road (typed while tab B looks on)";
      await openSong(id);
      await reload(id);
      await openEdit(A);
      await fill(A, "Title", mine);
      await openB();
      try {
        // Tab B's page carries a mark a reload would lose, so the case can tell B read the change with no reload.
        await s.evaluate(`${B}.__sameLoad = true`);
        const sameLoad = () => s.evaluate<boolean>(`${B}.__sameLoad === true`);
        assert.ok(await hasNote(B), "tab B's song page says there is an unsaved change, the one tab A is typing");
        await cancel(A);
        assert.deepEqual(await keptKeys(id), [], "tab A's Cancel leaves nothing kept");
        await until(`!(${note(B)})`, "tab B's note to leave once tab A cancels (before this fix it stays until B reloads, and its Keep editing opens the saved song)");
        assert.ok(await sameLoad(), "with no reload of tab B");
        await openEdit(A);
        await fill(A, "Title", mine);
        assert.equal(await keptTitle(id, ACCOUNT.userId), mine, "tab A's next change is kept");
        await until(`!!(${note(B)})`, "tab B's note to come once tab A's next change is kept (before this fix B shows no note until it reloads)");
        assert.ok(await sameLoad(), "with no reload of tab B");
        await tap(A, editor(A), "Save");
        await until(`!${editor(A)}`, "tab A's editor to close on Save");
        assert.equal((await song(id)).title, mine, "tab A's Save is stored");
        assert.deepEqual(await keptKeys(id), [], "and leaves nothing kept");
        await until(`!(${note(B)})`, "tab B's note to leave once tab A saves");
        assert.ok(await sameLoad(), "with no reload of tab B");
        assert.deepEqual(await errorsB(), [], "no page errors in tab B");
        assert.deepEqual(await app.errors(), [], "no page errors in tab A");
      } finally {
        await closeB();
      }
    });

    await check(CASES[12], async () => {
      const mine = "Lantern Road (kept while it scrolls)";
      const scrollOn = `!!document.querySelector(".scroll-speed")`;
      const pill = `document.querySelector(".scroll-pill")`;
      const readout = () => s.evaluate<string>(`document.querySelector(".scroll-speed .speed-readout")?.textContent ?? ""`);
      /** A real tap: the browser's own press and release at a point, so it lands on whatever is on top there. */
      const tapAt = async (x: number, y: number) => {
        for (const type of ["mousePressed", "mouseReleased"]) await s.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
        await settle(200);
      };
      /** The center of a button, found by its aria-label or its words, and what is on top there. */
      const probe = (scope: string, name: string) =>
        s.evaluate<{ x: number; y: number; top: string } | null>(`(() => {
          const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => (b.getAttribute("aria-label") ?? b.textContent.trim()) === ${js(name)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2, y = r.top + r.height / 2;
          const hit = document.elementFromPoint(x, y);
          const top = hit === el || el.contains(hit) ? "" : hit ? hit.tagName + (hit.className ? "." + String(hit.className).split(" ").join(".") : "") + " '" + (hit.getAttribute("aria-label") ?? hit.textContent.trim()).slice(0, 40) + "'" : "nothing";
          return { x, y, top };
        })()`);
      await openSong(id);
      await openEdit(A);
      await fill(A, "Title", mine);
      await reload(id);
      try {
        assert.ok(await hasNote(A), "after a reload the song page says the change isn't saved");
        await s.evaluate(`${pill}.click()`);
        await until(scrollOn, "Scroll speed, once Scroll is on");
        const WIDTHS = [360, 390, 768, 1280];
        const screen = async (width: number) => {
          await s.send("Emulation.setDeviceMetricsOverride", { width, height: HEIGHT, deviceScaleFactor: 2, mobile: width <= 768 });
          await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
        };
        const problems: string[] = [];
        const openChip = async () => {
          const chip = await probe(`document.querySelector(".scroll-speed")`, `Scroll speed, ${(await s.evaluate<string>(`document.querySelector(".scroll-speed .speed-chip")?.textContent.trim() ?? "100%"`))}`);
          if (chip) await tapAt(chip.x, chip.y);
          await until(`!!document.querySelector('.scroll-speed [aria-label="Scroll slower"]')`, "the open speed control");
        };
        // First only look, at every width, so one width's tap cannot hide what covers another's.
        for (const width of WIDTHS) {
          await screen(width);
          await openChip();
          for (const [scope, name] of [
            [`document.querySelector(".scroll-speed")`, "Scroll slower"],
            [`document.querySelector(".scroll-speed")`, "Speed 100%. Tap for 100%."],
            [`document.querySelector(".scroll-speed")`, "Scroll faster"],
            [note(A), "Keep editing"],
            [note(A), "Discard changes"],
          ]) {
            const at = await probe(scope, name);
            if (!at) problems.push(`${width} px: no ${name} button`);
            else if (at.top) problems.push(`${width} px: ${name} is covered, top element ${at.top}`);
          }
        }
        const looked = problems.length;
        for (const width of WIDTHS) {
          await screen(width);
          await openChip();
          // Real taps where a thumb reaches for Scroll slower, then the readout: the speed moves and the change stays kept.
          const slower = await probe(`document.querySelector(".scroll-speed")`, "Scroll slower");
          if (slower) {
            await tapAt(slower.x, slower.y);
            const after = await readout();
            if (after !== "95%") problems.push(`${width} px: a tap on Scroll slower left the speed at ${after || "nothing"}, not 95%`);
          }
          const reset = await probe(`document.querySelector(".scroll-speed")`, `Speed ${(await readout()).replace("%", "")}%. Tap for 100%.`);
          if (reset) {
            await tapAt(reset.x, reset.y);
            const after = await readout();
            if (after !== "100%") problems.push(`${width} px: a tap on the speed readout left the speed at ${after || "nothing"}, not 100%`);
          }
          if (!(await s.evaluate<boolean>(scrollOn))) problems.push(`${width} px: Scroll went off`);
          if (!(await hasNote(A))) problems.push(`${width} px: the note is gone`);
          if ((await keptTitle(id, ACCOUNT.userId)) !== mine) problems.push(`${width} px: the unsaved change is no longer kept (a tap hit Discard changes)`);
          // A tap that went wrong at one width leaves nothing honest to tap at the next.
          if (problems.length > looked) break;
        }
        assert.deepEqual(problems, [], problems.join("; "));
        assert.notEqual((await song(id)).title, mine, "no tap saved the change");
        assert.deepEqual(await app.errors(), [], "no page errors");
      } finally {
        if (await s.evaluate<boolean>(scrollOn)) await s.evaluate(`${pill}.click()`);
        await phone(360);
        if (await hasNote(A)) await tap(A, note(A), "Discard changes");
      }
    });
  } catch (error) {
    failed += 1;
    console.log(`FAIL the screen cases could not run: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  } finally {
    await s.close();
  }
}

// No browser: the reader of the stored text, straight from the app's source.
await check(CODEC_CASE, async () => {
  const source = await build({ entryPoints: [join(root, "src/editor-draft.ts")], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  const { parseKept } = (await import(`data:text/javascript;base64,${Buffer.from(source.outputFiles[0].text).toString("base64")}`)) as { parseKept?: (raw: string | null) => unknown };
  assert.ok(parseKept, "src/editor-draft.ts exports parseKept");
  let seed = 20261129;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const LETTERS = ["a", "Z", "7", " ", "\n", "\t", '"', "\\", "{", "}", "[", "]", ":", ",", "é", "漢", "🎸", "\ud83c", "\u0000", "null", "major"];
  const text = () => Array.from({ length: Math.floor(random() * 24) }, () => pick(LETTERS)).join("");
  const FIELDS = ["title", "artist", "keyRoot", "keyMode", "bpm", "timeSignature", "chart", "keyNote"];
  const NOT_TEXT = [7, null, true, ["major"], { major: "minor" }];
  const short = (raw: string) => js(raw).slice(0, 200);
  let texts = 0;
  const read = (raw: string, what: string) => {
    texts += 1;
    try {
      return parseKept(raw);
    } catch (error) {
      return assert.fail(`the reader threw on ${what} (${error instanceof Error ? error.message : String(error)}): ${short(raw)}`);
    }
  };
  /** A whole change: a form of exactly the eight fields, each text, keyMode major or minor, and an `over` that is text. */
  const whole = (answer: unknown, what: string) => {
    const { form, over, ...rest } = answer as { form: Record<string, unknown>; over: unknown };
    assert.deepEqual([Object.keys(rest), Object.keys(form).sort(), typeof over], [[], [...FIELDS].sort(), "string"], `${what}: a form of the eight fields and an over, nothing else`);
    assert.ok(FIELDS.every((field) => typeof form[field] === "string") && (form.keyMode === "major" || form.keyMode === "minor"), `${what}: every field is text and keyMode is major or minor`);
  };

  assert.equal(parseKept(null), null, "nothing stored reads as nothing kept");
  for (let round = 0; round < 200; round += 1) {
    const kept = { form: Object.fromEntries(FIELDS.map((field) => [field, field === "keyMode" ? pick(["major", "minor"]) : text()])), over: text() };
    // A whole change reads back as it was typed, and fields the reader does not know are left out.
    const stored = js({ ...kept, form: { ...kept.form, [`extra ${text()}`]: text() }, [`extra ${text()}`]: pick(NOT_TEXT) });
    const back = read(stored, `round ${round}, a whole change`);
    assert.deepEqual(back, kept, `round ${round}: a whole change reads back as it was typed, without the extra fields: ${short(stored)}`);
    whole(back, `round ${round}, a whole change`);
    // Each way the text can be wrong reads as nothing kept.
    const field = pick(FIELDS);
    const wrong: Record<string, string> = {
      "cut short": stored.slice(0, Math.floor(random() * stored.length)),
      [`no ${field}`]: js({ ...kept, form: Object.fromEntries(Object.entries(kept.form).filter(([name]) => name !== field)) }),
      [`a ${field} that is not text`]: js({ ...kept, form: { ...kept.form, [field]: pick(NOT_TEXT) } }),
      "a keyMode that is neither major nor minor": js({ ...kept, form: { ...kept.form, keyMode: `${text()}x` } }),
      "no over": js({ form: kept.form }),
      "an over that is not text": js({ ...kept, over: pick(NOT_TEXT) }),
      "a form that is no form": js({ ...kept, form: pick([null, 7, "major", true, [], {}]) }),
      "no change at all": js(pick([null, 7, "form", true, [], {}])),
    };
    for (const [what, raw] of Object.entries(wrong)) assert.equal(read(raw, `round ${round}, ${what}`), null, `round ${round}: ${what} reads as nothing kept: ${short(raw)}`);
    // One letter changed, and plain noise: the reader may keep it or not, and what it keeps is whole.
    const spot = Math.floor(random() * stored.length);
    for (const [what, raw] of [["one letter changed", stored.slice(0, spot) + pick(LETTERS) + stored.slice(spot + 1)], ["noise", text()]]) {
      const answer = read(raw, `round ${round}, ${what}`);
      if (answer !== null) whole(answer, `round ${round}, ${what}: ${short(raw)}`);
    }
  }
  assert.equal(texts, 2200, "every made-up text was read");
});

api.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
