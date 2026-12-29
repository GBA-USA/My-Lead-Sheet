/**
 * The band page's ways around, one home for every check: its sections (`data-section` / `data-sections` on `.band-page`,
 * src/band-page.tsx, navigated by `#/band/<id>` or `#/band/<id>?s=<section>`), and the header's Invite and Show as QR
 * with Show as QR's Reset link, and a Members row's ⋮ menu. A Bands UI change that moves these edits this file, not each check.
 *
 * Same rules as scripts/nav-shell.ts (`tapFound`): the smallest driver (`evaluate`), a missing, unseen or disabled
 * control throws, and waiting for what opens stays in the check through the expressions below. A check that taps with a
 * real touch takes the element from `bandInviteButton` or `RESET_LINK_BUTTON`.
 * The invite view's own Back (text "Back") is a page button, not the header arrow, and stays in the checks.
 */
import { tapFound, type Driver } from "./nav-shell.ts";

/** The band page's menu sections in order, in the words the player reads. Songs and Gigs stay reachable by address. */
export const BAND_SECTION_NAMES = ["Setlists", "Chat", "Members"] as const;
export type BandSectionName = (typeof BAND_SECTION_NAMES)[number] | "Songs" | "Gigs";

const js = (value: unknown) => JSON.stringify(value);
/** The band page for `bandId`, or whichever band page is open when the check has no id at hand. */
const bandPage = (bandId: string | null) => (bandId === null ? ".band-page" : `.band-page[data-band=${js(bandId)}]`);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Legacy tab selector (kept for callers not yet retired; `.band-tabs` is removed). */
export const bandSectionTab = (bandId: string | null, name: BandSectionName) =>
  `[...document.querySelectorAll(${js(`${bandPage(bandId)} .band-tabs [role=tab]`)})].find((t) => (t.firstChild?.textContent ?? "").trim() === ${js(name)})`;

/** Opens the `name` section on the band page by address and waits until `data-section` reflects it. */
export async function openBandSection(page: Driver, bandId: string | null, name: BandSectionName): Promise<void> {
  const lower = name.toLowerCase();
  const target = await page.evaluate<string | null>(`(() => {
    const el = document.querySelector(${js(bandPage(bandId))});
    if (!el || !el.getClientRects().length || getComputedStyle(el).visibility === "hidden") return null;
    const id = ${js(bandId)} ?? el.dataset.band ?? null;
    if (!id) return null;
    location.hash = ${lower === "setlists" ? "`#/band/${id}`" : "`#/band/${id}?s=" + lower + "`"};
    return id;
  })()`);
  if (!target) throw new Error(`no ${name} section on ${bandPage(bandId)}`);
  for (const end = Date.now() + 5000; Date.now() < end; await wait(50)) {
    const ok = await page.evaluate<boolean>(bandSectionSelected(target, name));
    if (ok) {
      await page.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
      return;
    }
  }
  throw new Error(`timed out waiting for ${name} section on ${bandPage(target)}`);
}

/** A JS expression, true while `name` is the open section on the band page (`data-section`). */
export const bandSectionSelected = (bandId: string | null, name: BandSectionName) =>
  `(document.querySelector(${js(bandPage(bandId))})?.dataset.section ?? null) === ${js(name.toLowerCase())}`;

/** The band page's menu section names, in order (reads `data-sections`, compare with `BAND_SECTION_NAMES`). */
export const bandSectionNames = (page: Driver) =>
  page.evaluate<string[]>(`(document.querySelector(".band-page")?.dataset.sections ?? "").split(",").filter(Boolean)`);

/** A JS expression, true once `bandId`'s page has rendered its `data-section`. */
export const bandPageReady = (bandId: string) => `!!document.querySelector(${js(`${bandPage(bandId)}[data-section]`)})`;

const INVITE_WORDS = { share: "Invite", qr: "Show as QR" } as const;
/** Legacy header button selector (kept for callers not yet retired; header Invite and Show as QR buttons are removed). */
export const bandInviteButton = (how: keyof typeof INVITE_WORDS) =>
  `[...document.querySelectorAll(".band-page .band-page-top button")].find((b) => b.textContent.trim() === ${js(INVITE_WORDS[how])})`;

/** A JS expression, true while the band invite sheet is open. */
export const inviteShown = () => `!!document.querySelector(".band-invite-sheet")`;

/** Opens the band's Invite sheet by address (`#/band/<id>?s=invite`) and waits until it is shown. */
export async function openBandInvite(page: Driver, _how: keyof typeof INVITE_WORDS = "qr"): Promise<void> {
  void _how;
  const bandId = await page.evaluate<string | null>(`(() => {
    const el = document.querySelector(".band-page");
    if (!el || !el.getClientRects().length || getComputedStyle(el).visibility === "hidden") return null;
    const id = el.dataset.band ?? null;
    if (!id) return null;
    location.hash = \`#/band/\${id}?s=invite\`;
    return id;
  })()`);
  if (!bandId) throw new Error("no band page open for Invite");
  for (const end = Date.now() + 5000; Date.now() < end; await wait(50)) {
    if (await page.evaluate<boolean>(inviteShown())) {
      await page.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
      return;
    }
  }
  throw new Error(`timed out waiting for invite sheet on ${bandPage(bandId)}`);
}

/** Closes the band invite sheet via its Close button and waits until it is gone. */
export async function closeBandInvite(page: Driver): Promise<void> {
  await tapFound(page, `document.querySelector(".band-invite-sheet [aria-label=Close]")`, "Close button on the invite sheet");
  for (const end = Date.now() + 5000; Date.now() < end; await wait(50)) {
    if (!(await page.evaluate<boolean>(inviteShown()))) {
      await page.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
      return;
    }
  }
  throw new Error("timed out waiting for invite sheet to close");
}

/** A JS expression for the open ⋮ menu inside `row`, a JS expression for one `.bands-members li`. */
export const memberMenu = (row: string) => `${row}?.querySelector(".hold-menu")`;

/** A JS expression for the question the ⋮ menu inside `row` is asking, or "". */
export const memberAsk = (row: string) => `(${memberMenu(row)}?.querySelector(".hold-menu-ask")?.textContent ?? "").trim()`;

/** Opens `row`'s ⋮ menu ("Actions for <name>"). */
export const openMemberMenu = (page: Driver, row: string) =>
  tapFound(page, `${row}?.querySelector('button.band-member-more[aria-label^="Actions for "]')`, "⋮ on the Members row");

/** Opens `row`'s ⋮ menu and picks `choice`. Make admin, Remove admin and Remove from band then ask inside the menu. */
export async function pickMemberAction(page: Driver, row: string, choice: string): Promise<void> {
  await openMemberMenu(page, row);
  await tapFound(page, `[...(${memberMenu(row)}?.querySelectorAll("[role=menuitem]") ?? [])].find((b) => b.textContent.trim() === ${js(choice)})`, `${choice} in the ⋮ menu`);
}

/** Answers the question in `row`'s ⋮ menu: `answer` is its yes ("Yes, make admin", "Remove from band") or "Cancel". */
export const answerMemberAsk = (page: Driver, row: string, answer: string) =>
  tapFound(page, `[...(${memberMenu(row)}?.querySelectorAll(".hold-menu-action") ?? [])].find((b) => b.textContent.trim() === ${js(answer)})`, `${answer} under the ⋮ menu's question`);

/** A JS expression for the invite sheet's Reset link button, enabled or not, or undefined. */
export const RESET_LINK_BUTTON = `[...document.querySelectorAll(".band-invite-sheet button")].find((b) => b.textContent.trim() === "Reset link")`;

/**
 * Taps Reset link on the invite sheet, which then asks "Reset the link?". It is briefly disabled while busy: with `waitMs`
 * it is found enabled and tapped in one step, tried every 100 ms until then; past `waitMs` (0: one try) it throws.
 */
export const resetBandLink = (page: Driver, waitMs = 0) => tapFound(page, RESET_LINK_BUTTON, "enabled Reset link on the invite sheet", waitMs);
