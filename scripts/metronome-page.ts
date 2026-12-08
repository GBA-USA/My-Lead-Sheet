import type { Site } from "./chrome.ts";

/**
 * The song controls' metronome icon, driven the way a player's finger does it. A tap is a touch pressed and lifted
 * inside 150 ms and turns the metronome on or off (COS-112): from off it starts at Settings' Metronome sound and Beat
 * dot pair, and from any running state it goes to off. The beat pill in the card's top-right corner, shown while it
 * runs, steps sound only, beat dot only, sound and beat dot, off. A hold is a press kept still for 600 ms and opens
 * Settings at its Metronome group. The speed beside the icon opens the Tempo sheet, the song's − bpm +. The icon
 * names its state in `data-state`.
 */
export const METRONOME_ICON = ".controls .metronome-pill";
export const METRONOME_PILL = "article.sheet .beat-pill";
export const METRONOME_SPEED = ".controls .metronome-bpm";
export const METRONOME_SHEET = `document.querySelector(".metronome-sheet[role=dialog]")`;
/** The Settings panel when it is open with focus inside its Metronome group, else null. */
export const SETTINGS_AT_METRONOME = `(() => { const panel = document.querySelector("dialog.settings-panel"); const group = [...(panel?.querySelectorAll(".settings-group") ?? [])].find((g) => g.querySelector("h2")?.textContent.trim() === "Metronome"); return group && group.contains(document.activeElement) ? panel : null; })()`;
export type IconState = "off" | "sound" | "dot" | "both";

const TAP_MS = 40;
export const HOLD_MS = 600;
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function centerOf(site: Site, selector: string) {
  const at = await site.evaluate<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelector(${js(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width && r.height ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  })()`);
  if (!at) throw new Error(`no ${selector} on screen at ${await site.evaluate<string>("location.hash")}`);
  return at;
}

export const iconState = (site: Site, selector = METRONOME_ICON) =>
  site.evaluate<string>(`document.querySelector(${js(selector)})?.dataset.state ?? ""`);

/** One touch tap at the middle of `selector`. Waits up to `settleMs` for `data-state` to move, and returns what it reads. */
export async function tapIcon(site: Site, selector = METRONOME_ICON, settleMs = 1500): Promise<string> {
  const before = await iconState(site);
  const { x, y } = await centerOf(site, selector);
  await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await sleep(TAP_MS);
  await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  for (const end = Date.now() + settleMs; Date.now() < end; await sleep(30)) if ((await iconState(site)) !== before) break;
  await sleep(60);
  return iconState(site);
}

/** A mouse press on `selector` held `ms`, moved `moveBy` px down part way through, then let go where it ended. */
export async function holdIcon(site: Site, { ms = HOLD_MS, moveBy = 0, selector = METRONOME_ICON, during }: { ms?: number; moveBy?: number; selector?: string; during?: () => Promise<void> } = {}) {
  const { x, y } = await centerOf(site, selector);
  const mouse = (type: string, atY: number) => site.send("Input.dispatchMouseEvent", { type, x, y: atY, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
  await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
  const start = Date.now();
  await mouse("mousePressed", y);
  if (moveBy) {
    await sleep(100);
    for (let step = 1; step <= 4; step += 1) await mouse("mouseMoved", y + (moveBy * step) / 4);
  }
  if (during) await during();
  await sleep(Math.max(0, ms - (Date.now() - start)));
  await mouse("mouseReleased", y + moveBy);
  await sleep(120);
}

/**
 * One step of the four the way a player takes it: from off a tap on the icon, which starts at Settings' pair; while it
 * runs a tap on the beat pill, the next of sound only, beat dot only, sound and beat dot, off. Returns the icon's state.
 */
export async function stepMetronome(site: Site): Promise<string> {
  return tapIcon(site, (await iconState(site)) === "off" ? METRONOME_ICON : METRONOME_PILL);
}

/**
 * Reaches `state` by real taps: off by one tap on the icon; any other state by the icon on, then beat-pill taps. From
 * Settings' pair the pill reaches only the states after it (from sound and beat dot it can only go to off), so at most
 * six taps; false when `state` never shows.
 */
export async function setMetronome(site: Site, state: IconState): Promise<boolean> {
  for (let taps = 0; taps <= 6; taps += 1) {
    const now = await iconState(site);
    if (now === state) return true;
    if (taps === 6) break;
    await tapIcon(site, now === "off" || state === "off" ? METRONOME_ICON : METRONOME_PILL);
  }
  return false;
}

/** A real tap on the speed beside the icon, or on the icon when the song has no tempo, then the Tempo sheet in the page. */
export async function openMetronomeSheet(site: Site) {
  const speed = await site.evaluate<boolean>(`!!document.querySelector(${js(METRONOME_SPEED)})`);
  const { x, y } = await centerOf(site, speed ? METRONOME_SPEED : METRONOME_ICON);
  await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await sleep(TAP_MS);
  await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  for (const end = Date.now() + 3000; Date.now() < end; await sleep(40)) if (await site.evaluate<boolean>(`!!${METRONOME_SHEET}`)) return;
  throw new Error(`no Tempo sheet after a tap on the metronome's speed at ${await site.evaluate<string>("location.hash")}`);
}

/** A real hold on the icon, then Settings open at its Metronome group. */
export async function openMetronomeSettings(site: Site) {
  await holdIcon(site);
  for (const end = Date.now() + 3000; Date.now() < end; await sleep(40)) if (await site.evaluate<boolean>(`!!${SETTINGS_AT_METRONOME}`)) return;
  throw new Error(`no Settings at its Metronome group after a ${HOLD_MS} ms hold on the metronome icon at ${await site.evaluate<string>("location.hash")}`);
}
