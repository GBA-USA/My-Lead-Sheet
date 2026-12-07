/**
 * The resolved text of a styles hub: the hub with each `@import` line replaced, in place, by the text of the
 * slice it names, depth-first. A hub of contiguous slices therefore reads as the single file it replaced, and a
 * hub with no `@import` reads as itself, byte for byte. Checks that read src/styles.css as text read it here,
 * so a rule moved into a slice stays visible to presence and absence asserts alike.
 *
 * Only plain relative imports are inlined: `@import "./x.css";` or `@import url("./x.css");`. A missing slice,
 * an import cycle, a URL, or an import with a media query or layer throws, so a check never reads "".
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const PLAIN_IMPORT = /^[ \t]*@import\s+(?:"([^"]+)"|'([^']+)'|url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\))\s*;[ \t]*(?:\r?\n)?/gm;
const ANY_IMPORT = /@import\b[^;]*;?/g;

export function stylesText(hub = "src/styles.css"): string {
  return resolveHub(resolve(ROOT, hub), []);
}

function resolveHub(path: string, chain: string[]): string {
  if (chain.includes(path)) throw new Error(`styles-text: import cycle ${[...chain, path].join(" -> ")}`);
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    throw new Error(`styles-text: ${chain.length ? `${chain[chain.length - 1]} imports ${path}, which` : path} cannot be read`);
  }
  const unsupported = withoutComments(text.replace(PLAIN_IMPORT, "")).match(ANY_IMPORT);
  if (unsupported) throw new Error(`styles-text: ${path} has an @import the helper cannot inline: ${unsupported[0]}`);
  return text.replace(PLAIN_IMPORT, (_line, ...groups: (string | undefined)[]) => {
    const spec = groups.slice(0, 5).find((group) => group !== undefined)!;
    if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(spec)) throw new Error(`styles-text: ${path} imports a URL, not a slice: ${spec}`);
    return resolveHub(resolve(dirname(path), spec), [...chain, path]);
  });
}

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}
