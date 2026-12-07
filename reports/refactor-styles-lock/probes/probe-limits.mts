// Usage: node --experimental-strip-types probe-limits.mts <worktree>
// Runs the three cases the deep-fix REPORT lists as fail-closed limits through the helper, and asks esbuild what ships.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const wt = process.argv[2];
const { stylesText } = await import(pathToFileURL(join(wt, "scripts/styles-text.ts")).href);
const esbuild = createRequire(join(wt, "package.json"))("esbuild");
const dir = mkdtempSync(join(tmpdir(), "probe-limits-"));
writeFileSync(join(dir, "tokens.css"), ".tok-rule {}\n");
writeFileSync(join(dir, "layout.css"), ".lay-rule {}\n");
writeFileSync(join(dir, "a;b.css"), ".semi-rule {}\n");
const cases: Record<string, string> = {
  "one-line": '@import "./tokens.css"; /* "x" */ @import "./layout.css";\n',
  "charset-escaped-quote": '@charset "a\\"b";\n@import "./tokens.css";\n',
  "semicolon-path": '@import "./a;b.css";\n@import "./layout.css";\n',
};
for (const [name, text] of Object.entries(cases)) {
  const hub = join(dir, `${name}.css`);
  writeFileSync(hub, text);
  let helper: string;
  try {
    helper = `read ${(stylesText(hub).match(/\.[a-z]+-rule/g) ?? []).join(",") || "no slice"}`;
  } catch (error) {
    helper = `refused: ${String((error as Error).message).replace(/^.*?css /, "").slice(0, 70)}`;
  }
  const out = (await esbuild.build({ entryPoints: [hub], bundle: true, write: false, logLevel: "silent" })).outputFiles[0].text;
  console.log(`${name}: helper ${helper} | esbuild ships ${(out.match(/\.[a-z]+-rule/g) ?? []).join(",") || "none"}`);
}
