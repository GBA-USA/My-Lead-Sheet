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
  "1. B4: Edit, change a lyric (a long line) and the title, reload with no Save: the song page says the change is not saved, Keep editing brings back the chart and title, and a later Save stores them",
  "2. leave and return: an unsaved change is still there when the song opens again from My Songs, in the note and in More > Edit, until Cancel throws it away",
  "3a. B5: tabs A and B open Edit on one song; A saves, then B saves another change: B says the song changed, A's save stays until B taps Replace with mine",
  "3b. B5: tabs A and B both change one song: B's change does not replace A's kept change (B says the song is open in another tab), and a reload of A brings back A's",
  "4. no false warn: Edit with nothing changed, or a change typed and taken back, then a reload shows no note and the saved song is as it was",
  "5. signed out: the reload restore works with no account and no sign-in wall, and each account (and signed out) sees only its own unsaved change",
  "6. an empty or whitespace-only chart keeps no change and invents no song; Cancel and Discard changes throw the change away and keep the saved song; an empty title still stops Save with Add a title",
  "7. the note fits at 360 px and 390 px: on screen, no sideways scroll, each button at least 44 px tall",
  "8. no page errors in tab A (tab B's own are checked at the end of 3a and 3b)",
  "9. the Edit sheet loads apart from the main script, so the main script keeps its size (check:song-import perf 1), and with no signal Edit still opens on the kept change",
  "10. when the Edit sheet's script cannot load, Edit says so and Close leaves, and the next Edit once it can load opens the editor",
];

/** The account the Worker's `/api/me` sends (`worker/directory-account.ts` `accountView`), so every screen reads it as it would a real one. */
const ACCOUNT = { userId: "u-unsaved-edit", handle: "robinkeys", displayName: "Robin Keys", ways: [] };
const TITLE = "Lantern Road";
const ARTIST = "The Made Up Band";
const OLD_LINE = "Lantern light is flickering on the water";
const LONG_LINE =
  "Lantern light is flickering on the water while the ferry bell keeps ringing out across the harbor in the early grey of morning time again";
const CHART = ["VERSE 1", "G               C", "Paper boats are drifting down the river", "D               G", OLD_LINE, "", "CHORUS", "C        G", "Hold the line, hold the line"].join("\n");

let signedIn = true;
const api = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const me = path === "/api/me";
  response.writeHead(me ? (signedIn ? 200 : 401) : 404, { "content-type": "application/json" });
  response.end(js(me ? (signedIn ? { account: ACCOUNT } : { error: "signed-out" }) : { error: "not-found" }));
});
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
      await until(`!${editor(w)}`, "the editor to close");
    };
    const withLong = (chart: string) => chart.replace(OLD_LINE, LONG_LINE);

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

    await check(CASES[0], async () => {
      await openSong(id);
      await openEdit(A);
      await fill(A, "Title", "Lantern Road at Dawn");
      await fill(A, "Chart", withLong(await value(A, "Chart")));
      await reload(id);
      assert.ok(!(await s.evaluate<boolean>(`!!${editor(A)}`)) || (await value(A, "Title")) === "Lantern Road at Dawn", "an editor open after the reload holds the change");
      assert.ok(await hasNote(A), "after a reload with no Save the song page says the change isn't saved (on the head the change is gone with no word)");
      assert.deepEqual(await song(id), saved, "the reload itself stored nothing");
      await tap(A, note(A), "Keep editing");
      await until(`!!${editor(A)}`, "the editor, opened from Keep editing");
      assert.equal(await value(A, "Title"), "Lantern Road at Dawn", "Keep editing brings back the unsaved title");
      assert.ok((await value(A, "Chart")).includes(LONG_LINE), "and the unsaved long lyric line");
      await tap(A, editor(A), "Save");
      await until(`!${editor(A)}`, "the editor to close on Save");
      const after = await song(id);
      assert.equal(after.title, "Lantern Road at Dawn", "a later Save stores the restored title");
      assert.ok(after.lyrics.includes(LONG_LINE) && !after.lyrics.includes(OLD_LINE), "and the restored lyric line");
      assert.equal((await stored()).length, songCount, "the Save adds no second song");
      await reload(id);
      assert.equal(await hasNote(A), false, "after Save a reload shows no note");
    });

    await check(CASES[1], async () => {
      const before = await song(id);
      await openSong(id);
      await openEdit(A);
      await fill(A, "Chart", (await value(A, "Chart")).replace("Hold the line, hold the line", "Hold the rope, hold the rope"));
      await s.evaluate(`location.hash = "#/songs"`);
      await until(`!${editor(A)} && [...document.querySelectorAll(".song-list .song-title")].some((el) => el.textContent === ${js(before.title)})`, "My Songs, editor closed");
      await s.evaluate(`[...document.querySelectorAll(".song-list .song-title")].find((el) => el.textContent === ${js(before.title)}).click()`);
      await until(songPage(A, id), "the song, opened again from My Songs");
      await settle(300);
      assert.ok(await hasNote(A), "the song opened again from My Songs says the change isn't saved");
      await openEdit(A);
      assert.ok((await value(A, "Chart")).includes("Hold the rope, hold the rope"), "More > Edit opens on the unsaved change");
      assert.deepEqual(await song(id), before, "nothing was stored meanwhile");
      await cancel(A);
      assert.equal(await hasNote(A), false, "Cancel throws the change away");
      await openEdit(A);
      assert.ok((await value(A, "Chart")).includes("Hold the line, hold the line"), "and Edit opens on the saved chart again");
      await cancel(A);
    });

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

    await check(CASES[2], async () => {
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

    await check(CASES[3], async () => {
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

    await check(CASES[4], async () => {
      const before = await song(id);
      await openSong(id);
      await openEdit(A);
      await reload(id);
      assert.equal(await hasNote(A), false, "Edit with nothing changed, then a reload: no note");
      assert.equal(await s.evaluate<boolean>(`!!${editor(A)}`), false, "and no editor in the way");
      await openEdit(A);
      await fill(A, "Title", `${before.title} x`);
      await fill(A, "Title", before.title);
      await reload(id);
      assert.equal(await hasNote(A), false, "a change typed and taken back, then a reload: no note");
      assert.deepEqual(await song(id), before, "the saved song is as it was");
      await openEdit(A);
      assert.equal(await value(A, "Title"), before.title, "Edit opens on the saved title");
      assert.equal((await editorText(A)).match(/haven.t saved|another tab/i), null, "with no word of an unsaved change");
      await cancel(A);
    });

    await check(CASES[5], async () => {
      const before = await song(id);
      await openSong(id);
      await openEdit(A);
      await fill(A, "Title", "Robin's unsaved title");
      await reload(id);
      assert.ok(await hasNote(A), "signed in: the change is kept");
      // Signed out: no account mark, and the server says so.
      signedIn = false;
      await s.evaluate(`localStorage.removeItem("leadSheetsSignedIn")`);
      await reload(id);
      assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".account-sheet")`), false, "no sign-in wall over the song");
      assert.equal(await hasNote(A), false, "signed out, the account's unsaved change is not shown");
      await openEdit(A);
      assert.equal(await value(A, "Title"), before.title, "and Edit opens on the saved title, not the account's change");
      await fill(A, "Title", "Signed out title");
      await fill(A, "Chart", (await value(A, "Chart")).replace("Paper boats are drifting down the river", "Nobody signed in holds the line"));
      assert.ok((await value(A, "Chart")).includes("Nobody signed in holds the line"), "the Chart box holds the signed-out change");
      await reload(id);
      assert.ok(await hasNote(A), "signed out, a reload with no Save says the change isn't saved");
      await tap(A, note(A), "Keep editing");
      await until(`!!${editor(A)}`, "the editor from Keep editing, signed out");
      assert.equal(await value(A, "Title"), "Signed out title", "the signed-out title is back");
      assert.ok((await value(A, "Chart")).includes("Nobody signed in holds the line"), "and the signed-out chart");
      await cancel(A);
      // The account comes back: its own change, never the signed-out one.
      signedIn = true;
      await s.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);
      await reload(id);
      await until(`[...document.querySelectorAll('.shell-header [aria-label="More"]')].length > 0`, "the song page, signed in again");
      assert.ok(await hasNote(A), "signed in again, the account's change is still kept");
      await tap(A, note(A), "Keep editing");
      await until(`!!${editor(A)}`, "the editor from Keep editing, signed in again");
      assert.equal(await value(A, "Title"), "Robin's unsaved title", "it is the account's own change");
      await cancel(A);
      assert.deepEqual(await song(id), before, "the saved song is as it was");
    });

    await check(CASES[6], async () => {
      const before = await song(id);
      await openSong(id);
      // A chart emptied to spaces and blank lines is nothing to keep, and no song comes of it.
      await openEdit(A);
      await fill(A, "Chart", "   \n\t\n   ");
      await reload(id);
      assert.equal(await hasNote(A), false, "a whitespace-only chart keeps no change");
      assert.deepEqual(await song(id), before, "the saved song is as it was");
      assert.equal((await stored()).length, songCount, "and no song was added");
      // Cancel throws a real change away.
      await openEdit(A);
      await fill(A, "Chart", (await value(A, "Chart")).replace("Paper boats are drifting down the river", "Cancelled words"));
      assert.ok((await value(A, "Chart")).includes("Cancelled words"), "the Chart box holds the change to cancel");
      await cancel(A);
      await reload(id);
      assert.equal(await hasNote(A), false, "Cancel, then a reload: no note");
      // Discard changes on the note throws a kept change away and keeps the saved song.
      await openEdit(A);
      await fill(A, "Chart", (await value(A, "Chart")).replace("Paper boats are drifting down the river", "Discarded words"));
      assert.ok((await value(A, "Chart")).includes("Discarded words"), "the Chart box holds the change to discard");
      await reload(id);
      assert.ok(await hasNote(A), "a kept change shows the note");
      await tap(A, note(A), "Discard changes");
      assert.equal(await hasNote(A), false, "Discard changes takes the note away");
      assert.deepEqual(await song(id), before, "and keeps the saved song");
      await reload(id);
      assert.equal(await hasNote(A), false, "and a reload brings no note back");
      await openEdit(A);
      assert.ok(!(await value(A, "Chart")).includes("Discarded words"), "Edit opens on the saved chart");
      // An empty title is kept as a change, and Save still asks for a title and stores nothing.
      await fill(A, "Title", "");
      await reload(id);
      assert.ok(await hasNote(A), "an emptied title with the chart still there is kept");
      await tap(A, note(A), "Keep editing");
      await until(`!!${editor(A)}`, "the editor from Keep editing");
      assert.equal(await value(A, "Title"), "", "the empty title is back");
      await tap(A, editor(A), "Save");
      assert.match(await alertText(A), /Add a title/, "Save still asks for a title");
      assert.deepEqual(await song(id), before, "and stores nothing");
      await cancel(A);
      assert.equal((await stored()).length, songCount, "no song was added in any of this");
    });

    await check(CASES[7], async () => {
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

    await check(CASES[8], async () => {
      assert.deepEqual(await app.errors(), [], "no page errors in tab A");
    });

    // After the page errors check: it reloads the page with no signal.
    await check(CASES[9], async () => {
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
        assert.equal(await value(A, "Title"), (await song(id)).title,"More > Edit opens with no signal, on the saved title");
        await cancel(A);
      } finally {
        await s.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
        await s.send("Network.disable");
      }
    });

    await check(CASES[10], async () => {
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
  } catch (error) {
    failed += 1;
    console.log(`FAIL the screen cases could not run: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  } finally {
    await s.close();
  }
}
api.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
