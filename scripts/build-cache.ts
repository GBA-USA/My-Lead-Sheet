// One vite build per distinct app build. openSite (scripts/chrome.ts) asks builtSite for a folder to serve. The first
// caller for a key builds into a private .partial folder, writes done.json last, then renames the folder to the key, so a
// key folder only ever appears whole. Later callers re-check done.json (key, the bytes of every file the build read from
// outside the keyed folders, the names in each folder holding one, and the bytes of every output file) and serve it with
// no build. MLS_BUILD_CACHE=0 turns the cache off: every call builds into its own temp folder, as before.
// check:build-once proves each rule.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { build, type Plugin } from "vite";

export const CACHE_SWITCH = "MLS_BUILD_CACHE";
const FORMAT = "mls-build-cache/2";
/** Folders under the root whose every byte goes into the key. */
const KEY_TREES = ["src", "public", "data"];
/** Single files under the root that go into the key; a missing one counts too, so adding it changes the key. */
const KEY_FILES = [
  "index.html",
  ...["ts", "mts", "cts", "js", "mjs", "cjs"].map((ext) => `vite.config.${ext}`),
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "scripts/build-privacy.ts",
  ...[".env", ".env.local", ".env.production", ".env.production.local"],
];
/** vite.config.ts reads data/library.json from the working folder, so when that is not the root its data/ is keyed too. */
const CWD_TREES = ["data"];
const UNUSED_MS = 2 * 24 * 3600_000;
const ABANDONED_MS = 3600_000;

export interface KeyInputs {
  root: string;
  cwd: string;
  env: Record<string, string>;
  files: { path: string; bytes: Uint8Array | null }[];
}

export interface Built {
  /** The folder to serve. */
  dir: string;
  /** The cache key, or null when the cache is off. */
  key: string | null;
  reused: boolean;
  /** Removes the folder if it is this caller's own (cache off, or a build that could not be published); a cached folder stays. */
  release(): Promise<void>;
}

/** Real builds and reuses in this process, for check:build-once. */
export const buildCounts = { built: 0, reused: 0 };

export const cacheDir = () => join(tmpdir(), "mls-build-cache");
const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const slashed = (path: string) => path.split(sep).join("/");

/** The env values a build can see: every VITE_* (Vite's client env), MLS_BUILD_ID (vite.config.ts) and NODE_ENV (Vite's mode). */
export function keyEnv(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined && (entry[0].startsWith("VITE_") || entry[0] === "MLS_BUILD_ID" || entry[0] === "NODE_ENV")),
  );
}

/** SHA-256 over the inputs, independent of the order files and env values are listed in. */
export function keyOf(inputs: KeyInputs): string {
  const env = Object.keys(inputs.env)
    .sort()
    .map((name) => [name, inputs.env[name]]);
  const files = [...inputs.files]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    .map((file) => [file.path, file.bytes === null ? null : sha(file.bytes)]);
  return sha(JSON.stringify([FORMAT, inputs.root, inputs.cwd, env, files]));
}

function treeFiles(dir: string): string[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return (readdirSync(dir, { recursive: true }) as string[]).filter((name) => statSync(join(dir, name)).isFile()).map(slashed);
}

/** Reads what the key is made of for this root, from the disk and process.env. */
export function keyInputs(root: string, env: Record<string, string | undefined> = process.env, cwd = process.cwd()): KeyInputs {
  const at = resolve(root);
  const here = resolve(cwd);
  const files: KeyInputs["files"] = [];
  const addTrees = (base: string, trees: string[], prefix: string) => {
    for (const tree of trees) for (const name of treeFiles(join(base, tree))) files.push({ path: `${prefix}${tree}/${name}`, bytes: readFileSync(join(base, tree, name)) });
  };
  addTrees(at, KEY_TREES, "");
  if (here !== at) addTrees(here, CWD_TREES, "@cwd/");
  for (const name of KEY_FILES) {
    const path = join(at, name);
    files.push({ path: name, bytes: existsSync(path) && statSync(path).isFile() ? readFileSync(path) : null });
  }
  const picked = keyEnv(env);
  // vite build sets NODE_ENV to "production" when it is unset or empty, so unset and "production" are the same build.
  picked.NODE_ENV = picked.NODE_ENV || "production";
  return { root: at, cwd: here, env: picked, files };
}

export const keyFor = (root: string) => keyOf(keyInputs(root));

/** sha256 of every file under a folder, by relative path. */
function treeSums(dir: string): Record<string, string> {
  return Object.fromEntries(treeFiles(dir).map((name) => [name, sha(readFileSync(join(dir, name)))]));
}

const listing = (dir: string) => sha(readdirSync(dir).sort().join("/"));

const sameSums = (a: Record<string, string>, b: Record<string, string>) => {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => b[name] === a[name]);
};

interface Done {
  format: string;
  key: string;
  root: string;
  /** Files the build read that the key does not cover (modules outside the root, node_modules), by absolute path. */
  inputs: Record<string, string>;
  /** The sorted names in each folder that holds an input above, so a new file that resolves first (word.mjs beside word.ts) misses. */
  dirs: Record<string, string>;
  output: Record<string, string>;
}

/** A key folder is served only when done.json names this key and every input and output file still has its recorded bytes. */
function readDone(entry: string, key: string): Done | null {
  try {
    const done = JSON.parse(readFileSync(join(entry, "done.json"), "utf8")) as Done;
    if (done.format !== FORMAT || done.key !== key || typeof done.inputs !== "object" || typeof done.dirs !== "object" || typeof done.output !== "object") return null;
    for (const [path, sum] of Object.entries(done.inputs)) if (sha(readFileSync(path)) !== sum) return null;
    for (const [dir, sum] of Object.entries(done.dirs)) if (listing(dir) !== sum) return null;
    return sameSums(treeSums(join(entry, "site")), done.output) ? done : null;
  } catch {
    return null;
  }
}

/** Is this absolute file already covered by the key of this root? */
function keyed(file: string, root: string, cwd: string): boolean {
  const under = (base: string, trees: string[]) => trees.some((tree) => file.startsWith(join(base, tree) + sep));
  return under(root, KEY_TREES) || (cwd !== root && under(cwd, CWD_TREES)) || KEY_FILES.some((name) => file === join(root, name));
}

/** Runs one vite build and returns every real file it read (modules plus watch files such as CSS @imports). */
async function runBuild(root: string, outDir: string): Promise<string[]> {
  buildCounts.built += 1;
  let watched: string[] = [];
  const listen: Plugin = {
    name: "mls-build-cache-inputs",
    generateBundle() {
      watched = this.getWatchFiles();
    },
  };
  const result = await build({ root, logLevel: "silent", build: { outDir, emptyOutDir: true }, plugins: [listen] });
  const ids = new Set(watched);
  for (const output of [result].flat()) {
    if (!output || !("output" in output)) continue;
    for (const item of output.output) if (item.type === "chunk") for (const id of item.moduleIds) ids.add(id);
  }
  const files = new Set<string>();
  for (const id of ids) {
    if (id.startsWith("\0")) continue;
    const path = resolve(id.replace(/[?#].*$/, ""));
    if (isAbsolute(path) && existsSync(path) && statSync(path).isFile()) files.add(path);
  }
  return [...files].sort();
}

/**
 * Removes a temp folder. Edge on Windows keeps helper processes holding its profile after the browser exits (EPERM);
 * a temp folder left behind must not turn a check whose cases all passed red. The TEMP sweep clears what is left.
 */
export async function removeDir(dir: string): Promise<void> {
  let last: NodeJS.ErrnoException | null = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 2 });
      return;
    } catch (error) {
      last = error as NodeJS.ErrnoException;
      const code = last.code;
      if (code !== "EPERM" && code !== "EBUSY" && code !== "ENOTEMPTY") throw error;
      await new Promise((done) => setTimeout(done, 50 * (attempt + 1)));
    }
  }
  console.error(`WARN leftover temp folder ${dir}: ${last?.code}`);
}

const forget = (dir: string) => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Another process may hold it open; the next prune tries again.
  }
};

/** Clears abandoned .partial/.trash folders, key folders with no done mark, and entries unused for days or whose root is gone. */
function prune(base: string) {
  const now = Date.now();
  for (const name of readdirSync(base)) {
    const entry = join(base, name);
    try {
      const age = now - statSync(entry).mtimeMs;
      if (name.startsWith(".")) {
        if (age > ABANDONED_MS) forget(entry);
        continue;
      }
      const donePath = join(entry, "done.json");
      if (!existsSync(donePath)) {
        if (age > ABANDONED_MS) forget(entry);
        continue;
      }
      const done = JSON.parse(readFileSync(donePath, "utf8")) as Partial<Done>;
      if (now - statSync(donePath).mtimeMs > UNUSED_MS || typeof done.root !== "string" || !existsSync(done.root)) forget(entry);
    } catch {
      // A folder another process is writing or removing; leave it.
    }
  }
}

const own = (dir: string, owner: string, key: string | null, reused: boolean): Built => ({ dir, key, reused, release: () => removeDir(owner) });
const shared = (entry: string, key: string, reused: boolean): Built => ({ dir: join(entry, "site"), key, reused, release: async () => {} });

/** Builds `root` once per key and returns the folder to serve. Keep `name` for the temp folder name when the cache is off. */
export async function builtSite(root: string, name: string, options: { cacheDir?: string } = {}): Promise<Built> {
  const uncached = async () => {
    const out = mkdtempSync(join(tmpdir(), `${name}-`));
    try {
      await runBuild(root, out);
    } catch (error) {
      forget(out);
      throw error;
    }
    return own(out, out, null, false);
  };
  if (process.env[CACHE_SWITCH] === "0") return uncached();
  let key: string;
  try {
    key = keyFor(root);
  } catch {
    return uncached();
  }
  const base = options.cacheDir ?? cacheDir();
  const entry = join(base, key);
  if (readDone(entry, key)) {
    buildCounts.reused += 1;
    const now = new Date();
    try {
      utimesSync(join(entry, "done.json"), now, now);
    } catch {
      // Only the prune clock; a stale mark is harmless.
    }
    return shared(entry, key, true);
  }

  mkdirSync(base, { recursive: true });
  const partial = join(base, `.partial-${key}-${process.pid}-${randomBytes(4).toString("hex")}`);
  mkdirSync(partial);
  let inputs: string[];
  try {
    inputs = await runBuild(root, join(partial, "site"));
  } catch (error) {
    forget(partial);
    throw error;
  }
  const at = resolve(root);
  const cwd = resolve(process.cwd());
  let after: string | null = null;
  try {
    after = keyFor(root);
  } catch {
    after = null;
  }
  // A source edit during the build: the output belongs to neither key, so serve it once and never publish it.
  if (after !== key) return own(join(partial, "site"), partial, null, false);
  const outside = inputs.filter((file) => !keyed(file, at, cwd));
  const done: Done = {
    format: FORMAT,
    key,
    root: at,
    inputs: Object.fromEntries(outside.map((file) => [file, sha(readFileSync(file))])),
    dirs: Object.fromEntries([...new Set(outside.map((file) => dirname(file)))].map((dir) => [dir, listing(dir)])),
    output: treeSums(join(partial, "site")),
  };
  writeFileSync(join(partial, "done.json"), JSON.stringify(done));

  const published = publish(base, partial, entry, key);
  try {
    prune(base);
  } catch {
    // Housekeeping only.
  }
  if (published) return shared(entry, key, false);
  return own(join(partial, "site"), partial, null, false);
}

/** Renames the finished folder to the key. Returns false if it could not, and the caller then serves its private copy. */
function publish(base: string, partial: string, entry: string, key: string): boolean {
  try {
    renameSync(partial, entry);
    return true;
  } catch {
    // The key folder exists: a racing caller published first, or it is broken (half-written, half-deleted).
  }
  if (readDone(entry, key)) {
    forget(partial);
    return true;
  }
  const trash = join(base, `.trash-${key}-${process.pid}-${randomBytes(4).toString("hex")}`);
  try {
    renameSync(entry, trash);
  } catch {
    return false;
  }
  forget(trash);
  try {
    renameSync(partial, entry);
    return true;
  } catch {
    if (!readDone(entry, key)) return false;
    forget(partial);
    return true;
  }
}
