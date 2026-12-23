/**
 * The band page's ways around, one home for every check: its section tabs (`.band-tabs [role=tab]`, src/band-page.tsx), and the
 * header's Invite and Show as QR with Show as QR's Reset link. A Bands UI change that moves these edits this file, not each check.
 *
 * Same rules as scripts/nav-shell.ts (`tapFound`): the smallest driver (`evaluate`), a tap is a click on the element as the checks
 * did before, a missing, unseen or disabled control throws, and waiting for what the tap opens stays in the check through the expressions
 * below. A check that taps with a real touch takes the element from `bandInviteButton` or `RESET_LINK_BUTTON`.
 * The invite view's own Back (text "Back") is a page button, not the header arrow, and stays in the checks.
 */
import { tapFound, type Driver } from "./nav-shell.ts";

/** The band page's section tabs in order, in the words the player reads. */
export const BAND_SECTION_NAMES = ["Songs", "Chat", "Gigs", "Members"] as const;
export type BandSectionName = (typeof BAND_SECTION_NAMES)[number];

const js = (value: unknown) => JSON.stringify(value);
/** The band page for `bandId`, or whichever band page is open when the check has no id at hand. */
const bandPage = (bandId: string | null) => (bandId === null ? ".band-page" : `.band-page[data-band=${js(bandId)}]`);
/** A tab's own words: its first text node, so the Chat tab's unread badge is not part of its name. */
const tabName = (tab: string) => `(${tab}.firstChild?.textContent ?? "").trim()`;

/** A JS expression for the band page's `name` section tab, or undefined (for checks whose own loop does the tap). */
export const bandSectionTab = (bandId: string | null, name: BandSectionName) =>
  `[...document.querySelectorAll(${js(`${bandPage(bandId)} .band-tabs [role=tab]`)})].find((t) => ${tabName("t")} === ${js(name)})`;

/** Taps the `name` section tab on the band page. */
export const openBandSection = (page: Driver, bandId: string | null, name: BandSectionName) =>
  tapFound(page, bandSectionTab(bandId, name), `${name} tab on ${bandPage(bandId)}`);

/** A JS expression, true while `name` is the selected section tab on the band page. */
export const bandSectionSelected = (bandId: string | null, name: BandSectionName) => {
  const tab = `document.querySelector(${js(`${bandPage(bandId)} .band-tabs [aria-selected=true]`)})`;
  return `(${tab} ? ${tabName(tab)} : null) === ${js(name)}`;
};

/** The words on the band page's section tabs, in order (compare with `BAND_SECTION_NAMES`). */
export const bandSectionNames = (page: Driver) => page.evaluate<string[]>(`[...document.querySelectorAll(".band-page .band-tabs [role=tab]")].map((el) => el.textContent.trim())`);

/** A JS expression, true once `bandId`'s page shows its section tabs. */
export const bandPageReady = (bandId: string) => `!!document.querySelector(${js(`${bandPage(bandId)} .band-tabs`)})`;

const INVITE_WORDS = { share: "Invite", qr: "Show as QR" } as const;
/** A JS expression for the band page header's Invite (`share`) or Show as QR (`qr`) button, or undefined. */
export const bandInviteButton = (how: keyof typeof INVITE_WORDS) =>
  `[...document.querySelectorAll(".band-page .band-page-top button")].find((b) => b.textContent.trim() === ${js(INVITE_WORDS[how])})`;

/** Taps Invite (`share`: shares or copies the band's link) or Show as QR (`qr`: opens the invite view) on the band page. */
export const openBandInvite = (page: Driver, how: keyof typeof INVITE_WORDS) => tapFound(page, bandInviteButton(how), `${INVITE_WORDS[how]} button on the band page`);

/** A JS expression, true while the band page shows Show as QR's invite view. */
export const inviteShown = () => `document.querySelector(".band-page")?.dataset.view === "invite"`;

/** A JS expression for Show as QR's Reset link button, enabled or not, or undefined. */
export const RESET_LINK_BUTTON = `[...document.querySelectorAll(".band-page button")].find((b) => b.textContent.trim() === "Reset link")`;

/**
 * Taps Reset link on Show as QR, which then asks "Reset the link?". It is briefly disabled while the page is busy: with `waitMs`
 * it is found enabled and tapped in one step, tried every 100 ms until then; past `waitMs` (0: one try) it throws.
 */
export const resetBandLink = (page: Driver, waitMs = 0) => tapFound(page, RESET_LINK_BUTTON, "enabled Reset link on the band page", waitMs);
