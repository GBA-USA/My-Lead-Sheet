// Reads every fixture chart and the built-in library with a base copy of the reader and with this one, and prints each line that differs.
// git archive <base> src data package.json | tar -x -C <dir>, then: node reports/import-chord-tokens/same.mjs <dir>
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../..", import.meta.url));
async function load(dir) {
  const contents = 'export { readPaste } from "./src/song-paste.ts"; export { sectionsToText } from "./src/song-text.ts";';
  const out = await build({ stdin: { contents, resolveDir: dir, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}
const [base, head] = await Promise.all([load(resolve(process.argv[2])), load(root)]);
const texts = { paste: [], "import-torture": [], library: [] };
for (const pack of ["paste", "import-torture"]) {
  const dir = join(root, "tests/fixtures", pack);
  for (const file of readdirSync(dir).filter((each) => each.endsWith(".txt"))) texts[pack].push([file, readFileSync(join(dir, file), "utf8")]);
}
const library = JSON.parse(readFileSync(join(root, "data/library.json"), "utf8"));
for (const song of (Array.isArray(library) ? library : Object.values(library).flat()).filter((each) => each?.body)) {
  const text = head.sectionsToText(song.body);
  texts.library.push([song.title, text], [`${song.title}, capo 2`, `Capo 2\nKey: G\n${text}`]);
}
for (const [pack, all] of Object.entries(texts)) {
  let same = 0;
  for (const [name, text] of all) {
    for (const view of ["sounding", "shapes"]) {
      const [was, is] = [base.readPaste(text, view), head.readPaste(text, view)];
      if (JSON.stringify(was) === JSON.stringify(is)) same += 1;
      else if (view === "sounding") {
        const [before, after] = [was.chart.split("\n"), is.chart.split("\n")];
        console.log(name);
        for (const line of before.filter((each) => !after.includes(each))) console.log(`  - ${line}`);
        for (const line of after.filter((each) => !before.includes(each))) console.log(`  + ${line}`);
      }
    }
  }
  console.log(`${pack}: ${same} of ${all.length * 2} readings the same`);
}
