import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { stylesText } from "./styles-text.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const sources = ["src", "worker"].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true })
    .map((name) => String(name).replaceAll("\\", "/"))
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => `${dir}/${name}`),
);
const text = new Map(sources.map((file) => [file, readFileSync(join(root, file), "utf8")]));

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const filesWith = (pattern: RegExp, dir = "") => sources.filter((file) => file.startsWith(dir) && pattern.test(text.get(file)!));

const ONE_COPY: { what: string; pattern: RegExp; home: string | string[]; dir?: string; pending?: "pending until l1" }[] = [
  { what: "base64url encoding on the phone", pattern: /btoa\(/, home: "src/password.ts", dir: "src/" },
  { what: "Escape closes a sheet", pattern: /event\.key === "Escape"\) onClose\(\)/, home: "src/hooks.ts" },
  { what: "reading one cookie from a Cookie header", pattern: /\.split\(";"\)/, home: "worker/session.ts" },
  { what: "the request body size cap", pattern: /Refused\("too-large", 413\)/, home: "worker/refused.ts" },
  { what: "what counts as the same @name", pattern: /replace\(\/\^@\/, ""\)\.toLowerCase\(\)/, home: "src/handle.ts" },
  { what: "what counts as the same email address", pattern: /\b(?:function|const)\s+normalizeEmail\b/, home: "src/email.ts" },
  { what: "the @name made from a display name", pattern: /normalize\("NFKD"\)/, home: "src/handle.ts" },
  { what: "the app's name", pattern: /"Groovist"/, home: "src/data-kinds.ts", dir: "src/" },
  { what: "the room view: messages, composer and mute, on its screen and on the band page", pattern: /function Room\b/, home: "src/room.tsx" },
  { what: "the length counter under a text field", pattern: /\b(?:function|const)\s+FieldCounter\b|"Limit reached"|field-counter is-full/, home: "src/account.tsx", dir: "src/" },
  {
    what: "the room socket, chat's and the gig's own line (a 4404 lineup close ends the gig line, not chat)",
    pattern: /new WebSocket\(/,
    home: ["src/chat.tsx", "src/links/server-link.ts"],
    dir: "src/",
  },
  { what: "the stage bar: Prev, Scroll, Next at 64 px", pattern: /function StageBar\b/, home: "src/stage-bar.tsx" },
  { what: "LeadSheet is the only sheet renderer", pattern: /className="sheet"/, home: "src/sheet.tsx", dir: "src/" },
  { what: "ROUTE_WORDS, the words for each kind of live link", pattern: /server: "Through the server"/, home: "src/routes.ts", dir: "src/" },
  { what: "unzip, the one zip reader, for a .zip and a .docx", pattern: /DecompressionStream\(|0x06054b50/, home: "src/import-read.ts", dir: "src/" },
  { what: "decodeText, which picks the encoding of a text file", pattern: /new TextDecoder\("utf-8", \{ fatal: true \}\)/, home: "src/song-import-model.ts", dir: "src/" },
  { what: "L1.9 the song listener, so analysis runs off the main thread,", pattern: /new SongListener\(/, home: "src/learn-worker.ts", dir: "src/" },
  { what: "general web search URL for chords and lyrics", pattern: /\b(?:function|const)\s+sheetSearchUrl\b/, home: "src/song-search-model.ts", dir: "src/" },
  { what: "general web search URL for lyrics", pattern: /\b(?:function|const)\s+lyricsSearchUrl\b/, home: "src/song-search-model.ts", dir: "src/" },
  { what: "general web search URL for chords", pattern: /\b(?:function|const)\s+chordsSearchUrl\b/, home: "src/song-search-model.ts", dir: "src/" },
  { what: "web search link for chords and lyrics", pattern: /className=\{[^}]*"find-chords"|className="find-chords"/, home: "src/song-search.tsx", dir: "src/" },
  { what: "smart paste reader", pattern: /\b(?:function|const)\s+readPaste\b/, home: "src/song-paste.ts", dir: "src/" },
  { what: "Learn this song chooser definition", pattern: /\b(?:function|const)\s+LearnChooser\b/, home: "src/learn-chooser.tsx", dir: "src/" },
  { what: "Learn this song chooser mount", pattern: /<LearnChooser\b/, home: "src/scroll-sheet.tsx", dir: "src/" },
  { what: "reading a stored song on the phone", pattern: /\b(?:function|const)\s+songFromStored\b/, home: "src/storage.ts", dir: "src/" },
  { what: "writing a stored song on the phone", pattern: /\b(?:function|const)\s+songToStored\b/, home: "src/storage.ts", dir: "src/" },
  { what: "reading a song at the phone's door", pattern: /\b(?:function|const)\s+songFromSent\b/, home: "src/band-library-model.ts", dir: "src/" },
  { what: "shaping a song the phone sends", pattern: /\b(?:function\s+sent\s*\(|const\s+sent\s*=\s*\()/, home: "src/band-library.tsx", dir: "src/" },
  { what: "back icon", pattern: /d="\s*M\s*10\.5[\s,]+3\.5[\s,]+5\.5[\s,]+8\s*l\s*5[\s,]+4\.5\s*"/, home: "src/controls.tsx", dir: "src/" },
  { what: "freezing a parsed song so no screen edits the shared parse", pattern: /Object\.freeze\(song\.body\)/, home: "src/band-library-model.ts", dir: "src/" },
];

for (const { what, pattern, home, dir, pending } of ONE_COPY) {
  const found = filesWith(pattern, dir);
  const homes = [home].flat();
  const ok = found.length === homes.length && homes.every((file) => found.includes(file));
  const where = `${what} lives only in ${homes.join(" and ")} (found in: ${found.join(", ") || "none"})`;
  if (!pending) check(ok, where);
  else if (ok) check(false, `${where}: it holds now, so remove its "${pending}" mark`);
  else console.log(`FAIL ${where} (${pending})`);
}

const lines = (file: string) => text.get(file)?.split("\n").length ?? 0;
const defines = (file: string, name: string) => new RegExp(`^(export )?(async )?(function|const|interface|type) ${name}\\b`, "m").test(text.get(file) ?? "");

check(lines("src/App.tsx") <= 500, `src/App.tsx is at most 500 lines (has ${lines("src/App.tsx")})`);
check(!["parseHash", "SongList", "SetlistList", "SongBody", "Tab"].some((name) => defines("src/App.tsx", name)), "route parsing and the library lists live outside src/App.tsx");
check(lines("worker/directory-account.ts") <= 600, `worker/directory-account.ts is at most 600 lines (has ${lines("worker/directory-account.ts")})`);
check(!["handleDirectoryRequest", "signedIn", "readBody", "Context", "Reply"].some((name) => defines("worker/directory-account.ts", name)), "the Directory request plumbing lives outside the account routes");
check(
  ["worker/codes.ts", "worker/directory-friends.ts"].every((file) => /import \{[^}]*\bsignedIn\b[^}]*\} from "\.\/directory-http"/.test(text.get(file)! ?? "")),
  "codes and friends routes take signedIn from directory-http, not from the account routes",
);

// N9: Removed bass table names appear in none of music.ts, sheet.tsx, types.ts, styles.css
{
  const css = stylesText();
  const musicGone = [
    "splitAliases",
    "aliasMap",
    "songUsesMinorSuffix",
    "SIMPLE_DEGREE",
    "convertNoteNames",
    "displayBassNote",
    "OPEN_STRINGS",
    "ORDINALS",
    "easiestPlace",
    "displayPlace",
    "nashvilleNumber",
    "displayChordCell",
    "BassNote",
  ].filter((name) => new RegExp(`\\b${name}\\b`).test(text.get("src/music.ts") ?? ""));
  const sheetGone = ["Your bass notes", "BassTable", "displayBassNote", "displayChordCell", "displayPlace", "nashvilleNumber"].filter((name) =>
    (text.get("src/sheet.tsx") ?? "").includes(name),
  );
  const typesGone = ["BassNote", "bassNotes"].filter((name) => new RegExp(`\\b${name}\\b`).test(text.get("src/types.ts") ?? ""));
  const cssHasBass = /\.bass\b/.test(css);
  const leftover = [
    ...musicGone.map((n) => `src/music.ts:${n}`),
    ...sheetGone.map((n) => `src/sheet.tsx:${n}`),
    ...typesGone.map((n) => `src/types.ts:${n}`),
    ...(cssHasBass ? ["src/styles.css:.bass"] : []),
  ];
  check(
    leftover.length === 0,
    `N9: src/music.ts, src/sheet.tsx, src/types.ts and src/styles.css name none of the removed bass-table items${leftover.length ? ` (found: ${leftover.join(", ")})` : ""}`,
  );
}

// W14: worker/ holds one reader of a stored song; no file but worker/room-library.ts calls JSON.parse on a song column
{
  const readers = filesWith(/\b(?:function|const)\s+storedSong\b/, "worker/");
  const songJson = filesWith(/JSON\.parse\(\s*[^)]*\.songs?\b/, "worker/").filter((file) => file !== "worker/room-library.ts");
  check(
    readers.length === 1 && readers[0] === "worker/room-library.ts" && songJson.length === 0,
    `W14: worker/ holds one storedSong reader (worker/room-library.ts) and no other worker file calls JSON.parse on a song column (readers: ${readers.join(", ") || "none"}; song JSON.parse: ${songJson.join(", ") || "none"})`,
  );
}

// Same-stem ban and TS5097 suppression ban in src/
{
  const srcFiles = sources.filter((file) => file.startsWith("src/")).sort();
  const tsStems = new Set(srcFiles.filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts")).map((file) => file.slice(0, -3)));
  const sameStem = srcFiles.filter((file) => file.endsWith(".tsx") && tsStems.has(file.slice(0, -4))).map((file) => file.slice(0, -4));
  if (sameStem.length === 0) {
    check(true, "no src/ .ts and .tsx files share a stem");
  } else {
    for (const stem of sameStem) {
      check(false, `${stem}.ts and ${stem}.tsx share a stem; rename the logic file to ${stem}-model.ts`);
    }
  }

  const ts5097: string[] = [];
  for (const file of srcFiles) {
    const fileLines = (text.get(file) ?? "").split(/\r?\n/);
    fileLines.forEach((line, index) => {
      if (/@ts-expect-error\b.*\bTS5097\b/.test(line)) {
        ts5097.push(`${file}:${index + 1}`);
      }
    });
  }
  if (ts5097.length === 0) {
    check(true, "no src/ file suppresses TS5097");
  } else {
    for (const loc of ts5097) {
      check(false, `${loc} suppresses TS5097; the cause is a same-stem .ts/.tsx pair, rename the logic file to *-model.ts`);
    }
  }
}

// Orphan product files: every .ts/.tsx under src/ and worker/ (not .d.ts) must be reachable from an app entry point
{
  const ENTRY_POINTS = ["src/main.tsx", "worker/index.ts", "src/learn-worker.ts"];
  const ORPHAN_ALLOWLIST: string[] = [];
  const productFiles = sources.filter((file) => !file.endsWith(".d.ts")).sort();
  const productSet = new Set(productFiles);

  const resolveImport = (fromFile: string, spec: string): string | null => {
    if (!spec.startsWith(".")) return null;
    const base = posix.normalize(posix.join(posix.dirname(fromFile), spec));
    const candidates = [base];
    if (base.endsWith(".js")) {
      const stem = base.slice(0, -3);
      candidates.push(`${stem}.ts`, `${stem}.tsx`);
    } else if (base.endsWith(".jsx")) {
      candidates.push(`${base.slice(0, -4)}.tsx`);
    } else if (!/\.\w+$/.test(base)) {
      candidates.push(`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`);
    }
    return candidates.find((candidate) => productSet.has(candidate)) ?? null;
  };

  const specifiersIn = (content: string): string[] => {
    const specs: string[] = [];
    const patterns = [
      /^\s*(?:import|export)\s+(?:type\s+)?[^;'"`]*?\bfrom\s*["']([^"']+)["']/gm,
      /^\s*import\s*["']([^"']+)["']/gm,
      /\bimport\(\s*["']([^"']+)["']\s*\)/g,
      /\bnew\s+URL\(\s*["']([^"']+)["']/g,
    ];
    for (const pattern of patterns) {
      for (const match of content.matchAll(pattern)) specs.push(match[1]);
    }
    return specs;
  };

  const reachable = new Set<string>();
  const queue = [...ENTRY_POINTS];
  for (let i = 0; i < queue.length; i += 1) {
    const file = queue[i];
    if (reachable.has(file) || !productSet.has(file)) continue;
    reachable.add(file);
    for (const spec of specifiersIn(text.get(file) ?? "")) {
      const target = resolveImport(file, spec);
      if (target && !reachable.has(target)) queue.push(target);
    }
  }

  const allow = new Set(ORPHAN_ALLOWLIST);
  const orphans = productFiles.filter((file) => !reachable.has(file) && !allow.has(file));
  if (orphans.length === 0) {
    check(true, "every src/ and worker/ file is reachable from an app entry point");
  } else {
    for (const file of orphans) {
      check(false, `${file} is unreachable from the app; delete it, or import it from the code that uses it. A file only a check script bundles is dead product code.`);
    }
  }

  for (const allowed of ORPHAN_ALLOWLIST) {
    check(productSet.has(allowed), `orphan allowlist entry ${allowed} still exists (remove it from ORPHAN_ALLOWLIST when deleted)`);
    check(!reachable.has(allowed), `orphan allowlist entry ${allowed} is still unreachable (remove it from ORPHAN_ALLOWLIST once wired in)`);
  }
}

// Dangling paths: no package.json script command and no static ../ import in scripts/*.ts|mjs may point at a missing file
{
  const FIX = "delete the script and its package.json entry together, with its entries in scripts/ci-shard.mjs and scripts/ci-check-seconds.json";
  const pkg: { scripts?: Record<string, string> } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const missingScriptTargets: string[] = [];
  for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) {
    for (const token of cmd.split(/\s+/)) {
      if (/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._/-]+\.(?:ts|tsx|js|mjs|cjs|sh)$/.test(token) && !existsSync(join(root, token))) {
        missingScriptTargets.push(`package.json script "${name}" points at missing file ${token}`);
      }
    }
  }
  if (missingScriptTargets.length === 0) {
    check(true, "every package.json script file target exists");
  } else {
    for (const problem of missingScriptTargets) {
      check(false, `${problem}; ${FIX}`);
    }
  }

  const scriptFiles = readdirSync(join(root, "scripts"))
    .filter((file) => /\.(?:ts|mjs)$/.test(file))
    .sort();
  const missingImports: string[] = [];
  for (const file of scriptFiles) {
    const rel = `scripts/${file}`;
    const content = readFileSync(join(root, rel), "utf8");
    for (const match of content.matchAll(/^import\s+(?:type\s+)?(?:[^;'"`]*?\bfrom\s*)?["'](\.\.\/[^"']+)["']/gm)) {
      const spec = match[1];
      const resolved = posix.normalize(posix.join("scripts", spec));
      const candidates = [resolved];
      if (!/\.\w+$/.test(resolved)) {
        candidates.push(`${resolved}.ts`, `${resolved}.tsx`, `${resolved}.mjs`, `${resolved}.js`);
      } else if (resolved.endsWith(".js")) {
        candidates.push(`${resolved.slice(0, -3)}.ts`, `${resolved.slice(0, -3)}.tsx`);
      }
      if (!candidates.some((candidate) => existsSync(join(root, candidate)))) {
        missingImports.push(`${rel} imports missing "${spec}" (${resolved})`);
      }
    }
  }
  if (missingImports.length === 0) {
    check(true, "every static ../ import in scripts/*.ts|mjs resolves to an existing file");
  } else {
    for (const problem of missingImports) {
      check(false, `${problem}; ${FIX}`);
    }
  }
}

// spike/ must not return: the parked local-network experiment was deleted
{
  check(!existsSync(join(root, "spike")), "spike/ experiment was removed and must not return");
}

// Guard rows: logged repeat misses a static text pattern can catch (reports/aie-repeat-miss-rows/REPORT.md has the
// sorted list and the misses left out). Each hit is one FAIL. ONE_COPY_WATCH=0 skips them all.
{
  const pkg: { scripts?: Record<string, string> } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const comment = /^\s*(?:\/\/|\/\*|\*)/;
  const linesWhere = (files: string[], hit: (line: string) => boolean) =>
    files.flatMap((file) =>
      (text.get(file) ?? "").split(/\r?\n/).flatMap((line, index) => (!comment.test(line) && hit(line) ? [`${file}:${index + 1}`] : [])),
    );
  const GUARDS: { what: string; off?: boolean; fix: string; hits: () => string[] }[] = [
    {
      // EC-67, PR #165 twice: 4b5dceb src/lazy-sheet.tsx:33 and :84 (effect-time), 1bdb9eb :79 (module load).
      what: "an import.meta.env read with no `!import.meta.env ||` guard, in a src/ file a check can bundle with esbuild",
      fix: "read the flag inside the effect behind `!import.meta.env ||` (EC-67); only src/main.tsx, the Vite entry no check bundles, reads it bare",
      hits: () =>
        linesWhere(
          sources.filter((file) => file.startsWith("src/") && file !== "src/main.tsx"),
          (line) => /\bimport\.meta\.env\.\w/.test(line) && !/!\s*import\.meta\.env\s*\|\|/.test(line),
        ),
    },
    {
      // EC-79, PR #186 twice (verifies at 619056d and a7d19d9): scripts/check-usage-limits.ts held the only case
      // for the cap fallback, and no package.json line ran it, so CI never did.
      what: "a scripts/check-<name>.ts with no check:<name> in package.json, so verify and CI never run it",
      fix: "register it as check:<name> in package.json, or move its cases into a registered check and delete it (EC-79)",
      hits: () =>
        readdirSync(join(root, "scripts"))
          .filter((file) => /^check-[\w-]+\.ts$/.test(file) && !(`check:${file.slice(6, -3)}` in (pkg.scripts ?? {})))
          .sort()
          .map((file) => `scripts/${file}:1`),
    },
    {
      // AIE-talk pick 3 (aie-import-wall): no file under src/ imports from worker/, so the phone bundle never pulls
      // server code. Worker imports of shared src/ model files stay allowed. IMPORT_WALL_WATCH=0 skips this row.
      what: "src-imports-worker",
      off: process.env.IMPORT_WALL_WATCH === "0",
      fix: "move the shared code to a src/ model file",
      hits: () => {
        const patterns = [
          /^[ \t]*(?:import|export)\s+(?:type\s+)?[^;='"()`]*?\bfrom\s*["']([^"']+)["']/gm,
          /^[ \t]*import\s*["']([^"']+)["']/gm,
          /(?<![.\w$])import\s*\(\s*["']([^"']+)["']/g,
        ];
        const resolvesUnderWorker = (fromFile: string, spec: string) => {
          const bare = spec.split(/[?#]/, 1)[0];
          const resolved = bare.startsWith(".")
            ? posix.normalize(posix.join(posix.dirname(fromFile), bare))
            : bare.startsWith("/")
              ? posix.normalize(bare.slice(1))
              : "";
          return resolved === "worker" || resolved.startsWith("worker/");
        };
        const found: string[] = [];
        for (const file of sources.filter((f) => f.startsWith("src/")).sort()) {
          const clean = (text.get(file) ?? "").replace(/"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, (token) =>
            token[0] === "/" ? token.replace(/[^\r\n]/g, " ") : token,
          );
          const lines = new Set<number>();
          for (const pattern of patterns) {
            for (const match of clean.matchAll(pattern)) {
              const spec = match[1];
              if (!resolvesUnderWorker(file, spec)) continue;
              const at = (match.index ?? 0) + match[0].lastIndexOf(spec);
              lines.add(clean.slice(0, at).split("\n").length);
            }
          }
          for (const line of [...lines].sort((a, b) => a - b)) found.push(`${file}:${line}`);
        }
        return found;
      },
    },
  ];
  for (const { what, off, fix, hits } of GUARDS) {
    if (off || process.env.ONE_COPY_WATCH === "0") {
      console.log(`skip ${what} (switched off)`);
      continue;
    }
    const found = hits();
    if (found.length === 0) check(true, `no hit: ${what}`);
    for (const at of found) check(false, `${what}: ${at}. Fix: ${fix}`);
  }
}

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");
