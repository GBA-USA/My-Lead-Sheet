// Fix pass 2 proof: S10 (the seeded property loop) must catch each of three bugs in src/phone-db.ts. Each mutation is
// applied alone, check:shared-setlists runs, and the file is put back byte for byte before the next one.
// Run from the worktree root: node reports/setlists-two-sections/fix2-mutate.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const file = "src/phone-db.ts";
const MUTATIONS = [
  // A hold adds rows but never drops the band's old ones, so a setlist the band removed stays on the phone.
  {
    name: "M1 hold keeps a band's old rows",
    from: /(store\.delete\(bandKeys\(bandId\)\);\r?\n)(\s+for \(const setlist of setlists\) store\.put)/,
    to: "$2",
  },
  // keepBandsOnPhone drops band songs only, so a left band's shared setlists stay.
  {
    name: "M2 keep forgets sharedSetlists",
    from: /await written\(\["bandSongs", "sharedSetlists"\], \(writing, there\) => \{/,
    to: 'await written(["bandSongs"], (writing, there) => {',
  },
  // A hold never asks for version 3, so a version 2 phone never gets the store and saves nothing.
  { name: "M3 hold never upgrades", from: /setlists\.length > 0 \? PHONE_DB_VERSION : BAND_DB_VERSION,/, to: "BAND_DB_VERSION," },
];

const original = readFileSync(file);
const text = original.toString("utf8");
let killed = 0;
for (const mutation of MUTATIONS) {
  if (!mutation.from.test(text)) throw new Error(`${mutation.name}: mutation site missing in ${file}`);
  let out;
  try {
    writeFileSync(file, text.replace(mutation.from, mutation.to));
    const run = spawnSync("npm", ["run", "check:shared-setlists"], { encoding: "utf8", shell: true, maxBuffer: 64 * 1024 * 1024 });
    out = `${run.stdout}\n${run.stderr}`;
  } finally {
    writeFileSync(file, original);
  }
  const lines = out.split(/\r?\n/).filter((each) => /^(ok {2}|FAIL)/.test(each));
  const s10 = lines.find((each) => / S10 /.test(each)) ?? "S10 did not run";
  const red = s10.startsWith("FAIL");
  if (red) killed += 1;
  console.log(`${mutation.name}: ${red ? "KILLED" : "SURVIVED"} (${lines.filter((each) => each.startsWith("FAIL")).length} FAIL lines)`);
  console.log(`  ${s10.slice(0, 400)}`);
}
console.log(readFileSync(file).equals(original) ? `${file} restored byte for byte` : `${file} NOT restored`);
console.log(`${killed} of ${MUTATIONS.length} mutations killed by S10`);
process.exit(killed === MUTATIONS.length && readFileSync(file).equals(original) ? 0 : 1);
