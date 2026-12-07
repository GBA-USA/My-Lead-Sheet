const TABS = ["songs", "setlists", "bands"] as const;
export type TabName = (typeof TABS)[number];

export const BAND_SECTIONS = ["songs", "setlists", "chat", "gigs", "members"] as const;
export type BandSection = (typeof BAND_SECTIONS)[number];

export type Route =
  | { name: "songs" }
  | { name: "setlists" }
  | { name: "bands" }
  | { name: "song"; id: number; from: TabName }
  | { name: "live"; setlistId: number; index: number }
  | { name: "settings"; from: TabName }
  | { name: "messages" }
  | { name: "room"; roomId: string }
  | { name: "band"; bandId: string; section: BandSection | null }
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
  const band = path.match(new RegExp(`^/band/${ID}$`));
  if (band) return { name: "band", bandId: band[1], section: BAND_SECTIONS.find((section) => section === query.get("s")) ?? null };
  const room = path.match(new RegExp(`^/messages/${ID}$`));
  if (room) return { name: "room", roomId: room[1] };
  if (path === "/messages") return { name: "messages" };
  if (path === "/settings") return { name: "settings", from: TABS.find((tab) => tab === query.get("from")) ?? "songs" };
  if (path === "/setlists") return { name: "setlists" };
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

const lastSection = new Map<string, BandSection>();

/** The section a band page opens on: the one its hash names, else the last one opened for that band, else Members. */
export function sectionOf(bandId: string, asked: BandSection | null): BandSection {
  const section = asked ?? lastSection.get(bandId) ?? "members";
  lastSection.set(bandId, section);
  return section;
}

export const bandHref = (bandId: string, section?: BandSection) => (section ? `#/band/${bandId}?s=${section}` : `#/band/${bandId}`);
export const bandSongHref = (bandId: string, songId: string) => `#/band/${bandId}/song/${songId}`;
export const bandPlanHref = (bandId: string, gigId: string, setlistId: string | null) => `#/band/${bandId}/plan/${gigId}${setlistId ? `?setlist=${setlistId}` : ""}`;
export const messagesHref = "#/messages";
export const roomHref = (roomId: string) => `#/messages/${roomId}`;
export const bandLiveHref = (bandId: string, setlistId: string, index: number) => `#/live/band/${bandId}/${setlistId}/${index}`;
/** The gig view, or with `index` the gig-mode sheet at that song. */
export const gigHref = (bandId: string, gigId: string, index?: number) => `#/gig/${bandId}/${gigId}${index === undefined ? "" : `/${index}`}`;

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
