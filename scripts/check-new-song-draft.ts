import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { appPage, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { fakeDom } from "./fake-dom.ts";

/**
 * A new song typed in + Add a song and not saved (VET2 D5): it is kept on this phone for the account that typed it,
 * beside the kept edits of own songs (`leadSheetsEditDraft.new/song.<account id>`, no new storage key). A reload on
 * My Songs opens the New song editor on it again; a page change closes the editor and keeps it, and the next
 * + Add a song opens on it. Cancel or Escape with a title, artist or chart typed asks Keep draft or Discard, and an
 * empty form closes with no question. Save stores the song and drops the draft. When the phone cannot keep it, the
 * editor says so as Edit does, leaving asks first, and the question offers Keep editing or Discard.
 *
 * Case 1 runs the real `src/editor-draft.ts` (the new-song rule and the `useKeptEdit` hook the editor keeps the draft
 * with) in fake-dom over 500 seeded sequences against a model. The rest run in real headless Chrome (`CHROME`)
 * against the built app and a stub `/api/me`. Every title, artist and chart here is made up for this check.
 * `NEW_SONG_DRAFT_SHOTS=<folder>` saves a screenshot of the question at each width and look.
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

const LOOP_CASE =
  "1. seeded loop: 500 seeded sequences of open, type, reload, Keep draft, Discard, Save, a full phone and an account switch over the real editor-draft code: each account's stored draft is the model's, the editor opens on it, and a write the phone refuses says not kept";
const CASES = [
  "2. reload keeps: a title, artist and chart typed in + Add a song come back after a reload of My Songs, in the New song editor with a note that it isn't saved; Save stores the song and clears the draft, and the next reload opens nothing",
  "3. escape asks: Escape and Cancel on a typed new song ask Keep draft or Discard, a second Escape takes the question back, Keep draft keeps it for the next + Add a song, Discard throws it away, and an empty form closes with no question",
  "4. page change keeps: Open on You already have, and a tab, close the New song editor and keep the draft with no question; going back to My Songs opens nothing until + Add a song opens on it",
  "5. storage full: the New song editor says this phone couldn't keep a copy, as Edit does, nothing is stored, leaving asks first, and Cancel offers Keep editing or Discard; with room again the next keystroke keeps it",
  "6. account switch: account A's draft never shows for account B (a reload, + Add a song), each keeps its own, Sign out removes no one's draft and stores none for the signed-out player, and A's reload opens A's own",
  "7. odd text: curly quotes, emoji and a 50,000-character chart come back after a reload exactly as typed",
  "8. all screens: the question fits at 360, 390, 768, 1024 and 1280 px, light and dark: on the screen, no sideways scroll, Keep draft and Discard each at least 44 px tall and the top element at their center, Keep draft in the accent colours, and no page errors in the whole run",
];

// ---- 1. The real editor-draft code in fake-dom ---------------------------------------------------------------------

type Form = {
  title: string;
  artist: string;
  keyRoot: string;
  keyMode: "major" | "minor";
  bpm: string;
  timeSignature: string;
  chart: string;
  keyNote: string;
};
const EMPTY: Form = { title: "", artist: "", keyRoot: "C", keyMode: "major", bpm: "", timeSignature: "4/4", chart: "", keyNote: "" };

const PROBE = `
  import { createElement as h, useState } from "react";
  import { loadKeptEdit, NEW_SONG, typedNew, useKeptEdit } from "./src/editor-draft.ts";
  import { editDraftKey } from "./src/storage.ts";
  export { createRoot } from "react-dom/client";
  export { h };
  export const key = (owner) => editDraftKey(owner, NEW_SONG);
  export const kept = (owner) => loadKeptEdit(owner, NEW_SONG)?.kept.form ?? null;
  export let open = null;
  /** The New song editor cut to its draft: the form it opens on, the rule and hook that keep it, and Cancel's question. */
  export function Probe({ owner, empty }) {
    const [initial] = useState(() => {
      const loaded = loadKeptEdit(owner, NEW_SONG);
      return { form: loaded?.kept.form ?? empty, raw: loaded?.raw ?? null };
    });
    const [form, setForm] = useState(initial.form);
    const unsaved = typedNew(form);
    const keeping = useKeptEdit(owner, NEW_SONG, unsaved ? { form, over: "" } : null, initial.raw);
    open = { form, setForm, unsaved, keeping };
    return null;
  }
`;

type Real = {
  h: (type: unknown, props: object) => unknown;
  createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
  Probe: unknown;
  key: (owner: string | null) => string;
  kept: (owner: string | null) => Form | null;
  open: { form: Form; setForm: (next: Form) => void; unsaved: boolean; keeping: { unkept: string | null; drop: () => void } } | null;
};

/** mulberry32: the same seed gives the same sequences on every run. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEXTS = [
  "",
  " ",
  "  \n ",
  " ",
  "Porch Swing",
  "“Curly” ‘quotes’",
  "🎸 emoji 🎹",
  "Zoë café",
  "VERSE 1\nG   C\nPaper boats",
  "[A]Honey, load [E]up",
  "x".repeat(300),
];
const FIELDS = ["title", "artist", "chart", "bpm", "keyRoot", "keyNote"] as const;
/** The model's rule, written apart from the app's: a title, artist or chart with a letter that is not a space. */
const typed = (form: Form) => [form.title, form.artist, form.chart].some((text) => /\S/.test(text));

async function seededLoop() {
  const bundled = await build({
    stdin: { contents: PROBE, resolveDir: root, loader: "tsx" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-new-song-draft-")), "probe.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);

  const store = new Map<string, string>();
  let full = false;
  const dom = fakeDom();
  Object.assign(dom.document, {
    oninput: null,
    getElementById: () => null,
    querySelectorAll: () => [],
    createElementNS: (_: string, name: string) => dom.document.createElement(name),
  });
  Object.assign(globalThis, {
    window: {
      document: dom.document,
      location: { hash: "#/songs", search: "" },
      HTMLIFrameElement: class {},
      addEventListener() {},
      removeEventListener() {},
      setTimeout,
      clearTimeout,
    },
    document: dom.document,
    location: { hash: "#/songs", search: "" },
    addEventListener() {},
    removeEventListener() {},
    localStorage: {
      get length() {
        return store.size;
      },
      key: (index: number) => [...store.keys()][index] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (full) throw new DOMException("full", "QuotaExceededError");
        store.set(key, String(value));
      },
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
    },
  });
  const real = (await import(pathToFileURL(file).href)) as Real;
  const tick = async () => {
    for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done));
  };

  const OWNERS = ["u-loop-ana", "u-loop-ben"] as const;
  let steps = 0;
  for (let seed = 1; seed <= 500; seed++) {
    const random = seeded(seed);
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    store.clear();
    full = false;
    /** What each account's draft should hold, as the player left it. */
    const model = new Map<string, Form | null>(OWNERS.map((owner) => [owner, null]));
    let owner: string = OWNERS[0];
    let form: Form | null = null;
    let unkept: string | null = null;
    let mounted: { render: (element: unknown) => void; unmount: () => void } | null = null;
    const where = (step: string) => `seed ${seed}, ${step}`;
    const close = () => {
      mounted?.unmount();
      mounted = null;
      form = null;
      unkept = null;
    };
    const openEditor = async () => {
      mounted = real.createRoot(dom.container);
      mounted.render(real.h(real.Probe, { owner, empty: EMPTY }));
      await tick();
      form = model.get(owner) ?? EMPTY;
      unkept = null;
    };
    try {
      for (let step = 0; step < 14; step++) {
        steps += 1;
        const action = form
          ? pick(["type", "type", "type", "reload", "keep", "discard", "save", "full", "room"] as const)
          : pick(["open", "open", "switch", "full", "room"] as const);
        if (action === "open") await openEditor();
        else if (action === "switch") owner = owner === OWNERS[0] ? OWNERS[1] : OWNERS[0];
        else if (action === "full") full = true;
        else if (action === "room") full = false;
        else if (action === "type") {
          const field = pick(FIELDS);
          const value = field === "keyRoot" ? pick(["C", "G", "F#"]) : pick(TEXTS);
          const next: Form = { ...form!, [field]: value };
          real.open!.setForm(next);
          await tick();
          const before = model.get(owner) ?? null;
          if (!typed(next)) {
            model.set(owner, null);
            unkept = null;
          } else if (before && js(before) === js(next)) {
            unkept = null;
          } else if (full) {
            unkept = "not-kept";
          } else {
            model.set(owner, next);
            unkept = null;
          }
          form = next;
        } else if (action === "reload") {
          // The page goes; storage stays. The editor opens again on what is kept.
          close();
          await openEditor();
        } else if (action === "keep" && typed(form!)) {
          // Keep draft is offered only while the draft is kept: with a not-kept note the question offers Keep editing,
          // which leaves the editor as it is.
          if (unkept === null) close();
        } else {
          // Discard, Save once the song is stored, and Cancel on a form with nothing typed all drop the draft this
          // editor opened on or wrote; a single tab always wrote or opened on what is stored.
          real.open!.keeping.drop();
          await tick();
          model.set(owner, null);
          close();
        }
        for (const who of OWNERS) assert.deepEqual(real.kept(who), model.get(who), where(`step ${step} (${action}): the draft stored for ${who}`));
        assert.equal(store.has(real.key(null)), false, where(`step ${step}: nothing is stored for the signed-out player`));
        if (form) {
          assert.deepEqual(real.open!.form, form, where(`step ${step} (${action}): the editor shows the form`));
          assert.equal(real.open!.keeping.unkept, unkept, where(`step ${step} (${action}): the editor's kept or not-kept word`));
        }
      }
    } finally {
      close();
    }
  }
  assert.ok(steps === 500 * 14, `ran ${steps} steps`);
}

await check(LOOP_CASE, seededLoop);

// ---- 2 to 9. The built app in headless Chrome ----------------------------------------------------------------------

/** The accounts `/api/me` names, as the Worker's `accountView` does. */
const ANA = { userId: "u-draft-ana", handle: "anakeys", displayName: "Ana Keys", ways: [] };
const BEN = { userId: "u-draft-ben", handle: "benstrings", displayName: "Ben Strings", ways: [] };
let signedIn = true;
let named = ANA;
const api = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const reply = (status: number, body: unknown) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(js(body));
  };
  if (path === "/api/me") return signedIn ? reply(200, { account: named }) : reply(401, { error: "signed-out", accountRequired: true });
  if (path === "/api/auth/sign-out") {
    signedIn = false;
    return reply(200, { ok: true });
  }
  return reply(404, { error: "not-found" });
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const apiAddress = api.address();
const apiBase = `http://127.0.0.1:${typeof apiAddress === "object" && apiAddress ? apiAddress.port : 0}`;

const TITLE = "Porch Swing Waltz";
const ARTIST = "The Made Up Duo";
const CHART = [
  "VERSE 1",
  "G               C",
  "Porch swing creaking in the evening light",
  "",
  "CHORUS",
  "D        G",
  "Hold the line, hold the line",
].join("\n");
const COULD_NOT_KEEP = /couldn.t keep a copy/;
const SHOTS = process.env.NEW_SONG_DRAFT_SHOTS;

let site: Site | null = null;
try {
  site = await openSite(root, "check-new-song-draft", () => apiBase);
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
    const phone = async (width: number, height = HEIGHT) => {
      await s.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
      await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    };
    const until = (expression: string, what: string, ms = 10000) => app.until(expression, what, ms);
    const editor = `document.querySelector(".song-editor[role=dialog]")`;
    const ask = `${editor}?.querySelector(".song-editor-ask")`;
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
    const values = async () => ({ title: await value("Title"), artist: await value("Artist"), chart: await value("Chart") });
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
    const editorText = () => s.evaluate<string>(`${editor}?.textContent ?? ""`);
    const draftKey = (owner: string | null) => `leadSheetsEditDraft.new/song${owner === null ? "" : `.${owner}`}`;
    const kept = (owner: string | null) =>
      s.evaluate<Record<string, string> | null>(`JSON.parse(localStorage.getItem(${js(draftKey(owner))}) ?? "null")?.form ?? null`);
    const newSongKeys = () =>
      s.evaluate<string[]>(`Object.keys(localStorage).filter((key) => key.startsWith("leadSheetsEditDraft.new/song")).sort()`);
    const stored = () =>
      s.evaluate<Array<{ id: number; chordpro?: string; title?: string }>>(
        `JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}").songs ?? []`,
      );
    const addButton = `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ Add a song")`;
    const onSongs = async () => {
      await s.evaluate(`location.hash = "#/songs"`);
      await until(`location.hash === "#/songs" && !!${addButton}`, "+ Add a song on My Songs", 15000);
    };
    const openAdd = async () => {
      await onSongs();
      await s.evaluate(`${addButton}.click()`);
      await until(`!!${editor}`, "the New song editor");
      await settle(200);
    };
    /** A reload of the page as it stands, once the account is named again: + Add a song shows for a signed-in phone. */
    const reload = async (signedInAfter = true) => {
      await s.evaluate("window.__beforeReload = true");
      await s.send("Page.reload");
      await until(
        signedInAfter
          ? `!window.__beforeReload && !!document.querySelector(".shell-header")`
          : `!window.__beforeReload && document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`,
        "the reload",
        15000,
      );
      if (signedInAfter && (await s.evaluate<boolean>(`location.hash === "#/songs"`)))
        await until(`!!${addButton}`, "+ Add a song after the reload", 15000);
      await settle(600);
    };
    const mark = (owner: string | null) =>
      s.evaluate(owner === null ? `localStorage.removeItem("leadSheetsSignedIn")` : `localStorage.setItem("leadSheetsSignedIn", ${js(owner)})`);
    /** Closes any open New song editor and throws its draft away, so a case starts with none. */
    const clean = async () => {
      if (await isOpen()) {
        await tap(editor, "Cancel");
        if (await s.evaluate<boolean>(`!!${ask}`)) await tap(ask, "Discard");
      }
      await until(`!${editor}`, "the editor to close");
    };
    const asksToStay = () => s.evaluate<boolean>(`!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`);
    const stopAsking = () =>
      s.send("Runtime.evaluate", {
        expression: `for (const { listener, useCapture } of getEventListeners(window).beforeunload ?? []) removeEventListener("beforeunload", listener, useCapture); true`,
        includeCommandLineAPI: true,
      });

    await phone(390);
    await s.send("Page.navigate", { url: `${s.origin}/#/songs` });
    await app.library();
    await mark(ANA.userId);
    await reload();

    await check(CASES[0], async () => {
      await openAdd();
      assert.deepEqual(await values(), { title: "", artist: "", chart: "" }, "+ Add a song opens empty");
      await fill("Title", TITLE);
      await fill("Artist", ARTIST);
      await fill("Chart", CHART);
      const typedIn = await kept(ANA.userId);
      assert.deepEqual(typedIn && [typedIn.title, typedIn.artist, typedIn.chart], [TITLE, ARTIST, CHART], "the draft is kept for Ana as it is typed");
      await reload();
      await until(`!!${editor}`, "the New song editor, opened again by the reload");
      assert.equal(await s.evaluate<string>(`${editor}.querySelector("h2")?.textContent ?? ""`), "New song", "it is the New song editor");
      assert.deepEqual(await values(), { title: TITLE, artist: ARTIST, chart: CHART }, "with the title, artist and chart as typed");
      assert.match(await editorText(), /Your new song from before is back\. It isn.t saved yet\./, "and a note that it isn't saved");
      const before = (await stored()).length;
      await tap(editor, "Save");
      await until(`/^#\\/song\\/\\d+/.test(location.hash) && !${editor}`, "the new song's page");
      const songs = await stored();
      assert.equal(songs.length, before + 1, "Save stores one song");
      assert.ok(
        songs.some((song) => (song.chordpro ?? "").includes(`{title: ${TITLE}}`) || song.title === TITLE),
        "the song stored is the one typed",
      );
      assert.equal(await kept(ANA.userId), null, "and the draft is gone");
      await reload();
      await settle(800);
      assert.equal(await isOpen(), false, "a reload of the song page opens no editor");
      await onSongs();
      await reload();
      await settle(800);
      assert.equal(await isOpen(), false, "nor does a reload of My Songs");
      await openAdd();
      assert.deepEqual(await values(), { title: "", artist: "", chart: "" }, "and the next + Add a song opens empty");
      await clean();
    });

    await check(CASES[1], async () => {
      await openAdd();
      await escape();
      assert.equal(await isOpen(), false, "Escape on an empty form closes it");
      assert.deepEqual(await newSongKeys(), [], "with nothing kept");
      await openAdd();
      await fill("Title", "Kitchen Floor Two-Step");
      await escape();
      assert.equal(await isOpen(), true, "Escape on a typed new song keeps the editor open");
      assert.ok(await s.evaluate<boolean>(`!!${ask}`), "and asks");
      assert.deepEqual(await buttonsIn(ask), ["Keep draft", "Discard"], "Keep draft or Discard");
      assert.equal(await s.evaluate<string | null>(`${ask}.getAttribute("role")`), "alert", "said out loud");
      assert.equal(await s.evaluate<boolean>(`document.activeElement?.textContent.trim() === "Keep draft"`), true, "with Keep draft focused");
      await escape();
      assert.equal(await s.evaluate<boolean>(`!!${ask}`), false, "a second Escape takes the question back");
      assert.equal(await value("Title"), "Kitchen Floor Two-Step", "with the title still there");
      await tap(editor, "Cancel");
      assert.deepEqual(await buttonsIn(ask), ["Keep draft", "Discard"], "Cancel asks the same");
      await tap(ask, "Keep draft");
      assert.equal(await isOpen(), false, "Keep draft closes the editor");
      assert.equal((await kept(ANA.userId))?.title, "Kitchen Floor Two-Step", "and keeps the draft");
      await openAdd();
      assert.equal(await value("Title"), "Kitchen Floor Two-Step", "+ Add a song opens on it");
      await fill("Chart", "VERSE 1\nA   E\nSawdust on the kitchen floor");
      await tap(editor, "Cancel");
      await tap(ask, "Discard");
      assert.equal(await isOpen(), false, "Discard closes the editor");
      assert.deepEqual(await newSongKeys(), [], "and throws the draft away");
      await openAdd();
      assert.deepEqual(await values(), { title: "", artist: "", chart: "" }, "the next + Add a song opens empty");
      await fill("BPM", "120");
      await tap(editor, "Cancel");
      assert.equal(await isOpen(), false, "a BPM alone is no draft: Cancel closes with no question");
      assert.deepEqual(await newSongKeys(), [], "and nothing is kept");
    });

    await check(CASES[2], async () => {
      const library = await s.evaluate<{ title: string; artist: string }>(`(() => {
        const row = [...document.querySelectorAll(".song-list .song-row")].find((r) => r.querySelector(".song-title") && r.querySelector(".song-artist"));
        return { title: row?.querySelector(".song-title")?.textContent.trim() ?? "", artist: row?.querySelector(".song-artist")?.textContent.trim() ?? "" };
      })()`);
      assert.ok(library.title && library.artist, `a song on My Songs with a title and artist (${js(library)})`);
      await openAdd();
      await fill("Title", library.title);
      await fill("Artist", library.artist);
      await fill("Chart", CHART);
      await tap(editor, "Save");
      await until(`!!${editor}?.querySelector(".you-have-it a")`, "the You already have strip");
      await s.evaluate(`${editor}.querySelector(".you-have-it a").click()`);
      await until(`/^#\\/song\\/\\d+/.test(location.hash) && !${editor}`, "the song you have, with the editor closed");
      assert.equal((await kept(ANA.userId))?.title, library.title, "Open keeps the draft");
      await onSongs();
      await settle(600);
      assert.equal(await isOpen(), false, "going back to My Songs opens nothing");
      await s.evaluate(`${addButton}.click()`);
      await until(`!!${editor}`, "the New song editor");
      assert.deepEqual(await values(), { title: library.title, artist: library.artist, chart: CHART }, "+ Add a song opens on the draft");
      await fill("Title", "Second Porch Song");
      await s.evaluate(`location.hash = "#/setlists"`);
      await until(`location.hash === "#/setlists" && !${editor}`, "the Setlists tab, with the editor closed");
      assert.equal((await kept(ANA.userId))?.title, "Second Porch Song", "a tab keeps the draft too");
      await openAdd();
      assert.equal(await value("Title"), "Second Porch Song", "and + Add a song opens on it");
      await clean();
      assert.deepEqual(await newSongKeys(), [], "Discard throws it away");
    });

    await check(CASES[3], async () => {
      const FILLER = "check-new-song-draft-filler";
      await openAdd();
      try {
        const filled = await s.evaluate<number>(`(() => {
          let filler = "";
          for (let size = 1 << 23; size >= 1; size >>= 1) {
            try {
              localStorage.setItem(${js(FILLER)}, filler + "x".repeat(size));
              filler += "x".repeat(size);
            } catch {}
          }
          return filler.length;
        })()`);
        assert.ok(filled > 0, "the phone's storage is full");
        await fill("Title", "Full Phone Polka");
        assert.match(await editorText(), COULD_NOT_KEEP, "the editor says this phone couldn't keep a copy");
        assert.match(
          await editorText(),
          /This phone couldn.t keep a copy of your changes\. Save before you leave this page\./,
          "in the words Edit uses",
        );
        assert.deepEqual(await newSongKeys(), [], "nothing is stored");
        assert.equal(await asksToStay(), true, "leaving asks first");
        await tap(editor, "Cancel");
        assert.deepEqual(await buttonsIn(ask), ["Keep editing", "Discard"], "Cancel offers Keep editing or Discard, not Keep draft");
        assert.match(await s.evaluate<string>(`${ask}.textContent`), /isn.t keeping a copy/, "and says the phone isn't keeping it");
        await tap(ask, "Keep editing");
        assert.equal(await s.evaluate<boolean>(`!!${ask}`), false, "Keep editing takes the question back");
        assert.equal(await value("Title"), "Full Phone Polka", "with the title still there");
        await s.evaluate(`localStorage.removeItem(${js(FILLER)})`);
        await fill("Title", "Full Phone Polka, Room Again");
        assert.doesNotMatch(await editorText(), COULD_NOT_KEEP, "with room again the note is gone");
        assert.equal((await kept(ANA.userId))?.title, "Full Phone Polka, Room Again", "and the next keystroke keeps it");
        assert.equal(await asksToStay(), false, "so leaving asks nothing");
      } finally {
        await s.evaluate(`localStorage.removeItem(${js(FILLER)})`);
        await stopAsking();
      }
      await clean();
      assert.deepEqual(await newSongKeys(), [], "Discard throws it away");
    });

    await check(CASES[4], async () => {
      await openAdd();
      await fill("Title", "Ana's Own Draft");
      await tap(editor, "Cancel");
      await tap(ask, "Keep draft");
      assert.equal((await kept(ANA.userId))?.title, "Ana's Own Draft", "Ana's draft is kept");

      named = BEN;
      await mark(BEN.userId);
      await onSongs();
      await reload();
      await settle(800);
      assert.equal(await isOpen(), false, "Ben's reload opens nothing: Ana's draft is not his");
      await s.evaluate(`${addButton}.click()`);
      await until(`!!${editor}`, "Ben's New song editor");
      assert.deepEqual(await values(), { title: "", artist: "", chart: "" }, "Ben's + Add a song opens empty");
      assert.doesNotMatch(await editorText(), /Ana's Own Draft/, "with no word of Ana's draft");
      await fill("Title", "Ben's Own Draft");
      await tap(editor, "Cancel");
      await tap(ask, "Keep draft");
      assert.equal((await kept(BEN.userId))?.title, "Ben's Own Draft", "Ben's draft is kept for Ben");
      assert.equal((await kept(ANA.userId))?.title, "Ana's Own Draft", "and Ana's is as it was");

      await app.openMenu();
      await app.pick("Account");
      await until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the account sheet");
      await tap(`document.querySelector(".account-sheet")`, "Sign out");
      await until(`document.querySelector(".account-sheet")?.dataset.step === "sign-out"`, "the Sign out? ask (Ben has no other way back in)");
      await tap(`document.querySelector(".account-sheet")`, "Sign out");
      await until(`document.querySelector(".account-sheet")?.dataset.step === "start"`, "signed out");
      assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, "signed out, the sign-in wall has no close button");
      assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".shell-header")`), false, "signed out, nothing of the app shows behind the sign-in wall");
      assert.equal(await isOpen(), false, "and no editor");
      assert.deepEqual(
        await newSongKeys(),
        [draftKey(ANA.userId), draftKey(BEN.userId)].sort(),
        "Sign out removes no one's draft and stores none for the signed-out player",
      );
      await reload(false);
      await settle(800);
      assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, "a signed-out reload stays on the sign-in wall with no close button");
      assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".shell-header")`), false, "a signed-out reload shows nothing of the app behind the wall");
      assert.equal(await isOpen(), false, "a signed-out reload opens nothing");

      signedIn = true;
      named = ANA;
      await mark(ANA.userId);
      await reload();
      await until(`!!${editor}`, "Ana's New song editor, opened again by her reload");
      assert.equal(await value("Title"), "Ana's Own Draft", "Ana's reload opens her own draft, not Ben's");
      await clean();
      assert.equal((await kept(BEN.userId))?.title, "Ben's Own Draft", "Ana's Discard leaves Ben's draft");

      named = BEN;
      await mark(BEN.userId);
      await reload();
      await until(`!!${editor}`, "Ben's New song editor, opened again by his reload");
      assert.equal(await value("Title"), "Ben's Own Draft", "Ben's reload opens his own");
      await clean();
      assert.deepEqual(await newSongKeys(), [], "each Discard threw away only its own");
      named = ANA;
      await mark(ANA.userId);
      await reload();
    });

    await check(CASES[5], async () => {
      const title = "“Curly” ‘Quotes’ — Zoë’s café 🎸🎹";
      const artist = "The 🥁 “Made Up” Trio";
      const line = "[G]Paper boats “drift” down the [C]river 🎶 ‘slow’ ";
      const lines: string[] = ["VERSE 1"];
      while (lines.join("\n").length < 50000) lines.push(line);
      const chart = lines.join("\n").slice(0, 50000);
      assert.equal(chart.length, 50000, "a 50,000-character chart");
      await openAdd();
      await fill("Title", title);
      await fill("Artist", artist);
      await fill("Chart", chart);
      assert.equal((await kept(ANA.userId))?.chart.length, 50000, "the whole chart is kept");
      await reload();
      await until(`!!${editor}`, "the New song editor, opened again by the reload", 15000);
      const back = await values();
      assert.equal(back.title, title, "the title comes back exactly");
      assert.equal(back.artist, artist, "the artist comes back exactly");
      assert.equal(back.chart.length, 50000, "the chart comes back at 50,000 characters");
      assert.ok(back.chart === chart, "letter for letter");
      await clean();
    });

    await check(CASES[6], async () => {
      if (SHOTS) mkdirSync(SHOTS, { recursive: true });
      const problems: string[] = [];
      try {
        for (const width of [360, 390, 768, 1024, 1280]) {
          for (const theme of ["day", "stage"]) {
            await phone(width, width >= 1024 ? 800 : HEIGHT);
            await s.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
            await openAdd();
            await fill("Title", "Screen Fit Song");
            await fill("Chart", CHART);
            await tap(editor, "Cancel");
            await settle(300);
            const seen = await s.evaluate<{
              left: number;
              right: number;
              top: number;
              bottom: number;
              inner: number;
              innerH: number;
              scroll: number;
              buttons: { text: string; height: number; top: boolean; bg: string; color: string }[];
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
              return {
                left: box.left, right: box.right, top: box.top, bottom: box.bottom, inner: innerWidth, innerH: innerHeight, scroll: document.documentElement.scrollWidth,
                buttons: [...el.querySelectorAll("button")].map((b) => {
                  const r = b.getBoundingClientRect();
                  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                  return { text: b.textContent.trim(), height: r.height, top: hit === b || b.contains(hit), bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color };
                }),
                accent, onAccent,
              };
            })()`);
            const at = `${width} px ${theme}`;
            if (seen.left < 0 || seen.right > seen.inner + 0.5)
              problems.push(`${at}: the question runs off the side (${seen.left}..${seen.right} of ${seen.inner})`);
            if (seen.top < 0 || seen.bottom > seen.innerH + 0.5)
              problems.push(`${at}: the question is off the screen (${seen.top}..${seen.bottom} of ${seen.innerH})`);
            if (seen.scroll > seen.inner) problems.push(`${at}: the page scrolls sideways (${seen.scroll} > ${seen.inner})`);
            for (const button of seen.buttons) {
              if (button.height < 44) problems.push(`${at}: ${button.text} is ${button.height} px tall`);
              if (!button.top) problems.push(`${at}: ${button.text} is covered at its center`);
            }
            const keep = seen.buttons.find((button) => button.text === "Keep draft");
            if (!keep || keep.bg !== seen.accent || keep.color !== seen.onAccent)
              problems.push(`${at}: Keep draft is not in the accent colours (${js(keep)} vs ${seen.accent}/${seen.onAccent})`);
            if (SHOTS) await app.shot(join(SHOTS, `ask-${width}-${theme}.png`));
            await tap(ask, "Discard");
            await until(`!${editor}`, "the editor to close");
          }
        }
      } finally {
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
  console.log(`check:new-song-draft: ${failed} failed`);
  process.exit(1);
}
console.log("check:new-song-draft passed");
