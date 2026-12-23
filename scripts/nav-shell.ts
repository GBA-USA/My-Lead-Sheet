/**
 * The app shell's ways around, one home for every check: the top tabs (`#tab-<name>`, src/library-lists.tsx `Tabs`) and the header
 * Back arrow (`.shell-header [aria-label="Back"]`, src/App.tsx). A Bands UI change that moves these edits this file, not each check.
 *
 * Each helper takes the smallest driver every check has: `evaluate` (scripts/chrome.ts `Site`, which scripts/app-page.ts checks
 * hold as `site`, and scripts/headless.ts pages). A tap is a click on the element, as the checks did before; a control that is
 * missing, not shown (no box, `visibility: hidden`), disabled or `aria-disabled` throws rather than passing quietly. After it the helper waits for the hashchange the tap started (as the walker's
 * `ui.press` does), then for the driver's `idle()` when it has one (the e2e walker, where nothing sleeps), else for the same short
 * settle `appPage().click` waits. Waiting for what the tap opens stays in the check, through `sectionSelected` or its own `until`.
 * A Back button inside a sheet or page (text "Back") is not this arrow and stays in the checks.
 */
import { settle } from "./app-page.ts";

export type Driver = { evaluate<T>(expression: string): Promise<T>; idle?: () => Promise<unknown> };

/** The top tabs in order: the name in each id (`#tab-<name>`, the route `#/<name>`) and the words the player reads. */
export const SECTION_NAMES = { songs: "My Songs", setlists: "Setlists", bands: "Bands" } as const;
export type SectionName = keyof typeof SECTION_NAMES;

const js = (value: unknown) => JSON.stringify(value);
const tab = (name: SectionName) => `document.getElementById(${js(`tab-${name}`)})`;
/** A JS expression for the header Back arrow, for a check that taps it with a real touch or reads its state. */
export const BACK_ARROW = `document.querySelector('.shell-header [aria-label="Back"]')`;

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

/** The walker's `ui.press` rule (src/test-driver.ts `isVisible`, `press`): the player can see it and it is not off. */
const TAPPABLE = `(el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && !el.disabled && el.getAttribute("aria-disabled") !== "true"`;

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

/** Taps the `name` top tab. */
export const openSection = (page: Driver, name: SectionName) => tapFound(page, tab(name), `#tab-${name}`);

/** A JS expression, true while the `name` top tab is the selected one. */
export const sectionSelected = (name: SectionName) => `${tab(name)}?.getAttribute("aria-selected") === "true"`;

/** The words on the top tabs, in order (compare with `Object.values(SECTION_NAMES)`). */
export const sectionNames = (page: Driver) => page.evaluate<string[]>(`[...document.querySelectorAll(".tabs [role=tab]")].map((el) => el.textContent.trim())`);

/** Taps the header Back arrow; an arrow that is off (no screen to go back to) throws. */
export const leaveScreen = (page: Driver) => tapFound(page, BACK_ARROW, "header Back arrow");
