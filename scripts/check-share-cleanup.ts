// The share-storage batch retired the band Setlists tab. This check keeps the names that tab left with no caller gone:
// each removed name has no hit under src/, worker/ or scripts/ (this file is skipped, it has to name them), a planted use
// turns the scan red, and the code that still has a caller (the sharer's SetlistEditor, the band_setlists table) stays.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SELF = "scripts/check-share-cleanup.ts";
const DIRS = ["src", "worker", "scripts"];
const TEXT = /\.(tsx?|mjs|cjs|js|css|json|html|sql)$/;

/** Removed from src/band-library-model.ts: the band setlist tab's sort, filter and tag list, and a type nothing used. */
export const REMOVED = ["SETLIST_SORTS", "SetlistSort", "visibleSetlists", "setlistTags", "CopiedSong"];

export type Hit = { file: string; line: number };

/** Every file under `dirs` the scan reads, as repo paths with forward slashes, except this check. */
export function sourceFiles(dirs = DIRS): Map<string, string> {
  const files = new Map<string, string>();
  for (const dir of dirs) {
    for (const name of readdirSync(join(root, dir), { recursive: true })) {
      const file = `${dir}/${String(name).replaceAll("\\", "/")}`;
      if (file === SELF || !TEXT.test(file) || file.includes("/node_modules/")) continue;
      files.set(file, readFileSync(join(root, file), "utf8"));
    }
  }
  return files;
}

/** Where `name` appears as a whole identifier (not inside a longer one) in `files`. */
export function hitsOf(name: string, files: Map<string, string>): Hit[] {
  const word = new RegExp(`(?<![\\w$])${name}(?![\\w$])`);
  const hits: Hit[] = [];
  for (const [file, text] of files) {
    text.split("\n").forEach((line, index) => {
      if (word.test(line)) hits.push({ file, line: index + 1 });
    });
  }
  return hits;
}

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};
const where = (hits: Hit[]) => hits.map((hit) => `${hit.file}:${hit.line}`).join(", ");

const files = sourceFiles();
check(
  files.has("src/band-library-model.ts") && files.has("worker/directory.ts") && !files.has(SELF),
  `the scan reads src/, worker/ and scripts/ (${files.size} files) and skips ${SELF}`,
);

let clean = true;
for (const name of REMOVED) {
  const hits = hitsOf(name, files);
  if (hits.length > 0) clean = false;
  check(hits.length === 0, hits.length === 0 ? `${name}: no hit` : `${name}: ${hits.length} hit(s) at ${where(hits)}`);
}
check(clean, "no removed name has a hit");

const planted = new Map(files);
planted.set("src/planted.ts", `import { visibleSetlists } from "./band-library-model";\nexport const rows = visibleSetlists;\n`);
const plantedHits = hitsOf("visibleSetlists", planted);
check(
  plantedHits.some((hit) => hit.file === "src/planted.ts" && hit.line === 1) &&
    !hitsOf("SetlistSort", new Map([["src/x.ts", "type SetlistSorts = 1;"]])).length,
  "a planted use of a removed name is a hit (whole names only: SetlistSorts is not SetlistSort)",
);

const tsx = files.get("src/band-library.tsx") ?? "";
const shared = files.get("src/shared-setlists.ts") ?? "";
check(
  /export function SetlistEditor\b/.test(tsx) && /h\(SetlistEditor,/.test(shared),
  "kept: SetlistEditor, which the sharer's Edit in Shared with me opens (src/shared-setlists.ts)",
);
check(
  [...files].some(([file, text]) => file.startsWith("worker/") && text.includes("band_setlists")),
  "kept: the band_setlists table and its routes in worker/",
);

if (failures > 0) {
  console.log(`${failures} failure(s)`);
  process.exit(1);
}
console.log("all share-cleanup cases pass");
