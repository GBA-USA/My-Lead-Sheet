/**
 * A state model of the save question, drafts and sign-out, checked against the real code.
 *
 * `next` below is the whole rule set: who owns the song visit (an answered account, the account the signed-in mark
 * names, a mark from an older build that names none, or the signed-out player), each owner's stored draft, a change
 * held in memory while the phone cannot name its account, the held draft, whether the song is on screen, the question
 * with its refusal and a pick waiting on it, the song's versions, and a phone that refuses version or draft writes. The
 * explorer walks every model state it can reach in DEPTH moves from each SEEDS phone, and replays every move from
 * every reached state on the real `useAccount`, `useSongVersion`, `SongLine` and `VersionExit` in fake-dom, with a
 * `fetch` whose /api/me answer the explorer releases, alone or in the render that leaves the song, and a sign-in over an
 * open question. After each move every observable must equal the model's: the key
 * the sheet plays, the question, Couldn't save, both stored drafts, the stored versions, the stored mark and whether
 * /api/me is still asked. The first mismatch of each kind is printed as the moves that reach it.
 *
 * Replaying a past commit: copy this file and scripts/fake-dom.ts into that commit's scripts/ and run it there.
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { existingLibrary } from "./app-page.ts";
import { fakeDom, type FakeElement } from "./fake-dom.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const DEPTH = Number(process.env.SAVE_MODEL_DEPTH ?? 6);
const REF = "local/10";
const ACCOUNT = "A";
const MARK_KEY = "leadSheetsSignedIn";
/** The mark builds before Save kept, which names no account. */
const UNNAMED = "1";
const TOP = 2;

// ---- The model -------------------------------------------------------------------------------------------------

type Who = "out" | "A";
type Mark = null | typeof UNNAMED | typeof ACCOUNT;
type Full = "none" | "versions" | "drafts";
/** The question: the change it asks about, whose it is, the version in use when it was asked, a pick waiting on it, and whether the phone refused the last Save. */
interface Asked {
  s: number;
  keeper: Who | undefined;
  selected: number | null;
  refused: boolean;
  pick?: { index: number | null; mine?: boolean };
}
interface State {
  /** The mark on disk, and the one the open app read and keeps. */
  storedMark: Mark;
  mark: Mark;
  account: boolean;
  /** /api/me is asked and has not answered. */
  asking: boolean;
  /** The ask is the background one a launch with no mark makes: its answer applies only while the phone is still signed out. */
  background: boolean;
  drafts: Record<Who, number | null>;
  /** A change made while the phone cannot name its account, held in memory until it can. */
  unnamed: number | null;
  /** A named owner's change the phone refused to store as a draft, held in memory until a write goes through. */
  refused: Record<Who, number | null>;
  /** Each version's semitones, null for one saved before versions held a key. */
  versions: (number | null)[];
  selected: number | null;
  /** Whether the song is on screen, or the player has left it for the list. */
  page: "song" | "away";
  keeper: Who | undefined;
  held: number | null;
  question: Asked | null;
  full: Full;
}

const ownerOf = (s: State): Who | undefined => (s.account ? "A" : s.mark === UNNAMED ? undefined : s.mark === ACCOUNT ? "A" : "out");
const baseOf = (s: State) => (s.selected == null ? 0 : (s.versions[s.selected] ?? 0));
const onSong = (s: State) => s.page === "song";
const changed = (s: State) => onSong(s) && s.held != null && s.held !== baseOf(s);
const shown = (s: State) => (onSong(s) ? (s.held ?? baseOf(s)) : null);
const heldOf = (s: State, who: Who | undefined) => (who === undefined ? s.unnamed : (s.refused[who] ?? s.drafts[who]));

/** A refused write keeps the stored draft as it was and holds the change in memory, so no path drops it. */
function writeDraft(s: State, who: Who | undefined, value: number | null) {
  if (who === undefined) s.unnamed = value;
  else if (value === null) {
    s.drafts[who] = null;
    s.refused[who] = null;
  } else if (s.full !== "drafts") {
    s.drafts[who] = value;
    s.refused[who] = null;
  } else s.refused[who] = value;
}

/** What a render settles to: once the owner is named, each refused change is tried again for its own owner, then the owner takes the changes made before it was named; a new owner takes the visit, carrying a change made before the phone could name it; a question asked before the phone could name its account passes to the owner it names, and any other owner change closes the question. */
function settled(s: State): State {
  const owner = ownerOf(s);
  if (owner !== undefined && s.full !== "drafts") {
    for (const who of ["out", "A"] as const) {
      if (s.refused[who] === null) continue;
      s.drafts[who] = s.refused[who];
      s.refused[who] = null;
    }
  }
  if (owner !== undefined && s.unnamed !== null) {
    writeDraft(s, owner, s.unnamed);
    s.unnamed = null;
  }
  if (s.keeper !== owner) {
    if (onSong(s)) {
      const carried = s.keeper === undefined ? s.held : null;
      if (carried !== null && owner !== undefined) writeDraft(s, owner, carried);
      s.held = carried ?? heldOf(s, owner);
    } else s.held = null;
    s.keeper = owner;
  }
  if (s.question && s.question.keeper === undefined && owner !== undefined) s.question = { ...s.question, keeper: owner };
  if (s.question && s.question.keeper !== owner) s.question = null;
  return s;
}

function keepDraft(s: State, value: number | null) {
  writeDraft(s, s.keeper, value);
  s.held = value;
}

function pickNow(s: State, index: number | null) {
  if (s.full === "versions") return;
  s.selected = index;
  keepDraft(s, null);
}

/** After Save or Don't save the question closes; on the song's own page the sheet shows what is stored, then the pick that waited is made. */
function answered(s: State, asked: Asked) {
  s.question = null;
  if (!onSong(s)) return;
  s.held = null;
  if (asked.pick) pickNow(s, asked.pick.index);
}

function open(s: State): State {
  s.mark = s.storedMark;
  // Every launch asks once: a marked one waits on the check, one with no mark asks in the background.
  s.asking = true;
  s.background = s.storedMark === null;
  s.account = false;
  s.unnamed = null;
  s.refused = { out: null, A: null };
  s.page = "song";
  s.question = null;
  s.keeper = ownerOf(s);
  s.held = heldOf(s, s.keeper);
  return settled(s);
}

type Move = string;
type Reply = "A" | "401" | "offline";

/** Leaving the song asks about a change held for its keeper. */
function leave(s: State) {
  if (changed(s) && heldOf(s, s.keeper) !== null) s.question = { s: s.held!, keeper: s.keeper, selected: s.selected, refused: false };
  s.page = "away";
  s.held = null;
}

/** What each /api/me answer does to the account and the mark. The background ask's answer names the account only while the phone is still signed out, and a refusal or no signal changes nothing. */
const REPLY: Record<Reply, (s: State) => void> = {
  A: (s) =>
    s.background && (s.account || s.storedMark !== null)
      ? (s.asking = false)
      : Object.assign(s, { asking: false, account: true, mark: ACCOUNT, storedMark: ACCOUNT }),
  "401": (s) => (s.background ? (s.asking = false) : Object.assign(s, { asking: false, account: false })),
  offline: (s) => (s.asking = false),
};
const REPLY_MOVE: Record<Reply, string> = { A: "me answers A", "401": "me answers 401", offline: "me offline" };

/** Every move the player, the server or the phone can make from `s`, each with the state it leads to. */
function next(from: State): [Move, State][] {
  const moves: [Move, (s: State) => void][] = [];
  const asked = from.question;
  if (onSong(from) && !asked) {
    const value = shown(from)!;
    if (value < TOP) moves.push(["up", (s) => keepDraft(s, value + 1)]);
    if (value > 0) moves.push(["down", (s) => keepDraft(s, value - 1)]);
    moves.push(["leave", leave]);
    // /api/me answers in the render that leaves the song: the leave still asks, and the question is the owner's it names.
    if (from.asking)
      for (const reply of ["A", "401", "offline"] as const)
        moves.push([
          `leave as ${REPLY_MOVE[reply]}`,
          (s) => {
            // The background ask's account comes with backup's storage change, which React renders at once, so the leave finds it on the song.
            if (s.background && reply === "A") {
              REPLY.A(s);
              return leave(settled(s));
            }
            leave(s);
            REPLY[reply](s);
          },
        ]);
    if (from.versions.length > 0) {
      for (const index of [...from.versions.keys(), null]) {
        moves.push([
          `pick ${index ?? "default"}`,
          (s) => {
            if (index === s.selected) return;
            if (changed(s)) s.question = { s: s.held!, keeper: s.keeper, selected: s.selected, refused: false, pick: { index, mine: index !== null && s.versions.length < 2 } };
            else pickNow(s, index);
          },
        ]);
      }
    }
  }
  if (asked) {
    moves.push([
      "save",
      (s) => {
        const question = s.question!;
        if (s.full === "versions") return void (s.question = { ...question, refused: true });
        const at = question.selected !== null && question.selected < s.versions.length ? question.selected : null;
        if (at === null) {
          s.versions.push(question.s);
          s.selected = s.versions.length - 1;
        } else {
          s.versions[at] = question.s;
          s.selected = at;
        }
        writeDraft(s, question.keeper, null);
        answered(s, question.pick?.mine ? { ...question, pick: { index: s.selected } } : question);
      },
    ]);
    moves.push([
      "don't save",
      (s) => {
        const question = s.question!;
        writeDraft(s, question.keeper, null);
        answered(s, question);
      },
    ]);
    moves.push(["later", (s) => (s.question = null)]);
  }
  if (!onSong(from))
    moves.push([
      "come back",
      (s) => {
        s.page = "song";
        s.question = null;
        s.held = heldOf(s, s.keeper);
      },
    ]);
  if (from.asking) for (const reply of ["A", "401", "offline"] as const) moves.push([REPLY_MOVE[reply], REPLY[reply]]);
  // An account arrives while the signed-out player's question is open, as a sign-in sheet or a Preview server's own account can: the question closes and the signed-out draft stays.
  if (asked && ownerOf(from) === "out") moves.push(["sign in A", (s) => Object.assign(s, { account: true, mark: ACCOUNT, storedMark: ACCOUNT })]);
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
  open({
    storedMark: seed.mark,
    mark: seed.mark,
    account: false,
    asking: false,
    background: false,
    drafts: { ...seed.drafts },
    unnamed: null,
    refused: { out: null, A: null },
    versions: [...seed.versions],
    selected: null,
    page: "song",
    keeper: undefined,
    held: null,
    question: null,
    full: "none",
  });

interface Seen {
  shown: number | null;
  question: boolean;
  refusal: boolean;
  draftSignedOut: number | null;
  draftAccount: number | null;
  versions: string;
  mark: string | null;
  asking: boolean;
}
const expected = (s: State): Seen => ({
  shown: shown(s),
  question: s.question !== null,
  refusal: !!s.question?.refused,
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
  question: "the question shows while a change waits on an answer",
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
  import { SongLine } from "./src/version-line.tsx";
  import { VersionExit } from "./src/version-exit.tsx";
  import { loadLibrary, loadPersonal, loadScrollVersions, saveScrollVersions, songByRef } from "./src/storage.ts";
  export { createRoot } from "react-dom/client";
  export { h, saveDraft, loadDraft, songDefaults, loadPersonal, loadScrollVersions, saveScrollVersions };
  export const song = (ref) => songByRef(loadLibrary().songs, ref);
  let setter = null;
  /** An account arriving as a sign-in sheet hands it to App: through useAccount's setAccount. */
  export function signIn(account) {
    setter?.(account);
  }
  /** App's song screen cut to the Save model: the account, its owner, the hook, the key buttons, the song line and the question. A null song is the list the player left for. */
  export function Probe({ song: shown }) {
    const signedIn = useAccount();
    setter = signedIn.setAccount;
    // App named the owner from the answered account alone until useAccount returned one (d802ab3).
    const owner = "owner" in signedIn ? signedIn.owner : (signedIn.account?.userId ?? null);
    const personal = useMemo(() => loadPersonal(owner ?? null), [owner]);
    const state = useSongVersion(shown, owner, personal);
    const [menu, setMenu] = useState(null);
    return h("div", null,
      shown ? h("output", { "data-semitones": String(state.draft?.semitones ?? "") }) : null,
      shown ? h("button", { type: "button", "aria-label": "Transpose down", onClick: () => state.set((current) => ({ semitones: current.semitones - 1 })) }) : null,
      shown ? h("button", { type: "button", "aria-label": "Transpose up", onClick: () => state.set((current) => ({ semitones: current.semitones + 1 })) }) : null,
      shown ? h(SongLine, { state, menu, onToggleMenu: (next) => setMenu((current) => (current === next ? null : next)), onCloseMenu: () => setMenu(null) }) : null,
      h(VersionExit, { state }),
    );
  }
  /** A reload clears what the page held in memory. The phone forgets it here by handing it to an owner the explorer then wipes. */
  export function Forget() {
    useSongVersion(null, "forget", loadPersonal(null));
    return null;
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
  Forget: unknown;
  signIn: (account: { userId: string; name: string; handle: string }) => void;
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
/** The library of an existing player who kept only this check's song. The app reads it on every step, so the other 14 would only cost time. */
const existing = await existingLibrary().then(({ key, text }) => {
  const library = JSON.parse(text) as { songs: { id: number }[]; setlists: object[] };
  return { key, text: JSON.stringify({ ...library, songs: library.songs.filter((song) => `local/${song.id}` === REF), setlists: [] }) };
});
store.set(existing.key, existing.text);
const SONG = real.song(REF);

class Mismatch extends Error {}
const elements = () => dom.container.elements;
const named = (scope: FakeElement[], name: string) => scope.find((el) => el.nodeName === "BUTTON" && (el.getAttribute("aria-label") ?? el.textContent.trim()) === name);
const line = () => elements().find((el) => el.getAttribute("class") === "song-line")?.elements ?? [];
const questionBox = () => elements().find((el) => el.getAttribute("role") === "dialog");
async function tap(target: FakeElement | undefined, what: string) {
  if (!target) throw new Mismatch(`no ${what} to tap`);
  dom.click(target);
  await settle();
}

let mounted: { render: (element: unknown) => void; unmount: () => void } | null = null;
/** The song on screen, or null on the list the player left for. */
let current: unknown = null;
/** Whether this launch's /api/me is the background ask of a phone with no mark. */
let background = false;
async function mount() {
  mounted?.unmount();
  pending = null;
  background = !store.has(MARK_KEY);
  const created = real.createRoot(dom.container);
  current = SONG;
  created.render(real.h(real.Probe, { song: SONG }));
  mounted = created;
  await settle();
}
async function show(song: unknown) {
  current = song;
  mounted!.render(real.h(real.Probe, { song }));
  await settle();
}

/** Clears the app's memory as a closed page does, and keeps storage as it was. */
async function forget() {
  mounted?.unmount();
  mounted = null;
  const kept = new Map(store);
  const wasFull = full;
  full = "none";
  const created = real.createRoot(dom.container);
  created.render(real.h(real.Forget, {}));
  await settle();
  created.unmount();
  store.clear();
  for (const [key, value] of kept) store.set(key, value);
  full = wasFull;
}

async function plant(seed: Seed) {
  await forget();
  store.clear();
  store.set(existing.key, existing.text);
  full = "none";
  if (seed.mark) store.set(MARK_KEY, seed.mark);
  const defaults = (owner: string | null) => real.songDefaults(SONG, real.loadPersonal(owner));
  if (seed.drafts.out !== null) real.saveDraft(null, REF, { ...defaults(null), semitones: seed.drafts.out });
  if (seed.drafts.A !== null) real.saveDraft(ACCOUNT, REF, { ...defaults(ACCOUNT), semitones: seed.drafts.A });
  if (seed.versions.length) real.saveScrollVersions(REF, { versions: seed.versions.map(() => SETTINGS_ONLY), selected: null });
  await mount();
}

const SAM = { userId: ACCOUNT, name: "Sam", handle: "sam" };

function release(reply: Reply) {
  const asked = pending;
  if (!asked) throw new Mismatch("the app never asked /api/me");
  pending = null;
  if (reply === "offline") asked.fail(new TypeError("Failed to fetch"));
  else if (reply === "A") asked.answer({ ok: true, status: 200, json: async () => ({ account: SAM }) });
  else asked.answer({ ok: false, status: 401, json: async () => ({ error: "signed-out" }) });
}

async function answer(reply: Reply) {
  release(reply);
  await settle();
}

/** /api/me answers and the player leaves the song before React renders the answer, so one render takes both. */
async function leaveAsAnswered(reply: Reply) {
  const before = store.get(MARK_KEY) ?? null;
  release(reply);
  // Microtasks only: the answer reaches useAccount's setAccount, whose render React's scheduler holds for a later task.
  for (let i = 0; i < 20; i++) await Promise.resolve();
  const mark = store.get(MARK_KEY) ?? null;
  // A background ask's 401 changes nothing, so the mark it leaves is the one before it.
  const want = reply === "A" ? ACCOUNT : before;
  if (reply !== "offline" && mark !== want) throw new Error(`the ${reply} answer had not reached useAccount before the leave (mark ${mark})`);
  current = null;
  mounted!.render(real.h(real.Probe, { song: null }));
  await settle();
}

async function play(move: Move) {
  if (move === "up" || move === "down") return tap(named(elements(), move === "up" ? "Transpose up" : "Transpose down"), move);
  if (move === "leave") return show(null);
  if (move === "come back") return show(SONG);
  if (move === "save" || move === "don't save") return tap(named(questionBox()?.elements ?? [], move === "save" ? "Save" : "Don't save"), `${move} in the question`);
  if (move === "later") return tap(elements().find((el) => el.getAttribute("class") === "version-exit-backdrop"), "the dimmed page around the question");
  if (move.startsWith("pick ")) {
    const part = (name: string) => line().find((el) => el.getAttribute("role") === "radio" && el.textContent.trim() === name);
    if (move === "pick default") return tap(part("Original"), "the pill's Original");
    if (real.loadScrollVersions(REF).versions.length < 2) return tap(part("My version"), "the pill's My version");
    const more = line().find((el) => el.nodeName === "BUTTON" && (el.getAttribute("class") ?? "").includes("version-more"));
    await tap(more, "the version More");
    const choices = elements().filter((el) => el.getAttribute("role") === "menuitemradio");
    return tap(choices[Number(move.slice(5))], move);
  }
  if (move === "me answers A") return answer("A");
  if (move === "me answers 401") return answer("401");
  if (move === "me offline") return answer("offline");
  if (move === "leave as me answers A") return leaveAsAnswered("A");
  if (move === "leave as me answers 401") return leaveAsAnswered("401");
  if (move === "leave as me offline") return leaveAsAnswered("offline");
  if (move === "sign in A") {
    real.signIn(SAM);
    return settle();
  }
  if (move === "reload") {
    await forget();
    return mount();
  }
  if (move.startsWith("full ")) {
    full = move.slice(5) as Full;
    // The model settles after every move, and the app settles where it renders, so the phone renders what is on screen again.
    return show(current);
  }
  throw new Error(`unknown move ${move}`);
}

function observe(): Seen {
  const stored = real.loadScrollVersions(REF);
  const output = elements().find((el) => el.nodeName === "OUTPUT");
  return {
    shown: output ? Number(output.getAttribute("data-semitones")) : null,
    question: !!questionBox(),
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
        return { at, field: move.includes("me ") ? "asking" : "move", want: move, got: error.message };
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
