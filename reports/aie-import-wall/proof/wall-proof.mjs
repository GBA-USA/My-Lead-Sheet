// Proof for the src-imports-worker watch row in scripts/check-one-copy.ts (reports/aie-import-wall/REPORT.md).
// Usage: node reports/aie-import-wall/proof/wall-proof.mjs <wall|reverse|off>
//   wall     plant static, type, re-export, dynamic and nested src/ -> worker/ imports in a temp copy (WATCH, exit 0),
//            then remove them (0 WATCH src-imports-worker lines, exit 0)
//   reverse  verify the 13 worker/ -> src/ files (plus extra planted worker/ -> src/ imports) produce 0 WATCH lines, exit 0
//   off      verify IMPORT_WALL_WATCH=0 skips the src-imports-worker row (exit 0), =1 keeps all hits, ONE_COPY_WATCH=0 skips all WATCH rows
// Every copy is created in the system temp folder; the worktree is never edited. Exits 1 if any expectation fails.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
const mode = process.argv[2] ?? "wall";
const copies = [];
let bad = 0;

const expect = (ok, message) => {
  if (!ok) bad += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const COPY_ENTRIES = ["src", "worker", "scripts", "functions", "public", "data", "legal", "package.json"];

const makeCopy = () => {
  const dir = mkdtempSync(join(tmpdir(), "import-wall-proof-"));
  copies.push(dir);
  for (const entry of COPY_ENTRIES) {
    const srcPath = join(repo, entry);
    if (existsSync(srcPath)) cpSync(srcPath, join(dir, entry), { recursive: true });
  }
  return dir;
};

const runCheck = (dir, label, env = {}) => {
  const out = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/check-one-copy.ts"], {
    cwd: dir,
    env: { ...process.env, ONE_COPY_WATCH: "", IMPORT_WALL_WATCH: "", ...env },
    encoding: "utf8",
  });
  const lines = `${out.stdout}${out.stderr}`.split(/\r?\n/).filter(Boolean);
  const watch = lines.filter((l) => l.startsWith("WATCH "));
  const wallWatch = lines.filter((l) => l.startsWith("WATCH src-imports-worker:"));
  const fails = lines.filter((l) => l.startsWith("FAIL"));
  console.log(`--- ${label}: exit ${out.status}`);
  for (const line of lines.filter((l) => /^(WATCH|FAIL)|failed$|all passed$/.test(l))) console.log(`  ${line}`);
  return { status: out.status, lines, watch, wallWatch, fails };
};

const EXPECTED_FIX = "move the shared code to a src/ model file";

const plantSrcToWorker = (dir) => {
  const handlePath = join(dir, "src/handle.ts");
  const handleOrig = readFileSync(handlePath, "utf8");
  const handleBaseLines = handleOrig.split(/\r?\n/).length;
  const handleAddition = [
    '// import { ignoredComment } from "../worker/commented";',
    '/* import { ignoredBlock } from "../worker/block-commented"; */',
    'import type { IgnoredSibling } from "../worker-other/sibling";',
    'import { sessionCookie } from "../worker/session";',
    'import type { Env } from "../worker/index";',
    'import "../worker/refused";',
    'export { refused } from "../worker/refused";',
    'const loadWorkerRoom = () => import("../worker/room");',
    "void sessionCookie; void loadWorkerRoom; type _CheckEnv = Env | IgnoredSibling;",
  ].join("\n");
  writeFileSync(handlePath, `${handleOrig}\n${handleAddition}\n`);

  const linkPath = join(dir, "src/links/link.ts");
  const linkOrig = readFileSync(linkPath, "utf8");
  const linkBaseLines = linkOrig.split(/\r?\n/).length;
  writeFileSync(linkPath, `${linkOrig}\nimport type { Room } from "../../worker/room";\ntype _CheckRoom = Room;\n`);

  const expectedPlaces = [
    `src/handle.ts:${handleBaseLines + 4}`,
    `src/handle.ts:${handleBaseLines + 5}`,
    `src/handle.ts:${handleBaseLines + 6}`,
    `src/handle.ts:${handleBaseLines + 7}`,
    `src/handle.ts:${handleBaseLines + 8}`,
    `src/links/link.ts:${linkBaseLines + 1}`,
  ];
  const expectedLines = expectedPlaces.map((at) => `WATCH src-imports-worker: ${at}. Fix: ${EXPECTED_FIX}`);
  return {
    expectedLines,
    restore: () => {
      writeFileSync(handlePath, handleOrig);
      writeFileSync(linkPath, linkOrig);
    },
  };
};

const listTs = (rootDir, subDir) =>
  readdirSync(join(rootDir, subDir), { recursive: true })
    .map((n) => String(n).replaceAll("\\", "/"))
    .filter((n) => /\.tsx?$/.test(n))
    .map((n) => `${subDir}/${n}`)
    .sort();

const scanCrossImports = (rootDir, fromDir, toDir) => {
  const hits = [];
  for (const file of listTs(rootDir, fromDir)) {
    const lines = readFileSync(join(rootDir, file), "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      for (const re of [/\bfrom\s*["']([^"']+)["']/g, /^\s*import\s*["']([^"']+)["']/g, /\bimport\s*\(\s*["']([^"']+)["']/g]) {
        for (const m of line.matchAll(re)) {
          const spec = m[1].split(/[?#]/, 1)[0];
          if (!spec.startsWith(".")) continue;
          const resolved = posix.normalize(posix.join(posix.dirname(file), spec));
          if (resolved === toDir || resolved.startsWith(`${toDir}/`)) hits.push({ file, line: i + 1, spec, resolved });
        }
      }
    });
  }
  return hits;
};

try {
  if (mode === "wall") {
    const dir = makeCopy();
    const { expectedLines, restore } = plantSrcToWorker(dir);
    const planted = runCheck(dir, "planted: 5 imports in src/handle.ts + 1 nested in src/links/link.ts (+ 3 ignored controls)");
    expect(planted.status === 0, `planted copy exits 0 (got ${planted.status})`);
    expect(planted.fails.length === 0, `no existing row FAILs in planted copy (got ${planted.fails.length})`);
    expect(
      JSON.stringify(planted.wallWatch) === JSON.stringify(expectedLines),
      `planted copy prints exact 6 WATCH src-imports-worker lines (got ${planted.wallWatch.length}: ${planted.wallWatch.join(" | ") || "none"})`,
    );

    restore();
    const removed = runCheck(dir, "removed: planted imports restored");
    expect(removed.status === 0, `removed copy exits 0 (got ${removed.status})`);
    expect(removed.fails.length === 0, `no existing row FAILs in removed copy (got ${removed.fails.length})`);
    expect(removed.wallWatch.length === 0, `removed copy prints 0 WATCH src-imports-worker lines (got ${removed.wallWatch.length})`);
  } else if (mode === "reverse") {
    const srcToWorker = scanCrossImports(repo, "src", "worker");
    const workerToSrc = scanCrossImports(repo, "worker", "src");
    const workerFiles = [...new Set(workerToSrc.map((h) => h.file))].sort();
    console.log(
      `counts: src/ -> worker/ = ${srcToWorker.length} imports; worker/ -> src/ = ${workerToSrc.length} imports in ${workerFiles.length} files`,
    );
    for (const file of workerFiles) {
      const specs = workerToSrc.filter((h) => h.file === file).map((h) => `${h.spec} (:${h.line})`);
      console.log(`  ${file}: ${specs.join(", ")}`);
    }
    expect(srcToWorker.length === 0, `tree has 0 src/ -> worker/ imports (got ${srcToWorker.length})`);
    expect(workerFiles.length === 13, `tree has 13 worker/ files importing from src/ (got ${workerFiles.length})`);

    const dir = makeCopy();
    const clean = runCheck(dir, "untouched copy with all 13 worker/ -> src/ files");
    expect(clean.status === 0, `untouched copy exits 0 (got ${clean.status})`);
    expect(clean.fails.length === 0, `no existing row FAILs (got ${clean.fails.length})`);
    expect(clean.wallWatch.length === 0, `13 worker/ -> src/ files print 0 WATCH src-imports-worker lines (got ${clean.wallWatch.length})`);

    const codesPath = join(dir, "worker/codes.ts");
    const codesOrig = readFileSync(codesPath, "utf8");
    writeFileSync(
      codesPath,
      `${codesOrig}\nimport type { Song } from "../src/types";\nconst loadMusic = () => import("../src/music");\nvoid loadMusic; type _S = Song;\n`,
    );
    const extra = runCheck(dir, "extra planted worker/ -> src/ type + dynamic imports");
    expect(extra.status === 0, `extra worker/ -> src/ copy exits 0 (got ${extra.status})`);
    expect(extra.fails.length === 0, `no existing row FAILs on extra worker/ -> src/ copy (got ${extra.fails.length})`);
    expect(extra.wallWatch.length === 0, `extra worker/ -> src/ imports print 0 WATCH src-imports-worker lines (got ${extra.wallWatch.length})`);
  } else if (mode === "off") {
    const dir = makeCopy();
    const { expectedLines } = plantSrcToWorker(dir);

    const off = runCheck(dir, "planted copy with IMPORT_WALL_WATCH=0", { IMPORT_WALL_WATCH: "0" });
    expect(off.status === 0, `IMPORT_WALL_WATCH=0 exits 0 (got ${off.status})`);
    expect(off.fails.length === 0, `no existing row FAILs with IMPORT_WALL_WATCH=0 (got ${off.fails.length})`);
    expect(off.wallWatch.length === 0, `IMPORT_WALL_WATCH=0 prints 0 WATCH src-imports-worker lines (got ${off.wallWatch.length})`);

    const on = runCheck(dir, "planted copy with IMPORT_WALL_WATCH=1 (any other value keeps row on)", { IMPORT_WALL_WATCH: "1" });
    expect(on.status === 0, `IMPORT_WALL_WATCH=1 exits 0 (got ${on.status})`);
    expect(
      JSON.stringify(on.wallWatch) === JSON.stringify(expectedLines),
      `IMPORT_WALL_WATCH=1 prints all 6 WATCH src-imports-worker lines (got ${on.wallWatch.length})`,
    );

    const allOff = runCheck(dir, "planted copy with ONE_COPY_WATCH=0 (reuses pick 1 WATCH block)", { ONE_COPY_WATCH: "0" });
    expect(allOff.status === 0, `ONE_COPY_WATCH=0 exits 0 (got ${allOff.status})`);
    expect(allOff.watch.length === 0, `ONE_COPY_WATCH=0 prints 0 WATCH lines total (got ${allOff.watch.length})`);
  } else {
    expect(false, `unknown mode ${mode}`);
  }
} finally {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
}

console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
