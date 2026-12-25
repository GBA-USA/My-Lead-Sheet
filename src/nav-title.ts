import { useSyncExternalStore } from "react";
import { backupAccount } from "./storage";

/**
 * Band names this phone has seen, so a band screen's header (src/nav-menu.tsx) can read the band's name on a screen whose room list
 * has not answered or does not load. Kept in memory only, and per account: a name published under one account is never read under
 * another on the same phone.
 */
const names = new Map<string, string>();
const listeners = new Set<() => void>();
const keyOf = (bandId: string) => `${backupAccount() ?? ""}\n${bandId}`;

export function publishBandName(bandId: string, name: string) {
  const key = keyOf(bandId), clean = name.trim();
  if (!clean || names.get(key) === clean) return;
  names.set(key, clean);
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The name last published for `bandId` under the account this phone is on, else null. */
export function useBandName(bandId: string | null): string | null {
  return useSyncExternalStore(subscribe, () => (bandId ? (names.get(keyOf(bandId)) ?? null) : null), () => null);
}
