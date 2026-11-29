import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const FIX = "use fileURLToPath(new URL(..., import.meta.url))";

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const REGEX_AFTER = new Set([..."(,=:[!&|?{};+-*%<>~^"]);
const REGEX_WORDS = new Set(["return", "typeof", "case", "in", "of", "void", "delete", "throw", "yield", "await", "else", "do"]);

function codeOnly(source: string): string {
  const out = source.split("");
  const blank = (from: number, to: number) => {
    for (let k = from; k < to && k < out.length; k += 1) if (out[k] !== "\n") out[k] = " ";
  };
  const templateOpenAt: number[] = [];
  let depth = 0;
  let last = "";
  let lastWord = "";
  const template = (from: number) => {
    let j = from;
    while (j < source.length && source[j] !== "`" && !(source[j] === "$" && source[j + 1] === "{")) j += source[j] === "\\" ? 2 : 1;
    blank(from, j);
    if (source[j] !== "`") {
      templateOpenAt.push(depth);
      depth += 1;
      last = "{";
      return j + 2;
    }
    last = "`";
    return j + 1;
  };
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      const end = source.indexOf("\n", i);
      const stop = end < 0 ? source.length : end;
      blank(i, stop);
      i = stop;
    } else if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end < 0 ? source.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < source.length && source[j] !== c && source[j] !== "\n") j += source[j] === "\\" ? 2 : 1;
      blank(i + 1, j);
      last = c;
      i = j + 1;
    } else if (c === "`") {
      i = template(i + 1);
    } else if (c === "/" && (last === "" || REGEX_AFTER.has(last) || (last === "w" && REGEX_WORDS.has(lastWord)))) {
      let j = i + 1;
      let inClass = false;
      while (j < source.length && source[j] !== "\n" && (inClass || source[j] !== "/")) {
        if (source[j] === "\\") j += 1;
        else if (source[j] === "[") inClass = true;
        else if (source[j] === "]") inClass = false;
        j += 1;
      }
      blank(i + 1, j);
      last = "w";
      lastWord = "";
      i = j + 1;
    } else if (/[\w$]/.test(c)) {
      let j = i;
      while (j < source.length && /[\w$]/.test(source[j])) j += 1;
      last = "w";
      lastWord = source.slice(i, j);
      i = j;
    } else if (/\s/.test(c)) {
      i += 1;
    } else {
      if (c === "{") depth += 1;
      if (c === "}") {
        depth -= 1;
        if (templateOpenAt.length && templateOpenAt[templateOpenAt.length - 1] === depth) {
          templateOpenAt.pop();
          i = template(i + 1);
          continue;
        }
      }
      last = c;
      lastWord = "";
      i += 1;
    }
  }
  return out.join("");
}

type UrlCall = { start: number; close: number; args: string };

function urlCalls(code: string): UrlCall[] {
  return [...code.matchAll(/\bnew\s+URL\s*\(/g)].map((match) => {
    const open = match.index + match[0].length - 1;
    let close = open;
    for (let level = 0; close < code.length; close += 1) {
      if (code[close] === "(") level += 1;
      if (code[close] === ")" && --level === 0) break;
    }
    return { start: match.index, close, args: code.slice(open + 1, close) };
  });
}

const named = (name: string) => new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}(?![\\w$])`);
const FILE_URL = /\bimport\s*\.\s*meta\s*\.\s*url\b/;
const PATHNAME = /^\s*\??\.\s*pathname\b/;

function fileUrlNames(code: string): Set<string> {
  const names = new Set<string>();
  const calls = urlCalls(code);
  for (let size = -1; size !== names.size; ) {
    size = names.size;
    for (const call of calls) {
      const binding = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*$/.exec(code.slice(Math.max(0, call.start - 200), call.start));
      if (binding && isFileUrl(call, names) && !/^\s*\??\./.test(code.slice(call.close + 1))) names.add(binding[1]);
    }
  }
  return names;
}

const isFileUrl = (call: UrlCall, names: Set<string>) => FILE_URL.test(call.args) || [...names].some((name) => named(name).test(call.args));

const lineAt = (code: string, offset: number) => code.slice(0, offset).split("\n").length;

const readDirect = (code: string, names: Set<string>) =>
  urlCalls(code)
    .filter((call) => isFileUrl(call, names) && PATHNAME.test(code.slice(call.close + 1)))
    .map((call) => lineAt(code, call.start));

const readKept = (code: string, names: Set<string>) =>
  [...names].flatMap((name) =>
    [...code.matchAll(new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$")}\\s*\\??\\.\\s*pathname\\b`, "g"))].map((match) => lineAt(code, match.index)),
  );

const RULES: { what: string; lines: (code: string, names: Set<string>) => number[] }[] = [
  { what: "new URL(..., import.meta.url).pathname", lines: readDirect },
  { what: "a file URL kept in a variable, read later as .pathname", lines: readKept },
];

function badLines(source: string): number[] {
  const code = codeOnly(source);
  const names = fileUrlNames(code);
  return [...new Set(RULES.flatMap((rule) => rule.lines(code, names)))].sort((a, b) => a - b);
}

const MUST_FLAG: { what: string; source: string[]; lines: number[] }[] = [
  { what: "root read as .pathname", source: ['const root = new URL("..", import.meta.url).pathname;'], lines: [1] },
  { what: "a kept URL read as .pathname", source: ['const root = new URL("..", import.meta.url);', 'const site = "x";', "openSite(root.pathname, site);"], lines: [3] },
  { what: "this module's own URL read as .pathname", source: ["if (process.argv[1] === new URL(import.meta.url).pathname) main();"], lines: [1] },
  {
    what: "a call split over lines",
    source: ["await build({", "  entryPoints: [new URL(", '    "../src/gig-state.ts",', "    import.meta.url,", "  ).pathname],", "});"],
    lines: [2],
  },
  { what: ".pathname on the next line", source: ['const root = new URL("..", import.meta.url)', "  .pathname;"], lines: [1] },
  { what: ".pathname through optional chaining", source: ['const root = new URL("..", import.meta.url)?.pathname;'], lines: [1] },
  { what: "a template path", source: ["const file = new URL(`../src/${name}.ts`, import.meta.url).pathname;"], lines: [1] },
  {
    what: "a URL made from a kept URL",
    source: ['const root: URL = new URL("..", import.meta.url);', 'let src = new URL("src/", root);', "readdirSync(src.pathname);"],
    lines: [3],
  },
  { what: "a URL made inline from a kept URL", source: ['const root = new URL("..", import.meta.url);', 'readFileSync(new URL("data/library.json", root).pathname);'], lines: [2] },
];

const MUST_PASS: { what: string; source: string[] }[] = [
  { what: "an HTTP request path", source: ['const path = new URL(request.url ?? "/", "http://localhost").pathname;'] },
  { what: "a page fetch path", source: ['try { path = new URL(typeof input === "string" ? input : input.url, location.href).pathname; } catch {}'] },
  { what: "a Worker request path", source: ["const { pathname } = new URL(request.url);", "if (new URL(request.url).pathname === BACKUP_PATH) return;"] },
  { what: "the fix", source: ['const root = fileURLToPath(new URL("..", import.meta.url));', 'build({ entryPoints: [fileURLToPath(new URL("../src/gig-state.ts", import.meta.url))] });'] },
  {
    what: "a kept file URL used as a URL, beside an HTTP path",
    source: ['const root = new URL("..", import.meta.url);', 'readFileSync(new URL("src/styles.css", root), "utf8");', "const url = new URL(request.url);", "if (url.pathname === root.href) {}"],
  },
  { what: "a line comment", source: ['// was: new URL("..", import.meta.url).pathname', "const x = 1;"] },
  { what: "a block comment", source: ["/**", " * Old way:", ' * const root = new URL("..", import.meta.url).pathname;', " */", "const x = 1;"] },
  { what: "a string literal", source: ["const note = 'new URL(\"..\", import.meta.url).pathname';", 'const banner = "createRequire(import.meta.url); x.pathname";'] },
  { what: "template text", source: ["const help = `do not write new URL(\"..\", import.meta.url).pathname, ${FIX}`;"] },
  { what: "a regex literal", source: ['const bad = /new URL(".*", import.meta.url).pathname/;', "const ok = location.pathname;"] },
];

for (const { what, source, lines } of MUST_FLAG) {
  const found = badLines(source.join("\n"));
  check(found.join(",") === lines.join(","), `self-test flags ${what} at line ${lines.join(",")} (found: ${found.join(",") || "none"})`);
}
for (const { what, source } of MUST_PASS) {
  const found = badLines(source.join("\n"));
  check(found.length === 0, `self-test passes ${what} (found: ${found.join(",") || "none"})`);
}

const sourcesIn = (dir: string, pattern: RegExp) =>
  existsSync(join(root, dir))
    ? readdirSync(join(root, dir), { recursive: true })
        .map((name) => `${dir}/${String(name).replaceAll("\\", "/")}`)
        .filter((file) => pattern.test(file) && !/(^|\/)(node_modules|\.[^/]+)\//.test(file))
    : [];

const files = [
  ...sourcesIn("scripts", /\.(ts|mjs)$/),
  ...(existsSync(join(root, "vite.config.ts")) ? ["vite.config.ts"] : []),
  ...sourcesIn("worker", /\.ts$/),
  ...sourcesIn("tests", /\.(ts|mts|mjs|js)$/),
].sort();

let offenders = 0;
for (const file of files) {
  const lines = badLines(readFileSync(join(root, file), "utf8"));
  if (lines.length === 0) continue;
  offenders += 1;
  check(false, `${file}:${lines.join(",")} reads .pathname from a file URL, which is /C:/... on Windows: ${FIX}`);
}
check(files.length > 0 && offenders === 0, `${files.length} files build file paths without reading .pathname from a file URL (${offenders} offending)`);

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");
