import { createContext, createElement, useContext, type Context, type ReactNode } from "react";
import { useStored } from "./hooks";
import { TEXT_SCALES, clearSongTextSizes, loadSongTextSizes, loadTextScaleIndex, saveSongTextSizes, saveTextScaleIndex, songSizeKey } from "./storage";
import type { Song, SongRef } from "./types";

/** One account's song sizes: a song's storage key (`songSizeKey`) to its step in `TEXT_SCALES`. */
export type SongSizes = Record<string, number>;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isStep = (value: unknown, steps: number): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value < steps;

/** The account's own sizes, or the signed-out ones while the account has none yet. Never another account's. */
export function accountEntry(stored: unknown, owner: string): unknown {
  const all = isRecord(stored) ? stored : {};
  return isRecord(all[owner]) ? all[owner] : all[""];
}

/** The whole-step sizes in an entry. Anything else stored there counts as no size. */
export function validSizes(entry: unknown, steps: number, keep: (key: string) => boolean = () => true): SongSizes {
  if (!isRecord(entry)) return {};
  return Object.fromEntries(Object.entries(entry).filter(([key, value]) => isStep(value, steps) && keep(key))) as SongSizes;
}

/**
 * The step a song opens at: its own size, else the step nearest the mean scale of the sized songs (the larger step when
 * the mean sits exactly between two), else the base. Scales compare in whole hundredths so a tie is exact.
 */
export function songTextIndex(sizes: SongSizes, key: string, base: number, scales: readonly number[]): number {
  if (Object.hasOwn(sizes, key)) return sizes[key];
  const steps = Object.values(sizes);
  if (steps.length === 0) return base;
  const units = scales.map((scale) => Math.round(scale * 100));
  const total = steps.reduce((sum, step) => sum + units[step], 0);
  const gap = (step: number) => Math.abs(units[step] * steps.length - total);
  return units.reduce((best, _, step) => (gap(step) <= gap(best) ? step : best), 0);
}

let scales: Context<(ref: SongRef) => number> | null = null;
const scaleContext = () => (scales ??= createContext<(ref: SongRef) => number>(() => TEXT_SCALES[loadTextScaleIndex()]));

/** The scale a song opens at on this phone, for screens that show a song outside the song page. */
export const useSongScale = (ref: SongRef) => useContext(scaleContext())(ref);
export const SongScales = ({ scaleOf, children }: { scaleOf: (ref: SongRef) => number; children: ReactNode }) => createElement(scaleContext().Provider, { value: scaleOf }, children);

/**
 * This player's text size for the open song and the base from Settings. A change saves at once under this account and
 * is kept on the screen for this visit even when the browser refuses the write.
 */
export function useSongTextSize(owner: string | null, ref: SongRef | null, songs: readonly Song[]) {
  const who = owner ?? "";
  const [base, setBaseIndex] = useStored(loadTextScaleIndex);
  const [stored, setStored] = useStored(loadSongTextSizes, who);
  const known = new Set(songs.map((song) => songSizeKey(song.ref)));
  const keep = (key: string) => key.includes("/") || known.has(key);
  const sizes = validSizes(accountEntry(stored, who), TEXT_SCALES.length, (key) => keep(key) || (ref !== null && key === songSizeKey(ref)));
  const indexOf = (of: SongRef) => songTextIndex(sizes, songSizeKey(of), base, TEXT_SCALES);
  const index = ref === null ? base : indexOf(ref);

  const onChange = (next: number) => {
    if (ref === null) return;
    const step = Math.min(TEXT_SCALES.length - 1, Math.max(0, next));
    const fresh = loadSongTextSizes();
    const own = { ...validSizes(accountEntry(fresh, who), TEXT_SCALES.length), [songSizeKey(ref)]: step };
    saveSongTextSizes(owner, own);
    setStored({ ...fresh, [who]: own });
  };
  const setBase = (next: number) => {
    const step = Math.min(TEXT_SCALES.length - 1, Math.max(0, next));
    setBaseIndex(step);
    return saveTextScaleIndex(step);
  };
  const clear = () => {
    setStored((current) => ({ ...(isRecord(current) ? current : {}), [who]: {} }));
    return clearSongTextSizes(owner);
  };

  return {
    steps: { index, count: TEXT_SCALES.length, onChange },
    scale: TEXT_SCALES[index],
    scaleOf: (of: SongRef) => TEXT_SCALES[indexOf(of)],
    base,
    setBase,
    sized: Object.keys(validSizes(accountEntry(stored, who), TEXT_SCALES.length, keep)).length,
    clear,
  };
}
