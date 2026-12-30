import { useEffect, useId, useState, type MouseEvent } from "react";
import type { BandSummary } from "./bands-model";
import type { Inbox } from "./chat";
import { unread } from "./chat-model";
import { bandMenuHref, navSection, type Route } from "./route";
import { api } from "./sign-in-methods";
import { SIGNED_IN_KEY, backupAccount, readRaw } from "./storage";

type BandPart = "setlists" | "chat" | "members" | "invite";

const PART_LABELS: Record<BandPart, string> = {
  setlists: "Setlists",
  chat: "Chat",
  members: "Members",
  invite: "Invite",
};

/** In-memory band list per signed-in user id; cleared on sign-out or account switch so prior bands never show. */
let cache: { userId: string; bands: BandSummary[] } | null = null;

function keptUserId(): string | null {
  const mark = readRaw(SIGNED_IN_KEY);
  if (mark && mark !== "1") return mark;
  return backupAccount();
}

const activeBandOf = (route: Route) =>
  route.name === "band" || route.name === "band-song" || route.name === "band-plan" || route.name === "band-live" || route.name === "gig"
    ? route.bandId
    : null;

function activePartOf(route: Route): BandPart | null {
  if (route.name !== "band") return null;
  const section = route.section as string | null;
  if (section === "setlists" || section === "chat" || section === "members" || section === "invite") return section;
  if (typeof window === "undefined") return null;
  const raw = window.location.hash;
  const q = raw.includes("?") ? new URLSearchParams(raw.slice(raw.indexOf("?") + 1)).get("s") : null;
  if (q === "setlists" || q === "chat" || q === "members" || q === "invite") return q;
  return null;
}

function ChevronGlyph() {
  return (
    <svg className="nav-tree-chevron" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The Bands row in the ☰ menu and its expandable band tree. Signed out, or offline with no cached list, it stays
 * a plain Bands button. Signed in (or session-ended with no signal and a cached list) it pairs the Bands button with
 * a separate toggle that opens the player's bands (server sort order), each opening to Setlists, Chat (with unread
 * count from App's inbox), Members, and Invite when `created === true`. The Bands button sits in the same row either way,
 * so it stays the same element, with its keyboard focus, when the list lands while the menu is open.
 */
export function NavBandsRow({
  label,
  to,
  current,
  open,
  route,
  me,
  kept,
  inbox,
  onPick,
}: {
  label: string;
  to: string;
  current: boolean;
  open: boolean;
  route: Route;
  me: string | null;
  kept: boolean;
  inbox: Inbox;
  onPick: (to: string) => void;
}) {
  const listId = useId();
  const ownerId = me ?? (kept ? keptUserId() : null);

  const [, setTick] = useState(0);
  const [prevOpen, setPrevOpen] = useState(open);
  const [bandsOverride, setBandsOverride] = useState<boolean | null>(null);
  const [bandOverrides, setBandOverrides] = useState<Record<string, boolean>>({});

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (!open) {
      setBandsOverride(null);
      setBandOverrides({});
    }
  }

  useEffect(() => {
    if (ownerId === null) {
      if (!kept && keptUserId() === null) cache = null;
    } else if (cache && cache.userId !== ownerId) {
      cache = null;
    }
  }, [ownerId, kept]);

  useEffect(
    () => () => {
      if (keptUserId() === null) cache = null;
    },
    [],
  );

  useEffect(() => {
    if (!open || !me) return;
    let cancelled = false;
    const refresh = () => {
      api<{ bands?: BandSummary[] }>("/api/bands").then(
        (reply) => {
          if (cancelled || !Array.isArray(reply.bands)) return;
          cache = { userId: me, bands: reply.bands };
          setTick((n) => n + 1);
        },
        () => {
          // Offline or error: keep any cached list, else remain a plain Bands button. Never block the menu.
        },
      );
    };
    refresh();
    window.addEventListener("online", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("online", refresh);
    };
  }, [open, me]);

  const bands = ownerId !== null && cache?.userId === ownerId ? cache.bands : null;

  const inBandsSection = navSection(route) === "bands";
  const activeBandId = activeBandOf(route);
  const activePart = activePartOf(route);
  const bandsOpen = bandsOverride ?? inBandsSection;
  const isBandOpen = (bandId: string) => bandOverrides[bandId] ?? bandId === activeBandId;

  const followLink = (href: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onPick(href);
  };

  return (
    <>
      <div className="nav-tree-row nav-tree-row-bands">
        <button
          type="button"
          data-nav="bands"
          aria-current={current ? "page" : undefined}
          className={current ? "is-current" : undefined}
          onClick={() => onPick(to)}
        >
          {label}
        </button>
        {bands !== null ? (
          <button
            type="button"
            className="nav-tree-toggle"
            aria-expanded={bandsOpen}
            aria-controls={listId}
            aria-label={bandsOpen ? "Collapse Bands" : "Expand Bands"}
            onClick={() => setBandsOverride((prev) => !(prev ?? inBandsSection))}
          >
            <ChevronGlyph />
          </button>
        ) : null}
      </div>
      {bands !== null ? (
        <div id={listId} className="nav-tree-bands" hidden={!bandsOpen}>
          {bandsOpen ? (
            bands.length === 0 ? (
              <p className="nav-tree-empty">No bands yet.</p>
            ) : (
              bands.map((band) => {
                const bandOpen = isBandOpen(band.bandId);
                const partsId = `${listId}-${band.bandId}`;
                const bandHref = bandMenuHref(band.bandId, "setlists");
                const chatEntry = inbox.chats?.find((c) => c.roomId === band.bandId);
                const chatUnread = chatEntry ? unread(chatEntry) : 0;
                const parts: BandPart[] = band.created === true ? ["setlists", "chat", "members", "invite"] : ["setlists", "chat", "members"];
                return (
                  <div key={band.bandId} className="nav-tree-band-group">
                    <div className="nav-tree-row">
                      <a href={bandHref} className="nav-tree-link nav-tree-band" title={band.name} onClick={followLink(bandHref)}>
                        <span className="nav-tree-label">{band.name}</span>
                      </a>
                      <button
                        type="button"
                        className="nav-tree-toggle"
                        aria-expanded={bandOpen}
                        aria-controls={partsId}
                        aria-label={bandOpen ? `Collapse ${band.name}` : `Expand ${band.name}`}
                        onClick={() => setBandOverrides((prev) => ({ ...prev, [band.bandId]: !(prev[band.bandId] ?? band.bandId === activeBandId) }))}
                      >
                        <ChevronGlyph />
                      </button>
                    </div>
                    <div id={partsId} className="nav-tree-parts" hidden={!bandOpen}>
                      {bandOpen
                        ? parts.map((part) => {
                            const partHref = bandMenuHref(band.bandId, part);
                            const isCurrent = activeBandId === band.bandId && activePart === part;
                            return (
                              <a
                                key={part}
                                href={partHref}
                                aria-current={isCurrent ? "page" : undefined}
                                className={isCurrent ? "nav-tree-link nav-tree-part is-current" : "nav-tree-link nav-tree-part"}
                                onClick={followLink(partHref)}
                              >
                                <span className="nav-tree-label">{PART_LABELS[part]}</span>
                                {part === "chat" && chatUnread > 0 ? <span className="chat-badge">{chatUnread}</span> : null}
                              </a>
                            );
                          })
                        : null}
                    </div>
                  </div>
                );
              })
            )
          ) : null}
        </div>
      ) : null}
    </>
  );
}
