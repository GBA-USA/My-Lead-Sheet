import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { FieldCounter, type Owner } from "./account";
import { content } from "./band-library";
import { songFromSent } from "./band-library-model";
import { bandSong, type BandEdit } from "./band-play";
import { NOT_SAVED_WORDS, holdRow, useBandSave } from "./band-song-save";
import { tempoChoices } from "./bpm-detect";
import { songToChordPro } from "./chordpro";
import { dropKeptEdit, loadKeptEdit, NEW_SONG, typedNew, useKeptEdit, useKeptEditElsewhere, type Form } from "./editor-draft";
import { shieldTaps, trapTab, useEscape } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import { initialMetronomeBpm } from "./metronome";
import { useMetronome } from "./metronome-view";
import { parseHash, screenHash, songHref } from "./route";
import { songYouHave } from "./search";
import { YouHaveIt } from "./search-box";
import { LeadSheet } from "./sheet";
import { parseBpm } from "./song-data-editor";
import { BpmField, SongDataEditor } from "./song-timing-form";
import { LoadNote } from "./song-editor-loader";
import { chordsSearchUrl, lengthText, pasteLookup, type CatalogSong, type Lookup } from "./song-search-model";
import { browserSearcher, SongSearch, WebSearchLink } from "./song-search";
import { leftOutParts } from "./import-safety";
import type { Draft } from "./song-import-model";
import { CAPO_VIEW, capoNote, readPaste, type CapoView, type Pasted } from "./song-paste";
import { KEY_ROOTS, ownSong, parseSheet, sectionsToText, sheetProblem, type SongFacts, type SongMeta } from "./song-text";
import { hasChart, loadDraft, loadSongVersions } from "./song-version";
import { addOwnSong, loadLibrary, loadSongData, removeOwnSong, replaceOwnSong, saveSongData, songByRef, withSongData } from "./storage";
import type { ChartSection, Song, SongData, SongRef } from "./types";

/** Which song sheet is open over the page: timing, a new song, the open song's chart, the Delete question, Import files, or a paste from the start panel. */
export type SongEdit = "timing" | "new" | "chart" | "delete" | "import" | { paste: string };

type ImportProps = { songs: Song[]; files: File[]; editor: (start: Draft, done: (songId: number | null) => void) => ReactNode; onClose: () => void };
/** Import files and its readers load on the first tap, so the main script keeps its size. The service worker holds every built file, so it opens offline too. */
const SongImport = lazySheet<ImportProps>(
  () => import("./song-import").then((module: { SongImport: (props: ImportProps) => ReactNode }) => module.SongImport),
  (props) => <LoadNote title="Import files" words={IMPORT_NOTE} failed onClose={props.onClose} />,
  (props) => <LoadNote title="Import files" words={IMPORT_NOTE} failed={false} onClose={props.onClose} />,
);

const IMPORT_NOTE = {
  notLoaded: "Import files couldn't load. Check your connection and try again.",
  opening: "Opening Import files…",
};

const NOT_SAVED = "This phone couldn't save the song. Free some space and try again.";
const BAD_BPM = "BPM must be a whole number the metronome can play";
const BAD_TIME = "Time signature must be beats over 1, 2, 4, 8, 16 or 32, like 4/4 or 6/8";
/** The note values a time signature counts in. */
const BEAT_NOTES = new Set([1, 2, 4, 8, 16, 32]);
const MAX_BEATS = 32;

/**
 * Why the folded details can't be saved, or null: a BPM the metronome can't play, or a time signature whose numbers no
 * bar holds (99/99, 4/3). A time signature that starts with words, or that adds words after its numbers ("7/4 on the
 * verse riff"), keeps its words; only the numbers it starts with are checked.
 */
export function detailsProblem(form: Pick<Form, "bpm" | "timeSignature">): string | null {
  if (form.bpm.trim() && parseBpm(form.bpm) == null) return BAD_BPM;
  const meter = /^\s*(\d+)\s*\/\s*(\d+)/.exec(form.timeSignature);
  if (meter && !(Number(meter[1]) >= 1 && Number(meter[1]) <= MAX_BEATS && BEAT_NOTES.has(Number(meter[2])))) return BAD_TIME;
  return null;
}
const SECTION_BUTTONS = ["Verse", "Chorus", "Bridge"] as const;

/** The fields under Song details, which fold away once the song has a title. */
const DETAILS: readonly (keyof Form)[] = ["title", "artist", "keyRoot", "keyMode", "bpm", "timeSignature"];
/** Why a lookup gave no guess, for the part of the song it was looking for. */
const NO_LOOKUP: Record<"offline" | "failed", (missing: string) => string> = {
  offline: (missing) => `You're offline, so the ${missing} can't be looked up. Try again when you're back online.`,
  failed: (missing) => `The song list didn't answer, so the ${missing} can't be looked up. Try again in a moment.`,
};

const formOf = (song?: Song): Form => ({
  title: song?.title ?? "",
  artist: song?.artist ?? "",
  keyRoot: song?.keyRoot ?? "C",
  keyMode: song?.keyMode ?? "major",
  bpm: song?.tempo == null ? "" : String(song.tempo),
  timeSignature: song?.timeSignature ?? "4/4",
  chart: song ? sectionsToText(song.body) : "",
  keyNote: song?.keyNote ?? "",
});

/**
 * A library song as one text, so an edit can tell whether the song was saved again after it started. Only the
 * library's copy counts: Song timing's values live beside it and are written without a word to the page.
 */
const printOf = (song: Song | undefined) => (song ? JSON.stringify(content(song)) : "");
/** The library's copy of a song as stored now, read past this page's copy: another tab may have saved it since. */
const storedNow = (ref: SongRef) => songByRef(loadLibrary().songs, ref);
const savedAs = (song: Song | undefined, over: string) => {
  const form = formOf(song);
  return { song, over, form, sections: parseSheet(form.chart).sections };
};
/** A change Save would store: a detail typed differently, or a chart that reads as other sections. */
const changedFrom = (saved: Form, form: Form, savedSections: ChartSection[], sections: ChartSection[]) =>
  (Object.keys(saved) as (keyof Form)[]).some((field) => field !== "chart" && saved[field] !== form[field]) || JSON.stringify(savedSections) !== JSON.stringify(sections);

const EDIT_WORDS = {
  restored: "Your changes from before are back. They aren't saved yet.",
  "other-tab": "This song is open in Edit in another tab or window too. Your changes here are kept only in this tab until you save.",
  "not-kept": "This phone couldn't keep a copy of your changes. Save before you leave this page.",
  changed: "This song changed since you opened it here: it was saved in another tab or window. Replace with mine puts your version in its place. Cancel keeps the saved one and drops yours.",
  kept: "You have changes to this song that you haven't saved.",
  bandChanged: "Someone in the band changed it first. The latest is below, and your text is still here. Replace with mine puts your version in its place. Cancel keeps the latest and drops yours.",
  typedOn: "Saved. What you typed since isn't saved yet.",
  originalChart: "You are editing the Original. Your version keeps its own words and chords.",
};

/** The same notes for a new song not yet saved, which has no saved song to change. "not-kept" says what an Edit's says. */
const NEW_WORDS = {
  restored: "Your new song from before is back. It isn't saved yet.",
  "other-tab": "A new song is open in another tab or window too. What you type here is kept only in this tab until you save.",
  "not-kept": EDIT_WORDS["not-kept"],
};

/** Cancel or Escape on a typed new song, or (`edit`) on a saved song with a change not saved. */
const ASK_WORDS = {
  kept: "Keep this song as a draft? It isn't saved yet. The next + Add a song opens on it.",
  unkept: "This phone isn't keeping a copy of this song, so closing loses it. Discard it?",
  edit: "Your changes to this song aren't saved yet. Discard them?",
};

/** One paste: the raw text, what the box held before it, and which reading of it the box shows. */
type Paste = { raw: string; before: string; view: CapoView | "raw"; pasted: Pasted };

const NOTHING = "Nothing here looks like a chart. It is in the box as pasted.";
/** A key note a capo paste wrote, in either view. */
const CAPO_NOTE = /^Capo \d+/;

const after = (before: string, text: string) => (before.trim() ? `${before.trimEnd()}\n\n${text}` : text);
/** "Use it as pasted" shows the paste's own lines, with an app copy's breaks undone so a label is no heading of its own. A paste keeps at most 12000 characters, as the box and the server do. */
const shown = (paste: Paste) => after(paste.before, paste.view === "raw" ? (paste.pasted.asPasted ?? paste.raw) : paste.pasted.chart).slice(0, 12000);
const bpmOf = (facts: SongFacts) => (facts.tempo != null && parseBpm(String(facts.tempo)) != null ? String(facts.tempo) : null);
const list = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

/**
 * The form after a paste. The box takes the chart after what it held, and each fact fills a field `open` allows: a blank
 * field, or one the player has not touched in a new song. Any other difference waits as a chip. A paste that opens
 * the editor (the start panel's) goes through here too, by `takePaste`.
 */
function formWithPaste(form: Form, paste: Paste, open: (field: keyof Form) => boolean): Form {
  const { facts } = paste.pasted;
  const next = { ...form, chart: shown(paste) };
  const bpm = bpmOf(facts);
  if (facts.title && open("title")) next.title = facts.title;
  if (facts.artist && open("artist")) next.artist = facts.artist;
  if (facts.keyRoot && facts.keyMode && open("keyRoot") && open("keyMode")) Object.assign(next, { keyRoot: facts.keyRoot, keyMode: facts.keyMode });
  if (bpm && open("bpm")) next.bpm = bpm;
  if (facts.timeSignature && open("timeSignature")) next.timeSignature = facts.timeSignature;
  const capoNoted = CAPO_NOTE.test(form.keyNote);
  if (facts.capo && (open("keyNote") || capoNoted)) next.keyNote = capoNote(facts.capo, paste.view === "raw" ? "shapes" : paste.view);
  // A paste that fills the whole box takes the place of the chart a capo note was about.
  else if (capoNoted && !paste.before.trim()) next.keyNote = "";
  return next;
}

const hasLyrics = (sections: ChartSection[]) => sections.some((section) => section.lines.some((line) => Boolean(line.lyrics?.trim())));
const hasChords = (sections: ChartSection[]) => sections.some((section) => section.lines.some((line) => Boolean(line.chords?.trim() || line.bars?.trim())));

/** A fact that differs from what the form holds, as one tap that takes it. */
function chipsFor(form: Form, facts: SongFacts): { label: string; take: Partial<Form> }[] {
  const bpm = bpmOf(facts);
  const altTempos =
    bpm && bpm === form.bpm
      ? tempoChoices(Number(bpm))
          .filter((choice) => choice.feel !== "Suggested" && String(choice.bpm) !== form.bpm)
          .map((choice) => ({ label: `Use ${choice.bpm} bpm (${choice.feel.toLowerCase()})`, take: { bpm: String(choice.bpm) } }))
      : [];
  return [
    ...(facts.keyRoot && facts.keyMode && (facts.keyRoot !== form.keyRoot || facts.keyMode !== form.keyMode)
      ? [{ label: `Use ${facts.keyRoot} ${facts.keyMode}`, take: { keyRoot: facts.keyRoot, keyMode: facts.keyMode } }]
      : []),
    ...(bpm && bpm !== form.bpm ? [{ label: `Use ${bpm} bpm`, take: { bpm } }] : []),
    ...altTempos,
    ...(facts.timeSignature && facts.timeSignature !== form.timeSignature ? [{ label: `Use ${facts.timeSignature}`, take: { timeSignature: facts.timeSignature } }] : []),
  ];
}

/** What the paste found and what it left out, in the player's words. */
function pasteStatus({ view, pasted }: Paste, wordsBelow = false): string {
  if (view === "raw") return pasted.chart.trim() ? "It is in the box as pasted." : NOTHING;
  const { facts, leftOut } = pasted;
  const found = [
    ...(facts.keyRoot ? [`key ${facts.keyRoot} ${facts.keyMode}`] : []),
    ...(facts.tempo ? [`${facts.tempo} bpm`] : []),
    ...(facts.timeSignature ? [`${facts.timeSignature} time`] : []),
    ...(facts.capo ? [`capo ${facts.capo}`] : []),
  ];
  const left = leftOutParts(leftOut);
  const lead = wordsBelow ? "Taken as words. Words go below the chart so the chords stay." : found.length ? `Found ${found.join(", ")}.` : "Taken as words.";
  const words = [lead, ...(left.length ? [`Left out ${list(left)}.`] : [])];
  return words.join(" ");
}

/** The sheets App opens over a song or My Songs. `song` is the open song, as shown. */
export function SongEditors({
  editing,
  song,
  songs,
  userId,
  owner,
  files = [],
  band,
  onSongData,
  onTempo,
  onSignedOut,
  onSignIn,
  onClose,
}: {
  editing: SongEdit | null;
  song: Song | undefined;
  songs: Song[];
  /** The signed-in account. Import files belongs to it, and closes when it changes. */
  userId: string | null;
  /** Whose unsaved edits on this phone the editor keeps and shows: an account, null signed out, undefined while unnamed. */
  owner: Owner;
  /** Files dropped on the page, for Import files to read first. */
  files?: File[];
  /** The open song is a band's and its chart is this account's to change. Edit then changes the band's row. */
  band?: BandEdit;
  onSongData: (song: Song, data: SongData) => void;
  /** The open song's tempo was saved; `song` is the song as it was. */
  onTempo: (song: Song, tempo: number | null) => void;
  /** A save was answered 401. */
  onSignedOut: () => void;
  onSignIn: () => void;
  onClose: () => void;
}) {
  // The pile belongs to the account that picked it. Another account, or none, closes the sheet with no question.
  const picker = useRef(userId);
  useEffect(() => {
    if (picker.current === userId) return;
    picker.current = userId;
    if (editing === "import") onClose();
  }, [userId]);
  /**
   * A new song kept from before a reload opens again over My Songs, once a page load, when the account it belongs to is
   * the one signed in. Leaving the page closes it and keeps it, as a tab or Back closes + Add a song.
   */
  const [newAgain, setNewAgain] = useState(false);
  const [lookedForNew, setLookedForNew] = useState(false);
  // Looked for once, as soon as the account is known: state set while rendering, so React draws the editor in the same pass.
  if (!lookedForNew && owner !== undefined && !(owner !== null && userId === null)) {
    setLookedForNew(true);
    setNewAgain(owner !== null && owner === userId && editing === null && parseHash(window.location.hash).name === "songs" && loadKeptEdit(owner, NEW_SONG) !== null);
  }
  useEffect(() => {
    if (!newAgain) return;
    const left = () => setNewAgain(false);
    window.addEventListener("hashchange", left);
    return () => window.removeEventListener("hashchange", left);
  }, [newAgain]);
  /** The song whose kept edit Keep editing opened. Another song, or none, ends it. */
  const [reopened, setReopened] = useState<SongRef | null>(null);
  const [dropped, setDropped] = useState(0);
  const ref = song?.ref ?? null;
  const own = song?.ref.startsWith("local/") ?? false;
  useEffect(() => setReopened(null), [ref]);
  /**
   * The band song in Edit, as it was when Edit opened. The band goes on changing under it: the row, the order of the set
   * that is up, or whether the song is in the band at all, and the save is still for this song. It lasts as long as More's
   * Edit does, or the page whose note opened it, and only for the account it opened for.
   */
  const [opened, setOpened] = useState<{ band: BandEdit; at: string | null } | null>(null);
  const page = screenHash(window.location.hash);
  const bandOpen = opened && opened.band.owner === owner && (opened.at === null ? editing === "chart" : opened.at === page) ? opened.band : null;
  if (opened && !bandOpen) {
    setOpened(null);
    setReopened(null);
  }
  const fromNote = editing === null && reopened !== null && reopened === band?.song.ref;
  if (band && !opened && (editing === "chart" || fromNote)) setOpened({ band, at: fromNote ? page : null });
  // Another account signed in over Edit: the first one's text leaves the screen, and stays kept as theirs.
  const editor = useRef(owner);
  useEffect(() => {
    if (editor.current === owner) return;
    editor.current = owner;
    if (editing === "chart" && !own) onClose();
  }, [owner]);
  /** What is on screen now, for a save answered after the page moved on. */
  const now = useRef({ ref, owner, onTempo });
  now.current = { ref, owner, onTempo };
  const place = parseHash(window.location.hash).name;
  const onSongPage = editing === null && !bandOpen && ref !== null && reopened !== ref && (place === "song" || (place === "band-song" && band !== undefined));
  const elsewhere = useKeptEditElsewhere(owner, ref);
  /** The open song's kept edit, for the note. Read again when this page throws it away, and when another tab keeps, changes or removes it. */
  const kept = useMemo(() => (onSongPage && ref ? loadKeptEdit(owner, ref) : null), [onSongPage, ref, owner, dropped, elsewhere]);
  if (bandOpen) {
    const { song: chart, owner: editorOf } = bandOpen;
    /** A metronome held at the band's tempo goes to the new one. One the player set, or a tempo of their own, stays. */
    const followBand = (from: Song, tempo: number | null) => {
      if (now.current.ref !== from.ref || now.current.owner !== editorOf || loadSongData(from.ref).tempo != null) return;
      const { versions, selected } = loadSongVersions(from.ref);
      const picked = selected === null ? null : versions[selected]?.bpm;
      if (picked == null && loadDraft(editorOf, from.ref)?.bpm === initialMetronomeBpm(from.tempo)) now.current.onTempo(from, tempo);
    };
    const close = () => {
      setOpened(null);
      setReopened(null);
      onClose();
    };
    return <SongEditor key={chart.ref} song={chart} songs={songs} owner={owner} band={bandOpen} signedIn={userId !== null} onBandTempo={followBand} onSignedOut={onSignedOut} onSignIn={onSignIn} onClose={close} />;
  }
  if (editing === null && own && song && reopened === song.ref) {
    return <SongEditor song={song} songs={songs} owner={owner} onTempo={(tempo) => onTempo(song, tempo)} onClose={() => setReopened(null)} />;
  }
  if (editing === null && song && kept) {
    return (
      <KeptNote
        onKeep={() => setReopened(song.ref)}
        onDiscard={() => {
          dropKeptEdit(owner, song.ref);
          setDropped((count) => count + 1);
        }}
      />
    );
  }
  if (editing === "import") {
    if (!userId || picker.current !== userId) return null;
    const editor = (start: Draft, done: (songId: number | null) => void): ReactNode => <SongEditor songs={songs} start={start} onSaved={done} onClose={() => done(null)} />;
    return <SongImport key={userId} songs={songs} files={files} editor={editor} onClose={onClose} />;
  }
  if (editing === "new" || (newAgain && editing === null)) {
    const closeNew = () => {
      setNewAgain(false);
      onClose();
    };
    return <SongEditor songs={songs} owner={owner} onClose={closeNew} />;
  }
  if (!song) return null;
  // A band's chart is never edited as an own song, whatever asked for it.
  if (editing === "chart" && !own) return null;
  if (editing === "chart") return <SongEditor song={song} songs={songs} owner={owner} onTempo={(tempo) => onTempo(song, tempo)} onClose={onClose} />;
  if (typeof editing === "object" && editing !== null) {
    return <SongEditor song={song} songs={songs} owner={owner} initialPaste={editing.paste} onTempo={(tempo) => onTempo(song, tempo)} onClose={onClose} />;
  }
  if (editing === "delete") return <DeleteSong song={song} onClose={onClose} />;
  if (editing === "timing") return <SongDataEditor song={song} original={withSongData(songByRef(songs, song.ref)!, {})} onSave={(data) => onSongData(song, data)} onClose={onClose} />;
  return null;
}

/**
 * Initial editor state: the open song, or a draft such as a row of Import files (a field the file named none of takes
 * the form's default), or the player's kept unsaved edit of the song, plus a paste handed in from the start panel.
 */
function initialEditor(song: Song | undefined, initialPaste: string | undefined, draft: Draft | undefined, kept?: Form) {
  const base = kept ?? (draft ? { ...draft, keyRoot: draft.keyRoot || "C", timeSignature: draft.timeSignature || "4/4" } : formOf(song));
  if (initialPaste === undefined) return { form: base, paste: null as Paste | null, short: false, waiting: false, wordsBelow: false };
  if (!initialPaste.trim()) return { form: base, paste: null as Paste | null, short: false, waiting: true, wordsBelow: false };
  const pasted = readPaste(initialPaste);
  const existing = base.chart;
  if (!pasted.chart.trim()) {
    const rawPaste: Paste = { raw: initialPaste, before: existing, view: "raw", pasted: { facts: {}, chart: "", leftOut: [] } };
    return { form: formWithPaste(base, rawPaste, () => false), paste: rawPaste, short: false, waiting: false, wordsBelow: false };
  }
  const chordsOnlySong = Boolean(song && hasChords(song.body) && !hasLyrics(song.body));
  const pastedSections = parseSheet(pasted.chart).sections;
  const wordsBelow = Boolean(chordsOnlySong && hasLyrics(pastedSections) && !hasChords(pastedSections));
  const next: Paste = { raw: initialPaste, before: wordsBelow ? existing : "", view: CAPO_VIEW, pasted };
  return { form: formWithPaste(base, next, (field) => base[field].trim() === ""), paste: next, short: true, waiting: false, wordsBelow };
}

/**
 * One screen to write a song or change one the player made: the details, then the chart as text, typed or pasted,
 * drawn below by the normal chart as it is typed. Only a band's song is saved to the server (`band`). A paste that leaves the title or
 * artist blank asks the public song catalog for them, and what it finds waits as guesses the player taps.
 */
function SongEditor({
  song,
  songs,
  start,
  onSaved,
  initialPaste,
  owner,
  band,
  signedIn = true,
  onTempo,
  onBandTempo,
  onSignedOut,
  onSignIn,
  onClose,
}: {
  song?: Song;
  songs: Song[];
  /** A new song's fields to start from, such as a row of Import files. */
  start?: Draft;
  /** Takes a new song's id in place of opening it. */
  onSaved?: (id: number) => void;
  initialPaste?: string;
  /**
   * Whose kept unsaved edit this editor opens on and keeps: of `song`, or of the new song + Add a song writes. A new
   * song from `start`, such as a row of Import files, keeps none.
   */
  owner?: Owner;
  /** `song` is this band's row, and Save changes that row and nothing of the player's own. */
  band?: BandEdit;
  signedIn?: boolean;
  onTempo?: (tempo: number | null) => void;
  /** The band's row was saved; `song` is the band's song as it was. */
  onBandTempo?: (song: Song, tempo: number | null) => void;
  onSignedOut?: () => void;
  onSignIn?: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const ids = { title: useId(), artist: useId(), key: useId(), mode: useId(), time: useId(), chart: useId(), hint: useId(), details: useId(), pasteHere: useId() };
  /** Where this editor's unsaved change is kept: the song's own place, or the new song's. */
  const keptRef = song?.ref ?? (start ? null : NEW_SONG);
  const [initial] = useState(() => {
    const loaded = keptRef ? loadKeptEdit(owner, keptRef) : null;
    const over = loaded?.kept.over ?? printOf(band ? song : song && songByRef(songs, song.ref));
    return { ...initialEditor(song, initialPaste, start, loaded?.kept.form), over, raw: loaded?.raw ?? null };
  });
  /** The song as saved when the editor opened, or as this editor last saved it to the band, to tell a change from it. `over` is what a kept edit is over. */
  const [saved, setSaved] = useState(() => savedAs(song, initial.over));
  const [form, setForm] = useState(() => initial.form);
  const [short, setShort] = useState(() => initial.short);
  const [wordsBelow, setWordsBelow] = useState(() => initial.wordsBelow);
  /** Whether the player wants the details open. With no title they are open either way. */
  const [detailsWanted, setDetailsWanted] = useState(() => !initial.form.title.trim());
  const [lookup, setLookup] = useState<Lookup>({ kind: "idle" });
  /** The guess the player tapped, as the fields held it then. Its length is stored while they still do. */
  const [took, setTook] = useState<{ title: string; artist: string; lengthSec: number | null } | null>(null);
  const searcher = useMemo(browserSearcher, []);
  const titleRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  /**
   * How many times Paste a sheet found nothing it could read, while the chart box waits for the player's own paste; 0
   * when it does not. The box is then the place to paste: a paste there is taken as the sheet.
   */
  const [waiting, setWaiting] = useState(() => (initial.waiting ? 1 : 0));
  const pasteHereRef = useRef<HTMLParagraphElement>(null);
  const [have, setHave] = useState<Song | null>(null);
  const [pasting, setPasting] = useState<Paste | null>(() => initial.paste);
  /** How many pastes the editor has taken. Each one brings the preview into view; a switch of the same paste does not. */
  const [taken, setTaken] = useState(0);
  const touched = useRef(new Set<keyof Form>());
  const chartRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLElement>(null);
  const parsed = useMemo(() => parseSheet(form.chart), [form.chart]);
  /**
   * A change Save would store, kept on this phone while it lasts. A chart of nothing but spaces is nothing to keep. A
   * new song is kept once it has a title, artist or chart typed.
   */
  const unsaved = song
    ? form.chart.trim() !== "" && changedFrom(saved.form, form, saved.sections, parsed.sections)
    : keptRef !== null && typedNew(form);
  const keeping = useKeptEdit(owner, keptRef, unsaved ? { form, over: saved.over } : null, initial.raw);
  /** Cancel or Escape on a typed new song waits here for Keep draft or Discard; on a changed saved song, for Keep editing or Discard changes. */
  const [asking, setAsking] = useState(false);
  const askRef = useRef<HTMLDivElement>(null);
  /** Save found the song saved somewhere else since this edit began, and waits for Replace with mine. */
  const [savedElsewhere, setSavedElsewhere] = useState(false);
  const tempo = parseBpm(form.bpm);
  const meta: SongMeta = { title: form.title, artist: form.artist, keyRoot: form.keyRoot, keyMode: form.keyMode, tempo, timeSignature: form.timeSignature };
  const guessLength = took && took.title === form.title && took.artist === form.artist ? took.lengthSec : null;
  const stored = (before?: Omit<Song, "ref" | "id">) => ({ ...ownSong(meta, parsed.sections, before), keyNote: form.keyNote, officialRuntimeSec: before?.officialRuntimeSec ?? guessLength });
  /** The song this edit changes: what it says beside the fields here is kept. */
  const before = band ? saved.song : song;
  const next = stored(before && content(before));
  const preview: Song = { ...next, title: form.title.trim() || "Untitled", ref: "draft/song", id: 0 };
  // A kept edit over an older row than the band has now: someone saved since, unless it was this very change.
  const [behind] = useState(() => band !== undefined && unsaved && initial.over !== printOf(song));
  const bandSave = useBandSave(band, band ? songToChordPro(next) : "", behind);
  const latest = band && bandSave.latest;
  const [typedOn, setTypedOn] = useState(false);
  const askSignIn = problem === NOT_SAVED_WORDS["signed-out"];
  const metronome = useMetronome(null, tempo);
  /** The paste's switches, while the box still holds what the paste put there. */
  const fresh = pasting && form.chart === shown(pasting) ? pasting : null;
  const untitled = !form.title.trim();
  const detailsOpen = detailsWanted || untitled;
  /** The folded details in one line. */
  const summary = [form.title, form.artist].map((part) => part.trim()).filter(Boolean).join(" · ");
  /** What a lookup is for, in the player's words, or "" when the song has both. */
  const missing = [...(untitled ? ["title"] : []), ...(form.artist.trim() ? [] : ["artist"])].join(" and ");
  /** The lookup, while it has something to say about a part the song still lacks. */
  const looking = missing && lookup.kind !== "idle" && lookup.kind !== "none" ? lookup : null;

  /** Asks the catalog for the title or artist the song still lacks. What comes back is shown, never written. */
  const look = () => {
    if (missing) return pasteLookup(searcher, form, parsed.sections, setLookup);
    searcher.stop();
    setLookup({ kind: "idle" });
  };

  /**
   * Cancel, or Escape: with nothing to lose the editor closes at once. A saved song with a change asks first: Keep
   * editing takes the question back, Discard changes throws the change away, kept copy and all, and the saved song
   * stays as it is. A new song with something typed asks too: Keep draft closes and keeps it for the next + Add a
   * song, Discard throws it away.
   */
  const cancel = () => {
    if (keptRef !== null && unsaved) return setAsking(true);
    discard();
  };
  const discard = () => {
    keeping.drop();
    onClose();
  };

  const dialogRef = useRef<HTMLFormElement>(null);
  /** What had focus as the editor opened: it gets focus back on close, if it is still on the page. */
  const [opener] = useState(() => document.activeElement);
  // The dialog itself takes focus, so Tab starts inside it and no field opens a phone keyboard. A waiting paste has put
  // the cursor in the chart box instead. On close, focus goes back to the opener, or to More when the opener is gone.
  useEffect(() => {
    if (!initial.waiting) dialogRef.current?.focus({ preventScroll: true });
    return () => {
      const back =
        opener instanceof HTMLElement && opener !== document.body && opener.isConnected
          ? opener
          : document.querySelector<HTMLElement>('.shell-header [aria-label="More"]');
      back?.focus({ preventScroll: true });
    };
    // Both are fixed for the editor's life, so this runs once, on open, and cleans up once, on close.
  }, [initial.waiting, opener]);
  // Escape while the question is up takes it back, so the player is where they were, with nothing lost.
  useEscape(() => (asking ? setAsking(false) : cancel()));
  useEffect(() => {
    if (!asking) return;
    askRef.current?.scrollIntoView({ block: "nearest" });
    askRef.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [asking]);
  useEffect(() => searcher.stop, [searcher]);
  // The place to paste comes on screen, with the cursor in the box, each time Paste a sheet finds nothing.
  useEffect(() => {
    if (!waiting) return;
    chartRef.current?.focus({ preventScroll: true });
    pasteHereRef.current?.scrollIntoView({ block: "center" });
  }, [waiting]);
  useEffect(() => {
    if (!taken) return;
    previewRef.current?.scrollIntoView({ block: "start" });
    look();
  }, [taken]);

  const set = <K extends keyof Form>(field: K) => (next: Form[K]) => {
    touched.current.add(field);
    setForm((current) => ({ ...current, [field]: next }));
    setProblem("");
    setTypedOn(false);
    setHave(null);
    setAsking(false);
    // A detail the player is typing stays on the page.
    if (DETAILS.includes(field)) setDetailsWanted(true);
    // A chart the player writes is no paste: the box stops waiting for one.
    if (field === "chart") setWaiting(0);
    // Guesses were for the title and artist as they stood. A lookup that never ran keeps its Try again.
    if (field === "title" || field === "artist") {
      searcher.stop();
      setLookup((current) => (current.kind === "offline" || current.kind === "failed" ? current : { kind: "idle" }));
    }
  };

  const pointAtTitle = () => {
    setDetailsWanted(true);
    titleRef.current?.focus();
  };

  /** A field a paste may fill: blank, or not yet touched in a new song. */
  const open = (field: keyof Form) => form[field].trim() === "" || (!song && !touched.current.has(field));

  const show = (next: Paste) => {
    setPasting(next);
    setWaiting(0);
    setProblem("");
    setHave(null);
    setForm((current) => formWithPaste(current, next, open));
  };

  /**
   * Cleans a pasted text into the box after `before`, and gives back what the box now shows. A paste that leaves nothing
   * goes in as pasted and fills no field.
   */
  const takePaste = (raw: string, before: string) => {
    const pasted = readPaste(raw);
    const next: Paste = pasted.chart.trim() ? { raw, before, view: CAPO_VIEW, pasted } : { raw, before, view: "raw", pasted: { facts: {}, chart: "", leftOut: [] } };
    setWordsBelow(false);
    show(next);
    setTaken((count) => count + 1);
    // A paste folds the details away, so the chart it brought has the screen. With no title they stay open.
    setDetailsWanted(false);
    return shown(next);
  };

  const takeChip = (take: Partial<Form>) => {
    for (const field of Object.keys(take) as (keyof Form)[]) touched.current.add(field);
    setForm((current) => ({ ...current, ...take }));
  };

  /** A tapped guess fills the title and artist the song lacks, and nothing the player already wrote. */
  const takeGuess = (guess: CatalogSong) => {
    const filled = { title: untitled ? guess.title : form.title, artist: form.artist.trim() ? form.artist : guess.artist };
    takeChip(filled);
    setTook({ ...filled, lengthSec: guess.lengthSec });
    setLookup({ kind: "idle" });
    setProblem("");
  };

  const switchTo = (paste: Paste, view: Paste["view"]) => show({ ...paste, view, pasted: readPaste(paste.raw, view === "raw" ? "shapes" : view) });

  const addText = (text: string) => {
    set("chart")(form.chart.trim() ? `${form.chart.trimEnd()}\n\n${text}` : text);
    chartRef.current?.focus();
  };

  const addSection = (name: (typeof SECTION_BUTTONS)[number]) => {
    const count = parsed.sections.filter((section) => section.heading.toLowerCase().startsWith(name.toLowerCase())).length;
    addText(`${name.toUpperCase()}${name === "Verse" ? ` ${count + 1}` : ""}\n`);
  };

  const paste = async () => {
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      /* No clipboard, or the player said no: the box takes a paste instead. */
    }
    if (text.trim()) return takePaste(text, form.chart);
    // Never nothing: the box becomes the place to paste, on screen with words that say so.
    setPasting(null);
    setWaiting((count) => count + 1);
  };

  /** Sends the chart to the band's row. The band's answer decides what shows; the text stays here until it is saved. */
  const saveBand = async (band: BandEdit, was: Song, replace: boolean) => {
    if (!unsaved && !bandSave.unanswered && !latest) return bandSave.sending ? undefined : discard();
    setProblem("");
    setTypedOn(false);
    const outcome = await bandSave.save(replace);
    if (!outcome) return;
    if ("row" in outcome) {
      const { row } = outcome;
      if (outcome.kind === "saved") onBandTempo?.(was, songFromSent(row.song).tempo);
      holdRow(band, row);
      if (outcome.kind !== "saved") return;
      // Closed meanwhile or not, what is kept of this very text is saved now.
      if (outcome.still) keeping.drop();
      if (!outcome.open) return;
      if (outcome.still) return onClose();
      const song = bandSong(band.bandId, row.songId, songFromSent(row.song));
      setSaved(savedAs(song, printOf(song)));
      setTypedOn(true);
      return;
    }
    if (!outcome.open) return;
    setProblem(NOT_SAVED_WORDS[outcome.kind]);
    if (outcome.kind === "signed-out") onSignedOut?.();
  };

  const save = (anyway = false) => {
    const refusal = sheetProblem(meta, parsed.sections) ?? detailsProblem(form);
    if (refusal) {
      setProblem(refusal);
      setShort(false);
      // The field the message is about comes into view: the title with the caret in it, or the folded BPM or time signature.
      if (untitled) pointAtTitle();
      else if (refusal === BAD_BPM || refusal === BAD_TIME) setDetailsWanted(true);
      return;
    }
    if (band && saved.song) return void saveBand(band, saved.song, anyway);
    const same = song || anyway ? undefined : songYouHave(songs, meta);
    if (same) return setHave(same);
    if (!song) {
      const id = addOwnSong(stored());
      if (id === null) return setProblem(NOT_SAVED);
      // Saved, so the kept draft has done its work.
      keeping.drop();
      if (onSaved) return onSaved(id);
      window.location.hash = songHref(id, "songs");
      return;
    }
    // A song saved somewhere else since this edit began is not written over until the player says so.
    if (!anyway && printOf(storedNow(song.ref)) !== saved.over) return setSavedElsewhere(true);
    if (!replaceOwnSong(song.id, stored(content(song)))) return setProblem(NOT_SAVED);
    keeping.drop();
    // What Song timing held is now part of the song itself, so it no longer sits over the edit.
    saveSongData(song.ref, {});
    onTempo?.(tempo);
    onClose();
  };

  const pasteSummary = (
    <>
      {fresh ? (
        <div className="song-editor-paste">
          <p className="song-editor-hint" role="status">
            {pasteStatus(fresh, wordsBelow)}
          </p>
          <div className="song-editor-paste-actions">
            {chipsFor(form, fresh.pasted.facts).map(({ label, take }) => (
              <button key={label} type="button" onClick={() => takeChip(take)}>
                {label}
              </button>
            ))}
            {fresh.view !== "raw" && fresh.pasted.facts.capo ? (
              <button type="button" aria-pressed={fresh.view === "shapes"} onClick={() => switchTo(fresh, fresh.view === "shapes" ? "sounding" : "shapes")}>
                {fresh.view === "shapes" ? "Show chords as they sound" : "Show guitar shapes"}
              </button>
            ) : null}
            {fresh.view !== "raw" && fresh.pasted.chart !== fresh.raw ? (
              <button type="button" onClick={() => switchTo(fresh, "raw")}>
                Use it as pasted
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {CAPO_NOTE.test(form.keyNote) ? (
        <div className="song-editor-paste-actions song-editor-capo">
          <span className="song-editor-hint">{form.keyNote}</span>
          <button type="button" onClick={() => set("keyNote")("")}>
            Remove capo note
          </button>
        </div>
      ) : null}
    </>
  );

  return (
    <div className="song-editor-backdrop">
      <form
        ref={dialogRef}
        className={short ? "song-editor is-short" : "song-editor"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        // Focus sits on the whole editor only until the first Tab: no ring round all of it, as on the Settings panel.
        style={{ outline: "none" }}
        onKeyDown={trapTab}
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <h2 id={titleId}>{short ? (wordsBelow ? "Add words" : "Paste chart") : song ? "Edit song" : "New song"}</h2>
        {song && hasChart(song.ref) ? <p className="song-editor-hint">{EDIT_WORDS.originalChart}</p> : null}
        {keeping.unkept || (initial.raw !== null && unsaved) ? (
          <p className="song-editor-hint" role="status">
            {(song ? EDIT_WORDS : NEW_WORDS)[keeping.unkept ?? "restored"]}
          </p>
        ) : null}
        {short ? (
          pasteSummary
        ) : (
          <>
            {!song && !form.title && !form.artist && !form.chart ? <SongSearch songs={songs} /> : null}
            <button
              type="button"
              className="song-editor-fold"
              aria-expanded={detailsOpen}
              aria-controls={ids.details}
              aria-label={detailsOpen ? undefined : `Song details: ${summary}`}
              onClick={() => setDetailsWanted(!detailsOpen)}
            >
              <span>{detailsOpen ? "Song details" : summary}</span>
            </button>
            <div className="song-editor-fields" id={ids.details} hidden={!detailsOpen}>
              <div className="song-data-field">
                <label htmlFor={ids.title}>Title</label>
                <input
                  id={ids.title}
                  ref={titleRef}
                  autoComplete="off"
                  maxLength={200}
                  placeholder="Needed to save"
                  aria-required="true"
                  aria-invalid={untitled || undefined}
                  value={form.title}
                  onChange={(event) => set("title")(event.target.value)}
                />
                <FieldCounter value={form.title} max={200} />
              </div>
              <div className="song-data-field">
                <label htmlFor={ids.artist}>Artist</label>
                <input
                  id={ids.artist}
                  autoComplete="off"
                  maxLength={200}
                  value={form.artist}
                  onChange={(event) => set("artist")(event.target.value)}
                />
                <FieldCounter value={form.artist} max={200} />
              </div>
              <div className="song-data-field">
                <label htmlFor={ids.key}>Key</label>
                <span className="song-editor-key">
                  <select id={ids.key} value={form.keyRoot} onChange={(event) => set("keyRoot")(event.target.value)}>
                    {[...new Set([...KEY_ROOTS, form.keyRoot])].map((root) => (
                      <option key={root}>{root}</option>
                    ))}
                  </select>
                  <select id={ids.mode} aria-label="Major or minor" value={form.keyMode} onChange={(event) => set("keyMode")(event.target.value === "minor" ? "minor" : "major")}>
                    <option value="major">major</option>
                    <option value="minor">minor</option>
                  </select>
                </span>
              </div>
              <BpmField value={form.bpm} placeholder="bpm" onChange={set("bpm")} />
              <div className="song-data-field">
                <label htmlFor={ids.time}>Time signature</label>
                <input id={ids.time} autoComplete="off" value={form.timeSignature} onChange={(event) => set("timeSignature")(event.target.value)} />
              </div>
            </div>

            <div className="song-editor-chart">
              <label htmlFor={ids.chart}>Chart</label>
              <p className="song-editor-hint" id={ids.hint}>
                A blank line starts a section, and a line like VERSE 1 or Chorus: names it. Put chords on the line above the words, or in brackets: [A]Honey, load [E]up.
              </p>
              {form.title.trim() || form.artist.trim() ? <WebSearchLink label="Find chords on the web" href={chordsSearchUrl(form.title, form.artist)} /> : null}
              <div className="song-editor-tools">
                {SECTION_BUTTONS.map((name) => (
                  <button key={name} type="button" onClick={() => addSection(name)}>
                    + {name}
                  </button>
                ))}
                <button type="button" onClick={paste}>
                  Paste a sheet
                </button>
              </div>
              {waiting ? (
                <p className="song-editor-hint" id={ids.pasteHere} ref={pasteHereRef} role="status">
                  <strong>Paste your sheet into the box.</strong> The app could not read what you copied. Press Ctrl+V, or touch and hold the box.
                </p>
              ) : null}
              {pasteSummary}
              <textarea
                id={ids.chart}
                ref={chartRef}
                className="song-editor-text"
                aria-describedby={waiting ? `${ids.pasteHere} ${ids.hint}` : ids.hint}
                // An accent ring, not only a border: the focus ring the browser draws on the box covers a border.
                style={waiting ? { borderColor: "var(--accent)", outline: "2px solid var(--accent)" } : undefined}
                spellCheck={false}
                autoCapitalize="off"
                wrap="off"
                rows={12}
                maxLength={12000}
                placeholder={"VERSE 1\nA               E\nHoney, load up your questions"}
                value={form.chart}
                onChange={(event) => set("chart")(event.target.value)}
                onPaste={(event) => {
                  const text = event.clipboardData.getData("text/plain");
                  const box = event.currentTarget;
                  // A paste over the whole box takes its place, as a paste into an empty box does. While the box waits
                  // for Paste a sheet, a paste anywhere in it is that sheet, after the chart the box holds.
                  const whole = box.selectionStart === 0 && box.selectionEnd === box.value.length;
                  if (!text.trim() || (form.chart.trim() && !whole && !waiting)) return;
                  event.preventDefault();
                  const chart = takePaste(text, whole ? "" : form.chart);
                  // The browser's own edit, so Ctrl+Z brings back what the box held. Where insertText is gone, the state above still shows the chart.
                  box.setSelectionRange(0, box.value.length);
                  document.execCommand("insertText", false, chart);
                }}
              />
              <FieldCounter value={form.chart} max={12000} />
              {parsed.warnings.length > 0 ? (
                <ul className="song-editor-warnings">
                  {parsed.warnings.map((warning) => (
                    <li key={warning.line}>
                      Line {warning.line}: {warning.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </>
        )}

        <section className="song-editor-preview" aria-label="Preview" ref={previewRef}>
          <h3>Preview</h3>
          {parsed.sections.length > 0 && (untitled || looking) ? (
            <div className="song-editor-missing">
              {untitled ? (
                <div className="song-editor-paste-actions song-editor-capo">
                  <span className="song-editor-hint">This song needs a title before it can be saved.</span>
                  <button type="button" onClick={() => { setShort(false); pointAtTitle(); }}>
                    Add a title
                  </button>
                </div>
              ) : null}
              {looking?.kind === "searching" ? <p className="song-editor-hint" role="status">Looking up the {missing}…</p> : null}
              {looking?.kind === "offline" || looking?.kind === "failed" ? (
                <div className="song-editor-paste-actions song-editor-capo">
                  <span className="song-editor-hint" role="status">
                    {NO_LOOKUP[looking.kind](missing)}
                  </span>
                  <button type="button" onClick={look}>
                    Try again
                  </button>
                </div>
              ) : null}
              {looking?.kind === "found" ? (
                <>
                  <p className="song-editor-hint">Is it one of these? Tap one to fill in the {missing}.</p>
                  <ul className="song-editor-paste-actions song-editor-guesses" aria-label="Songs this could be">
                    {looking.songs.map((guess) => (
                      <li key={guess.id}>
                        <button type="button" onClick={() => takeGuess(guess)}>
                          {[guess.title, guess.artist, guess.lengthSec === null ? "" : lengthText(guess.lengthSec)].filter(Boolean).join(" · ")}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </div>
          ) : null}
          {parsed.sections.length > 0 ? (
            <LeadSheet song={preview} scale={1} semitones={0} notation="notes" metronome={metronome} />
          ) : (
            <p className="song-editor-hint">The chart shows here as you type.</p>
          )}
        </section>

        {latest ? (
          <section className="song-editor-preview" aria-label="The latest in the band">
            <h3>The latest in the band</h3>
            <LeadSheet song={{ ...songFromSent(latest.song), ref: "draft/latest", id: 0 }} scale={1} semitones={0} notation="notes" metronome={metronome} />
          </section>
        ) : null}
        {typedOn ? <p className="song-editor-hint" role="status">{EDIT_WORDS.typedOn}</p> : null}
        {problem && !(askSignIn && signedIn) ? <p className="song-editor-problem" role="alert">{problem}</p> : null}
        {askSignIn && !signedIn ? (
          <div className="song-editor-paste-actions">
            <button type="button" onClick={onSignIn}>
              Sign in
            </button>
          </div>
        ) : null}
        {have ? <YouHaveIt have={have} onAdd={() => save(true)} /> : null}
        {savedElsewhere || latest ? (
          <div className="song-editor-paste-actions song-editor-capo" role="alert">
            <span className="song-editor-problem">{latest ? EDIT_WORDS.bandChanged : EDIT_WORDS.changed}</span>
            <button type="button" onClick={() => save(true)}>
              Replace with mine
            </button>
          </div>
        ) : null}
        {asking ? (
          <div className="song-editor-paste-actions song-editor-capo song-editor-ask" role="alert" ref={askRef}>
            <span className="song-editor-hint">{song ? ASK_WORDS.edit : keeping.unkept ? ASK_WORDS.unkept : ASK_WORDS.kept}</span>
            {song ? (
              <button
                type="button"
                className="is-primary"
                style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                onClick={() => setAsking(false)}
              >
                Keep editing
              </button>
            ) : keeping.unkept ? (
              <button type="button" onClick={() => setAsking(false)}>
                Keep editing
              </button>
            ) : (
              <button type="button" className="is-primary" style={{ background: "var(--accent)", color: "var(--on-accent)" }} onClick={onClose}>
                Keep draft
              </button>
            )}
            <button type="button" onClick={discard}>
              {song ? "Discard changes" : "Discard"}
            </button>
          </div>
        ) : null}
        <div className="song-data-actions">
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          {short ? (
            <button type="button" onClick={() => setShort(false)}>
              Edit text
            </button>
          ) : null}
          <button type="submit" className="is-primary" disabled={bandSave.sending}>
            {bandSave.sending ? "Saving…" : short && wordsBelow ? "Add below the chart" : bandSave.unanswered ? "Try again" : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * On the song page: the player left Edit, by a reload or another page, with a change kept on this phone and not saved.
 * Its `bottom` is in song-editor.css `.kept-note`, which lifts it above Scroll speed while Scroll is on.
 */
const KEPT_NOTE: CSSProperties = {
  position: "fixed",
  left: 12,
  right: 12,
  zIndex: 20,
  display: "grid",
  gap: 8,
  maxWidth: 560,
  margin: "0 auto",
  padding: 12,
  boxSizing: "border-box",
  border: "var(--control-border)",
  borderRadius: 14,
  background: "var(--surface-2)",
  color: "var(--text)",
  boxShadow: "0 4px 16px var(--shadow)",
};

function KeptNote({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  return (
    <div role="status" className="kept-note" style={KEPT_NOTE}>
      <p style={{ margin: 0, fontSize: 15, overflowWrap: "anywhere" }}>{EDIT_WORDS.kept}</p>
      <div className="song-editor-paste-actions">
        <button type="button" className="is-primary" style={{ background: "var(--accent)", color: "var(--on-accent)" }} onClick={onKeep}>
          Keep editing
        </button>
        <button type="button" onClick={onDiscard}>
          Discard changes
        </button>
      </div>
    </div>
  );
}

/** Delete asks first. The song leaves My Songs and this player's setlists; bands and friends keep the copies they were sent. */
/** The Delete question sits outside `.song-editor`, so its buttons get the 44 px touch size here. */
const TOUCH_SIZE = { minHeight: 44, height: "auto" } as const;

function DeleteSong({ song, onClose }: { song: Song; onClose: () => void }) {
  const titleId = useId();
  const [failed, setFailed] = useState(false);
  useEscape(onClose);
  const remove = () => {
    if (!removeOwnSong(song.id)) return setFailed(true);
    // My Songs comes up under the finger at once; a fast second or third tap must not open the row now there.
    shieldTaps();
    window.location.hash = "#/songs";
  };
  return (
    <div className="song-data-backdrop" onClick={onClose}>
      <div className="song-data" role="alertdialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>Delete {song.title}?</h2>
        <p className="song-editor-hint">It leaves My Songs and your setlists.</p>
        {failed ? <p className="song-editor-problem" role="alert">This phone couldn&apos;t delete the song. Try again.</p> : null}
        <div className="song-data-actions">
          <button type="button" style={TOUCH_SIZE} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="is-danger" style={TOUCH_SIZE} onClick={remove}>
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
