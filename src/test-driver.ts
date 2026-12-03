import type { KeptEdit } from "./editor-draft";
import type { Route } from "./route";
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
  }
}

const settled = async (): Promise<IdleResult> => ({ at: performance.now(), frames: 0, waitedMs: 0 });
const nothing = async () => {};
const EMPTY_VALUES: EditValues = { title: "", artist: "", keyRoot: "C", keyMode: "major", bpm: "", timeSignature: "4/4", chart: "" };

const driver: GroovistTestDriver = {
  idle: settled,
  route: {
    current: () => ({ hash: "", route: { name: "songs" } }),
    go: async (hash: string) => ({ hash, route: { name: "songs" }, idle: await settled() }),
  },
  songs: {
    list: () => [],
    open: async () => ({ ref: "local/0" as SongRef, id: 0, title: "" }),
  },
  edit: {
    open: nothing,
    openNew: nothing,
    keepEditing: nothing,
    discard: nothing,
    delete: nothing,
    set: async () => ({ status: "", storageError: null }),
    values: () => EMPTY_VALUES,
    note: () => ({ visible: false, text: "" }),
    status: () => ({ open: false, status: "", alert: "" }),
    save: async () => ({ ok: true, refusal: null, storageError: null }),
    cancel: nothing,
  },
  size: {
    tap: async () => ({ fontSize: null, storageError: null }),
    fontSize: () => null,
  },
  saved: {
    song: () => null,
    draft: () => null,
    size: () => ({ step: 0, own: null, base: 0, scale: 1, px: "" }),
    dump: () => ({}),
  },
};

window.__groovistTest = driver;
