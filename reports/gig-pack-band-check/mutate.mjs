// Bite proof for check:gig-pack-band. Run from a scratch worktree at the fix commit (node_modules junctioned):
//   node <this file> <scratch tree> <log dir>
// Each mutant takes one guard out of the fixed code, runs the check, records which cases go red, and puts the file back.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [tree, logs] = process.argv.slice(2);
const MUTANTS = [
  {
    id: "M1",
    what: "packToShow reads the gig id alone (ignores the band)",
    file: "src/gig-pack.ts",
    from: `const stored = await bandPack(bandId, gigId);\n  if (!stored) return null;`,
    to: `const stored = await getFromPhone("gigPacks", gigId);\n  if (!stored) return null;`,
  },
  {
    id: "M2",
    what: "packsOnPhone reads the gig id alone (ignores the band)",
    file: "src/gig-pack.ts",
    from: `gigIds.map((gigId) => bandPack(bandId, gigId).catch(() => undefined))`,
    to: `gigIds.map((gigId) => getFromPhone("gigPacks", gigId).catch(() => undefined))`,
  },
  {
    id: "M3",
    what: "downloadPack hands another band's held pack to packToKeep (old merge path)",
    file: "src/gig-pack.ts",
    from: `const held = await bandPack(bandId, gigId);`,
    to: `const held = await getFromPhone("gigPacks", gigId);`,
  },
  {
    id: "M4",
    what: "a stored row that names no band counts as the band's",
    file: "src/gig-pack.ts",
    from: `return stored?.gig?.bandId === bandId ? stored : undefined;`,
    to: `return !stored?.gig?.bandId || stored.gig.bandId === bandId ? stored : undefined;`,
  },
  {
    id: "M5",
    what: "a lineup pack asks the server before it shows (offline happy path changed)",
    file: "src/gig-pack.ts",
    from: `  if (pack.expiresAt === null) return pack;\n`,
    to: ``,
  },
  {
    id: "M6",
    what: "a revoked guest pass no longer takes its pack off the phone",
    file: "src/gig-pack.ts",
    from: `if (await passGone(gigId, error)) return null;`,
    to: `if (false) return null;`,
  },
  {
    id: "M7",
    what: "useGigStage passes no band to useGigPack (caller wiring)",
    file: "src/gig-live.tsx",
    from: `useGigPack(me, route?.bandId ?? "", route?.gigId ?? "")`,
    to: `useGigPack(me, "", route?.gigId ?? "")`,
  },
];

const rows = [];
for (const m of MUTANTS) {
  const path = join(tree, m.file);
  const original = readFileSync(path, "utf8");
  const text = original.replace(/\r\n/g, "\n");
  if (text.split(m.from).length !== 2) throw new Error(`${m.id}: pattern not found once in ${m.file}`);
  writeFileSync(path, text.replace(m.from, m.to));
  try {
    const run = spawnSync("npm", ["run", "check:gig-pack-band"], { cwd: tree, encoding: "utf8", shell: true, timeout: 600000 });
    const out = `${run.stdout}\n${run.stderr}`;
    writeFileSync(join(logs, `mutate-${m.id}.log`), out);
    const red = out.split("\n").filter((line) => line.startsWith("FAIL ")).map((line) => line.slice(5).split(":")[0]);
    rows.push(`${m.id} | ${m.what} | exit ${run.status} | red: ${red.join(" ; ") || "NONE (survived)"}`);
  } finally {
    writeFileSync(path, original);
  }
}
execFileSync("git", ["diff", "--exit-code", "--stat"], { cwd: tree, stdio: "inherit" });
const result = rows.join("\n");
writeFileSync(join(logs, "mutate-results.txt"), `${result}\n`);
console.log(result);
