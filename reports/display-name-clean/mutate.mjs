// Bite proof for check:display-name-clean: each mutant undoes one guard of the fix, runs the check, puts the file back,
// and records which cases went red. Run from the worktree root: node reports/display-name-clean/mutate.mjs [M1 M2 ...]
// Backslashes are built with fromCharCode so this file holds no escape the editor could turn into a hidden character.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const B = String.fromCharCode(92);
const ACCOUNT = "worker/directory-account.ts";
const MEMBERS = "worker/room-members.ts";
const PAGE = "src/band-page.tsx";

const swap = (from, to) => (text) => {
  const parts = text.split(from);
  if (parts.length !== 2) throw new Error(`expected one ${JSON.stringify(from)}, found ${parts.length - 1}`);
  return parts.join(to);
};
const regex = (pattern, to) => (text) => {
  if (!pattern.test(text)) throw new Error(`no match for ${pattern}`);
  return text.replace(pattern, to);
};

const MUTANTS = [
  {
    id: "M1",
    what: "no bidi or zero-width strip",
    file: ACCOUNT,
    edit: swap(`value.replace(HIDDEN, "")`, `value.replace(HIDDEN, (ch) => ch)`),
    red: "bidi zero-width",
  },
  {
    id: "M2",
    what: "every U+200D dropped, joined emoji broken",
    file: ACCOUNT,
    edit: swap(`.replace(LOOSE_JOINER, "")`, `.replace(LOOSE_JOINER, "").split(String.fromCharCode(0x200d)).join("")`),
    red: "accents emoji",
  },
  {
    id: "M3",
    what: "every U+200D kept",
    file: ACCOUNT,
    edit: swap(`.replace(LOOSE_JOINER, "")`, `.replace(LOOSE_JOINER, (ch) => ch)`),
    red: "accents emoji",
  },
  {
    id: "M4",
    what: "a joiner with no emoji after it kept",
    file: ACCOUNT,
    edit: swap(`|${B}u200D(?!${B}p{Extended_Pictographic})/gu`, `/gu`),
    red: "accents emoji",
  },
  {
    id: "M5",
    what: "a joiner after a skin tone or FE0F dropped",
    file: ACCOUNT,
    edit: swap(`(?:${B}uFE0F|[${B}u{1F3FB}-${B}u{1F3FF}])?)`, `)`),
    red: "accents emoji",
  },
  {
    id: "M6",
    what: "Google name not cleaned (old line)",
    file: ACCOUNT,
    edit: swap(`cleanName(cleanName(identity.name).slice(0, 40))`, `identity.name.trim().replace(/${B}s+/g, " ").slice(0, 40)`),
    red: "bidi zero-width (Google name)",
  },
  {
    id: "M7",
    what: "Google name not cleaned again after the 40 cut",
    file: ACCOUNT,
    edit: swap(`cleanName(cleanName(identity.name).slice(0, 40))`, `cleanName(identity.name).slice(0, 40)`),
    red: "bidi zero-width (Google name)",
  },
  {
    id: "M8",
    what: "settings reply without handles",
    file: MEMBERS,
    edit: swap(`withHandles(c, await fromRoom(roomOf(c, bandId).setScrollWithLeader(`, `(await fromRoom(roomOf(c, bandId).setScrollWithLeader(`),
    red: "member row handle (every BandView reply)",
  },
  {
    id: "M9",
    what: "open reply without handles",
    file: MEMBERS,
    edit: swap(`withHandles(c, await fromRoom(roomOf(c, bandId).bandView(`, `(await fromRoom(roomOf(c, bandId).bandView(`),
    red: "member row handle",
  },
  {
    id: "M10",
    what: "join reply without handles",
    file: MEMBERS,
    edit: regex(/withHandles\((\s*c,\s*await fromRoom\(roomOf\(c, row\.target_id\)\.joinBand\()/, "((_c: Context, view: BandView) => view)($1"),
    red: "member row handle (every BandView reply)",
  },
  {
    id: "M11",
    what: "@handle inside the name span",
    file: PAGE,
    edit: regex(/(\r?\n[ \t]*<\/span>)(\r?\n[ \t]*)(\{member\.handle \? [^\r\n]*: null\})/, "$2$3$1"),
    red: "member row handle (Members row",
  },
  {
    id: "M12",
    what: "@handle may wrap",
    file: PAGE,
    edit: swap(`whiteSpace: "nowrap"`, `whiteSpace: "normal"`),
    red: "member row handle (Members row",
  },
  {
    id: "M13",
    what: "@handle with no ellipsis",
    file: PAGE,
    edit: swap(`textOverflow: "ellipsis"`, `textOverflow: "clip"`),
    red: "member row handle (Members row",
  },
  {
    id: "M14",
    what: "@handle squeezed beside the name (zero basis)",
    file: PAGE,
    edit: swap(`flex: "1 1 auto"`, `flex: "1 1 0%"`),
    red: "member row handle (Members row",
  },
  {
    id: "M15",
    what: "no @handle on the row",
    file: PAGE,
    edit: swap(`{member.handle ? <small style={HANDLE_LINE}>@{member.handle}</small> : null}`, `{null}`),
    red: "member row handle (Members row",
  },
];

const dry = process.argv.includes("--dry");
const only = new Set(process.argv.slice(2).filter((arg) => arg !== "--dry"));
if (dry) {
  // --dry: show that each mutant applies to the files as they are, and change nothing.
  for (const mutant of MUTANTS) {
    mutant.edit(readFileSync(mutant.file, "utf8"));
    console.log(`${mutant.id} applies`);
  }
  process.exit(0);
}
const lines = [];
for (const mutant of MUTANTS.filter((m) => !only.size || only.has(m.id))) {
  const original = readFileSync(mutant.file, "utf8");
  let out;
  try {
    writeFileSync(mutant.file, mutant.edit(original));
    const run = spawnSync("npm run check:display-name-clean", { shell: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    out = `${run.stdout}${run.stderr}`;
    if (process.env.MUTATE_TAIL) console.log(out.split(/\r?\n/).slice(-12).join("\n"));
  } finally {
    writeFileSync(mutant.file, original);
  }
  const fails = out.split(/\r?\n/).filter((line) => line.startsWith("FAIL "));
  const killed = fails.some((line) => line.startsWith(`FAIL ${mutant.red}`));
  // A mutant that stops the check before its cases (a type error) proves nothing about the cases, so it is not KILLED.
  const ran = /check:display-name-clean: (all passed|\d+ failed)/.test(out);
  const line = `${mutant.id} ${!ran ? "NO RUN" : killed ? "KILLED" : "SURVIVED"} (${mutant.what}; want red: ${mutant.red})\n${fails.map((f) => `    ${f.slice(0, 220)}`).join("\n") || "    no FAIL lines"}`;
  console.log(line);
  lines.push(line);
}
writeFileSync("reports/display-name-clean/mutate-results.txt", `${lines.join("\n")}\n`);
