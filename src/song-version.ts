import { useEffect, useRef, useState } from "react";
import type { Owner } from "./account";
import { chordProToSong } from "./chordpro";
import { initialMetronomeBpm } from "./metronome";
import { clampScrollPercent, isNotation, type Notation } from "./music";
import type { PersonalDefaults } from "./personal-settings-model";
import { withTempo, type Learned, type ScrollPlan, type ScrollVersion, type Tempo } from "./scroll-timing";
import { useStored } from "./hooks";
import { shownSemitones, useSharedKey } from "./shared-key";
import {
  loadLibrary,
  loadNotation,
  loadScrollPercent,
  loadScrollVersions,
  loadSongData,
  loadSongDraft,
  saveSongData,
  saveSongDraft,
  songByRef,
  storedLearned,
  updateScrollVersions,
  withSongData,
  type ScrollVersions,
  type StoredVersion,
} from "./storage";
import type { ChartSection, Song, SongData, SongRef } from "./types";

/** A named saved set of a song's attributes. A null attribute was saved before versions held it, and the song's default applies. */
export interface SongVersion {
  name: string;
  semitones: number | null;
  /** The metronome's bpm. */
  bpm: number | null;
  scrollPercent: number | null;
  notation: Notation | null;
  /** The taught or learned timing, or null for the even pace. */
  plan: ScrollPlan | null;
  learned?: Learned;
  data?: SongData;
  chart?: string;
}

/** What the sheet plays with now: every attribute set. It is a draft while it differs from the version in use. */
export type Draft = { semitones: number; bpm: number | null; scrollPercent: number; notation: Notation; plan: ScrollPlan | null; learned?: Learned; data?: SongData; chart?: string };

export const SAVE_REFUSED = "Couldn't save. Free some space and try again.";

/** A copy from a friend or a band, or a song held in a band's room. A locked song shows the lock and no Send, and its chart has no editor. */
export const locked = (song: Song): boolean => song.copy !== undefined || !song.ref.startsWith("local/");

/**
 * What `owner` may do to this song. `keepsSettings`: a changed key, tempo, notation or speed is kept as theirs, and
 * asks to save. `canEditChart`: the chart is theirs to change, which for a band song is the server's answer
 * (`canEdit`). A copy keeps nothing, and a band song needs an account.
 */
export function songRights(song: Pick<Song, "ref" | "copy">, owner: Owner, canEdit = false): { keepsSettings: boolean; canEditChart: boolean } {
  const local = song.ref.startsWith("local/");
  const keepsSettings = local ? song.copy === undefined : typeof owner === "string";
  return { keepsSettings, canEditChart: keepsSettings && (local || canEdit) };
}

function fromStored({ name, bpm, marks, tempo, learned, semitones, metronomeBpm, scrollPercent, notation, data, chart }: StoredVersion): SongVersion {
  return {
    name,
    semitones: semitones ?? null,
    bpm: metronomeBpm ?? null,
    scrollPercent: scrollPercent ?? null,
    notation: notation ?? null,
    plan: bpm !== undefined && marks !== undefined ? { bpm, marks, ...(tempo ? { tempo } : {}) } : null,
    ...(learned ? { learned } : {}),
    ...(data ? { data } : {}),
    ...(chart !== undefined ? { chart } : {}),
  };
}

function toStored(name: string, draft: Draft): StoredVersion {
  return {
    name,
    ...(draft.plan ?? {}),
    ...(draft.learned ? { learned: draft.learned } : {}),
    semitones: draft.semitones,
    ...(draft.bpm === null ? {} : { metronomeBpm: draft.bpm }),
    scrollPercent: draft.scrollPercent,
    notation: draft.notation,
    ...(draft.data ? { data: draft.data } : {}),
    ...(draft.chart !== undefined ? { chart: draft.chart } : {}),
  };
}

export function loadSongVersions(ref: SongRef): { versions: SongVersion[]; selected: number | null } {
  const { versions, selected } = loadScrollVersions(ref);
  return { versions: versions.map(fromStored), selected };
}

/**
 * The song's versions with taught or learned timing, as the send route takes them, each learned part in its stored
 * form so a friend on a build from before colors keeps it. A version holding only settings has no timing to send.
 */
export function timingVersions(ref: SongRef): ScrollVersion[] {
  return loadSongVersions(ref).versions.flatMap(({ name, plan, learned }) => (plan ? [{ name, ...plan, ...(learned ? { learned: storedLearned(learned) } : {}) }] : []));
}

/** Whether any of the song's versions holds taught or learned timing. A version can hold only settings, such as a key. */
export const hasTiming = (ref: SongRef): boolean => loadSongVersions(ref).versions.some((version) => version.plan !== null);

/** Reads only the body sections from a version's ChordPro chart, or null when missing or invalid. */
function chartBody(chart: unknown): ChartSection[] | null {
  if (typeof chart !== "string" || !chart.trim()) return null;
  const body = chordProToSong(chart).body;
  return body.some((section) => section.lines.length > 0) ? body : null;
}

/** The song as shown for `draft`: metadata comes from the Original (with draft data), body from `draft.chart` when valid. */
export function withDraft(song: Song, draft: Draft | null): Song {
  const withData = draft?.data ? withSongData(song, draft.data) : song;
  const body = draft?.chart !== undefined ? chartBody(draft.chart) : null;
  return body ? { ...withData, body } : withData;
}

/** Whether any saved version of `ref` holds its own chart body. */
export const hasChart = (ref: SongRef): boolean => loadSongVersions(ref).versions.some((version) => chartBody(version.chart) !== null);

/** The song as it opens with no version picked: the player's defaults and the song's own tempo and even pace. */
export function songDefaults(song: Song, personal: PersonalDefaults): Draft {
  return {
    semitones: personal.transpose,
    bpm: initialMetronomeBpm(song.tempo),
    scrollPercent: loadScrollPercent(song.ref),
    notation: loadNotation(song.ref, personal.chordStyle),
    plan: null,
  };
}

export function baseline(version: SongVersion | null, defaults: Draft): Draft {
  if (!version) return defaults;
  return {
    semitones: version.semitones ?? defaults.semitones,
    bpm: version.bpm ?? defaults.bpm,
    scrollPercent: version.scrollPercent ?? defaults.scrollPercent,
    notation: version.notation ?? defaults.notation,
    plan: version.plan,
    ...(version.learned ? { learned: version.learned } : {}),
    ...(version.data ? { data: version.data } : {}),
    ...(version.chart !== undefined ? { chart: version.chart } : {}),
  };
}

const print = (draft: Draft) =>
  JSON.stringify([draft.semitones, draft.bpm, draft.scrollPercent, draft.notation, draft.plan, draft.learned ?? null, draft.data ?? null, draft.chart ?? null]);

export const differs = (draft: Draft, version: Draft): boolean => print(draft) !== print(version);

function parseDraft(value: unknown): Draft | null {
  if (!value || typeof value !== "object") return null;
  const draft = value as Draft;
  const notation = isNotation(draft.notation);
  const numbers = Number.isInteger(draft.semitones) && (draft.bpm === null || Number.isFinite(draft.bpm)) && Number.isFinite(draft.scrollPercent);
  const chart = draft.chart === undefined || typeof draft.chart === "string";
  if (!notation || !numbers || !chart) return null;
  const timing = draft.plan === null || (Array.isArray(draft.plan?.marks) && draft.plan.marks.length >= 2 && Number.isFinite(draft.plan.bpm));
  return timing ? { ...draft, scrollPercent: clampScrollPercent(draft.scrollPercent) } : null;
}

export const loadDraft = (owner: string | null, ref: SongRef): Draft | null => parseDraft(loadSongDraft(owner, ref));
export const saveDraft = (owner: string | null, ref: SongRef, draft: Held | null): boolean => saveSongDraft(owner, ref, draft);

/** A chord view picked in Live, alone in the draft's place: it shows in and out of Live, and is no change to save. */
type View = Pick<Draft, "notation">;
type Held = Draft | View;
const isDraft = (held: Held | null): held is Draft => held !== null && "plan" in held;

function parseView(value: unknown): View | null {
  const view = value as View | null | undefined;
  return view && isNotation(view.notation) && Object.keys(view).length === 1 ? view : null;
}

/**
 * Changes held in memory, by keeper and song: those made while the phone cannot name its account (an undefined
 * keeper), which go to the account or the signed-out player once it answers, and those the phone refused to store as
 * a draft, which stay their own keeper's and are written once there is room. A reload loses them.
 */
const memory = new Map<Owner, Map<SongRef, Held>>();

function remember(keeper: Owner, ref: SongRef, draft: Held | null) {
  const songs = memory.get(keeper) ?? new Map<SongRef, Held>();
  if (draft) songs.set(ref, draft);
  else songs.delete(ref);
  if (songs.size > 0) memory.set(keeper, songs);
  else memory.delete(keeper);
}

function held(keeper: Owner, ref: SongRef): Held | null {
  const kept = memory.get(keeper)?.get(ref);
  if (kept || keeper === undefined) return kept ?? null;
  const stored = loadSongDraft(keeper, ref);
  return parseDraft(stored) ?? parseView(stored);
}

function heldDraft(keeper: Owner, ref: SongRef): Draft | null {
  const kept = held(keeper, ref);
  return isDraft(kept) ? kept : null;
}

/** Stores the keeper's draft, or holds it in memory while the keeper is not named or the phone refuses the write, so no change is dropped. */
function holdDraft(keeper: Owner, ref: SongRef, draft: Held | null) {
  if (keeper === undefined) return remember(undefined, ref, draft);
  const stored = saveDraft(keeper, ref, draft);
  remember(keeper, ref, stored || !draft ? null : draft);
}

/** Holds a chord view picked in Live: in the keeper's draft when that is a change to `saved`, what the song has without it, and alone when it is not. */
function holdView(keeper: Owner, ref: SongRef, { notation }: View, saved: Draft | null) {
  const draft = heldDraft(keeper, ref);
  holdDraft(keeper, ref, draft && !(saved && !differs(draft, saved)) ? { ...draft, notation } : { notation });
}

/** An own song no longer in My Songs. A band song was never there, so its absence says nothing. */
const deleted = (ref: SongRef) => ref.startsWith("local/") && !songByRef(loadLibrary().songs, ref);

/** A song deleted while a change to it was held in memory takes the change with it, as the delete takes its stored drafts. */
function forgetIfDeleted(keeper: Owner, ref: SongRef) {
  if (memory.get(keeper)?.has(ref) && deleted(ref)) remember(keeper, ref, null);
}

/**
 * Once the owner is named: each refused change is tried again for its own keeper, never another, then the owner takes
 * the changes made before it was named. A write that goes through for a song deleted meanwhile is taken back. The
 * library is read only then, not on every render while the phone is full.
 */
function flushMemory(owner: string | null) {
  const held = [...memory].flatMap(([keeper, songs]) => [...songs].map(([ref, draft]) => [keeper, ref, draft] as const));
  // Refused changes first, so the change made before the owner was named is the one the owner keeps.
  for (const named of [true, false]) {
    for (const [keeper, ref, draft] of held) {
      if ((keeper !== undefined) !== named) continue;
      const target = keeper === undefined ? owner : keeper;
      if (!named) remember(undefined, ref, null);
      if (isDraft(draft)) holdDraft(target, ref, draft);
      else holdView(target, ref, draft, null);
      if (!memory.get(target)?.has(ref) && deleted(ref)) saveDraft(target, ref, null);
    }
  }
}

/** One song's unsaved change, whose it is, and the version in use when it was asked about, by index and as stored then: what Save and Don't save act on. */
export interface Change {
  keeper: Owner;
  ref: SongRef;
  draft: Draft;
  selected: number | null;
  over: StoredVersion | null;
}

/** The name of a new version: My version, then My version 2, 3 and on past any name the song already has. */
function versionName(versions: readonly { name: string }[]): string {
  const taken = new Set(versions.map((version) => version.name));
  let count = 1;
  while (taken.has(count === 1 ? "My version" : `My version ${count}`)) count += 1;
  return count === 1 ? "My version" : `My version ${count}`;
}

/**
 * Save: the change goes over the version in use, or becomes a new version in use when none was, so a saved version the
 * player was not looking at is never overwritten. When the versions changed under the question, as a backup restore
 * from a second phone can, and that index no longer holds the version the change was made over, the change becomes a
 * new version instead. The song's runtime, tempo and time signature go to its data as well.
 * Null when the phone refused the write; the change is kept.
 */
export function saveChange({ keeper, ref, draft, selected, over }: Change): ScrollVersions | null {
  const next = updateScrollVersions(ref, (current) => {
    const unmoved = selected !== null && selected < current.versions.length && JSON.stringify(current.versions[selected]) === JSON.stringify(over);
    const at = unmoved ? selected : null;
    if (at === null) return { versions: [...current.versions, toStored(versionName(current.versions), draft)], selected: current.versions.length };
    return { versions: current.versions.map((each, i) => (i === at ? toStored(each.name, draft) : each)), selected: at };
  });
  if (!next) return null;
  if (draft.data) saveSongData(ref, { ...loadSongData(ref), ...draft.data });
  holdDraft(keeper, ref, null);
  return next;
}

/** Don't save: the change goes and the song keeps what it had. */
const dropChange = ({ keeper, ref }: Pick<Change, "keeper" | "ref">) => holdDraft(keeper, ref, null);

/**
 * Where a version the visit used is in the list now: by its bytes, the way the backup merge finds it, or by its bytes
 * under the name the merge gives it when another phone's version took its name ("<name> · <phone>" or "<name> · <phone> 2",
 * a phone label holding no " · "). The merge puts that renamed copy after every version already on the server, so of
 * several such copies it is the last. -1 when it is gone.
 */
export function findVersion(versions: readonly StoredVersion[], wanted: StoredVersion | null): number {
  if (wanted == null) return -1;
  const print = JSON.stringify(wanted);
  const same = versions.findIndex((each) => JSON.stringify(each) === print);
  if (same >= 0) return same;
  const prefix = `${wanted.name} · `;
  const body = JSON.stringify({ ...wanted, name: "" });
  const renamed = (each: StoredVersion) => each.name.startsWith(prefix) && !each.name.slice(prefix.length).includes(" · ") && JSON.stringify({ ...each, name: "" }) === body;
  return versions.map(renamed).lastIndexOf(true);
}

const NONE: ScrollVersions = { versions: [], selected: null };

/** A gig's sheet: `live` in its running session, and `planned` outside one, where the chord view is as the band planned it. */
export type GigSheet = "planned" | "live";

/**
 * A song's versions as a gig plays them: the timing each phone scrolls by, as taught or learned here, the player's own
 * chord view, and no other setting. Kept in a gig, a leader's own tempo would be the band's count-in.
 */
const forGig = ({ versions, selected }: ScrollVersions): ScrollVersions => ({ versions: versions.map(({ name, bpm, marks, tempo, learned, notation }) => ({ name, bpm, marks, tempo, learned, notation })), selected });

type Patch = Partial<Draft> | ((draft: Draft) => Partial<Draft>);

/**
 * One visit to a song: the draft held over the version in use, and the pick on a song that keeps nothing. The keeper is
 * the owner whose draft this is: undefined on a song that keeps nothing, and while the phone cannot name its account,
 * when the draft lives in memory until it can.
 */
interface Visit {
  ref: SongRef | null;
  /** Whether what changes here is kept. A band song in a gig keeps nothing, and the same song outside one does. */
  kept: boolean;
  keeper: Owner;
  draft: Draft | null;
  selected: number | null;
  /** The version last in use, as stored. A sync can move it in the list, so it is found again the way the merge finds it. */
  lastVersion: StoredVersion | null;
}

/** A version to pick: an index, null for Original, or "mine", the version My version means once any question is answered. */
export type Target = number | null | "mine";

/** The question on screen: the change it is about, the song's title, the owner it was asked under, the page it was asked over, a pick waiting on the answer, and whether the phone refused the last Save. */
export interface Asked extends Change {
  title: string;
  owner: Owner;
  at: string | null;
  pick?: { to: Target };
  refused: boolean;
}

const opened = (ref: SongRef | null, keeper: Owner, kept: boolean, { versions, selected }: ScrollVersions): Visit => ({
  ref,
  kept,
  keeper,
  draft: ref != null && kept ? heldDraft(keeper, ref) : null,
  selected,
  lastVersion: selected == null ? null : (versions[selected] ?? null),
});

/**
 * The owner changed on the same song: a sign-in or a sign-out, not a leave. A change made before the phone could name
 * its account becomes the new owner's draft, whether that is the account that answered or the signed-out player.
 * Otherwise the new owner's own draft shows.
 */
function renamed(visit: Visit, keeper: Owner): Visit {
  if (visit.ref == null) return { ...visit, keeper, draft: null };
  const carried = visit.keeper === undefined ? visit.draft : null;
  if (carried && keeper !== undefined) holdDraft(keeper, visit.ref, carried);
  return { ...visit, keeper, draft: carried ?? heldDraft(keeper, visit.ref) };
}

/**
 * The song's versions and the draft over the version in use. An own song keeps the draft on this phone for this
 * account until a Save or a Don't save, so a choice the player made holds even when it matches today's default, and
 * leaving a song whose draft differs asks the question over the page it went to. A move to a Live sheet never asks;
 * the change stays and asks when the song is next left. A pick of another version asks first. Tapping outside the
 * question, or a move off the page it was asked over, keeps the change for later; an account change closes it. A song that
 * keeps nothing (`songRights`, and any song of a `gig`, see `forGig`) holds the draft, and any version
 * picked, only until the player leaves it, and never asks. Every change the controls make goes through `set`.
 * The chord view is the player's own in a running session too: it is held where the song's page holds it (`holdView`).
 * A shared key (src/shared-key.ts) is laid over the draft as shown. The player's own key stays under it as it was.
 * The page is the screen's address, so a song that loads after the page shows keeps the question; it defaults to the song.
 * The question is tied to the screen alone: a page that rewrites only its query, as a band page adds ?s=members, keeps it.
 */
export function useSongVersion(song: Song | null, owner: Owner, personal: PersonalDefaults, live = false, page: string | null = song?.ref ?? null, gig: GigSheet | null = null) {
  const screen = page?.split("?")[0].replace(/\/$/, "") ?? null;
  const ref = song?.ref ?? null;
  const keeps = song == null || (!gig && songRights(song, owner).keepsSettings);
  const keeper = keeps ? owner : undefined;
  const sharedKey = useSharedKey(ref);
  if (owner !== undefined && memory.size > 0) flushMemory(owner);
  const [stored, setStored] = useStored(() => (ref == null ? NONE : gig ? forGig(loadScrollVersions(ref)) : loadScrollVersions(ref)), gig ? `gig ${ref}` : ref);
  const [slot, setVisit] = useState(() => opened(ref, keeper, keeps, stored));
  const [question, setQuestion] = useState<Asked | null>(null);
  const seen = useRef<Asked | null>(null);

  const leaving = slot.ref !== ref ? seen.current : null;
  // A change made before the phone could name its account, left in the render that names it: the flush above handed it to the owner.
  const holder = leaving && leaving.keeper === undefined && owner !== undefined ? owner : leaving?.keeper;
  if (leaving) forgetIfDeleted(holder, leaving.ref);
  const left = leaving && leaving.ref === slot.ref && !live && heldDraft(holder, leaving.ref) !== null ? leaving : null;
  const visit = slot.ref !== ref || slot.kept !== keeps ? opened(ref, keeper, keeps, stored) : slot.keeper !== keeper ? renamed(slot, keeper) : slot;
  if (visit !== slot) setVisit(visit);
  const pending = left ? { ...left, at: screen } : question;
  // Asked before the phone could name its account: once it can, the change is the new owner's (see `renamed`), and so is the question.
  const asking = pending && pending.owner === undefined && pending.keeper === undefined && owner !== undefined ? { ...pending, owner, keeper: owner } : pending;
  const shown = asking && asking.owner === owner && asking.at === screen && (asking.pick || asking.ref !== ref) ? asking : null;
  if (shown !== question) setQuestion(shown);

  const versions = stored.versions.map(fromStored);
  const selected = keeps ? stored.selected : visit.selected;
  const version = selected == null ? null : (versions[selected] ?? null);
  const inUse = selected == null ? null : (stored.versions[selected] ?? null);
  const last = inUse != null ? -1 : findVersion(stored.versions, visit.lastVersion);
  const mine = inUse != null ? selected : last >= 0 ? last : versions.length > 0 ? versions.length - 1 : null;
  const defaults = song ? songDefaults(song, personal) : null;
  const base = defaults ? baseline(version, defaults) : null;
  const changed = keeps && visit.draft != null && base != null && differs(visit.draft, base);
  const view = ref != null && (gig === "live" || (keeps && !visit.draft)) ? held(owner, ref)?.notation : undefined;
  // In a session a view kept for the song itself comes before the version's. A planned sheet takes neither.
  const notation = gig === "planned" ? defaults?.notation : (view ?? (gig && ref != null && base ? loadNotation(ref, base.notation) : undefined));
  const sheet = visit.draft ?? base;
  const draft = sheet && notation ? { ...sheet, notation } : sheet;
  const latest = useRef(draft);
  latest.current = draft;

  const unsaved: Asked | null = song && ref && changed && visit.draft ? { keeper, ref, draft: visit.draft, selected, over: selected == null ? null : (stored.versions[selected] ?? null), title: song.title, owner, at: screen, refused: false } : null;
  useEffect(() => {
    seen.current = unsaved;
  });

  const keepDraft = (next: Draft | null) => {
    if (ref == null) return;
    if (keeps) holdDraft(keeper, ref, next);
    setVisit((current) => ({ ...current, draft: next }));
  };

  const set = (patch: Patch) => {
    if (!latest.current || !base) return;
    const change = { ...(patch instanceof Function ? patch(latest.current) : patch) };
    if (sharedKey) delete change.semitones;
    if (gig && ref != null && change.notation) {
      const own = loadSongVersions(ref);
      holdView(owner, ref, { notation: change.notation }, defaults && baseline(own.versions[own.selected ?? -1] ?? null, defaults));
    }
    if (Object.keys(change).length === 0) return;
    const next = { ...latest.current, ...change };
    if (next.chart !== undefined && song && JSON.stringify(chartBody(next.chart)) === JSON.stringify(song.body)) {
      delete next.chart;
    }
    latest.current = next;
    keepDraft(next);
    const nextChanged = keeps && differs(next, base);
    seen.current =
      song && ref && nextChanged
        ? { keeper, ref, draft: next, selected, over: selected == null ? null : (stored.versions[selected] ?? null), title: song.title, owner, at: screen, refused: false }
        : null;
  };

  const write = (change: (current: ScrollVersions) => ScrollVersions): boolean => {
    if (ref == null || !keeps) return false;
    const next = updateScrollVersions(ref, change);
    if (next) setStored(next);
    return next !== null;
  };

  const resolve = (to: Target) => (to === "mine" ? mine : to);

  const pick = (index: number | null, before = inUse, list = stored.versions) => {
    const remember = (current: Visit): Visit => ({ ...current, draft: null, lastVersion: (index == null ? before : list[index]) ?? current.lastVersion });
    if (!keeps) return setVisit((current) => ({ ...remember(current), selected: index }));
    if (write((current) => ({ ...current, selected: index }))) {
      if (ref != null) holdDraft(keeper, ref, null);
      setVisit(remember);
    }
  };

  /** After an answer about the song on screen, the hook shows what is stored now, then makes the pick that waited. */
  const answered = (asked: Asked, saved: ScrollVersions | null) => {
    setQuestion(null);
    if (asked.ref !== ref) return;
    if (saved) setStored(saved);
    const kept = saved ? (saved.selected == null ? null : (saved.versions[saved.selected] ?? null)) : asked.over;
    setVisit((current) => ({ ...current, draft: null, lastVersion: kept ?? current.lastVersion }));
    if (asked.pick) pick(asked.pick.to === "mine" && saved ? saved.selected : resolve(asked.pick.to), saved ? kept : undefined, saved?.versions);
  };

  const edit = (index: number, change: (version: StoredVersion) => StoredVersion) =>
    write((current) => ({ ...current, versions: current.versions.map((each, i) => (i === index ? change(each) : each)) }));

  return {
    versions,
    selected,
    version,
    mine,
    draft: draft && { ...draft, semitones: shownSemitones(visit.draft?.semitones ?? version?.semitones ?? null, personal.transpose, sharedKey) },
    locked: song != null && locked(song),
    keeps,
    sharedKey,
    question: shown,
    set,
    select: (to: Target) => (unsaved ? setQuestion({ ...unsaved, pick: { to } }) : pick(resolve(to))),
    save: () => {
      if (!shown) return;
      const saved = saveChange(shown);
      if (saved) answered(shown, saved);
      else setQuestion({ ...shown, refused: true });
    },
    drop: () => {
      if (!shown) return;
      dropChange(shown);
      answered(shown, null);
    },
    later: () => setQuestion(null),
    rename: (index: number, name: string) => edit(index, (each) => ({ ...each, name })),
    retime: (index: number, tempo: Tempo[]) => edit(index, (each) => (each.bpm !== undefined && each.marks !== undefined ? withTempo({ ...each, bpm: each.bpm, marks: each.marks }, tempo) : each)),
    remove: (index: number) => {
      return write((current) => ({
        versions: current.versions.filter((_, i) => i !== index),
        selected: current.selected === index || current.selected == null ? null : current.selected > index ? current.selected - 1 : current.selected,
      }));
    },
  };
}

export type SongVersionState = ReturnType<typeof useSongVersion>;
