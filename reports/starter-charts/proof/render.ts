// Draws the three starter songs in the built app, the way a player's own songs are stored, and photographs each one.
// The songs go into this browser's storage only. Nothing in the app reads data/starter-songs.json.
// Run from the repo root: node --experimental-strip-types reports/starter-charts/proof/render.ts
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { returningPhone } from "../../../scripts/app-page.ts";
import { openSite } from "../../../scripts/chrome.ts";
import { chordAnchors, lyricWords, type Row } from "../../../scripts/chord-anchors.ts";
import type { Song } from "../../../src/types.ts";

const root = fileURLToPath(new URL("../../..", import.meta.url));
const WIDTHS = [360, 390, 768, 1024, 1280];
const songs = (JSON.parse(readFileSync(`${root}data/starter-songs.json`, "utf8")) as { songs: (Song & { starterKey: string })[] }).songs.map(
  ({ starterKey, ...song }, i) => ({ key: starterKey, song: { ...song, id: 101 + i } }),
);

/** Text size as drawn, and its place in TEXT_SCALES (src/storage.ts), which is what the app stores. */
const SIZES = [
  { scale: 1, stored: 1 },
  { scale: 1.7, stored: 5 },
];

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const measure = `(() => {
  const range = (node, from, to) => { const r = document.createRange(); r.setStart(node, from); r.setEnd(node, to); return r.getBoundingClientRect(); };
  const chart = document.querySelector(".chart");
  const box = chart.getBoundingClientRect();
  const wide = [document.documentElement, document.querySelector(".scroll"), chart].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className || el.tagName);
  const rows = [...chart.querySelectorAll(".pair")].map((row) => {
    const chords = row.querySelector(".chords").firstChild;
    const lyrics = row.querySelector(".lyrics").firstChild;
    const line = range(lyrics, 0, lyrics.length);
    const advance = line.width / lyrics.length;
    return {
      chords: chords?.textContent ?? "",
      lyrics: lyrics.textContent,
      at: [...(chords?.textContent ?? "").matchAll(/\\S+/g)].map((chord) => (range(chords, chord.index, chord.index + 1).left - line.left) / advance),
      right: Math.max(line.right, chords ? range(chords, 0, chords.length).right : 0),
    };
  });
  const bars = [...chart.querySelectorAll(".bars")].map((row) => range(row.firstChild, 0, row.firstChild.length).right);
  return { theme: document.documentElement.dataset.theme, wide, rows, past: [...rows.map((row) => row.right), ...bars].filter((right) => right > box.right + 0.5).length };
})()`;

const js = JSON.stringify;
const site = await openSite(root, "starter-charts");
try {
  await returningPhone(site);
  const size = (width: number, height: number) =>
    site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  const drawn = (title: string) => `new Promise((resolve, reject) => {
    const until = Date.now() + 10000;
    const wait = () => document.querySelector(".sheet-name")?.textContent === ${js(title)} && document.querySelector(".chart .chords")
      ? document.fonts.ready.then(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      : Date.now() > until ? reject(new Error("never drew " + ${js(title)})) : setTimeout(wait, 20);
    wait();
  })`;
  await size(390, 900);
  await site.send("Page.navigate", { url: `${site.origin}/` });
  await site.evaluate(
    `new Promise((resolve, reject) => { const until = Date.now() + 10000; const wait = () => localStorage.getItem("leadSheetsLibraryV2") ? resolve() : Date.now() > until ? reject(new Error("no stored library")) : setTimeout(wait, 20); wait(); })`,
  );
  await site.evaluate(
    `(() => { const library = JSON.parse(localStorage.getItem("leadSheetsLibraryV2")); library.songs.push(...${js(songs.map(({ song }) => song))}); localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(library)); })()`,
  );

  for (const theme of ["stage", "day"]) {
    for (const { scale, stored } of SIZES) {
      await site.evaluate(`localStorage.setItem("leadSheetsTheme", ${js(theme)}); localStorage.setItem("leadSheetsTextScale", "${stored}")`);
      await site.send("Page.navigate", { url: `${site.origin}/?${theme}${scale}#/song/101` });
      for (const { key, song } of songs) {
        await site.evaluate(`location.hash = "#/song/${song.id}"`);
        await site.evaluate(drawn(song.title));
        const source: Row[] = song.body.flatMap(({ lines }) =>
          lines.flatMap(({ chords, lyrics }) => (chords === undefined ? [] : [{ chords, lyrics }])),
        );
        for (const width of WIDTHS) {
          await size(width, 900);
          await site.evaluate(drawn(song.title));
          const page = await site.evaluate<{ theme: string; wide: string[]; past: number; rows: (Row & { at: number[] })[] }>(measure);
          const between = page.rows.flatMap((row) => row.at).filter((at) => Math.abs(at - Math.round(at)) > 0.05).length;
          const rows = page.rows.map((row) => ({ ...row, at: row.at.map(Math.round) }));
          const want = chordAnchors(source);
          const held = chordAnchors(rows).join("|") === want.join("|") && lyricWords(rows).join(" ") === lyricWords(source).join(" ") && !between;
          check(
            held && !page.wide.length && !page.past && page.theme === theme,
            `${key} ${width}px ${page.theme} x${scale}: ${want.length} chords ${held ? "over" : "OFF"} their syllables, ${page.wide.length ? `scrolls sideways (${page.wide})` : "no sideways scroll"}, ${page.past} rows past the chart`,
          );
          if (scale !== 1) continue;
          const tall = await site.evaluate<number>(
            `Math.ceil(document.querySelector(".scroll").scrollHeight + document.querySelector(".scroll").getBoundingClientRect().top)`,
          );
          await size(width, tall);
          await site.evaluate(drawn(song.title));
          const shot = await site.send("Page.captureScreenshot", { format: "png" });
          writeFileSync(`${root}reports/starter-charts/${key}-${width}-${theme}.png`, Buffer.from(shot.data, "base64"));
        }
      }
    }
  }
} finally {
  await site.close();
}
process.exit(failures ? 1 : 0);
