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

if (failures) {
  console.error(`${failures} styles-text check${failures === 1 ? "" : "s"} failed`);
  process.exit(1);
}
console.log("styles-text checks passed");
