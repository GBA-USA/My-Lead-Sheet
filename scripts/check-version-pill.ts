/**
 * Version pill: cases P1 to P19 and guards G1 and G3.
 * Drives the built app in headless Chrome at 360 px and 390 px wide using made-up ChordPro songs.
 * Set VERSION_PILL_SHOTS to a directory path to save light and dark screenshots at 360 px and 390 px.
 */
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { appPage, returningPhone, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { contrastRatio, parseColor } from "./contrast.ts";
import { leaveScreen } from "./nav-shell.ts";
import { songDraftKey } from "./seeded-keys.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.VERSION_PILL_SHOTS;
const js = (value: unknown) => JSON.stringify(value);

type StorageMod = typeof import("../src/storage.ts");
const storageBuilt = await bundle({
  entryPoints: [join(root, "src", "storage.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  loader: { ".json": "json" },
  logLevel: "silent",
});
const storageMod = (await import(
  `data:text/javascript;base64,${Buffer.from(storageBuilt.outputFiles[0].text).toString("base64")}`
)) as StorageMod;

class Failed extends Error {}
let failures = 0;
let problems: string[] = [];
const expect = (ok: boolean, detail: string) => {
  if (!ok) problems.push(detail);
  return ok;
};

async function test(name: string, run: () => Promise<void> | void) {
  problems = [];
  try {
    await run();
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }
  if (problems.length) failures += 1;
  console.log(problems.length ? `FAIL ${name}: ${problems[0].split("\n")[0]}` : `ok   ${name}`);
}

const makeChart = (title: string, key: string, tempo: number, line1: string, line2: string) => {
  const lines = [
    `{title: ${title}}`,
    "{artist: The Pine Needles}",
    `{key: ${key}}`,
    `{tempo: ${tempo}}`,
    "{time: 4/4}",
    "{duration: 3:10}",
  ];
  for (let i = 1; i <= 8; i += 1) {
    lines.push(`{start_of_verse: label="Verse ${i}"}`, line1, line2, "{end_of_verse}");
  }
  return lines.join("\n");
};

const PORCH = 911;
const OTHER = 912;
const COPY = 913;

const SONGS = [
  {
    id: PORCH,
    chordpro: makeChart("Cedar Porch Blues", "G", 96, "[G]Tin cups on the [C]window sill", "[G]Rain on the [D]platform [G]still"),
  },
  {
    id: OTHER,
    chordpro: makeChart("Copper Kettle Morning", "C", 84, "[C]Steam on the [F]glass at [C]six", "[F]Toast and a [G]crossword [C]fix"),
  },
  {
    id: COPY,
    copy: { id: "copy-dm-913", canSendOn: false, from: { name: "Mike" } },
    chordpro: makeChart("Mike's Borrowed Waltz", "F", 90, "[F]One two [C]three on the [F]floor", "[Bb]Shoes by the [C]kitchen [F]door"),
  },
];

const LIBRARY = {
  songs: SONGS,
  setlists: [],
  seedPrints: { songs: {}, setlists: {} },
  lastSongId: COPY,
};

const titleOf = (id: number) => storageMod.songFromStored(SONGS.find((each) => each.id === id) as Parameters<StorageMod["songFromStored"]>[0]).title;
const PORCH_TITLE = titleOf(PORCH);

const VERSIONS_KEY = (id: number) => `leadSheetsScrollVersions.${id}`;
const DRAFT_KEY = (id: number) => songDraftKey(id);
const ASK = "Save this as your version?";

const marks = (...at: [number, number][]) => at.map(([time, progress]) => ({ at: time, progress }));
const EVEN_PACE = { bpm: 100.5, marks: marks([0, 0], [240, 1]) };
const TIMED_V1 = {
  name: "V1",
  bpm: 96,
  marks: marks([0, 0], [60, 0.4], [190, 1]),
  semitones: 1,
  metronomeBpm: 96,
  scrollPercent: 100,
  notation: "notes",
};
const GIG_TAKE = {
  name: "Gig take",
  semitones: 2,
  metronomeBpm: 108,
  scrollPercent: 110,
  notation: "notes",
  ...EVEN_PACE,
};
const MY_VERSION = {
  name: "My version",
  semitones: 3,
  metronomeBpm: 120,
  scrollPercent: 120,
  notation: "nashville",
  ...EVEN_PACE,
};
const COPY_V1 = {
  name: "V1",
  bpm: 90,
  marks: marks([0, 0], [50, 0.35], [190, 1]),
  semitones: 2,
  metronomeBpm: 90,
  scrollPercent: 100,
  notation: "notes",
};
const COPY_V2 = {
  name: "Sunday live",
  bpm: 96,
  marks: marks([0, 0], [45, 0.3], [185, 1]),
  semitones: 4,
  metronomeBpm: 96,
  scrollPercent: 110,
  notation: "notes",
};
const COPY_V3 = {
  name: "Acoustic",
  bpm: 86,
  marks: marks([0, 0], [60, 0.4], [195, 1]),
  semitones: 0,
  metronomeBpm: 86,
  scrollPercent: 95,
  notation: "notes",
};
const LONG_NAME_60 = "Sunday evening full-band rehearsal take at the downtown hall";

const HEADER = `document.querySelector(".shell-header")`;
const LINE = `document.querySelector(".shell-header .song-line")`;
const CONTROLS = `document.querySelector(".controls")`;
const QUESTION = `[...document.querySelectorAll("[role=dialog]")].find((d) => d.querySelector("h2")?.textContent.trim() === ${js(ASK)})`;
const PILL_GROUP = `${LINE}?.querySelector("[role=radiogroup]")`;
const MORE_BTN = `${LINE}?.querySelector("button[aria-haspopup=menu]")`;

// ------------------------------------------------------------------ P16 My version is found again after the backup merge renames it
// The real hook rule (`findVersion`) against the real backup merge (`combineVersions`, exposed to this bundle only).
type Stored = { name: string; semitones: number; scrollPercent: number };
const built = async (file: string, expose?: string) =>
  import(
    `data:text/javascript;base64,${Buffer.from(
      (
        await bundle({
          entryPoints: [join(root, "src", file)],
          bundle: true,
          write: false,
          format: "esm",
          platform: "node",
          loader: { ".json": "json" },
          logLevel: "silent",
          plugins: expose
            ? [{ name: "expose", setup: (b) => b.onLoad({ filter: new RegExp(`[\\\\/]src[\\\\/]${file.replace(".", "\\.")}$`) }, (args) => ({ contents: `${readFileSync(args.path, "utf8")}\nexport { ${expose} };\n`, loader: "ts" })) }]
            : [],
        })
      ).outputFiles[0].text,
    ).toString("base64")}`
  );
const { findVersion } = (await built("song-version.ts")) as { findVersion: (versions: Stored[], wanted: Stored | null) => number };
const { combineVersions } = (await built("backup.ts", "combineVersions")) as { combineVersions: (server: string | null, phone: string | null, label: string) => string | null };

await test("P16 My version is found again after the backup merge renames it", () => {
  const v = (name: string, semitones: number, scrollPercent = 100): Stored => ({ name, semitones, scrollPercent });
  /** What the merge does with phone B's list, and where each of B's versions lands: the test's own model, held to the real merge's bytes. */
  const model = (server: Stored[], phone: Stored[]) => {
    const versions = [...server];
    const at = phone.map((version) => {
      const same = versions.findIndex((item) => js(item) === js(version));
      if (same >= 0) return same;
      let name = version.name;
      for (let n = 2; versions.some((item) => item.name === name); n += 1) name = `${version.name} · Phone${n > 2 ? ` ${n - 1}` : ""}`;
      return versions.push({ ...version, name }) - 1;
    });
    return { versions, at };
  };
  const merge = (server: Stored[], phone: Stored[], serverSelected: number | null) => {
    const raw = combineVersions(js({ versions: server, selected: serverSelected }), js({ versions: phone, selected: null }), "Phone");
    return (JSON.parse(raw ?? "null")?.versions ?? []) as Stored[];
  };

  // The smallest miss the review found: B used Scratch, tapped Original, and synced behind a server whose Scratch differs.
  const phoneB = [v("Scratch", 1), v("My version", 2)];
  const merged = merge([v("Gig take", 3), v("Scratch", 4)], phoneB, null);
  const got = merged[findVersion(merged, phoneB[0])]?.name;
  expect(js(merged.map((each) => each.name)) === js(["Gig take", "Scratch", "Scratch · Phone", "My version"]), `merge gave ${js(merged.map((each) => each.name))}`);
  expect(got === "Scratch · Phone", `My version after the merge renamed B's Scratch is ${js(got)}, want "Scratch · Phone"`);

  // B also holds a same-bytes "Scratch · Phone", which the merge renames a second time ("Scratch · Phone · Phone"): that one is not B's Scratch.
  const twinB = [v("Scratch", 1), v("Scratch · Phone", 1)];
  const twice = merge([v("Scratch", 4), v("Scratch · Phone", 5)], twinB, null);
  const gotTwice = twice[findVersion(twice, twinB[0])]?.name;
  expect(js(twice.map((each) => each.name)) === js(["Scratch", "Scratch · Phone", "Scratch · Phone 2", "Scratch · Phone · Phone"]), `merge gave ${js(twice.map((each) => each.name))}`);
  expect(gotTwice === "Scratch · Phone 2", `My version after the merge renamed B's Scratch beside a renamed twin is ${js(gotTwice)}, want "Scratch · Phone 2"`);

  // Gone is gone: another version's bytes under the renamed name, or the version deleted, is not found, so My version falls back to the newest.
  expect(findVersion([v("Scratch · Phone", 2)], v("Scratch", 1)) === -1, "a renamed name with other bytes was taken for the version used last");
  expect(findVersion([v("Scratch", 2), v("Gig take", 1)], v("Scratch", 1)) === -1, "a version with the same name and other bytes was taken for the version used last");
  expect(findVersion([v("Scratch", 1)], null) === -1, "no version used last still found one");
  expect(findVersion([], v("Scratch", 1)) === -1, "an empty list found a version");

  // Seeded loop: random phone and server lists, B's last-used version anywhere in its list.
  let seed = 0x5eed1e55;
  const rand = (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) % n + n) % n;
  };
  // Names the merge made before, under this phone's label and another's, so the rename runs into them.
  const NAMES = ["Scratch", "My version", "Gig take", "My version · Phone", "Scratch · Phone", "Scratch · iPad", "My version · iPad 2", "My version 2"];
  const list = (count: number) => {
    const names = [...NAMES];
    return Array.from({ length: count }, () => v(names.splice(rand(names.length), 1)[0], rand(3), [100, 110][rand(2)]));
  };
  const RUNS = 5000;
  const body = (version: Stored) => js({ ...version, name: "" });
  let misses = 0;
  let renamed = 0;
  let twins = 0;
  let first = "";
  for (let run = 0; run < RUNS; run += 1) {
    const phone = list(1 + rand(4));
    const server = list(rand(5));
    // Some versions are on both sides already, as after an earlier sync.
    for (const each of phone) if (rand(3) === 0 && !server.some((item) => item.name === each.name)) server.splice(rand(server.length + 1), 0, { ...each });
    const k = rand(phone.length);
    const real = merge(server, phone, server.length ? rand(server.length) : null);
    const { versions, at } = model(server, phone);
    if (js(real) !== js(versions)) {
      expect(false, `run ${run}: the test's merge model disagrees with combineVersions (${js(real)} vs ${js(versions)})`);
      break;
    }
    if (real[at[k]].name !== phone[k].name) renamed += 1;
    const found = findVersion(real, phone[k]);
    if (found === at[k]) continue;
    // The one pick the rule cannot tell apart: another of B's own versions holding the very same bytes under a "<name> · <phone>" name from an earlier merge. The sheet plays the same.
    if (found >= 0 && at.includes(found) && body(real[found]) === body(phone[k])) {
      twins += 1;
      continue;
    }
    misses += 1;
    first ||= `phone ${js(phone.map((each) => each.name))} used ${js(phone[k].name)}, merged ${js(real.map((each) => each.name))}, found ${found}, want ${at[k]}`;
  }
  console.log(`     P16 seeded loop: ${RUNS} merges, ${renamed} renamed B's version, ${twins} found B's own same-bytes twin, ${misses} misses`);
  expect(renamed >= 500, `only ${renamed} of ${RUNS} merges renamed B's version; the loop does not reach the rename path`);
  expect(misses === 0, `${misses} of ${RUNS} merges lost the version used last, first: ${first}`);
});

let site: Site | null = null;
try {
  site = await openSite(root, "check-version-pill");
  await returningPhone(site);
} catch (error) {
  console.log(`FAIL setup: Chrome or build failed (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  process.exit(1);
}

try {
  const s = site;
  const app = await appPage(s);
  const evaluate = <T>(expression: string) => s.evaluate<T>(expression);
  const painted = () => evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);

  const setPhone = async (pixels: number) => {
    await s.send("Emulation.setDeviceMetricsOverride", { width: pixels, height: 780, deviceScaleFactor: 2, mobile: true });
    await painted();
  };

  const shoot = async (name: string) => {
    if (!shots) return;
    mkdirSync(shots, { recursive: true });
    await app.shot(join(shots, `${name}.png`));
  };

  const freshPhone = async (hash = "#/songs", setup = "") => {
    await s.send("Page.navigate", { url: `${s.origin}/#/songs` });
    await app.until(`document.readyState === "complete"`, "the app");
    await evaluate(`localStorage.clear(); localStorage.setItem("leadSheetsTextScale", "1"); localStorage.setItem("leadSheetsLibraryV2", ${js(js(LIBRARY))}); ${setup}; 0`);
    await s.send("Page.navigate", { url: `${s.origin}/${hash}` });
    await app.until(`location.hash === ${js(hash)}`, `hash ${hash}`);
    await s.send("Page.reload");
    await app.until(`!!document.querySelector(".shell-header") && document.readyState === "complete"`, `${hash} to load`, 15000);
    await evaluate(`document.fonts.ready.then(() => true)`);
    await painted();
    await settle(200);
  };

  const openSong = async (id: number) => {
    await evaluate(`location.hash = ${js(`#/song/${id}`)}`);
    await app.until(`location.hash === ${js(`#/song/${id}`)} && !!document.querySelector(".sheet .sheet-name") && !!document.querySelector(".controls .key-name")`, `song ${id}`);
    await painted();
    await settle(150);
  };

  const buttonIn = (scope: string, text: string) =>
    `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => (b.textContent.trim() === ${js(text)} || b.getAttribute("aria-label") === ${js(text)}) && b.getClientRects().length > 0)`;

  const tap = async (text: string, scope = "document") => {
    const ok = await evaluate<boolean>(`(() => { const el = ${buttonIn(scope, text)}; if (!el || el.disabled) return false; el.click(); return true; })()`);
    if (!ok) throw new Failed(`no "${text}" button in ${scope}`);
    await painted();
    await settle(150);
  };

  const tapRadio = async (label: "Original" | "My version") => {
    const res = await evaluate<{ ok: boolean; reason?: string }>(`(() => {
      const group = ${PILL_GROUP};
      if (!group) return { ok: false, reason: "no [role=radiogroup] in .song-line" };
      const radio = [...group.querySelectorAll("[role=radio]")].find((r) => r.textContent.trim() === ${js(label)});
      if (!radio) return { ok: false, reason: "no [role=radio] labelled " + ${js(label)} };
      radio.click();
      return { ok: true };
    })()`);
    if (!res.ok) throw new Failed(res.reason ?? `could not tap radio ${label}`);
    await painted();
    await settle(150);
  };

  const openMore = async () => {
    const res = await evaluate<{ ok: boolean; reason?: string }>(`(() => {
      const line = ${LINE};
      if (!line) return { ok: false, reason: "no .song-line" };
      const btn = line.querySelector("button[aria-haspopup=menu]");
      if (!btn) return { ok: false, reason: "no More button in .song-line" };
      if (!btn.classList.contains("version-more")) return { ok: false, reason: "the line's menu button is not the .version-more icon" };
      btn.click();
      return { ok: true };
    })()`);
    if (!res.ok) throw new Failed(res.reason ?? "could not open More");
    await app.until(`!!document.querySelector(".song-line [role=menu]")`, "More menu to open", 3000);
    await painted();
  };

  const menuItems = () =>
    evaluate<{ role: string; text: string; checked: string | null }[]>(
      `[...document.querySelectorAll(".song-line [role=menu] [role^=menuitem]")].map((el) => ({ role: el.getAttribute("role") ?? "", text: el.textContent.trim(), checked: el.getAttribute("aria-checked") }))`,
    );

  const tapMenuItem = async (label: string) => {
    const ok = await evaluate<boolean>(`(() => {
      const items = [...document.querySelectorAll(".song-line [role=menu] [role^=menuitem]")];
      const target = items.find((el) => el.textContent.replace(/^✓\\s*/, "").trim() === ${js(label)} || el.textContent.trim() === ${js(label)});
      if (!target) return false;
      target.click();
      return true;
    })()`);
    if (!ok) throw new Failed(`no menu item "${label}" in More`);
    await painted();
    await settle(150);
  };

  const pressKey = async (key: string, code: string, keyCode: number, text?: string) => {
    await s.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode, ...(text ? { text } : {}) });
    await s.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode });
    await painted();
    await settle(120);
  };

  const tapOutsideQuestion = async () => {
    const point = await evaluate<{ x: number; y: number } | null>(`(() => {
      const d = ${QUESTION};
      if (!d) return null;
      const r = d.getBoundingClientRect();
      return r.top > 40 ? { x: innerWidth / 2, y: r.top / 2 } : { x: innerWidth / 2, y: (r.bottom + innerHeight) / 2 };
    })()`);
    if (!point) throw new Failed("no save-on-exit question to tap outside of");
    for (const type of ["mousePressed", "mouseReleased"]) {
      await s.send("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 });
    }
    await painted();
    await settle(200);
  };

  const storedRaw = (key: string) => evaluate<string | null>(`localStorage.getItem(${js(key)})`);
  const storedJson = async <T = any>(key: string): Promise<T | null> => JSON.parse((await storedRaw(key)) ?? "null");
  const keyReadout = () => evaluate<string>(`document.querySelector(".controls .key-name")?.textContent?.trim() ?? ""`);
  const firstChordLine = () => evaluate<string>(`document.querySelector("#chord-section .pair .chords")?.textContent?.trim() ?? ""`);
  const bpmReadout = () => evaluate<string>(`document.querySelector(".controls .metronome-bpm")?.textContent?.trim() ?? ""`);
  const scrollPercentReadout = async () => {
    await tap("Scroll settings", CONTROLS);
    await app.until(`!!document.querySelector("[role=dialog] .percent")`, "Scroll sheet percent", 3000);
    const val = await evaluate<string>(`document.querySelector("[role=dialog] .percent")?.textContent?.trim() ?? ""`);
    await pressKey("Escape", "Escape", 27);
    await app.until(`!document.querySelector("[role=dialog]")`, "Scroll sheet to close", 3000);
    return val;
  };
  const dialogsCount = () =>
    evaluate<number>(`[...document.querySelectorAll("[role=dialog], [role=alertdialog]")].filter((d) => d.getClientRects().length > 0).length`);

  await setPhone(360);

  // ------------------------------------------------------------------ G3 contrast helper lives in one file (guard)
  await test("G3 contrast helper lives in one file (guard)", () => {
    const scriptsDir = join(root, "scripts");
    const contrastHomes = readdirSync(scriptsDir)
      .filter((name) => name.endsWith(".ts"))
      .filter((name) => /\bfunction\s+(parseColor|luminance|contrastRatio)\b/.test(readFileSync(join(scriptsDir, name), "utf8")))
      .sort();
    expect(js(contrastHomes) === js(["contrast.ts"]), `contrast helpers should live only in scripts/contrast.ts, found in: ${js(contrastHomes)}`);
  });

  // ------------------------------------------------------------------ G1 no shape change (guard)
  await test("G1 no shape change (guard)", async () => {
    const seededObj = { versions: [TIMED_V1, GIG_TAKE], selected: 0 };
    const seededRaw = js(seededObj);
    await freshPhone("#/songs", `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(seededRaw)})`);
    await openSong(PORCH);

    if (!expect(await evaluate<boolean>(`!!${PILL_GROUP}`), "no Original | My version pill in the line")) return;
    await tapRadio("Original");

    const mid = await storedJson<{ versions: unknown[]; selected: number | null }>(VERSIONS_KEY(PORCH));
    expect(mid !== null && mid.selected === null, `switching to Original left selected=${js(mid?.selected)}`);
    expect(js(mid?.versions) === js(seededObj.versions), `switching to Original modified versions bytes: ${js(mid?.versions)}`);
    expect(js(Object.keys(mid ?? {}).sort()) === js(["selected", "versions"]), `unexpected top-level keys: ${js(Object.keys(mid ?? {}))}`);

    await tapRadio("My version");

    await leaveScreen(s);
    await app.until(`location.hash === "#/songs"`, "return to songs list", 3000);
    const endRaw = await storedRaw(VERSIONS_KEY(PORCH));
    expect(endRaw === seededRaw, `versions key bytes changed after switching both ways and leaving: ${endRaw} !== ${seededRaw}`);
  });

  // ------------------------------------------------------------------ P1 no version, no pill
  await test("P1 no version, no pill", async () => {
    await freshPhone(`#/song/${PORCH}`);
    const before = await evaluate<{ hasLine: boolean; hasGroup: boolean }>(`({
      hasLine: !!${LINE},
      hasGroup: !!document.querySelector(".shell-header [role=radiogroup]"),
    })`);
    expect(!before.hasLine && !before.hasGroup, `song with no version drew .song-line or pill: ${js(before)}`);

    await tap("Transpose up", CONTROLS);
    await leaveScreen(s);
    await app.until(`!!${QUESTION}`, "save-on-exit question", 4000);
    await tap("Save", QUESTION);
    await app.until(`!${QUESTION}`, "question to close", 4000);
    await openSong(PORCH);

    const after = await evaluate<{ hasLine: boolean; hasGroup: boolean; hasChip: boolean; hasCaret: boolean; hasMore: boolean; hasDelete: boolean }>(`(() => {
      const line = ${LINE};
      const text = line?.textContent ?? "";
      return {
        hasLine: !!line,
        hasGroup: !!line?.querySelector("[role=radiogroup]"),
        hasChip: !!line?.querySelector(".version-chip"),
        hasCaret: text.includes("▾"),
        hasMore: !!line?.querySelector("button[aria-haspopup=menu]"),
        hasDelete: !!line?.querySelector("button.version-delete[aria-label='Delete']"),
      };
    })()`);
    expect(after.hasLine && after.hasGroup, `reopened saved song has no pill in .song-line: ${js(after)}`);
    expect(!after.hasChip && !after.hasCaret, `old chip or caret text still present in .song-line: ${js(after)}`);
    expect(!after.hasMore && after.hasDelete, `single untimed saved version in use should show standalone Delete icon button instead of a 1-item More menu, got: ${js(after)}`);
  });

  // ------------------------------------------------------------------ P2 a real radio group
  await test("P2 a real radio group", async () => {
    const inspect = () =>
      evaluate<{
        groups: number;
        name: string;
        radios: { text: string; checked: string | null; pressed: string | null }[];
        anyPressed: boolean;
      }>(`(() => {
        const line = ${LINE};
        const groups = line ? [...line.querySelectorAll("[role=radiogroup]")] : [];
        const group = groups[0] ?? null;
        const labelledBy = group?.getAttribute("aria-labelledby");
        const name = (group?.getAttribute("aria-label") || (labelledBy ? document.getElementById(labelledBy)?.textContent : "") || "").trim();
        const radios = group ? [...group.querySelectorAll("[role=radio]")].map((r) => ({
          text: r.textContent.trim(),
          checked: r.getAttribute("aria-checked"),
          pressed: r.getAttribute("aria-pressed"),
        })) : [];
        const anyPressed = !!(line && [...line.querySelectorAll("button")].some((b) => b.hasAttribute("aria-pressed")));
        return { groups: groups.length, name, radios, anyPressed };
      })()`);

    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [GIG_TAKE], selected: 0 }))})`);
    const s0 = await inspect();
    expect(s0.groups === 1, `expected 1 [role=radiogroup] in .song-line, got ${s0.groups}`);
    expect(s0.name.length > 0, "radiogroup lacks an accessible name");
    expect(js(s0.radios.map((r) => r.text)) === js(["Original", "My version"]), `radio labels are ${js(s0.radios.map((r) => r.text))}`);
    expect(!s0.anyPressed, "button inside .song-line uses aria-pressed");
    expect(js(s0.radios.map((r) => r.checked)) === js(["false", "true"]), `with selected: 0, checked states are ${js(s0.radios)}`);

    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [GIG_TAKE], selected: null }))})`);
    const sNull = await inspect();
    expect(js(sNull.radios.map((r) => r.checked)) === js(["true", "false"]), `with selected: null, checked states are ${js(sNull.radios)}`);

    // Odd input: stored selected pointing past the list is read as Original.
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [GIG_TAKE], selected: 99 }))})`);
    const sPast = await inspect();
    expect(js(sPast.radios.map((r) => r.checked)) === js(["true", "false"]), `with out-of-range selected: 99, checked states are ${js(sPast.radios)}`);
  });

  // ------------------------------------------------------------------ P3 the switch
  await test("P3 the switch", async () => {
    const savedVer = { name: "My version", semitones: 2, metronomeBpm: 120, scrollPercent: 120, notation: "nashville", ...EVEN_PACE };
    const seeded = { versions: [savedVer], selected: 0 };
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js(seeded))})`);

    expect((await keyReadout()) === "A major", `initial saved key readout is ${js(await keyReadout())}, want "A major"`);
    expect((await firstChordLine()) === "1               4", `initial saved chord line is ${js(await firstChordLine())}, want "1               4"`);
    expect((await bpmReadout()) === "120 bpm", `initial saved BPM is ${js(await bpmReadout())}, want "120 bpm"`);
    expect((await scrollPercentReadout()) === "120%", `initial saved scroll percent is not 120%`);

    await tapRadio("Original");
    expect((await dialogsCount()) === 0, "tapping Original with no unsaved change opened a dialog");
    expect((await keyReadout()) === "G major", `Original key readout is ${js(await keyReadout())}, want "G major"`);
    expect((await firstChordLine()) === "G               C", `Original chord line is ${js(await firstChordLine())}, want "G               C"`);
    expect((await bpmReadout()) === "96 bpm", `Original BPM is ${js(await bpmReadout())}, want "96 bpm"`);
    expect((await scrollPercentReadout()) === "100%", `Original scroll percent is not 100%`);
    const afterOrig = await storedJson<{ versions: unknown[]; selected: number | null }>(VERSIONS_KEY(PORCH));
    expect(afterOrig?.selected === null, `after tapping Original, selected is ${js(afterOrig?.selected)}`);
    expect(js(afterOrig?.versions) === js(seeded.versions), `Original tap altered versions bytes: ${js(afterOrig?.versions)}`);

    await tapRadio("My version");
    expect((await dialogsCount()) === 0, "tapping My version with no unsaved change opened a dialog");
    expect((await keyReadout()) === "A major", `My version key readout is ${js(await keyReadout())}, want "A major"`);
    expect((await firstChordLine()) === "1               4", `My version chord line is ${js(await firstChordLine())}, want "1               4"`);
    expect((await bpmReadout()) === "120 bpm", `My version BPM is ${js(await bpmReadout())}, want "120 bpm"`);
    const afterMine = await storedJson<{ versions: unknown[]; selected: number | null }>(VERSIONS_KEY(PORCH));
    expect(afterMine?.selected === 0, `after tapping My version, selected is ${js(afterMine?.selected)}`);
    expect(js(afterMine?.versions) === js(seeded.versions), `My version tap altered versions bytes: ${js(afterMine?.versions)}`);

    // Phone refuses the write on switch: choice stays where it was.
    await evaluate(`(() => {
      const real = Storage.prototype.setItem;
      window.__restoreStorage = () => { Storage.prototype.setItem = real; };
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith("leadSheetsScrollVersions")) throw new DOMException("full", "QuotaExceededError");
        return real.call(this, key, value);
      };
    })()`);
    try {
      await tapRadio("Original");
      expect((await keyReadout()) === "A major" && (await storedJson(VERSIONS_KEY(PORCH)))?.selected === 0, `refused write still moved choice (${await keyReadout()})`);
    } finally {
      await evaluate(`window.__restoreStorage?.(); 0`);
    }

    // Per-song isolation: another song has no version affected.
    await openSong(OTHER);
    expect(!(await evaluate<boolean>(`!!${LINE}`)), "switching on PORCH affected OTHER song");
  });

  // ------------------------------------------------------------------ P4 several versions
  await test("P4 several versions", async () => {
    const seeded = { versions: [TIMED_V1, GIG_TAKE, MY_VERSION], selected: 1 };
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js(seeded))})`);

    const radios = await evaluate<{ text: string; checked: string | null }[]>(
      `[...(${PILL_GROUP}?.querySelectorAll("[role=radio]") ?? [])].map((r) => ({ text: r.textContent.trim(), checked: r.getAttribute("aria-checked") }))`,
    );
    expect(radios.length === 2 && radios[0].text === "Original" && radios[1].text === "My version", `pill parts with 3 versions: ${js(radios)}`);
    expect(radios[1]?.checked === "true", `My version not chosen: ${js(radios)}`);

    await openMore();
    const items = await menuItems();
    const choices = items.filter((item) => item.role === "menuitemradio");
    expect(js(choices.map((c) => c.text)) === js(["V1", "✓ Gig take", "My version"]), `More version list is ${js(choices)}`);
    expect(choices[1]?.checked === "true" && choices[0]?.checked === "false" && choices[2]?.checked === "false", `checked state in More: ${js(choices)}`);

    // Closing More without picking leaves Gig take in use.
    await pressKey("Escape", "Escape", 27);
    await app.until(`!document.querySelector(".song-line [role=menu]")`, "More to close", 3000);
    expect((await storedJson(VERSIONS_KEY(PORCH)))?.selected === 1, "closing More changed selected");

    await openMore();
    await tapMenuItem("V1");
    const after = await storedJson(VERSIONS_KEY(PORCH));
    const checkedRadio = await evaluate<string>(`${PILL_GROUP}?.querySelector("[role=radio][aria-checked=true]")?.textContent?.trim() ?? ""`);
    expect(after?.selected === 0 && checkedRadio === "My version", `picking V1 left selected=${js(after?.selected)}, pill=${js(checkedRadio)}`);
    expect((await keyReadout()) === "Ab major", `picking V1 left key at ${js(await keyReadout())}, want "Ab major"`);
  });

  // ------------------------------------------------------------------ P5 which one comes back
  await test("P5 which one comes back", async () => {
    const seeded = { versions: [TIMED_V1, GIG_TAKE, MY_VERSION], selected: 1 };
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js(seeded))})`);

    await tapRadio("Original");
    expect((await storedJson(VERSIONS_KEY(PORCH)))?.selected === null, "tap Original did not set selected null");
    await tapRadio("My version");
    expect((await storedJson(VERSIONS_KEY(PORCH)))?.selected === 1, `returning to My version selected ${(await storedJson(VERSIONS_KEY(PORCH)))?.selected}, want 1 (Gig take)`);

    // Reload with Original in use -> tap My version -> last stored version (index 2) is in use.
    await tapRadio("Original");
    await s.send("Page.reload");
    await app.until(`!!document.querySelector(".sheet .sheet-name") && !!${PILL_GROUP}`, "reloaded song with pill", 10000);
    await painted();
    await tapRadio("My version");
    expect((await storedJson(VERSIONS_KEY(PORCH)))?.selected === 2, `after reload with Original, My version selected ${(await storedJson(VERSIONS_KEY(PORCH)))?.selected}, want 2 (newest)`);
  });

  // ------------------------------------------------------------------ P6 More holds the tools
  await test("P6 More holds the tools", async () => {
    const longUntimed = { name: LONG_NAME_60, semitones: 2, metronomeBpm: 108, scrollPercent: 100, notation: "notes" };
    const seeded = { versions: [TIMED_V1, longUntimed], selected: 0 };
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js(seeded))})`);

    // Timed version in use among two: Rename, Edit tempo, Delete after the list.
    await openMore();
    const timedTools = (await menuItems()).filter((i) => i.role === "menuitem").map((i) => i.text);
    expect(js(timedTools) === js(["Rename", "Edit tempo", "Delete"]), `timed version among two tools: ${js(timedTools)}`);
    const longFits = await evaluate<{ overflowX: boolean; ellipsis: boolean; inside: boolean }>(`(() => {
      const menu = document.querySelector(".song-line [role=menu]");
      const btn = [...menu.querySelectorAll("[role=menuitemradio]")][1];
      const st = getComputedStyle(btn);
      const r = menu.getBoundingClientRect();
      return {
        overflowX: document.documentElement.scrollWidth > innerWidth + 0.5,
        ellipsis: st.textOverflow === "ellipsis" && st.overflowX === "hidden",
        inside: r.left >= -0.5 && r.right <= innerWidth + 0.5,
      };
    })()`);
    expect(!longFits.overflowX && longFits.ellipsis && longFits.inside, `60-char version name in More failed fit/ellipsis: ${js(longFits)}`);

    // Switch to untimed version: no Edit tempo.
    await tapMenuItem(LONG_NAME_60);
    await openMore();
    const untimedTools = (await menuItems()).filter((i) => i.role === "menuitem").map((i) => i.text);
    expect(js(untimedTools) === js(["Rename", "Delete"]), `untimed version among two tools: ${js(untimedTools)}`);

    // Rename with an apostrophe changes stored name.
    await tapMenuItem("Rename");
    await app.until(`document.activeElement?.getAttribute("aria-label") === "Version name"`, "rename input", 3000);
    await evaluate(`document.execCommand("selectAll")`);
    await s.send("Input.insertText", { text: "Sam's gig" });
    await pressKey("Enter", "Enter", 13, "\r");
    const afterRename = await storedJson(VERSIONS_KEY(PORCH));
    expect(afterRename?.versions?.[1]?.name === "Sam's gig", `rename stored ${js(afterRename?.versions?.[1]?.name)}`);

    // Delete asks first, Cancel keeps, Confirm removes it.
    await openMore();
    await tapMenuItem("Delete");
    const confirmText = await evaluate<string>(`${LINE}?.textContent?.replace(/\\s+/g, " ").trim() ?? ""`);
    expect(confirmText.includes("Delete Sam's gig?") && confirmText.includes("Cancel"), `Delete did not ask first: ${js(confirmText)}`);
    await tap("Cancel", LINE);
    expect((await storedJson(VERSIONS_KEY(PORCH)))?.versions?.length === 2, "Cancel deleted the version");

    await openMore();
    await tapMenuItem("Delete");
    await tap("Delete", LINE);
    const afterDel1 = await storedJson(VERSIONS_KEY(PORCH));
    expect(afterDel1?.versions?.length === 1 && afterDel1?.selected === null, `after deleting 1 of 2: ${js(afterDel1)}`);

    // One version, Original in use: no More button.
    const moreWithOrigOne = await evaluate<boolean>(`!!${MORE_BTN}`);
    expect(!moreWithOrigOne, "More button shown with Original in use and only one version");

    // One timed version in use: no Rename, has Edit tempo and Delete, no version list.
    await tapRadio("My version");
    await openMore();
    const oneTimed = await menuItems();
    expect(js(oneTimed.map((i) => i.text)) === js(["Edit tempo", "Delete"]), `one timed version tools: ${js(oneTimed)}`);

    // Deleting the only version removes the pill and .song-line.
    await tapMenuItem("Delete");
    await tap("Delete", LINE);
    const afterDelLast = await storedJson(VERSIONS_KEY(PORCH));
    const lineLeft = await evaluate<boolean>(`!!${LINE}`);
    expect((afterDelLast?.versions ?? []).length === 0 && !lineLeft, `deleting only version left versions=${js(afterDelLast?.versions)}, line=${lineLeft}`);
  });

  // ------------------------------------------------------------------ P7 an older name
  await test("P7 an older name", async () => {
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [TIMED_V1], selected: 0 }))})`);
    const labels = await evaluate<string[]>(`[...(${PILL_GROUP}?.querySelectorAll("[role=radio]") ?? [])].map((r) => r.textContent.trim())`);
    expect(js(labels) === js(["Original", "My version"]), `pill labels for V1 are ${js(labels)}`);
    await tapRadio("Original");
    await tapRadio("My version");
    const after = await storedJson(VERSIONS_KEY(PORCH));
    expect(after?.versions?.[0]?.name === "V1", `stored name changed from V1 to ${js(after?.versions?.[0]?.name)}`);
  });

  // ------------------------------------------------------------------ P8 locked copy
  await test("P8 locked copy", async () => {
    const seededRaw = js({ versions: [COPY_V1, COPY_V2], selected: 0 });
    await freshPhone(`#/song/${COPY}`, `localStorage.setItem(${js(VERSIONS_KEY(COPY))}, ${js(seededRaw)})`);

    const hasLock = await evaluate<boolean>(`!!document.querySelector(".song-line .song-lock[aria-label=Locked]")`);
    const hasPill = await evaluate<boolean>(`!!${PILL_GROUP}`);
    expect(hasLock && hasPill, `locked copy with versions: lock=${hasLock}, pill=${hasPill}`);
    expect((await keyReadout()) === "G major", `locked initial key is ${js(await keyReadout())}, want "G major"`);

    const noTools = async (when: string) => {
      await openMore();
      const tools = (await menuItems()).filter((i) => i.role === "menuitem");
      expect(tools.length === 0, `locked copy offered tools in More with ${when} in use: ${js(tools)}`);
      await pressKey("Escape", "Escape", 27);
    };
    await noTools("V1");

    await tapRadio("Original");
    expect((await keyReadout()) === "F major", `locked Original key is ${js(await keyReadout())}, want "F major"`);
    expect((await storedRaw(VERSIONS_KEY(COPY))) === seededRaw, "switching locked copy to Original wrote to storage");

    await openMore();
    const lockedItems = await menuItems();
    const lockedTools = lockedItems.filter((i) => i.role === "menuitem");
    expect(lockedTools.length === 0, `locked copy offered tools in More: ${js(lockedTools)}`);
    await tapMenuItem("Sunday live");
    expect((await keyReadout()) === "A major", `locked Sunday live key is ${js(await keyReadout())}, want "A major"`);
    expect((await storedRaw(VERSIONS_KEY(COPY))) === seededRaw, "picking version on locked copy wrote to storage");
    await noTools("Sunday live");

    await tapRadio("Original");
    expect((await keyReadout()) === "F major", `locked Original after Sunday live key is ${js(await keyReadout())}, want "F major"`);
    await tapRadio("My version");
    expect((await keyReadout()) === "A major", `locked My version brought back ${js(await keyReadout())}, want Sunday live's "A major"`);
    expect((await storedRaw(VERSIONS_KEY(COPY))) === seededRaw, "switching locked copy back to My version wrote to storage");

    await leaveScreen(s);
    await app.until(`location.hash === "#/songs"`, "back to songs from locked copy", 3000);
    await openSong(COPY);
    expect((await keyReadout()) === "G major", `reopening locked copy did not restore stored choice (got ${js(await keyReadout())})`);
    expect((await storedRaw(VERSIONS_KEY(COPY))) === seededRaw, "locked copy versions key was modified");
  });

  // ------------------------------------------------------------------ P9 keys and names
  await test("P9 keys and names", async () => {
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [TIMED_V1, GIG_TAKE], selected: 0 }))})`);

    const readFocusState = () =>
      evaluate<{ tabs: { text: string; tabIndex: number; checked: string | null }[]; focused: string }>(`(() => {
        const radios = [...(${PILL_GROUP}?.querySelectorAll("[role=radio]") ?? [])];
        return {
          tabs: radios.map((r) => ({ text: r.textContent.trim(), tabIndex: r.tabIndex, checked: r.getAttribute("aria-checked") })),
          focused: document.activeElement?.textContent?.trim() ?? "",
        };
      })()`);

    const hasGroup = await evaluate<boolean>(`!!${PILL_GROUP}`);
    expect(hasGroup, "no radiogroup to focus");
    if (!hasGroup) return;

    await evaluate(`${PILL_GROUP}.querySelector("[role=radio][aria-checked=true]")?.focus(); 0`);
    await painted();
    const s0 = await readFocusState();
    expect(js(s0.tabs.map((t) => t.tabIndex)) === js([-1, 0]) && s0.focused === "My version", `initial focus/tabIndex: ${js(s0)}`);

    await pressKey("ArrowRight", "ArrowRight", 39);
    const s1 = await readFocusState();
    expect(js(s1.tabs.map((t) => [t.checked, t.tabIndex])) === js([["true", 0], ["false", -1]]) && s1.focused === "Original", `after ArrowRight wrap: ${js(s1)}`);

    await pressKey("ArrowRight", "ArrowRight", 39);
    const s2 = await readFocusState();
    expect(js(s2.tabs.map((t) => [t.checked, t.tabIndex])) === js([["false", -1], ["true", 0]]) && s2.focused === "My version", `after second ArrowRight: ${js(s2)}`);

    await pressKey("ArrowLeft", "ArrowLeft", 37);
    const s3 = await readFocusState();
    expect(js(s3.tabs.map((t) => [t.checked, t.tabIndex])) === js([["true", 0], ["false", -1]]) && s3.focused === "Original", `after ArrowLeft: ${js(s3)}`);

    await pressKey("ArrowLeft", "ArrowLeft", 37);
    const s4 = await readFocusState();
    expect(js(s4.tabs.map((t) => [t.checked, t.tabIndex])) === js([["false", -1], ["true", 0]]) && s4.focused === "My version", `after ArrowLeft wrap: ${js(s4)}`);

    // More has an accessible name, opens with Enter, Escape closes it and returns focus to More.
    const moreInfo = await evaluate<{ exists: boolean; name: string }>(`(() => {
      const btn = ${MORE_BTN};
      if (!btn || !btn.classList.contains("version-more")) return { exists: false, name: "" };
      const name = (btn.getAttribute("aria-label") || btn.textContent || "").trim();
      btn.focus();
      return { exists: true, name };
    })()`);
    expect(moreInfo.exists && moreInfo.name.length > 0, `More button missing or unnamed: ${js(moreInfo)}`);
    if (!moreInfo.exists) return;

    await pressKey("Enter", "Enter", 13, "\r");
    const opened = await evaluate<boolean>(`!!document.querySelector(".song-line [role=menu]")`);
    expect(opened, "Enter did not open More menu");

    await pressKey("Tab", "Tab", 9);
    await pressKey("Escape", "Escape", 27);
    const afterEsc = await evaluate<{ menuOpen: boolean; focusedMore: boolean; activeTag: string }>(`(() => ({
      menuOpen: !!document.querySelector(".song-line [role=menu]"),
      focusedMore: document.activeElement === ${MORE_BTN},
      activeTag: document.activeElement?.tagName ?? "",
    }))()`);
    expect(!afterEsc.menuOpen && afterEsc.focusedMore, `Escape close/focus return failed: ${js(afterEsc)}`);
  });

  // ------------------------------------------------------------------ P10 fits
  await test("P10 fits", async () => {
    const seeded = { versions: [COPY_V1, COPY_V2, COPY_V3], selected: 1 };
    for (const w of [360, 390, 768, 1024, 1280, 1440]) {
      await setPhone(w);
      await freshPhone(`#/song/${COPY}`, `localStorage.setItem(${js(VERSIONS_KEY(COPY))}, ${js(js(seeded))})`);

      const m = await evaluate<{
        ok: boolean;
        reason?: string;
        sameRow?: boolean;
        clipped?: string[];
        wrapped?: string[];
        overlaps?: string[];
        widthDiff?: number;
        heights?: Record<string, number>;
        pageWidth?: number;
        widths?: Record<string, number>;
      }>(`(() => {
        const line = ${LINE};
        const lock = line?.querySelector(".song-lock");
        const group = ${PILL_GROUP};
        const more = ${MORE_BTN};
        if (!line || !lock || !group || !more || !more.classList.contains("version-more")) {
          return { ok: false, reason: "missing lock, pill radiogroup, or More button" };
        }
        const radios = [...group.querySelectorAll("[role=radio]")];
        if (radios.length !== 2) return { ok: false, reason: "expected 2 radios, got " + radios.length };

        const lr = lock.getBoundingClientRect();
        const pr = group.getBoundingClientRect();
        const mr = more.getBoundingClientRect();
        const r0 = radios[0].getBoundingClientRect();
        const r1 = radios[1].getBoundingClientRect();

        const mids = [lr, pr, mr, r0, r1].map((r) => r.top + r.height / 2);
        const sameRow = Math.max(...mids) - Math.min(...mids) <= 4;

        const checkLabel = (el, name) => {
          const r = el.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(el);
          const rects = [...range.getClientRects()].filter((x) => x.width > 0);
          const lines = new Set(rects.map((x) => Math.round(x.top))).size;
          const tb = range.getBoundingClientRect();
          const clipped = el.scrollWidth > el.clientWidth + 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5 || tb.left < r.left - 0.5 || tb.right > r.right + 0.5;
          return { name, clipped, wrapped: lines !== 1 };
        };

        const checkIconButton = (el, name) => {
          const r = el.getBoundingClientRect();
          const svg = el.querySelector("svg");
          const sr = svg?.getBoundingClientRect();
          const clipped = !svg || !sr || sr.width <= 0 || sr.height <= 0 || r.left < -0.5 || r.right > innerWidth + 0.5 || sr.left < r.left - 0.5 || sr.right > r.right + 0.5;
          return { name, clipped, wrapped: el.textContent.trim().length > 0 };
        };

        const checks = [
          checkLabel(radios[0], "Original"),
          checkLabel(radios[1], "My version"),
          checkIconButton(more, "More"),
        ];
        const clipped = checks.filter((c) => c.clipped).map((c) => c.name);
        if (lr.left < -0.5 || pr.right > innerWidth + 0.5 || mr.right > innerWidth + 0.5) clipped.push("row");
        const wrapped = checks.filter((c) => c.wrapped).map((c) => c.name);

        const rectOverlap = (a, b) => a.right > b.left + 0.5 && b.right > a.left + 0.5 && a.bottom > b.top + 0.5 && b.bottom > a.top + 0.5;
        const overlaps = [];
        const lineItems = [["lock", lr], ["pill", pr], ["more", mr]];
        for (let i = 0; i < lineItems.length; i++) {
          for (let j = i + 1; j < lineItems.length; j++) {
            if (rectOverlap(lineItems[i][1], lineItems[j][1])) overlaps.push(lineItems[i][0] + "/" + lineItems[j][0]);
          }
        }
        const textSize = document.querySelectorAll(".shell-header .text-size button").length;
        if (textSize !== 2) return { ok: false, reason: "expected 2 text-size buttons in the header, got " + textSize };
        const others = [
          ...document.querySelectorAll(".shell-header .shell-title, .shell-header .text-size button, .sheet .sheet-name"),
        ].map((el) => [el.getAttribute("aria-label") || el.className || el.textContent.trim(), el.getBoundingClientRect()]);
        for (const [lname, lrect] of lineItems) {
          for (const [oname, orect] of others) {
            if (rectOverlap(lrect, orect)) overlaps.push(lname + "/" + oname);
          }
        }

        return {
          ok: true,
          sameRow,
          clipped,
          wrapped,
          overlaps,
          widthDiff: Math.abs(r0.width - r1.width),
          heights: { original: r0.height, mine: r1.height, more: mr.height },
          widths: { lock: lr.width, pill: pr.width, original: r0.width, mine: r1.width, more: mr.width },
          pageWidth: document.documentElement.scrollWidth,
        };
      })()`);

      expect(m.ok, `${w} px: ${m.reason}`);
      if (!m.ok) continue;
      expect(Boolean(m.sameRow), `${w} px: lock, pill and More do not share one row`);
      expect((m.clipped ?? []).length === 0, `${w} px: clipped controls: ${js(m.clipped)}`);
      expect((m.wrapped ?? []).length === 0, `${w} px: wrapped labels: ${js(m.wrapped)}`);
      expect((m.overlaps ?? []).length === 0, `${w} px: overlapping boxes: ${js(m.overlaps)}`);
      expect((m.widthDiff ?? 99) <= 1, `${w} px: pill parts differ by ${m.widthDiff?.toFixed(2)} px`);
      expect(
        (m.heights?.original ?? 0) >= 44 && (m.heights?.mine ?? 0) >= 44 && (m.heights?.more ?? 0) >= 44 && (m.widths?.more ?? 0) >= 44,
        `${w} px: control size under 44 px: heights=${js(m.heights)}, widths=${js(m.widths)}`,
      );
      expect((m.pageWidth ?? 9999) <= w + 0.5, `${w} px: page scrolls sideways (${m.pageWidth})`);

      await openMore();
      const menuBox = await evaluate<{ left: number; right: number; top: number; bottom: number; shortest: number }>(`(() => {
        const r = document.querySelector(".song-line [role=menu]").getBoundingClientRect();
        const items = [...document.querySelectorAll(".song-line [role=menu] [role^=menuitem]")];
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, shortest: Math.min(...items.map((el) => el.getBoundingClientRect().height)) };
      })()`);
      expect(
        menuBox.left >= -0.5 && menuBox.right <= w + 0.5 && menuBox.top >= -0.5 && menuBox.bottom <= 780.5,
        `${w} px: More menu leaves the screen: ${js(menuBox)}`,
      );
      expect(menuBox.shortest >= 44, `${w} px: a More menu item is under 44 px tall (${menuBox.shortest})`);
      await pressKey("Escape", "Escape", 27);
    }

    // Folded header hides .song-line during scroll.
    await setPhone(360);
    await evaluate(`(() => { const el = document.getElementById("sheet-scroll"); el.scrollTop = 600; el.dispatchEvent(new Event("scroll")); })()`);
    await app.until(`!!document.querySelector(".song-chrome-bar[data-folded='song']")`, "header to fold", 4000);
    await painted();
    const foldedHidden = await evaluate<boolean>(`(() => { const el = ${LINE}; return !el || el.getClientRects().length === 0 || getComputedStyle(el).display === "none"; })()`);
    expect(foldedHidden, ".song-line remained visible when header folded during scroll");
  });

  // ------------------------------------------------------------------ P11 a switch asks first
  await test("P11 a switch asks first", async () => {
    const seeded = { versions: [TIMED_V1], selected: 0 };
    const setupUnsaved = async () => {
      await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js(seeded))})`);
      await tap("Transpose up", CONTROLS);
      await tapRadio("Original");
      await settle(200);
      const askShown = await evaluate<boolean>(`!!${QUESTION}`);
      const pending = await storedJson(VERSIONS_KEY(PORCH));
      const checked = await evaluate<string>(`${PILL_GROUP}?.querySelector("[role=radio][aria-checked=true]")?.textContent?.trim() ?? ""`);
      expect(askShown, "tapping Original with unsaved change did not open the question");
      expect(pending?.selected === 0 && checked === "My version", `choice moved before answering: selected=${js(pending?.selected)}, checked=${js(checked)}`);
    };

    // Save
    await setupUnsaved();
    if (await evaluate<boolean>(`!!${QUESTION}`)) {
      await tap("Save", QUESTION);
      const afterSave = await storedJson(VERSIONS_KEY(PORCH));
      const checkedSave = await evaluate<string>(`${PILL_GROUP}?.querySelector("[role=radio][aria-checked=true]")?.textContent?.trim() ?? ""`);
      expect(
        afterSave?.versions?.[0]?.semitones === 2 && afterSave?.selected === null && checkedSave === "Original" && (await storedRaw(DRAFT_KEY(PORCH))) === null,
        `after Save: stored=${js(afterSave)}, checked=${js(checkedSave)}`,
      );
    }

    // Don't save
    await setupUnsaved();
    if (await evaluate<boolean>(`!!${QUESTION}`)) {
      await tap("Don't save", QUESTION);
      const afterDrop = await storedJson(VERSIONS_KEY(PORCH));
      const checkedDrop = await evaluate<string>(`${PILL_GROUP}?.querySelector("[role=radio][aria-checked=true]")?.textContent?.trim() ?? ""`);
      expect(
        afterDrop?.versions?.[0]?.semitones === 1 && afterDrop?.selected === null && checkedDrop === "Original" && (await storedRaw(DRAFT_KEY(PORCH))) === null,
        `after Don't save: stored=${js(afterDrop)}, checked=${js(checkedDrop)}`,
      );
    }

    // Tap outside
    await setupUnsaved();
    if (await evaluate<boolean>(`!!${QUESTION}`)) {
      await tapOutsideQuestion();
      const afterOutside = await storedJson(VERSIONS_KEY(PORCH));
      const checkedOut = await evaluate<string>(`${PILL_GROUP}?.querySelector("[role=radio][aria-checked=true]")?.textContent?.trim() ?? ""`);
      expect(
        (await dialogsCount()) === 0 && afterOutside?.selected === 0 && checkedOut === "My version" && (await storedRaw(DRAFT_KEY(PORCH))) !== null && (await keyReadout()) === "A major",
        `after tap outside: dialogs=${await dialogsCount()}, selected=${js(afterOutside?.selected)}, checked=${js(checkedOut)}, key=${js(await keyReadout())}`,
      );
    }
  });

  // ------------------------------------------------------------------ P14 Save from Original lands on the saved version
  await test("P14 Save from Original lands on the saved version", async () => {
    const checkedRadio = () => evaluate<string>(`${PILL_GROUP}?.querySelector("[role=radio][aria-checked=true]")?.textContent?.trim() ?? ""`);
    const changeOnOriginal = async (versions: object[]) => {
      await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions, selected: null }))})`);
      expect((await keyReadout()) === "G major", `Original key is ${js(await keyReadout())}, want "G major"`);
      await tap("Transpose up", CONTROLS);
      await tap("Transpose up", CONTROLS);
      expect((await keyReadout()) === "A major", `after two Transpose up the key is ${js(await keyReadout())}, want "A major"`);
    };
    const asked = async (how: string) => {
      await settle(200);
      const shown = await evaluate<boolean>(`!!${QUESTION}`);
      expect(shown, `${how} with an unsaved change on Original did not ask first`);
      return shown;
    };

    // Save: the change becomes the new version, and that new version is the one in use.
    await changeOnOriginal([TIMED_V1]);
    await tapRadio("My version");
    if (await asked("My version")) {
      await tap("Save", QUESTION);
      const after = await storedJson(VERSIONS_KEY(PORCH));
      expect(
        after?.versions?.length === 2 && after?.versions?.[1]?.semitones === 2 && after?.selected === 1,
        `Save from Original: want the change stored as version 1 and in use, got ${js({ names: after?.versions?.map((v: { name: string }) => v.name), selected: after?.selected })}`,
      );
      expect((await keyReadout()) === "A major" && (await checkedRadio()) === "My version", `after Save the sheet shows ${js(await keyReadout())}, ${js(await checkedRadio())}; want "A major", "My version"`);
      expect((await storedRaw(DRAFT_KEY(PORCH))) === null && (await dialogsCount()) === 0, "after Save the draft or the question is still there");
    }

    // Don't save: the change goes and My version brings back V1.
    await changeOnOriginal([TIMED_V1]);
    await tapRadio("My version");
    if (await asked("My version")) {
      await tap("Don't save", QUESTION);
      const after = await storedJson(VERSIONS_KEY(PORCH));
      expect(after?.versions?.length === 1 && after?.selected === 0 && (await keyReadout()) === "Ab major", `after Don't save: ${js(after)}, key ${js(await keyReadout())}; want V1 in use, "Ab major"`);
      expect((await storedRaw(DRAFT_KEY(PORCH))) === null, "after Don't save the draft is still stored");
    }

    // Tap outside: nothing moves and the change is kept for later.
    await changeOnOriginal([TIMED_V1]);
    await tapRadio("My version");
    if (await asked("My version")) {
      await tapOutsideQuestion();
      const after = await storedJson(VERSIONS_KEY(PORCH));
      expect(
        after?.selected === null && after?.versions?.length === 1 && (await checkedRadio()) === "Original" && (await keyReadout()) === "A major" && (await storedRaw(DRAFT_KEY(PORCH))) !== null,
        `after tap outside: ${js(after)}, ${js(await checkedRadio())}, key ${js(await keyReadout())}`,
      );
    }

    // A named pick from More still lands on the version picked once the change is saved as a new one.
    await changeOnOriginal([TIMED_V1, GIG_TAKE]);
    await openMore();
    await tapMenuItem("V1");
    if (await asked("Picking V1")) {
      await tap("Save", QUESTION);
      const after = await storedJson(VERSIONS_KEY(PORCH));
      expect(
        after?.versions?.length === 3 && after?.versions?.[2]?.semitones === 2 && after?.selected === 0 && (await keyReadout()) === "Ab major",
        `More pick V1 then Save: ${js({ names: after?.versions?.map((v: { name: string }) => v.name), selected: after?.selected })}, key ${js(await keyReadout())}; want V1 in use`,
      );
    }
  });

  // ------------------------------------------------------------------ P15 My version after a Save that waited for Original
  await test("P15 My version after a Save that waited for Original", async () => {
    const RESTORED = { name: "From the backup", semitones: 4, metronomeBpm: 96, scrollPercent: 100, notation: "notes" };
    const saveThenBack = async (restore: object | null) => {
      await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [TIMED_V1], selected: 0 }))})`);
      await tap("Transpose up", CONTROLS);
      await tapRadio("Original");
      await settle(200);
      expect(await evaluate<boolean>(`!!${QUESTION}`), "tapping Original with an unsaved change did not ask first");
      if (restore) await evaluate(`localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js(restore))})`);
      await tap("Save", QUESTION);
      await settle(200);
      const saved = await storedJson(VERSIONS_KEY(PORCH));
      await tapRadio("My version");
      await settle(200);
      return { saved, after: await storedJson(VERSIONS_KEY(PORCH)), key: await keyReadout() };
    };

    // Happy path: the change goes over V1, Original is in use, and My version brings back the saved V1.
    const plain = await saveThenBack(null);
    expect(
      plain.saved?.versions?.length === 1 && plain.saved?.selected === null && plain.after?.selected === 0 && plain.after?.versions?.[0]?.semitones === 2 && plain.key === "A major",
      `Save then My version: saved ${js(plain.saved)}, after ${js(plain.after?.selected)}, key ${js(plain.key)}; want V1 with the change, "A major"`,
    );

    // A backup restore moved the versions under the question: Save adds the change as a new version, and My version brings back that new one, not the version now at the old index.
    const moved = await saveThenBack({ versions: [RESTORED, TIMED_V1], selected: 0 });
    expect(
      moved.saved?.versions?.length === 3 && moved.saved?.versions?.[2]?.semitones === 2 && moved.saved?.selected === null,
      `Save over a moved list: want the change added as version 2 with Original in use, got ${js({ names: moved.saved?.versions?.map((v: { name: string }) => v.name), selected: moved.saved?.selected })}`,
    );
    expect(
      moved.after?.selected === 2 && moved.key === "A major",
      `after Save over a moved list, My version put ${js(moved.after?.selected)} in use (key ${js(moved.key)}); want the saved change, version 2, "A major"`,
    );
  });

  // ------------------------------------------------------------------ P12 two phones merged
  await test("P12 two phones merged", async () => {
    const merged = {
      versions: [
        { name: "My version", semitones: 1, metronomeBpm: 96, scrollPercent: 100, notation: "notes" },
        { name: "My version · Phone", semitones: 2, metronomeBpm: 112, scrollPercent: 115, notation: "notes" },
      ],
      selected: 0,
    };
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js(merged))})`);

    const radioCount = await evaluate<number>(`${PILL_GROUP}?.querySelectorAll("[role=radio]").length ?? 0`);
    expect(radioCount === 2, `pill part count for merged phones is ${radioCount}, want 2`);

    await openMore();
    const names = (await menuItems()).filter((i) => i.role === "menuitemradio").map((i) => i.text.replace(/^✓\s*/, "").trim());
    expect(js(names) === js(["My version", "My version · Phone"]), `More merged list is ${js(names)}`);

    await tapMenuItem("My version · Phone");
    expect((await storedJson(VERSIONS_KEY(PORCH)))?.selected === 1 && (await keyReadout()) === "A major", `could not select "My version · Phone"`);

    await openMore();
    await tapMenuItem("My version");
    expect((await storedJson(VERSIONS_KEY(PORCH)))?.selected === 0 && (await keyReadout()) === "Ab major", `could not select "My version"`);
  });

  // ------------------------------------------------------------------ P13 old words gone
  await test("P13 old words gone", async () => {
    const seeded = { versions: [TIMED_V1, GIG_TAKE], selected: 0 };
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js(seeded))})`);

    if (!expect(await evaluate<boolean>(`!!${PILL_GROUP}`), "no Original | My version pill in the line")) return;
    const checkWords = async (context: string) => {
      const found = await evaluate<boolean>(`document.body.innerText.includes("Default (even pace)")`);
      expect(!found, `"Default (even pace)" appeared on screen (${context})`);
    };

    await checkWords("closed line");
    await openMore();
    await checkWords("More open with My version");
    await pressKey("Escape", "Escape", 27);
    await tapRadio("Original");
    await openMore();
    await checkWords("More open with Original");
    await pressKey("Escape", "Escape", 27);

    try {
      for (const theme of ["stage", "day", "contrast"] as const) {
        await evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await painted();
        const colors = await evaluate<{ barBg: string; chosenColor: string; chosenBg: string; plainColor: string; ok: boolean }>(`(() => {
          const bar = ${PILL_GROUP};
          const chosen = bar?.querySelector("[role=radio][aria-checked=true]");
          const plain = bar?.querySelector("[role=radio][aria-checked=false]");
          return {
            ok: !!bar && !!chosen && !!plain,
            barBg: bar ? getComputedStyle(bar).backgroundColor : "",
            chosenColor: chosen ? getComputedStyle(chosen).color : "",
            chosenBg: chosen ? getComputedStyle(chosen).backgroundColor : "",
            plainColor: plain ? getComputedStyle(plain).color : "",
          };
        })()`);
        expect(colors.ok, `theme ${theme}: missing pill parts`);
        const barBg = parseColor(colors.barBg);
        const chosenColor = parseColor(colors.chosenColor);
        const chosenBg = parseColor(colors.chosenBg);
        const plainColor = parseColor(colors.plainColor);
        if (!barBg || !chosenColor || !chosenBg || !plainColor) {
          expect(false, `theme ${theme}: could not parse computed colors ${js(colors)}`);
          continue;
        }
        const chosenRatio = contrastRatio([chosenColor[0], chosenColor[1], chosenColor[2]], [chosenBg[0], chosenBg[1], chosenBg[2]]);
        const plainRatio = contrastRatio([plainColor[0], plainColor[1], plainColor[2]], [barBg[0], barBg[1], barBg[2]]);
        expect(chosenRatio >= 4.5, `theme ${theme}: chosen contrast ${chosenRatio.toFixed(2)} < 4.5 (${colors.chosenColor} on ${colors.chosenBg})`);
        expect(plainRatio >= 4.5, `theme ${theme}: plain contrast ${plainRatio.toFixed(2)} < 4.5 (${colors.plainColor} on ${colors.barBg})`);
      }
    } finally {
      await evaluate(`document.documentElement.dataset.theme = "stage"`);
      await painted();
    }
  });

  // ------------------------------------------------------------------ P17 icon-only More (Groovist rule 1)
  await test("P17 icon-only More (rule 1)", async () => {
    await setPhone(360);
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [TIMED_V1, GIG_TAKE], selected: 0 }))})`);
    const moreState = await evaluate<{
      exists: boolean;
      label: string;
      text: string;
      hasSvg: boolean;
      svgW: number;
      svgH: number;
      w: number;
      h: number;
      circles: number;
      sameAsSongMenu: boolean;
    }>(`(() => {
      const btn = ${MORE_BTN};
      const svg = btn?.querySelector("svg");
      const songSvg = document.querySelector(".shell-header [aria-label='More'] svg");
      const r = btn?.getBoundingClientRect();
      const sr = svg?.getBoundingClientRect();
      return {
        exists: !!btn,
        label: btn?.getAttribute("aria-label") ?? "",
        text: btn?.textContent?.trim() ?? "",
        hasSvg: !!svg,
        svgW: sr?.width ?? 0,
        svgH: sr?.height ?? 0,
        w: r?.width ?? 0,
        h: r?.height ?? 0,
        circles: svg ? svg.querySelectorAll("circle").length : -1,
        sameAsSongMenu: Boolean(svg && songSvg && svg.innerHTML === songSvg.innerHTML),
      };
    })()`);
    expect(moreState.exists && moreState.label === "More version options", `More button missing or wrong aria-label: ${js(moreState)}`);
    expect(moreState.text === "" && moreState.hasSvg && moreState.svgW > 0 && moreState.svgH > 0, `More button must be icon-only (rule 1), got: ${js(moreState)}`);
    expect(!moreState.sameAsSongMenu && moreState.circles !== 3, `More icon must not be the song menu's dots: ${js(moreState)}`);
    expect(moreState.w >= 44 && moreState.h >= 44, `More icon button under 44x44: ${js(moreState)}`);
  });

  // ------------------------------------------------------------------ P18 standalone Delete for one untimed version (Groovist rule 10)
  await test("P18 standalone Delete for one untimed version (rule 10)", async () => {
    const oneUntimed = { name: "Quick change", semitones: 2, metronomeBpm: 96, scrollPercent: 100, notation: "notes" };
    // The pill + standalone Delete row, measured at every layout width the way P10 measures the pill + More row.
    for (const w of [360, 390, 768, 1024, 1280, 1440]) {
      await setPhone(w);
      await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [oneUntimed], selected: 0 }))})`);
      const delState = await evaluate<{
        hasMore: boolean;
        hasDelete: boolean;
        label: string;
        text: string;
        hasSvg: boolean;
        w: number;
        h: number;
        inView: boolean;
        hit: boolean;
        overlap: boolean;
        sameRow: boolean;
        pageWidth: number;
        innerWidth: number;
      }>(`(() => {
        const line = ${LINE};
        const more = line?.querySelector("button[aria-haspopup=menu]");
        const del = line?.querySelector("button.version-delete");
        const group = ${PILL_GROUP};
        const r = del?.getBoundingClientRect();
        const pr = group?.getBoundingClientRect();
        const centre = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
        return {
          hasMore: !!more,
          hasDelete: !!del,
          label: del?.getAttribute("aria-label") ?? "",
          text: del?.textContent?.trim() ?? "",
          hasSvg: !!del?.querySelector("svg"),
          w: r?.width ?? 0,
          h: r?.height ?? 0,
          inView: !!r && r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
          hit: !!centre && !!del && del.contains(centre),
          overlap: !r || !pr || (r.right > pr.left + 0.5 && pr.right > r.left + 0.5 && r.bottom > pr.top + 0.5 && pr.bottom > r.top + 0.5),
          sameRow: !!r && !!pr && Math.abs(r.top + r.height / 2 - (pr.top + pr.height / 2)) <= 4,
          pageWidth: document.documentElement.scrollWidth,
          innerWidth,
        };
      })()`);
      expect(!delState.hasMore && delState.hasDelete, `at ${w}px 1 untimed version in use must show standalone Delete instead of 1-item More menu: ${js(delState)}`);
      expect(delState.label === "Delete" && delState.text === "" && delState.hasSvg && delState.w >= 44 && delState.h >= 44, `at ${w}px standalone Delete button must be >=44x44 icon button with aria-label Delete: ${js(delState)}`);
      expect(delState.w >= 47.5 && delState.h >= 47.5 && delState.inView && delState.hit, `at ${w}px standalone Delete must be a 48x48 target fully in view with nothing over its centre: ${js(delState)}`);
      expect(!delState.overlap && delState.sameRow, `at ${w}px standalone Delete must sit beside the pill in one row without overlapping it: ${js(delState)}`);
      expect(delState.pageWidth <= delState.innerWidth, `at ${w}px the pill + Delete row scrolls the page sideways: ${js(delState)}`);
    }

    await setPhone(360);
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [oneUntimed], selected: 0 }))})`);

    // Original with 1 untimed version shows neither More nor Delete; switching back restores Delete.
    await tapRadio("Original");
    const origControls = await evaluate<{ hasMore: boolean; hasDelete: boolean }>(`({
      hasMore: !!${LINE}?.querySelector("button[aria-haspopup=menu]"),
      hasDelete: !!${LINE}?.querySelector("button.version-delete"),
    })`);
    expect(!origControls.hasMore && !origControls.hasDelete, `Original with 1 untimed version showed extra buttons: ${js(origControls)}`);
    await tapRadio("My version");

    // Tapping standalone Delete asks once; Cancel keeps; confirming removes the version and hides .song-line.
    await tap("Delete", LINE);
    const askText = await evaluate<string>(`${LINE}?.textContent?.replace(/\\s+/g, " ").trim() ?? ""`);
    expect(askText.includes("Delete Quick change?") && askText.includes("Cancel"), `standalone Delete did not ask first: ${js(askText)}`);
    await tap("Cancel", LINE);
    expect((await storedJson(VERSIONS_KEY(PORCH)))?.versions?.length === 1 && (await evaluate<boolean>(`!!${LINE}?.querySelector("button.version-delete")`)), "Cancel did not keep version and Delete button");
    await tap("Delete", LINE);
    await tap("Delete", LINE);
    expect(((await storedJson(VERSIONS_KEY(PORCH)))?.versions ?? []).length === 0 && !(await evaluate<boolean>(`!!${LINE}`)), "confirming standalone Delete did not remove version and .song-line");

    // Locked copy with 1 untimed version shows neither More nor Delete.
    await freshPhone(`#/song/${COPY}`, `localStorage.setItem(${js(VERSIONS_KEY(COPY))}, ${js(js({ versions: [oneUntimed], selected: 0 }))})`);
    const lockedOne = await evaluate<{ hasMore: boolean; hasDelete: boolean }>(`({
      hasMore: !!${LINE}?.querySelector("button[aria-haspopup=menu]"),
      hasDelete: !!${LINE}?.querySelector("button.version-delete"),
    })`);
    expect(!lockedOne.hasMore && !lockedOne.hasDelete, `locked copy with 1 untimed version showed More or Delete: ${js(lockedOne)}`);
  });

  // ------------------------------------------------------------------ P19 version More anchor does not shrink
  await test("P19 version More anchor does not shrink", async () => {
    await setPhone(360);
    await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [TIMED_V1, GIG_TAKE], selected: 0 }))})`);
    const anchorFlexShrink = await evaluate<string>(`(() => {
      const anchor = ${MORE_BTN}?.closest(".menu-anchor");
      return anchor ? getComputedStyle(anchor).flexShrink : "";
    })()`);
    expect(anchorFlexShrink === "0", `.song-line > .menu-anchor flexShrink is ${js(anchorFlexShrink)}, want "0" (teach.css rule must apply)`);

    // What the player sees: on the fullest line (own song, and a locked copy with its lock) at 360px, More keeps its
    // 48px box inside its anchor and inside the line, beside the pill, and nothing covers its centre.
    for (const [id, label] of [[PORCH, "own song"], [COPY, "locked copy"]] as const) {
      await freshPhone(`#/song/${id}`, `localStorage.setItem(${js(VERSIONS_KEY(id))}, ${js(js({ versions: id === COPY ? [COPY_V1, COPY_V2] : [TIMED_V1, GIG_TAKE], selected: 0 }))})`);
      const fit = await evaluate<{ ok: boolean; reason?: string; more?: number; anchor?: number; lineRight?: number; moreRight?: number; overlap?: boolean; hit?: boolean }>(`(() => {
        const line = ${LINE};
        const more = ${MORE_BTN};
        const anchor = more?.closest(".menu-anchor");
        const group = ${PILL_GROUP};
        if (!line || !more || !anchor || !group) return { ok: false, reason: "missing line, More, its anchor or the pill" };
        const lr = line.getBoundingClientRect();
        const mr = more.getBoundingClientRect();
        const ar = anchor.getBoundingClientRect();
        const pr = group.getBoundingClientRect();
        const centre = document.elementFromPoint(mr.left + mr.width / 2, mr.top + mr.height / 2);
        return {
          ok: true,
          more: mr.width,
          anchor: ar.width,
          lineRight: lr.right,
          moreRight: mr.right,
          overlap: mr.right > pr.left + 0.5 && pr.right > mr.left + 0.5,
          hit: !!centre && more.contains(centre),
        };
      })()`);
      expect(fit.ok, `${label}: ${fit.reason}`);
      if (!fit.ok) continue;
      expect(fit.more! >= 47.5 && fit.anchor! >= fit.more! - 0.5, `${label} at 360px: More squeezed out of its anchor (More ${fit.more}px, anchor ${fit.anchor}px)`);
      expect(fit.moreRight! <= fit.lineRight! + 0.5 && fit.moreRight! <= 360.5, `${label} at 360px: More pokes past the line's edge (${js(fit)})`);
      expect(!fit.overlap && fit.hit, `${label} at 360px: More overlaps the pill or is covered (${js(fit)})`);
    }
  });

  // ------------------------------------------------------------------ Optional screenshots
  if (shots && failures === 0) {
    for (const w of [360, 390]) {
      await setPhone(w);
      for (const theme of ["day", "stage"] as const) {
        const tag = `${w}-${theme === "day" ? "light" : "dark"}`;
        // Own song with 3 versions: My version chosen, Original chosen, More open
        await freshPhone(`#/song/${PORCH}`, `localStorage.setItem(${js(VERSIONS_KEY(PORCH))}, ${js(js({ versions: [TIMED_V1, GIG_TAKE, MY_VERSION], selected: 1 }))})`);
        await evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await painted();
        await shoot(`pill-mine-${tag}`);

        await tapRadio("Original");
        await evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await painted();
        await shoot(`pill-original-${tag}`);

        await tapRadio("My version");
        await openMore();
        await evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await painted();
        await shoot(`more-three-${tag}`);
        await pressKey("Escape", "Escape", 27);

        // Locked song with versions
        await freshPhone(`#/song/${COPY}`, `localStorage.setItem(${js(VERSIONS_KEY(COPY))}, ${js(js({ versions: [COPY_V1, COPY_V2, COPY_V3], selected: 1 }))})`);
        await evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await painted();
        await shoot(`locked-versions-${tag}`);
      }
    }
    await evaluate(`document.documentElement.dataset.theme = "stage"`);
  }
} finally {
  await site.close();
}

if (failures > 0) {
  console.error(`${failures} version-pill check(s) failed`);
  process.exit(1);
}
console.log("check:version-pill ok: P1-P19, G1 and G3 passed");
