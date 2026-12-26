import { METRONOME_MAX, METRONOME_MIN } from "./metronome";
import type { Song, SongData } from "./types";
// The song editor's loading note takes its look from here, so the stylesheet stays with the main script.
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
