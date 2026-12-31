import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { chartColumns, chartFont, fitChartFont, wrapAligned, type ChartPiece } from "./chart-fit";
import { useBattery } from "./battery";
import { usePlayingLearned } from "./cues";
import { onPlayhead, useLookAhead } from "./hooks";
import { BeatDot, useBandClick, type MetronomeState } from "./metronome-view";
import { displayChordLine, displayKeyLabel, namesChords, type Notation } from "./music";
import type { SheetEdit } from "./quick-edit-model";
import { ChordEditOverlays, ChordHits, LyricEditor, QuickEditHint, useQuickEdit, type ChordEditController } from "./quick-edit";
import { isChord } from "./song-text";
import { useReadingRow } from "./reading-row";
import { OriginalKeyHint, SongInfo } from "./song-info";
import { tempoText } from "./storage";
import type { ChartLine, Song } from "./types";

/** A song's sheet: title, the Key / Time / Tempo line, the Song info row (with the band's `notes` inside it), the chart. */
export function LeadSheet({
  song,
  scale,
  semitones,
  notation,
  metronome,
  notes,
  edit,
}: {
  song: Song;
  scale: number;
  semitones: number;
  notation: Notation;
  metronome: MetronomeState;
  notes?: ReactNode;
  edit?: SheetEdit;
}) {
  const battery = useBattery();
  useReadingRow(scale);
  // In a live gig the band runs the click, so the dot follows the shared one and this phone's own clock does not decide.
  // The pill stays for a player who hears the click with the dot off, as on a sheet, so the tap that hid the dot can bring it back.
  const { band, runs } = useBandClick();
  const click = metronome.click ?? metronome.prefs;
  const pill = band ? runs && (metronome.playing || click.indicator || click.sound) : metronome.playing;

  const details = (key: string) => `Key: ${key} • Time: ${song.timeSignature} • Tempo: ${tempoText(song.tempo)}`;
  // A live sheet keeps room for this one (live-key-control.css), so the chart stands still as the key changes.
  const longestKey = Array.from({ length: 12 }, (_, i) => displayKeyLabel(song, i)).reduce((a, b) => (b.length > a.length ? b : a));

  return (
    <article className="sheet" style={{ fontSize: `calc(16px * ${scale})` }}>
      {pill ? <BeatDot metronome={metronome} battery={battery} band={band} /> : null}
      <LookTag />
      <h1 className="sheet-title">
        <span className="sheet-name">{song.title}</span>
        <span className="sheet-artist"> — {song.artist}</span>
      </h1>

      <p className="meta" data-longest={details(longestKey)}>
        <span>{details(displayKeyLabel(song, semitones))}</span>
      </p>

      <SongInfo key={`info/${song.ref}`} song={song} semitones={semitones} notation={notation} notes={notes} />

      <Chart key={song.ref} song={song} scale={scale} semitones={semitones} notation={notation} edit={edit} />
    </article>
  );
}

/** While this phone looks ahead in a gig, the gold tag at the top of the view. */
function LookTag() {
  const look = useLookAhead();
  return look ? (
    <div className="look-rail">
      <span className="look-tag">{look.tag}</span>
    </div>
  ) : null;
}

/** While this phone looks ahead in a gig, a thin gold line in the margin where the band is on the chart. */
function BandLine() {
  const look = useLookAhead();
  return look ? <div className="band-line" style={{ top: look.bandAt }} aria-hidden="true" /> : null;
}

function Chart({
  song,
  scale,
  semitones,
  notation,
  edit,
}: {
  song: Song;
  scale: number;
  semitones: number;
  notation: Notation;
  edit?: SheetEdit;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const quick = useQuickEdit(ref, song, semitones, notation, edit);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const [, refit] = useState(0);

  useLayoutEffect(() => {
    const size = chartFont(scale);
    const used = charAdvance(size);
    let left = FONT_SETTLE_FRAMES;
    let frame = 0;
    const look = () => {
      if (charAdvance(size) !== used) refit((count) => count + 1);
      else if ((left -= 1) > 0) frame = requestAnimationFrame(look);
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [scale]);

  const playing = usePlayingLearned();
  const columns = chartColumns(width, chartFont(scale), charAdvance);
  const fontFor = (piece: ChartPiece) => `${fitChartFont(width, Math.max(piece.chords.length, piece.lyrics?.length ?? 0), scale, charAdvance)}px`;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || notation !== "chords") return;
    const measure = () => timeChords(element);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [notation, columns, song, semitones, scale, playing]);

  useLayoutEffect(() => {
    if (notation !== "chords") return;
    return onPlayhead((at) => ref.current?.style.setProperty("--playhead", String(at)));
  }, [notation]);

  return (
    <div className={edit ? "chart is-editable" : "chart"} id="chord-section" ref={ref} onDoubleClick={quick.onDoubleClick}>
      <BandLine />
      {song.body.map((section, index) => {
        const learned = playing?.sections[index];
        const heard = learned?.heading === section.heading ? learned.heard : undefined;
        const rows = heard ? [{ bars: heardRow(heard.map((cell) => cell.chord)) }, ...section.lines] : section.lines;
        return (
          <section key={`${section.heading}-${index}`} className="chart-section">
            <h3 className="chart-heading">{section.heading}</h3>
            {rows.map((line, rowIndex) => {
              const lineIndex = heard ? rowIndex - 1 : rowIndex;
              const isEditing = quick.active?.section === index && quick.active?.line === lineIndex && lineIndex >= 0;
              return (
                <ChartRow
                  key={rowIndex}
                  line={line}
                  columns={columns}
                  fontFor={fontFor}
                  song={song}
                  scale={scale}
                  semitones={semitones}
                  notation={notation}
                  editTarget={edit && lineIndex >= 0 && line.lyrics !== undefined ? { section: index, line: lineIndex } : undefined}
                  chordTarget={edit && lineIndex >= 0 ? { section: index, line: lineIndex } : undefined}
                  chordEdit={quick.chordEdit}
                  editing={
                    isEditing && quick.active
                      ? {
                          caret: quick.active.caret,
                          inset: quick.inset,
                          onCommit: (nextLyrics) => quick.commit(index, lineIndex, nextLyrics),
                          onCancel: quick.cancel,
                        }
                      : undefined
                  }
                />
              );
            })}
          </section>
        );
      })}
      {quick.active ? <div style={{ height: `${quick.inset + 120}px` }} aria-hidden="true" /> : null}
      {quick.hint ? <QuickEditHint /> : null}
      <ChordEditOverlays
        song={song}
        semitones={semitones}
        lifted={quick.lifted}
        picker={quick.picker}
        onPick={quick.pickChord}
        onClose={quick.closePicker}
      />
    </div>
  );
}

/**
 * Gives each Chords only chord the stretch of the chart it plays over, as `--from` and `--to` in pixels down the
 * chart, the unit `--playhead` moves in. A row's slot runs to the next row's, the first row's from its section's top.
 * A chord starts at its share of its slot and plays until the next chord starts, the last one until the chart's end.
 * `--per` is one over the stretch's length. `--ink-from` and `--ink-to` are where its letters' ink starts and ends
 * across its box, so the fill covers the letters exactly over that stretch.
 */
function timeChords(chart: HTMLElement) {
  const top = chart.getBoundingClientRect().top;
  const below = (el: Element) => el.getBoundingClientRect().top - top;
  const slots = [...chart.querySelectorAll(".chart-section")].flatMap((section) =>
    [...section.querySelectorAll(".chords, .bars")].map((row, i) => ({ row, from: below(i === 0 ? section : row) })),
  );
  const starts = slots.flatMap(({ row, from }, i) => {
    const to = slots[i + 1]?.from ?? chart.offsetHeight;
    return [...row.querySelectorAll<HTMLElement>(".chord-fill")].map((chord) => ({ chord, at: from + (to - from) * Number(chord.dataset.at) }));
  });
  starts.forEach(({ chord, at }, i) => {
    chord.style.setProperty("--from", String(at));
    chord.style.setProperty("--per", String(1 / Math.max(0.01, (starts[i + 1]?.at ?? chart.offsetHeight) - at)));
    const ink = textMetrics(chord.textContent ?? "", monoFont(100));
    if (!ink || ink.width <= 0) return;
    chord.style.setProperty("--ink-from", String(Math.max(0, -ink.actualBoundingBoxLeft / ink.width)));
    chord.style.setProperty("--ink-to", String(Math.min(1, ink.actualBoundingBoxRight / ink.width)));
  });
}

/** A Chords only line: each chord a span that fills as it plays, marked with its column's share of the row's `width`. */
function TimedChords({ text, width }: { text: string; width: number }) {
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const chord of text.matchAll(/[^\s|]+/g)) {
    parts.push(text.slice(cursor, chord.index));
    parts.push(
      <span key={chord.index} className="chord-fill" data-at={chord.index / width}>
        {chord[0]}
      </span>,
    );
    cursor = chord.index + chord[0].length;
  }
  parts.push(text.slice(cursor));
  return <>{parts}</>;
}

/** Kept heard bars as a bar row, blank where Learn was not sure: "Heard | A7 |    | E7 |". */
function heardRow(heard: (string | null)[]): string {
  const width = Math.max(...heard.map((chord) => chord?.length ?? 0));
  return `Heard | ${heard.map((chord) => (chord ?? "").padEnd(width)).join(" | ")} |`;
}

function ChartRow({
  line,
  columns,
  fontFor,
  song,
  scale,
  semitones,
  notation,
  editTarget,
  chordTarget,
  chordEdit,
  editing,
}: {
  line: ChartLine;
  columns: number;
  fontFor: (piece: ChartPiece) => string;
  song: Song;
  scale: number;
  semitones: number;
  notation: Notation;
  editTarget?: { section: number; line: number };
  chordTarget?: { section: number; line: number };
  chordEdit?: ChordEditController;
  editing?: { caret: number; inset: number; onCommit: (nextLyrics: string) => void; onCancel: () => void };
}) {
  const chordsOnly = notation === "chords";
  const chordEditable = Boolean(chordTarget && chordEdit && notation === "notes");
  const chordHint = Boolean(chordTarget && chordEdit && notation !== "notes");
  const chordText = (text: string, width: number) => (chordsOnly ? <TimedChords text={text} width={width} /> : text);
  const targetAttrs = (from = 0) =>
    editTarget ? { "data-edit-section": editTarget.section, "data-edit-line": editTarget.line, "data-edit-from": from } : {};

  const pieceTokens = (pieces: ChartPiece[], origRow: string, pattern: RegExp) => {
    const orig = [...origRow.matchAll(pattern)].map((m) => m[0]);
    let cursor = 0;
    return pieces.map((piece) => {
      const list: { token: number; shown: string; localAt: number }[] = [];
      for (const m of piece.chords.matchAll(pattern)) {
        const token = cursor;
        cursor += 1;
        if (isChord(orig[token] ?? "")) list.push({ token, shown: m[0], localAt: m.index });
      }
      return list;
    });
  };

  const chordPieces =
    !editing && line.chords !== undefined
      ? wrapAligned(displayChordLine(line.chords, song, semitones, notation), line.lyrics, columns)
      : null;
  const chordPieceHits =
    chordEditable && chordPieces && line.chords !== undefined ? pieceTokens(chordPieces, line.chords, /\S+/g) : null;

  const barPieces =
    line.bars !== undefined ? wrapAligned(displayChordLine(line.bars, song, semitones, notation), undefined, columns) : null;
  const barPieceHits =
    chordEditable && barPieces && line.bars !== undefined ? pieceTokens(barPieces, line.bars, /[^\s|]+/g) : null;

  return (
    <>
      {editing ? (
        <LyricEditor
          line={line}
          caret={editing.caret}
          song={song}
          scale={scale}
          semitones={semitones}
          notation={notation}
          inset={editing.inset}
          onCommit={editing.onCommit}
          onCancel={editing.onCancel}
        />
      ) : chordPieces ? (
        chordPieces.map((piece, index) => {
          if (chordsOnly && !piece.chords.trim()) return null;
          const mono = { fontSize: fontFor(piece) };
          const hits = chordPieceHits?.[index];
          return (
            <div
              className="pair"
              key={index}
              data-chord-row={chordEditable && chordTarget ? `${chordTarget.section}:${chordTarget.line}` : undefined}
              data-edit-from={chordEditable ? piece.from : undefined}
              {...(chordsOnly ? targetAttrs(piece.from) : {})}
            >
              <div
                className={chordEditable ? "chords is-chord-editable" : "chords"}
                style={mono}
                data-chord-hint={chordHint ? "true" : undefined}
              >
                {chordText(piece.chords, Math.max(piece.chords.length, piece.lyrics?.length ?? 0))}
                {hits && chordTarget && chordEdit ? (
                  <ChordHits
                    section={chordTarget.section}
                    line={chordTarget.line}
                    kind="chords"
                    tokens={hits}
                    pieceFrom={piece.from}
                    chordEdit={chordEdit}
                  />
                ) : null}
              </div>
              {piece.lyrics !== undefined && !chordsOnly ? (
                <div className="lyrics" style={mono} {...targetAttrs(piece.from)}>
                  {piece.lyrics}
                </div>
              ) : null}
            </div>
          );
        })
      ) : line.lyrics !== undefined && !chordsOnly ? (
        <p className="lyric-only" {...targetAttrs(0)}>
          {line.lyrics}
        </p>
      ) : null}
      {barPieces
        ? barPieces.map((piece, index) => {
            const hits = barPieceHits?.[index];
            return (
              <div
                className={chordEditable ? "bars is-chord-editable" : "bars"}
                style={{ fontSize: fontFor(piece) }}
                key={index}
                data-chord-hint={chordHint ? "true" : undefined}
              >
                {chordText(piece.chords, piece.chords.length)}
                {hits && chordTarget && chordEdit ? (
                  <ChordHits
                    section={chordTarget.section}
                    line={chordTarget.line}
                    kind="bars"
                    tokens={hits}
                    pieceFrom={piece.from}
                    chordEdit={chordEdit}
                  />
                ) : null}
              </div>
            );
          })
        : null}
      {line.note !== undefined ? (
        <p className="chart-note">
          {line.note}
          {namesChords(line.note) ? <OriginalKeyHint song={song} semitones={semitones} /> : null}
        </p>
      ) : null}
    </>
  );
}

/**
 * A canvas can measure the chart font with a stand-in for a moment after the page loads, before the system font is
 * ready to it, while the rows already draw in the real font. For this many frames after mount the chart re-reads the
 * advance and fits again once if it changed, since its width, and so its fit, would otherwise never be redone.
 */
const FONT_SETTLE_FRAMES = 60;

let measureCanvas: CanvasRenderingContext2D | null | undefined;

function textMetrics(text: string, font: string): TextMetrics | null {
  if (measureCanvas === undefined) {
    measureCanvas = document.createElement("canvas").getContext("2d");
  }
  if (!measureCanvas) return null;
  measureCanvas.font = font;
  return measureCanvas.measureText(text);
}

const monoFont = (size: number) => `500 ${size}px "IBM Plex Mono", ui-monospace, monospace`;

function charAdvance(size: number): number {
  return textMetrics("0", monoFont(size))?.width ?? size * 0.6;
}
