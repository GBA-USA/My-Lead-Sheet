// Fix round 4 (deep) proof: the new search steps (S1, S13) and the blocked-chunk case (S12, with its open, Back and Escape step) must each catch a bug in the
// product code they cover. Each mutation is applied alone, check:shared-setlists runs, and the file is put back byte for
// byte before the next one. scripts/build-cache.ts keys every byte of src/, so each mutant gets its own build.
// Run from the worktree root: node reports/setlists-two-sections/fix3-mutate.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const MUTATIONS = [
  // The search forgets the band name, so "low tides" finds nothing.
  { name: "M1 search drops the band name", file: "src/shared-setlists.ts", from: "[row.setlist.name, row.bandName, row.setlist.sharedByName]", to: "[row.setlist.name, row.setlist.sharedByName]", red: "S1" },
  // The search forgets who shared a band setlist, so "terry" finds nothing.
  { name: "M2 search drops the sharer", file: "src/shared-setlists.ts", from: "[row.setlist.name, row.bandName, row.setlist.sharedByName]", to: "[row.setlist.name, row.bandName]", red: "S1" },
  // The search forgets who sent a friend setlist, so "robin" finds nothing (a name holding "Dana" hid this from "dana").
  { name: "M3 search drops the friend's name", file: "src/shared-setlists.ts", from: "matches([setlist.name, fromName(setlist)], query)", to: "matches([setlist.name], query)", red: "S13" },
  // No words when nothing matches: the section is blank.
  { name: "M4 no-match words gone", file: "src/shared-setlists.ts", from: 'h("p", { className: "search-empty" }, WORDS.noMatch)', to: "null", red: "S1" },
  // A chunk that cannot load leaves the section silent: a heading and nothing else.
  { name: "M5 couldn't-load alert gone", file: "src/library-lists.tsx", from: "{failed ? (\n        <p className=\"account-error\" role=\"alert\">", to: "{false ? (\n        <p className=\"account-error\" role=\"alert\">", red: "S12" },
  // An opened shared setlist shows its stand-in note instead of the setlist, as if its code had not come.
  { name: "M6 open view stuck on its stand-in", file: "src/library-lists.tsx", from: 'if (area && openRow) return <SharedSetlistsArea {...area} onClose={closeShared} open={{ kind: "band", row: openRow }} />;', to: 'if (area && openRow) return <SharedOpenNote {...area} onClose={closeShared} open={{ kind: "band", row: openRow }} failed={false} />;', red: "S12" },
];

let killed = 0;
let restored = true;
for (const mutation of MUTATIONS) {
  const original = readFileSync(mutation.file);
  const text = original.toString("utf8");
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const from = mutation.from.replaceAll("\n", eol);
  if (text.split(from).length !== 2) throw new Error(`${mutation.name}: mutation site not found exactly once in ${mutation.file}`);
  let out;
  try {
    writeFileSync(mutation.file, text.replace(from, mutation.to.replaceAll("\n", eol)));
    const run = spawnSync("npm", ["run", "check:shared-setlists"], { encoding: "utf8", shell: true, maxBuffer: 64 * 1024 * 1024 });
    out = `${run.stdout}\n${run.stderr}`;
  } finally {
    writeFileSync(mutation.file, original);
  }
  if (!readFileSync(mutation.file).equals(original)) restored = false;
  const lines = out.split(/\r?\n/).filter((each) => /^(ok {2}|FAIL)/.test(each));
  const target = lines.find((each) => each.includes(` ${mutation.red} `)) ?? `${mutation.red} did not run`;
  const red = target.startsWith("FAIL");
  if (red) killed += 1;
  console.log(`${mutation.name}: ${red ? "KILLED" : "SURVIVED"} by ${mutation.red} (${lines.filter((each) => each.startsWith("FAIL")).length} FAIL lines)`);
  console.log(`  ${target.slice(0, 400)}`);
}
console.log(restored ? "every file restored byte for byte" : "a file was NOT restored");
console.log(`${killed} of ${MUTATIONS.length} mutations killed`);
process.exit(killed === MUTATIONS.length && restored ? 0 : 1);
