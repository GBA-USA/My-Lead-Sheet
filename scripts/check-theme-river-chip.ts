import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { Song } from "../src/types.ts";
import { returningPhone } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * A5 theme-river-chip (PLAN section 3 A5, section 4.4; Terry's card t1381s6568). My Songs rows carry a right-side
 * chip: `keyName(song)` from src/search.ts, then ` · `, then the tempo number.
 *
 * C1 the 4.4 table: each built-in song's chip, rendered by `SongRowText` with `chip` and read off the real My Songs
 *    page at 360 px, equals the table.
 * C2 missing parts: no tempo gives the key alone, no key root gives the tempo alone (a blank or minor-only key never
 *    shows `m`), neither gives no chip element at all, and that row's markup is the plain row's.
 * C3 fit: at 360 px in all five themes every My Songs row, song 13 (the 47-character key label) among them, and a
 *    60-character title beside the widest chip (`F#m · 240`) keep the chip whole, inside the row and the screen, on
 *    one line, beside the text and not over it, with no overflow.
 * C4 callers unchanged: `SongRowText` without `chip` (the 5 `facts` callers, and the plain row) renders byte for byte
 *    what it rendered at the base (0febf86), and only the two My Songs rows in library-lists.tsx pass `chip`.
 * C5 colours and shape: the chip paints `--chip` with `--chip-text` in every theme, as a full pill, and its text reads
 *    at 4.5:1 or more on the tile it sits on.
 * C6 transitions: search typed then cleared, My Songs to Setlists and back, and a theme flip stage → day → stage keep
 *    each row's chip text equal to the table, and Setlists' `facts` rows never gain a chip.
 * C2b a padded key root shows trimmed (`A · 116`), and a tempo of 0 counts as no tempo.
 * C7 the C3 fit and C5 pill at 390, 768, 1024, 1280 and 1440 px in all five themes, with the chip on the row's right
 *    edge, and a held band song's `button.song-row` probe at those widths and at 360.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const THEMES = ["stage", "day", "cb-rg", "cb-by", "contrast"] as const;

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

/** PLAN 4.4, MEASURED over the 15 built-in songs (q chip-keyname-rule). */
const TABLE: Record<number, string> = {
  1: "A · 116",
  2: "A · 102",
  3: "Eb · 76",
  4: "D · 162",
  5: "Em",
  6: "C · 90",
  7: "E · 101",
  8: "Bb · 104",
  9: "A · 68",
  10: "C · 78",
  11: "F#m · 73",
  13: "A",
  14: "F# · 100",
  15: "E · 121",
  16: "G · 149",
};

/**
 * sha256 of every no-`chip` rendering below (`facts` with each title class, and the plain row) over the built-in songs
 * and the edge songs, MEASURED at the base 0febf86 by this check before src/song-row.tsx changed.
 */
const BASE_PLAIN_SHA = "7a31abcf02ac3794ee69495dddb58e64692ac3fb091d7f3c6cd50b3820fc27b8";
/** Two of those renderings in full, so a reader sees what the hash pins. */
const BASE_FACTS_1 = '<span class="song-title">Fire Away</span><span class="song-artist">Chris Stapleton</span><span class="song-meta"><span class="song-key">A major</span><span> · ~116 bpm</span></span>';

// ---------------------------------------------------------------- render SongRowText in node

const library = JSON.parse(readFileSync(join(root, "scripts/fixtures/seed-15.json"), "utf8")) as { songs: Song[] };
const builtIn = library.songs;
const out = mkdtempSync(join(tmpdir(), "check-theme-river-chip-"));
type Render = (song: object, props: Record<string, unknown>) => string;
let render: Render;
try {
  const entry = `
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import { SongRowText } from "./src/song-row.tsx";
    export const render = (song, props) => renderToStaticMarkup(createElement(SongRowText, { song, ...props }));
  `;
  await build({
    stdin: { contents: entry, resolveDir: root, loader: "tsx" },
    bundle: true,
    format: "cjs",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    outfile: join(out, "song-row.cjs"),
    logLevel: "silent",
  });
  render = (createRequire(import.meta.url)(join(out, "song-row.cjs")) as { render: Render }).render;
} finally {
  rmSync(out, { recursive: true, force: true });
}

const chipOf = (html: string) => [...html.matchAll(/<span class="song-chip"[^>]*>([^<]*)<\/span>/g)].map((m) => m[1]);
const edge = (id: number, over: Partial<Song>): Song => ({ ...builtIn[0], id, ref: `local/${id}`, title: `Edge ${id}`, artist: "Probe Band", ...over }) as Song;
const EDGES = {
  noTempo: edge(901, { keyRoot: "G", keyMode: "minor", keyLabel: "G minor", tempo: null }),
  noKey: edge(902, { keyRoot: "", keyMode: "major", keyLabel: "", tempo: 96 }),
  noKeyMinor: edge(903, { keyRoot: "", keyMode: "minor", keyLabel: "minor", tempo: 88 }),
  blankKey: edge(904, { keyRoot: "  ", keyMode: "major", keyLabel: "", tempo: 120 }),
  neither: edge(905, { keyRoot: "", keyMode: "minor", keyLabel: "", tempo: null }),
  widest: edge(906, { title: "Down by the Old Lighthouse on the Windy Eastern Harbor Point", keyRoot: "F#", keyMode: "minor", keyLabel: "F# minor", tempo: 240 }),
  tempoZeroish: edge(907, { keyRoot: "Ab", keyMode: "major", keyLabel: "Ab major", tempo: 40 }),
};

// C1: the table, from the component.
for (const song of builtIn) {
  const chips = chipOf(render(song, { chip: true }));
  check(chips.length === 1 && chips[0] === TABLE[song.id], `C1 song ${song.id} chip ${js(chips)} equals the 4.4 table ${js(TABLE[song.id])}`);
}
check(builtIn.length === Object.keys(TABLE).length && builtIn.every((song) => song.id in TABLE), `C1 the built-in library is the table's 15 songs (${builtIn.length})`);

// C2: the missing parts.
const want: Record<keyof typeof EDGES, string | null> = {
  noTempo: "Gm",
  noKey: "96",
  noKeyMinor: "88",
  blankKey: "120",
  neither: null,
  widest: "F#m · 240",
  tempoZeroish: "Ab · 40",
};
for (const [name, song] of Object.entries(EDGES) as [keyof typeof EDGES, Song][]) {
  const html = render(song, { chip: true });
  const chips = chipOf(html);
  const expected = want[name];
  check(expected === null ? chips.length === 0 && !html.includes("song-chip") : chips.length === 1 && chips[0] === expected, `C2 ${name}: chip ${js(chips)}, want ${expected === null ? "no chip element" : js(expected)}`);
}
check(render(EDGES.neither, { chip: true }) === render(EDGES.neither, {}), "C2 neither: the row's markup is the plain row's, no empty wrapper");
check(Math.max(...Object.values(want).filter((text) => text !== null).map((text) => text!.length)) <= 9, "C2 no chip here is longer than PLAN 4.4's longest possible, 9 characters");

// C2b (fix round 1): a padded key root shows trimmed, and a tempo of 0 counts as no tempo. Kept out of EDGES so the C4
// base hash, measured over EDGES, stays the base's.
const ODD = {
  paddedKey: [edge(911, { keyRoot: " A ", keyMode: "major", keyLabel: "A major", tempo: 116 }), "A · 116"],
  paddedMinor: [edge(912, { keyRoot: "F# ", keyMode: "minor", keyLabel: "F# minor", tempo: null }), "F#m"],
  tempoZero: [edge(913, { keyRoot: "A", keyMode: "major", keyLabel: "A major", tempo: 0 }), "A"],
  tempoZeroNoKey: [edge(914, { keyRoot: "", keyMode: "major", keyLabel: "", tempo: 0 }), null],
} as const satisfies Record<string, [Song, string | null]>;
for (const [name, [song, expected]] of Object.entries(ODD)) {
  const html = render(song, { chip: true });
  const chips = chipOf(html);
  check(expected === null ? html === render(song, {}) : chips.length === 1 && chips[0] === expected, `C2b ${name}: chip ${js(chips)}, want ${expected === null ? "the plain row" : js(expected)}`);
}

// C4: every no-chip rendering is the base's, byte for byte.
const plainSongs = [...builtIn, ...Object.values(EDGES)];
const plain = plainSongs.flatMap((song) => [
  render(song, {}),
  render(song, { facts: true }),
  render(song, { facts: true, titleClass: "band-library-name" }),
  render(song, { chip: false, facts: true }),
]);
const plainSha = createHash("sha256").update(plain.join("\n")).digest("hex");
check(plainSha === BASE_PLAIN_SHA, `C4 ${plain.length} no-chip renderings hash to the base's: ${plainSha}`);
check(render(builtIn[0], { facts: true }) === BASE_FACTS_1, "C4 song 1 with facts renders the base's markup in full");
check(plain.every((html) => !html.includes("song-chip")), "C4 no no-chip rendering carries a chip");

// C4: only the two My Songs rows pass `chip`; the facts callers are the base's lines.
const sources = ["src/library-lists.tsx", "src/band-library.tsx", "src/band-setlist-view.tsx", "src/setlist-builder.tsx"].map((file) => ({ file, text: readFileSync(join(root, file), "utf8") }));
const calls = sources.flatMap(({ file, text }) => [...text.matchAll(/<SongRowText\b[^>]*\/>/g)].map((m) => ({ file, call: m[0] })));
const chipCalls = calls.filter(({ call }) => /\bchip\b/.test(call));
check(chipCalls.length === 2 && chipCalls.every(({ file, call }) => file === "src/library-lists.tsx" && call === "<SongRowText song={song} chip />"), `C4 only My Songs rows pass chip: ${js(chipCalls)}`);
const FACTS_CALLS = [
  "src/band-library.tsx <SongRowText song={item.song} facts titleClass=\"band-library-name\" />",
  "src/band-setlist-view.tsx <SongRowText song={song.song} facts titleClass=\"band-library-name\" />",
  "src/library-lists.tsx <SongRowText song={song} facts />",
  "src/setlist-builder.tsx <SongRowText song={song} facts />",
  "src/setlist-builder.tsx <SongRowText song={song} facts />",
];
const factsCalls = calls.filter(({ call }) => /\bfacts\b/.test(call)).map(({ file, call }) => `${file} ${call}`).sort();
check(js(factsCalls) === js(FACTS_CALLS), `C4 the 5 facts callers are the base's lines: ${factsCalls.length}`);

// ---------------------------------------------------------------- the real page at 360 px

type RowRead = { id: number | null; title: string; chip: string | null; chips: number; fits: string[] };
/** Reads every `.song-row` under `scope`: its chip text, and every way the row could fail to fit. */
const readRows = (scope: string) => `(() => {
  const vw = document.documentElement.clientWidth;
  return [...document.querySelectorAll(${js(scope)})].map((row) => {
    const chips = row.querySelectorAll(".song-chip");
    const chip = chips[0] || null;
    const href = row.getAttribute("href") || "";
    const id = /song\\/(\\d+)/.exec(href);
    const r = row.getBoundingClientRect();
    const fits = [];
    if (row.scrollWidth > row.clientWidth + 0.5) fits.push("row overflows " + row.scrollWidth + ">" + row.clientWidth);
    if (r.right > vw + 0.5 || r.left < -0.5) fits.push("row past the screen");
    for (const el of row.querySelectorAll("*")) {
      const e = el.getBoundingClientRect();
      if (e.width && (e.right > r.right + 0.5 || e.left < r.left - 0.5)) fits.push(el.className + " past the row");
    }
    if (chip) {
      const c = chip.getBoundingClientRect();
      const style = getComputedStyle(chip);
      const lh = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.3;
      if (c.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) > lh * 1.5) fits.push("chip wraps");
      if (chip.scrollWidth > chip.clientWidth + 0.5) fits.push("chip text clipped");
      for (const text of row.querySelectorAll(".song-title, .song-artist, .song-copy-note")) {
        const t = text.getBoundingClientRect();
        if (t.width && t.right > c.left + 0.5 && t.left < c.right && t.bottom > c.top && t.top < c.bottom) fits.push(text.className + " under the chip");
      }
    }
    return { id: id ? Number(id[1]) : null, title: row.querySelector(".song-title")?.textContent || "", chip: chip ? chip.textContent : null, chips: chips.length, fits };
  });
})()`;

const site = await openSite(root, "check-theme-river-chip");
await returningPhone(site);
try {
  await site.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await site.send("Page.enable");
  const settle = (ms = 100) => new Promise((done) => setTimeout(done, ms));
  const until = async (expression: string, what: string) => {
    for (const end = Date.now() + 15000; Date.now() < end; await settle(50)) if (await site.evaluate<boolean>(expression)) return;
    throw new Error(`timed out waiting for ${what}`);
  };
  const theme = async (name: string) => {
    await site.evaluate(`document.documentElement.dataset.theme = ${js(name)}`);
    await settle();
  };
  const tableHolds = (rows: RowRead[], what: string) => {
    const wrong = rows.filter((row) => row.id === null || row.chips !== 1 || row.chip !== TABLE[row.id]);
    check(rows.length > 0 && wrong.length === 0, `${what}: ${rows.length} rows, chip text equals the 4.4 table${wrong.length ? `; wrong ${js(wrong.map(({ id, chip, chips }) => ({ id, chip, chips })))}` : ""}`);
  };

  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
  await until(`document.readyState === "complete" && document.querySelectorAll(".song-list a.song-row").length >= 15`, "My Songs rows");
  await until(`document.fonts.status === "loaded"`, "the fonts to load");

  // C1 on the page.
  const rows = await site.evaluate<RowRead[]>(readRows(".song-list a.song-row"));
  tableHolds(rows, "C1 My Songs at 360 px");
  check(js(rows.map((row) => row.id).sort((a, b) => a! - b!)) === js(builtIn.map((song) => song.id).sort((a, b) => a - b)), "C1 every built-in song has its row");

  // C3: probe rows from the real component, appended to the real list, beside the built-in rows.
  const probes = [EDGES.widest, EDGES.noTempo, EDGES.noKey, EDGES.neither].map((song) => `<li data-chip-probe><a class="song-row" href="#/song/${song.id}">${render(song, { chip: true })}</a></li>`).join("");
  await site.evaluate(`document.querySelector(".song-list").insertAdjacentHTML("beforeend", ${js(probes)})`);
  for (const name of THEMES) {
    await theme(name);
    const all = await site.evaluate<RowRead[]>(readRows(".song-list a.song-row"));
    const song13 = all.find((row) => row.id === 13);
    const bad = all.filter((row) => row.fits.length);
    check(!!song13 && song13.chip === "A" && song13.fits.length === 0, `C3 ${name} 360 px: song 13 (47-char label) row fits, chip ${js(song13?.chip)}${song13?.fits.length ? ` ${js(song13.fits)}` : ""}`);
    check(bad.length === 0, `C3 ${name} 360 px: all ${all.length} rows (15 built-in, 4 probes) fit${bad.length ? `; ${js(bad.map(({ id, fits }) => ({ id, fits })))}` : ""}`);
    const widest = all.find((row) => row.id === EDGES.widest.id);
    check(widest?.chip === "F#m · 240" && widest.fits.length === 0, `C3 ${name} 360 px: a 60-char title beside the widest chip "F#m · 240" fits`);
    const neither = all.find((row) => row.id === EDGES.neither.id);
    check(neither?.chips === 0, `C2 ${name} page: the neither row shows no chip`);
  }

  // C5: colours, pill and contrast.
  type Paint = { bg: string; color: string; chip: string; chipText: string; radius: number; height: number; tile: string; ground: string };
  const lum = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const parse = (text: string) => (/rgba?\(([^)]+)\)/.exec(text)?.[1].split(/[,\s/]+/).filter(Boolean).map(Number) ?? [0, 0, 0, 0]);
  const over = (top: number[], under: number[]) => {
    const a = top[3] ?? 1;
    return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a));
  };
  for (const name of THEMES) {
    await theme(name);
    const paint = await site.evaluate<Paint>(`(() => {
      const chip = document.querySelector('.song-list a.song-row[href*="/1"] .song-chip') || document.querySelector(".song-list .song-chip");
      const row = chip.closest(".song-row");
      const probe = document.createElement("span");
      document.body.append(probe);
      const resolve = (value) => { probe.style.color = ""; probe.style.color = value; return getComputedStyle(probe).color; };
      const root = getComputedStyle(document.documentElement);
      const s = getComputedStyle(chip);
      const ground = getComputedStyle(document.querySelector(".app") || document.body).backgroundColor;
      const out = { bg: s.backgroundColor, color: s.color, chip: resolve(root.getPropertyValue("--chip").trim()), chipText: resolve(root.getPropertyValue("--chip-text").trim()), radius: parseFloat(s.borderTopLeftRadius), height: chip.getBoundingClientRect().height, tile: getComputedStyle(row).backgroundColor, ground: resolve(root.getPropertyValue("--bg").trim()) };
      probe.remove();
      return out;
    })()`);
    check(paint.bg === paint.chip && paint.color === paint.chipText, `C5 ${name}: chip fill ${paint.bg} is --chip ${paint.chip}, text ${paint.color} is --chip-text ${paint.chipText}`);
    check(paint.radius >= paint.height / 2 - 0.5, `C5 ${name}: chip is a full pill (radius ${paint.radius} for height ${paint.height.toFixed(1)})`);
    const tile = over(parse(paint.tile), parse(paint.ground));
    const fill = over(parse(paint.bg), tile);
    const ink = over(parse(paint.color), fill);
    const [hi, lo] = [lum(ink), lum(fill)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    check(ratio >= 4.5, `C5 ${name}: chip text on its fill over the tile reads ${ratio.toFixed(2)}:1 (need 4.5)`);
  }
  await site.evaluate(`document.querySelectorAll("[data-chip-probe]").forEach((el) => el.remove())`);

  // C6: transitions.
  await theme("stage");
  const typeSearch = (text: string) => site.evaluate(`(() => {
    const input = document.querySelector('input.search-box[aria-label="Search songs"]') || document.querySelector('input[aria-label="Search songs"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(input, ${js(text)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await typeSearch("a");
  await until(`!!document.querySelector(".search-group .song-row")`, "search groups");
  tableHolds(await site.evaluate<RowRead[]>(readRows(".search-group a.song-row")), "C6 search typed: My Songs group rows");
  await typeSearch("");
  await until(`!document.querySelector(".search-group") && document.querySelectorAll(".song-list a.song-row").length >= 15`, "the plain list again");
  tableHolds(await site.evaluate<RowRead[]>(readRows(".song-list a.song-row")), "C6 search cleared");

  await site.evaluate(`location.hash = "#/setlists"`);
  await until(`!!document.querySelector(".setlists-new-btn")`, "Setlists");
  const setlistRows = await site.evaluate<{ chips: number; metas: number }>(`({ chips: document.querySelectorAll(".setlists .song-chip").length, metas: document.querySelectorAll(".setlists .song-meta").length })`);
  check(setlistRows.chips === 0, `C6 Setlists' facts rows show no chip (${setlistRows.metas} facts lines, ${setlistRows.chips} chips)`);
  await site.evaluate(`location.hash = "#/songs"`);
  await until(`document.querySelectorAll(".song-list a.song-row").length >= 15`, "My Songs again");
  tableHolds(await site.evaluate<RowRead[]>(readRows(".song-list a.song-row")), "C6 Setlists and back");

  for (const name of ["day", "stage"]) {
    await theme(name);
    tableHolds(await site.evaluate<RowRead[]>(readRows(".song-list a.song-row")), `C6 theme flipped to ${name}`);
  }

  // C7 (fix round 1): the C3 fit and the C5 pill at REVIEW.md's default widths, plus a held band song's
  // `button.song-row` (library-lists.tsx), which C3 never read. 360 is here for the button row only.
  const buttonSong = edge(921, { title: EDGES.widest.title, keyRoot: "F#", keyMode: "minor", keyLabel: "F# minor", tempo: 240 });
  const buttonProbe = `<li data-chip-probe><button type="button" class="song-row" data-probe-id="${buttonSong.id}">${render(buttonSong, { chip: true })}</button></li>`;
  type Side = { id: number | null; tag: string; side: string[] };
  /** Where the chip sits: on the right edge of the row's content box, beside the text, a full pill. */
  const readSides = `(() => [...document.querySelectorAll(".song-list .song-row")].map((row) => {
    const chip = row.querySelector(".song-chip");
    const href = /song\\/(\\d+)/.exec(row.getAttribute("href") || "");
    const id = href ? Number(href[1]) : row.dataset.probeId ? Number(row.dataset.probeId) : null;
    const side = [];
    if (chip) {
      const r = row.getBoundingClientRect();
      const s = getComputedStyle(row);
      const c = chip.getBoundingClientRect();
      const inner = r.right - parseFloat(s.borderRightWidth) - parseFloat(s.paddingRight);
      if (Math.abs(c.right - inner) > 1) side.push("chip right " + c.right.toFixed(1) + " not at the row's inner edge " + inner.toFixed(1));
      const text = row.querySelector(".song-row-text");
      if (!text) side.push("no .song-row-text");
      else if (text.getBoundingClientRect().right > c.left + 0.5) side.push("text not left of the chip");
      if (c.top < r.top || c.bottom > r.bottom) side.push("chip outside the row's height");
      if (parseFloat(getComputedStyle(chip).borderTopLeftRadius) < c.height / 2 - 0.5) side.push("chip not a full pill");
    }
    return { id, tag: row.tagName.toLowerCase(), side };
  }))()`;
  for (const width of [360, 390, 768, 1024, 1280, 1440]) {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
    await site.evaluate(`document.querySelector(".song-list").insertAdjacentHTML("beforeend", ${js(probes + buttonProbe)})`);
    await until(`document.documentElement.clientWidth === ${width}`, `the ${width} px viewport`);
    for (const name of THEMES) {
      await theme(name);
      const all = await site.evaluate<RowRead[]>(readRows(".song-list .song-row"));
      const sides = await site.evaluate<Side[]>(readSides);
      const button = sides.find((row) => row.tag === "button");
      const bad = all.map((row, i) => ({ id: sides[i].id, tag: sides[i].tag, fits: [...row.fits, ...sides[i].side] })).filter((row) => row.fits.length);
      check(all.length === 20 && bad.length === 0, `C7 ${name} ${width} px: all ${all.length} rows (15 built-in, 4 probes, 1 button row) fit, chip on the right as a pill${bad.length ? `; ${js(bad)}` : ""}`);
      check(button?.id === buttonSong.id && all[sides.indexOf(button)].chip === "F#m · 240", `C7 ${name} ${width} px: the button.song-row (band song) shows "F#m · 240"`);
    }
    await site.evaluate(`document.querySelectorAll("[data-chip-probe]").forEach((el) => el.remove())`);
  }
} catch (error) {
  check(false, `page: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
} finally {
  await site.close();
}

console.log(failures ? `theme-river-chip: ${failures} FAIL` : "theme-river-chip: all ok");
process.exit(failures ? 1 : 0);
