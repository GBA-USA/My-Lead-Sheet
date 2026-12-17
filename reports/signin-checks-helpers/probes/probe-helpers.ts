// Probe for the helpers with no Chrome: seeded keys match what src/storage.ts writes, the MLS_ACCOUNT_REQUIRED knob, and the seven moved checks.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";

const root = fileURLToPath(new URL("../../..", import.meta.url));
let failed = 0;
const report = (ok: boolean, name: string, detail: string) => {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${detail}`);
};
const attempt = async (name: string, run: () => Promise<void>) => {
  try {
    await run();
  } catch (error) {
    report(false, name, error instanceof Error ? error.message.split("\n")[0] : String(error));
  }
};

await attempt("seeded keys mirror src/storage.ts", async () => {
  const { SEEDED_ID, songDraftKey, personalJs } = await import("../../../scripts/seeded-keys.ts");
  const items = new Map<string, string>();
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
    clear: () => items.clear(),
    key: (index: number) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
  Object.assign(globalThis, { localStorage: storage });
  const built = await bundle({ entryPoints: [join(root, "src", "storage.ts")], bundle: true, write: false, format: "esm", platform: "neutral", loader: { ".json": "json" }, logLevel: "silent" });
  const storageMod = (await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`)) as typeof import("../../../src/storage.ts");

  report(SEEDED_ID === "check-player", "SEEDED_ID", JSON.stringify(SEEDED_ID));
  items.clear();
  storageMod.saveSongDraft(SEEDED_ID, storageMod.localRef(911), { semitones: 2 });
  report(items.has(songDraftKey(911)), "songDraftKey(911) is the key saveSongDraft writes for the seeded owner", JSON.stringify([...items.keys()]));
  items.clear();
  storageMod.saveSongDraft("u_other", storageMod.localRef(701), { semitones: 1 });
  report(items.has(songDraftKey(701, "u_other")), "songDraftKey(701, owner) follows the owner", JSON.stringify([...items.keys()]));
  items.clear();
  storageMod.saveSongDraft(null, storageMod.localRef(701), { semitones: 1 });
  report(items.has(songDraftKey(701, null)), "songDraftKey(701, null) is the signed-out key", JSON.stringify([...items.keys()]));

  items.clear();
  storageMod.savePersonal(SEEDED_ID, { ...storageMod.loadPersonal(SEEDED_ID), chordStyle: "nashville" } as never);
  const read = (expression: string) => new Function("localStorage", `return ${expression}`)(storage) as { chordStyle?: string } | undefined;
  report(read(personalJs())?.chordStyle === "nashville", "personalJs() reads the seeded owner's entry", JSON.stringify(read(personalJs())));
  report(read(personalJs(""))?.chordStyle === undefined, "personalJs(\"\") reads the signed-out entry, not the seeded one", JSON.stringify(read(personalJs(""))));
});

await attempt("knob", async () => {
  const { apiVars } = await import("../../../scripts/api-session.ts");
  report(apiVars({}, { MLS_ACCOUNT_REQUIRED: "1" }).ACCOUNT_REQUIRED === "1", "MLS_ACCOUNT_REQUIRED=1 sets ACCOUNT_REQUIRED", String(apiVars({}, { MLS_ACCOUNT_REQUIRED: "1" }).ACCOUNT_REQUIRED));
  report(apiVars({}, {}).ACCOUNT_REQUIRED === undefined, "no MLS_ACCOUNT_REQUIRED leaves it absent", String(apiVars({}, {}).ACCOUNT_REQUIRED));
  report(!("ACCOUNT_REQUIRED" in apiVars({}, { MLS_ACCOUNT_REQUIRED: "0" })), "MLS_ACCOUNT_REQUIRED=0 leaves it absent", String(apiVars({}, { MLS_ACCOUNT_REQUIRED: "0" }).ACCOUNT_REQUIRED));
  report(apiVars({ ACCOUNT_REQUIRED: "0" }, { MLS_ACCOUNT_REQUIRED: "1" }).ACCOUNT_REQUIRED === "0", "extra wins over the environment", String(apiVars({ ACCOUNT_REQUIRED: "0" }, { MLS_ACCOUNT_REQUIRED: "1" }).ACCOUNT_REQUIRED));
  const source = readFileSync(join(root, "scripts", "api-session.ts"), "utf8");
  const start = source.slice(source.indexOf("export async function startApi"));
  report(/apiVars\(extra\)/.test(start.slice(0, start.indexOf("\n}\n"))), "startApi builds its vars with apiVars(extra)", "");
});

const SEVEN = ["beat-red", "edit-cleanup", "seed-and-labels", "song-start", "text-default", "version-pill", "view-pill"];
for (const name of SEVEN) {
  const source = readFileSync(join(root, "scripts", `check-${name}.ts`), "utf8");
  const calls = source.match(/await returningPhone\(/g)?.length ?? 0;
  report(calls === 1, `check-${name} starts as a returning phone`, `${calls} returningPhone call(s)`);
  const hand = source.split("\n").flatMap((line, index) => (/leadSheetsSongDraft|leadSheetsPersonal|leadSheetsSignedIn/.test(line) ? [index + 1] : []));
  report(hand.length === 0, `check-${name} spells no per-account key by hand`, hand.length ? `lines ${hand.join(", ")}` : "none");
  const bites = source.split("\n").filter((line) => line.includes("BITE-THROWAWAY")).length;
  report(bites === 0, `check-${name} has no BITE-THROWAWAY line`, String(bites));
}

console.log(failed ? `probe-helpers: ${failed} failed` : "probe-helpers: all passed");
process.exit(failed ? 1 : 0);
