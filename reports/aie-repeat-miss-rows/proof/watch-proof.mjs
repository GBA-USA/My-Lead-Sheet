// Proof for the watch rows in scripts/check-one-copy.ts (reports/aie-repeat-miss-rows/REPORT.md).
// Usage: node reports/aie-repeat-miss-rows/proof/watch-proof.mjs <watch|off|hits> [ref]
//   watch  plant the old misses in a temp copy of HEAD (WATCH lines, exit 0), then remove them (no WATCH line, exit 0)
//   off    the planted copy with ONE_COPY_WATCH=0 (no WATCH line, exit 0)
//   hits   WATCH hits per row and ok/FAIL lines when HEAD's check runs on <ref>'s tree (default HEAD)
// Every copy is a `git archive` of a commit in the temp folder; the worktree is never edited. Exits 1 if any
// expectation fails.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
const [mode = "watch", ref = "HEAD"] = process.argv.slice(2);
const copies = [];
let bad = 0;
const expect = (ok, message) => {
  if (!ok) bad += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const copyOf = (commit) => {
  const dir = mkdtempSync(join(tmpdir(), "one-copy-watch-"));
  copies.push(dir);
  const name = `${dir.split(/[\\/]/).pop()}.tar`;
  git("archive", "--format=tar", "-o", join(dir, "..", name), commit);
  // Relative path: GNU tar on Windows reads "C:" as a remote host.
  execFileSync("tar", ["-xf", `../${name}`], { cwd: dir });
  rmSync(join(dir, "..", name));
  // HEAD's check runs on every copy, so a base tree is judged by the new rows too.
  // Older trees predate scripts/styles-text.ts, which the check imports.
  for (const file of ["scripts/check-one-copy.ts", "scripts/styles-text.ts"]) writeFileSync(join(dir, file), git("show", `HEAD:${file}`));
  return dir;
};
const run = (dir, label, env = {}) => {
  const out = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/check-one-copy.ts"], {
    cwd: dir,
    env: { ...process.env, ONE_COPY_WATCH: "", ...env },
    encoding: "utf8",
  });
  const lines = `${out.stdout}${out.stderr}`.split(/\r?\n/).filter(Boolean);
  console.log(`--- ${label}: exit ${out.status}`);
  for (const line of lines.filter((l) => /^(WATCH|FAIL)|failed$|all passed$/.test(l))) console.log(`  ${line}`);
  return { status: out.status, lines, watch: lines.filter((l) => l.startsWith("WATCH ")) };
};
const plant = (dir) => {
  // The PR #165 old misses, byte for byte: 1bdb9eb's module-load read and 4b5dceb's two bare reads.
  writeFileSync(join(dir, "src/lazy-sheet.tsx"), git("show", "1bdb9eb:src/lazy-sheet.tsx"));
  writeFileSync(join(dir, "src/lazy-sheet-old.tsx"), git("show", "4b5dceb:src/lazy-sheet.tsx"));
  // Imported from the entry so the existing orphan row stays green and only the watch rows react.
  const main = join(dir, "src/main.tsx");
  writeFileSync(main, `${readFileSync(main, "utf8")}import "./lazy-sheet-old";\n`);
};
const register = (dir) => {
  const file = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  for (const name of ["account-delete", "usage-limits"]) pkg.scripts[`check:${name}`] = `node --experimental-strip-types scripts/check-${name}.ts`;
  writeFileSync(file, JSON.stringify(pkg, null, 2));
};
const envRow = (l) => l.startsWith("WATCH an import.meta.env read");
const scriptRow = (l) => l.startsWith("WATCH a scripts/check-<name>.ts");

try {
  if (mode === "watch") {
    const planted = copyOf("HEAD");
    plant(planted);
    const a = run(planted, "planted: 1bdb9eb and 4b5dceb lazy-sheet, check-usage-limits and check-account-delete unregistered");
    expect(a.status === 0, `planted copy exits 0 (got ${a.status})`);
    const envHits = a.watch
      .filter(envRow)
      .map((l) => l.match(/: (src\/[^:]+:\d+)\. Fix:/)?.[1])
      .sort();
    expect(
      JSON.stringify(envHits) === JSON.stringify(["src/lazy-sheet-old.tsx:33", "src/lazy-sheet-old.tsx:84", "src/lazy-sheet.tsx:79"]),
      `EC-67 row names each old read (got ${envHits.join(", ") || "none"})`,
    );
    expect(a.watch.filter(scriptRow).length === 2, `EC-79 row names both unregistered checks (got ${a.watch.filter(scriptRow).length})`);
    expect(!a.lines.some((l) => l.startsWith("FAIL")), "no existing row FAILs in the planted copy");

    const clean = copyOf("HEAD");
    register(clean);
    const b = run(clean, "removed: current lazy-sheet, both checks registered");
    expect(b.status === 0, `removed copy exits 0 (got ${b.status})`);
    expect(b.watch.length === 0, `removed copy prints no WATCH line (got ${b.watch.length})`);
  } else if (mode === "off") {
    const planted = copyOf("HEAD");
    plant(planted);
    const c = run(planted, "planted, ONE_COPY_WATCH=0", { ONE_COPY_WATCH: "0" });
    expect(c.status === 0, `ONE_COPY_WATCH=0 exits 0 (got ${c.status})`);
    expect(c.watch.length === 0, `ONE_COPY_WATCH=0 prints no WATCH line (got ${c.watch.length})`);
    const d = run(planted, "planted, ONE_COPY_WATCH=1 (any other value keeps them on)", { ONE_COPY_WATCH: "1" });
    expect(d.watch.length === 5, `ONE_COPY_WATCH=1 keeps the 5 WATCH lines (got ${d.watch.length})`);
  } else if (mode === "hits") {
    const tree = copyOf(ref);
    const e = run(tree, `HEAD's check on ${ref} (${git("rev-parse", "--short", ref).trim()})`);
    console.log(`hits ${ref}: EC-67 row ${e.watch.filter(envRow).length}, EC-79 row ${e.watch.filter(scriptRow).length}`);
    console.log(
      `ok lines ${e.lines.filter((l) => l.startsWith("ok  ")).length}, FAIL lines ${e.lines.filter((l) => l.startsWith("FAIL")).length}, exit ${e.status}`,
    );
    expect(e.status === 0, `exit 0 on ${ref}`);
  } else if (mode === "probe") {
    // The two named misses with no row: try the static patterns that come closest and show why none can be a row.
    const read = (file) => readFileSync(join(repo, file), "utf8").split(/\r?\n/);
    const checks = git("ls-files", "scripts/")
      .split("\n")
      .filter((f) => /^scripts\/check-[\w-]+\.ts$/.test(f));
    const race = "scripts/check-bands.ts:274";
    const shapes = [
      ["P1 one-shot members() read", /assert\.\w+\(await members\(\)/, false],
      ["P2 any one-shot `assert.(deepEqual|equal)(await fn()` read", /assert\.(?:deepEqual|equal)\(await \w+\(\)/, false],
      ["P3 P2 within 2 lines after a click( or view(", /assert\.(?:deepEqual|equal)\(await \w+\(\)/, true],
    ];
    for (const [name, pattern, afterNav] of shapes) {
      const hits = checks.flatMap((file) =>
        read(file).flatMap((line, i, all) =>
          pattern.test(line) && (!afterNav || all.slice(Math.max(0, i - 2), i).some((l) => /\b(?:click|view)\(/.test(l))) ? [`${file}:${i + 1}`] : [],
        ),
      );
      const files = new Set(hits.map((h) => h.split(":")[0])).size;
      console.log(`bands race, ${name}: ${hits.length} hits in ${files} files; the logged race ${hits.includes(race) ? "is" : "is NOT"} one of them`);
      if (afterNav) expect(hits.includes(race) && hits.length > 1, `${name} cannot single out ${race}: 1 logged race among ${hits.length} hits`);
    }
    const bands = read("scripts/check-bands.ts")
      .map((line, i) => [i + 1, line])
      .filter(([, line]) => /await members\(\)/.test(line));
    const shape = new Set(
      bands.map(([, line]) =>
        line
          .replace(/\[[^\]]*\]/, "[...]")
          .replace(/"[^"]*"\);$/, '"...");')
          .trim(),
      ),
    );
    console.log(
      `check-bands.ts members() reads at lines ${bands.map(([n]) => n).join(", ")}: ${shape.size} distinct shape(s) once the strings are masked`,
    );
    expect(shape.size === 1, "the racy read at :274 has the same text shape as the reads that never raced");

    const ledgerTracked = git("ls-files")
      .split("\n")
      .filter((f) => /(^|\/)EDGE-CASES\.md$/.test(f));
    const rowFiles = git("ls-files")
      .split("\n")
      .filter((f) => /EDGE-CASES-rows?[\w-]*\.md$/.test(f));
    const copy = copyOf("HEAD");
    const ledgerInCopy = existsSync(join(copy, "..", "EDGE-CASES.md")) || existsSync(join(copy, "EDGE-CASES.md"));
    console.log(`EC-68, pattern "an EC id in a reports/*/EDGE-CASES-row*.md file that is missing from cooks/EDGE-CASES.md":`);
    console.log(
      `  row files in the tree: ${rowFiles.length}; ledger files in the tree: ${ledgerTracked.length}; ledger beside a clean checkout: ${ledgerInCopy}`,
    );
    expect(
      ledgerTracked.length === 0 && !ledgerInCopy,
      "the ledger the pattern must read is not in the repo, so CI and a clean checkout cannot run it",
    );

    // Demonstration: write both candidates into the copy's check as real watch rows and run the check itself.
    const candidates = `
    {
      what: "CANDIDATE bands race (P3)",
      watch: true,
      fix: "-",
      hits: () =>
        readdirSync(join(root, "scripts"))
          .filter((f) => /^check-[\\w-]+\\.ts$/.test(f))
          .flatMap((f) =>
            readFileSync(join(root, "scripts", f), "utf8")
              .split(/\\r?\\n/)
              .flatMap((line, i, all) =>
                /assert\\.(?:deepEqual|equal)\\(await \\w+\\(\\)/.test(line) && all.slice(Math.max(0, i - 2), i).some((l) => /\\b(?:click|view)\\(/.test(l))
                  ? [\`scripts/\${f}:\${i + 1}\`]
                  : [],
              ),
          ),
    },
    {
      what: "CANDIDATE EC-68 dropped EDGE-CASES row",
      watch: true,
      fix: "-",
      hits: () => {
        const ledger = join(root, "..", "EDGE-CASES.md");
        if (!existsSync(ledger)) return [];
        const have = readFileSync(ledger, "utf8");
        return readdirSync(join(root, "reports"), { recursive: true })
          .map((f) => String(f).replaceAll("\\\\", "/"))
          .filter((f) => /EDGE-CASES-rows?[\\w-]*\\.md$/.test(f))
          .flatMap((f) =>
            [...readFileSync(join(root, "reports", f), "utf8").matchAll(/\\| (EC-\\d+) \\|/g)]
              .filter((m) => !have.includes(\`| \${m[1]} |\`))
              .map((m) => \`reports/\${f} \${m[1]}\`),
          );
      },
    },
  ];
  if (process.env.ONE_COPY_WATCH`;
    const script = join(copy, "scripts/check-one-copy.ts");
    const source = readFileSync(script, "utf8");
    const anchor = "\n  ];\n  if (process.env.ONE_COPY_WATCH";
    expect(source.replaceAll("\r\n", "\n").includes(anchor), "found the end of the WATCH table in the copy");
    writeFileSync(script, source.replaceAll("\r\n", "\n").replace(anchor, candidates));
    // The old miss: a fix round's row file whose id never reached the ledger.
    mkdirSync(join(copy, "reports/planted-dropped-row"), { recursive: true });
    writeFileSync(join(copy, "reports/planted-dropped-row/EDGE-CASES-row.md"), "| EC-999 | planted dropped row | - | - | - |\n");
    const candRow = (l, name) => l.startsWith(`WATCH CANDIDATE ${name}`);
    const f = run(copy, "candidates in a clean checkout (no ledger beside it, as in CI)");
    const raceHits = f.watch.filter((l) => candRow(l, "bands race"));
    const dropHits = f.watch.filter((l) => candRow(l, "EC-68"));
    console.log(`  bands candidate: ${raceHits.length} WATCH lines; EC-68 candidate: ${dropHits.length} WATCH lines; exit ${f.status}`);
    expect(
      raceHits.length > 1 && raceHits.some((l) => l.includes(`${race}.`)),
      `the bands candidate fires ${raceHits.length} times on a tree with 1 logged race: ${raceHits.length - 1} false alarms`,
    );
    expect(dropHits.length === 0, "the EC-68 candidate misses the planted dropped row in a clean checkout (it cannot see the ledger)");
    const ledger = join(copy, "..", "EDGE-CASES.md");
    writeFileSync(ledger, "| EC-1 | control ledger | - | - | - |\n");
    try {
      const g = run(copy, "control: same copy with a ledger placed beside it (the laptop's cooks/ layout)");
      const seen = g.watch.filter((l) => candRow(l, "EC-68"));
      expect(
        seen.some((l) => l.includes("reports/planted-dropped-row/EDGE-CASES-row.md EC-999")),
        `with the ledger beside it the same candidate does see EC-999 (${seen.length} lines): the code works, the location is the blocker`,
      );
    } finally {
      rmSync(ledger, { force: true });
    }
  } else {
    expect(false, `unknown mode ${mode}`);
  }
} finally {
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
}
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
