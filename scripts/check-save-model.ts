/**
 * A state model of Save, drafts and sign-out, checked against the real code.
 *
 * `next` below is the whole rule set: who owns the song visit (an answered account, the account the signed-in mark
 * names, a mark from an older build that names none, or the signed-out player), each owner's stored draft, the held
 * draft with its refusal and its Save as, the song's versions, and a phone that refuses version or draft writes. The
 * explorer walks every model state it can reach in DEPTH moves from each SEEDS phone, and replays every move from
 * every reached state on the real `useAccount`, `useSongVersion` and `SongLine` in fake-dom, with a `fetch` whose
 * /api/me answer the explorer releases. After each move every observable must equal the model's: the key the sheet
 * plays, Save, Revert, the Save as dialog, Couldn't save, both stored drafts, the stored versions, the stored mark and
 * whether /api/me is still asked. The first mismatch of each kind is printed as the moves that reach it.
 *
 * Replaying a past commit: copy this file and scripts/fake-dom.ts into that commit's scripts/ and run it there.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { fakeDom, type FakeElement } from "./fake-dom.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const DEPTH = Number(process.env.SAVE_MODEL_DEPTH ?? 6);
const REF = "local/10";
const ACCOUNT = "A";
const MARK_KEY = "leadSheetsSignedIn";
/** The mark builds before Save kept, which names no account. */
const UNNAMED = "1";
const TOP = 2;
const MAX_VERSIONS = 2;

// ---- The model -------------------------------------------------------------------------------------------------

type Who = "out" | "A";
type Mark = null | typeof UNNAMED | typeof ACCOUNT;
type Full = "none" | "versions" | "drafts";
interface Held {
  s: number;
  refused: boolean;
  savingAs: boolean;
}
interface State {
  /** The mark on disk, and the one the open app read and keeps. */
  storedMark: Mark;
  mark: Mark;
  account: boolean;
  /** /api/me is asked and has not answered. */
  asking: boolean;
  drafts: Record<Who, number | null>;
  /** Each version's semitones, null for one saved before versions held a key. */
  versions: (number | null)[];
  selected: number | null;
  keeper: Who | undefined;
  held: Held | null;
  full: Full;
}

const ownerOf = (s: State): Who | undefined => (s.account ? "A" : s.mark === UNNAMED ? undefined : s.mark === ACCOUNT ? "A" : "out");
const baseOf = (s: State) => (s.selected == null ? 0 : (s.versions[s.selected] ?? 0));
const changed = (s: State) => s.held != null && s.held.s !== baseOf(s);
const shown = (s: State) => s.held?.s ?? baseOf(s);
const dialog = (s: State) => !!s.held?.savingAs && changed(s);

function writeDraft(s: State, who: Who | undefined, value: number | null) {
  if (who === undefined) return;
  if (value === null) s.drafts[who] = null;
  else if (s.full !== "drafts") s.drafts[who] = value;
}
const fresh = (value: number | null): Held | null => (value === null ? null : { s: value, refused: false, savingAs: false });

/** What a render settles to: a new owner takes the visit, carrying a change made before the phone could name it, and Save as ends with its change. */
function settled(s: State): State {
  const owner = ownerOf(s);
  if (s.keeper !== owner) {
    const carried = s.keeper === undefined ? s.held : null;
    if (owner === undefined) s.held = null;
    else if (carried) {
      writeDraft(s, owner, carried.s);
      s.held = { ...carried, savingAs: false };
    } else s.held = fresh(s.drafts[owner]);
    s.keeper = owner;
  }
  if (s.held?.savingAs && !changed(s)) s.held = { ...s.held, savingAs: false };
  return s;
}

function keepDraft(s: State, value: number | null) {
  writeDraft(s, s.keeper, value);
  s.held = value === null ? null : { s: value, refused: s.held?.refused ?? false, savingAs: s.held?.savingAs ?? false };
}

function commit(s: State, change: (held: number) => void) {
  if (!s.held) return;
  if (s.full === "versions") s.held = { ...s.held, refused: true };
  else {
    change(s.held.s);
    keepDraft(s, null);
  }
}

function open(s: State): State {
  s.mark = s.storedMark;
  s.asking = s.storedMark !== null;
  s.account = false;
  s.keeper = ownerOf(s);
  s.held = s.keeper === undefined ? null : fresh(s.drafts[s.keeper]);
  return settled(s);
}

type Move = string;

/** Every move the player, the server or the phone can make from `s`, each with the state it leads to. */
function next(from: State): [Move, State][] {
  const moves: [Move, (s: State) => void][] = [];
  const dialogOpen = dialog(from);
  const value = shown(from);
  if (value < TOP) moves.push(["up", (s) => keepDraft(s, value + 1)]);
  if (value > 0) moves.push(["down", (s) => keepDraft(s, value - 1)]);
  if (changed(from) && !dialogOpen) {
    moves.push(["revert", (s) => keepDraft(s, null)]);
    moves.push(["save as", (s) => (s.held = { ...s.held!, savingAs: true })]);
    if (from.selected != null) moves.push(["save to version", (s) => commit(s, (held) => (s.versions[s.selected!] = held))]);
  }
  if (dialogOpen) {
    if (from.versions.length < MAX_VERSIONS)
      moves.push([
        "save in dialog",
        (s) =>
          commit(s, (held) => {
            s.versions.push(held);
            s.selected = s.versions.length - 1;
          }),
      ]);
    moves.push(["cancel dialog", (s) => (s.held = { ...s.held!, savingAs: false })]);
  }
  if (from.versions.length > 0 && !dialogOpen) {
    for (const index of [...from.versions.keys(), null]) {
      moves.push([
        `pick ${index ?? "default"}`,
        (s) => {
          if (s.full === "versions") return;
          s.selected = index;
          keepDraft(s, null);
        },
      ]);
    }
  }
  if (from.asking) {
    moves.push(["me answers A", (s) => Object.assign(s, { asking: false, account: true, mark: ACCOUNT, storedMark: ACCOUNT })]);
    moves.push(["me answers 401", (s) => Object.assign(s, { asking: false, account: false, mark: null, storedMark: null })]);
    moves.push(["me offline", (s) => (s.asking = false)]);
  }
  moves.push(["reload", (s) => open(s)]);
  for (const full of ["none", "versions", "drafts"] as const) if (full !== from.full) moves.push([`full ${full}`, (s) => (s.full = full)]);
  return moves.map(([move, apply]) => {
    const s: State = structuredClone(from);
    apply(s);
    return [move, settled(s)];
  });
}

interface Seed {
  mark: Mark;
  drafts: Record<Who, number | null>;
  versions: (number | null)[];
}
const SEEDS: Seed[] = [];
for (const mark of [null, UNNAMED, ACCOUNT] as const)
  for (const out of [null, 2, 0])
    for (const a of [null, 2]) for (const versions of [[], [null]]) SEEDS.push({ mark, drafts: { out, A: a }, versions });

const seeded = (seed: Seed): State =>
  open({ storedMark: seed.mark, mark: seed.mark, account: false, asking: false, drafts: { ...seed.drafts }, versions: [...seed.versions], selected: null, keeper: undefined, held: null, full: "none" });

interface Seen {
  shown: number;
  save: boolean;
  revert: boolean;
  dialog: boolean;
  refusal: boolean;
  draftSignedOut: number | null;
  draftAccount: number | null;
  versions: string;
  mark: string | null;
  asking: boolean;
}
const expected = (s: State): Seen => ({
  shown: shown(s),
  save: changed(s),
  revert: changed(s),
  dialog: dialog(s),
  refusal: !!s.held?.refused,
  draftSignedOut: s.drafts.out,
  draftAccount: s.drafts.A,
  versions: JSON.stringify([s.versions, s.selected]),
  mark: s.storedMark,
  asking: s.asking,
});
type Field = keyof Seen | "move";
/** The rule each observable stands for, named as the invariants in the Save model's verify reports. */
const RULE: Record<Field, string> = {
  move: "the control for the move is on screen",
  shown: "the sheet plays the owner's draft",
  save: "Save shows while the draft differs",
  revert: "Revert shows while the draft differs",
  dialog: "dialog-over-its-draft",
  refusal: "refusal-with-draft",
  draftSignedOut: "one draft per owner, kept (signed out)",
  draftAccount: "one draft per owner, kept (account)",
  versions: "save-what-you-see",
  mark: "the mark names the account",
  asking: "/api/me asked once per launch",
};

// ---- The real code, in fake-dom ----------------------------------------------------------------------------------

const PROBE = `
  import { createElement as h, useMemo, useState } from "react";
  import { useAccount } from "./src/account.tsx";
  import { useSongVersion, saveDraft, loadDraft, songDefaults } from "./src/song-version.ts";
  import { SongLine } from "./src/teach.tsx";
  import { loadLibrary, loadPersonal, loadScrollVersions, saveScrollVersions, songByRef } from "./src/storage.ts";
  export { createRoot } from "react-dom/client";
  export { h, saveDraft, loadDraft, songDefaults, loadPersonal, loadScrollVersions, saveScrollVersions };
  export const song = (ref) => songByRef(loadLibrary().songs, ref);
  /** App's song screen cut to the Save model: the account, its owner, the hook, the key buttons and the song line. */
  export function Probe({ song: shown }) {
    const signedIn = useAccount();
    // App named the owner from the answered account alone until useAccount returned one (d802ab3).
    const owner = "owner" in signedIn ? signedIn.owner : (signedIn.account?.userId ?? null);
    const personal = useMemo(() => loadPersonal(owner ?? null), [owner]);
    const state = useSongVersion(shown, owner, personal);
    const [menu, setMenu] = useState(null);
    return h("div", null,
      h("output", { "data-semitones": String(state.draft?.semitones ?? "") }),
      h("button", { type: "button", "aria-label": "Transpose down", onClick: () => state.set((current) => ({ semitones: current.semitones - 1 })) }),
      h("button", { type: "button", "aria-label": "Transpose up", onClick: () => state.set((current) => ({ semitones: current.semitones + 1 })) }),
      h(SongLine, { state, menu, onToggleMenu: (next) => setMenu((current) => (current === next ? null : next)), onCloseMenu: () => setMenu(null) }),
    );
  }
`;
const bundled = await build({
  stdin: { contents: PROBE, resolveDir: root, loader: "tsx" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  logLevel: "silent",
});
const file = join(mkdtempSync(join(tmpdir(), "check-save-model-")), "probe.mjs");
writeFileSync(file, bundled.outputFiles[0].text);

const store = new Map<string, string>();
let full: Full = "none";
const refuses = (key: string) => (full === "versions" && key.startsWith("leadSheetsScrollVersions")) || (full === "drafts" && key.startsWith("leadSheetsSongDraft"));
const dom = fakeDom();
Object.assign(dom.document, { oninput: null, getElementById: () => null, querySelectorAll: () => [], createElementNS: (_: string, name: string) => dom.document.createElement(name) });

type Answer = { ok: boolean; status: number; json: () => Promise<unknown> };
let pending: { answer: (reply: Answer) => void; fail: (error: Error) => void } | null = null;
Object.assign(globalThis, {
  window: { document: dom.document, location: { hash: "#/song/10", search: "" }, HTMLIFrameElement: class {}, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout },
  document: dom.document,
  location: { hash: "#/song/10", search: "" },
  addEventListener() {},
  removeEventListener() {},
  localStorage: {
    get length() {
      return store.size;
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (refuses(key)) throw new DOMException("full", "QuotaExceededError");
      store.set(key, String(value));
    },
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  },
  fetch: (url: string) =>
    String(url).endsWith("/api/me")
      ? new Promise<Answer>((answer, fail) => (pending = { answer, fail }))
      : Promise.resolve({ ok: false, status: 404, json: async () => ({ error: "not-found" }) }),
});

const real: {
  h: (type: unknown, props: object) => unknown;
  createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
  Probe: unknown;
  song: (ref: string) => unknown;
  saveDraft: (owner: string | null, ref: string, draft: object | null) => boolean;
  loadDraft: (owner: string | null, ref: string) => { semitones: number } | null;
  songDefaults: (song: unknown, personal: unknown) => object;
  loadPersonal: (owner: string | null) => unknown;
  loadScrollVersions: (ref: string) => { versions: { semitones?: number }[]; selected: number | null };
  saveScrollVersions: (ref: string, versions: object) => boolean;
} = await import(pathToFileURL(file).href);

const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done));
};
/** A version saved before versions held a key: it keeps the song line up and plays the song's own key. It holds no timing, so the key alone decides whether a draft differs. */
const SETTINGS_ONLY = { name: "V1" };
const SONG = real.song(REF);

class Mismatch extends Error {}
const elements = () => dom.container.elements;
const named = (scope: FakeElement[], name: string) => scope.find((el) => el.nodeName === "BUTTON" && (el.getAttribute("aria-label") ?? el.textContent.trim()) === name);
const line = () => elements().find((el) => el.getAttribute("class") === "song-line")?.elements ?? [];
const dialogBox = () => elements().find((el) => el.getAttribute("role") === "dialog");
async function tap(target: FakeElement | undefined, what: string) {
  if (!target) throw new Mismatch(`no ${what} to tap`);
  dom.click(target);
  await settle();
}

let mounted: { unmount: () => void } | null = null;
async function mount() {
  mounted?.unmount();
  pending = null;
  const created = real.createRoot(dom.container);
  created.render(real.h(real.Probe, { song: SONG }));
  mounted = created;
  await settle();
}

async function plant(seed: Seed) {
  mounted?.unmount();
  mounted = null;
  store.clear();
  full = "none";
  if (seed.mark) store.set(MARK_KEY, seed.mark);
  const defaults = (owner: string | null) => real.songDefaults(SONG, real.loadPersonal(owner));
  if (seed.drafts.out !== null) real.saveDraft(null, REF, { ...defaults(null), semitones: seed.drafts.out });
  if (seed.drafts.A !== null) real.saveDraft(ACCOUNT, REF, { ...defaults(ACCOUNT), semitones: seed.drafts.A });
  if (seed.versions.length) real.saveScrollVersions(REF, { versions: seed.versions.map(() => SETTINGS_ONLY), selected: null });
  await mount();
}

async function answer(reply: "A" | "401" | "offline") {
  const asked = pending;
  if (!asked) throw new Mismatch("the app never asked /api/me");
  pending = null;
  if (reply === "offline") asked.fail(new TypeError("Failed to fetch"));
  else if (reply === "A") asked.answer({ ok: true, status: 200, json: async () => ({ account: { userId: ACCOUNT, name: "Sam", handle: "sam" } }) });
  else asked.answer({ ok: false, status: 401, json: async () => ({ error: "signed-out" }) });
  await settle();
}

async function play(move: Move) {
  if (move === "up" || move === "down") return tap(named(elements(), move === "up" ? "Transpose up" : "Transpose down"), move);
  if (move === "revert") return tap(named(line(), "Revert"), "Revert");
  if (move === "save as" || move === "save to version") {
    await tap(named(line(), "Save"), "the Save menu");
    return tap(named(elements(), move === "save as" ? "Save as…" : "Save to this version"), move);
  }
  if (move === "save in dialog" || move === "cancel dialog") return tap(named(dialogBox()?.elements ?? [], move === "save in dialog" ? "Save" : "Cancel"), move);
  if (move.startsWith("pick ")) {
    const chip = line().find((el) => el.nodeName === "BUTTON" && (el.getAttribute("class") ?? "").includes("version-chip"));
    await tap(chip, "the version chip");
    const choices = elements().filter((el) => el.getAttribute("role") === "menuitemradio");
    const at = move === "pick default" ? choices.length - 1 : Number(move.slice(5));
    return tap(choices[at], move);
  }
  if (move === "me answers A") return answer("A");
  if (move === "me answers 401") return answer("401");
  if (move === "me offline") return answer("offline");
  if (move === "reload") return mount();
  if (move.startsWith("full ")) {
    full = move.slice(5) as Full;
    return;
  }
  throw new Error(`unknown move ${move}`);
}

function observe(): Seen {
  const stored = real.loadScrollVersions(REF);
  return {
    shown: Number(elements().find((el) => el.nodeName === "OUTPUT")?.getAttribute("data-semitones")),
    save: !!named(line(), "Save"),
    revert: !!named(line(), "Revert"),
    dialog: !!dialogBox(),
    refusal: elements().some((el) => el.getAttribute("role") === "alert" && el.textContent.includes("Couldn't save")),
    draftSignedOut: real.loadDraft(null, REF)?.semitones ?? null,
    draftAccount: real.loadDraft(ACCOUNT, REF)?.semitones ?? null,
    versions: JSON.stringify([stored.versions.map((each) => each.semitones ?? null), stored.selected]),
    mark: store.get(MARK_KEY) ?? null,
    asking: pending !== null,
  };
}

// ---- The explorer ------------------------------------------------------------------------------------------------

interface Path {
  seed: number;
  moves: Move[];
}
const describe = (path: Path) => {
  const seed = SEEDS[path.seed];
  const drafts = `drafts signed out ${seed.drafts.out ?? "none"}, A ${seed.drafts.A ?? "none"}`;
  return `[mark ${seed.mark ?? "none"}, ${drafts}, ${seed.versions.length} version(s)] open → ${path.moves.join(" → ") || "(no moves)"}`;
};

/** Every model transition within DEPTH moves of a seed, each as the shortest path that ends with it. */
function transitions(): { paths: Path[]; states: number } {
  const seen = new Set<string>();
  const paths: Path[] = [];
  let frontier: [State, Path][] = [];
  SEEDS.forEach((seed, index) => {
    const s = seeded(seed);
    const key = JSON.stringify(s);
    if (seen.has(key)) return;
    seen.add(key);
    frontier.push([s, { seed: index, moves: [] }]);
    paths.push({ seed: index, moves: [] });
  });
  for (let depth = 0; depth < DEPTH; depth++) {
    const after: [State, Path][] = [];
    for (const [s, path] of frontier) {
      for (const [move, reached] of next(s)) {
        const extended = { seed: path.seed, moves: [...path.moves, move] };
        paths.push(extended);
        const key = JSON.stringify(reached);
        if (seen.has(key)) continue;
        seen.add(key);
        after.push([reached, extended]);
      }
    }
    frontier = after;
  }
  return { paths, states: seen.size };
}

/** Replays `path` on the real code beside the model and returns the first observable that differs, or null. */
async function replay(path: Path): Promise<{ at: number; field: Field; want: unknown; got: unknown } | null> {
  let s = seeded(SEEDS[path.seed]);
  await plant(SEEDS[path.seed]);
  for (let at = 0; at <= path.moves.length; at++) {
    if (at > 0) {
      const move = path.moves[at - 1];
      s = next(s).find(([each]) => each === move)![1];
      try {
        await play(move);
      } catch (error) {
        if (!(error instanceof Mismatch)) throw error;
        return { at, field: move.startsWith("me ") ? "asking" : "move", want: move, got: error.message };
      }
    }
    if (at < path.moves.length) continue;
    const want = expected(s);
    const got = observe();
    for (const field of Object.keys(want) as (keyof Seen)[]) if (want[field] !== got[field]) return { at, field, want: want[field], got: got[field] };
  }
  return null;
}

const started = Date.now();
const { paths, states } = transitions();
const failures = new Map<string, string>();
let checked = 0;
for (const path of paths) {
  const found = await replay(path);
  checked += 1;
  if (!found) continue;
  const last = path.moves[found.at - 1] ?? "open";
  const bucket = `${RULE[found.field]} after ${last} (mark ${SEEDS[path.seed].mark ?? "none"})`;
  if (failures.has(bucket)) continue;
  const shortened = { seed: path.seed, moves: path.moves.slice(0, found.at) };
  failures.set(bucket, `${describe(shortened)}: ${found.field} should be ${JSON.stringify(found.want)}, the app has ${JSON.stringify(found.got)}`);
}
mounted?.unmount();

const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(`${failures.size ? "FAIL" : "ok  "} the Save model: ${states} states, ${paths.length} transitions within ${DEPTH} moves of ${SEEDS.length} phones, ${checked} replayed in ${seconds}s`);
for (const [bucket, trace] of failures) console.log(`FAIL ${bucket}: ${trace}`);
if (failures.size) process.exit(1);
