/**
 * Shows that the old waits fail as CI did when the page is late, that the new ones pass, and that real faults still fail.
 *   CHROME=... node reports/key-control-testfix/prove.mjs [name regex]
 * Each row runs a short copy of a check (old at BASE, or new from the working tree) with one fault put in its page.
 * One browser at a time. The copies live in scripts/ (they import their neighbours) and are removed after each run.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const BASE = "7817695b";
const LYRIC = "check-lyric-edit.ts";
const A11Y = "check-a11y-bundle.ts";
const only = new RegExp(process.argv[2] ?? ".");

const inPage = (send, source) => `await ${send}.send("Page.addScriptToEvaluateOnNewDocument", { source: ${JSON.stringify(source)} });\n`;
const lateFetch = (path, ms) => `(() => { const real = window.fetch; window.fetch = (input, init) => { const reply = real.call(window, input, init); return String(input?.url ?? input).includes("${path}") ? reply.finally(() => new Promise((done) => setTimeout(done, ${ms}))) : reply; }; })();`;
// Under the check's own fetch stub, where a slow server would be.
const slowConfig = ["const realFetch = window.fetch.bind(window);", 'const plainFetch = window.fetch.bind(window); const realFetch = (input, init) => String(input).includes("/api/auth/config") ? plainFetch(input, init).then(async (reply) => { await new Promise((done) => setTimeout(done, 700)); return reply; }) : plainFetch(input, init);'];
const swallow = (key) => `window.addEventListener("keydown", (e) => { if (e.key === "${key}") e.stopImmediatePropagation(); }, true);`;
const flicker = `setInterval(() => { const sheet = document.querySelector(".account-sheet[data-step=account]"); if (!sheet) return; const extra = sheet.querySelector("#extra"); if (extra) extra.remove(); else { const b = document.createElement("button"); b.id = "extra"; b.textContent = "x"; sheet.append(b); } }, 120);`;

// The test process stalls between seeing the app and opening its menu, as on a loaded runner.
const stalled = ["  if (!(await site.evaluate<boolean>(WALL))) {\n    await page.openMenu();", "  if (!(await site.evaluate<boolean>(WALL))) {\n    await settle(1500);\n    await page.openMenu();"];

const ROWS = [
  { name: "old lyric, wall's config 700 ms late", check: LYRIC, cases: "L22", old: true, page: lateFetch("/api/auth/config", 700), want: /timed out waiting for sheet chart at \S+\?n=\d+#\/song\/901/ },
  { name: "new lyric, wall's config 700 ms late", check: LYRIC, cases: "G2|L22", page: lateFetch("/api/auth/config", 700), want: null },
  { name: "old lyric, second phone's session check 900 ms late", check: LYRIC, cases: "L13", old: true, swap: stalled, page: lateFetch("/api/me", 900), want: /L13 .*timed out waiting for the gear/ },
  { name: "new lyric, second phone's session check 900 ms late", check: LYRIC, cases: "L13", swap: stalled, page: lateFetch("/api/me", 900), want: null },
  { name: "new lyric, page never replaced", check: LYRIC, cases: "G2", swap: ['await site.send("Page.navigate", { url: `${site.origin}/${search}${hash}` })', '(navSeq > 2 ? {} : await site.send("Page.navigate", { url: `${site.origin}/${search}${hash}` }))'], want: /timed out waiting for the new page \?n=3/ },
  { name: "old a11y, Account config 700 ms late", check: A11Y, old: true, swap: slowConfig, want: /Account sheet: Tab wrapped from last/, also: /360 px light: New setlist closed/ },
  { name: "new a11y, Account config 700 ms late", check: A11Y, swap: slowConfig, want: null },
  { name: "new a11y, controls never settle", check: A11Y, cases: "focus trap", page: flicker, want: /Account sheet to be ready for keys/ },
  { name: "new a11y, focus escapes on Tab", check: A11Y, cases: "focus trap", page: swallow("Tab"), want: /left the dialog|Tab wrapped/ },
  { name: "new a11y, New setlist never closes", check: A11Y, cases: "counter", page: swallow("Escape"), want: /New setlist closed/ },
];

const once = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`${source.split(from).length - 1} matches: ${from}`);
  return source.replace(from, () => to);
};

let bad = 0;
for (const row of ROWS.filter((r) => only.test(r.name))) {
  let source = (row.old ? execFileSync("git", ["show", `${BASE}:scripts/${row.check}`], { cwd: root, encoding: "utf8", maxBuffer: 1e8 }) : readFileSync(`${root}scripts/${row.check}`, "utf8")).replace(/\r\n/g, "\n");
  if (row.check === LYRIC) {
    source = once(source, "  problems = [];\n  try {\n", `  if (!/^(${row.cases}) /.test(name)) return;\n  problems = [];\n  try {\n`);
    if (row.page) source = once(source, "const pageA = await setupPhone(siteA);\n", `const pageA = await setupPhone(siteA);\n${inPage("siteA", row.page)}`);
    if (row.page) source = once(source, "  const pageB = await setupPhone(siteB);\n", `  const pageB = await setupPhone(siteB);\n  ${inPage("siteB", row.page)}`);
  } else {
    source = once(source, "const WIDTHS = [360, 390, 768, 1024, 1280];", "const WIDTHS = [360];");
    if (row.page) source = once(source, "  // 1. Focus trap (Account sheet", `  await site.evaluate(${JSON.stringify(row.page)});\n  // 1. Focus trap (Account sheet`);
  }
  if (row.swap) source = once(source, ...row.swap);
  const copy = `${root}scripts/${row.check.replace(".ts", ".prove-tmp.ts")}`;
  const started = Date.now();
  let out;
  try {
    writeFileSync(copy, source);
    const run = spawnSync(process.execPath, ["--experimental-strip-types", copy], { cwd: root, encoding: "utf8", env: { ...process.env, CASE: row.cases ?? "focus trap|counter" }, maxBuffer: 1e8 });
    out = `${run.stdout}${run.stderr}`;
    out += `\nexit ${run.status}`;
  } finally {
    rmSync(copy, { force: true });
  }
  const fails = out.split("\n").filter((line) => line.startsWith("FAIL"));
  const exit = out.split("\n").at(-1);
  const held = row.want ? exit !== "exit 0" && fails.some((line) => row.want.test(line)) && (!row.also || fails.some((line) => row.also.test(line))) : exit === "exit 0" && fails.length === 0 && /^ok /m.test(out);
  if (!held) bad += 1;
  console.log(`${held ? "ok  " : "FAIL"} ${row.name} (${exit}, ${Math.round((Date.now() - started) / 1000)} s, expected ${row.want ? "a failure" : "a pass"})`);
  for (const line of fails) console.log(`       ${line.slice(0, 260)}`);
  if (!held && !fails.length) console.log(out.slice(-1500));
}
process.exit(bad ? 1 : 0);
