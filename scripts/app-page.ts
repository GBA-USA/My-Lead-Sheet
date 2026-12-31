import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import jsQR from "jsqr";
import { ACCOUNT_REQUIRED_KEY } from "../src/data-kinds.ts";
import { newSalt, passwordKey } from "../src/password.ts";
import { Phone } from "./api-session.ts";
import type { Site } from "./chrome.ts";
import { SEEDED_ID } from "./seeded-keys.ts";

export const WIDTH = 390;
export const PASSWORD_PEPPER = "check-only-password-pepper-0123456789abcdef";
const js = (value: unknown) => JSON.stringify(value);
export const settle = (ms = 250) => new Promise((done) => setTimeout(done, ms));

/**
 * The storage keys and the exact text an existing player's phone holds: the 15 songs of scripts/fixtures/seed-15.json as the
 * app stored them while it shipped them, `seedPrints` included (src/storage.ts works those out for a library that has none).
 */
async function firstLibrary() {
  const seed = readFileSync(new URL("./fixtures/seed-15.json", import.meta.url), "utf8");
  const out = await build({
    entryPoints: [fileURLToPath(new URL("../src/storage.ts", import.meta.url))],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    logLevel: "silent",
  });
  const storage = (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)) as typeof import("../src/storage.ts");
  return { key: storage.LIBRARY_KEY, oldKey: storage.OLD_LIBRARY_KEY, text: storage.withOwnLibraryItems(seed, new Map()) };
}
let first: ReturnType<typeof firstLibrary> | undefined;

/** The storage key and text of an existing player's library, for a check that fills its own store in Node. */
export const existingLibrary = () => (first ??= firstLibrary());

/** Page script that puts the 15 songs back on an existing player's phone, for a check that clears its storage while the app is open. */
export async function existingPhoneScript(): Promise<string> {
  const { key, text } = await existingLibrary();
  return `localStorage.setItem(${js(key)}, ${js(text)})`;
}

/**
 * Fails unless My Songs lists the existing player's 15 songs, each once. A check that waits for each song by its title calls
 * it first: a lost, doubled or wrong song is named here, where the wait for it would never end.
 */
export async function assertExistingSongs(evaluate: <T>(expression: string) => Promise<T>) {
  // From the fixture file, not from `existingLibrary`: the app's own code writes that one, so a break there would be expected too.
  const { songs } = JSON.parse(readFileSync(new URL("./fixtures/seed-15.json", import.meta.url), "utf8")) as { songs: { title: string }[] };
  const expected = songs.map((song) => song.title).sort();
  const listed = `[...document.querySelectorAll(".song-list a.song-row .song-title")].map((title) => title.textContent)`;
  await evaluate(`location.hash = "#/songs"`);
  let found: string[] = [];
  for (const end = Date.now() + 8000; Date.now() < end; await settle(50)) {
    found = (await evaluate<string[]>(listed)).sort();
    if (js(found) === js(expected)) return;
  }
  assert.deepEqual(found, expected, "My Songs lists the existing player's 15 songs, each once");
}

/**
 * Stores the 15 seed songs on a phone that holds no library, each time a page of the app is about to run. It waits until
 * the page is parsed, which is after every script a check adds for new documents and before the app's own module, so what a
 * check or an earlier launch stored is always there first and is never written over. An older build's library counts as one.
 * The app reads "no library" as a brand-new phone (src/account.tsx, `required`), so the answer it would store goes in too.
 */
async function seedLibrary(site: Site) {
  const { key, oldKey, text } = await existingLibrary();
  await site.send("Page.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `document.addEventListener("readystatechange", () => {
      if (window.__newPhone || document.readyState !== "interactive" || !document.getElementById("root")) return;
      try {
        if (localStorage.getItem(${js(key)}) !== null || localStorage.getItem(${js(oldKey)}) !== null) return;
        if (localStorage.getItem(${js(ACCOUNT_REQUIRED_KEY)}) === null) localStorage.setItem(${js(ACCOUNT_REQUIRED_KEY)}, "1");
        localStorage.setItem(${js(key)}, ${js(text)});
      } catch {}
    });`,
  });
}

/** Leaves this tab's phones empty, as a brand-new player's are, for a check whose driver (scripts/headless.ts) opened the page as an existing player's. */
export async function newPhones(site: Site) {
  await site.send("Page.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__newPhone = true;" });
}

/**
 * Starts this tab as a phone that signed in to `userId` before: every new document writes the `leadSheetsSignedIn` mark when it is absent,
 * so a check that clears localStorage and reloads is still a returning phone. Call it after openSite and before the first load.
 * Only for checks that never sign in or out: a sign-out would be undone by the next load. Only on a page whose `/api/me` gets no answer
 * (no apiBase, a 404, or a stub): a mark plus a 401 from a real Worker is a session that ended and shows the locked sign-in sheet (src/account.tsx:148-158).
 * Read the keys this phone writes per account through scripts/seeded-keys.ts.
 */
export async function returningPhone(site: Site, userId = SEEDED_ID) {
  if ((await site.evaluate<string>("location.href")) !== "about:blank") throw new Error("returningPhone must run before the first load");
  const key = js("leadSheetsSignedIn");
  // New-document scripts run only while the Page domain is on; a second enable from appPage is harmless.
  await site.send("Page.enable");
  await seedLibrary(site);
  // about:blank and 404 pages have no localStorage; their SecurityError must not reach a check's page-error list (as openSite's hold-tip script).
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `try { if (localStorage.getItem(${key}) === null) localStorage.setItem(${key}, ${js(userId)}); } catch {}`,
  });
}

/**
 * Drives the app in one Chrome tab the way a player taps it, at phone size, with a phone's Face ID authenticator.
 * An empty phone gets the 15 seed songs, as an existing player's has. With `newPhone` it stays empty, as a brand-new one is.
 */
export async function appPage(site: Site, { newPhone = false } = {}) {
  await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 844, deviceScaleFactor: 2, mobile: true });
  if (newPhone) await site.send("Page.enable");
  else await seedLibrary(site);
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__errors = []; addEventListener("error", (e) => __errors.push(String(e.message))); addEventListener("unhandledrejection", (e) => __errors.push(String(e.reason)));`,
  });
  await site.send("WebAuthn.enable");
  await site.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });

  const until = async (expression: string, what: string, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await site.evaluate<boolean>(expression)) return;
    throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.href")}`);
  };
  const click = async (text: string, scope = "document") => {
    const clicked = await site.evaluate<boolean>(
      `(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled); el?.click(); return !!el; })()`,
    );
    assert.ok(clicked, `a ${text} button to tap`);
    await settle();
  };
  const type = async (label: string, text: string) => {
    await site.evaluate(`[...document.querySelectorAll("[role=dialog] label, .band-page label, .room label")].find((l) => l.textContent.trim() === ${js(label)}).control.focus()`);
    await site.send("Input.insertText", { text });
  };
  const text = (selector: string) => site.evaluate<string>(`document.querySelector(${js(selector)})?.textContent ?? ""`);
  const texts = (selector: string) => site.evaluate<string[]>(`[...document.querySelectorAll(${js(selector)})].map((el) => el.textContent.trim())`);
  const library = () => until(`!!document.querySelector(".shell-header [aria-label=Settings]") || !!document.querySelector(".settings")`, "the library", 15000);

  const ACCOUNT_ROWS = `.settings [role=group][aria-label=Account]`;
  const openMenu = async () => {
    if (!(await site.evaluate<boolean>(`!!document.querySelector(".settings")`))) {
      await until(`!!document.querySelector(".shell-header [aria-label=Settings]")`, "the gear");
      await site.evaluate(`document.querySelector(".shell-header [aria-label=Settings]").click()`);
    }
    await until(`!!document.querySelector(${js(ACCOUNT_ROWS)})`, "Settings");
    return texts(`${ACCOUNT_ROWS} button`);
  };
  const closeMenu = async () => {
    await site.evaluate(`document.querySelector(".settings") && document.querySelector(".settings-panel-head [aria-label=Close]").click()`);
    await settle();
  };
  const pick = async (item: string) => {
    await until(
      `[...document.querySelectorAll(${js(`${ACCOUNT_ROWS} button`)})].some((b) => b.textContent.trim() === ${js(item)} && !b.disabled)`,
      `the ${item} row in Settings once the account check answers`,
    );
    await click(item, `document.querySelector(${js(ACCOUNT_ROWS)})`);
  };
  const openBands = async () => {
    await closeMenu();
    await site.evaluate(`location.hash = "#/bands"`);
    await until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ New band")`, "the Bands tab");
    await click("+ New band");
    await until(`!!document.querySelector(".bands-sheet")`, "the band sheet");
  };

  const shot = async (path: string | undefined) => {
    if (path) writeFileSync(path, Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  };
  const fits = () =>
    site.evaluate<{ page: number; left: number; right: number }>(`(() => {
      const sheet = document.querySelector("[role=dialog], .band-page, .room, .messages")?.getBoundingClientRect() ?? { left: 0, right: 0 };
      return { page: document.documentElement.scrollWidth, left: sheet.left, right: sheet.right };
    })()`);

  /** The sign-in sheet only: src/account.tsx is the one sheet that sets `data-step`; ten other sheets share the `account-sheet` class. */
  const SIGN_IN = ".account-sheet[data-step]";
  const signInStep = () => site.evaluate<string | null>(`document.querySelector(${js(SIGN_IN)})?.dataset.step ?? null`);
  /**
   * Create an account with Face ID or fingerprint, as a new player does, then go back to the list. Starts on a sign-in sheet that is
   * already open (the locked one the session-ended launch opens, or one a check opened), else from Settings. Ends whether the sheet
   * stays open after Create (taps Not now and ✕ as needed) or closes itself (the locked sheet, an invite's sheet); a sheet that stays
   * stuck fails. Returns the steps it took.
   */
  const signUp = async (name: string) => {
    const steps: string[] = [];
    const open = await signInStep();
    if (open !== null) steps.push(`sign-in sheet already open (${open})`);
    else {
      await openMenu();
      steps.push("Settings");
      await pick("Sign in");
      steps.push("Sign in");
    }
    const sheet = `document.querySelector(${js(SIGN_IN)})`;
    const atStep = (step: string) => until(`${sheet}?.dataset.step === ${js(step)}`, `the ${step} screen`);
    const atEnd = (what: string) => until(`(() => { const step = ${sheet}?.dataset.step; return step === undefined || ["nudge", "account"].includes(step); })()`, what);
    await atStep("start");
    await click("New here? Create an account", sheet);
    steps.push("New here? Create an account");
    await type("Your name (what bandmates see)", name);
    await click("Sign in with Face ID or fingerprint", sheet);
    steps.push("Sign in with Face ID or fingerprint");
    await atEnd("the end of Create account");
    steps.push(`after Create: ${(await signInStep()) ?? "sheet gone"}`);
    if ((await signInStep()) === "nudge") {
      await click("Not now", sheet);
      steps.push("Not now");
      await atEnd("the account screen or the sheet gone after Not now");
    }
    if ((await signInStep()) === "account") {
      await click("✕", `${sheet}?.querySelector(".account-top")`);
      steps.push("✕");
    }
    await until(`!${sheet}`, "the sign-in sheet to close");
    if (await site.evaluate<boolean>(`!!document.querySelector(".settings")`)) steps.push("Back from Settings");
    await closeMenu();
    return steps;
  };

  return { until, click, type, text, texts, library, openMenu, closeMenu, pick, openBands, shot, fits, signUp, errors: () => site.evaluate<string[]>("window.__errors") };
}

/** Another player on their own phone, signed up with a password straight to the API, sending the app's Origin. */
export async function passwordPlayer(base: string, origin: string, name: string, handle: string) {
  const phone = new Phone(base);
  const call = phone.call.bind(phone);
  phone.call = (path, body, headers = {}) => call(path, body, { origin, ...headers });
  const salt = newSalt();
  const made = await phone.call("/api/auth/password/create", { name, handle, salt, key: await passwordKey("violet tram 42 lantern", salt) });
  assert.equal(made.status, 200, `${name} signs up (${JSON.stringify(made.body)})`);
  return Object.assign(phone, { name, handle, userId: made.body.account.userId as string });
}

/** Reads the QR code on screen the way another phone's camera would: from the drawn squares, not from the app's state. */
export function readQr(svg: string): string {
  const size = Number(/width="(\d+)"/.exec(svg)![1]);
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  for (const [, x, y, side] of svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="\d+" fill="black"/g)) {
    for (let row = Number(y); row < Number(y) + Number(side); row += 1) {
      for (let col = Number(x); col < Number(x) + Number(side); col += 1) pixels.fill(0, (row * size + col) * 4, (row * size + col) * 4 + 3);
    }
  }
  const found = jsQR(pixels, size, size);
  assert.ok(found, "the QR code on screen decodes");
  return found.data;
}
