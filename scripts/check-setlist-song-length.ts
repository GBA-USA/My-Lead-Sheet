import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { openSite } from "./chrome.ts";
import * as model from "../src/setlist-builder-model.ts";

/**
 * Setlist song length (cook setlist-song-length): each song row on a setlist shows that song's length as m:ss at the
 * row's end, left of Remove, and a song with no length reads "-:--" (aria-label "No length") in the warning colour at a
 * heavier weight. A song not on this phone shows neither. Screens: the builder (editable and read-only), a band
 * setlist, and a friend's shared setlist. The screens are the real components (`SetlistBuilder`, `BandSetlistView`,
 * `SharedSetlistsArea`) bundled with the app's CSS and run in headless Chrome at the site's origin.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

const CASES = [
  "L1 every row shows its length (builder, read-only builder, band setlist, shared setlist)",
  "L2 no length reads -:-- in the warning colour, heavier, named No length",
  "L3 500 seeded lengths (0, null, negative, NaN, 59.9, over 3600, ...) read m:ss or -:--, in the model and on the band screen",
  "L4 rows fit at every width: 360, 390, 768, 1024, 1280 px, light and dark, nothing clipped, 44 px hit boxes",
  "L5 a song not on this phone shows neither a length nor -:--",
  "L6 none missing shows no -:--; all missing shows -:-- on every row; the running total stays",
  "L7 old saved data: a song with no length field, or a text length, loads and reads -:--",
  "L8 a length added elsewhere, and a reorder from another phone, show with no reload or remount",
  "L9 the length is its own element, not a control, and the picker shows none",
] as const;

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
function must(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(what);
}

// ------------------------------------------------------------------ lengths, and how they travel into the page
type Sec = { t: "num"; v: number } | { t: "NaN" } | { t: "Inf" } | { t: "-Inf" } | { t: "null" } | { t: "absent" } | { t: "str"; v: string } | { t: "bool" };
type Spec = { sec: Sec; title?: string; gone?: boolean; id?: number };
const num = (v: number): Sec => ({ t: "num", v });
const NONE: Sec = { t: "null" };
const decode = (sec: Sec): unknown =>
  sec.t === "num" ? sec.v : sec.t === "NaN" ? NaN : sec.t === "Inf" ? Infinity : sec.t === "-Inf" ? -Infinity : sec.t === "null" ? null : sec.t === "str" ? sec.v : sec.t === "bool" ? true : undefined;

/** The oracle, written apart from the app: whole seconds as m:ss when there is at least one, else "-:--". */
const expected = (value: unknown) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) return "-:--";
  const whole = Math.floor(value);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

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
const SEED = 20261210;
const random = seeded(SEED);
const KINDS: (() => Sec)[] = [
  () => num(0),
  () => NONE,
  () => ({ t: "absent" }),
  () => num(-1 - Math.floor(random() * 500)),
  () => num(-random()),
  () => ({ t: "NaN" }),
  () => ({ t: "Inf" }),
  () => ({ t: "-Inf" }),
  () => num(59.9),
  () => num(0.4),
  () => num(1),
  () => num(3600 + Math.floor(random() * 4000) + random()),
  () => num(Math.floor(random() * 600)),
  () => num(random() * 600),
  () => ({ t: "str", v: String(Math.floor(random() * 400)) }),
  () => ({ t: "bool" }),
];
const SEEDED: Sec[] = Array.from({ length: 500 }, (_, i) => (i < KINDS.length ? KINDS[i]() : KINDS[Math.floor(random() * KINDS.length)]()));

// ------------------------------------------------------------------ the harness: the real screens in the page
const HARNESS = `
import "./src/styles.css";
import "./src/account.css";
import "./src/friends.css";
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { BandSetlistView } from "./src/band-setlist-view.tsx";
import { SetlistBuilder } from "./src/setlist-builder.tsx";
import { SharedSetlistsArea } from "./src/shared-setlists.ts";

const decode = (sec) =>
  sec.t === "num" ? sec.v : sec.t === "NaN" ? NaN : sec.t === "Inf" ? Infinity : sec.t === "-Inf" ? -Infinity : sec.t === "null" ? null : sec.t === "str" ? sec.v : sec.t === "bool" ? true : undefined;

const makeSong = (index, spec) => {
  const i = spec.id ?? index;
  const song = {
    ref: "local/" + (9000 + i), id: 9000 + i, title: spec.title ?? "Song " + (i + 1), artist: "Maple Trio",
    keyLabel: "A major", keyRoot: "A", keyMode: "major", keyNote: "", tempo: 96, tempoNote: "", timeSignature: "4/4",
    feel: "", sourceNote: "", atAGlance: "", howToPlay: "", practiceTip: "", body: [],
  };
  if (spec.sec.t !== "absent") song.officialRuntimeSec = decode(spec.sec);
  return song;
};

let reactRoot = null;
const errors = [];
let screen = null;
const noop = () => {};

function element(kind, specs) {
  const all = specs.map((spec, i) => ({ spec, song: makeSong(i, spec) }));
  const songs = all.filter((item) => !item.spec.gone).map((item) => item.song);
  const refs = all.map((item) => item.song.ref);
  if (kind === "builder" || kind === "builder-read") {
    const copy = kind === "builder-read" ? { id: "c1", canSendOn: true, from: { name: "Dana" }, link: true } : undefined;
    const setlists = [{ id: 4242, name: "Friday", songRefs: refs, ...(copy ? { copy } : {}) }];
    return h(SetlistBuilder, { target: { kind: "edit", id: 4242 }, setlists, songs, onCreated: noop, onClose: noop });
  }
  if (kind === "band") {
    const setlist = { setlistId: "s1", name: "Friday", songIds: refs.map((ref) => ref.split("/")[1]), tags: [], sharedBy: "u2", sharedByName: "Sam", sharedAt: 0, updatedAt: 0, rev: 1, sharedAs: "private", canSendOn: true, localId: null };
    const bandSongs = songs.map((song) => ({ songId: song.ref.split("/")[1], song }));
    return h("div", { className: "band-page" }, h(BandSetlistView, { bandId: "b1", bandName: "The Band", setlist, songs: bandSongs, packs: {}, gig: undefined, busy: false, onDownload: noop, onBack: noop, onCodeError: noop }));
  }
  const setlist = { id: 77, name: "Friday", songRefs: refs, copy: { id: "c2", canSendOn: true, from: { name: "Dana" } } };
  return h(SharedSetlistsArea, { userId: "u1", rows: [], friends: [setlist], songs, ready: true, offline: false, query: "", open: { kind: "friend", setlist }, onOpen: noop, onClose: noop });
}

const box = (el) => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
};
const union = (els) => {
  const boxes = els.map(box).filter((b) => b && b.width > 0);
  if (boxes.length === 0) return null;
  return { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)), top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) };
};

window.__H = {
  show(kind, specs, keep) {
    if (!keep || kind !== screen) {
      if (reactRoot) flushSync(() => reactRoot.unmount());
      document.body.innerHTML = '<div id="harness"></div>';
      reactRoot = createRoot(document.getElementById("harness"), { onUncaughtError: (error) => errors.push(String(error && error.stack || error).slice(0, 300)) });
    }
    screen = kind;
    flushSync(() => reactRoot.render(element(kind, specs)));
  },
  rows() {
    const list = document.querySelector(".setlist-builder-list, .band-setlist-songs");
    if (!list) return [];
    return [...list.children].map((li) => {
      const length = li.querySelectorAll(".setlist-song-length");
      const el = length[0] ?? null;
      const lines = li.querySelector(".song-row-lines");
      const text = li.querySelector(".setlist-builder-song") ?? (lines ? union([...lines.children].filter((child) => !child.classList.contains("setlist-song-length"))) : li.querySelector(".band-library-name"));
      const style = el ? getComputedStyle(el) : null;
      return {
        count: length.length,
        text: el ? el.textContent : null,
        label: el ? el.getAttribute("aria-label") : null,
        missing: el ? el.classList.contains("is-missing") : null,
        color: style ? style.color : null,
        weight: style ? Number(style.fontWeight) : null,
        clipped: el ? el.scrollWidth > el.clientWidth + 0.5 || el.scrollHeight > el.clientHeight + 0.5 : null,
        inside: el ? el.closest(".setlist-builder-song, .song-meta, .song-artist, .band-library-name, button, a, label") !== null : null,
        tag: el ? el.tagName : null,
        rowText: li.textContent,
        row: box(li),
        rowOverflow: li.scrollWidth > li.clientWidth + 0.5,
        length: box(el),
        textBox: text && text.getBoundingClientRect ? box(text) : text,
        handle: box(li.querySelector(".setlist-builder-handle")),
        remove: box(li.querySelector(".setlist-builder-remove")),
      };
    });
  },
  errors: () => errors.join(" | "),
  total() {
    return document.querySelector(".setlist-runtime-total")?.textContent?.trim() ?? null;
  },
  danger() {
    const probe = document.createElement("span");
    probe.style.color = "var(--danger)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  },
  viewport() {
    return { width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth };
  },
};
`;

const bundle = await build({
  stdin: { contents: HARNESS, resolveDir: root, loader: "tsx", sourcefile: "setlist-song-length-harness.tsx" },
  bundle: true,
  write: false,
  outdir: "harness-out",
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".woff2": "empty", ".woff": "empty", ".svg": "dataurl", ".png": "dataurl" },
  external: ["/fonts/*", "/*.woff2"],
  logLevel: "silent",
});
const harnessJs = bundle.outputFiles.find((file) => file.path.endsWith(".js"))!.text;
const harnessCss = bundle.outputFiles.find((file) => file.path.endsWith(".css"))?.text ?? "";

// ------------------------------------------------------------------ fixtures
type Kind = "builder" | "builder-read" | "band" | "shared";
const SCREENS: Kind[] = ["builder", "builder-read", "band", "shared"];
const LONG = "Down by the Old Lighthouse on the Windy Eastern Harbor Point";
const ALL_TIMED: Spec[] = [{ sec: num(195) }, { sec: num(242.7) }, { sec: num(59.9) }, { sec: num(3725), title: LONG }, { sec: num(61) }];
const MIX: Spec[] = [
  { sec: num(195) },
  { sec: NONE },
  { sec: num(0) },
  { sec: num(3725), title: LONG },
  { sec: { t: "NaN" } },
  { sec: num(-30) },
  { sec: num(240), gone: true },
  { sec: num(61) },
];
const ALL_MISSING: Spec[] = [{ sec: NONE }, { sec: num(0) }, { sec: { t: "absent" } }];
const OLD_SHAPE: Spec[] = [{ sec: { t: "absent" } }, { sec: { t: "str", v: "195" } }, { sec: num(200) }];
const runtimeOf = (specs: Spec[]) =>
  model.setlistRuntimeLabel(
    specs.map((_, i) => String(i)),
    (i) => {
      const spec = specs[Number(i)];
      const value = spec.gone ? undefined : decode(spec.sec);
      return typeof value === "number" ? value : null;
    },
  );

// ------------------------------------------------------------------ model cases (no browser)
const songLengthText = (model as Record<string, unknown>).songLengthText as ((sec: unknown) => string | null) | undefined;
const NO_LENGTH = (model as Record<string, unknown>).NO_LENGTH;
const NO_LENGTH_LABEL = (model as Record<string, unknown>).NO_LENGTH_LABEL;

let site: Awaited<ReturnType<typeof openSite>> | null = null;
try {
  site = await openSite(root, "check-setlist-song-length");
  const s = site;
  await s.send("Page.enable");
  await s.send("Runtime.enable");
  await s.send("DOM.enable");
  await s.send("Accessibility.enable");
  const sizes = async (width: number) =>
    s.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
  await sizes(390);
  // A plain text page at the site's origin (the service worker's script, opened as a document, not registered), so
  // storage works and only the harness's app CSS and script run. A 404 page would be an error document with no storage.
  await s.send("Page.navigate", { url: `${s.origin}/sw.js` });
  for (let i = 0; i < 100 && (await s.evaluate<string>("document.readyState")) !== "complete"; i += 1) await new Promise((r) => setTimeout(r, 50));
  // The app's index.html viewport line, so a phone width lays out at that width.
  await s.evaluate(`(() => { const meta = document.createElement("meta"); meta.name = "viewport"; meta.content = "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"; document.head.append(meta); })()`);
  await s.evaluate(`(() => { const style = document.createElement("style"); style.textContent = ${js(harnessCss)}; document.head.append(style); })()`);
  await s.evaluate(harnessJs);
  must(await s.evaluate<boolean>("typeof window.__H === 'object'"), "the harness loaded");

  type Row = {
    count: number;
    text: string | null;
    label: string | null;
    missing: boolean | null;
    color: string | null;
    weight: number | null;
    clipped: boolean | null;
    inside: boolean | null;
    tag: string | null;
    rowText: string;
    row: Box;
    rowOverflow: boolean;
    length: Box | null;
    textBox: Box | null;
    handle: Box | null;
    remove: Box | null;
  };
  type Box = { left: number; right: number; top: number; bottom: number; width?: number; height?: number };
  const show = (kind: Kind, specs: Spec[], keep = false) => s.evaluate(`window.__H.show(${js(kind)}, ${js(specs)}, ${keep})`);
  const rows = () => s.evaluate<Row[]>("window.__H.rows()");
  const total = () => s.evaluate<string | null>("window.__H.total()");
  const theme = (name: "day" | "stage") => s.evaluate(`document.documentElement.dataset.theme = ${js(name)}`);
  const axName = async (selector: string) => {
    const { root: doc } = await s.send("DOM.getDocument", { depth: 0 });
    const { nodeId } = await s.send("DOM.querySelector", { nodeId: doc.nodeId, selector });
    must(nodeId, `no node for ${selector}`);
    const { nodes } = await s.send("Accessibility.getPartialAXTree", { nodeId, fetchRelatives: false });
    return (nodes[0]?.name?.value ?? "") as string;
  };
  /** The rows a screen should show for `specs`: the length text, or null for a song not on this phone. */
  const want = (specs: Spec[]) => specs.map((spec) => (spec.gone ? null : expected(decode(spec.sec))));
  const lengths = (got: Row[]) => got.map((row) => (row.count === 0 ? null : row.text));

  await check(CASES[0], async () => {
    for (const kind of SCREENS) {
      await show(kind, ALL_TIMED);
      const got = await rows();
      if (got.length !== ALL_TIMED.length) {
        const page = await s.evaluate<string>(`document.body.innerText.replace(/\\s+/g, " ").slice(0, 160)`);
        must(false, `${kind}: ${got.length} rows, want ${ALL_TIMED.length}; the page reads ${js(page)}; errors ${await s.evaluate<string>("window.__H.errors()")}`);
      }
      must(js(lengths(got)) === js(want(ALL_TIMED)), `${kind}: lengths ${js(lengths(got))}, want ${js(want(ALL_TIMED))}`);
      for (const [i, row] of got.entries()) {
        must(row.count === 1, `${kind} row ${i + 1}: ${row.count} length elements`);
        must(row.length && row.textBox && row.length.left >= row.textBox.right - 0.5, `${kind} row ${i + 1}: the length is not right of the song text`);
        if (kind === "builder") must(row.remove && row.length && row.length.right <= row.remove.left + 0.5, `builder row ${i + 1}: the length is not left of Remove`);
      }
    }
  });

  await check(CASES[1], async () => {
    must(NO_LENGTH === "-:--" && NO_LENGTH_LABEL === "No length", `model words: ${js([NO_LENGTH, NO_LENGTH_LABEL])}`);
    for (const name of ["day", "stage"] as const) {
      await theme(name);
      const danger = await s.evaluate<string>("window.__H.danger()");
      for (const kind of SCREENS) {
        await show(kind, MIX);
        const got = await rows();
        must(js(lengths(got)) === js(want(MIX)), `${kind} ${name}: lengths ${js(lengths(got))}, want ${js(want(MIX))}`);
        const present = got.filter((row) => row.count === 1 && row.text !== "-:--");
        const missing = got.filter((row) => row.text === "-:--");
        must(missing.length === 4 && present.length === 3, `${kind} ${name}: ${missing.length} missing, ${present.length} timed`);
        for (const row of missing) {
          must(row.missing && row.label === "No length", `${kind} ${name}: a -:-- row is marked ${js([row.missing, row.label])}`);
          must(row.color === danger, `${kind} ${name}: -:-- colour ${row.color}, warning token ${danger}`);
          must(row.weight! > present[0].weight!, `${kind} ${name}: -:-- weight ${row.weight} not heavier than ${present[0].weight}`);
        }
        for (const row of present) must(!row.missing && row.color !== danger, `${kind} ${name}: a timed length looks missing (${row.color})`);
        must((await axName(".setlist-song-length.is-missing")) === "No length", `${kind} ${name}: -:-- has no accessible name No length`);
      }
    }
    await theme("stage");
  });

  await check(CASES[2], async () => {
    must(typeof songLengthText === "function", "songLengthText is exported from src/setlist-builder-model.ts");
    const shape = /^(\d+:[0-5]\d|-:--)$/;
    for (const [i, sec] of SEEDED.entries()) {
      const value = decode(sec);
      const got = songLengthText!(value) ?? NO_LENGTH;
      must(got === expected(value) && shape.test(String(got)), `seed ${SEED} #${i} ${js(sec)}: ${got}, want ${expected(value)}`);
    }
    for (const [value, text] of [[0, "-:--"], [null, "-:--"], [-5, "-:--"], [NaN, "-:--"], [59.9, "0:59"], [3725, "62:05"], [3600, "60:00"], [0.4, "-:--"]] as const)
      must((songLengthText!(value) ?? NO_LENGTH) === text, `${value} reads ${songLengthText!(value)}, want ${text}`);
    const specs = SEEDED.map((sec) => ({ sec }));
    await show("band", specs);
    const got = await rows();
    must(got.length === 500, `band screen shows ${got.length} rows`);
    const bad = got.map((row, i) => [i, row.text, expected(decode(SEEDED[i]))] as const).filter(([, text, want]) => text !== want);
    must(bad.length === 0, `band screen: ${bad.length} rows differ, first ${js(bad[0])} (seed ${SEED})`);
  });

  await check(CASES[3], async () => {
    const problems: string[] = [];
    let measured = 0;
    for (const width of [360, 390, 768, 1024, 1280]) {
      await sizes(width);
      for (const name of ["day", "stage"] as const) {
        await theme(name);
        for (const kind of SCREENS) {
          await show(kind, MIX);
          const where = `${kind} ${width}px ${name}`;
          const view = await s.evaluate<{ width: number; scroll: number }>("window.__H.viewport()");
          if (view.scroll > view.width) problems.push(`${where}: page scrolls sideways ${view.scroll} > ${view.width}`);
          const got = await rows();
          measured += got.length;
          if (got.length !== MIX.length) problems.push(`${where}: ${got.length} rows, want ${MIX.length}`);
          for (const [i, row] of got.entries()) {
            const at = `${where} row ${i + 1}`;
            if (row.rowOverflow) problems.push(`${at}: row overflows`);
            if (row.row.right > width + 0.5) problems.push(`${at}: row past the screen edge`);
            if (row.count !== (MIX[i].gone ? 0 : 1)) problems.push(`${at}: ${row.count} length elements`);
            if (row.count === 1) {
              const l = row.length!;
              if (row.clipped) problems.push(`${at}: length clipped`);
              if (!(l.width! > 0 && l.height! > 0)) problems.push(`${at}: length not shown`);
              if (l.left < row.row.left - 0.5 || l.right > row.row.right + 0.5) problems.push(`${at}: length outside its row`);
              if (row.textBox && l.left < row.textBox.right - 0.5) problems.push(`${at}: length overlaps the song text`);
              if (row.remove && l.right > row.remove.left + 0.5) problems.push(`${at}: length overlaps Remove`);
            }
            for (const [part, b] of [["handle", row.handle], ["Remove", row.remove]] as const)
              if (b && (b.width! < 44 || b.height! < 44)) problems.push(`${at}: ${part} ${b.width}x${b.height}, under 44 px`);
            if (kind === "builder" && !(row.handle && row.remove)) problems.push(`${at}: no handle or Remove`);
          }
        }
      }
    }
    await sizes(390);
    await theme("stage");
    must(problems.length === 0, `${problems.length} problems, first: ${problems.slice(0, 3).join("; ")}`);
    must(measured === 5 * 2 * SCREENS.length * MIX.length, `measured ${measured} rows`);
  });

  await check(CASES[4], async () => {
    for (const kind of SCREENS) {
      await show(kind, MIX);
      const got = await rows();
      const gone = got[6];
      must(got.every((row, i) => i === 6 || row.count === 1), `${kind}: the songs on this phone show ${js(got.map((row) => row.count))} length elements`);
      must(gone && gone.count === 0, `${kind}: the song not on this phone shows ${gone?.count} length elements (${gone?.text})`);
      must(!gone.rowText.includes("-:--") && !/\d:\d\d/.test(gone.rowText), `${kind}: the song not on this phone reads ${js(gone.rowText)}`);
    }
  });

  await check(CASES[5], async () => {
    for (const kind of SCREENS) {
      await show(kind, ALL_TIMED);
      let got = await rows();
      must(got.every((row) => row.count === 1 && row.text !== "-:--" && !row.missing), `${kind}: an all-timed setlist shows -:--`);
      must((await total()) === runtimeOf(ALL_TIMED), `${kind}: total ${await total()}, want ${runtimeOf(ALL_TIMED)}`);
      await show(kind, ALL_MISSING);
      got = await rows();
      must(got.every((row) => row.text === "-:--" && row.missing), `${kind}: all missing reads ${js(lengths(got))}`);
      must((await total()) === "3 songs untimed", `${kind}: total ${await total()}`);
      await show(kind, MIX);
      must((await total()) === runtimeOf(MIX), `${kind}: total ${await total()}, want ${runtimeOf(MIX)}`);
    }
  });

  await check(CASES[6], async () => {
    for (const kind of SCREENS) {
      await show(kind, OLD_SHAPE);
      must(js(lengths(await rows())) === js(["-:--", "-:--", "3:20"]), `${kind}: old data reads ${js(lengths(await rows()))}`);
    }
  });

  await check(CASES[7], async () => {
    for (const kind of SCREENS) {
      await show(kind, [{ sec: NONE }, { sec: num(61) }, { sec: num(240) }]);
      await s.evaluate(`document.querySelector(".setlist-builder-list, .band-setlist-songs").dataset.mark = "kept"`);
      // Another screen adds song 1's length: the same mounted list shows it.
      await show(kind, [{ sec: num(195) }, { sec: num(61) }, { sec: num(240) }], true);
      must(js(lengths(await rows())) === js(["3:15", "1:01", "4:00"]), `${kind}: after a length is added ${js(lengths(await rows()))}`);
      // The length is taken away again, twice in a row: -:-- comes back, once.
      await show(kind, [{ sec: NONE }, { sec: num(61) }, { sec: num(240) }], true);
      await show(kind, [{ sec: NONE }, { sec: num(61) }, { sec: num(240) }], true);
      must(js(lengths(await rows())) === js(["-:--", "1:01", "4:00"]), `${kind}: after a length is removed ${js(lengths(await rows()))}`);
      // Another phone reorders the same songs: each length stays with its song.
      await show(kind, [{ id: 2, sec: num(240) }, { id: 0, sec: NONE }, { id: 1, sec: num(61) }], true);
      must(js(lengths(await rows())) === js(["4:00", "-:--", "1:01"]), `${kind}: after a reorder ${js(lengths(await rows()))}`);
      must((await s.evaluate<string>(`document.querySelector(".setlist-builder-list, .band-setlist-songs")?.dataset.mark ?? ""`)) === "kept", `${kind}: the list remounted`);
    }
  });

  await check(CASES[8], async () => {
    for (const kind of SCREENS) {
      await show(kind, MIX);
      const got = await rows();
      for (const row of got.filter((r) => r.count === 1)) must(row.inside === false && row.tag === "SPAN", `${kind}: the length sits inside a song text or control element (${row.tag})`);
      const before = await s.evaluate<string>("location.href + '|' + document.body.innerHTML.length");
      await s.evaluate(`document.querySelector(".setlist-song-length.is-missing").click()`);
      must((await s.evaluate<string>("location.href + '|' + document.body.innerHTML.length")) === before, `${kind}: tapping -:-- changed the page`);
    }
    await show("builder", MIX);
    const opened = await s.evaluate<boolean>(`(() => { const add = [...document.querySelectorAll(".setlist-builder-footer button")].find((b) => b.textContent.trim() === "+ Add songs"); if (!add) return false; add.click(); return true; })()`);
    must(opened, "the builder has an Add songs button");
    await new Promise((r) => setTimeout(r, 50));
    const picker = await s.evaluate<{ rows: number; lengths: number }>(`({ rows: document.querySelectorAll(".setlist-picker-row").length, lengths: document.querySelectorAll(".setlist-song-length").length })`);
    must(picker.rows > 0 && picker.lengths === 0, `the picker shows ${picker.lengths} lengths over ${picker.rows} rows`);
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
} finally {
  await site?.close();
}

for (const name of CASES) if (!ran.has(name)) {
  failed += 1;
  console.log(`FAIL ${name}: did not run`);
}
console.log(failed === 0 ? `ok   setlist song length: ${CASES.length} cases` : `FAIL setlist song length: ${failed} failing`);
process.exit(failed === 0 ? 0 : 1);
