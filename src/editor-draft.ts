import { useEffect, useRef, useState } from "react";
import type { Owner } from "./account";
import { editDraftKey, readRaw, removeRaw, writeRaw } from "./storage";
import type { KeyMode, SongRef } from "./types";

/** The song editor's fields, as typed. */
export type Form = { title: string; artist: string; keyRoot: string; keyMode: KeyMode; bpm: string; timeSignature: string; chart: string; keyNote: string };

const FIELDS = ["title", "artist", "keyRoot", "keyMode", "bpm", "timeSignature", "chart", "keyNote"] as const satisfies readonly (keyof Form)[];

/**
 * An unsaved Edit of an own song, kept on this phone for one account (or the signed-out player): the form, and `over`,
 * a print of the saved song the edit started from, so a Save can tell the song was saved somewhere else since. A new
 * song not yet saved is kept the same way under `NEW_SONG`, over "" since it started from no song.
 */
export type KeptEdit = { form: Form; over: string };

/** Reads the stored text of a kept edit. Text that is not a whole kept edit, however it is wrong, reads as nothing kept. */
export function parseKept(raw: string | null): KeptEdit | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as { form?: Record<string, unknown>; over?: unknown } | null;
    const form = value?.form;
    if (!form || typeof value.over !== "string" || !FIELDS.every((field) => typeof form[field] === "string")) return null;
    if (form.keyMode !== "major" && form.keyMode !== "minor") return null;
    return { form: Object.fromEntries(FIELDS.map((field) => [field, form[field]])) as Form, over: value.over };
  } catch {
    return null;
  }
}

/**
 * The ref a new song not yet saved is kept under, beside the kept edits of own songs: one per owner on this phone. No
 * saved song has it: this phone's own songs are `local/<id>` and a band's are `band_<22 letters>/<id>`.
 */
export const NEW_SONG: SongRef = "new/song";

/** A new song worth keeping: something typed in its title, artist or chart. A key, BPM or time signature alone is not. */
export const typedNew = (form: Form) => [form.title, form.artist, form.chart].some((text) => text.trim() !== "");

/** Where an owner's kept edit of a song lives, or null while the phone cannot name its account, when nothing is kept. */
const keyOf = (owner: Owner, ref: SongRef) => (owner === undefined ? null : editDraftKey(owner, ref));

/** This owner's kept edit of the song, and the text it is stored as. Another account's is never read. */
export function loadKeptEdit(owner: Owner, ref: SongRef): { kept: KeptEdit; raw: string } | null {
  const key = keyOf(owner, ref);
  const raw = key === null ? null : readRaw(key);
  const kept = parseKept(raw);
  return kept && raw !== null ? { kept, raw } : null;
}

/** The player threw the kept edit away. The saved song is not touched. */
export function dropKeptEdit(owner: Owner, ref: SongRef) {
  const key = keyOf(owner, ref);
  if (key !== null) removeRaw(key);
}

/** Goes up each time another tab stores or removes something under `key`, so whoever shows what the key holds reads it again. */
function useStoredElsewhere(key: string | null) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (key === null) return;
    const heard = (event: StorageEvent) => {
      if (event.key === key) setCount((before) => before + 1);
    };
    window.addEventListener("storage", heard);
    return () => window.removeEventListener("storage", heard);
  }, [key]);
  return count;
}

/** Goes up each time another tab keeps, changes or removes this owner's unsaved edit of the song. A page that says whether one is kept reads it again then. */
export const useKeptEditElsewhere = (owner: Owner, ref: SongRef | null) => useStoredElsewhere(ref === null ? null : keyOf(owner, ref));

/** Why this editor's change is not on this phone: another tab keeps its own change to the song, or the phone could not keep it. */
export type Unkept = "other-tab" | "not-kept" | null;

/**
 * Keeps an editor's unsaved change of the song on this phone as it is typed, and drops it once the form matches the
 * saved song again (`edit` null). `start` is the stored text the editor opened on, when it opened on a kept edit. A
 * stored edit this editor neither opened on nor wrote is another tab's: it stays as it is, and `unkept` says this
 * editor's change lives only here, as it does when the phone cannot keep it. While it does, leaving the page asks
 * first. What another tab stores or removes under this editor's key is read as it happens, not at the next keystroke:
 * a kept edit another tab threw away is kept again, and one another tab wrote over is that tab's from then on.
 * `drop` takes away the kept edit on Save or Cancel, and only one this editor opened on or wrote.
 */
export function useKeptEdit(owner: Owner, ref: SongRef | null, edit: KeptEdit | null, start: string | null) {
  const mine = useRef(start);
  const [unkept, setUnkept] = useState<Unkept>(null);
  const key = ref == null ? null : keyOf(owner, ref);
  /**
   * The key this editor's change belongs to: the owner it opened for, or the first one named after an unnamed start.
   * If the account changes while Edit is open, the change is never written under the new owner's key.
   */
  const home = useRef(key);
  const raw = edit ? JSON.stringify(edit) : null;
  const elsewhere = useStoredElsewhere(key);

  useEffect(() => {
    if (ref == null) return;
    if (home.current === null && mine.current === null) home.current = key;
    if (key === null || key !== home.current) return setUnkept(raw ? "not-kept" : null);
    const now = readRaw(key);
    if (now !== null && now !== mine.current) return setUnkept(raw ? "other-tab" : null);
    if (raw === null) {
      if (now !== null) removeRaw(key);
      mine.current = null;
      return setUnkept(null);
    }
    if (raw !== now && !writeRaw(key, raw)) return setUnkept("not-kept");
    mine.current = raw;
    setUnkept(null);
  }, [ref, key, raw, elsewhere]);

  useEffect(() => {
    if (!unkept) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Safari asks only when this is set.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unkept]);

  const drop = () => {
    const at = home.current;
    if (at !== null && mine.current !== null && readRaw(at) === mine.current) removeRaw(at);
    mine.current = null;
    setUnkept(null);
  };

  return { unkept, drop };
}
