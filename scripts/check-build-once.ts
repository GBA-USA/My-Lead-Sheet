// check:build-once — openSite builds each distinct app build once and serves the cached output after that.
// The cache key is a SHA-256 of the root path, the working folder, every VITE_* value (plus MLS_BUILD_ID and NODE_ENV),
// the Vite config, index.html and the bytes under src/, public/ and data/. A build's output only becomes visible by an
// atomic rename of a finished folder, and every hit re-hashes the files the build read from outside those folders and
// the output itself, so a half-written, half-deleted or stale folder is never served. MLS_BUILD_CACHE=0 builds every time.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const started = Date.now();
let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

type Cache = typeof import("./build-cache.ts");
type Chrome = typeof import("./chrome.ts");
let cache: Cache | null = null;
let chrome: Chrome | null = null;
try {
  cache = await import("./build-cache.ts");
  chrome = await import("./chrome.ts");
} catch (error) {
  check(false, `scripts/build-cache.ts loads (${(error as Error).message.split("\n")[0]})`);
}

const scratch = mkdtempSync(join(tmpdir(), "check-build-once-"));
const cacheDir = join(scratch, "cache");

/** Every file under a folder, by forward-slash relative path, with its bytes. */
function readTree(dir: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (const name of readdirSync(dir, { recursive: true }) as string[]) {
    const path = join(dir, name);
    if (statSync(path).isFile()) files.set(name.split(sep).join("/"), readFileSync(path));
  }
  return files;
}
const sameTree = (a: Map<string, Buffer>, b: Map<string, Buffer>) => a.size === b.size && [...a].every(([name, bytes]) => b.get(name)?.equals(bytes) === true);
const treeHolds = (dir: string, text: string) => [...readTree(dir).values()].some((bytes) => bytes.includes(text));

/** A tiny site: index.html, src/main.ts, public/note.txt, and a module outside the root that main.ts imports. */
function fixture(word: string): { top: string; site: string } {
  const top = mkdtempSync(join(scratch, "fixture-"));
  const site = join(top, "site");
  mkdirSync(join(site, "src"), { recursive: true });
  mkdirSync(join(site, "public"));
  mkdirSync(join(top, "shared"));
  writeFileSync(join(top, "shared", "word.ts"), `export const shared = "shared-one";\n`);
  writeFileSync(
    join(site, "index.html"),
    `<!doctype html><meta charset="utf-8"><title>build-once</title><p id="out"></p><script type="module" src="./src/main.ts"></script>\n`,
  );
  writeFileSync(
    join(site, "src", "main.ts"),
    `import { shared } from "../../shared/word.ts";\nconst word = "${word}";\n` +
      `document.getElementById("out")!.textContent = [word, shared, import.meta.env.VITE_GROOVIST_TEST === "1" ? "driver-on" : "driver-off"].join(" ");\n`,
  );
  writeFileSync(join(site, "public", "note.txt"), "note-one\n");
  return { top, site };
}

/** Runs `body` with these env values set (undefined deletes), then puts the old values back. */
async function withEnv<T>(values: Record<string, string | undefined>, body: () => Promise<T>): Promise<T> {
  const before = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  const put = (from: Record<string, string | undefined>) => {
    for (const [name, value] of Object.entries(from)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
  put(values);
  try {
    return await body();
  } finally {
    put(before);
  }
}

/** Builds through the cache under the check's own cache folder and reports how many real builds ran. */
async function built(site: string, env: Record<string, string | undefined> = {}) {
  const c = cache!;
  const before = c.buildCounts.built;
  const result = await withEnv({ MLS_BUILD_CACHE: undefined, ...env }, () => c.builtSite(site, "check-build-once", { cacheDir }));
  return { ...result, builds: c.buildCounts.built - before };
}

const entries = () => (existsSync(cacheDir) ? readdirSync(cacheDir) : []);

async function run(name: string, body: () => Promise<void>) {
  if (!cache || !chrome) return check(false, `${name}: scripts/build-cache.ts is missing`);
  const at = Date.now();
  try {
    await body();
  } catch (error) {
    check(false, `${name}: threw ${(error as Error).stack ?? error}`);
  }
  console.log(`     (${name}: ${((Date.now() - at) / 1000).toFixed(1)} s)`);
}

// ------------------------------------------------------------------------------------------------ 1. same root, same env
await run("1 same root and env twice", async () => {
  const { site } = fixture("alpha");
  const first = await built(site);
  const second = await built(site);
  check(first.builds === 1 && !first.reused, `1a the first call builds once (builds ${first.builds}, reused ${first.reused})`);
  check(second.builds === 0 && second.reused, `1b the second call reuses the output (builds ${second.builds}, reused ${second.reused})`);
  check(first.dir === second.dir && resolve(first.dir).startsWith(resolve(cacheDir) + sep), "1c both calls serve the same folder inside the cache");
  check(existsSync(join(second.dir, "index.html")) && treeHolds(second.dir, "alpha") && treeHolds(second.dir, "note-one"), "1d the served folder is a whole build");
  const fresh = await built(site, { MLS_BUILD_CACHE: "0" });
  check(sameTree(readTree(second.dir), readTree(fresh.dir)), "1e the reused output is byte-identical to a fresh uncached build");
  await fresh.release();
  const unrelated = await built(site, { MLS_CHECK_BUILD_ONCE_UNRELATED: "x", PATH: `${process.env.PATH}${sep === "\\" ? ";" : ":"}${scratch}` });
  check(unrelated.builds === 0 && unrelated.reused, "1f an env value outside the key (PATH, a non-VITE name) still reuses");
});

// ------------------------------------------------------------------------------------------------ 2. a changed byte rebuilds
await run("2 a changed source byte rebuilds", async () => {
  const { top, site } = fixture("bravo");
  const first = await built(site);
  writeFileSync(join(site, "src", "main.ts"), readFileSync(join(site, "src", "main.ts"), "utf8").replace("bravo", "bravp"));
  const second = await built(site);
  check(second.builds === 1 && second.dir !== first.dir && treeHolds(second.dir, "bravp") && !treeHolds(second.dir, "bravo"), "2a one byte in src/ rebuilds and serves the new byte");
  writeFileSync(join(site, "public", "note.txt"), "note-twO\n");
  const third = await built(site);
  check(third.builds === 1 && treeHolds(third.dir, "note-twO"), "2b one byte in public/ rebuilds");
  writeFileSync(join(site, "index.html"), readFileSync(join(site, "index.html"), "utf8").replace("<title>build-once", "<title>build-twice"));
  const fourth = await built(site);
  check(fourth.builds === 1 && treeHolds(fourth.dir, "build-twice"), "2c one byte in index.html rebuilds");
  writeFileSync(join(top, "shared", "word.ts"), `export const shared = "shared-twO";\n`);
  const fifth = await built(site);
  check(fifth.builds === 1 && treeHolds(fifth.dir, "shared-twO") && !treeHolds(fifth.dir, "shared-one"), "2d one byte in a module outside the root that the build read rebuilds");
  writeFileSync(join(site, "vite.config.mjs"), `export default { define: { __EXTRA__: "1" } };\n`);
  const sixth = await built(site);
  check(sixth.builds === 1, "2e adding a Vite config rebuilds");
  const again = await built(site);
  check(again.builds === 0 && again.reused && again.dir === sixth.dir, "2f the unchanged tree after all that reuses again");
});

// ------------------------------------------------------------------------------------------------ 3. VITE_GROOVIST_TEST
await run("3 a different VITE_GROOVIST_TEST value rebuilds", async () => {
  const { site } = fixture("charlie");
  const off = await built(site, { VITE_GROOVIST_TEST: undefined });
  const on = await built(site, { VITE_GROOVIST_TEST: "1" });
  const other = await built(site, { VITE_GROOVIST_TEST: "0" });
  const anyVite = await built(site, { VITE_CHECK_BUILD_ONCE: "y" });
  check(on.builds === 1 && on.dir !== off.dir && treeHolds(on.dir, "driver-on"), "3a VITE_GROOVIST_TEST=1 rebuilds (fixture)");
  check(other.builds === 1 && other.dir !== off.dir && other.dir !== on.dir, "3b VITE_GROOVIST_TEST=0 is a third build");
  check(anyVite.builds === 1, "3c any other VITE_* value rebuilds");
  const offAgain = await built(site, { VITE_GROOVIST_TEST: undefined });
  check(offAgain.reused && offAgain.dir === off.dir && !treeHolds(offAgain.dir, "driver-on"), "3d unset again reuses the unset build, which has no driver");

  // The real app: the Live build never holds the driver marker, even after a driver build of the same root.
  const driver = await built(root, { VITE_GROOVIST_TEST: "1", MLS_BUILD_ID: undefined });
  const live = await built(root, { VITE_GROOVIST_TEST: undefined, MLS_BUILD_ID: undefined });
  const liveFiles = readTree(live.dir);
  const marked = [...liveFiles].filter(([, bytes]) => bytes.includes("__groovistTest")).map(([name]) => name);
  const driverChunk = [...liveFiles.keys()].filter((name) => /test-driver/i.test(name));
  check(driver.builds === 1 && treeHolds(driver.dir, "__groovistTest"), "3e the app built with VITE_GROOVIST_TEST=1 holds __groovistTest");
  check(live.builds === 1 && live.dir !== driver.dir, "3f the Live app build after a driver build is its own build");
  check(marked.length === 0 && driverChunk.length === 0, `3g the Live app build holds no driver marker (marked: ${marked.join(", ") || "none"}; driver chunks: ${driverChunk.join(", ") || "none"})`);
  const liveAgain = await built(root, { VITE_GROOVIST_TEST: undefined, MLS_BUILD_ID: undefined });
  check(liveAgain.reused && liveAgain.dir === live.dir && !treeHolds(liveAgain.dir, "__groovistTest"), "3h the Live app build is reused, still without the marker");
  const fresh = await built(root, { VITE_GROOVIST_TEST: undefined, MLS_BUILD_ID: undefined, MLS_BUILD_CACHE: "0" });
  check(sameTree(liveFiles, readTree(fresh.dir)), "3i the cached Live app build is byte-identical to a fresh uncached one");
  await fresh.release();
  const named = await built(root, { VITE_GROOVIST_TEST: undefined, MLS_BUILD_ID: "check-build-once" });
  check(named.builds === 1 && treeHolds(named.dir, "check-build-once"), "3j a different MLS_BUILD_ID (read by vite.config.ts) rebuilds");
});

// ------------------------------------------------------------------------------------------------ 4. a copy at another path
await run("4 a fixture copy of the root at another path rebuilds", async () => {
  const { top, site } = fixture("delta");
  const first = await built(site);
  const copyTop = mkdtempSync(join(scratch, "copy-"));
  cpSync(top, copyTop, { recursive: true });
  const copy = await built(join(copyTop, "site"));
  check(copy.builds === 1 && !copy.reused && copy.dir !== first.dir, "4a the same bytes at another path build again");
  check(sameTree(readTree(first.dir), readTree(copy.dir)), "4b and give the same output");
  const back = await built(site);
  check(back.reused && back.dir === first.dir, "4c the first path still reuses its own build");
  const cwd = process.cwd();
  process.chdir(scratch);
  try {
    const elsewhere = await built(site);
    check(elsewhere.builds === 1, "4d the same root built from another working folder rebuilds (vite.config.ts reads data/ from the working folder)");
  } finally {
    process.chdir(cwd);
  }
});

// ------------------------------------------------------------------------------------------------ 5. the off switch
await run("5 MLS_BUILD_CACHE=0 always rebuilds", async () => {
  const { site } = fixture("echo");
  const cached = await built(site);
  const before = entries().length;
  const first = await built(site, { MLS_BUILD_CACHE: "0" });
  const second = await built(site, { MLS_BUILD_CACHE: "0" });
  check(first.builds === 1 && second.builds === 1 && !first.reused && !second.reused, "5a two calls with the switch off are two builds");
  check(first.dir !== second.dir && first.dir !== cached.dir && !resolve(first.dir).startsWith(resolve(cacheDir) + sep), "5b each gets its own folder outside the cache");
  check(entries().length === before, "5c the switch off writes nothing into the cache");
  check(sameTree(readTree(first.dir), readTree(cached.dir)), "5d and builds the same bytes");
  await first.release();
  await second.release();
  check(!existsSync(first.dir) && !existsSync(second.dir), "5e release removes an uncached build");
  await cached.release();
  check(existsSync(cached.dir), "5f release leaves a cached build for the next caller");
  const on = await built(site, { MLS_BUILD_CACHE: "1" });
  check(on.reused, "5g any other value keeps the cache on");
});

// ------------------------------------------------------------------------------------------------ 6. half-written folders
await run("6 a half-written cache folder is never served", async () => {
  const c = cache!;
  const half = (dir: string) => existsSync(join(dir, "index.html")) && readFileSync(join(dir, "index.html"), "utf8").includes("HALF");
  const plant = (key: string, done: string | null) => {
    const entry = join(cacheDir, key);
    mkdirSync(join(entry, "site"), { recursive: true });
    writeFileSync(join(entry, "site", "index.html"), "HALF");
    if (done !== null) writeFileSync(join(entry, "done.json"), done);
  };

  const a = fixture("foxtrot");
  plant(c.keyFor(a.site), null);
  const fromNoMark = await built(a.site);
  check(fromNoMark.builds === 1 && !half(fromNoMark.dir) && treeHolds(fromNoMark.dir, "foxtrot"), "6a a key folder with no done mark is rebuilt, not served");

  const b = fixture("golf");
  plant(c.keyFor(b.site), "{ not json");
  const fromBadMark = await built(b.site);
  check(fromBadMark.builds === 1 && !half(fromBadMark.dir), "6b a key folder with a broken done mark is rebuilt");

  const d = fixture("hotel");
  const whole = await built(d.site);
  const asset = [...readTree(whole.dir).keys()].find((name) => name.endsWith(".js"))!;
  writeFileSync(join(whole.dir, asset), readFileSync(join(whole.dir, asset)).subarray(0, 10));
  const fromTruncated = await built(d.site);
  check(fromTruncated.builds === 1 && treeHolds(fromTruncated.dir, "hotel"), "6c a finished folder with a truncated output file is rebuilt");
  rmSync(join(fromTruncated.dir, "note.txt"));
  const fromMissing = await built(d.site);
  check(fromMissing.builds === 1 && existsSync(join(fromMissing.dir, "note.txt")), "6d a finished folder with an output file deleted is rebuilt");
  writeFileSync(join(fromMissing.dir, "extra.js"), "planted");
  const fromExtra = await built(d.site);
  check(fromExtra.builds === 1 && !existsSync(join(fromExtra.dir, "extra.js")), "6e a finished folder with a file added is rebuilt");

  const e = fixture("india");
  const key = c.keyFor(e.site);
  mkdirSync(join(cacheDir, `.partial-${key}-1-stale`, "site"), { recursive: true });
  writeFileSync(join(cacheDir, `.partial-${key}-1-stale`, "site", "index.html"), "HALF");
  const fromPartial = await built(e.site);
  check(fromPartial.builds === 1 && !half(fromPartial.dir) && !fromPartial.dir.includes(".partial-"), "6f a leftover .partial folder for the key is never served");

  const f = fixture("juliet");
  writeFileSync(join(f.site, "src", "main.ts"), "const broken = ;\n");
  let threw = false;
  try {
    await built(f.site);
  } catch {
    threw = true;
  }
  const brokenKey = c.keyFor(f.site);
  check(threw && !existsSync(join(cacheDir, brokenKey)), "6g a build that fails publishes no key folder");
  check(!entries().some((name) => name.startsWith(`.partial-${brokenKey}`)), "6h and leaves no .partial folder behind");
  writeFileSync(join(f.site, "src", "main.ts"), `document.title = "juliet";\n`);
  const fixed = await built(f.site);
  check(fixed.builds === 1 && treeHolds(fixed.dir, "juliet"), "6i the fixed source then builds and serves");

  const g = fixture("kilo");
  const [left, right] = await Promise.all([built(g.site), built(g.site)]);
  const finals = entries().filter((name) => name === c.keyFor(g.site));
  check(sameTree(readTree(left.dir), readTree(right.dir)) && treeHolds(left.dir, "kilo"), "6j two callers racing on one key both get a whole build");
  check(finals.length === 1 && !entries().some((name) => name.startsWith(`.partial-${c.keyFor(g.site)}`)), "6k one key folder is left and no .partial folder");

  // Another process reads the cache while this one builds: the key folder must never exist without its done mark.
  const h = fixture("papa");
  const watchKey = join(cacheDir, c.keyFor(h.site));
  let finished = false;
  let looks = 0;
  let sawHalf = false;
  const pending = built(h.site).finally(() => {
    finished = true;
  });
  while (!finished) {
    looks += 1;
    if (existsSync(watchKey) && !existsSync(join(watchKey, "done.json"))) sawHalf = true;
    await new Promise((done) => setImmediate(done));
  }
  const watched = await pending;
  check(!sawHalf && looks > 10 && watched.builds === 1, `6l while a build runs, the key folder never exists without its done mark (${looks} looks)`);
});

// ------------------------------------------------------------------------------------------------ 7. clean-up of dead entries
await run("7 a cache entry whose root is gone is cleared by the next build", async () => {
  const c = cache!;
  const gone = fixture("lima");
  const goneKey = c.keyFor(gone.site);
  await built(gone.site);
  rmSync(gone.top, { recursive: true, force: true });
  const keep = fixture("mike");
  const kept = await built(keep.site);
  await built(fixture("november").site);
  check(!existsSync(join(cacheDir, goneKey)), "7a the entry for a deleted root is removed");
  check(existsSync(kept.dir), "7b an entry whose root still exists is kept");
});

// ------------------------------------------------------------------------------------------------ 8. openSite uses the cache
await run("8 openSite builds once for the same root and env", async () => {
  const c = cache!;
  const { site } = fixture("oscar");
  const read = async (s: Awaited<ReturnType<Chrome["openSite"]>>) => {
    await s.send("Page.navigate", { url: `${s.origin}/` });
    for (let i = 0; i < 100; i += 1) {
      const text = await s.evaluate<string>(`document.getElementById("out")?.textContent ?? ""`).catch(() => "");
      if (text) return text;
      await new Promise((done) => setTimeout(done, 100));
    }
    return "";
  };
  const before = c.buildCounts.built;
  const one = await withEnv({ MLS_BUILD_CACHE: undefined, VITE_GROOVIST_TEST: undefined }, () => chrome!.openSite(site, "check-build-once-a"));
  const two = await withEnv({ MLS_BUILD_CACHE: undefined, VITE_GROOVIST_TEST: undefined }, () => chrome!.openSite(site, "check-build-once-b"));
  try {
    check(c.buildCounts.built - before === 1, `8a two openSite calls ran one build (counted ${c.buildCounts.built - before})`);
    check((await read(one)) === "oscar shared-one driver-off" && (await read(two)) === "oscar shared-one driver-off", "8b both pages run the built app");
  } finally {
    await one.close();
    await two.close();
  }
  const three = await withEnv({ MLS_BUILD_CACHE: undefined, VITE_GROOVIST_TEST: undefined }, () => chrome!.openSite(site, "check-build-once-c"));
  try {
    check(c.buildCounts.built - before === 1 && (await read(three)) === "oscar shared-one driver-off", "8c closing a site keeps the cached build for the next openSite");
  } finally {
    await three.close();
  }
  const off = c.buildCounts.built;
  const four = await withEnv({ MLS_BUILD_CACHE: "0", VITE_GROOVIST_TEST: undefined }, () => chrome!.openSite(site, "check-build-once-d"));
  const five = await withEnv({ MLS_BUILD_CACHE: "0", VITE_GROOVIST_TEST: undefined }, () => chrome!.openSite(site, "check-build-once-e"));
  try {
    check(c.buildCounts.built - off === 2, `8d with MLS_BUILD_CACHE=0 two openSite calls ran two builds (counted ${c.buildCounts.built - off})`);
    check((await read(five)) === "oscar shared-one driver-off", "8e and the page still runs");
  } finally {
    await four.close();
    await five.close();
  }
});

// ------------------------------------------------------------------------------------------------ 9. the key, fuzzed
await run("9 seeded key fuzz", async () => {
  const c = cache!;
  const SEEDS = Number(process.env.BUILD_ONCE_SEEDS ?? 600);
  const first = Number(process.env.BUILD_ONCE_SEED ?? 1);
  type Inputs = Parameters<Cache["keyOf"]>[0];
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const failed: string[] = [];
  for (let seed = first; seed < first + SEEDS; seed += 1) {
    const r = rng(seed);
    const int = (n: number) => Math.floor(r() * n);
    const word = (n = 1 + int(6)) => Array.from({ length: n }, () => "ab/._-é0Z"[int(9)]).join("");
    const bytes = () => Buffer.from(Array.from({ length: int(6) }, () => int(256)));
    const env: Record<string, string> = {};
    for (let i = int(4); i > 0; i -= 1) env[`VITE_${word()}`] = word(int(4));
    const files: Inputs["files"] = [];
    const used = new Set<string>();
    for (let i = 1 + int(6); i > 0; i -= 1) {
      const path = `${["src", "public", "data", ""][int(4)]}/${word()}`.replace(/^\//, "");
      if (used.has(path)) continue;
      used.add(path);
      files.push({ path, bytes: int(5) === 0 ? null : bytes() });
    }
    const base: Inputs = { root: `/r/${word()}`, cwd: `/c/${word()}`, env, files };
    const clone = (x: Inputs): Inputs => ({ ...x, env: { ...x.env }, files: x.files.map((f) => ({ path: f.path, bytes: f.bytes && Buffer.from(f.bytes) })) });
    const key = c.keyOf(base);
    const same = clone(base);
    same.files.reverse();
    same.env = Object.fromEntries(Object.entries(same.env).reverse());
    if (c.keyOf(same) !== key) failed.push(`seed ${seed}: equal inputs (reordered) gave a new key`);

    const changes: [string, (x: Inputs) => boolean][] = [
      ["root", (x) => ((x.root += "x"), true)],
      ["cwd", (x) => ((x.cwd = `${x.cwd}/`), true)],
      ["env value", (x) => { const k = Object.keys(x.env)[0]; if (!k) return false; x.env[k] += "!"; return true; }],
      ["env added", (x) => ((x.env[`VITE_${word()}_NEW`] = ""), true)],
      ["env removed", (x) => { const k = Object.keys(x.env)[0]; if (!k) return false; delete x.env[k]; return true; }],
      ["env renamed", (x) => { const k = Object.keys(x.env)[0]; if (!k) return false; x.env[`${k}2`] = x.env[k]; delete x.env[k]; return true; }],
      ["env value moved into name", (x) => { const k = Object.keys(x.env).find((n) => x.env[n] !== ""); if (!k) return false; const v = x.env[k]; delete x.env[k]; x.env[k + v[0]] = v.slice(1); return true; }],
      ["file byte", (x) => { const f = x.files.find((g) => g.bytes && g.bytes.length); if (!f) return false; f.bytes![int(f.bytes!.length)] ^= 1 + int(255); return true; }],
      ["file added", (x) => ((x.files.push({ path: `src/${word()}-new`, bytes: bytes() }), true))],
      ["file removed", (x) => (x.files.length ? (x.files.splice(int(x.files.length), 1), true) : false)],
      ["file renamed", (x) => (x.files.length ? ((x.files[int(x.files.length)].path += "2"), true) : false)],
      ["absent file now empty", (x) => { const f = x.files.find((g) => g.bytes === null); if (!f) return false; f.bytes = Buffer.alloc(0); return true; }],
      ["empty file now absent", (x) => { const f = x.files.find((g) => g.bytes !== null && g.bytes.length === 0); if (!f) return false; f.bytes = null; return true; }],
      ["byte moved to the next file", (x) => {
        const sorted = [...x.files].sort((p, q) => (p.path < q.path ? -1 : 1));
        const i = sorted.findIndex((f, n) => f.bytes && f.bytes.length && sorted[n + 1]?.bytes);
        if (i < 0) return false;
        const a = sorted[i], b = sorted[i + 1];
        b.bytes = Buffer.concat([a.bytes!.subarray(-1), b.bytes!]);
        a.bytes = a.bytes!.subarray(0, -1);
        return true;
      }],
      ["file contents swapped", (x) => {
        const [a, b] = x.files.filter((f) => f.bytes);
        if (!a || !b || a.bytes!.equals(b.bytes!)) return false;
        [a.bytes, b.bytes] = [b.bytes, a.bytes];
        return true;
      }],
      ["root and cwd swapped", (x) => ([x.root, x.cwd] = [x.cwd, x.root], true)],
    ];
    for (const [what, change] of changes) {
      const next = clone(base);
      if (change(next) && c.keyOf(next) === key) failed.push(`seed ${seed}: "${what}" kept the key`);
    }
  }
  check(failed.length === 0, `9a ${SEEDS} seeds from ${first}: equal inputs give equal keys and each of 16 changes gives a new key${failed.length ? `\n     ${failed.slice(0, 10).join("\n     ")}` : ""}`);
  const env = c.keyEnv({ VITE_A: "1", MLS_BUILD_ID: "x", NODE_ENV: "production", PATH: "/bin", HOME: "/h", MLS_BUILD_CACHE: "0", vite_lower: "y" });
  check(JSON.stringify(Object.keys(env).sort()) === JSON.stringify(["MLS_BUILD_ID", "NODE_ENV", "VITE_A"]), `9b the key reads VITE_*, MLS_BUILD_ID and NODE_ENV only (read ${Object.keys(env).sort().join(", ")})`);
  check(c.keyOf({ root: "/a", cwd: "/a", env: {}, files: [] }) === c.keyOf({ root: "/a", cwd: "/a", env: {}, files: [] }) && /^[0-9a-f]{64}$/.test(c.keyOf({ root: "/a", cwd: "/a", env: {}, files: [] })), "9c the key is a stable SHA-256 hex digest");
  const inputs = c.keyInputs(root);
  const names = new Set(inputs.files.map((f) => f.path));
  const wanted = ["index.html", "vite.config.ts", "package-lock.json", "scripts/build-privacy.ts", "src/main.tsx", "data/starter-songs.json"];
  check(resolve(inputs.root) === resolve(root) && wanted.every((name) => names.has(name)) && [...names].some((name) => name.startsWith("public/")), `9d the app's key covers ${wanted.join(", ")} and public/`);
});

// ------------------------------------------------------------------------------------------------ 10. edited during a build
await run("10 a source edit during a build is served once and never published", async () => {
  const c = cache!;
  const { site } = fixture("romeo");
  writeFileSync(
    join(site, "vite.config.mjs"),
    `import { readFileSync, writeFileSync } from "node:fs";\nimport { join } from "node:path";\nlet root = "";\n` +
      `export default { plugins: [{ name: "edit-during-build", configResolved(config) { root = config.root; }, buildStart() {\n` +
      `  const main = join(root, "src", "main.ts");\n  const text = readFileSync(main, "utf8");\n  if (!text.includes("// edited")) writeFileSync(main, text + "// edited\\n");\n} }] };\n`,
  );
  const before = c.keyFor(site);
  const first = await built(site);
  const after = c.keyFor(site);
  check(before !== after && first.builds === 1 && !first.reused && first.key === null && treeHolds(first.dir, "romeo"), "10a the build that saw its source change serves its output, unkeyed");
  check(!existsSync(join(cacheDir, before)) && !existsSync(join(cacheDir, after)), "10b no key folder exists for the key before the edit or after it");
  await first.release();
  check(!existsSync(first.dir) && !entries().some((name) => name.startsWith(`.partial-${before}`)), "10c release removes the private copy");
  const second = await built(site);
  check(second.builds === 1 && second.key === after && second.dir === join(cacheDir, after, "site"), "10d the next call rebuilds the edited source and publishes it");
  const third = await built(site);
  check(third.builds === 0 && third.reused && third.dir === second.dir, "10e and the call after that reuses it");
});

// ------------------------------------------------------------------------------------------------ 11. a stuck broken folder
await run("11 a broken key folder that cannot be moved aside is never served", async () => {
  const c = cache!;
  const { site } = fixture("sierra");
  const key = c.keyFor(site);
  const entry = join(cacheDir, key);
  mkdirSync(join(entry, "site"), { recursive: true });
  writeFileSync(join(entry, "site", "index.html"), "HALF");
  const fs = createRequire(import.meta.url)("node:fs") as typeof import("node:fs");
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (resolve(String(from)) === resolve(entry)) throw Object.assign(new Error(`EPERM: held open, rename '${from}'`), { code: "EPERM" });
    return rename(from, to);
  };
  syncBuiltinESMExports();
  let stuck: Awaited<ReturnType<typeof built>>;
  try {
    stuck = await built(site);
  } finally {
    fs.renameSync = rename;
    syncBuiltinESMExports();
  }
  check(stuck.builds === 1 && !stuck.reused && stuck.key === null && treeHolds(stuck.dir, "sierra") && !treeHolds(stuck.dir, "HALF"), "11a the caller serves its own whole build, unkeyed");
  check(!resolve(stuck.dir).startsWith(resolve(entry) + sep) && readFileSync(join(entry, "site", "index.html"), "utf8") === "HALF", "11b the broken key folder is left as it was and not served");
  await stuck.release();
  check(!existsSync(stuck.dir) && !entries().some((name) => name.startsWith(`.partial-${key}`)), "11c release removes the private copy");
  const freed = await built(site);
  check(freed.builds === 1 && freed.key === key && freed.dir === join(entry, "site") && treeHolds(freed.dir, "sierra"), "11d once it can be moved, the next call replaces it");
});

// ------------------------------------------------------------------------------------------------ 12. a new file beside an input
await run("12 a new file beside an outside input that changes module resolution rebuilds", async () => {
  const { top, site } = fixture("tango");
  writeFileSync(join(site, "src", "main.ts"), readFileSync(join(site, "src", "main.ts"), "utf8").replace(`"../../shared/word.ts"`, `"../../shared/word"`));
  const first = await built(site);
  check(first.builds === 1 && treeHolds(first.dir, "shared-one"), "12a an extensionless import resolves to shared/word.ts");
  writeFileSync(join(top, "shared", "word.mjs"), `export const shared = "shared-mjs";\n`);
  const fresh = await built(site, { MLS_BUILD_CACHE: "0" });
  const second = await built(site);
  check(treeHolds(fresh.dir, "shared-mjs"), "12b with shared/word.mjs added, a fresh build resolves to it");
  await fresh.release();
  check(second.builds === 1 && treeHolds(second.dir, "shared-mjs") && !treeHolds(second.dir, "shared-one"), "12c the cache rebuilds instead of serving the old resolution");
  const third = await built(site);
  check(third.builds === 0 && third.reused && third.dir === second.dir, "12d and reuses after that");
});

// ------------------------------------------------------------------------------------------------ 13. prune ages
await run("13 a prune clears only what aged out, never what another process may still use", async () => {
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const backdate = (path: string, ms: number) => {
    const then = new Date(Date.now() - ms);
    utimesSync(path, then, then);
  };
  const used = { recent: fixture("uniform"), stale: fixture("victor"), revived: fixture("whiskey") };
  const entry = {
    recent: (await built(used.recent.site)).dir,
    stale: (await built(used.stale.site)).dir,
    revived: (await built(used.revived.site)).dir,
  };
  const doneOf = (site: string) => join(site, "..", "done.json");
  backdate(doneOf(entry.recent), 47 * HOUR);
  backdate(doneOf(entry.stale), 49 * HOUR);
  backdate(doneOf(entry.revived), 72 * HOUR);
  const revived = await built(used.revived.site);
  check(revived.reused && revived.builds === 0, "13a an entry unused for 3 days is still served when asked before a prune");

  // Planted after every build above, since each publish prunes.
  const plant = (name: string, ms: number) => {
    const dir = join(cacheDir, name);
    mkdirSync(join(dir, "site"), { recursive: true });
    writeFileSync(join(dir, "site", "index.html"), "PLANTED");
    backdate(join(dir, "site"), ms);
    backdate(dir, ms);
    return name;
  };
  const kept = [
    plant(".partial-other-process-now", 0),
    plant(".partial-other-process-50m", 50 * MIN),
    plant(".trash-other-process-50m", 50 * MIN),
    plant("a".repeat(64), 0),
    plant("b".repeat(64), 50 * MIN),
  ];
  const cleared = [plant(".partial-other-process-70m", 70 * MIN), plant(".trash-other-process-70m", 70 * MIN), plant("c".repeat(64), 70 * MIN)];
  const trigger = await built(fixture("yankee").site);
  check(trigger.builds === 1 && trigger.key !== null, "13b a new key builds and publishes, which runs a prune");
  const left = new Set(entries());
  check(kept.slice(0, 2).every((name) => left.has(name)), "13c a .partial folder up to 50 min old survives (another process may still be building it)");
  check(left.has(kept[2]), "13d a .trash folder 50 min old survives");
  check(kept.slice(3).every((name) => left.has(name)), "13e a key folder with no done mark up to 50 min old survives");
  check(!left.has(cleared[0]) && !left.has(cleared[1]), "13f .partial and .trash folders 70 min old are removed");
  check(!left.has(cleared[2]), "13g a key folder with no done mark 70 min old is removed");
  check(existsSync(entry.recent), "13h an entry last used 47 h ago is kept");
  check(!existsSync(entry.stale), "13i an entry last used 49 h ago is removed");
  check(existsSync(entry.revived), "13j serving an entry resets its clock, so one revived after 3 days is kept");
  const recentAgain = await built(used.recent.site);
  check(recentAgain.reused && recentAgain.builds === 0 && recentAgain.dir === entry.recent, "13k the kept entry is still served without a build");
  const staleAgain = await built(used.stale.site);
  check(staleAgain.builds === 1 && treeHolds(staleAgain.dir, "victor"), "13l the removed entry builds again");
});

// ------------------------------------------------------------------------------------------------ 14. an unreadable key
await run("14 a root whose key cannot be read builds uncached", async () => {
  const { site } = fixture("zulu");
  symlinkSync(join(scratch, "no-such-folder"), join(site, "src", "dangling"), "junction");
  let reason = "";
  try {
    cache!.keyFor(site);
  } catch (error) {
    reason = (error as NodeJS.ErrnoException).code ?? "threw";
  }
  check(reason !== "", `14a a dangling link in src/ makes the key unreadable (${reason || "keyFor returned"})`);
  const before = JSON.stringify(entries().sort());
  const first = await built(site);
  const second = await built(site);
  check(
    first.builds === 1 && !first.reused && first.key === null && treeHolds(first.dir, "zulu") && !resolve(first.dir).startsWith(resolve(cacheDir) + sep),
    "14b the call builds once and serves its own whole build outside the cache, unkeyed",
  );
  check(second.builds === 1 && second.dir !== first.dir, "14c a second call builds again, since nothing was keyed");
  check(JSON.stringify(entries().sort()) === before, "14d nothing is written into the cache");
  await first.release();
  await second.release();
  check(!existsSync(first.dir) && !existsSync(second.dir), "14e release removes both private builds");
});

rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
console.log(`check:build-once ${failures === 0 ? "passed" : `FAILED (${failures})`} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failures === 0 ? 0 : 1);
