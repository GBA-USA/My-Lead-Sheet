import { useId, useRef, useState } from "react";
import { BpmFinder } from "./bpm-finder";
import { useEscape } from "./hooks";
import { METRONOME_MAX, METRONOME_MIN } from "./metronome";
import type { Song, SongData } from "./types";
import "./song-data-editor.css";

export function formatRuntime(seconds: number | null): string {
  if (seconds == null) return "";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function parseRuntime(text: string): number | null {
  const match = text.trim().match(/^(\d{1,2}):([0-5]\d)$/);
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2]);
  return seconds > 0 ? seconds : null;
}

/** The two Length fields for a stored length: 233 gives { min: "3", sec: "53" }. Null gives two blanks. */
export function splitRuntime(seconds: number | null): { min: string; sec: string } {
  if (seconds == null) return { min: "", sec: "" };
  const whole = Math.round(seconds);
  return { min: String(Math.floor(whole / 60)), sec: String(whole % 60).padStart(2, "0") };
}

/** The m:ss text `parseRuntime` reads. Two blanks give "". A blank beside a filled field is 0. */
export function joinRuntime(min: string, sec: string): string {
  return min || sec ? `${min || "0"}:${sec.padStart(2, "0")}` : "";
}

export function parseBpm(text: string): number | null {
  const bpm = Number(text.trim());
  return Number.isInteger(bpm) && bpm >= METRONOME_MIN && bpm <= METRONOME_MAX ? bpm : null;
}

export interface SongDataForm {
  runtime: string;
  bpm: string;
  timeSignature: string;
}

/** A blank field or one equal to the library's value keeps the library's value. Null when a field can't be read. */
export function songDataFromForm(original: Song, form: SongDataForm): SongData | null {
  const data: SongData = {};
  if (form.runtime.trim()) {
    const runtime = parseRuntime(form.runtime);
    if (runtime == null) return null;
    if (runtime !== original.officialRuntimeSec) data.officialRuntimeSec = runtime;
  }
  if (form.bpm.trim()) {
    const bpm = parseBpm(form.bpm);
    if (bpm == null) return null;
    if (bpm !== original.tempo) data.tempo = bpm;
  }
  const timeSignature = form.timeSignature.trim();
  if (timeSignature && timeSignature !== original.timeSignature) data.timeSignature = timeSignature;
  return data;
}

/** The BPM entry on its own, with the tempo finder beside the input. */
export function BpmField({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (next: string) => void }) {
  const id = useId();
  return (
    <div className="song-data-field">
      <label htmlFor={id}>BPM</label>
      <BpmFinder onAccept={(bpm) => onChange(String(bpm))}>
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          aria-invalid={value.trim() !== "" && parseBpm(value) == null}
          onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 3))}
        />
      </BpmFinder>
    </div>
  );
}

interface LengthParts {
  min: string;
  sec: string;
}

/** A length written whole, as "3:53", "3.53" or "3 53", or its start, as "3:". */
const WHOLE_LENGTH = /^\D*(\d{1,2})\s*[:.\s]\s*(\d{0,2})\D*$/;

/** What is wrong with the length, on which field, in the words the player sees. Null when it can be saved. */
function lengthProblem({ min, sec }: LengthParts): { min: boolean; sec: boolean; hint: string } | null {
  const runtime = joinRuntime(min, sec);
  if (!runtime || parseRuntime(runtime) != null) return null;
  if (Number(sec) > 59) return { min: false, sec: true, hint: "Seconds go from 0 to 59." };
  if (Number(min) > 99) return { min: true, sec: false, hint: "Minutes go from 0 to 99." };
  return { min: true, sec: true, hint: "Enter a length above 0:00, or clear both to use the original." };
}

/**
 * The song's length as minutes and seconds, so a phone's number pad, which has no colon, can enter it. Enter or a
 * separator on Min goes on to Sec, and a whole length typed or pasted into either field fills both.
 */
function LengthField({ value, placeholder, onChange }: { value: LengthParts; placeholder: LengthParts; onChange: (next: LengthParts) => void }) {
  const labelId = useId();
  const hintId = useId();
  const seconds = useRef<HTMLInputElement>(null);
  const problem = lengthProblem(value);

  const toSeconds = () => {
    seconds.current?.focus();
    seconds.current?.select();
  };
  /** Takes a whole length out of `text`, entered in `field`, and says whether there was one. */
  const takeWhole = (field: keyof LengthParts, text: string): boolean => {
    const whole = text.match(WHOLE_LENGTH);
    if (!whole) return false;
    onChange({ min: whole[1], sec: whole[2] || (field === "min" ? value.sec : "") });
    toSeconds();
    return true;
  };
  const input = (field: keyof LengthParts, name: string) => (
    <input
      ref={field === "sec" ? seconds : undefined}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={2}
      autoComplete="off"
      enterKeyHint={field === "min" ? "next" : "done"}
      aria-label={name}
      aria-invalid={problem?.[field] ?? false}
      aria-describedby={problem ? hintId : undefined}
      placeholder={placeholder[field]}
      value={value[field]}
      onChange={(event) => {
        const text = event.target.value;
        if (!takeWhole(field, text)) onChange({ ...value, [field]: text.replace(/\D/g, "").slice(0, 2) });
      }}
      onKeyDown={(event) => {
        // The field is full at two digits, so the browser would drop the ":" of a typed 12:30 before onChange hears it.
        if (/^[:.\s]$/.test(event.key) && takeWhole(field, `${value[field]}:`)) event.preventDefault();
        if (event.key !== "Enter" || field !== "min") return;
        event.preventDefault();
        toSeconds();
      }}
      onPaste={(event) => {
        if (takeWhole(field, event.clipboardData.getData("text"))) event.preventDefault();
      }}
      onBlur={() => {
        if (field === "sec" && value.sec.length === 1) onChange({ ...value, sec: value.sec.padStart(2, "0") });
      }}
    />
  );

  return (
    <div className="song-data-field" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="song-data-label">
        Length
      </span>
      <div className="song-data-length">
        <label>
          <span>Min</span>
          {input("min", "Minutes")}
        </label>
        <span aria-hidden="true">:</span>
        <label>
          <span>Sec</span>
          {input("sec", "Seconds")}
        </label>
      </div>
      {problem ? (
        <p id={hintId} className="song-data-hint">
          {problem.hint}
        </p>
      ) : null}
    </div>
  );
}

/** Length, BPM and time signature for this song on this device. */
export function SongDataEditor({
  song,
  original,
  onSave,
  onClose,
}: {
  song: Song;
  original: Song;
  onSave: (data: SongData) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const timeId = useId();
  const [form, setForm] = useState(() => ({
    length: splitRuntime(song.officialRuntimeSec),
    bpm: song.tempo == null ? "" : String(song.tempo),
    timeSignature: song.timeSignature,
  }));
  const data = songDataFromForm(original, { runtime: joinRuntime(form.length.min, form.length.sec), bpm: form.bpm, timeSignature: form.timeSignature });
  const edited =
    song.officialRuntimeSec !== original.officialRuntimeSec ||
    song.tempo !== original.tempo ||
    song.timeSignature !== original.timeSignature;

  useEscape(onClose);

  const set = <K extends keyof typeof form>(field: K) => (next: (typeof form)[K]) => setForm((current) => ({ ...current, [field]: next }));

  return (
    <div className="song-data-backdrop" onClick={onClose}>
      <form
        className="song-data"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (data) onSave(data);
        }}
      >
        <h2 id={titleId}>Song timing</h2>
        <LengthField value={form.length} placeholder={splitRuntime(original.officialRuntimeSec)} onChange={set("length")} />
        <BpmField value={form.bpm} placeholder={original.tempo == null ? "bpm" : String(original.tempo)} onChange={set("bpm")} />
        <div className="song-data-field">
          <label htmlFor={timeId}>Time signature</label>
          <input
            id={timeId}
            autoComplete="off"
            placeholder={original.timeSignature}
            value={form.timeSignature}
            onChange={(event) => set("timeSignature")(event.target.value)}
          />
        </div>
        <div className="song-data-actions">
          <button type="button" disabled={!edited} onClick={() => onSave({})}>
            Use original
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="is-primary" disabled={!data}>
            Save
          </button>
        </div>
      </form>
    </div>
  );
}
