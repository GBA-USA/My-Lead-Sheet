// Runs check:band-song-edit up to its no-reply case, with a server that sends its headers and then no body.
// check:band-song-edit itself only holds back the headers, so this is what covers the second `within` in sendChart.
//   node reports/wave4-bands-fix/body-stall-probe.mjs [tree]
// The probe is written to <tree>/.verify-logs/, which git ignores.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tree = resolve(process.argv[2] ?? fileURLToPath(new URL("../..", import.meta.url)));
let text = readFileSync(join(tree, "scripts/check-band-song-edit.ts"), "utf8").replace(/\r\n/g, "\n");
const swap = (from, to) => {
  if (text.split(from).length !== 2) throw new Error(`${text.split(from).length - 1} matches for: ${from}`);
  text = text.replace(from, () => to);
};
swap(`if (mode === "hang") return new Promise(() => {});`, `if (mode === "hang") return new Response(new ReadableStream({}), { status: 200, headers: { "content-type": "application/json" } });`);
const head = /^async function check\(name: string.*\{$/m.exec(text)?.[0];
// Each case starts from the lyric the one before it saved, so every case up to the stalled one runs, and none after it.
swap(head, `let stalled = false;\n${head}\n  if (stalled) return;\n  stalled = name.startsWith("no-signal: a reply that never comes");`);
text = text.replace(/^(import .* from )"\.\//gm, `$1"../scripts/`);
mkdirSync(join(tree, ".verify-logs"), { recursive: true });
const probe = join(tree, ".verify-logs", "body-stall-probe.ts");
writeFileSync(probe, text);
process.exit(spawnSync(process.execPath, ["--experimental-strip-types", probe], { cwd: tree, stdio: "inherit" }).status ?? 1);
