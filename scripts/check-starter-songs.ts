// check:starter-songs — data/starter-songs.json holds three complete, playable charts, and docs/STARTER-SONGS.md
// says where each one comes from. The last cases break a copy of the data and expect the same rules to notice.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseChord, toNashvilleSymbol } from "../src/music.ts";
import type { Song } from "../src/types.ts";
import { chordAnchors } from "./chord-anchors.ts";

type StarterSong = Omit<Song, "id" | "ref"> & { starterKey: string };

const STARTER_KEYS = ["amazing-grace", "wayfaring-stranger", "when-the-saints"];
/** The fields of a data/library.json song (scripts/check-library.mjs), with starterKey in place of id. */
const FIELDS = [
  "starterKey",
  "title",
  "artist",
  "keyLabel",
  "keyRoot",
  "keyMode",
  "keyNote",
  "tempo",
  "tempoNote",
  "timeSignature",
  "officialRuntimeSec",
  "feel",
  "sourceNote",
  "atAGlance",
  "howToPlay",
  "practiceTip",
  "body",
];
const WRITTEN = ["title", "artist", "keyLabel", "feel", "sourceNote", "atAGlance", "howToPlay", "practiceTip"] as const;
/** I, IV, V and vi, as the app numbers them. */
const PLAIN = { major: ["1", "4", "5", "6m"], minor: ["1m", "4m", "5m", "b6"] };
const NEWEST_SOURCE = 1930;
const MAX_BYTES = 30 * 1024;

const read = (path: string) => {
  try {
    return readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");
  } catch {
    return null;
  }
};

const years = (text: string) => [...text.matchAll(/\b1[5-9]\d\d\b|\b20\d\d\b/g)].map(([year]) => Number(year));

/** The part of the note under the heading that names `key`. */
const entryFor = (note: string, key: string) => note.split(/^## /m).find((part) => part.split("\n", 1)[0].includes(`\`${key}\``));

function songProblems(song: StarterSong): string[] {
  const missing = FIELDS.filter((field) => !(field in song));
  if (missing.length) return [`is missing ${missing.join(", ")}`];
  const found: string[] = [];
  const keys = Object.keys(song);
  if (keys.join("|") !== FIELDS.join("|")) found.push(`fields differ from the library layout: ${keys.join(", ")}`);
  for (const field of WRITTEN) if (typeof song[field] !== "string" || !song[field].trim()) found.push(`${field} is empty`);
  if (!Number.isInteger(song.tempo) || song.tempo! <= 0) found.push(`tempo ${song.tempo} is not a whole number`);
  if (!/^\d+\/\d+$/.test(song.timeSignature)) found.push(`time signature "${song.timeSignature}"`);
  if (song.keyLabel !== `${song.keyRoot} ${song.keyMode}`) found.push(`key label "${song.keyLabel}" is not ${song.keyRoot} ${song.keyMode}`);
  for (const words of ["Public domain", "Chart by Groovist"]) if (!song.sourceNote.includes(words)) found.push(`sourceNote does not say "${words}"`);
  if (!years(song.sourceNote).length) found.push("sourceNote has no year");
  if (years(song.sourceNote).some((year) => year > NEWEST_SOURCE)) found.push(`sourceNote names a source after ${NEWEST_SOURCE}`);
  if (song.body.length < 2) found.push("has fewer than two sections");

  for (const { heading, lines } of song.body) {
    if (!heading.trim() || !lines.length) found.push(`section "${heading}" is empty`);
    for (const line of lines) {
      const chords = [...(line.chords?.match(/\S+/g) ?? []), ...(line.bars?.match(/[^|\s]+/g) ?? [])];
      for (const chord of chords) {
        if (!parseChord(chord)) found.push(`${heading}: "${chord}" is not a chord`);
        else if (!PLAIN[song.keyMode].includes(toNashvilleSymbol(chord, song as unknown as Song)))
          found.push(`${heading}: ${chord} is not I, IV, V or vi in ${song.keyLabel}`);
      }
      if (line.chords === undefined) continue;
      for (const anchor of chordAnchors([{ chords: line.chords, lyrics: line.lyrics }])) {
        if (!/ on word .* at \d+$/.test(anchor)) found.push(`${heading}: ${anchor} is not over a syllable of "${line.lyrics ?? ""}"`);
      }
    }
  }
  return found;
}

function noteProblems(song: StarterSong, note: string): string[] {
  const entry = entryFor(note, song.starterKey);
  if (!entry) return ["has no entry in docs/STARTER-SONGS.md"];
  const found: string[] = [];
  if (!years(entry).length) found.push("its note has no year");
  if (years(entry).some((year) => year > NEWEST_SOURCE)) found.push(`its note names a source after ${NEWEST_SOURCE}`);
  for (const words of ["Words:", "Tune:", "written for Groovist", `Key: ${song.keyLabel}`, `Tempo: ${song.tempo} bpm in ${song.timeSignature}`]) {
    if (!entry.includes(words)) found.push(`its note does not say "${words}"`);
  }
  const length = /Length: (\d+) bars, (\d+) seconds/.exec(entry);
  const seconds = length && Math.round((Number(length[1]) * parseInt(song.timeSignature, 10) * 60) / song.tempo!);
  if (!length || seconds !== Number(length[2]) || seconds !== song.officialRuntimeSec) {
    found.push(
      `length: the note says "${length?.[0] ?? "nothing"}", which plays in ${seconds} s, and officialRuntimeSec is ${song.officialRuntimeSec}`,
    );
  }
  return found;
}

function problems(songs: StarterSong[], note: string): string[] {
  const keys = songs.map((song) => song.starterKey);
  const found = songs.flatMap((song) => [...songProblems(song), ...noteProblems(song, note)].map((problem) => `${song.starterKey} ${problem}`));
  if (songs.length !== 3) found.push(`there are ${songs.length} songs, not three`);
  if (new Set(keys).size !== keys.length) found.push(`a starterKey is used twice: ${keys.join(", ")}`);
  for (const key of STARTER_KEYS) if (!keys.includes(key)) found.push(`${key} is not in the file`);
  return found;
}

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const data = read("data/starter-songs.json");
const note = read("docs/STARTER-SONGS.md");
check(data !== null, "data/starter-songs.json exists");
check(note !== null, "docs/STARTER-SONGS.md exists");

if (data !== null && note !== null) {
  const { songs } = JSON.parse(data) as { songs: StarterSong[] };
  const found = problems(songs, note);
  check(
    !found.length,
    `three complete charts, every chord over a syllable, every source named${found.map((problem) => `\n       ${problem}`).join("")}`,
  );
  const bytes = Buffer.byteLength(data);
  check(bytes <= MAX_BYTES, `data/starter-songs.json is ${bytes} bytes, at most ${MAX_BYTES}`);

  const notices = (what: string, wanted: string, spoil: (copy: StarterSong[]) => void) => {
    const copy = structuredClone(songs);
    spoil(copy);
    const seen = problems(copy, note).filter((problem) => !found.includes(problem));
    check(
      seen.some((problem) => problem.includes(wanted)),
      `goes red on ${what} (${seen[0] ?? "noticed nothing"})`,
    );
  };
  const sung = (copy: StarterSong[]) => copy[0].body.flatMap((section) => section.lines).find((line) => line.chords && line.lyrics)!;
  notices("a missing field", "is missing feel", (copy) => delete (copy[0] as Partial<StarterSong>).feel);
  notices("a chord the app cannot read", '"Hx" is not a chord', (copy) => (sung(copy).chords = sung(copy).chords!.replace(/\S+/, "Hx")));
  notices("a chord over no syllable", "is not over a syllable", (copy) => (sung(copy).chords = `${" ".repeat(sung(copy).lyrics!.length + 2)}G`));
  notices("a starterKey used twice", "used twice", (copy) => (copy[1].starterKey = copy[0].starterKey));
  notices("a fourth song", "there are 4 songs", (copy) => copy.push({ ...copy[0], starterKey: "a-fourth-song" }));
  notices("a tempo that is not whole", "is not a whole number", (copy) => (copy[0].tempo = 80.5));
  notices("a song with one section", "fewer than two sections", (copy) => copy[0].body.splice(1));
}

process.exit(failures ? 1 : 0);
