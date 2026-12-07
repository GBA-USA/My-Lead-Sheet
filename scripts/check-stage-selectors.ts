import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

// A check that waits on a stage control the app no longer renders times out instead of naming the change, as
// check:settings-panel P8 did on the hold Next `[data-stage=next]` after band-bar-revert (PR #149) made Next a tap.

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (dir: string, keep: RegExp) =>
  readdirSync(join(root, dir), { recursive: true })
    .map((name) => String(name).replaceAll("\\", "/"))
    .filter((name) => keep.test(name))
    .map((name) => ({ file: `${dir}/${name}`, text: readFileSync(join(root, dir, name), "utf8") }));

const src = read("src", /\.tsx?$/);
const self = basename(fileURLToPath(import.meta.url));
const scripts = read("scripts", /^[^/]+\.(ts|mjs)$/).filter(({ file }) => !file.endsWith(`/${self}`));

const GONE: Record<string, string> = {
  section: "the slim bar's section chips, which band-bar-revert took off the bar",
};

const all = (files: { text: string }[], pattern: RegExp) => new Set(files.flatMap(({ text }) => [...text.matchAll(pattern)].map((m) => m[1])));
const rendered = {
  values: all(src, /["']?data-stage["']?\s*[:=]\s*\{?\s*"([a-z-]+)"/g),
  attributes: all(src, /(data-stage-[a-z]+(?:-[a-z]+)*)/g),
};

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

check(rendered.values.size > 0 && rendered.attributes.size > 0, `src renders stage controls (${[...rendered.values].join(", ")})`);
for (const [value, what] of Object.entries(GONE)) check(!rendered.values.has(value), `src no longer renders data-stage="${value}", ${what}`);

for (const { file, text } of scripts) {
  for (const m of text.matchAll(/data-stage=\\?["']?([a-z-]+)/g)) {
    const value = m[1];
    const line = text.slice(0, m.index).split("\n").length;
    if (value in GONE) continue;
    check(rendered.values.has(value), `${file}:${line} data-stage=${value} is a stage control src renders (src has ${[...rendered.values].join(", ")})`);
  }
  for (const m of text.matchAll(/(data-stage-[a-z]+(?:-[a-z]+)*)/g)) {
    const line = text.slice(0, m.index).split("\n").length;
    if (!rendered.attributes.has(m[1])) check(false, `${file}:${line} selects ${m[1]}, which src never renders`);
  }
}

console.log(failures ? `check:stage-selectors: ${failures} FAIL` : "check:stage-selectors: every stage control a check selects is one the app renders");
process.exit(failures ? 1 : 0);
