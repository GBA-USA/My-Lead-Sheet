const TABS = ["songs", "setlists", "bands"] as const;
export type TabName = (typeof TABS)[number];

export const BAND_SECTIONS = ["setlists", "chat", "members", "songs", "gigs"] as const;
export type BandSection = (typeof BAND_SECTIONS)[number];

/** The sections a band lists in the Bands menu; Songs and Gigs stay reachable at their addresses. */
export const BAND_MENU_SECTIONS = ["setlists", "chat", "members"] as const;
export type BandMenuSection = (typeof BAND_MENU_SECTIONS)[number];

/** The band, and the setlist when one is named, whose rows Setlists > Shared with me marks. */
export type SetlistMark = { bandId: string; setlistId: string | null };

export type Route =
  | { name: "songs" }
  | { name: "setlists"; mark?: SetlistMark; friendId?: string }
  | { name: "bands" }
  | { name: "song"; id: number; from: TabName }
  | { name: "live"; setlistId: number; index: number }
  | { name: "settings"; from: TabName }
  | { name: "messages" }
  /** `seq` is the message the thread opens at, or none for the newest. */
  | { name: "room"; roomId: string; seq?: number }
  /** `setlistId` is the setlist open in the band's Setlists, as the address names it, so one no band has reads as gone. */
  | { name: "band"; bandId: string; section: BandSection; setlistId?: string; invite?: true; settings?: true }
  | { name: "band-song"; bandId: string; songId: string }
  | { name: "band-plan"; bandId: string; gigId: string; setlistId: string | null }
  | { name: "band-live"; bandId: string; setlistId: string; index: number }
  | { name: "gig"; bandId: string; gigId: string; index: number | null }
  /** An address the app never writes. `from` is the tab Back returns to; `link` is a mistyped code link (`#/c/...`). */
  | { name: "missing"; from: TabName; link: boolean };

const ID = "([\\w-]+)";

const LAYER = "/settings";
const layered = (raw: string) => raw.startsWith(`${LAYER}/`) && !/^\/?(\?|$)/.test(raw.slice(LAYER.length));

/**
 * The address of the screen under the Settings panel when `hash` opens it, else null. `#/settings/<address>` opens it
 * over any screen; `#/settings` and `#/settings?from=<tab>` over that tab.
 */
export function underSettings(hash: string): string | null {
  const raw = hash.replace(/^#/, "");
  if (layered(raw)) return screenHash(`#${raw.slice(LAYER.length)}`);
  const route = parseHash(hash);
  return route.name === "settings" ? `#/${route.from}` : null;
}

export const screenHash = (hash: string): string => underSettings(hash) ?? hash;

/** The address that opens Settings over the screen `hash` shows. */
export function settingsOver(hash: string): string {
  const screen = screenHash(hash).replace(/^#/, "");
  return `#${LAYER}${layered(LAYER + screen) ? screen : "/songs"}`;
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, "");
  if (layered(raw)) return parseHash(`#${raw.slice(LAYER.length)}`);
  const path = (raw.split("?")[0] || "/songs").replace(/\/$/, "") || "/songs";
  const query = new URLSearchParams(raw.includes("?") ? raw.slice(raw.indexOf("?") + 1) : "");
  const gig = path.match(new RegExp(`^/gig/${ID}/${ID}(?:/(\\d+))?$`));
  if (gig) return { name: "gig", bandId: gig[1], gigId: gig[2], index: gig[3] === undefined ? null : Number(gig[3]) };
  const bandLive = path.match(new RegExp(`^/live/band/${ID}/${ID}(?:/(\\d+))?$`));
  if (bandLive) return { name: "band-live", bandId: bandLive[1], setlistId: bandLive[2], index: Number(bandLive[3] ?? 0) };
  const live = path.match(/^\/live\/(\d+)(?:\/(\d+))?$/);
  if (live) return { name: "live", setlistId: Number(live[1]), index: Number(live[2] ?? 0) };
  const match = path.match(/^\/song\/(\d+)$/);
  if (match) return { name: "song", id: Number(match[1]), from: query.get("from") === "setlists" ? "setlists" : "songs" };
  const bandSong = path.match(new RegExp(`^/band/${ID}/song/${ID}$`));
  if (bandSong) return { name: "band-song", bandId: bandSong[1], songId: bandSong[2] };
  const bandPlan = path.match(new RegExp(`^/band/${ID}/plan/${ID}$`));
  if (bandPlan) return { name: "band-plan", bandId: bandPlan[1], gigId: bandPlan[2], setlistId: query.get("setlist") || null };
  const invite = query.get("invite") === "1" || query.get("s") === "invite" ? { invite: true as const } : {};
  const bandPart = path.match(new RegExp(`^/band/${ID}/(setlists|settings)$`));
  if (bandPart) return bandPart[2] === "settings" ? { name: "band", bandId: bandPart[1], section: "members", settings: true } : { name: "band", bandId: bandPart[1], section: "setlists", ...invite };
  const band = path.match(new RegExp(`^/band/${ID}$`));
  if (band) {
    const section = BAND_SECTIONS.find((name) => name === query.get("s")) ?? "setlists";
    const setlistId = section === "setlists" ? query.get("set") : null;
    return { name: "band", bandId: band[1], section, ...(setlistId ? { setlistId } : {}), ...invite };
  }
  const room = path.match(new RegExp(`^/messages/${ID}$`));
  if (room) return { name: "room", roomId: room[1], ...(/^\d{1,15}$/.test(query.get("m") ?? "") ? { seq: Number(query.get("m")) } : {}) };
  if (path === "/messages") return { name: "messages" };
  if (path === "/settings") return { name: "settings", from: TABS.find((tab) => tab === query.get("from")) ?? "songs" };
  if (path === "/setlists") {
    const friend = query.get("friend");
    if (friend !== null) return /^\d+$/.test(friend) ? { name: "setlists", friendId: friend } : { name: "missing", from: "setlists", link: false };
    const bandId = query.get("band");
    return bandId && new RegExp(`^${ID}$`).test(bandId) ? { name: "setlists", mark: { bandId, setlistId: query.get("setlist") || null } } : { name: "setlists" };
  }
  if (path === "/bands") return { name: "bands" };
  if (path === "/songs") return { name: "songs" };
  return { name: "missing", from: TABS.find((tab) => path.startsWith(`/${tab}/`)) ?? "songs", link: path.startsWith("/c/") };
}

export function settingsHref(from: TabName): string {
  return from === "songs" ? "#/settings" : `#/settings?from=${from}`;
}

export function songHref(id: number, from: TabName): string {
  return from === "setlists" ? `#/song/${id}?from=setlists` : `#/song/${id}`;
}

/** Setlists marking the band's rows, or with `setlistId` that one row of Shared with me. */
export const setlistsHref = (bandId: string, setlistId?: string | null) => `#/setlists?band=${bandId}${setlistId ? `&setlist=${setlistId}` : ""}`;
/** A band page, or for "setlists" (a setlist code, Plan gig's Go to Setlists) Setlists with that band's setlist marked. */
export const bandHref = (bandId: string, section?: BandSection, setlistId?: string) =>
  section === "setlists" ? setlistsHref(bandId, setlistId) : section ? `#/band/${bandId}?s=${section}` : `#/band/${bandId}`;
export const bandSongHref = (bandId: string, songId: string) => `#/band/${bandId}/song/${songId}`;
export const bandPlanHref = (bandId: string, gigId: string, setlistId: string | null) => `#/band/${bandId}/plan/${gigId}${setlistId ? `?setlist=${setlistId}` : ""}`;
export const messagesHref = "#/messages";
/** A chat, or with `seq` that chat at one message. */
export const roomHref = (roomId: string, seq?: number) => `#/messages/${roomId}${seq === undefined ? "" : `?m=${seq}`}`;
export const bandLiveHref = (bandId: string, setlistId: string, index: number) => `#/live/band/${bandId}/${setlistId}/${index}`;
/** The gig view, or with `index` the gig-mode sheet at that song. */
export const gigHref = (bandId: string, gigId: string, index?: number) => `#/gig/${bandId}/${gigId}${index === undefined ? "" : `/${index}`}`;

/** The menu section a screen belongs to (src/nav-menu.tsx marks its row), or null for Messages and a chat room, which belong to none. */
export function navSection(route: Route): TabName | null {
  if (route.name === "messages" || route.name === "room") return null;
  if (route.name === "settings" || route.name === "missing") return route.from;
  if (route.name === "bands" || route.name === "band" || route.name === "band-song" || route.name === "band-plan" || route.name === "band-live" || route.name === "gig") return "bands";
  return route.name === "setlists" || route.name === "live" || (route.name === "song" && route.from === "setlists") ? "setlists" : "songs";
}

/** A band page at one of the parts the Bands menu lists under the band. */
export const bandMenuHref = (bandId: string, part: "setlists" | "chat" | "members" | "invite") => `#/band/${bandId}?s=${part}`;

/** One setlist open in its band. */
export const bandSetlistHref = (bandId: string, setlistId: string) => `${bandMenuHref(bandId, "setlists")}&set=${encodeURIComponent(setlistId)}`;

/** Opens a screen at its own address. The entry it pushes carries `state`, so `closeMarked` steps back over it. */
function openMarked(href: string, state: Record<string, unknown> = { pushed: true }) {
  window.location.hash = href;
  history.replaceState(state, "");
}

/** Closes that screen: back to where it was opened from, or to `href` when it was opened by its address. */
function closeMarked(href: string, mark = "pushed") {
  if (history.state?.[mark]) history.back();
  else window.location.replace(href);
}

/** Whether a menu, sheet or question is open over the page, so Escape belongs to it and not to the page. */
export const overlayOpen = () => !!document.querySelector('.nav-menu-btn[aria-expanded="true"], [role="dialog"], [role="alertdialog"], [role="menu"], .hold-menu');

/** Opens a band's setlist, `edit` with Edit on. The entry it pushes is marked, so closing the setlist steps back over it. */
export function openBandSetlist(bandId: string, setlistId: string, edit = false) {
  openMarked(bandSetlistHref(bandId, setlistId), { setlist: edit ? "edit" : "open" });
}

/** Closes the open setlist: back to where it was opened from, or to the band's setlists when it was opened by its address. */
export function closeBandSetlist(bandId: string) {
  closeMarked(bandMenuHref(bandId, "setlists"), "setlist");
}

/** One friend's setlist open in Setlists. */
export const friendSetlistHref = (id: number | string) => `#/setlists?friend=${id}`;

/** Opens a friend's setlist at its own address. */
export function openFriendSetlist(id: number | string) {
  openMarked(friendSetlistHref(id));
}

/** Closes the open friend's setlist: back to where it was opened from, or to Setlists when opened by its address. */
export function closeFriendSetlist() {
  closeMarked("#/setlists");
}

/** A band's Settings screen. */
export const bandSettingsHref = (bandId: string) => `#/band/${bandId}/settings`;

/** Opens a band's Settings screen at its own address. */
export function openBandSettings(bandId: string) {
  openMarked(bandSettingsHref(bandId));
}

/** Closes a band's Settings screen: back to where it was opened from, or to Members when opened by its address. */
export function closeBandSettings(bandId: string) {
  closeMarked(bandMenuHref(bandId, "members"));
}

/** Where the header's Back goes from each screen, or null on a tab, which has no Back. Back from the gig view leaves the gig live. */
export function backHref(route: Route): string | null {
  if (route.name === "song") return route.from === "setlists" ? "#/setlists" : "#/songs";
  if (route.name === "live") return "#/setlists";
  if (route.name === "gig") return route.index === null ? bandHref(route.bandId) : gigHref(route.bandId, route.gigId);
  if (route.name === "settings" || route.name === "missing") return `#/${route.from}`;
  if (route.name === "band") return "#/bands";
  if (route.name === "messages") return "#/settings";
  if (route.name === "room") return messagesHref;
  if (route.name === "band-song" || route.name === "band-live" || route.name === "band-plan") return bandHref(route.bandId);
  return null;
}
