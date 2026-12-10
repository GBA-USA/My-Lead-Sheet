import { useEffect, useRef } from "react";
import { parseHash, screenHash } from "./route";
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

export type PruneOutcome = "signed-out" | "none-held" | "offline" | "failed" | "switched" | "away" | "kept" | "removed";

/** The only screens a prune may change: the lists that own saved links. */
const OPENS = new Set(["songs", "setlists"]);

/** The route on screen, read from the address when asked (as App reads it), or null with no page. */
export const shownRoute = (): string | null => (typeof location === "undefined" ? null : parseHash(screenHash(location.hash)).name);

export type PruneDeps = {
  ask?: (ids: string[]) => Promise<unknown>;
  online?: () => boolean;
  /** The signed-in account, or null signed out. */
  account?: () => string | null;
  /** The route on screen, or null with no page to guard (a Node check). */
  route?: () => string | null;
};

/**
 * Asks the server which saved links are still shared and removes the gone ones. All or nothing: a batch that fails or
 * answers any other shape, no signal, an account change, or a route off My Songs and Setlists removes nothing. Account
 * and route are read again after every reply, so a slow reply that lands on a song page, Live or a gig writes nothing;
 * the stop is asked again at the next open.
 */
export async function pruneSavedLinks({
  ask = (ids) => api("/api/shares/live", { ids }),
  online = () => typeof navigator === "undefined" || navigator.onLine !== false,
  account = backupAccount,
  route = shownRoute,
}: PruneDeps = {}): Promise<PruneOutcome> {
  const who = account();
  if (who === null) return "signed-out";
  const moved = (): PruneOutcome | null => {
    if (account() !== who) return "switched";
    const at = route();
    return at === null || OPENS.has(at) ? null : "away";
  };
  const before = moved();
  if (before) return before;
  const ids = savedLinkIds(loadLibrary());
  if (ids.length === 0) return "none-held";
  if (!online()) return "offline";
  const gone = new Set<string>();
  try {
    for (let at = 0; at < ids.length; at += LIVE_BATCH) {
      const batch = ids.slice(at, at + LIVE_BATCH);
      const found = goneIn(await ask(batch), batch);
      if (found === null) return "failed";
      const after = moved();
      if (after) return after;
      for (const id of found) gone.add(id);
    }
  } catch {
    return "failed";
  }
  const now = moved();
  if (now) return now;
  if (gone.size === 0) return "kept";
  return removeSavedLinks(gone) ? "removed" : "kept";
}

let running: Promise<PruneOutcome> | null = null;
let again = false;
let latest: PruneDeps | undefined;

/**
 * One prune at a time: a request while one runs joins it and asks for one more run after it, however many arrive.
 * The rerun uses the newest request's deps, so the list that opened mid-call is the one that decides.
 */
export function requestPrune(deps?: PruneDeps): Promise<PruneOutcome> {
  latest = deps;
  if (running) {
    again = true;
    return running;
  }
  const run = async () => {
    let outcome: PruneOutcome;
    do {
      again = false;
      outcome = await pruneSavedLinks(latest).catch((): PruneOutcome => "failed");
    } while (again);
    return outcome;
  };
  running = run().finally(() => {
    running = null;
  });
  return running;
}

/**
 * Prunes saved links while `owner` is signed in and the calling list (My Songs or Setlists) is on screen: once when it
 * opens, and again when the app comes back to the front or back online. A reply that lands after the player left both
 * lists writes nothing (see `pruneSavedLinks`), so a song page, Live or a gig keeps what it shows however slow the
 * network; the stop lands at the next open of My Songs or Setlists.
 */
export function useSavedLinks(owner: string | null) {
  const current = useRef<string | null>(null);
  useEffect(() => {
    current.current = owner;
    if (!owner) return;
    // Once this list closes, a call it started reads as an account change and writes nothing.
    const deps: PruneDeps = { account: () => current.current };
    const prune = () => {
      if (document.visibilityState !== "hidden") void requestPrune(deps);
    };
    void requestPrune(deps);
    document.addEventListener("visibilitychange", prune);
    window.addEventListener("online", prune);
    return () => {
      current.current = null;
      document.removeEventListener("visibilitychange", prune);
      window.removeEventListener("online", prune);
    };
  }, [owner]);
}
