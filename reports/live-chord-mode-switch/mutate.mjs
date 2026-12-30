// Breaks one line of a scratch copy at a time and runs the cases that must turn red.
//   node mutate.mjs <scratch worktree> [mutant...]
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [tree, ...names] = process.argv.slice(2);
const V = "src/song-version.ts";
const MUTANTS = {
  "not-mounted": ["src/App.tsx", "{following && activeSong && draft ? <LiveChordModeSwitch", "{following && activeSong && !draft ? <LiveChordModeSwitch", "leader,member,guest,screens"],
  "not-kept": [V, "      holdView(owner, ref, { notation: change.notation }, defaults", "      void (defaults", "leader,inside-out"],
  "one-choice-for-every-account": [V, "      holdView(owner, ref,", "      holdView(null, ref,", "accounts", [["held(owner, ref)?.notation", "held(null, ref)?.notation"]]],
  "asks-after-a-look": [V, "draft && !(saved && !differs(draft, saved)) ?", "draft ?", "no-prompt"],
  "unsaved-change-lost": [V, "draft && !(saved && !differs(draft, saved)) ?", "draft && false ?", "unsaved"],
  "saved-view-ignored": [V, "tempo, learned, notation }) => ({ name, bpm, marks, tempo, learned, notation })", "tempo, learned }) => ({ name, bpm, marks, tempo, learned })", "saved"],
  "not-in-live-from-outside": [V, "(gig === \"live\" || (keeps && !visit.draft)) ?", "(keeps && !visit.draft) ?", "outside-in"],
  "planned-sheet-in-own-view": ["src/gig-live.tsx", "!live.isOver(route.gigId)) ? \"live\" : \"planned\")", "!live.isOver(route.gigId)) ? \"live\" : \"live\")", "planned"],
  "flash-on-reload": ["src/gig-live.tsx", "(following || (keptSong(me, route.gigId) && !live.isOver(route.gigId))", "(following", "planned,guest"],
  "own-view-after-the-end": ["src/gig-live.tsx", " && !live.isOver(route.gigId)", "", "planned"],
  "session-as-planned": [V, "gig === \"planned\" ? defaults?.notation", "gig ? defaults?.notation", "planned"],
  "short-buttons": ["src/live-chord-mode-switch.css", "  height: 44px;", "  height: 40px;", "screens"],
  "over-the-metronome": ["src/live-chord-mode-switch.css", "    padding-left: 12px;", "    padding-left: 12px;\n    margin-right: -40px;", "screens"],
};
let survived = 0;
for (const name of names.length ? names : Object.keys(MUTANTS)) {
  const [file, from, to, only, more = []] = MUTANTS[name];
  const path = join(tree, file), was = readFileSync(path, "utf8");
  let next = was;
  for (const [a, b] of [[from, to], ...more]) {
    if (next.split(a).length !== 2) throw new Error(`${name}: ${next.split(a).length - 1} matches for ${a}`);
    next = next.replace(a, () => b);
  }
  writeFileSync(path, next);
  try {
    const run = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/check-live-chord-mode-switch.ts"], { cwd: tree, env: { ...process.env, ONLY: only, SHOTS: "" }, encoding: "utf8" });
    const red = run.stdout.split("\n").filter((line) => line.startsWith("FAIL"));
    if (run.status === 0 || red.length === 0 || red.some((line) => line.startsWith("FAIL setup"))) survived += 1;
    console.log(`${run.status === 0 ? "SURVIVED" : "red"} ${name} (exit ${run.status}, cases ${only})\n${red.map((line) => `     ${line.slice(0, 260)}`).join("\n")}`);
  } finally {
    writeFileSync(path, was);
  }
}
console.log(survived ? `${survived} mutant(s) not caught` : "every mutant is red");
process.exit(survived ? 1 : 0);
