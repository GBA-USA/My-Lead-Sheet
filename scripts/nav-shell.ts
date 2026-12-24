/**
 * The app shell's ways around, one home for every check: the ☰ menu upper left (`.shell-header .nav-menu-btn`, src/nav-menu.tsx),
 * whose rows (`.nav-menu-panel [data-nav=<name>]`) replaced the top tabs and the header Back arrow. A Bands UI change that moves
 * these edits this file, not each check.
 *
 * Each helper takes the smallest driver every check has: `evaluate` (scripts/chrome.ts `Site`, which scripts/app-page.ts checks
 * hold as `site`, and scripts/headless.ts pages). A tap is a click on the element, as the checks did before; a control that is
 * missing, not shown (no box, `visibility: hidden`), disabled or `aria-disabled` throws rather than passing quietly. After it the helper waits for the hashchange the tap started (as the walker's
 * `ui.press` does), then for the driver's `idle()` when it has one (the e2e walker, where nothing sleeps), else for the same short
 * settle `appPage().click` waits. Waiting for what the tap opens stays in the check, through `sectionSelected` or its own `until`.
 * A Back button inside a sheet or page (text "Back") is not the menu and stays in the checks.
 */
import { settle } from "./app-page.ts";

export type Driver = { evaluate<T>(expression: string): Promise<T>; idle?: () => Promise<unknown> };

/** The menu's section rows in order: the name in each row (`[data-nav=<name>]`, the route `#/<name>`) and the words the player reads. */
export const SECTION_NAMES = { songs: "My Songs", setlists: "Setlists", bands: "Bands" } as const;
export type SectionName = keyof typeof SECTION_NAMES;

const js = (value: unknown) => JSON.stringify(value);
/** The walker's `ui.press` rule (src/test-driver.ts `isVisible`, `press`): the player can see it and it is not off. */
const TAPPABLE = `(el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && !el.disabled && el.getAttribute("aria-disabled") !== "true"`;
/** How long a tap waits for the menu it opened to show its rows (React paints the open panel after the click returns). */
const MENU_MS = 2000;
const MENU_BUTTON = `document.querySelector(".shell-header .nav-menu-btn")`;
const row = (nav: string) => `document.querySelector(${js(`.nav-menu-panel [data-nav=${nav}]`)})`;
/**
 * Opens the ☰ menu when it is shut (a click on ☰), as an expression, so the row after it can be found and tapped. A ☰ the player
 * cannot tap (`TAPPABLE`) is not clicked, so the shut panel's rows stay hidden and the tap after it throws.
 */
const OPEN_MENU = `(${MENU_BUTTON}?.getAttribute("aria-expanded") === "true" || ((${TAPPABLE})(${MENU_BUTTON}) && ${MENU_BUTTON}.click()), 0)`;
/** The row that leaves the screen, read without opening the menu: the context row (where the screen was opened from), else the screen's own section row. */
export const LEAVE_ROW = `(${row("context")} ?? document.querySelector(".nav-menu-panel [aria-current=page]"))`;
/**
 * A JS expression for the row that leaves the screen, which opens the menu first when it is shut: for a check that taps it with a
 * real touch or reads its state (it replaced the header Back arrow). Null where nothing leaves (Messages).
 */
export const BACK_ARROW = `(${OPEN_MENU}, ${LEAVE_ROW})`;

/**
 * Clicks the element `find` (a JS expression) gives when it is `TAPPABLE`, found and clicked in one step. With `waitMs`
 * a miss is tried again every 100 ms until then; past it (0: one try) it throws `no <what>`. Then waits for the hashchange when the
 * click moved the hash (1 s at most), and for the driver's idle or the short settle.
 */
export async function tapFound(page: Driver, find: string, what: string, waitMs = 0) {
  const end = Date.now() + waitMs;
  while (!(await tapOnce(page, find))) {
    if (Date.now() >= end) throw new Error(`no ${what} to tap at ${await page.evaluate<string>("location.hash")}${waitMs ? ` within ${waitMs} ms` : ""}`);
    await new Promise((done) => setTimeout(done, 100));
  }
  if (page.idle) await page.idle();
  else await settle();
}


function tapOnce(page: Driver, find: string) {
  return page.evaluate<boolean>(`(() => {
    const el = ${find};
    if (!(${TAPPABLE})(el)) return false;
    const before = location.hash;
    let seen = false;
    const onHash = () => { seen = true; };
    addEventListener("hashchange", onHash);
    el.click();
    return new Promise((done) => {
      const end = () => { removeEventListener("hashchange", onHash); done(true); };
      if (location.hash === before || seen) return end();
      addEventListener("hashchange", end, { once: true });
      setTimeout(end, 1000);
    });
  })()`);
}

/** Opens the ☰ menu and taps the `name` section row. */
export const openSection = (page: Driver, name: SectionName) => tapFound(page, `(${OPEN_MENU}, ${row(name)})`, `menu row ${name}`, MENU_MS);

/** A JS expression, true while the `name` section is the screen's own (its menu row is `aria-current`; the panel stays in the page shut). */
export const sectionSelected = (name: SectionName) => `${row(name)}?.getAttribute("aria-current") === "page"`;

/** The words on the menu's section rows, in order (compare with `Object.values(SECTION_NAMES)`). */
export const sectionNames = (page: Driver) =>
  page.evaluate<string[]>(`[...document.querySelectorAll(".nav-menu-panel [data-nav=songs], .nav-menu-panel [data-nav=setlists], .nav-menu-panel [data-nav=bands]")].map((el) => el.textContent.trim())`);

/** Opens the ☰ menu and taps the row that leaves the screen (the context row, else the screen's own section row); with neither it throws. */
export const leaveScreen = (page: Driver) => tapFound(page, BACK_ARROW, "menu row that leaves the screen", MENU_MS);
