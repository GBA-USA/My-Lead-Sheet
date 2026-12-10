import { useEffect, useRef } from "react";
import { api } from "./sign-in-methods";
import { backupAccount, isSavedLink, loadLibrary, removeSavedLinks, type LinkMark } from "./storage";
import type { CopyMark, Library } from "./types";

/**
 * Saved links (share-revoke-phone). A song or setlist a friend shares is kept on this phone as a read-only saved link:
 * the copy mark it always had, plus `link: true`. When the friend stops sharing, `POST /api/shares/live` names its
 * copy id gone and the phone drops it from My Songs and from every setlist row, at the next open of My Songs or
 * Setlists, or on either screen when the app comes back to the front or the signal returns. Only saved links are asked about: a
 * band copy, a copy kept before saved links and an own song are never asked about and never removed.
 */

/** The server's cap on ids per `/api/shares/live` call. */
export const LIVE_BATCH = 200;

/** A friend's copy mark as a saved link. */
export const linkMark = (copy: CopyMark): LinkMark => ({ ...copy, link: true });

/** The copy id of each saved link in `library`, once each. */
export function savedLinkIds(library: Library): string[] {
  const ids = new Set<string>();
  for (const item of [...library.songs, ...library.setlists]) if (isSavedLink(item)) ids.add(item.copy!.id);
  return [...ids];
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === "string");

/** The asked ids a `{ live, gone, unknown }` reply names gone and not live, or null for a reply of any other shape. */
export function goneIn(reply: unknown, asked: readonly string[]): string[] | null {
  if (!reply || typeof reply !== "object") return null;
  const { live, gone, unknown } = reply as Record<string, unknown>;
  if (!isStrings(live) || !isStrings(gone) || !isStrings(unknown)) return null;
  const alive = new Set(live);
  const ask = new Set(asked);
  return [...new Set(gone)].filter((id) => ask.has(id) && !alive.has(id));
}

export type PruneOutcome = "signed-out" | "none-held" | "offline" | "failed" | "switched" | "kept" | "removed";

export type PruneDeps = {
  ask?: (ids: string[]) => Promise<unknown>;
  online?: () => boolean;
  /** The signed-in account, or null signed out. */
  account?: () => string | null;
};

/**
 * Asks the server which saved links are still shared and removes the gone ones. All or nothing: a batch that fails or
 * answers any other shape, no signal, or an account change before the write removes nothing.
 */
export async function pruneSavedLinks({
  ask = (ids) => api("/api/shares/live", { ids }),
  online = () => typeof navigator === "undefined" || navigator.onLine !== false,
  account = backupAccount,
}: PruneDeps = {}): Promise<PruneOutcome> {
  const who = account();
  if (who === null) return "signed-out";
  const ids = savedLinkIds(loadLibrary());
  if (ids.length === 0) return "none-held";
  if (!online()) return "offline";
  const gone = new Set<string>();
  try {
    for (let at = 0; at < ids.length; at += LIVE_BATCH) {
      const batch = ids.slice(at, at + LIVE_BATCH);
      const found = goneIn(await ask(batch), batch);
      if (found === null) return "failed";
      for (const id of found) gone.add(id);
    }
  } catch {
    return "failed";
  }
  if (account() !== who) return "switched";
  if (gone.size === 0) return "kept";
  return removeSavedLinks(gone) ? "removed" : "kept";
}

let running: Promise<PruneOutcome> | null = null;
let again = false;

/** One prune at a time: a request while one runs joins it and asks for one more run after it, however many arrive. */
export function requestPrune(deps?: PruneDeps): Promise<PruneOutcome> {
  if (running) {
    again = true;
    return running;
  }
  const run = async () => {
    let outcome: PruneOutcome;
    do {
      again = false;
      outcome = await pruneSavedLinks(deps).catch((): PruneOutcome => "failed");
    } while (again);
    return outcome;
  };
  running = run().finally(() => {
    running = null;
  });
  return running;
}

const OPENS = new Set(["songs", "setlists"]);

/**
 * Prunes saved links while `owner` is signed in and My Songs or Setlists is on screen: on opening either, and there
 * when the app comes back to the front or back online. A song page, Live or a gig never loses what it shows mid-use;
 * the stop lands at the next open of My Songs or Setlists.
 */
export function useSavedLinks(owner: string | null | undefined, routeName: string) {
  const current = useRef(owner ?? null);
  const route = useRef(routeName);
  useEffect(() => {
    current.current = owner ?? null;
    route.current = routeName;
  }, [owner, routeName]);
  useEffect(() => {
    if (owner && OPENS.has(routeName)) void requestPrune({ account: () => current.current });
  }, [owner, routeName]);
  useEffect(() => {
    if (!owner) return;
    const prune = () => {
      if (document.visibilityState !== "hidden" && OPENS.has(route.current)) void requestPrune({ account: () => current.current });
    };
    document.addEventListener("visibilitychange", prune);
    window.addEventListener("online", prune);
    return () => {
      document.removeEventListener("visibilitychange", prune);
      window.removeEventListener("online", prune);
    };
  }, [owner]);
}
