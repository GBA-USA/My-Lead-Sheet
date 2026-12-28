// What the reader makes of a paste. node reports/import-junk-rejoin/show.mjs <source dir> <file.txt>...
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";
const dir = resolve(process.argv[2]);
const contents = 'export { readPaste } from "./src/song-paste.ts"; export { parseSheet } from "./src/song-text.ts"; export { draftOf, chordCount } from "./src/song-import-model.ts"; export { readingOf, safetyFlags } from "./src/import-safety.ts";';
const out = await build({ stdin: { contents, resolveDir: dir, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "node", jsx: "automatic", loader: { ".css": "empty" }, logLevel: "silent" });
const { readPaste, parseSheet, draftOf, chordCount, readingOf, safetyFlags } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
for (const file of process.argv.slice(3)) {
  const text = readFileSync(file, "utf8");
  const { chart, facts, leftOut } = readPaste(text);
  const made = draftOf({ text }, file);
  console.log(`=== ${file.split(/[\\/]/).pop()}`, JSON.stringify(facts), JSON.stringify(leftOut), JSON.stringify(safetyFlags(readingOf(text, made, chordCount(made.chart)))));
  console.log(parseSheet(chart).sections.map((s) => `${s.heading}(${s.lines.length})`).join(" | "));
  console.log(chart);
}
