/**
 * The styles lock. Checks that read src/styles.css as text read the hub's resolved text through
 * scripts/styles-text.ts: the hub with each `@import` replaced by its slice, in import order. When rules move
 * from styles.css into slices behind the hub, presence asserts still find them and absence asserts still
 * see them, so no "this rule is gone" pin goes silently vacuous.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

type Helper = typeof import("./styles-text.ts");
const helper = (await import("./styles-text.ts").catch(() => null)) as Helper | null;
check(helper !== null && typeof helper.stylesText === "function", "scripts/styles-text.ts exports stylesText");
const stylesText = (hub: string): string => {
  if (!helper) throw new Error("scripts/styles-text.ts is missing");
  return helper.stylesText(hub);
};
const outcome = (hub: string): { text: string } | { error: string } => {
  try {
    return { text: stylesText(hub) };
  } catch (error) {
    return { error: String(error instanceof Error ? error.message : error) };
  }
};

// Edit-cleanup R2's dead-name test, copied as written in scripts/check-edit-cleanup.ts.
const deadNames = (styles: string) => [".revert-btn", ".save-btn", ".song-save"].filter((name) => new RegExp(`\\${name}(?![\\w-])`).test(styles));

const scratch = mkdtempSync(join(tmpdir(), "mls-styles-text-"));
const put = (rel: string, text: string) => {
  const path = join(scratch, rel);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
  return path;
};

try {
  // S1 order: slices come back in @import order, not file-name or directory order, each @import line replaced in place.
  {
    const first = "/* zeta, imported first */\n.zeta { color: red; }\n";
    const second = "/* alpha, imported second */\n.alpha { color: blue; }\n";
    put("order/zeta.css", first);
    put("order/alpha.css", second);
    const hub = put("order/hub.css", '/* hub */\n@import "./zeta.css";\n@import url("./alpha.css");\n');
    const got = outcome(hub);
    const want = `/* hub */\n${first}${second}`;
    check("text" in got && got.text === want, `S1 order: a hub importing zeta.css then alpha.css reads as the hub head, zeta, then alpha${"error" in got ? ` (threw: ${got.error})` : ""}`);
    const swapped = put("order/swapped.css", '@import "./alpha.css";\n@import "./zeta.css";\n');
    const back = outcome(swapped);
    check("text" in back && back.text === `${second}${first}`, "S1 order: swapping the two @import lines swaps the slices");
  }

  // S2 planted: a dead rule planted in a slice behind the hub is found; the hub file alone would hide it.
  {
    put("planted/tokens.css", ":root { --ink: #111; }\n");
    put("planted/base.css", "html { touch-action: pan-x pan-y; }\n.revert-btn {}\n");
    const hub = put("planted/styles.css", '@import "./tokens.css";\n@import "./base.css";\n');
    const got = outcome(hub);
    const hubAlone = readFileSync(hub, "utf8");
    check(deadNames(hubAlone).length === 0, "S2 planted: the hub file alone does not name .revert-btn (why a plain read would go vacuous)");
    check("text" in got && deadNames(got.text).join(",") === ".revert-btn", `S2 planted: R2's dead-name test over the resolved hub finds the planted .revert-btn${"text" in got ? ` (found: ${deadNames(got.text).join(", ") || "none"})` : ""}`);
  }

  // S3 nested: a slice that itself imports a slice is resolved depth-first, so cascade order is kept.
  {
    put("nested/inner.css", ".inner {}\n");
    put("nested/outer.css", '/* outer */\n@import "./inner.css";\n.outer-tail {}\n');
    put("nested/last.css", ".last {}\n");
    const hub = put("nested/hub.css", '@import "./outer.css";\n@import "./last.css";\n');
    const got = outcome(hub);
    check("text" in got && got.text === "/* outer */\n.inner {}\n.outer-tail {}\n.last {}\n", `S3 nested: a slice's own @import is resolved in place, depth-first${"error" in got ? ` (threw: ${got.error})` : ""}`);
  }

  // S8 late import: CSS ignores an @import after any rule other than @charset or @layer, and the bundler drops it,
  // so the helper must refuse it rather than read a slice that never ships. An @import inside a comment is not one.
  {
    put("late/slice.css", ".slice-rule {}\n");
    const late = put("late/hub.css", ':root { --probe: 1; }\n@import "./slice.css";\n');
    const lateGot = outcome(late);
    check("error" in lateGot && /slice\.css/.test(lateGot.error), `S8 late: a hub with a rule before its @import throws and names the slice${"text" in lateGot ? " (it read as text)" : ""}`);
    put("late/outer.css", '.outer-head {}\n@import "./slice.css";\n');
    const nested = outcome(put("late/nested-hub.css", '@import "./outer.css";\n'));
    check("error" in nested && /slice\.css/.test(nested.error), `S8 late: a slice with a rule before its own @import throws${"text" in nested ? " (it read as text)" : ""}`);
    const head = '@charset "utf-8";\n/* head */\n@layer base, top;\n@import "./slice.css";\n.after {}\n';
    const headGot = outcome(put("late/head.css", head));
    check("text" in headGot && headGot.text === '@charset "utf-8";\n/* head */\n@layer base, top;\n.slice-rule {}\n.after {}\n', `S8 head: @charset, a comment and an @layer statement before an @import are allowed${"error" in headGot ? ` (threw: ${headGot.error})` : ""}`);
    const commented = '.a {}\n/*\n@import "./gone.css";\n*/\n.b {}\n';
    const commentGot = outcome(put("late/commented.css", commented));
    check("text" in commentGot && commentGot.text === commented, `S8 comment: an @import line inside a multi-line comment is left as text${"error" in commentGot ? ` (threw: ${commentGot.error})` : ""}`);

    // The bundler is the judge: esbuild keeps the head-import slice and drops the late one.
    const esbuild = await import("esbuild");
    const bundled = async (entry: string) => (await esbuild.build({ entryPoints: [entry], bundle: true, write: false, logLevel: "silent" })).outputFiles[0].text;
    check(!/\.slice-rule/.test(await bundled(late)), "S8 bundler: esbuild drops the slice a late @import names (why the helper refuses it)");
    check(/\.slice-rule/.test(await bundled(join(scratch, "late/head.css"))), "S8 bundler: esbuild keeps the slice an @import after @charset, a comment and @layer names");

    // An @layer statement is allowed only before the first @import; one between two imports drops every later import.
    put("late/b.css", ".late-b {}\n");
    const between = put("late/layer-between.css", '@import "./slice.css";\n@layer x, y;\n@import "./b.css";\n');
    const betweenGot = outcome(between);
    check("error" in betweenGot && /b\.css/.test(betweenGot.error), `S8 layer between: an @layer statement between two @imports throws and names the later slice${"text" in betweenGot ? " (it read as text)" : ""}`);
    check(!/\.late-b/.test(await bundled(between)), "S8 bundler: esbuild drops the slice imported after an @layer statement that follows an @import");
    const charset = '@charset "u/*8";\n@import "./slice.css";\n';
    const charsetGot = outcome(put("late/charset-comment.css", charset));
    check("text" in charsetGot && charsetGot.text === '@charset "u/*8";\n.slice-rule {}\n', `S8 charset: a "/*" inside a quoted @charset does not open a comment${"error" in charsetGot ? ` (threw: ${charsetGot.error})` : " (the @import stayed text)"}`);

    // Strings that hold the letter n, a backslash or a quote inside a comment are still strings, and a quote in a
    // comment never pairs with a quote outside it (deep fix: the string pattern once excluded the letter n).
    put("late/tokens.css", ".tok-rule {}\n");
    put("late/layout.css", ".lay-rule {}\n");
    const quoteN = put("late/quote-n.css", '@import "./tokens.css";\n/* "layout" slices below */\n@import "./layout.css";\n');
    const quoteNGot = outcome(quoteN);
    check("text" in quoteNGot && quoteNGot.text === '.tok-rule {}\n/* "layout" slices below */\n.lay-rule {}\n', `S8 quote-n: a quoted word in a comment between two imports of names with an n reads both slices${"error" in quoteNGot ? ` (threw: ${quoteNGot.error})` : ""}`);
    check(/\.tok-rule[\s\S]*\.lay-rule/.test(await bundled(quoteN)), "S8 bundler: esbuild keeps both slices around a quoted word in a comment");
    const apostrophe = outcome(put("late/apostrophe.css", "@import './tokens.css';\n/* it's the layout */\n@import './layout.css';\n"));
    check("text" in apostrophe && apostrophe.text === ".tok-rule {}\n/* it's the layout */\n.lay-rule {}\n", `S8 apostrophe: an apostrophe in a comment between two single-quoted imports reads both slices${"error" in apostrophe ? ` (threw: ${apostrophe.error})` : ""}`);
    const charsetN = put("late/charset-n.css", '@charset "un/*8";\n@import "./slice.css";\n');
    const charsetNGot = outcome(charsetN);
    check("text" in charsetNGot && charsetNGot.text === '@charset "un/*8";\n.slice-rule {}\n', `S8 charset-n: a "/*" inside a quoted @charset that holds an n does not open a comment${"error" in charsetNGot ? ` (threw: ${charsetNGot.error})` : " (the @import stayed text)"}`);
    check(/\.slice-rule/.test(await bundled(charsetN)), "S8 bundler: esbuild keeps the slice after a quoted @charset that holds an n and a /*");
    const lateN = put("late/late-n.css", '.n::before { content: "n/*"; }\n@import "./slice.css";\n');
    const lateNGot = outcome(lateN);
    check("error" in lateNGot && /slice\.css/.test(lateNGot.error), `S8 late-n: a rule whose string holds an n and a "/*" before an @import throws${"text" in lateNGot ? " (it read as text)" : ""}`);
    check(!/\.slice-rule/.test(await bundled(lateN)), "S8 bundler: esbuild drops the slice after a rule whose string holds an n and a /*");
    const lateEscape = put("late/late-escape.css", '.q::before { content: "\\"/*\\""; }\n@import "./slice.css";\n');
    const lateEscapeGot = outcome(lateEscape);
    check("error" in lateEscapeGot && /slice\.css/.test(lateEscapeGot.error), `S8 late-escape: a rule whose string holds an escaped quote and a "/*" before an @import throws${"text" in lateEscapeGot ? " (it read as text)" : ""}`);
    check(!/\.slice-rule/.test(await bundled(lateEscape)), "S8 bundler: esbuild drops the slice after a rule whose string holds an escaped quote and a /*");
  }

  // S9 ambiguous: an import the bundlers disagree on, or do not ship, is refused rather than read one way.
  {
    put("ambiguous/a.css", ".amb-a {}\n");
    put("ambiguous/b.css", ".amb-b {}\n");
    const twice = outcome(put("ambiguous/twice.css", '@import "./a.css";\n@import "./b.css";\n@import url(./a.css);\n'));
    check("error" in twice && /a\.css/.test(twice.error), `S9 twice: a slice imported twice throws (esbuild keeps the last, postcss-import the first)${"text" in twice ? " (it read as text)" : ""}`);
    const upper = outcome(put("ambiguous/upper.css", '@IMPORT "./a.css";\n'));
    check("error" in upper && /a\.css/.test(upper.error), `S9 upper: an uppercase @IMPORT throws (esbuild inlines it, Vite does not)${"text" in upper ? " (it read as text)" : ""}`);
  }

  // S10 property: seeded random inputs, 500 each. P1 splits the real resolved styles at random line boundaries
  // into 2-9 slices behind a flat or chained hub and must read back byte for byte. P2 builds random hubs and,
  // whenever the helper reads one, its slice order must equal what esbuild bundles.
  {
    let seed = 188;
    const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
    const pick = <T>(items: T[]): T => items[Math.floor(rnd() * items.length)];
    const source = stylesText(join(root, "src/styles.css"));
    const lines = source.split(/(?<=\n)/);
    let p1Bad = 0;
    let p1First = "";
    for (let i = 0; i < 500; i += 1) {
      const count = 2 + Math.floor(rnd() * 8);
      const cuts = [...new Set(Array.from({ length: count - 1 }, () => 1 + Math.floor(rnd() * (lines.length - 1))))].sort((a, b) => a - b);
      const bounds = [0, ...cuts, lines.length];
      const parts = bounds.slice(0, -1).map((start, j) => lines.slice(start, bounds[j + 1]).join(""));
      let hub: string;
      if (rnd() < 0.5) {
        parts.forEach((part, j) => put(`p1/${i}/s/p${j}.css`, (j > 0 ? `@import "./p${j - 1}.css";\n` : "") + part));
        hub = put(`p1/${i}/hub.css`, `@import "./s/p${parts.length - 1}.css";\n`);
      } else {
        parts.forEach((part, j) => put(`p1/${i}/s/p${j}.css`, part));
        const spell = (j: number) => pick([`@import "./s/p${j}.css";`, `@import url("./s/p${j}.css");`, `@import url(./s/p${j}.css);`, `@import './s/p${j}.css';`]);
        hub = put(`p1/${i}/hub.css`, `${parts.map((_, j) => spell(j)).join("\n")}\n`);
      }
      const got = outcome(hub);
      if (!("text" in got && got.text === source)) {
        p1Bad += 1;
        p1First ||= `input ${i}: ${"error" in got ? got.error : "text differs"}`;
      }
    }
    check(p1Bad === 0, `S10 P1: 500 seeded random splits of the styles read back byte for byte (${p1Bad} differ${p1First ? `; first ${p1First}` : ""})`);

    const esbuild = await import("esbuild");
    const sliceOrder = (css: string) => (css.replace(/\/\*[\s\S]*?\*\//g, "").match(/\.slice\d+/g) ?? []).join(",");
    const tokens = (k: number) => [
      `/* c${k} */\n`, "/* see src/*.css */\n", `@layer a${k}, b${k};\n`, `@layer x${k} { .lx${k} {} }\n`, `.r${k} {}\n`,
      `@import "./k${k}.css";\n`, `@import url("./k${k}.css");\n`, `@import url(./k${k}.css);\n`, `/*\n@import "./k${k}.css";\n*/\n`,
      `@IMPORT "./k${k}.css";\n`, "\n",
    ];
    let read = 0;
    let refused = 0;
    let p2Bad = 0;
    let p2First = "";
    for (let i = 0; i < 500; i += 1) {
      let text = rnd() < 0.2 ? '@charset "utf-8";\n' : "";
      for (let t = 1 + Math.floor(rnd() * 6); t > 0; t -= 1) {
        const k = Math.floor(rnd() * 20);
        put(`p2/${i}/k${k}.css`, `.slice${k} {}\n`);
        text += pick(tokens(k));
      }
      const hub = put(`p2/${i}/hub.css`, text);
      const got = outcome(hub);
      if ("error" in got) {
        refused += 1;
        continue;
      }
      read += 1;
      const shipped = (await esbuild.build({ entryPoints: [hub], bundle: true, write: false, logLevel: "silent" })).outputFiles[0].text;
      if (sliceOrder(got.text) !== sliceOrder(shipped)) {
        p2Bad += 1;
        p2First ||= `${JSON.stringify(text)} helper ${sliceOrder(got.text) || "none"}, esbuild ${sliceOrder(shipped) || "none"}`;
      }
    }
    check(p2Bad === 0 && read > 100 && refused > 50, `S10 P2: 500 seeded random hubs, ${read} read, ${refused} refused, ${p2Bad} read differently from esbuild${p2First ? `; first ${p2First}` : ""}`);

    // P3 judges refusals too. Each token carries its kind, and a model of what CSS allows says whether the hub must
    // read (and in which slice order) or must be refused: head (@charset, @layer statements) -> imports -> body. An
    // @import in body, a slice imported twice or an @IMPORT is illegal. Slice names, comments and rule strings hold
    // the letter n, quotes, apostrophes, escaped quotes and "/*", so a string the helper misreads shows as a wrong verdict.
    let seed3 = 1880;
    const order3 = (css: string) => (css.match(/\.slice\d+/g) ?? []).join(",");
    const rnd3 = () => (seed3 = (seed3 * 1103515245 + 12345) >>> 0) / 2 ** 32;
    const pick3 = <T>(items: T[]): T => items[Math.floor(rnd3() * items.length)];
    type Token = { text: string; kind: "neutral" | "layer" | "body" | "refuse" } | { text: string; kind: "import"; k: number };
    const sliceName = (k: number) => `${["tokens", "n", "main-"][k % 3]}${k}.css`;
    const tokens3 = (k: number): Token[] => {
      const f = sliceName(k);
      return [
        { kind: "neutral", text: `/* "layout" c${k} */\n` },
        { kind: "neutral", text: `/* it's ${k} */\n` },
        { kind: "neutral", text: `/* \\"x\\" 'n' ${k} */\n` },
        { kind: "neutral", text: `/*\n@import "./${f}";\n*/\n` },
        { kind: "neutral", text: "\n" },
        { kind: "layer", text: `@layer a${k}, b${k};\n` },
        { kind: "body", text: `@layer x${k} { .lx${k} {} }\n` },
        { kind: "body", text: `.n${k}::before { content: "n/*${k}"; }\n` },
        { kind: "body", text: `.q${k}::before { content: "\\"/*\\""; }\n` },
        { kind: "body", text: `.a${k}::after { content: 'it\\'s /*'; }\n` },
        { kind: "import", k, text: `@import "./${f}";\n` },
        { kind: "import", k, text: `@import url("./${f}");\n` },
        { kind: "import", k, text: `@import url(./${f});\n` },
        { kind: "import", k, text: `@import './${f}';\n` },
        { kind: "refuse", text: `@IMPORT "./${f}";\n` },
      ];
    };
    const model = (hub: Token[]): string | null => {
      let state: "head" | "imports" | "body" = "head";
      const order: number[] = [];
      for (const token of hub) {
        if (token.kind === "refuse") return null;
        if (token.kind === "body" || (token.kind === "layer" && state === "imports")) state = "body";
        if (token.kind !== "import") continue;
        if (state === "body" || order.includes(token.k)) return null;
        state = "imports";
        order.push(token.k);
      }
      return order.map((k) => `.slice${k}`).join(",");
    };
    let read3 = 0;
    let refused3 = 0;
    let judged3 = 0;
    let p3Bad = 0;
    let p3First = "";
    for (let i = 0; i < 500; i += 1) {
      const hub: Token[] = rnd3() < 0.3 ? [{ kind: "neutral", text: pick3(['@charset "utf-8";\n', '@charset "un/*8";\n']) }] : [];
      for (let t = 1 + Math.floor(rnd3() * 6); t > 0; t -= 1) {
        const k = Math.floor(rnd3() * 20);
        put(`p3/${i}/${sliceName(k)}`, `.slice${k} {}\n`);
        hub.push(pick3(tokens3(k)));
      }
      const text = hub.map((token) => token.text).join("");
      const path = put(`p3/${i}/hub.css`, text);
      const want = model(hub);
      const got = outcome(path);
      const bad = (why: string) => {
        p3Bad += 1;
        p3First ||= `${JSON.stringify(text)} ${why}`;
      };
      if ("error" in got) {
        refused3 += 1;
        if (want !== null) bad(`model reads ${want || "no slice"}, helper refused: ${got.error}`);
        // esbuild judges the refusal too: with no @IMPORT and no slice twice, a hub whose every slice ships in order was legal.
        const imports = hub.flatMap((token) => (token.kind === "import" ? [`.slice${token.k}`] : []));
        if (want === null && !hub.some((token) => token.kind === "refuse") && new Set(imports).size === imports.length) {
          judged3 += 1;
          const kept = order3((await esbuild.build({ entryPoints: [path], bundle: true, write: false, logLevel: "silent" })).outputFiles[0].text);
          if (kept === imports.join(",")) bad(`helper and model refuse, but esbuild ships every slice in order: ${kept}`);
        }
        continue;
      }
      read3 += 1;
      if (want === null) {
        bad(`model refuses, helper read ${order3(got.text) || "no slice"}`);
        continue;
      }
      const shipped = order3((await esbuild.build({ entryPoints: [path], bundle: true, write: false, logLevel: "silent" })).outputFiles[0].text);
      if (order3(got.text) !== want || shipped !== want) bad(`model ${want || "none"}, helper ${order3(got.text) || "none"}, esbuild ${shipped || "none"}`);
    }
    check(p3Bad === 0 && read3 > 100 && refused3 > 50 && judged3 > 50, `S10 P3: 500 seeded hubs with strings, quotes and names holding n, ${read3} read, ${refused3} refused (${judged3} judged by esbuild), ${p3Bad} disagree with the CSS model or esbuild${p3First ? `; first ${p3First}` : ""}`);
  }

  // S4 no imports: a hub with no @import reads as itself, byte for byte (today's src/styles.css).
  {
    const plain = ".a { color: red; }\r\n/* @import \"./not-real.css\"; in a comment is not an import */\r\n.b {}\r\n";
    const hub = put("plain/styles.css", plain);
    const got = outcome(hub);
    check("text" in got && got.text === plain, "S4 no imports: a hub with no @import, CRLF and an @import inside a comment, reads as itself");
  }

  // S5 failures are loud: a missing slice, a cycle, or an @import the helper cannot inline throws; it never reads as "".
  {
    const missing = outcome(put("bad/missing.css", '@import "./gone.css";\n'));
    check("error" in missing && /gone\.css/.test(missing.error), `S5 missing: a hub importing a missing slice throws and names it${"text" in missing ? " (it read as text)" : ""}`);
    put("bad/loop-a.css", '@import "./loop-b.css";\n');
    put("bad/loop-b.css", '@import "./loop-a.css";\n');
    const loop = outcome(join(scratch, "bad/loop-a.css"));
    check("error" in loop && /loop-a\.css/.test(loop.error), `S5 cycle: two slices importing each other throw${"text" in loop ? " (it read as text)" : ""}`);
    put("bad/print.css", ".print {}\n");
    const media = outcome(put("bad/media.css", '@import "./print.css" print;\n'));
    check("error" in media && /print\.css/.test(media.error), `S5 media: an @import with a media query is refused, not inlined without its condition${"text" in media ? " (it read as text)" : ""}`);
    const remote = outcome(put("bad/remote.css", '@import url("https://example.invalid/x.css");\n'));
    check("error" in remote && /example\.invalid/.test(remote.error), `S5 remote: an @import of a URL is refused${"text" in remote ? " (it read as text)" : ""}`);
  }

  // S6 default hub: with no argument the helper resolves src/styles.css.
  {
    const got = helper ? outcome(join(root, "src/styles.css")) : { error: "no helper" };
    let byDefault: string | null = null;
    try {
      byDefault = helper ? helper.stylesText() : null;
    } catch {
      byDefault = null;
    }
    check("text" in got && byDefault === got.text && got.text.length > 0, "S6 default: stylesText() resolves src/styles.css");
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

// S7 wiring: each text reader of the styles reads through the helper, and none reads src/styles.css directly.
{
  const READERS = ["check-metronome.ts", "check-fit.ts", "check-scroll-sync.ts", "check-one-copy.ts", "check-edit-cleanup.ts"];
  for (const name of READERS) {
    const source = readFileSync(join(root, "scripts", name), "utf8");
    const imports = /import\s*\{[^}]*\bstylesText\b[^}]*\}\s*from\s*"\.\/styles-text\.ts"/.test(source) && /\bstylesText\(/.test(source);
    const direct = source.match(/\b(?:read|readFileSync)\([^)]*styles\.css/g) ?? [];
    check(imports && direct.length === 0, `S7 wiring: scripts/${name} reads the styles through stylesText${direct.length ? ` (direct read: ${direct.join(" | ")})` : imports ? "" : " (no stylesText import)"}`);
  }
}

// S11 seams: each slice the real hub imports holds whole rules. A cut at brace depth 0 can still split a selector
// list (`.song-list,` over `.setlists {`, EC-80): the slice before it would end on a comma and ship `.song-list,{}`.
{
  const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'/g, (t) => (t.startsWith("/*") ? "" : '""'));
  const hubPath = join(root, "src/styles.css");
  const specs = [...readFileSync(hubPath, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s]+)/g)].map((m) => m[1]);
  const slices = specs.length ? specs.map((spec) => join(hubPath, "..", spec)) : [hubPath];
  for (const path of slices) {
    const css = bare(readFileSync(path, "utf8"));
    let depth = 0;
    let low = 0;
    for (const ch of css) {
      if (ch === "{") depth += 1;
      if (ch === "}") depth -= 1;
      low = Math.min(low, depth);
    }
    const tail = css.trimEnd().slice(-30).replace(/\s+/g, " ");
    check(low === 0 && depth === 0 && css.trimEnd().endsWith("}"), `S11 seams: ${path.slice(root.length).replace(/\\/g, "/")} opens and closes at depth 0 and ends on a whole rule (depth ${depth}, lowest ${low}, ends "${tail}")`);
  }
}

if (failures) {
  console.error(`${failures} styles-text check${failures === 1 ? "" : "s"} failed`);
  process.exit(1);
}
console.log("styles-text checks passed");
