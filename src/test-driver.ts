import { parseKept, type KeptEdit } from "./editor-draft";
import { parseHash, songHref, type Route } from "./route";
import { accountEntry, songTextIndex, validSizes } from "./song-text-size";
import {
  editDraftKey,
  LIBRARY_KEY,
  localRef,
  SONG_TEXT_SIZE_KEY,
  songFromStored,
  songSizeKey,
  TEXT_SCALE_KEY,
  TEXT_SCALES,
  type StoredSong,
} from "./storage";
import type { Song, SongRef } from "./types";

export interface IdleResult {
  at: number;
  frames: number;
  waitedMs: number;
}

export interface StorageErrorInfo {
  key: string;
  name: string;
  message: string;
}

export interface EditFields {
  title?: string;
  artist?: string;
  keyRoot?: string;
  keyMode?: "major" | "minor";
  bpm?: string;
  timeSignature?: string;
  chart?: string;
}

export interface EditValues {
  title: string;
  artist: string;
  keyRoot: string;
  keyMode: "major" | "minor";
  bpm: string;
  timeSignature: string;
  chart: string;
}

export interface EditSetResult {
  status: string;
  storageError: StorageErrorInfo | null;
}

export interface EditSaveResult {
  ok: boolean;
  refusal: string | null;
  storageError: StorageErrorInfo | null;
}

export interface SizeTapResult {
  fontSize: string | null;
  storageError: StorageErrorInfo | null;
}

export interface SavedSize {
  step: number;
  own: number | null;
  base: number;
  scale: number;
  px: string;
}

export interface SongListItem {
  ref: SongRef;
  id: number;
  title: string;
}

export interface GroovistTestDriver {
  idle(): Promise<IdleResult>;
  route: {
    current(): { hash: string; route: Route };
    go(hash: string): Promise<{ hash: string; route: Route; idle: IdleResult }>;
  };
  songs: {
    list(): SongListItem[];
    open(ref: string | number): Promise<SongListItem>;
  };
  edit: {
    open(): Promise<void>;
    openNew(): Promise<void>;
    keepEditing(): Promise<void>;
    discard(): Promise<void>;
    delete(): Promise<void>;
    set(fields: EditFields): Promise<EditSetResult>;
    values(): EditValues;
    note(): { visible: boolean; text: string };
    status(): { open: boolean; status: string; alert: string };
    save(): Promise<EditSaveResult>;
    cancel(): Promise<void>;
  };
  size: {
    tap(step: number): Promise<SizeTapResult>;
    fontSize(): string | null;
  };
  saved: {
    song(ref: string | number): Song | null;
    draft(ref: string | number, owner?: string | null): KeptEdit | null;
    size(ref: string | number, owner?: string | null): SavedSize;
    dump(): Record<string, string>;
  };
}

interface FetchTracker {
  inflight: number;
}

declare global {
  interface Window {
    __groovistTest?: GroovistTestDriver;
    __groovistTestPre?: FetchTracker;
    __groovistTestLazy?: number;
  }
}

const IDLE_CAP_MS = 10_000;
const SIGNED_IN_KEY = "leadSheetsSignedIn";
const DETAIL_FIELDS: readonly (keyof EditFields)[] = ["title", "artist", "keyRoot", "keyMode", "bpm", "timeSignature"];

function installFetchTracker(): FetchTracker {
  if (window.__groovistTestPre) return window.__groovistTestPre;
  const tracker: FetchTracker = { inflight: 0 };
  window.__groovistTestPre = tracker;
  const wrap = (impl: typeof window.fetch): typeof window.fetch =>
    function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      tracker.inflight += 1;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        tracker.inflight = Math.max(0, tracker.inflight - 1);
      };
      try {
        const result = impl.call(this, input, init);
        return Promise.resolve(result).then(
          (value) => {
            done();
            return value;
          },
          (error) => {
            done();
            throw error;
          },
        );
      } catch (error) {
        done();
        throw error;
      }
    };
  let current = wrap(window.fetch);
  Object.defineProperty(window, "fetch", {
    configurable: true,
    enumerable: true,
    get() {
      return current;
    },
    set(fn: unknown) {
      if (typeof fn === "function") current = wrap(fn as typeof window.fetch);
    },
  });
  return tracker;
}

const fetchTracker = installFetchTracker();

let pendingStorageWrites = 0;
let lastStorageError: StorageErrorInfo | null = null;

function installStorageObserver() {
  const observe = (impl: Storage["setItem"]): Storage["setItem"] =>
    function (this: Storage, key: string, value: string) {
      pendingStorageWrites += 1;
      try {
        return impl.call(this, key, value);
      } catch (error) {
        if (this === window.localStorage) {
          lastStorageError = {
            key: String(key),
            name: error instanceof Error ? error.name : "Error",
            message: error instanceof Error ? error.message : String(error),
          };
        }
        throw error;
      } finally {
        pendingStorageWrites = Math.max(0, pendingStorageWrites - 1);
      }
    };
  let current = observe(Storage.prototype.setItem);
  Object.defineProperty(Storage.prototype, "setItem", {
    configurable: true,
    enumerable: true,
    get() {
      return current;
    },
    set(fn: unknown) {
      if (typeof fn === "function") current = observe(fn as Storage["setItem"]);
    },
  });
}

installStorageObserver();

function isLazySheetLoading(): boolean {
  if ((window.__groovistTestLazy ?? 0) > 0) return true;
  if (document.querySelector(".setlist-builder-wait")) return true;
  const statuses = document.querySelectorAll('.song-data-backdrop [role="status"]');
  for (const el of statuses) {
    if (/^Opening\b/.test(el.textContent?.trim() ?? "")) return true;
  }
  return false;
}

function runningAnimations(): Animation[] {
  return document.getAnimations().filter((anim) => anim.pending || anim.playState === "running");
}

function idle(): Promise<IdleResult> {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    let lastFrame = start;
    let frames = 0;
    let cleanFrames = 0;
    let mutated = false;
    let blocker: "fetch" | "animation" | "mutation" = "mutation";
    let finished = false;

    const observer = new MutationObserver(() => {
      mutated = true;
      blocker = "mutation";
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });

    const done = (error: Error | null, result?: IdleResult) => {
      if (finished) return;
      finished = true;
      observer.disconnect();
      clearTimeout(backstop);
      if (error) reject(error);
      else resolve(result!);
    };

    const backstop = setTimeout(() => {
      const elapsed = Math.round(performance.now() - start);
      const silent = Math.round(performance.now() - lastFrame);
      done(new Error(`not idle: ${blocker} (no frame for ${silent} ms after ${elapsed} ms, cap ${IDLE_CAP_MS} ms)`));
    }, IDLE_CAP_MS + 400);

    const nextFrame = (fn: () => void) => {
      if (document.hidden) setTimeout(fn, 16);
      else requestAnimationFrame(fn);
    };

    const tick = () => {
      if (finished) return;
      frames += 1;
      const now = performance.now();
      lastFrame = now;

      if (fetchTracker.inflight > 0) {
        blocker = "fetch";
        cleanFrames = 0;
      } else if (pendingStorageWrites > 0) {
        blocker = "mutation";
        cleanFrames = 0;
      } else if (runningAnimations().length > 0) {
        blocker = "animation";
        cleanFrames = 0;
      } else if (isLazySheetLoading()) {
        blocker = "mutation";
        cleanFrames = 0;
      } else if (mutated) {
        mutated = false;
        blocker = "mutation";
        cleanFrames = 0;
      } else {
        cleanFrames += 1;
        if (cleanFrames >= 2) {
          done(null, { at: now, frames, waitedMs: now - start });
          return;
        }
      }

      if (now - start >= IDLE_CAP_MS && cleanFrames === 0) {
        done(new Error(`not idle: ${blocker} (after ${Math.round(now - start)} ms, cap ${IDLE_CAP_MS} ms)`));
        return;
      }
      nextFrame(tick);
    };

    nextFrame(tick);
  });
}

function isVisible(el: Element): boolean {
  return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
}

function accessibleName(el: Element): string {
  const ariaLabel = el.getAttribute("aria-label");
  if (ariaLabel !== null) return ariaLabel.trim();
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
      .filter(Boolean);
    if (parts.length > 0) return parts.join(" ");
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const labels = el.labels ? [...el.labels].map((label) => label.textContent?.trim() ?? "").filter(Boolean) : [];
    if (labels.length > 0) return labels.join(" ");
  }
  return el.textContent?.trim() ?? "";
}

type Role = "button" | "menuitem" | "link" | "textbox" | "combobox";

const ROLE_SELECTORS: Record<Role, string> = {
  button: 'button, [role="button"]',
  menuitem: '[role="menuitem"]',
  link: 'a[href], [role="link"]',
  textbox: 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]), textarea, [role="textbox"]',
  combobox: 'select, [role="combobox"]',
};

function findByRole<T extends HTMLElement = HTMLElement>(
  scope: ParentNode,
  role: Role,
  name: string | RegExp,
  options: { includeHidden?: boolean } = {},
): T | null {
  const candidates = scope.querySelectorAll<T>(ROLE_SELECTORS[role]);
  for (const el of candidates) {
    if (!options.includeHidden && !isVisible(el)) continue;
    const label = accessibleName(el);
    if (typeof name === "string" ? label === name : name.test(label)) return el;
  }
  return null;
}

function setControlValue(control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(control) as { value?: string };
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(control, value);
  else control.value = value;
  control.dispatchEvent(new Event("input", { bubbles: true }));
  if (control instanceof HTMLSelectElement) {
    control.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

function waitForHashChange(trigger: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const before = window.location.hash;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener("hashchange", finish);
      clearTimeout(cap);
      resolve();
    };
    const cap = setTimeout(() => {
      if (done) return;
      done = true;
      window.removeEventListener("hashchange", finish);
      reject(new Error(`not idle: no hashchange from ${before} within ${IDLE_CAP_MS} ms`));
    }, IDLE_CAP_MS);
    window.addEventListener("hashchange", finish, { once: true });
    trigger();
    if (window.location.hash === before) finish();
  });
}

function parseLocalId(ref: string | number): number | null {
  if (typeof ref === "number") return Number.isInteger(ref) ? ref : null;
  const local = /^local\/(\d+)$/.exec(ref);
  if (local) return Number(local[1]);
  const plain = /^(\d+)$/.exec(ref);
  if (plain) return Number(plain[1]);
  return null;
}

function parseSongRef(ref: string | number): SongRef | null {
  const id = parseLocalId(ref);
  if (id !== null) return localRef(id);
  if (typeof ref === "string" && ref.includes("/")) return ref as SongRef;
  return null;
}

function readStoredSongs(): Song[] {
  const raw = localStorage.getItem(LIBRARY_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { songs?: unknown[] };
    if (!Array.isArray(parsed?.songs)) return [];
    const decode = (entry: unknown): Song | null => {
      if (!entry || typeof entry !== "object" || typeof (entry as StoredSong).id !== "number") return null;
      try {
        return songFromStored(entry as StoredSong);
      } catch {
        return null;
      }
    };
    return parsed.songs.map(decode).filter((song): song is Song => song !== null);
  } catch {
    return [];
  }
}

function readStoredSong(ref: string | number): Song | null {
  const id = parseLocalId(ref);
  if (id === null) return null;
  return readStoredSongs().find((song) => song.id === id) ?? null;
}

function currentEditor(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.song-editor[role="dialog"]');
}

function findKeptNote(): HTMLElement | null {
  const statuses = document.querySelectorAll<HTMLElement>('[role="status"]');
  for (const el of statuses) {
    if (!el.closest(".song-editor") && /haven.t saved/i.test(el.textContent ?? "")) return el;
  }
  return null;
}

function readSheetFontSize(): string | null {
  const sheet = document.querySelector("article.sheet");
  return sheet ? getComputedStyle(sheet).fontSize : null;
}

function readEditorStatus(): { open: boolean; status: string; alert: string } {
  const dialog = currentEditor();
  if (!dialog) return { open: false, status: "", alert: "" };
  const status = [...dialog.querySelectorAll('[role="status"]')].map((el) => el.textContent?.trim() ?? "").filter(Boolean).join(" ");
  const alert = [...dialog.querySelectorAll('[role="alert"]')].map((el) => el.textContent?.trim() ?? "").filter(Boolean).join(" ");
  return { open: true, status, alert };
}

async function goRoute(hash: string): Promise<{ hash: string; route: Route; idle: IdleResult }> {
  await waitForHashChange(() => {
    window.location.hash = hash;
  });
  const settled = await idle();
  return { hash: window.location.hash, route: parseHash(window.location.hash), idle: settled };
}

function readBaseStep(): number {
  const raw = localStorage.getItem(TEXT_SCALE_KEY);
  const index = raw?.trim() ? Number(raw) : 2;
  if (!Number.isInteger(index) || index < 0 || index >= TEXT_SCALES.length) return 2;
  return index;
}

function readRawJsonObject(key: string): Record<string, unknown> {
  const raw = localStorage.getItem(key);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const driver: GroovistTestDriver = {
  idle,

  route: {
    current: () => ({ hash: window.location.hash, route: parseHash(window.location.hash) }),
    go: goRoute,
  },

  songs: {
    list: () => readStoredSongs().map((song) => ({ ref: song.ref, id: song.id, title: song.title })),
    open: async (ref: string | number) => {
      const song = readStoredSong(ref);
      if (!song) throw new Error(`no such song: ${String(ref)}`);
      const targetHref = songHref(song.id, "songs");
      if (window.location.hash !== "#/songs" || document.querySelector(".settings-panel")) {
        await goRoute("#/songs");
      }
      const links = [...document.querySelectorAll<HTMLAnchorElement>('.song-list a[href], a.song-row[href]')];
      const link = links.find((a) => a.getAttribute("href") === targetHref && isVisible(a));
      if (!link) throw new Error(`no such song link on screen: ${String(ref)}`);
      await waitForHashChange(() => link.click());
      await idle();
      return { ref: song.ref, id: song.id, title: song.title };
    },
  },

  edit: {
    open: async () => {
      const header = document.querySelector(".shell-header") ?? document;
      const more = findByRole<HTMLButtonElement>(header, "button", "More");
      if (!more) throw new Error("no More button on this screen");
      more.click();
      await idle();
      const menu = document.querySelector('[role="menu"]');
      if (!menu) throw new Error("More menu did not open");
      const editItem = findByRole<HTMLButtonElement>(menu, "menuitem", "Edit");
      if (!editItem) throw new Error("no Edit item in More menu");
      if (editItem.disabled) throw new Error("Edit is disabled for this song");
      editItem.click();
      await idle();
      if (!currentEditor()) throw new Error("song editor did not open");
    },

    openNew: async () => {
      const addBtn = findByRole<HTMLButtonElement>(document, "button", "+ Add a song");
      if (!addBtn) throw new Error("no + Add a song button on this screen");
      addBtn.click();
      await idle();
      if (!currentEditor()) throw new Error("new song editor did not open");
    },

    keepEditing: async () => {
      const note = findKeptNote();
      if (!note) throw new Error("no unsaved-edit note on this screen");
      const btn = findByRole<HTMLButtonElement>(note, "button", "Keep editing");
      if (!btn) throw new Error("no Keep editing button");
      btn.click();
      await idle();
      if (!currentEditor()) throw new Error("editor did not open from Keep editing");
    },

    discard: async () => {
      const note = findKeptNote();
      if (!note) throw new Error("no unsaved-edit note on this screen");
      const btn = findByRole<HTMLButtonElement>(note, "button", "Discard changes");
      if (!btn) throw new Error("no Discard changes button");
      btn.click();
      await idle();
    },

    delete: async () => {
      const header = document.querySelector(".shell-header") ?? document;
      const more = findByRole<HTMLButtonElement>(header, "button", "More");
      if (!more) throw new Error("no More button on this screen");
      more.click();
      await idle();
      const menu = document.querySelector('[role="menu"]');
      if (!menu) throw new Error("More menu did not open");
      const delItem = findByRole<HTMLButtonElement>(menu, "menuitem", "Delete");
      if (!delItem || delItem.disabled) throw new Error("Delete is not available for this song");
      delItem.click();
      await idle();
      const confirmDialog = document.querySelector('[role="alertdialog"]');
      if (!confirmDialog) throw new Error("Delete confirmation dialog did not open");
      const confirmBtn = findByRole<HTMLButtonElement>(confirmDialog, "button", "Delete");
      if (!confirmBtn) throw new Error("no Delete confirmation button");
      confirmBtn.click();
      await idle();
    },

    set: async (fields: EditFields) => {
      lastStorageError = null;
      const dialog = currentEditor();
      if (!dialog) throw new Error("song editor is not open");

      const wantsDetails = DETAIL_FIELDS.some((key) => fields[key] !== undefined);
      if (wantsDetails) {
        const fold = findByRole<HTMLButtonElement>(dialog, "button", /^Song details/);
        if (fold && fold.getAttribute("aria-expanded") === "false") {
          fold.click();
          await idle();
        }
      }

      const activeDialog = currentEditor();
      if (!activeDialog) throw new Error("song editor closed unexpectedly");

      const applyTextbox = (label: string, value: string) => {
        const el = findByRole<HTMLInputElement | HTMLTextAreaElement>(activeDialog, "textbox", label);
        if (!el) throw new Error(`no ${label} textbox in song editor`);
        setControlValue(el, value);
      };
      const applySelect = (label: string, value: string) => {
        const el = findByRole<HTMLSelectElement>(activeDialog, "combobox", label);
        if (!el) throw new Error(`no ${label} combobox in song editor`);
        setControlValue(el, value);
      };

      if (fields.title !== undefined) applyTextbox("Title", fields.title);
      if (fields.artist !== undefined) applyTextbox("Artist", fields.artist);
      if (fields.keyRoot !== undefined) applySelect("Key", fields.keyRoot);
      if (fields.keyMode !== undefined) applySelect("Major or minor", fields.keyMode);
      if (fields.bpm !== undefined) applyTextbox("BPM", fields.bpm);
      if (fields.timeSignature !== undefined) applyTextbox("Time signature", fields.timeSignature);
      if (fields.chart !== undefined) applyTextbox("Chart", fields.chart);

      await idle();
      return { status: readEditorStatus().status, storageError: lastStorageError };
    },

    values: () => {
      const dialog = currentEditor();
      if (!dialog) throw new Error("song editor is not open");
      const readBox = (label: string) => findByRole<HTMLInputElement | HTMLTextAreaElement>(dialog, "textbox", label, { includeHidden: true })?.value ?? "";
      const readSelect = (label: string) => findByRole<HTMLSelectElement>(dialog, "combobox", label, { includeHidden: true })?.value ?? "";
      const mode = readSelect("Major or minor");
      return {
        title: readBox("Title"),
        artist: readBox("Artist"),
        keyRoot: readSelect("Key") || "C",
        keyMode: mode === "minor" ? "minor" : "major",
        bpm: readBox("BPM"),
        timeSignature: readBox("Time signature") || "4/4",
        chart: readBox("Chart"),
      };
    },

    note: () => {
      const el = findKeptNote();
      return { visible: Boolean(el && isVisible(el)), text: el?.textContent?.trim() ?? "" };
    },

    status: readEditorStatus,

    save: async () => {
      lastStorageError = null;
      const dialog = currentEditor();
      if (!dialog) throw new Error("song editor is not open");
      const saveBtn = findByRole<HTMLButtonElement>(dialog, "button", "Save");
      if (!saveBtn) throw new Error("no Save button in song editor");
      saveBtn.click();
      await idle();
      const still = readEditorStatus();
      if (!still.open) return { ok: true, refusal: null, storageError: lastStorageError };
      return { ok: false, refusal: still.alert || "save refused", storageError: lastStorageError };
    },

    cancel: async () => {
      const dialog = currentEditor();
      if (!dialog) return;
      const cancelBtn = findByRole<HTMLButtonElement>(dialog, "button", "Cancel");
      if (!cancelBtn) throw new Error("no Cancel button in song editor");
      cancelBtn.click();
      await idle();
    },
  },

  size: {
    tap: async (step: number) => {
      lastStorageError = null;
      const times = Math.abs(Math.trunc(step));
      const label = step >= 0 ? "Larger text" : "Smaller text";
      for (let i = 0; i < times; i += 1) {
        const header = document.querySelector(".shell-header") ?? document;
        const btn = findByRole<HTMLButtonElement>(header, "button", label);
        if (!btn) throw new Error(`no ${label} button on this screen`);
        if (btn.disabled) throw new Error(`${label} is disabled`);
        btn.click();
        await idle();
      }
      if (times === 0) await idle();
      return { fontSize: readSheetFontSize(), storageError: lastStorageError };
    },
    fontSize: readSheetFontSize,
  },

  saved: {
    song: readStoredSong,

    draft: (ref: string | number, owner?: string | null) => {
      const songRef = parseSongRef(ref);
      if (!songRef) return null;
      let resolved: string | null;
      if (owner === undefined) {
        const mark = localStorage.getItem(SIGNED_IN_KEY);
        if (mark === "1") return null;
        resolved = mark;
      } else {
        resolved = owner;
      }
      return parseKept(localStorage.getItem(editDraftKey(resolved, songRef)));
    },

    size: (ref: string | number, owner?: string | null) => {
      const songRef = parseSongRef(ref);
      const base = readBaseStep();
      if (!songRef) {
        const scale = TEXT_SCALES[base];
        return { step: base, own: null, base, scale, px: `${Number((16 * scale).toFixed(4))}px` };
      }
      let who: string;
      if (owner === undefined) {
        const mark = localStorage.getItem(SIGNED_IN_KEY);
        who = !mark || mark === "1" ? "" : mark;
      } else {
        who = owner ?? "";
      }
      const key = songSizeKey(songRef);
      const all = readRawJsonObject(SONG_TEXT_SIZE_KEY);
      const sizes = validSizes(accountEntry(all, who), TEXT_SCALES.length);
      const own = Object.hasOwn(sizes, key) ? sizes[key] : null;
      const step = songTextIndex(sizes, key, base);
      const scale = TEXT_SCALES[step];
      return { step, own, base, scale, px: `${Number((16 * scale).toFixed(4))}px` };
    },

    dump: () => {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key !== null) keys.push(key);
      }
      keys.sort();
      const out: Record<string, string> = {};
      for (const key of keys) {
        const val = localStorage.getItem(key);
        if (val !== null) out[key] = val;
      }
      return out;
    },
  },
};

window.__groovistTest = driver;
