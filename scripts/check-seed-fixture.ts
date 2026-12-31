// Test scripts read their own copy of the 15 songs the app shipped until Dec 2026, scripts/fixtures/seed-15.json.
// 1. No script reads data/library.json, which is gone, and the copy is byte for byte what it last held.
// 2. The codemod that moved them (scripts/codemods/seed-fixture.mjs) converts every form once and then changes nothing.
// 3. A phone opened through app-page.ts holds the copy before the app loads, in the text the last build that shipped the 15
//    stored, and ends every launch below with the same localStorage as a phone the helper never touched, but for the
//    library a phone with none starts with: the 15, not the starter songs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { appPage, returningPhone, settle } from "./app-page.ts";
import { removeDir } from "./build-cache.ts";
import { openSite, type Site } from "./chrome.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const FIXTURE = join(root, "scripts", "fixtures", "seed-15.json");
const CODEMOD = join(root, "scripts", "codemods", "seed-fixture.mjs");
/** The git blob data/library.json last was, at 86dc49e6. */
const LAST_BUNDLED = "58540dfc39384ba33f1fbfc468d098f1158db530";
/** The SHA-256 of the library text the app stored on a first launch at 86dc49e6, the last build that shipped the 15. */
const FIRST_TEXT_THEN = "5a7541d51450e96d2bbce225b3460bbfc95a02f96325f8b2cf737bec5e74d0af";
const LIBRARY = "leadSheetsLibraryV2";
const OLD_LIBRARY = "leadSheetsLibrary";
const ANSWER = "leadSheetsAccountRequired";
const js = (value: unknown) => JSON.stringify(value);

let failures = 0;
async function check(name: string, run: () => unknown) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}: ${(error instanceof Error ? error.message : String(error)).slice(0, 4000)}`);
  }
}

/**
 * The lines of a script that name data/library.json as a file. Everything that spells the path counts except what is
 * known not to be the repo's file: a web address, a built site's own copy, a name in a list, and a label (a later argument).
 */
function seedReads(file: string, text: string): number[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const isPath = (value: string) => /^(?:\.{1,2}\/)*data\/library\.json$/.test(value);
  const elsewhere = (expression: string) => /(?:origin|\.dir)$/.test(expression);
  const visit = (node: ts.Node) => {
    let found = false;
    if (ts.isTemplateExpression(node)) {
      const last = node.templateSpans.at(-1)!;
      found = /^\/?data\/library\.json$/.test(last.literal.text) && !elsewhere(last.expression.getText());
    } else if (ts.isStringLiteralLike(node)) {
      const parent = node.parent;
      const call = ts.isCallExpression(parent) || ts.isNewExpression(parent) ? parent : null;
      const at = call?.arguments?.indexOf(node as ts.Expression) ?? -1;
      const joins = call !== null && /(?:^|\.)(?:join|resolve)$/.test(call.expression.getText());
      if (joins) {
        const parts = call.arguments!.slice(0, at + 1).map((arg) => (ts.isStringLiteralLike(arg) ? arg.text : "*"));
        found = /(?:^|\/)data\/library\.json$/.test(parts.join("/")) && !elsewhere(call.arguments![0].getText());
      } else if (ts.isBinaryExpression(parent)) found = /^\/?data\/library\.json$/.test(node.text) && !elsewhere(parent.left.getText());
      else found = isPath(node.text) && !ts.isArrayLiteralExpression(parent) && at < 1;
    }
    if (found) lines.push(source.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

/** Each way a script can read the seed. `lines` is where; the codemod must move every one. */
const READS = [
  `import seed from "../data/library.json" with { type: "json" };`,
  `const a = JSON.parse(readFileSync(join(root, "data", "library.json"), "utf8"));`,
  `const b = JSON.parse(readFileSync(join(root, "data/library.json"), "utf8"));`,
  "const c = JSON.parse(readFileSync(`${root}data/library.json`, \"utf8\"));",
  `const d = JSON.parse(readFileSync(new URL("../data/library.json", import.meta.url), "utf8"));`,
  `const e = JSON.parse(read("data/library.json"));`,
  `const f = await import('../data/library.json');`,
  `const g = readFileSync(root + "data/library.json", "utf8");`,
  `const h = "data/library.json";`,
  `const i = join(\n  root,\n  "data",\n  "library.json",\n);`,
];
/** Mentions that are not the repo's file. Neither the scan nor the codemod may touch them. */
const NOT_READS = [
  "// scripts once read join(root, \"data\", \"library.json\")",
  `const built = join(site.dir, "data", "library.json");`,
  "await go(`${origin}/data/library.json`);",
  `const paths = ["src/main.tsx", "data/library.json"];`,
  `const sample = 'readFileSync(new URL("data/library.json", root).pathname);';`,
  `assertClean(text, "data/library.json");`,
  "say(`data/library.json says song ${id}`);",
  `const other = join(root, "data", "song-search.json");`,
];

const temp = mkdtempSync(join(tmpdir(), "mls-seed-fixture-"));
const codemod = (...args: string[]) => {
  assert.ok(existsSync(CODEMOD), "scripts/codemods/seed-fixture.mjs is missing");
  const run = spawnSync(process.execPath, [CODEMOD, ...args], { encoding: "utf8" });
  assert.equal(run.status, 0, `the codemod exits 0 (${run.stderr.slice(-400)})`);
  return run.stdout;
};

const sites: Site[] = [];
try {
  await check("the scan sees every way to read the seed, and no mention that is not a read", () => {
    for (const read of READS) assert.equal(seedReads("a.ts", read).length, 1, `not seen: ${read}`);
    for (const other of NOT_READS) assert.deepEqual(seedReads("a.ts", other), [], `wrongly seen: ${other}`);
  });

  await check("no script reads data/library.json", () => {
    const exempt = new Set(["check-seed-fixture.ts", "codemods/seed-fixture.mjs"]);
    const files = (readdirSync(join(root, "scripts"), { recursive: true }) as string[]).map((name) => name.replaceAll("\\", "/")).filter((name) => /\.[mc]?[jt]sx?$/.test(name) && !exempt.has(name));
    assert.ok(files.length > 200, `the scan found the scripts (${files.length})`);
    const readers = files.flatMap((name) => {
      const text = readFileSync(join(root, "scripts", name), "utf8");
      return text.includes("library.json") ? seedReads(name, text).map((line) => `scripts/${name}:${line}`) : [];
    });
    assert.equal(readers.length, 0, `${readers.length} reads of data/library.json, run node scripts/codemods/seed-fixture.mjs: ${readers.join(" ")}`);
  });

  await check("scripts/fixtures/seed-15.json is what data/library.json last held, byte for byte, and that file is gone", () => {
    assert.ok(existsSync(FIXTURE), "scripts/fixtures/seed-15.json is missing");
    const blob = spawnSync("git", ["hash-object", FIXTURE], { cwd: root, encoding: "utf8" }).stdout.trim();
    assert.equal(blob, LAST_BUNDLED, "the copy's git blob");
    assert.ok(!existsSync(join(root, "data", "library.json")), "data/library.json is gone");
  });

  await check("the codemod moves every read, leaves other mentions, and a second run changes 0 files", () => {
    const scripts = join(temp, "scripts");
    mkdirSync(join(scripts, "checks"), { recursive: true });
    mkdirSync(join(scripts, "fixtures"));
    writeFileSync(join(scripts, "fixtures", "seed-15.json"), "{}");
    // CRLF, a byte that is not UTF-8 and a file in a subfolder must come through untouched.
    const planted = Buffer.concat([Buffer.from(READS.join("\r\n")), Buffer.from([0x0d, 0x0a, 0x2f, 0x2f, 0xe9])]);
    const others = NOT_READS.join("\n");
    writeFileSync(join(scripts, "reads.ts"), planted);
    writeFileSync(join(scripts, "checks", "deep.mjs"), READS[1]);
    writeFileSync(join(scripts, "others.ts"), others);
    writeFileSync(join(scripts, "check-library.mjs"), READS[4]);
    writeFileSync(join(scripts, "held.ts"), READS[1]);

    assert.match(codemod("--root", temp, "--exclude", "scripts/held.ts"), /^2 files changed$/m);
    const moved = readFileSync(join(scripts, "reads.ts"), "latin1");
    const wanted = planted.toString("latin1").replaceAll(/"data",(\s+)"library\.json"/g, '"scripts",$1"fixtures",$1"seed-15.json"').replaceAll("data/library.json", "scripts/fixtures/seed-15.json");
    assert.equal(moved, wanted);
    assert.deepEqual(seedReads("reads.ts", moved), []);
    assert.equal(readFileSync(join(scripts, "others.ts"), "utf8"), others, "mentions that are not reads");
    assert.equal(readFileSync(join(scripts, "check-library.mjs"), "utf8"), READS[4], "check-library.mjs");
    assert.equal(readFileSync(join(scripts, "held.ts"), "utf8"), READS[1], "an excluded file");
    assert.match(codemod("--root", temp, "--exclude", "scripts/held.ts"), /^0 files changed$/m);
    assert.match(codemod("--root", temp), /^1 files changed$/m, "a run with no exclusion takes the held file");
  });

  await check("the codemod has nothing left to change in this repo", () => assert.match(codemod("--dry-run"), /^0 files would change$/m));

  // ---------------------------------------------------------------------------------------------- the browser helper
  /** Notes who stores the library: the app's own code runs from /assets/. */
  const WRITERS = `window.__writers = []; { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) {
    if (key === ${js(LIBRARY)}) __writers.push(new Error().stack.includes("/assets/") ? "the app" : "before the app");
    return real.call(this, key, value);
  }; }`;
  const open = async (name: string, ready: (site: Site) => Promise<unknown>) => {
    const site = await openSite(root, name);
    sites.push(site);
    await ready(site);
    await site.send("Page.enable");
    await site.send("Page.addScriptToEvaluateOnNewDocument", { source: WRITERS });
    let visits = 0;
    const visit = async (path: string, loaded: string) => {
      await site.send("Page.navigate", { url: `${site.origin}/${path.replace("?", `?visit=${(visits += 1)}`)}` });
      for (const end = Date.now() + 15000; Date.now() < end; await settle(50)) {
        if (await site.evaluate<boolean>(`location.search === "?visit=${visits}" && document.readyState === "complete" && ${loaded}`).catch(() => false)) return settle(300);
      }
      const page = await site.evaluate(`({ at: location.href, state: document.readyState, stored: Object.keys(localStorage), root: document.getElementById("root")?.innerHTML.slice(0, 200), text: document.body?.innerText.slice(0, 200) })`).catch(String);
      throw new Error(`timed out waiting for ${path}: ${js(page)}`);
    };
    return {
      launch: () => visit("?#/songs", `!!document.querySelector(".shell-header, .account-sheet[data-step]") && localStorage.getItem(${js(LIBRARY)}) !== null`),
      /** A page of the site that does not run the app. */
      aside: () => visit("privacy.html?", `!document.querySelector("#root")`),
      put: (values: Record<string, string>) => site.evaluate(`(() => { localStorage.clear(); for (const [key, value] of Object.entries(${js(values)})) localStorage.setItem(key, value); })()`),
      stored: async () => new Map((await site.evaluate<[string, string][]>("Object.entries(localStorage)")).sort(([a], [b]) => (a < b ? -1 : 1))),
      writers: () => site.evaluate<string[]>("window.__writers"),
    };
  };
  const same = (seen: Map<string, string>, wanted: Map<string, string>, what: string) => {
    assert.deepEqual([...seen.keys()], [...wanted.keys()], `${what}: the stored keys`);
    for (const [key, value] of wanted) assert.ok(seen.get(key) === value, `${what}: ${key} differs (${seen.get(key)!.length} and ${value.length} characters)`);
  };

  // One new browser at a time: three starting together open the app's database so slowly that a first screen takes 12 s, not 1.5 s.
  const plain = await open("check-seed-fixture-plain", async () => {});
  await plain.launch();
  const starters = (await plain.stored()).get(LIBRARY)!;
  const todayWriters = await plain.writers();
  const seeded = await open("check-seed-fixture-seeded", (site) => appPage(site));
  await seeded.launch();
  const today = (await seeded.stored()).get(LIBRARY)!;
  /** What the phone without the helper holds, with the 15 where it started with the starter songs. */
  const wanted = async () => new Map([...(await plain.stored())].map(([key, value]) => [key, key === LIBRARY && value === starters ? today : value]));
  await check("an empty browser holds the library before the app loads, in the exact text the last build with the 15 stored", async () => {
    assert.deepEqual(todayWriters, ["the app"], "without the helper the app stores its own");
    assert.equal(JSON.parse(starters).songs.length, 3, "which is the starter songs");
    assert.equal(JSON.parse(today).songs.length, 15);
    assert.equal(Object.keys(JSON.parse(today).seedPrints.songs).length, 15);
    assert.equal(createHash("sha256").update(today).digest("hex"), FIRST_TEXT_THEN, "the text");
    assert.deepEqual(await seeded.writers(), ["before the app"], "who stored the library, through appPage");
    same(await seeded.stored(), await wanted(), "an empty browser");
  });
  await check("returningPhone alone stores it before the app loads too", async () => {
    const returning = await open("check-seed-fixture-returning", (site) => returningPhone(site));
    await returning.launch();
    assert.deepEqual(await returning.writers(), ["before the app"], "who stored the library, through returningPhone");
    assert.ok((await returning.stored()).get(LIBRARY) === today, "the text");
  });
  await check("a reload leaves the stored library alone", async () => {
    await seeded.launch();
    assert.deepEqual(await seeded.writers(), []);
    assert.ok((await seeded.stored()).get(LIBRARY) === today, "the text");
  });

  const edited = (() => {
    const library = JSON.parse(today);
    library.songs[0].title = "Edited On This Phone";
    library.songs.push({ ...library.songs[1], id: 901, title: "Added On This Phone" });
    library.lastSongId = 901;
    return js(library);
  })();
  /** What a phone holds at its next launch. `kept` must come out exactly as it went in. `aside` also sets it up from a page without the app. */
  const PHONES: { what: string; put: Record<string, string>; kept: string[]; aside?: true }[] = [
    { what: "a changed library", put: { [LIBRARY]: edited, leadSheetsTheme: "day" }, kept: [LIBRARY, "leadSheetsTheme"] },
    { what: "an older build's library under its old key", put: { [OLD_LIBRARY]: edited }, kept: [OLD_LIBRARY], aside: true },
    { what: "no library and an account answer of 0", put: { [ANSWER]: "0" }, kept: [ANSWER] },
    { what: "nothing, after a clear", put: {}, kept: [], aside: true },
  ];
  for (const { what, put, kept, aside } of PHONES) {
    for (const from of ["the open app", ...(aside ? ["a page without the app"] : [])]) {
      await check(`a check that clears storage in ${from} and leaves ${what} gets the same phone as without the helper, with the 15 where that one gets the starter songs`, async () => {
        await Promise.all(
          [plain, seeded].map(async (phone) => {
            if (from === "a page without the app") await phone.aside();
            await phone.put(put);
            await phone.launch();
            await phone.launch();
          }),
        );
        const seen = await seeded.stored();
        for (const key of kept) assert.ok(seen.get(key) === put[key], `${key} is unchanged`);
        same(seen, await wanted(), what);
      });
    }
  }
  await check("a page that does not run the app is left empty", async () => {
    await seeded.put({});
    await seeded.aside();
    assert.deepEqual([...(await seeded.stored()).keys()].filter((key) => [LIBRARY, ANSWER].includes(key)), []);
  });
} finally {
  await Promise.all(sites.map((site) => site.close()));
  await removeDir(temp);
}

console.log(failures ? `\n${failures} case(s) failed` : "\nall seed-fixture cases passed");
process.exit(failures ? 1 : 0);
