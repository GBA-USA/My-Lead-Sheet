// Breaks one rule of the key button at a time and runs the cases that guard it, which must go red.
// Run it in a scratch copy of the repo: node reports/key-control-findable/proof/mutate.mjs [start of a name]
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const BAR = "src/stage-bar.tsx";
const KEY = "src/live-key-control.tsx";
const MUTANTS = [
  ["gone", BAR, "return parts && step && label ? <parts.LiveKeyControl label={label} step={step}>{children}</parts.LiveKeyControl> : children;", "return children;", "leader-360,leader-1280,one-tap,undo:"],
  ["tap-changes-key", KEY, "if (place) return close();", "if (place) return close();\n    step(1);", "open-changes-nothing"],
  ["lock-ignored", BAR, "leading && !locked && song && playing ? playing : null", "leading && song && playing ? playing : null", "locked"],
  ["follower-has-it", BAR, "leading && !locked && song && playing ? playing : null", "!locked && song && playing ? playing : null", "member"],
  ["unknown-key", BAR, "label={song.keyLabel && displayKeyLabel(song, semitones)}", 'label={displayKeyLabel(song, semitones) || "?"}', "no-key"],
  ["undo-till-landing", BAR, "(pending || !!moved.current.back)", "pending", "undo:"],
  ["outside-stays", KEY, "if (!pill.current?.contains(event.target as Node)) close();", "", "outside"],
  ["undo-in-the-bar", BAR, `const floats = open || !!state.last?.key.startsWith('{"kind":"key"');`, "const floats = open;", "steady"],
  ["no-room-kept", "src/live-key-control.css", "min-height: 2.8em;", "min-height: 0;", "steady"],
  ["one-line", "src/live-key-control.css", "text-wrap: balance;", "text-wrap: nowrap;", "room"],
];
let survived = 0;
for (const [name, file, from, to, only] of MUTANTS.filter(([name]) => name.startsWith(process.argv[2] ?? ""))) {
  const was = readFileSync(file, "utf8");
  if (was.split(from).length !== 2) throw new Error(`${name}: its line is not in ${file} once`);
  writeFileSync(file, was.replace(from, () => to));
  try {
    const run = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/check-key-control-findable.ts"], { env: { ...process.env, ONLY: only }, encoding: "utf8" });
    const lines = run.stdout.split("\n").filter((line) => /^(ok|FAIL)/.test(line));
    const red = run.status === 1 && lines.some((line) => line.startsWith("FAIL") && !line.startsWith("FAIL setup"));
    if (!red) survived += 1;
    console.log(`${red ? "caught  " : "SURVIVED"} ${name}\n${lines.map((line) => `    ${line.slice(0, 260)}`).join("\n")}`);
  } finally {
    writeFileSync(file, was);
  }
}
console.log(survived ? `${survived} survived` : "every mutant caught");
process.exit(survived ? 1 : 0);
