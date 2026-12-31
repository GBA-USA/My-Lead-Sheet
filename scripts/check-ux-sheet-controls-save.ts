import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import type { LibraryFile } from "../src/types.ts";
import { startApi } from "./api-session.ts";
import { existingPhoneScript, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { chordAnchors, type Row } from "./chord-anchors.ts";
import { openSite } from "./chrome.ts";
import { openMetronomeSheet } from "./metronome-page.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
execFileSync(join(root, "node_modules/.bin/tsc"), ["-p", "worker"], { cwd: root, stdio: "inherit" });

const seed = JSON.parse(readFileSync(join(root, "scripts/fixtures/seed-15.json"), "utf8")) as LibraryFile;
const CHAIN_BREAKER = 10;
const TAKE_ME_OUT = 5;
const WIDTHS = [390, 1280];
/** U3b took the metronome block (158.38 px at 390, 142.19 px at 1280 with its margin) off the card, above the chart. */
/** Re-measured in Chrome on Linux (the CI runner) after chordpro-codec removed the bass table above the chart. */
/**
 * p2-song-info moved the source line, Feel and How to play into the closed Song info row, so the chart starts higher.
 * The y values are the Linux CI reading of Deep verify run 46043279728, which check:ux-metronome-sheet works out from
 * the stylesheet too (199.30 at 390, 179.56 at 1280). x is unchanged.
 */
const FIRST_CHORD_IN_CARD: Record<number, { x: number; y: number }> = { 390: { x: 109.59, y: 199.3 }, 1280: { x: 121.59, y: 179.56 } };
const js = (value: unknown) => JSON.stringify(value);
const settle = (ms = 250) => new Promise((done) => setTimeout(done, ms));

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});
type Model = typeof import("../src/song-version.ts") & typeof import("../src/storage.ts");
let model: Model | null = null;
let missing = "";
try {
  const built = await bundle({
    stdin: { contents: 'export * from "./src/song-version.ts"; export * from "./src/storage.ts";', resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "silent",
  });
  model = (await import(`data:text/javascript,${encodeURIComponent(built.outputFiles[0].text)}`)) as Model;
} catch (error) {
  missing = `the Save model does not build (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`;
}
const needModel = (): Model => {
  if (!model) throw new Failed(missing);
  return model;
};

class Failed extends Error {}
let failures = 0;
let problems: string[] = [];
const expect = (ok: boolean, detail: string) => {
  if (!ok) problems.push(detail);
  return ok;
};
async function test(name: string, run: () => Promise<void>) {
  problems = [];
  try {
    await run();
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }
  if (problems.length) failures += 1;
  console.log(problems.length ? `FAIL ${name}: ${problems.join("; ")}` : `ok   ${name}`);
}

const marks = (...at: [number, number][]) => at.map(([time, progress]) => ({ at: time, progress }));
const TAUGHT = { name: "V1", bpm: 78, marks: marks([0, 0], [12.5, 0.2], [30, 0.2], [190, 1]) };
const TEMPO_MAPPED = { ...TAUGHT, name: "Slow intro", tempo: [{ at: 0, bpm: 72 }, { at: 40, bpm: 78 }] };
const LEARNED_V2 = {
  name: "V2",
  bpm: 76,
  marks: marks([0, 0], [188.4, 1]),
  tempo: [{ at: 0, bpm: 76 }],
  learned: { beatsPerBar: 4, downbeat: 1.92, beats: [1.92, 2.71, 3.5, 4.29], sections: [{ heading: "VERSE 1", at: 0, heard: ["G", null, "C"] }, { heading: "CHORUS", at: 42.1 }], vocals: [{ start: 3.1, end: 20.4 }] },
};
const LEARNED = { name: "V1", bpm: 78, marks: marks([0, 0], [3, 0], [197, 1]), learned: { beatsPerBar: 4, downbeat: 3, beats: [3, 3.77], sections: [{ heading: "INTRO", at: 3 }], vocals: [] } };
const SUNDAY = { name: "Sunday", bpm: 78, marks: marks([0, 0], [40, 0.2], [205, 1]) };

const STAND_INS = `(() => {
  window.__errors = [];
  addEventListener("error", (event) => window.__errors.push(String(event.message)));
  addEventListener("unhandledrejection", (event) => window.__errors.push(String(event.reason)));
  Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => ({ getTracks: () => [{ stop() {} }] }) });
  AudioContext.prototype.createMediaStreamSource = () => ({ connect() {} });
  AudioContext.prototype.createScriptProcessor = function () {
    return (window.__mic = { rate: this.sampleRate, connect() {}, onaudioprocess: null });
  };
  window.__playSong = (parts) => {
    const { rate } = window.__mic;
    const beat = 0.5;
    const beats = parts * 8 * 4;
    const samples = new Float32Array(Math.round((2 + beats * beat + 2) * rate));
    for (let k = 0; k < beats; k++) {
      const from = Math.round((2 + k * beat) * rate);
      const loud = [0.2, 0.5, 0.3, 0.6][Math.floor(k / 32) % 4];
      for (let i = 0; i < 0.3 * rate; i++) samples[from + i] += loud * Math.sin((2 * Math.PI * 60 * i) / rate) * Math.exp(-i / (0.08 * rate));
    }
    for (let at = 0; at < samples.length; at += 4096) {
      const chunk = samples.subarray(at, at + 4096);
      window.__mic.onaudioprocess({ inputBuffer: { getChannelData: () => chunk } });
    }
  };
})()`;

let apiBase = "";
const site = await openSite(root, "check-ux-sheet-controls-save", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
const evaluate = <T>(expression: string) => site.evaluate<T>(expression);

async function until(expression: string, what: string, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await evaluate<boolean>(expression)) return;
  throw new Failed(`timed out waiting for ${what} at ${await evaluate<string>("location.hash")}`);
}
const HEADER = `document.querySelector(".shell-header")`;
const CONTROLS = `document.querySelector(".controls")`;
const DIALOG = `document.querySelector("[role=dialog]")`;
const buttonIn = (scope: string, text: string) =>
  `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => (b.textContent.trim() === ${js(text)} || b.getAttribute("aria-label") === ${js(text)}) && b.getClientRects().length > 0)`;
const has = (text: string, scope = "document") => evaluate<boolean>(`!!${buttonIn(scope, text)}`);
async function tap(text: string, scope = "document") {
  const found = await evaluate<boolean>(`(() => { const el = ${buttonIn(scope, text)}; if (!el || el.disabled) return false; el.click(); return true; })()`);
  if (!found) throw new Failed(`no ${text} to tap at ${await evaluate<string>("location.hash")}`);
  await settle();
}
const keyName = () => evaluate<string>(`document.querySelector(".controls .key-name")?.textContent?.trim() ?? ""`);
const stored = (key: string) => evaluate<string | null>(`localStorage.getItem(${js(key)})`);
const VERSIONS = `leadSheetsScrollVersions.${CHAIN_BREAKER}`;
const DRAFT = `leadSheetsSongDraft.${CHAIN_BREAKER}`;
const REF = `local/${CHAIN_BREAKER}` as const;
/** Copies the phone's stored drafts into the node store, so `loadDraft` reads what the phone holds whatever the key shape. Returns their keys. */
async function phoneDrafts() {
  const entries = await evaluate<[string, string][]>(`Object.entries(localStorage).filter(([key]) => key.startsWith("leadSheetsSongDraft"))`);
  store.clear();
  for (const [key, value] of entries) store.set(key, value);
  return entries.map(([key]) => key);
}
/** Puts the node store's drafts on the phone in place of its own. */
async function putDrafts() {
  const mine = [...store];
  const theirs = await evaluate<string[]>(`Object.keys(localStorage).filter((key) => key.startsWith("leadSheetsSongDraft"))`);
  await evaluate(`${theirs.map((key) => `localStorage.removeItem(${js(key)})`).join("; ")}; ${mine.map(([key, value]) => `localStorage.setItem(${js(key)}, ${js(value)})`).join("; ")}; 0`);
}
const chip = () => evaluate<string>(`document.querySelector(".shell-header .version-pill [role=radio][aria-checked=true]")?.textContent?.trim() ?? ""`);
const saveShown = () => has("Save", HEADER);
const revertShown = () => has("Revert", HEADER);
const scrollOn = () => evaluate<boolean>(`!!document.querySelector(".scroll-pill")?.textContent.includes("On")`);

async function load(hash: string) {
  await site.send("Page.navigate", { url: `${origin}/${hash}` });
  await until(`location.hash === ${js(hash.split("?")[0])} || location.hash === ${js(hash)}`, `the address ${hash}`);
  await site.send("Page.reload");
  await until(`!!document.querySelector(".shell-header") && document.readyState === "complete"`, `${hash} to load`, 15000);
  await evaluate(`document.fonts.ready.then(() => true)`);
  await settle(400);
}
/**
 * Re-pin (signin-wall-on): the Worker requires an account, so until `newAccounts` is turned off each fresh phone is signed in to
 * a new password account (`pat`), so no backup of an earlier case comes back to it; `setup` may read `pat` once it is made.
 */
let newAccounts = true;
let patCount = 0;
let pat: Awaited<ReturnType<typeof signIn>>;
let PAT_DRAFT = "";
async function freshPhone(hash = `#/song/${CHAIN_BREAKER}`, setup: string | (() => string) = "") {
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`document.readyState === "complete"`, "the page");
  if (newAccounts) {
    patCount += 1;
    pat = await signIn(`Pat Player ${patCount}`, `patplayer${patCount}`);
    PAT_DRAFT = `${DRAFT}.${pat.userId}`;
  }
  // The phone of a player from before the starter songs: it holds the 15, and `pat` signed in on it before.
  const mark = newAccounts ? `localStorage.setItem("leadSheetsSignedIn", ${js(pat.userId)});` : "";
  await evaluate(`localStorage.clear(); ${await existingPhoneScript()}; ${mark} ${typeof setup === "function" ? setup() : setup}`);
  await evaluate(`localStorage.setItem("leadSheetsTextScale", "1")`);
  await load(hash);
}
async function go(hash: string) {
  await evaluate(`location.hash = ${js(hash)}`);
  await settle(400);
}
const width = async (pixels: number) => site.send("Emulation.setDeviceMetricsOverride", { width: pixels, height: pixels < 600 ? 844 : 800, deviceScaleFactor: 2, mobile: pixels < 600 });
const QUESTION = `[...document.querySelectorAll("[role=dialog]")].find((d) => d.querySelector("h2")?.textContent.trim() === "Save this as your version?")`;
const asked = () => evaluate<boolean>(`!!${QUESTION}`);
async function leaveAndAnswer(answer: "Save" | "Don't save", to = "#/songs") {
  await go(to);
  await until(`!!${QUESTION}`, "the question after leaving the song");
  await tap(answer, QUESTION);
}
async function openChooser() {
  await tap("Scroll settings", CONTROLS);
  await until(`!!${DIALOG}`, "the Scroll sheet");
  await tap("Learn this song", DIALOG);
  await until(`${DIALOG}?.querySelector("h2")?.textContent === "Learn this song"`, "the Learn chooser");
}
const chooserRows = () =>
  evaluate<{ text: string; disabled: boolean }[]>(`[...(${DIALOG}?.querySelectorAll(".learn-row") ?? [])].map((row) => ({ text: row.innerText.replace(/\\s+/g, " ").trim(), disabled: !!row.querySelector("button")?.disabled }))`);
const boxes = (selector: string) =>
  evaluate<{ name: string; group: number; x: number; y: number; w: number; h: number }[]>(`(() => {
    const groups = [...document.querySelectorAll("[role=group], [role=radiogroup]")];
    return [...document.querySelectorAll(${js(selector)})].filter((el) => el.getClientRects().length > 0).map((el) => { const r = el.getBoundingClientRect(); return { name: el.getAttribute("aria-label") || el.textContent.trim(), group: groups.indexOf(el.closest("[role=group], [role=radiogroup]")), x: r.x, y: r.y, w: r.width, h: r.height }; });
  })()`);
const SONG_CONTROLS = ".controls button, .controls input, .shell-header .text-size button, .shell-header .song-line button";

async function signIn(name: string, handle: string) {
  const player = await passwordPlayer(base, origin, name, handle);
  const [cookieName, cookieValue] = player.cookie.split(/=(.*)/s);
  await site.send("Network.setCookie", { name: cookieName, value: cookieValue, url: origin, httpOnly: true, secure: true, sameSite: "Lax" });
  return player;
}

try {
  await width(390);
  await site.send("Page.enable");
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: STAND_INS });
  // Re-pin (signin-wall-on): the sheet cases run on a phone that holds a session (freshPhone signs in a new Pat; a cleared phone's
  // launch probe signs it back in); its drafts are Pat's, under the account's key, where a signed-out phone's were unsuffixed.

  await test("Delete on the only version hides the pill", async () => {
    await freshPhone();
    await tap("Transpose up", CONTROLS);
    await leaveAndAnswer("Save");
    await go(`#/song/${CHAIN_BREAKER}`);
    await tap("Delete", HEADER);
    await tap("Delete", HEADER);
    expect((await chip()) === "", `the pill still reads ${await chip()}`);
    const left = JSON.parse((await stored(VERSIONS)) ?? "{}");
    expect((left.versions ?? []).length === 0, `versions are still stored: ${js(left)}`);
  });

  await test("old `leadSheetsScrollVersions` rows load as versions and still scroll", async () => {
    const { loadSongVersions } = needModel();
    store.clear();
    store.set("leadSheetsScrollVersions.13", js({ versions: [TAUGHT, TEMPO_MAPPED, LEARNED_V2], selected: 2 }));
    const old = loadSongVersions("local/13");
    expect(old.selected === 2 && old.versions.map((version) => version.name).join() === "V1,Slow intro,V2", `names or selection lost: ${js(old)}`);
    expect(old.versions.every((version) => version.semitones === null && version.bpm === null && version.scrollPercent === null && version.notation === null), "an old row has attributes set");
    const likely = (chords: (string | null)[]) => chords.map((chord) => ({ chord, band: "likely" }));
    const learnedV2 = { ...LEARNED_V2.learned, sections: [{ heading: "VERSE 1", at: 0, heard: likely(["G", null, "C"]) }, { heading: "CHORUS", at: 42.1 }] };
    expect(js(old.versions[1].plan) === js({ bpm: 78, marks: TAUGHT.marks, tempo: TEMPO_MAPPED.tempo }) && js(old.versions[2].learned) === js(learnedV2), `an old row's timing or learned part changed: ${js(old.versions[2].learned)}`);
    expect(store.get("leadSheetsScrollVersions.13") === js({ versions: [TAUGHT, TEMPO_MAPPED, LEARNED_V2], selected: 2 }), "reading rewrote the old rows");
    await freshPhone(`#/song/${CHAIN_BREAKER}`, `localStorage.setItem(${js(VERSIONS)}, ${js(js({ versions: [LEARNED], selected: 0 }))})`);
    expect((await chip()) === "My version", `the pill reads ${await chip()}`);
    await evaluate(`document.querySelector(".scroll-pill").click()`);
    await settle(1500);
    const top = await evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
    expect((await scrollOn()) && top > 0, `the old learned version does not scroll (on ${await scrollOn()}, top ${top})`);
    await evaluate(`document.querySelector(".scroll-pill").click()`);
    expect(!(await saveShown()), "playing an old version shows Save");
    const oldHeard = { ...LEARNED.learned, sections: [{ heading: "VERSE 1", at: 3, heard: ["C", null] }] };
    const heardRow = async () => {
      await evaluate(`document.querySelector(".scroll-pill")?.click()`);
      await settle(800);
      const shown = await evaluate<boolean>(`!!document.getElementById("chord-section")?.textContent.includes("Heard")`);
      await evaluate(`document.querySelector(".scroll-pill")?.click()`);
      return shown;
    };
    await freshPhone(`#/song/${CHAIN_BREAKER}`, `localStorage.setItem(${js(VERSIONS)}, ${js(js({ versions: [{ ...LEARNED, learned: oldHeard }], selected: 0 }))})`);
    expect(await heardRow(), "an old version's heard bars, a not-sure bar included, draw no Heard row");
    const draft = { semitones: 0, bpm: null, scrollPercent: 100, notation: "chords", plan: { bpm: LEARNED.bpm, marks: LEARNED.marks }, learned: oldHeard };
    await freshPhone(`#/song/${CHAIN_BREAKER}`, () => `localStorage.setItem(${js(PAT_DRAFT)}, ${js(js(draft))})`);
    const opened = { heard: await heardRow(), broken: await evaluate<string>(`document.querySelector(".missing")?.textContent ?? ""`), asks: false };
    await go("#/songs");
    opened.asks = await asked();
    expect(opened.asks && opened.heard && opened.broken === "", `an old build's unsaved learned draft does not open as a change that asks on leaving and play its Heard row: ${js(opened)}`);
    await freshPhone(`#/song/${CHAIN_BREAKER}`, () => `localStorage.setItem(${js(PAT_DRAFT)}, ${js(js(draft))})`);
    await leaveAndAnswer("Save");
    const kept = JSON.parse((await stored(VERSIONS)) ?? "{}").versions?.[0]?.learned?.sections?.[0]?.heard;
    expect(js(kept) === js(["C", null]), `Save of the old draft stored heard bars ${js(kept)}, not the names a build from before colors reads`);
  });

  await test("the draft is per account on a shared phone", async () => {
    const { loadDraft, saveDraft } = needModel();
    store.clear();
    const ref = `local/${CHAIN_BREAKER}` as const;
    await freshPhone();
    const original = await keyName();
    await tap("Transpose up", CONTROLS);
    await tap("Transpose up", CONTROLS);
    await tap("Transpose up", CONTROLS);
    const moved = await keyName();
    // Re-pin (signin-wall-on): a phone in use is signed in (Pat), so the phone's own draft is Pat's, not the signed-out entry.
    const mine = await stored(PAT_DRAFT);
    store.set(PAT_DRAFT, mine ?? "");
    const draft = loadDraft(pat.userId, ref);
    expect(draft?.semitones === 3, `Pat's draft reads ${js(draft)}`);
    expect(saveDraft("user-a", ref, draft) && loadDraft("user-b", ref) === null && loadDraft("user-a", ref)?.semitones === 3, "account B sees account A's draft, or A lost it");
    expect(loadDraft(pat.userId, ref)?.semitones === 3 && loadDraft(null, ref) === null, "account A's save replaced Pat's draft, or wrote the signed-out entry");
    store.clear();
    saveDraft("user-b", ref, draft);
    await putDrafts();
    await load(`#/song/${CHAIN_BREAKER}`);
    expect((await keyName()) === original, `Pat's phone shows another account's draft (${await keyName()}, not ${original})`);
    await evaluate(`localStorage.setItem(${js(PAT_DRAFT)}, ${js(mine)})`);
    await load(`#/song/${CHAIN_BREAKER}`);
    expect((await keyName()) === moved && (await stored(PAT_DRAFT)) !== null, `Pat's draft is gone (${await keyName()}, not ${moved})`);
  });

  await test("a take's Done and a learn review's Save land in the draft, not in storage, until Save in the question", async () => {
    await freshPhone();
    await openChooser();
    await tap("Learn by user", DIALOG);
    await until(`!!document.querySelector(".teach-bar")`, "the take bar");
    await settle(1200);
    await tap("Done", `document.querySelector(".teach-bar")`);
    expect((await stored(VERSIONS)) === null, "Done stored a version");
    expect((await stored(PAT_DRAFT)) !== null && !(await evaluate<boolean>(`!!${DIALOG}`)), "Done opened a sheet or left no draft");
    await leaveAndAnswer("Save");
    const taught = JSON.parse((await stored(VERSIONS)) ?? "{}");
    expect(taught.versions?.[0]?.name === "My version" && (taught.versions?.[0]?.marks?.length ?? 0) >= 2, `Save in the question stored ${js(taught)}`);

    await freshPhone(`#/song/${CHAIN_BREAKER}`);
    await openChooser();
    await tap("Learn by listen", DIALOG);
    await until(`!!document.querySelector(".learn")`, "the Learn sheet");
    const ways = await evaluate<string[]>(`[...document.querySelectorAll(".learn :is(input, button)")].map((el) => el.getAttribute("aria-label") ?? el.textContent.trim())`);
    expect(js(ways) === js(["Pick the song's file", "Listen with the mic", "Cancel"]), `Learn by listen opened on ${js(ways)}, not its two ways in with the file first and Cancel`);
    await settle(250);
    expect(await evaluate<boolean>(`!window.__mic`), "the mic was asked for before the player picked it");
    await tap("Listen with the mic", `document.querySelector(".learn")`);
    await until(`!!window.__mic`, "the mic");
    await evaluate(`window.__playSong(document.querySelectorAll(".chart-heading").length)`);
    await tap("Stop", `document.querySelector(".learn")`);
    await until(`!!document.querySelector(".learn-sections")`, "the Review");
    await tap("Save", `document.querySelector(".learn")`);
    expect((await stored(VERSIONS)) === null && (await stored(`leadSheetsSongData.${CHAIN_BREAKER}`)) === null, "the review's Save stored something");
    expect((await stored(PAT_DRAFT)) !== null && !(await evaluate<boolean>(`!!document.querySelector(".learn")`)), "the review's Save left the sheet open or left no draft");
    await leaveAndAnswer("Save");
    const heard = JSON.parse((await stored(VERSIONS)) ?? "{}");
    expect(heard.versions?.[0]?.name === "My version" && !!heard.versions?.[0]?.learned, `Save in the question stored ${js(heard)}`);
  });

  await test("changing the metronome bpm, the scroll speed or Notes | Nashville is applied and lands in the draft, and Save in the question keeps all three in the new version", async () => {
    await freshPhone();
    const inMetronome = async <T>(run: () => Promise<T>) => {
      await openMetronomeSheet(site);
      const out = await run();
      await tap("Close", DIALOG);
      return out;
    };
    const bpm = () => inMetronome(() => evaluate<string>(`${DIALOG}.querySelector("input[aria-label='Metronome speed in bpm']").value`));
    const percent = async () => {
      await tap("Scroll settings", CONTROLS);
      const shown = await evaluate<string>(`${DIALOG}?.querySelector(".percent")?.textContent?.trim() ?? ""`);
      await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
      await settle();
      return shown;
    };
    const notation = () => evaluate<string>(`document.querySelector("[role=radiogroup][aria-label='Chord view'] [aria-checked=true]")?.textContent ?? ""`);
    const start = { bpm: await bpm(), percent: await percent(), notation: await notation() };
    const draftNow = async () => JSON.parse((await stored(PAT_DRAFT)) ?? "null") as { bpm: number | null; scrollPercent: number; notation: string } | null;
    await inMetronome(() => tap("Faster metronome", DIALOG));
    const metronome = await draftNow();
    expect(metronome !== null && String(metronome.bpm) !== start.bpm && (await bpm()) === String(metronome.bpm), `a metronome change is not applied or not in the draft: ${js(metronome)}`);
    await tap("Scroll settings", CONTROLS);
    await tap("Scroll faster", DIALOG);
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
    await settle();
    const scroll = await draftNow();
    expect(scroll !== null && scroll.scrollPercent !== metronome?.scrollPercent && (await percent()) !== start.percent, `a scroll speed change is not applied or not in the draft: ${js(scroll)}`);
    await tap("Nashville", CONTROLS);
    const nashville = await draftNow();
    expect(nashville?.notation === "nashville" && (await notation()) !== start.notation, `Notes | Nashville is not applied or not in the draft: ${js(nashville)}`);
    await inMetronome(() => tap("Faster metronome", DIALOG));
    await tap("Scroll settings", CONTROLS);
    await tap("Scroll faster", DIALOG);
    await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
    await settle();
    const changed = { bpm: await bpm(), percent: await percent(), notation: await notation() };
    expect(changed.bpm !== start.bpm && changed.percent !== start.percent && changed.notation !== start.notation, `not all three changed: ${js({ start, changed })}`);
    await leaveAndAnswer("Save");
    await go(`#/song/${CHAIN_BREAKER}`);
    await tap("Original", HEADER);
    const back = { bpm: await bpm(), percent: await percent(), notation: await notation() };
    expect(js(back) === js(start), `Original shows ${js(back)}, not ${js(start)}`);
    await tap("My version", HEADER);
    const again = { bpm: await bpm(), percent: await percent(), notation: await notation() };
    expect(js(again) === js(changed) && (await stored(PAT_DRAFT)) === null, `picking My version shows ${js(again)}, not ${js(changed)}`);
  });

  for (const pixels of WIDTHS) {
    await width(pixels);
    const at = ` (${pixels} px)`;

    await test(`the song screen has two control rows and the header holds A− A+${at}`, async () => {
      await freshPhone();
      const rows = await evaluate<number>(`new Set([...document.querySelectorAll(".controls button, .controls input, .controls [role=group]")].filter((el) => el.getClientRects().length).map((el) => { const r = el.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })).size`);
      const wantRows = pixels < 430 ? 3 : 2;
      expect(rows === wantRows, `the controls sit on ${rows} rows (want ${wantRows})`);
      expect((await has("Smaller text", HEADER)) && (await has("Larger text", HEADER)), "A− A+ are not in the header");
      expect(!(await has("Smaller text", CONTROLS)) && !(await has("Original Key")), "A− or an Original Key button is still in the rows");
    });

    await test(`Key −, +, and a tap on the readout return to the original key${at}`, async () => {
      await freshPhone();
      const original = await keyName();
      await tap("Transpose down", CONTROLS);
      const down = await keyName();
      await tap("Transpose up", CONTROLS);
      await tap("Transpose up", CONTROLS);
      const up = await keyName();
      expect(down !== original && up !== original && up !== down, `the key read ${original}, ${down}, ${up}`);
      await evaluate(`document.querySelector(".controls button.key-readout").click()`);
      await settle();
      expect((await keyName()) === original, `the readout tap went to ${await keyName()}, not ${original}`);
    });

    await test(`the Scroll pill starts and stops the scroll and the caret opens the Scroll sheet without starting it${at}`, async () => {
      await freshPhone();
      await tap("Scroll settings", CONTROLS);
      const sheet = await evaluate<string>(`${DIALOG}?.querySelector("h2")?.textContent ?? ""`);
      expect(sheet === "Scroll" && !(await scrollOn()), `the caret opened ${js(sheet)} and the scroll is on: ${await scrollOn()}`);
      expect((await has("Scroll slower", DIALOG)) && (await has("Scroll faster", DIALOG)) && (await has("Learn this song", DIALOG)), "the Scroll sheet lacks speed or Learn this song");
      await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
      await settle();
      expect(!(await evaluate<boolean>(`!!${DIALOG}`)), "Escape left the Scroll sheet open");
      await evaluate(`document.querySelector(".scroll-pill").click()`);
      await settle(1200);
      const top = await evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
      expect((await scrollOn()) && top > 0, `the pill did not start the scroll (top ${top})`);
      await evaluate(`document.querySelector(".scroll-pill").click()`);
      await settle();
      expect(!(await scrollOn()), "the pill did not stop the scroll");
    });

    await test(`no Timing picker exists on a song without versions, and the pill and More select, rename, retime and delete a version${at}`, async () => {
      await freshPhone();
      const timing = await evaluate<number>(`[...document.querySelectorAll("button")].filter((b) => /^Timing/.test(b.textContent.trim())).length`);
      expect(timing === 0 && (await chip()) === "", `a song with no versions shows a Timing control or a pill (${await chip()})`);
      await freshPhone(`#/song/${CHAIN_BREAKER}`, `localStorage.setItem(${js(VERSIONS)}, ${js(js({ versions: [LEARNED, SUNDAY], selected: 0 }))})`);
      await tap("More version options", HEADER);
      const items = await evaluate<string[]>(`[...document.querySelectorAll("[role=menu] [role^=menuitem]")].map((el) => el.textContent.trim())`);
      expect(js(items) === js(["✓ V1 · learned", "Sunday", "Rename", "Edit tempo", "Delete"]), `the list reads ${js(items)}`);
      const inside = await evaluate<boolean>(`(() => { const r = document.querySelector("[role=menu]").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`);
      expect(inside, "the list runs off the screen");
      const ticked = async () => {
        await tap("More version options", HEADER);
        const on = await evaluate<string[]>(`[...document.querySelectorAll("[role=menu] [role=menuitemradio][aria-checked=true]")].map((el) => el.textContent.trim())`);
        await evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
        await settle();
        return js(on);
      };
      await tap("Sunday");
      expect((await chip()) === "My version" && JSON.parse((await stored(VERSIONS)) ?? "{}").selected === 1, `picking Sunday left the pill at ${await chip()}`);
      const sunday = await ticked();
      expect(sunday === js(["✓ Sunday"]), `picking Sunday ticks ${sunday} in More`);
      await tap("More version options", HEADER);
      await tap("Rename");
      await until(`document.activeElement?.getAttribute("aria-label") === "Version name"`, "the rename field");
      await evaluate(`document.execCommand("selectAll")`);
      await site.send("Input.insertText", { text: "Gig" });
      await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await settle();
      expect((await chip()) === "My version" && JSON.parse((await stored(VERSIONS)) ?? "{}").versions?.[1]?.name === "Gig", `Rename left the pill at ${await chip()}`);
      const gig = await ticked();
      expect(gig === js(["✓ Gig"]), `Rename ticks ${gig} in More`);
      await tap("More version options", HEADER);
      await tap("Edit tempo");
      const opening = await evaluate<string>(`${DIALOG}?.querySelector("input[aria-label='Opening BPM']")?.value ?? ""`);
      expect(opening === "78", `the tempo sheet shows ${opening}, not the version's 78`);
      const fits = await evaluate<boolean>(`(() => { const d = ${DIALOG}.getBoundingClientRect(); return d.x >= 0 && d.right <= innerWidth && d.y >= 0; })()`);
      expect(fits, "the tempo sheet runs off the screen");
      await evaluate(`(() => {
        const input = ${DIALOG}.querySelector("input[aria-label='Opening BPM']");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "90");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      })()`);
      await tap("Save", DIALOG);
      const retimed = JSON.parse((await stored(VERSIONS)) ?? "{}").versions?.[1];
      expect(js(retimed?.tempo) === js([{ at: 0, bpm: 90 }]), `Edit tempo stored ${js(retimed)}`);
      await tap("More version options", HEADER);
      await tap("Delete");
      expect(await has("Cancel", HEADER), "Delete does not ask first");
      await tap("Delete", HEADER);
      const after = JSON.parse((await stored(VERSIONS)) ?? "{}");
      expect(js(after.versions?.map((version: { name: string }) => version.name)) === js(["V1"]) && after.selected === null && (await chip()) === "Original", `Delete left ${js(after)} and the pill at ${await chip()}`);
    });

    await test(`Learn this song shows three rows, Learn by user greyed without length and BPM${at}`, async () => {
      await freshPhone();
      await openChooser();
      const rows = await chooserRows();
      expect(rows.length === 3 && rows[0].text.startsWith("Learn by listen") && rows[1].text.startsWith("Learn by user") && rows[2].text.includes("Find BPM") && rows.every((row) => !row.disabled), `the chooser rows read ${js(rows)}`);
      await freshPhone(`#/song/${TAKE_ME_OUT}`);
      await openChooser();
      const greyed = await chooserRows();
      expect(greyed[1]?.disabled === true && greyed[1].text.includes("Needs the song's length and BPM") && !greyed[0]?.disabled, `with no tempo the rows read ${js(greyed)}`);
    });

    await test(`Find BPM opens the finder and Cancel returns to the sheet${at}`, async () => {
      await freshPhone();
      await openChooser();
      await tap("Find BPM", DIALOG);
      expect(await evaluate<boolean>(`!!${DIALOG}?.querySelector("[role=group][aria-label='Find BPM']")`), "Find BPM opened no finder");
      await tap("Cancel", `${DIALOG}?.querySelector("[role=group][aria-label='Find BPM']")`);
      expect(!(await evaluate<boolean>(`!!document.querySelector("[role=group][aria-label='Find BPM']")`)) && (await evaluate<string>(`${DIALOG}?.querySelector("h2")?.textContent ?? ""`)) === "Learn this song", "Cancel did not return to the chooser");
    });

    await test(`every control is 48 px with 8 px gaps${at}`, async () => {
      await freshPhone(`#/song/${CHAIN_BREAKER}`, `localStorage.setItem(${js(VERSIONS)}, ${js(js({ versions: [SUNDAY], selected: 0 }))})`);
      await tap("Transpose up", CONTROLS);
      const found = await boxes(SONG_CONTROLS);
      const small = found.filter((box) => box.h < 47.5 || box.w < 47.5);
      expect(found.length >= 10 && small.length === 0, `under 48 px: ${js(small.map((box) => `${box.name} ${Math.round(box.w)}x${Math.round(box.h)}`))} of ${found.length}`);
      const tight: string[] = [];
      for (const a of found) for (const b of found) {
        if (a === b || (a.group >= 0 && a.group === b.group) || Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) > 4 || b.x < a.x) continue;
        const gap = b.x - (a.x + a.w);
        if (gap < 7.5) tight.push(`${a.name} | ${b.name} ${gap.toFixed(1)}`);
      }
      expect(tight.length === 0, `gaps under 8 px: ${js(tight)}`);
    });

    await test(`the chart's first chord stays at the same x and y as before the regroup${at}`, async () => {
      await freshPhone();
      const rows = await evaluate<number>(`new Set([...document.querySelectorAll(".controls button, .controls [role=group]")].filter((el) => el.getClientRects().length).map((el) => Math.round(el.getBoundingClientRect().top))).size`);
      const wantRows = pixels < 430 ? 3 : 2;
      expect(rows === wantRows, `the rows are not regrouped (${rows} rows, want ${wantRows})`);
      const first = await evaluate<{ x: number; y: number; row: Row }>(`(() => {
        const sheet = document.querySelector("article.sheet").getBoundingClientRect();
        const pair = document.querySelector(".chart .pair");
        const chords = pair.querySelector(".chords");
        const lyrics = pair.querySelector(".lyrics");
        const range = (node, from, to) => { const r = document.createRange(); r.setStart(node, from); r.setEnd(node, to); return r.getBoundingClientRect(); };
        const text = chords.textContent;
        const lyric = lyrics.textContent;
        const left = lyrics.getBoundingClientRect().left;
        const advance = range(lyrics.firstChild, 0, lyric.length).width / lyric.length;
        const at = [...text.matchAll(/\\S+/g)].map((chord) => Math.round((range(chords.firstChild, chord.index, chord.index + 1).left - left) / advance));
        const glyph = range(chords.firstChild, text.search(/\\S/), text.search(/\\S/) + 1);
        return { x: glyph.left - sheet.left, y: glyph.top - sheet.top, row: { chords: text, lyrics: lyric, at } };
      })()`);
      const want = FIRST_CHORD_IN_CARD[pixels];
      expect(Math.abs(first.x - want.x) < 0.5 && Math.abs(first.y - want.y) < 0.5, `the first chord sits at ${first.x.toFixed(2)},${first.y.toFixed(2)} in the card, not ${want.x},${want.y}`);
      const song = seed.songs.find((each) => each.id === CHAIN_BREAKER)!;
      const line = song.body.flatMap((section) => section.lines).find((each) => each.chords !== undefined && each.lyrics !== undefined)!;
      expect(chordAnchors([first.row])[0] === chordAnchors([{ chords: line.chords!, lyrics: line.lyrics }])[0], `the first chord moved off its syllable: ${chordAnchors([first.row])[0]}`);
    });

    await test(`the pill and More are 48 px and never cover the title${at}`, async () => {
      await freshPhone(`#/song/${CHAIN_BREAKER}`, `localStorage.setItem(${js(VERSIONS)}, ${js(js({ versions: [{ ...SUNDAY, name: "Sunday morning gig take with the whole band" }], selected: 0 }))})`);
      await tap("Transpose up", CONTROLS);
      const found = await boxes(".shell-header .song-line button");
      const named = found.map((box) => box.name).join(" | ");
      expect(found.length === 3 && found.every((box) => box.h >= 47.5 && box.w >= 47.5), `the version controls measure ${js(found.map((box) => `${box.name.slice(0, 12)} ${Math.round(box.w)}x${Math.round(box.h)}`))}`);
      expect(found.every((box) => box.x >= 0 && box.x + box.w <= pixels), `a header button runs off the screen: ${named}`);
      const titles = await evaluate<string[]>(`[".shell-header .shell-title", ".sheet .sheet-name"].filter((selector) => {
        const el = document.querySelector(selector);
        const r = el.getBoundingClientRect();
        return [0.1, 0.5, 0.9].some((across) => !el.contains(document.elementFromPoint(r.left + r.width * across, r.top + r.height / 2)));
      })`);
      expect(titles.length === 0, `covered: ${js(titles)}`);
    });
  }

  newAccounts = false; // Re-pin (signin-wall-on): from here the cases sign in Sam (and Lou) themselves, as before.
  const sam = await signIn("Sam Rivera", "samrivera");
  const mike = await passwordPlayer(base, origin, "Mike", "mikebass");
  // Re-pin (signin-wall-on): a signed-out phone sits on the sign-in wall, so "another account has a draft" is shown with a second account
  // (Lou) on the same phone in place of signing out; Lou's draft is the entry that was the signed-out one.
  const lou = await passwordPlayer(base, origin, "Lou", "loukeys");
  const LOU_DRAFT = `${DRAFT}.${lou.userId}`;
  const asLou = async () => {
    const [name, value] = lou.cookie.split(/=(.*)/s);
    await site.send("Network.setCookie", { name, value, url: origin, httpOnly: true, secure: true, sameSite: "Lax" });
    await evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(lou.userId)})`);
  };
  await sam.call("/api/friends/request", { handle: mike.handle });
  await mike.call("/api/friends/accept", { userId: sam.userId });
  const signedIn = `localStorage.setItem("leadSheetsSignedIn", "1");`;
  const withCopies = (library: string) =>
    `${signedIn} const stored = ${library}; stored.songs.push(${js({ ...seed.songs.find((song) => song.id === CHAIN_BREAKER), id: 901, title: "Mike's Chain", copy: { id: "copy-dm", canSendOn: false, from: { name: "Mike" } } })}, ${js({ ...seed.songs.find((song) => song.id === CHAIN_BREAKER), id: 902, title: "Band Chain", copy: { id: "copy-band", canSendOn: true } })}); localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(stored));`;

  await test("a locked song (a DM copy and a band song) shows no Save, no Revert, no Send, and its transposition is gone after leaving", async () => {
    await freshPhone("#/songs", signedIn);
    const library = await stored("leadSheetsLibraryV2");
    await freshPhone("#/songs", withCopies(library ?? "{}"));
    for (const id of [901, 902]) {
      await go(`#/song/${id}`);
      await until(`!!document.querySelector(".sheet .sheet-name")`, `song ${id}`);
      expect(await evaluate<boolean>(`!!document.querySelector(".shell-header [aria-label=Locked]")`), `song ${id} shows no lock in the header`);
      const original = await keyName();
      await tap("Transpose up", CONTROLS);
      expect((await keyName()) !== original, `Transpose up does nothing on locked song ${id}`);
      expect(!(await saveShown()) && !(await revertShown()) && !(await has("Send", CONTROLS)), `locked song ${id} shows Save, Revert or Send`);
      expect((await evaluate<number>(`Object.keys(localStorage).filter((key) => key.startsWith("leadSheetsSongDraft.${id}")).length`)) === 0, `locked song ${id} stored a draft`);
      await go("#/songs");
      await go(`#/song/${id}`);
      expect((await keyName()) === original, `locked song ${id} kept ${await keyName()} after leaving`);
    }
    await go(`#/song/${CHAIN_BREAKER}`);
    expect(await has("Send", CONTROLS), "the player's own song has no Send on the row while signed in");
  });

  const noSignal = (on: boolean) => site.send("Network.setBlockedURLs", { urls: on ? ["*/api/*"] : [] });

  await test("signed in with /api/* unreachable at launch, the account's draft shows and nothing lands in the signed-out entry", async () => {
    await freshPhone(`#/song/${CHAIN_BREAKER}`, signedIn);
    await until(`!!${buttonIn(CONTROLS, "Send")}`, "the account to answer", 10000);
    await tap("Transpose up", CONTROLS);
    await tap("Transpose up", CONTROLS);
    const moved = await keyName();
    await noSignal(true);
    try {
      await load(`#/song/${CHAIN_BREAKER}`);
      expect((await keyName()) === moved && (await stored(`${DRAFT}.${sam.userId}`)) !== null, `with no signal the song opens in ${await keyName()}, not the account's draft ${moved}, and the account's draft is stored: ${(await stored(`${DRAFT}.${sam.userId}`)) !== null}`);
      await tap("Transpose down", CONTROLS);
      const keys = await phoneDrafts();
      const { loadDraft } = needModel();
      expect(keys.length === 1 && loadDraft(sam.userId, REF)?.semitones === 1 && loadDraft(null, REF) === null, `with no signal the change was stored under ${js(keys)} as ${js(loadDraft(sam.userId, REF))}, not under the account alone`);
    } finally {
      await noSignal(false);
    }
  });

  await test("a phone signed in by an older build, with /api/* unreachable at launch, keeps its change off the signed-out entry", async () => {
    await noSignal(true);
    try {
      await freshPhone(`#/song/${CHAIN_BREAKER}`, signedIn);
      const original = await keyName();
      await tap("Transpose up", CONTROLS);
      expect((await keyName()) !== original, `with no signal Transpose up left ${await keyName()}`);
      expect((await stored(DRAFT)) === null, `with no account to name, the change was stored as ${await stored(DRAFT)}`);
      await go("#/songs");
      expect(await asked(), "with no account to name, leaving the changed song does not ask, so the change was not kept");
    } finally {
      await noSignal(false);
    }
    await load(`#/song/${CHAIN_BREAKER}`);
    await until(`!!${buttonIn(CONTROLS, "Send")}`, "the account to answer", 10000);
    await phoneDrafts();
    expect(needModel().loadDraft(null, REF) === null, `the signed-out entry holds ${js(needModel().loadDraft(null, REF))} once the account answered`);
  });

  await test("a phone signed in by an older build keeps a change made before /api/me answers", async () => {
    const slow = createServer((request, response) => {
      const path = new URL(request.url ?? "/", "http://localhost").pathname;
      setTimeout(() => {
        const upstream = httpRequest(new URL(request.url ?? "/", base), { method: request.method, headers: { ...request.headers, host: new URL(base).host } }, (reply) => {
          response.writeHead(reply.statusCode ?? 502, reply.headers);
          reply.pipe(response);
        });
        upstream.on("error", () => response.destroy());
        request.pipe(upstream);
      }, path === "/api/me" ? 4000 : 0);
    });
    await new Promise<void>((done) => slow.listen(0, "127.0.0.1", done));
    apiBase = `http://127.0.0.1:${(slow.address() as AddressInfo).port}`;
    try {
      await freshPhone(`#/song/${CHAIN_BREAKER}`, signedIn);
      const original = await keyName();
      await tap("Transpose up", CONTROLS);
      const moved = await keyName();
      if (moved === original || (await stored("leadSheetsSignedIn")) !== "1") throw new Failed(`the account answered before the change (mark ${await stored("leadSheetsSignedIn")}, key ${moved})`);
      await until(`localStorage.getItem("leadSheetsSignedIn") === ${js(sam.userId)}`, "the account to answer", 10000);
      await settle(400);
      expect((await keyName()) === moved && (await stored(`${DRAFT}.${sam.userId}`)) !== null, `once the account answered the key reads ${await keyName()}, not the change ${moved}, and the account's draft is stored: ${(await stored(`${DRAFT}.${sam.userId}`)) !== null}`);
      await phoneDrafts();
      const { loadDraft } = needModel();
      expect(loadDraft(sam.userId, REF)?.semitones === 1 && loadDraft(null, REF) === null, `the change is stored as ${js(loadDraft(sam.userId, REF))} for the account and ${js(loadDraft(null, REF))} signed out`);
      await load(`#/song/${CHAIN_BREAKER}`);
      await until(`!!${buttonIn(CONTROLS, "Send")}`, "the account to answer after a reload", 10000);
      expect((await keyName()) === moved && (await stored(`${DRAFT}.${sam.userId}`)) !== null, `after a reload the key reads ${await keyName()}, not the change ${moved}`);
    } finally {
      apiBase = base;
      slow.close();
    }
  });

  await test("a Don't save on a full phone stays dropped after reload when another account has a draft for the song", async () => {
    await freshPhone(`#/song/${CHAIN_BREAKER}`, signedIn);
    await until(`!!${buttonIn(CONTROLS, "Send")}`, "the account to answer", 10000);
    const original = await keyName();
    await tap("Transpose up", CONTROLS);
    await tap("Transpose up", CONTROLS);
    const theirs = await keyName();
    const [samCookie, samSession] = sam.cookie.split(/=(.*)/s);
    await asLou();
    await load(`#/song/${CHAIN_BREAKER}`);
    await until(`!!${buttonIn(CONTROLS, "Send")}`, "Lou's account to answer", 10000);
    if ((await keyName()) !== original || (await stored(LOU_DRAFT)) !== null) throw new Failed("as Lou, the phone shows Sam's draft");
    await tap("Transpose down", CONTROLS);
    await evaluate(`Storage.prototype.setItem = function () { throw new DOMException("full", "QuotaExceededError"); }`);
    await leaveAndAnswer("Don't save");
    expect(!(await asked()) && (await stored(LOU_DRAFT)) === null, `on the full phone Don't save left the question open: ${await asked()}, the draft ${await stored(LOU_DRAFT)}`);
    await load(`#/song/${CHAIN_BREAKER}`);
    expect((await keyName()) === original && (await stored(LOU_DRAFT)) === null, `after a reload the key reads ${await keyName()} (want ${original}) and the draft is ${await stored(LOU_DRAFT)}`);
    await go("#/songs");
    expect(!(await asked()), "after a reload leaving the song asks");
    await site.send("Network.setCookie", { name: samCookie, value: samSession, url: origin, httpOnly: true, secure: true, sameSite: "Lax" });
    await evaluate(signedIn);
    await load(`#/song/${CHAIN_BREAKER}`);
    await until(`!!${buttonIn(CONTROLS, "Send")}`, "the account to answer again", 10000);
    expect((await keyName()) === theirs && (await stored(`${DRAFT}.${sam.userId}`)) !== null, `back in the account the key reads ${await keyName()}, not its draft ${theirs}, and its draft is stored: ${(await stored(`${DRAFT}.${sam.userId}`)) !== null}`);
  });

  await test("a pick on a full phone asks first, and Don't save drops the stored draft when another account has one for the song", async () => {
    await freshPhone(`#/song/${CHAIN_BREAKER}`, `${signedIn} localStorage.setItem(${js(VERSIONS)}, ${js(js({ versions: [SUNDAY], selected: null }))})`);
    await until(`!!${buttonIn(CONTROLS, "Send")}`, "the account to answer", 10000);
    await tap("Transpose up", CONTROLS);
    const [samCookie, samSession] = sam.cookie.split(/=(.*)/s);
    await asLou();
    await load(`#/song/${CHAIN_BREAKER}`);
    await until(`!!${buttonIn(CONTROLS, "Send")}`, "Lou's account to answer", 10000);
    const original = await keyName();
    await tap("Transpose down", CONTROLS);
    await evaluate(`(() => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith("leadSheetsSongDraft")) throw new DOMException("full", "QuotaExceededError");
        return real.call(this, key, value);
      };
    })()`);
    await tap("My version", HEADER);
    expect((await asked()) && (await chip()) === "Original", `the pick did not ask first: the question is open ${await asked()}, the pill reads ${await chip()}`);
    await tap("Don't save", QUESTION);
    expect(!(await asked()) && (await chip()) === "My version" && (await keyName()) === original && (await stored(LOU_DRAFT)) === null, `after the pick the pill reads ${await chip()}, the key ${await keyName()} and the draft is ${await stored(LOU_DRAFT)}`);
    await load(`#/song/${CHAIN_BREAKER}`);
    expect((await keyName()) === original && (await stored(LOU_DRAFT)) === null, `after a reload the key reads ${await keyName()} (want ${original}) and the draft is ${await stored(LOU_DRAFT)}`);
    await site.send("Network.setCookie", { name: samCookie, value: samSession, url: origin, httpOnly: true, secure: true, sameSite: "Lax" });
  });

  for (const pixels of WIDTHS) {
    await width(pixels);
    const at = ` (${pixels} px)`;

    await test(`the live route hides Learn by listen and Send${at}`, async () => {
      await freshPhone("#/live/1/0", signedIn);
      await until(`!!document.querySelector(".sheet .sheet-name")`, "the live song");
      expect(!(await has("Send", CONTROLS)), "the live route shows Send");
      await openChooser();
      const rows = await chooserRows();
      expect(rows.length === 2 && !rows.some((row) => row.text.startsWith("Learn by listen")), `the live chooser rows read ${js(rows)}`);
    });

    await test(`Send on the row opens the Send sheet and its button reads Send to Mike${at}`, async () => {
      await freshPhone(`#/song/${CHAIN_BREAKER}`, signedIn);
      await until(`!!${buttonIn(CONTROLS, "Send")}`, "the Send button");
      await tap("Send", CONTROLS);
      await until(`${DIALOG}?.textContent.includes("Mike")`, "the friend list", 10000);
      await tap("Mike", DIALOG);
      await until(`!!${buttonIn(DIALOG, "Public")}`, "Private or Public");
      await tap("Public", DIALOG);
      const label = await evaluate<string>(`[...${DIALOG}.querySelectorAll("button.account-primary")].map((b) => b.textContent.trim()).join(" | ")`);
      expect(label === "Send to Mike", `the send button reads ${js(label)}`);
    });
  }

  await test("no page errors", async () => {
    const errors = await evaluate<string[]>("window.__errors ?? []");
    expect(errors.length === 0, errors.join("; "));
  });
} finally {
  await site.close();
  await worker.dispose();
}

if (failures) {
  console.error(`${failures} case(s) failed`);
  process.exit(1);
}
console.log("ux-sheet-controls-save ok: two rows, the Save model, locks, the Scroll sheet and the Learn chooser");
