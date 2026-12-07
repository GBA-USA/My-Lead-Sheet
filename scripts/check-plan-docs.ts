// The plan-document checks, one run: docs/PLAN-bulk-import.md, docs/PLAN-chord-grab.md and docs/PLAN-chordpro-backbone.md
// against their briefs in docs/cooks/. This file replaces check:bulk-import-plan, check:chord-grab-plan and
// check:chordpro-plan (docs/check-trim-ledger.md maps each old assert to its line here). Each old check is one section
// below, word for word, printing its old lines with a `[bulk-import-plan]`, `[chord-grab-plan]` or `[chordpro-plan]` tag.
// Each section also runs against plan text with a known fault, and must say FAIL there: a section that cannot fail
// proves nothing.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/chordpro.ts";
import type { ChartLine, ChartSection } from "../src/types.ts";

type PlanLine = ChartLine;
type PlanSection = ChartSection;
type PlanSong = SongContent;
type Check = (ok: boolean, message: string) => void;
type Read = (file: string) => string;

const root = fileURLToPath(new URL("..", import.meta.url));
const readFile: Read = (file) => readFileSync(join(root, file), "utf8").replaceAll("\r\n", "\n");

let failures = 0;
const printer =
  (tag: string): Check =>
  (ok, message) => {
    if (!ok) failures += 1;
    console.log(`${ok ? "ok  " : "FAIL"} [${tag}] ${message}`);
  };

/** Runs a section on a read with one file changed, and says FAIL unless the section failed with the expected line. */
async function mustFail(tag: string, label: string, file: string, from: RegExp, to: string, expect: RegExp, run: (read: Read, check: Check) => void | Promise<void>) {
  const before = readFile(file);
  if (!from.test(before)) {
    printer(tag)(false, `the fault "${label}" finds no ${from} in ${file}`);
    return;
  }
  const faulty = before.replace(from, to);
  const read: Read = (name) => (name === file ? faulty : readFile(name));
  const said: string[] = [];
  await run(read, (ok, message) => {
    if (!ok) said.push(message);
  });
  const hit = said.filter((message) => expect.test(message));
  printer(tag)(hit.length > 0, `with ${label}, the section says FAIL: "${(hit[0] ?? said[0] ?? "nothing failed").slice(0, 90)}" (${said.length} FAIL lines)`);
}

// ---- was check:bulk-import-plan

const BULK_PLAN = "docs/PLAN-bulk-import.md";
const bulkBriefs = readdirSync(join(root, "docs/cooks"))
  .filter((name) => /^bulk-import-.*\.md$/.test(name))
  .sort()
  .map((name) => `docs/cooks/${name}`);

function bulkImportPlan(read: Read, check: Check) {
  const PLAN = BULK_PLAN;
  const MISSING_TABLE = "What the player sees when something is missing";
  const MUST_HANDLE_TABLE = "Must handle, and the cases that prove it";
  const MUST_HANDLE_RULES = "Must handle in every feature";
  const briefs = bulkBriefs;
  const text = new Map([PLAN, ...briefs].map((file) => [file, read(file)]));
  const plan = text.get(PLAN)!;

  type Table = { heading: string; header: string[]; rows: string[][] };

  function tablesOf(markdown: string): Table[] {
    const tables: Table[] = [];
    let heading = "";
    let open: string[][] | null = null;
    for (const line of [...markdown.split("\n"), ""]) {
      if (line.startsWith("|")) {
        open ??= [];
        open.push(line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()));
        continue;
      }
      if (open) tables.push({ heading, header: open[0], rows: open.slice(2) });
      open = null;
      const title = /^#+ (.*)$/.exec(line);
      if (title) heading = title[1];
    }
    return tables;
  }

  const defined = new Map<string, number[]>();
  const define = (letter: string, n: string) => defined.set(letter, [...(defined.get(letter) ?? []), Number(n)]);
  for (const body of text.values()) for (const [, letter, n] of body.matchAll(/^- ([A-Z])(\d+)\. /gm)) define(letter, n);
  for (const [, n] of plan.matchAll(/^\| D(\d+) \|/gm)) define("D", n);
  const last = (letter: string) => defined.get(letter)?.length ?? 0;
  const isDefined = (id: string) => (defined.get(id[0]) ?? []).includes(Number(id.slice(1)));
  const idsIn = (cell: string) => cell.match(/\b[A-Z]\d+\b/g) ?? [];

  for (const [letter, ids] of [...defined].sort()) {
    check(ids.every((n, i) => n === i + 1), `${letter}1 to ${letter}${ids.length} are each defined once, in order (found: ${ids.join(", ")})`);
    const stale: string[] = [];
    for (const [file, body] of text) {
      body.split("\n").forEach((line, i) => {
        for (const [, end] of line.matchAll(new RegExp(`\\b${letter}1 to ${letter}?(\\d+)\\b`, "g"))) if (Number(end) !== ids.length) stale.push(`${letter}${end} at ${file}:${i + 1}`);
      });
    }
    check(stale.length === 0, `every "${letter}1 to" range in the plan and the briefs ends at ${letter}${ids.length} (stale: ${stale.join(", ") || "none"})`);
  }

  const handoff = (body: string) => [...body.matchAll(/```text\n(## HANDOFF\n[\s\S]*?)\n```/g)].map((m) => m[1]);
  const planHandoffs = handoff(plan);
  const doneMeans = planHandoffs.map((block) => /^DONE MEANS: .*$/m.exec(block)?.[0] ?? "").join("\n");
  for (const file of briefs) {
    const blocks = handoff(text.get(file)!);
    check(blocks.length === 1 && planHandoffs.includes(blocks[0]), `the HANDOFF block of ${file} equals its copy in the plan`);
  }
  for (const letter of [...defined.keys()].filter((l) => l !== "D").sort()) {
    check(new RegExp(`\\b${letter}1 to ${letter}${last(letter)}\\b`).test(doneMeans), `a DONE MEANS line requires ${letter}1 to ${letter}${last(letter)}`);
  }

  const tables = tablesOf(plan);
  const casesOf = (table: Table | undefined, row: string[]) => (table?.header.at(-1) === "Cases" ? idsIn(row.at(-1) ?? "") : []);
  const named = (ids: string[]) => ids.length > 0 && ids.every(isDefined);

  for (const table of tables.filter((t) => t.header.at(-1) === "Cases" && t.heading !== MISSING_TABLE && t.heading !== MUST_HANDLE_TABLE)) {
    for (const row of table.rows) check(named(casesOf(table, row)), `"${table.heading}": "${row[0]}" names a required case (${casesOf(table, row).join(", ") || "none"})`);
  }

  const missing = tables.find((t) => t.heading === MISSING_TABLE);
  check((missing?.rows.length ?? 0) > 0, `the plan has the table "${MISSING_TABLE}"`);
  for (const row of missing?.rows ?? []) check(named(casesOf(missing, row)), `"${MISSING_TABLE}": "${row[0]}" names a required case (${casesOf(missing, row).join(", ") || "none"})`);

  const flat = (words: string) => words.replace(/\s+/g, " ").trim();
  const rules = (read("CLAUDE.md").split(`## ${MUST_HANDLE_RULES}\n`)[1] ?? "")
    .split(/\n## /)[0]
    .split(/\n(?=- )/)
    .map((rule) => flat(rule.replace(/^- /, "")))
    .filter(Boolean);
  const mustHandle = tables.find((t) => t.heading === MUST_HANDLE_TABLE);
  check(rules.length > 0, `CLAUDE.md lists rules under "${MUST_HANDLE_RULES}" (${rules.length})`);
  for (const rule of rules) {
    const row = mustHandle?.rows.find((r) => r[0].length >= 10 && rule.startsWith(flat(r[0])));
    const ids = row ? casesOf(mustHandle, row) : [];
    check(named(ids), `CLAUDE.md "${rule.slice(0, 48)}…" has a row under "${MUST_HANDLE_TABLE}" that names a required case (${ids.join(", ") || "none"})`);
  }
  check((mustHandle?.rows.length ?? 0) === rules.length, `"${MUST_HANDLE_TABLE}" has one row for each CLAUDE.md rule (${mustHandle?.rows.length ?? 0} of ${rules.length})`);
}

// ---- was check:chord-grab-plan

function chordGrabPlan(read: Read, check: Check) {
  const PLAN = "docs/PLAN-chord-grab.md";
  const plan = read(PLAN);

  const COOKS = [
    { letter: "W", brief: "chord-grab-worker" },
    { letter: "A", brief: "chord-grab-app" },
    { letter: "C", brief: "chord-grab-canary" },
    { letter: "S", brief: "chord-grab-share" },
  ];

  type Design = { what: string; heading: string; letter: string } & ({ kind: "list" } | { kind: "table"; firstColumn: string });
  const DESIGNED: Design[] = [
    { what: "the Grab flow", heading: "### The flow", letter: "A", kind: "list" },
    { what: "the table of what the player sees when a Grab fails", heading: "### What the player sees when something fails", letter: "A", kind: "table", firstColumn: "Case" },
    { what: "the table of Worker refusals", heading: "### Routes", letter: "W", kind: "table", firstColumn: "Reason" },
    { what: "the table of how a block and a layout change look", heading: "### How a block and a layout change look to the Worker", letter: "W", kind: "table", firstColumn: "What the site sends" },
    { what: "the table of what a share shows", heading: "### Design", letter: "S", kind: "table", firstColumn: "What was shared" },
  ];

  const cases = new Map<string, string>();
  const repeated: string[] = [];
  for (const [, id, text] of plan.matchAll(/^- ([A-Z]\d+)\. (.+)$/gm)) {
    if (cases.has(id)) repeated.push(id);
    cases.set(id, text);
  }
  const idsOf = (letter: string) => [...cases.keys()].filter((id) => id.startsWith(letter));
  const last = (letter: string) => idsOf(letter).length;

  const section = (heading: string) => {
    const lines = plan.split("\n");
    const start = lines.indexOf(heading);
    if (start < 0) return [];
    const end = lines.findIndex((line, i) => i > start && /^#{2,3} /.test(line));
    return lines.slice(start + 1, end < 0 ? lines.length : end);
  };

  const cells = (row: string) => row.split("|").slice(1, -1).map((cell) => cell.trim());
  const short = (text: string) => (text.length > 60 ? `${text.slice(0, 57)}...` : text);
  const labels = (text: string) => [...text.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]).filter((label) => !label.endsWith("."));

  type Line = { name: string; text: string; ids: string[] };

  function designedLines(design: Design): { lines: Line[]; problem?: string } {
    const body = section(design.heading);
    if (design.kind === "list") {
      const items = body.filter((line) => /^(\d+\.|-) \*\*/.test(line));
      return {
        lines: items.map((text) => {
          const tag = /Cases? ([A-Z]\d+(?:, [A-Z]\d+)*)\.$/.exec(text);
          return { name: /\*\*([^*]+)\*\*/.exec(text)![1], text: tag ? text.slice(0, tag.index) : text, ids: tag ? tag[1].split(", ") : [] };
        }),
        problem: items.length ? undefined : `no step or entry found under "${design.heading}"`,
      };
    }
    const header = body.findIndex((line) => line.startsWith("|") && cells(line)[0] === design.firstColumn);
    if (header < 0) return { lines: [], problem: `no table whose first column is "${design.firstColumn}" under "${design.heading}"` };
    const rows: string[][] = [];
    for (let i = header + 2; i < body.length && body[i].startsWith("|"); i++) rows.push(cells(body[i]));
    const column = cells(body[header]).indexOf("Cases");
    return {
      lines: rows.map((row) => ({
        name: row[0],
        text: row.filter((_, i) => i !== column).join(" | "),
        ids: column < 0 ? [] : (row[column] ?? "").split(/,\s*/).filter(Boolean),
      })),
      problem: column < 0 ? `it has no Cases column, so none of its ${rows.length} rows names a case` : undefined,
    };
  }

  for (const { letter } of COOKS) {
    const ids = idsOf(letter);
    const inOrder = ids.length > 0 && ids.every((id, i) => id === `${letter}${i + 1}`) && !repeated.some((id) => id.startsWith(letter));
    check(inOrder, `cases ${letter}1 to ${letter}${ids.length} are numbered in order with no gap and no repeat`);
  }

  for (const design of DESIGNED) {
    const { lines, problem } = designedLines(design);
    let bad = 0;
    const fail = (message: string) => {
      bad += 1;
      check(false, `${design.what}: ${message}`);
    };
    if (problem) fail(problem);
    for (const line of lines) {
      const known = line.ids.filter((id) => cases.has(id));
      const unknown = line.ids.filter((id) => !cases.has(id));
      if (unknown.length) fail(`"${short(line.name)}" names ${unknown.join(", ")}, which the case list does not hold`);
      else if (!line.ids.length && !problem) fail(`"${short(line.name)}" names no case`);
      const pool = known.length ? known : idsOf(design.letter);
      const where = known.length ? `none of the cases it names (${known.join(", ")}) says` : `no ${design.letter} case says`;
      for (const label of new Set(labels(line.text))) {
        if (!pool.some((id) => cases.get(id)!.includes(`**${label}**`))) fail(`"${short(line.name)}" shows **${label}**, and ${where} **${label}**`);
      }
    }
    if (!bad) check(true, `${design.what}: each of its ${lines.length} lines names a case that exists, and each control on a line is in a case that line names`);
  }

  const stops = [.../export type GrabStop = ([^;]+);/.exec(plan)?.[1].matchAll(/"([a-z-]+)"/g) ?? []].map((m) => m[1]);
  const stopRows = designedLines(DESIGNED[1]).lines.map((line) => /^[^|]*\| `([a-z-]+)`/.exec(line.text)?.[1]).filter(Boolean);
  check(
    stops.length > 0 && stops.every((stop) => stopRows.filter((row) => row === stop).length === 1) && stopRows.every((row) => stops.includes(row!)),
    `each GrabStop value has exactly one row of words (values: ${stops.join(", ") || "none"}; rows: ${stopRows.join(", ") || "none"})`,
  );

  const handoff = (text: string) => /^## HANDOFF\n(?:.*\n)*?NEEDS OWNER:.*$/m.exec(text)?.[0] ?? "";
  for (const { letter, brief } of COOKS) {
    const file = `docs/cooks/${brief}.md`;
    const standalone = read(file);
    const start = plan.search(new RegExp(`^### 6\\.\\d Brief: \`${brief}\`$`, "m"));
    const inPlan = start < 0 ? "" : plan.slice(start, plan.indexOf("\n### ", start + 1) < 0 ? undefined : plan.indexOf("\n### ", start + 1));
    check(handoff(inPlan) !== "" && handoff(inPlan) === handoff(standalone), `the HANDOFF of ${file} equals the one in section 6 of the plan`);

    const n = last(letter);
    const claims = [
      { where: `DONE MEANS of ${file}`, found: new RegExp(`^DONE MEANS: cases ${letter}1 to ${letter}(\\d+) `, "m").exec(standalone) },
      { where: `DONE MEANS of the plan's ${brief} brief`, found: new RegExp(`^DONE MEANS: cases ${letter}1 to ${letter}(\\d+) `, "m").exec(inPlan) },
      { where: `"Tests first" of ${file}`, found: new RegExp(`Cases ${letter}1 to ${letter}(\\d+)[^.]* fail on that commit`).exec(standalone) },
      { where: `"Tests first" of the plan's ${brief} brief`, found: new RegExp(`Cases ${letter}1 to ${letter}(\\d+)[^.]* fail on that commit`).exec(inPlan) },
      { where: `the Unit box of the plan's ${brief} verification`, found: new RegExp(`prints \`ok\` for ${letter}1 to ${letter}(\\d+)\\.`).exec(plan) },
    ];
    const off = claims.filter(({ found }) => Number(found?.[1]) !== n).map(({ where, found }) => `${where} says ${found ? `${letter}${found[1]}` : "nothing"}`);
    check(off.length === 0, `every place that says how far the ${brief} cases run says ${letter}1 to ${letter}${n}${off.length ? ` (${off.join("; ")})` : ""}`);
  }

  const section2 = plan.slice(plan.indexOf("\n## 2. "), plan.indexOf("\n## 3. "));
  const pageSteps = section2.slice(section2.indexOf("\n`page` does this."), section2.indexOf("\n### Guards"));
  const redirectSentences = (cases.get("W13") ?? "").split(/(?<=\.) /).filter((sentence) => /redirect/i.test(sentence));
  check(
    pageSteps.includes('`redirect: "manual"`') && redirectSentences.some((sentence) => /sees no request/.test(sentence)),
    'no request leaves a site\'s host: the `page` steps say `redirect: "manual"`, and W13 says the stub sees no request on a redirect that leaves the host',
  );
  const routes = section("### Routes").join("\n");
  check(
    routes.includes("`CLAUDE.md`") && routes.includes("`BAND_ROUTES`"),
    "the Routes text names the `CLAUDE.md` route pattern (`BAND_ROUTES` merged into the Directory `ROUTES`) that `/api/grab/` leaves",
  );
}

// ---- was check:chordpro-plan

const CHORDPRO_PLAN = "docs/PLAN-chordpro-backbone.md";
const PHONE_BRIEF = "docs/cooks/chordpro-phone.md";
/** The commit the plan was written against. Its map and its tables describe the code at this commit. */
const BASE = "61f18be";

const codecBundle = await build({
  entryPoints: [join(root, "src/chordpro.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  logLevel: "silent",
});
const { chordProToSong, songToChordPro } = (await import(
  `data:text/javascript;base64,${Buffer.from(codecBundle.outputFiles[0].text).toString("base64")}`
)) as typeof import("../src/chordpro.ts");

// The build at BASE, as code: where a song enters and leaves the phone. It reads only git, never the plan, so it runs
// once and every run of the section below (the real one and the faulty ones) reads its result.
mkdirSync(join(root, ".verify-logs"), { recursive: true });
const tree = mkdtempSync(join(root, ".verify-logs", "chordpro-plan-"));
type OldBuild = typeof import("../src/backup.ts") & typeof import("../src/storage.ts");
let oldBuild: OldBuild;
let entering: string[];
let sending: string[];
try {
  const tar = execFileSync("git", ["archive", "--format=tar", BASE, "src", "data", "tsconfig.json", "scripts/learn-bands.json"], { cwd: root, maxBuffer: 1 << 28 });
  execFileSync("tar", ["-x", "-C", tree], { input: tar });
  const bundle = await build({ stdin: { contents: `export * from "./src/backup.ts"; export * from "./src/storage.ts";`, resolveDir: tree, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
  oldBuild = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

  // The sweep. Everything `api()` returns, everything read from a phone store and the parsed text of a song card is
  // typed as "this song may be text". Each file the compiler then refuses takes a song in at that place.
  const patch = (file: string, from: string, to: string) => {
    const before = readFileSync(join(tree, file), "utf8").replaceAll("\r\n", "\n");
    if (!before.includes(from)) throw new Error(`the sweep found no "${from}" in ${file} at ${BASE}`);
    writeFileSync(join(tree, file), before.replace(from, to));
  };
  writeFileSync(
    join(tree, "src/wire.ts"),
    `import type { Song } from "./types";
type Chart = Omit<Song, "ref" | "id" | "copy">;
export type SentSong = { chordpro: string };
export type Wire<T> = T extends Chart ? Chart | SentSong : T extends readonly (infer U)[] ? Wire<U>[] : T extends ArrayBuffer | ArrayBufferView ? T : T extends object ? { [K in keyof T]: Wire<T[K]> } : T;
`,
  );
  const wire = `import type { Wire } from "./wire";\n`;
  patch("src/sign-in-methods.ts", "export async function api<T>(path: string, body?: object): Promise<T> {", `${wire}export async function api<T>(path: string, body?: object): Promise<Wire<T>> {`);
  patch("src/sign-in-methods.ts", "  return reply as T;", "  return reply as Wire<T>;");
  patch("src/phone-db.ts", `): Promise<PhoneStores[S]["value"] | undefined> {`, `): Promise<Wire<PhoneStores[S]["value"]> | undefined> {`);
  patch("src/phone-db.ts", `as IDBRequest<PhoneStores[S]["value"] | undefined>);`, `as IDBRequest<PhoneStores[S]["value"] | undefined>) as never;`);
  patch("src/phone-db.ts", `): Promise<PhoneStores[S]["value"][]> {`, `): Promise<Wire<PhoneStores[S]["value"]>[]> {`);
  patch("src/phone-db.ts", `as IDBRequest<PhoneStores[S]["value"][]>);`, `as IDBRequest<PhoneStores[S]["value"][]>) as never;`);
  patch("src/phone-db.ts", "export function getFromPhone<", `${wire}export function getFromPhone<`);
  patch("src/send-song-model.ts", "const message = JSON.parse(text) as SongMessage;", "const message = JSON.parse(text) as Wire<SongMessage>;");
  patch("src/send-song-model.ts", "export function songMessageIn(", `${wire}export function songMessageIn(`);
  let refused = "";
  try {
    execFileSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "--noErrorTruncation", "-p", tree], { cwd: tree, maxBuffer: 1 << 28 });
  } catch (error) {
    refused = String((error as { stdout?: Buffer }).stdout ?? "");
  }
  // One block an error: its first line names the file, and the lines under it say which type did not fit.
  const blocks = refused.split(/^(?=src\/)/m).filter((block) => block.trim());
  entering = [...new Set(blocks.filter((block) => block.includes("SentSong")).map((block) => /^(src\/[\w-]+\.tsx?)\(/.exec(block)?.[1]))].filter((file): file is string => !!file).sort();
  const stray = blocks.filter((block) => !block.includes("SentSong")).map((block) => block.split("\n")[0]);
  if (stray.length) console.log(`note: the sweep's compile also said, about something other than a song:\n${stray.join("\n")}`);
  sending = execFileSync("git", ["grep", "-l", "-E", "\\bcontent\\(", BASE, "--", "src"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter(Boolean)
    .map((line) => line.slice(BASE.length + 1))
    .sort();
} finally {
  rmSync(tree, { recursive: true, force: true });
}
const sheetAtBase = execFileSync("git", ["show", `${BASE}:src/sheet.tsx`], { cwd: root, encoding: "utf8" }).split("\n");

class FakeStorage {
  map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

/** `oldTab` runs the old build's backup and storage once; the faulty runs skip it, since it changes the old build's state. */
async function chordproPlan(read: Read, check: Check, oldTab: boolean) {
  const plan = read(CHORDPRO_PLAN);
  const phoneBrief = read(PHONE_BRIEF);

  const COOKS = [
    { letters: ["C", "N"], brief: "chordpro-codec" },
    { letters: ["W"], brief: "chordpro-worker" },
    { letters: ["P"], brief: "chordpro-phone" },
  ];

  const cases = new Map<string, string>();
  const repeated: string[] = [];
  for (const [, id, text] of plan.matchAll(/^- ([A-Z]\d+)\. (.+)$/gm)) {
    if (cases.has(id)) repeated.push(id);
    cases.set(id, text);
  }
  const idsOf = (letter: string) => [...cases.keys()].filter((id) => id.startsWith(letter));
  /** The case ids a cell names: "P1 to P5" is five ids, "W8, P16" is two. */
  function idsIn(text: string): string[] {
    const ids: string[] = [];
    for (const [, letter, from, to] of text.matchAll(/\b([CNWP])(\d+)(?: to \1(\d+))?/g)) for (let n = Number(from); n <= Number(to ?? from); n += 1) ids.push(`${letter}${n}`);
    return ids;
  }

  const planLines = plan.split("\n");
  /** The lines under a heading, up to the next heading of the same or a higher level. */
  function section(heading: string, lines = planLines): string[] {
    const start = lines.indexOf(heading);
    if (start < 0) return [];
    const level = heading.indexOf(" ");
    let fence = false;
    let end = start + 1;
    for (; end < lines.length; end += 1) {
      if (lines[end].startsWith("```")) fence = !fence;
      else if (!fence && /^#+ /.test(lines[end]) && lines[end].indexOf(" ") <= level) break;
    }
    return lines.slice(start + 1, end);
  }
  const cells = (row: string) => row.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());
  /** The first table under `lines` whose first header cell is `firstColumn`, each row keyed by its header. */
  function table(lines: string[], firstColumn: string): Record<string, string>[] {
    const header = lines.findIndex((line) => line.startsWith("|") && cells(line)[0] === firstColumn);
    if (header < 0) return [];
    const names = cells(lines[header]);
    const rows: Record<string, string>[] = [];
    for (let i = header + 2; i < lines.length && lines[i].startsWith("|"); i += 1) rows.push(Object.fromEntries(cells(lines[i]).map((cell, at) => [names[at], cell])));
    return rows;
  }
  const fenced = (lines: string[]) => /```text\n([\s\S]*?)\n```/.exec(lines.join("\n"))?.[1];
  const paths = (cell: string) => [...cell.matchAll(/`((?:src|worker|scripts|public|data)\/[^`]+)`/g)].map((m) => m[1]);

  // ---- The cases and the briefs agree with the plan.

  for (const { letters } of COOKS) {
    for (const letter of letters) {
      const ids = idsOf(letter);
      check(ids.length > 0 && ids.every((id, i) => id === `${letter}${i + 1}`) && !repeated.some((id) => id.startsWith(letter)), `cases ${letter}1 to ${letter}${ids.length} are numbered in order with no gap and no repeat`);
    }
  }

  const handoff = (text: string) => /^## HANDOFF\n(?:.*\n)*?NEEDS OWNER:.*$/m.exec(text)?.[0] ?? "";
  for (const { letters, brief } of COOKS) {
    const file = `docs/cooks/${brief}.md`;
    const standalone = handoff(read(file));
    const inPlan = handoff(section(planLines.find((line) => line.endsWith(`Brief: \`${brief}\``)) ?? "").join("\n"));
    check(standalone !== "" && standalone === inPlan, `the HANDOFF of ${file} equals the one in section 5 of the plan`);
    const done = /^DONE MEANS: (.*)$/m.exec(standalone)?.[1] ?? "";
    const off = letters.filter((letter) => !done.includes(`${letter}1 to ${letter}${idsOf(letter).length}`));
    check(off.length === 0, `DONE MEANS of ${brief} names every case of the plan (${letters.map((letter) => `${letter}1 to ${letter}${idsOf(letter).length}`).join(", ")})`);
  }

  const map = table(section("### The map"), "#");
  const strays = map.flatMap((row) => idsIn(row["Proved by"] ?? "").filter((id) => !cases.has(id)).map((id) => `row ${row["#"]} names ${id}`));
  check(map.length > 0 && strays.length === 0, `each of the map's ${map.length} rows is proved by cases the plan holds${strays.length ? ` (${strays.join("; ")})` : ""}`);

  // ---- The build at BASE (swept once above): where a song enters and leaves the phone, and what an old tab does after the update.

  const doors = table(section("### Where a song enters and leaves the phone"), "File");
  const doorFiles = new Map(doors.map((row) => [paths(row.File)[0], row]));
  const owned = new Set(table(phoneBrief.split("\n"), "File").flatMap((row) => paths(row.File)));
  const fenced_off = paths(phoneBrief.split("\n").find((line) => line.startsWith("Do not touch:")) ?? "");
  check(entering.length > 0 && sending.length > 0, `the sweep of ${BASE} finds where a song enters the phone (${entering.join(", ") || "nowhere"}) and each caller of \`content\` (${sending.join(", ") || "none"})`);
  for (const file of [...new Set([...entering, ...sending])].sort()) {
    const row = doorFiles.get(file);
    // A caller of `content` that only copies a song in memory needs a case that it still works, and no edit.
    const unchanged = !entering.includes(file) && (row?.["After cook 3"] ?? "").startsWith("No change");
    const problems = [
      !row && "the plan's table of where a song enters and leaves the phone has no row for it",
      !unchanged && !owned.has(file) && `${PHONE_BRIEF} does not own it`,
      !unchanged && fenced_off.includes(file) && `${PHONE_BRIEF} lists it under Do not touch`,
      unchanged && owned.has(file) && `the plan says it does not change and ${PHONE_BRIEF} owns it`,
      row && !idsIn(row.Cases ?? "").some((id) => id.startsWith("P") && cases.has(id)) && "its row names no P case the plan holds",
    ].filter(Boolean);
    const wants = unchanged ? "the plan gives it a row and a P case, and says it does not change" : "the plan gives it a row, a P case, and the phone cook owns it";
    check(problems.length === 0, `${file} ${entering.includes(file) ? "takes a song in" : "calls `content`"} at ${BASE}: ${wants}${problems.length ? ` (${problems.join("; ")})` : ""}`);
  }
  for (const [file, row] of doorFiles) {
    if (entering.includes(file) || sending.includes(file)) continue;
    check(owned.has(file) && idsIn(row.Cases ?? "").some((id) => cases.has(id)), `${file}, a row of that table the sweep did not find, is owned by the phone cook and names a case`);
  }

  // What an old tab does once the new build has opened on the same phone. The plan's table says what the new build
  // does to each key the old build reads. This applies the table, then runs the old build's own backup and storage.
  const oldKeys = table(section("### Keeping an old build safe"), "Key the old build reads");
  const verbs = oldKeys.map((row) => [/`([A-Za-z.]+)`/.exec(row["Key the old build reads"])?.[1], /^(Left as it is|Removed)\b/.exec(row["What the new build does to it"] ?? "")?.[1]] as const);
  const tabled = verbs.length > 0 && verbs.every(([key, verb]) => key && verb) && ["leadSheetsLibrary", "leadSheetsBackup"].every((key) => verbs.some(([named]) => named === key));
  const untabled = tabled ? "" : " (not run as the plan has it: there is no table to apply)";
  check(
    tabled,
    `the plan says what the new build does to each key the old build reads, \`leadSheetsLibrary\` and \`leadSheetsBackup\` among them, as "Left as it is" or "Removed" (${verbs.map(([key, verb]) => `${key}: ${verb}`).join(", ") || "no such table"})`,
  );
  if (oldTab) {
    const store = new FakeStorage();
    Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
    Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node" }, configurable: true });
    const room = { rev: 0, rows: new Map<string, { key: string; value: string | null; rev: number }>() };
    const sent: { key: string; value: string | null }[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (_path, init) => {
      const body = JSON.parse(String(init?.body)) as { since: number; changes: { key: string; value: string | null }[] };
      for (const change of body.changes) {
        sent.push(change);
        room.rev += 1;
        room.rows.set(change.key, { key: change.key, value: change.value, rev: room.rev });
      }
      const rows = [...room.rows.values()].filter((row) => row.rev > body.since || body.changes.some((change) => change.key === row.key));
      return new Response(JSON.stringify({ rev: room.rev, rows, counts: {} }), { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      const chart = (title: string) => ({ title, artist: "The Made Up Band", keyLabel: "C major", keyRoot: "C", keyMode: "major" as const, keyNote: "", tempo: 100, tempoNote: "", timeSignature: "4/4", officialRuntimeSec: null, feel: "", sourceNote: "", atAGlance: "", howToPlay: "", practiceTip: "", bassNotes: [], body: [{ heading: "VERSE 1", lines: [{ chords: "C", lyrics: "la la" }] }] });
      oldBuild.loadLibrary();
      const titles = ["Paper Boats", "Tin Kites", "Glass Drums"];
      for (const title of titles) oldBuild.addOwnSong(chart(title));
      oldBuild.backupOn("account-a");
      await oldBuild.syncBackup();
      const held = () => [...room.rows.values()].filter((row) => row.key.startsWith("leadSheetsSong.") && row.value !== null).length;
      const before = held();
      // The new build opens: it copies what it needs to its own keys, then does to each old key what the table says.
      store.setItem("leadSheetsLibraryV2", store.getItem("leadSheetsLibrary")!);
      store.setItem("leadSheetsBackupV2", store.getItem("leadSheetsBackup")!);
      for (const [key, verb] of verbs) if (key && verb === "Removed") store.removeItem(key);
      const mine = [store.getItem("leadSheetsLibraryV2"), store.getItem("leadSheetsBackupV2")];
      sent.length = 0;
      // The old tab's timer fires (`runBackup(true)` in src/App.tsx), then the player adds a song in the old tab.
      await oldBuild.syncBackup({ onlyIfChanged: true });
      const removed = sent.filter((change) => change.value === null).map((change) => change.key);
      check(tabled && before === titles.length && removed.length === 0 && held() === before, `after the new build opens, the old build's next backup sends no song as removed: the room held ${before} songs and holds ${held()}${removed.length ? ` (sent as removed: ${removed.join(", ")})` : ""}${untabled}`);
      oldBuild.loadLibrary();
      oldBuild.addOwnSong(chart("Late Edit"));
      check(tabled && store.getItem("leadSheetsLibraryV2") === mine[0] && store.getItem("leadSheetsBackupV2") === mine[1], `a load and a save in the old build leave the new build's library and backup keys as they were${untabled}`);
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  // ---- The format: every written example of section 1 is what the reference writes, and reads back as the same line.

  const blank: PlanSong = { title: "T", artist: "", keyLabel: "C major", keyRoot: "C", keyMode: "major", keyNote: "", tempo: null, tempoNote: "", timeSignature: "", officialRuntimeSec: null, feel: "", sourceNote: "", atAGlance: "", howToPlay: "", practiceTip: "", body: [] };
  const FACTS = "{title: T}\n{key: C}\n";
  const FIELDS = ["chords", "lyrics", "bars", "note"] as const;
  /** A section as promise 2 compares it: `bars` and `note` exactly, `chords` and `lyrics` without spaces at the end, an absent field as an empty one. */
  const shape = (body: PlanSection[]) => JSON.stringify(body.map((each) => [each.heading, each.lines.map((line) => FIELDS.map((field) => (field === "bars" || field === "note" ? (line[field] ?? "") : (line[field]?.trimEnd() ?? ""))))]));

  const examples = (fenced(section("### Every mix of the four fields, written")) ?? "").split("\n----\n").filter(Boolean);
  const sections: PlanSection[] = [];
  const wrong: string[] = [];
  for (const example of examples) {
    const [first, ...rest] = example.split("\n");
    const [kind, json] = [first.slice(0, first.indexOf(" ")), first.slice(first.indexOf(" ") + 1)];
    let made: PlanSection;
    try {
      made = kind === "line" ? { heading: "VERSE 1", lines: [JSON.parse(json) as PlanLine] } : (JSON.parse(json) as PlanSection);
    } catch {
      wrong.push(`"${first}" is not a line or a section`);
      continue;
    }
    sections.push(made);
    const text = rest.join("\n");
    const writes = songToChordPro({ ...blank, body: [made] }).slice(FACTS.length);
    if (writes !== text) wrong.push(`${first} is written\n${writes}\nand the plan shows\n${text}`);
    else if (shape(chordProToSong(FACTS + text).body) !== shape([made])) wrong.push(`${first} reads back as ${JSON.stringify(chordProToSong(FACTS + text).body)}`);
  }
  const mixOf = (line: PlanLine) => FIELDS.filter((field) => line[field] !== undefined).join("+") || "no field";
  const shownMixes = new Set(sections.filter((each) => each.heading === "VERSE 1" && each.lines.length === 1).map((each) => mixOf(each.lines[0])));
  const everyMix = Array.from({ length: 16 }, (_, mask) => FIELDS.filter((_field, bit) => mask & (1 << bit)).join("+") || "no field");
  const missing = everyMix.filter((mix) => !shownMixes.has(mix));
  check(missing.length === 0, `the format shows the written text of a chart line for every mix of chords, lyrics, bars and note, 16 in all${missing.length ? ` (none for: ${missing.join(", ")})` : ""}`);
  const SHAPES: [string, (each: PlanSection) => boolean][] = [
    ["a section with an empty heading", (each) => each.heading === "" && each.lines.length > 0],
    ["a section with no lines", (each) => each.lines.length === 0],
    ["a note that opens a section of bar rows", (each) => each.lines.length > 1 && mixOf(each.lines[0]) === "note" && mixOf(each.lines[1]) === "bars"],
    ["a note that opens a section of sung lines", (each) => each.lines.length > 1 && mixOf(each.lines[0]) === "note" && each.lines[1].bars === undefined],
    ["a bar row, then a chord row, then a bar row in one section", (each) => each.lines.length === 3 && mixOf(each.lines[0]) === "bars" && mixOf(each.lines[1]) === "chords" && mixOf(each.lines[2]) === "bars"],
  ];
  const unshown = SHAPES.filter(([, has]) => !sections.some(has)).map(([name]) => name);
  check(unshown.length === 0, `the format shows the written text of each section shape a cook would otherwise have to invent${unshown.length ? ` (none for: ${unshown.join("; ")})` : ""}`);
  check(examples.length > 0 && wrong.length === 0, `each of the ${examples.length} written examples is exactly what the reference writes, and reads back as the same lines${wrong.length ? `\n${wrong.join("\n")}` : ""}`);

  const worked = fenced(section("### A worked example")) ?? "";
  const workedSong = chordProToSong(worked);
  const sizes = /The text is ([\d,]+) characters\. The same song as JSON is ([\d,]+)\./.exec(plan);
  check(
    worked !== "" && songToChordPro(workedSong) === worked && sizes !== null && Number(sizes[1].replace(",", "")) === worked.length && Number(sizes[2].replace(",", "")) === JSON.stringify(workedSong).length,
    `the worked example is what the reference writes for the song it reads back, at the sizes the plan gives (${worked.length} characters as text, ${JSON.stringify(workedSong).length} as JSON)`,
  );
  const wholeText = section("### The text as a whole").join("\n");
  check(!/There is no blank line\b/.test(wholeText) && /empty line/.test(wholeText), '"The text as a whole" says where an empty line may stand, and does not say there is none');

  // ---- Two smaller facts the plan states.

  const takeIn = section("### Keeping an old build safe").join("\n");
  const ownerCases = idsOf("P").filter((id) => cases.get(id)!.includes("`leadSheetsLeftBy`"));
  check(takeIn.includes("`leadSheetsLeftBy`") && ownerCases.length > 0, `the plan says which account owns a song taken in from an old tab (\`leadSheetsLeftBy\`), and a P case proves it (${ownerCases.join(", ") || "none"})`);

  const sheet = sheetAtBase;
  const at = (text: string) => sheet.findIndex((line) => line.includes(text)) + 1;
  const places = section("### Things in the brief or the repo that look wrong").find((line) => line.includes("near line 140")) ?? "";
  check(
    places.includes(`\`src/sheet.tsx:${at("Your bass notes")}\``) && places.includes(`\`src/sheet.tsx:${at("function BassTable")}\``),
    `the plan corrects the brief's "near line 140": the heading is at src/sheet.tsx:${at("Your bass notes")} and BassTable at src/sheet.tsx:${at("function BassTable")} at ${BASE}`,
  );
}

// ---- The runs: each section on the real documents, then on documents with one known fault.

bulkImportPlan(readFile, printer("bulk-import-plan"));
await mustFail("bulk-import-plan", "the plan's first case line removed", BULK_PLAN, /^- [A-Z]\d+\. .*\n/m, "", /are each defined once, in order/, bulkImportPlan);
await mustFail("bulk-import-plan", "a line added to a brief's HANDOFF", bulkBriefs[0], /## HANDOFF\n/, "## HANDOFF\nADDED: a line the plan does not hold\n", /the HANDOFF block of .* equals its copy in the plan/, bulkImportPlan);

chordGrabPlan(readFile, printer("chord-grab-plan"));
await mustFail("chord-grab-plan", "case W1 removed from the plan", "docs/PLAN-chord-grab.md", /^- W1\. .*\n/m, "", /cases W1 to W\d+ are numbered in order/, chordGrabPlan);
await mustFail("chord-grab-plan", "a line added to the worker brief's HANDOFF", "docs/cooks/chord-grab-worker.md", /## HANDOFF\n/, "## HANDOFF\nADDED: a line the plan does not hold\n", /the HANDOFF of docs\/cooks\/chord-grab-worker\.md equals/, chordGrabPlan);

await chordproPlan(readFile, printer("chordpro-plan"), true);
const chordproFaulty = (read: Read, check: Check) => chordproPlan(read, check, false);
await mustFail("chordpro-plan", "case P1 removed from the plan", CHORDPRO_PLAN, /^- P1\. .*\n/m, "", /cases P1 to P\d+ are numbered in order/, chordproFaulty);
await mustFail("chordpro-plan", "a line added to the codec brief's HANDOFF", "docs/cooks/chordpro-codec.md", /## HANDOFF\n/, "## HANDOFF\nADDED: a line the plan does not hold\n", /the HANDOFF of docs\/cooks\/chordpro-codec\.md equals/, chordproFaulty);
await mustFail("chordpro-plan", "the worked example's text size one off", CHORDPRO_PLAN, /The text is ([\d,]+) characters\./, "The text is 1 characters.", /the worked example is what the reference writes/, chordproFaulty);

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");
