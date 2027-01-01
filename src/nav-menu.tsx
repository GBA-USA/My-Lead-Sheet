import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Inbox } from "./chat";
import { APP_NAME } from "./data-kinds";
import { focusable, trapTab, useEscape } from "./hooks";
import { requestLive } from "./gig-live";
import type { GigPlan } from "./gig-plan-model";
import { BandHeaderMenu } from "./band-header-menu";
import { NavBandsRow } from "./nav-bands";
import { publishBandName, useBandName } from "./nav-title";
import { backHref, bandHref, gigHref, messagesHref, navSection, type Route, type TabName } from "./route";
import { CloseIcon } from "./settings";
import "./nav-menu.css";

/** The three sections, in the menu's order: the route `#/<name>` and the words the player reads. */
const SECTIONS: [TabName, string][] = [
  ["songs", "My Songs"],
  ["setlists", "Setlists"],
  ["bands", "Bands"],
];
const LABELS = Object.fromEntries(SECTIONS) as Record<TabName, string>;
const ROOTS = new Set(SECTIONS.map(([name]) => `#/${name}`));
const MESSAGES = "Messages";
const GUEST = "Guest pass";
const TONIGHT = "Tonight's gig";

type Row = { nav: TabName | "context" | "guest"; label: string; to: string; current: boolean };

/** The menu's own history entry: none while shut, pushed while open, leaving from the close that called Back until its popstate. */
type Entry = "none" | "pushed" | "leaving";

let openFrom: (() => void) | null = null;
/** Opens the ☰ menu from another control in the header. */
export const openNavMenu = () => openFrom?.();

export function MenuIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <path d="M3 5.5h14M3 10h14M3 14.5h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

const bandOf = (route: Route) =>
  route.name === "band" || route.name === "band-song" || route.name === "band-plan" || route.name === "band-live" || route.name === "gig" ? route.bandId : null;

/** What `#sheet-scroll` is labelled with: the section the screen belongs to. */
export const screenLabel = (route: Route, guest: boolean) => {
  const section = navSection(route);
  return guest ? GUEST : section ? LABELS[section] : MESSAGES;
};

/** The row the screen came from when that is not one of the three sections: a room's Messages, a band screen's band, a gig sheet's gig. */
function contextRow(route: Route, band: string): Row | null {
  if (route.name === "room") return { nav: "context", label: MESSAGES, to: messagesHref, current: false };
  if (route.name === "gig" && route.index !== null) return { nav: "context", label: TONIGHT, to: gigHref(route.bandId, route.gigId), current: false };
  if (route.name === "band-song" || route.name === "band-live" || route.name === "band-plan" || route.name === "gig") return { nav: "context", label: band, to: bandHref(route.bandId), current: false };
  return null;
}

function rowsOf(route: Route, guest: boolean, band: string): Row[] {
  if (guest) {
    const tonight = route.name === "gig" && route.index !== null ? [{ nav: "context" as const, label: TONIGHT, to: gigHref(route.bandId, route.gigId), current: false }] : [];
    return [...tonight, { nav: "guest", label: GUEST, to: "#/songs", current: route.name !== "gig" }];
  }
  const section = navSection(route), back = backHref(route), context = contextRow(route, band);
  const rows = SECTIONS.map(([name, label]): Row => {
    const current = name === section;
    return { nav: name, label, to: current && back && ROOTS.has(back) ? back : `#/${name}`, current };
  });
  return context ? [context, ...rows] : rows;
}

/**
 * The ☰ upper left on every screen and the header title beside it. ☰ opens the way around the app: My Songs, Setlists and Bands,
 * with the screen's own section marked, and first the place the screen was opened from when that is not a section. A guest-pass
 * phone has its Guest pass, and Tonight's gig on a gig sheet. Opening adds one history entry at the same address, so the phone's
 * Back shuts the menu and stays; a pick replaces that entry, so Back after it returns to the screen the menu was opened on.
 * `live` is the live sessions to offer, each a row above the rest. `me` and `kept` are the Bands rows' account, for the band list under Bands.
 */
export function NavMenu({ route, me, kept, inbox, guest, song, live }: { route: Route; me: string | null; kept: boolean; inbox: Inbox; guest: boolean; song: ReactNode; live: GigPlan[] }) {
  const [open, setOpen] = useState(false);
  const entry = useRef<Entry>("none"), wasOpen = useRef(false);
  /** The session a Live row was tapped for. It is entered once the menu's own history entry is gone, so Back from the stage returns to this screen. */
  const entering = useRef<GigPlan | null>(null);
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLElement>(null);
  const id = useId();
  const bandId = bandOf(route);
  const listed = bandId ? inbox.chats?.find((chat) => chat.roomId === bandId)?.title.trim() || null : null;
  const known = useBandName(bandId);
  const band = listed ?? known;
  useEffect(() => {
    if (bandId && listed) publishBandName(bandId, listed);
  }, [bandId, listed]);

  const shut = useCallback(() => {
    if (entry.current !== "pushed") return;
    entry.current = "leaving";
    history.back();
  }, []);
  useEscape(shut);

  useEffect(() => {
    const onPop = () => {
      entry.current = "none";
      setOpen(false);
      const gig = entering.current;
      entering.current = null;
      if (gig) requestLive(gig);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const where = JSON.stringify(route);
  useEffect(() => {
    entry.current = "none";
    setOpen(false);
  }, [where]);

  useEffect(() => {
    if (open) {
      if (panel.current) panel.current.scrollTop = 0;
      focusable(panel.current!)[0]?.focus();
    } else if (wasOpen.current && (!document.activeElement || document.activeElement === document.body || panel.current?.contains(document.activeElement))) button.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const show = () => {
    if (entry.current !== "none") return;
    history.pushState(history.state, "", window.location.href);
    entry.current = "pushed";
    setOpen(true);
  };
  const toggle = () => (entry.current === "none" ? show() : shut());
  useEffect(() => {
    openFrom = show;
    return () => {
      openFrom = null;
    };
  });
  const enter = (gig: GigPlan) => {
    if (entry.current !== "pushed") return;
    entering.current = gig;
    shut();
  };
  const pick = (to: string) => {
    if (entry.current === "leaving" || to === window.location.hash) return shut();
    entry.current = "none";
    setOpen(false);
    window.location.replace(to);
  };

  const rows = rowsOf(route, guest, band ?? "Band");
  const section = navSection(route);
  const name = guest ? (route.name === "gig" ? (band ?? GUEST) : GUEST) : section === null ? MESSAGES : bandId ? (band ?? LABELS.bands) : LABELS[section];
  const title = `${APP_NAME} – ${name}`;
  return (
    <>
      <div className="nav-menu" onKeyDown={open ? trapTab : undefined}>
        <button ref={button} type="button" className="icon-btn nav-menu-btn" aria-label="Menu" aria-expanded={open} aria-controls={id} onClick={toggle}>
          <span className="nav-menu-icon" data-icon={open ? "close" : "menu"}>{open ? <CloseIcon /> : <MenuIcon />}</span>
        </button>
        {open ? <div className="nav-menu-dim" aria-hidden="true" onClick={(event) => { event.stopPropagation(); shut(); }} /> : null}
        <nav ref={panel} id={id} className="nav-menu-panel menu menu-start" aria-label="Menu" hidden={!open}>
          {live.map((gig) => (
            <button key={gig.gigId} type="button" data-nav="live" onClick={() => enter(gig)}>
              <strong>Live</strong> {gig.name}
            </button>
          ))}
          {rows.map((row) =>
            row.nav === "bands" ? (
              <NavBandsRow
                key={row.nav}
                label={row.label}
                to={row.to}
                current={row.current}
                open={open}
                route={route}
                me={me}
                kept={kept}
                inbox={inbox}
                onPick={pick}
              />
            ) : (
              <button key={row.nav} type="button" data-nav={row.nav} aria-current={row.current ? "page" : undefined} className={row.current ? "is-current" : undefined} onClick={() => pick(row.to)}>
                {row.label}
              </button>
            ),
          )}
        </nav>
      </div>
      {song !== null ? <p className="shell-title">{song}</p> : <h1 className="shell-title nav-title" title={title}>{title}</h1>}
      <BandHeaderMenu route={route} me={me} guest={guest} />
    </>
  );
}
