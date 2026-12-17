// Bite runs: one throwaway edit per site (marked BITE-THROWAWAY), run the check through q, save the log, restore the file.
// Usage: node reports/signin-checks-helpers/probes/bite.mjs [id ...]   (no ids: every bite)
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";

const MARK = " // BITE-THROWAWAY";
const draftStays = (indent, key) => `${indent}await evaluate(\`localStorage.setItem(\${js(songDraftKey(${key}))}, "{}")\`);${MARK}`;
const BITES = [
  { id: "version-pill-968", check: "version-pill", before: "      expect(\n        afterSave?.versions?.[0]?.semitones === 2", line: draftStays("      ", "PORCH") },
  { id: "version-pill-980", check: "version-pill", before: "      expect(\n        afterDrop?.versions?.[0]?.semitones === 1", line: draftStays("      ", "PORCH") },
  { id: "version-pill-1026", check: "version-pill", before: '      expect((await storedRaw(DRAFT_KEY(PORCH))) === null && (await dialogsCount()) === 0, "after Save the draft', line: draftStays("      ", "PORCH") },
  { id: "version-pill-1036", check: "version-pill", before: '      expect((await storedRaw(DRAFT_KEY(PORCH))) === null, "after Don\'t save the draft is still stored");', line: draftStays("      ", "PORCH") },
  { id: "edit-cleanup-355", check: "edit-cleanup", before: "    const got = await readKeys();", line: `    await evaluate(\`localStorage.setItem(\${JSON.stringify(songDraftKey(OWN))}, "{}")\`);${MARK}` },
  { id: "edit-cleanup-355-read", check: "edit-cleanup", swap: ["      draft: localStorage.getItem(${JSON.stringify(songDraftKey(OWN))}),", `      draft: localStorage.getItem(\${JSON.stringify(songDraftKey(OWN, null))}),${MARK}`] },
  { id: "view-pill-566", check: "view-pill", swap: ["const afterNash = await s.evaluate<string | null>(`${personalJs()}?.chordStyle ?? null`);", `const afterNash = await s.evaluate<string | null>(\`\${personalJs("")}?.chordStyle ?? null\`);${MARK}`] },
  { id: "view-pill-570", check: "view-pill", swap: ["const afterChords = await s.evaluate<string | null>(`${personalJs()}?.chordStyle ?? null`);", `const afterChords = await s.evaluate<string | null>(\`\${personalJs("")}?.chordStyle ?? null\`);${MARK}`] },
  { id: "seed-removal-version-pill", check: "version-pill", swap: ["  await returningPhone(site);", `  // await returningPhone(site);${MARK}`] },
];

const LOGS = "reports/signin-checks-helpers/logs";
const wanted = process.argv.slice(2);
for (const bite of BITES.filter((b) => !wanted.length || wanted.includes(b.id))) {
  const path = `scripts/check-${bite.check}.ts`;
  const original = readFileSync(path, "utf8");
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const text = original.split("\r\n").join("\n");
  const [from, to] = bite.swap ?? [bite.before, `${bite.line}\n${bite.before}`];
  if (text.split(from).length !== 2) throw new Error(`${bite.id}: anchor must appear once in ${path}`);
  if (process.env.BITE_DRY) {
    console.log(`${bite.id}: anchor found once`);
    continue;
  }
  writeFileSync(path, text.replace(from, to).split("\n").join(eol));
  let out = "";
  try {
    out = execFileSync("bash", ["-c", 'q "$@"', "q", "-l", `bite-${bite.id}`, "--", "npm", "run", `check:${bite.check}`], { encoding: "utf8" });
  } catch (error) {
    out = `${error.stdout ?? ""}`;
  } finally {
    writeFileSync(path, original);
  }
  const log = /full log: (\S+\.log)/.exec(out)?.[1];
  if (log) copyFileSync(log, `${LOGS}/bite-${bite.id}.log`);
  console.log(`${bite.id}: ${out.split("\n")[0]}`);
}
const left = ["beat-red", "edit-cleanup", "seed-and-labels", "song-start", "text-default", "version-pill", "view-pill"].map(
  (name) => `${name}=${readFileSync(`scripts/check-${name}.ts`, "utf8").split("BITE-THROWAWAY").length - 1}`,
);
console.log(`BITE-THROWAWAY lines left: ${left.join(" ")}`);
