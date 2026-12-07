/**
 * The resolved text of a styles hub: the hub with each `@import` line replaced, in place, by the text of the
 * slice it names, depth-first. A hub of contiguous slices therefore reads as the single file it replaced, and a
 * hub with no `@import` reads as itself, byte for byte. Checks that read src/styles.css as text read it here,
 * so a rule moved into a slice stays visible to presence and absence asserts alike.
 *
 * Only plain relative imports are inlined: `@import "./x.css";` or `@import url("./x.css");`. Everything else
 * throws, so a check never reads "" or a slice that never ships: a missing slice, an import cycle, a slice
 * imported twice, a URL, an import with a media query or layer, an uppercase `@IMPORT`, and an import that
 * HEAD does not allow (CSS and the bundlers drop it). An import inside a comment stays text.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const PLAIN_IMPORT = /^[ \t]*@import\s+(?:"([^"]+)"|'([^']+)'|url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\))\s*;[ \t]*(?:\r?\n)?/gm;
const ANY_IMPORT = /@import\b[^;]*;?/gi;
const COMMENT_OR_STRING = /\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'/g;
/** What CSS allows before an @import: one @charset, then @layer statements, then @imports, in that order. */
const HEAD = /^\s*(?:@charset\s+"[^"]*"\s*;\s*)?(?:@layer\s[^;{]*;\s*)*(?:@import\b[^;]*;\s*)*$/;

export function stylesText(hub = "src/styles.css"): string {
  return resolveHub(resolve(ROOT, hub), [], new Set());
}

function resolveHub(path: string, chain: string[], inlined: Set<string>): string {
  if (chain.includes(path)) throw new Error(`styles-text: import cycle ${[...chain, path].join(" -> ")}`);
  if (inlined.has(path)) throw new Error(`styles-text: ${path} is imported twice, and the bundlers keep different copies`);
  inlined.add(path);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new Error(`styles-text: ${chain.length ? `${chain[chain.length - 1]} imports ${path}, which` : path} cannot be read`);
  }
  const unsupported = withoutComments(text.replace(PLAIN_IMPORT, "")).match(ANY_IMPORT);
  if (unsupported) throw new Error(`styles-text: ${path} has an @import the helper cannot inline: ${unsupported[0]}`);
  return text.replace(PLAIN_IMPORT, (line: string, ...rest: unknown[]) => {
    const groups = rest.slice(0, 5) as (string | undefined)[];
    const before = text.slice(0, rest[5] as number);
    if (!withoutComments(`${before}\0`).endsWith("\0")) return line;
    const spec = groups.find((group) => group !== undefined)!;
    if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(spec)) throw new Error(`styles-text: ${path} imports a URL, not a slice: ${spec}`);
    const head = withoutComments(before);
    if (!HEAD.test(head)) throw new Error(`styles-text: ${path} imports ${spec} after a rule or a later @layer, so CSS ignores it: ${head.trim().slice(-40)}`);
    return resolveHub(resolve(dirname(path), spec), [...chain, path], inlined);
  });
}

function withoutComments(css: string): string {
  return css.replace(COMMENT_OR_STRING, (token) => (token.startsWith("/*") ? "" : token));
}
