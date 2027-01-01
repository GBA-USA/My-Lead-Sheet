import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SongContent } from "../src/band-library-model.ts";
import { APP_NAME, HOLD_TIP_KEY } from "../src/data-kinds.ts";
import { startApi } from "./api-session.ts";
import { appPage, existingPhoneScript, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * signin-wall (docs/cooks/signin-wall.md, docs/PLAN-signin-guest.md 4.1 and 4.2). On a server with `ACCOUNT_REQUIRED` "1"
 * a phone with no account mark, no live guest pass and no guest invite waiting sees the sign-in screen and cannot close
 * it; with the setting off, a phone already in use opens exactly as today and a brand-new phone waits once for the
 * server's answer. The phone keeps the answer in `leadSheetsAccountRequired`.
 *
 * Every case runs the built app in headless Chrome against real Workers (one started with `ACCOUNT_REQUIRED: ""`, one
 * with scripts/api-session.ts `apiVars`'s default "1"). "config" and "defaults" read worker/wrangler.jsonc and probe
 * `startApi` with no browser. A page-side stand-in replaces the network for the
 * answers no real Worker gives (no reply, a reply slower than 5 seconds, a reply with no field), logs every /api/ request
 * of a launch, and samples what the screen shows from the first frame: "hold" (Checking… with no app), "wall" (the
 * sign-in sheet with no ✕ and no app), "app" (the app's header), "app+sheet" (the app with a closable sign-in sheet).
 *
 * SIGNIN_WALL_CASE=<part of a name>[|<part>…] runs only matching cases. SIGNIN_WALL_SHOTS=<dir> saves the sign-in screens.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const ONLY = process.env.SIGNIN_WALL_CASE ?? "";
const SHOTS = process.env.SIGNIN_WALL_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const KEY = "leadSheetsAccountRequired";
const MARK = "leadSheetsSignedIn";
const LIBRARY = "leadSheetsLibraryV2";
const OLD_LIBRARY = "leadSheetsLibrary";
const ENDED = "leadSheetsSessionEnded";
const GUEST = "leadSheetsGuest";
const SIGN_IN = ".account-sheet[data-step]";
const OFFLINE_WORDS = "Can't reach the server. Check your connection and try again.";
const SIGNED_OUT_WORDS = /signed out/i;

export const NAMES = {
  newPhone: "new phone: required, a new phone holds on Checking…, then the sign-in screen with no ✕; Escape and a backdrop tap leave it open (360 px touch, 1280 px mouse); nothing behind it can be reached by Tab or tap",
  noSignal: "no signal: required, a new phone with no signal gets the same screen with the can't-reach words and Try again; signal back and Try again, then sign-up works",
  offlineAfter: "offline after sign-in: after creating an account the app opens, and a relaunch with no signal opens the app from the phone",
  signOut: "sign out: required, Sign out returns to the sign-in screen and Sign in again opens the app; a phone signed in before this build reads 0 after its first launch, and its Sign out walls it and stores 1",
  linkKept: "link kept: a band link and a friend link on a new phone show the wall with the invite line, and after sign-up each link's action runs once",
  guestInvite: "guest invite: a guest invite on a new phone opens the pass sheet, never the wall",
  guestPass: "guest pass: a phone holding a live guest pass opens the guest home, never the wall",
  cleared: "storage cleared: a phone whose storage was cleared while its session lives opens signed in, never walled",
  off: "off: a phone at 0, or a Worker that answers false, shows today's app: the page text of #/songs, #/bands and #/messages equals the base build's on an existing phone, and a new phone's differs by its three songs only",
  inUseOff: "in use, off: a phone in use with no answer stored opens the app at once with no signal, with a reply slower than 5 seconds and with a reply with no field; it stores 0 and every song stays",
  inUseRequired: "in use, required: a phone in use shows the app, then the wall when the 401 arrives; it stores 1 and after sign-up every song is still on the phone",
  noAnswer: "no answer: an empty phone with no reply or a reply with no field is held, then walled (the can't-reach words when no reply), stores 1 and never shows the app; a later false opens the app and stores 0",
  secondLaunch: "second launch: an empty profile with a band link and no reply is walled at launch 1 and still walled at launch 2, holding the library and the kept link",
  table: "launch table: each of the 16 rows of wall-launch.mjs table, driven in the browser, shows and stores what the row says",
  flip: "flip: the setting turns on while a no-account phone is in use: the wall at the next answer, and every song still on the phone after sign-up",
  ended: "session ended: a mark and the session-ended key open the locked sheet with its Sign out, exactly as session-end-keep-data left it",
  oneRequest: "one request: a new phone's launch sends exactly one GET /api/me and no GET /api/auth/config until the sheet opens",
  timing: "hold timing: with no answer the hold ends by 5 s + 250 ms, and a phone at 0 or one that held a library is never held",
  variants: "input variants: the wall on #/songs, #/bands, #/band/<id>, #/messages, a missing route, a ?google= return and a trailing slash",
  songChrome: "song chrome: signing in from the wall on #/song/10 mounts the song chrome with room under its slot, and the sheet's title is not covered by the header",
  notNowCloses: "N1 Not now closes: after Create account on the wall, Not now on \"Your account is ready\" leaves My Songs with the starter songs, no sheet, no Sign out and no Delete account, and the header shows the account's initial (390 and 768 px); the account screen still holds + Add a password",
  addPassword: "N2 Add a password: from the same step it still opens the password step, and the account was made once",
  notNowInvite: "N3 Not now from a band invite: the band opens with You joined, and the account screen never shows on the way",
  notNowAccount: "N4 Account after Not now: with every reply held open, the account screen opens with + Add a password already on it",
  config: "config: the test and production configs declare ACCOUNT_REQUIRED 1 and the top-level config does not; a config with production 1 and test empty is caught by name; a Worker with the test block's vars answers accountRequired true",
  defaults: "defaults: startApi() with no argument starts a Worker that answers accountRequired true, and startApi({ ACCOUNT_REQUIRED: \"\" }) one that answers false",
  screens: "screens: the sign-in screen at 360, 390, 768, 1024 and 1280 px, light and dark: no sideways scroll, every control 44 px, one line per button at 360 px",
} as const;

let failed = 0;
let ran = 0;
async function check(name: string, run: () => Promise<void>) {
  if (ONLY && !ONLY.split("|").some((part) => name.includes(part))) return;
  ran += 1;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}
const same = (got: unknown, want: unknown, what: string) => assert.equal(js(got), js(want), `${what}: got ${js(got)}, want ${js(want)}`);

type Reply = { status: number; body: any };
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};
type Seed = { songs: (SongContent & { id: number; title: string })[] };
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as Seed;
const chart = (index: number, title: string): SongContent => {
  const { id: _id, ...song } = seed.songs[index];
  return { ...song, title, body: [{ heading: "Tag", lines: [{ chords: "G", lyrics: `${title} tag line` }] }, ...song.body] };
};
const today = () => new Date().toLocaleDateString("en-CA");

// ---- The launch table, read from the plan's own model ---------------------------------------------------------------

type Row = { phone: "empty" | "in use" | "1" | "0"; answer: "true" | "false" | "no field" | "no reply"; shows: string[]; stored: "1" | "0" };
function launchTable(): Row[] {
  const text = execFileSync(process.execPath, [join(root, "reports/signin-guest-plan-fable/wall-launch.mjs"), "table"], { encoding: "utf8" });
  const rows = text.split("\n").filter((line) => line.startsWith("| ") && !line.startsWith("| The phone") && !line.startsWith("|---"));
  return rows.map((line) => {
    const [phone, , answer, shows, stored] = line.split("|").slice(1, -1).map((cell) => cell.trim());
    const kind = phone.startsWith("Empty") ? "empty" : phone.startsWith("In use") ? "in use" : phone.includes('"1"') ? "1" : "0";
    const said = answer.includes("true") ? "true" : answer.includes("false") ? "false" : answer.includes("no field") ? "no field" : "no reply";
    const seen: Record<string, string[]> = {
      "Checking…, then the wall": ["hold", "wall"],
      "Checking…, then the app": ["hold", "app"],
      "the app, then the wall when the answer comes": ["app", "wall"],
      "the app at once, as today": ["app"],
    };
    assert.ok(seen[shows], `a launch-table cell this check knows: ${js(shows)}`);
    return { phone: kind, answer: said, shows: seen[shows], stored: stored.includes('"1"') ? "1" : "0" } as Row;
  });
}

// ---- The page-side stand-in ------------------------------------------------------------------------------------------

/**
 * `none`: every /api/ request fails at once (no signal). `stall`: every /api/ request waits until its abort. `nofield`:
 * GET /api/me answers 401 with no `accountRequired`, and GET /api/auth/config answers with no field (an older Worker).
 * `slow`: GET /api/me answers 401 `accountRequired: false` after 6 seconds unless cut; the rest go to the Worker.
 * `pass`: everything goes to the Worker. `window.__net` can be changed on the page to turn the signal back on.
 */
type Net = "pass" | "none" | "stall" | "nofield" | "slow";

const pageScript = (token: string, set: Record<string, string>, net: Net) => `(() => {
  try {
    if (sessionStorage.getItem("__seeded") !== ${js(token)}) {
      for (const [key, value] of Object.entries(${js(set)})) localStorage.setItem(key, value);
      sessionStorage.setItem("__seeded", ${js(token)});
    }
  } catch {}
  window.__net = ${js(net)};
  const real = window.fetch.bind(window);
  const calls = (window.__calls = []);
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const waitCut = (init, ms, make) => new Promise((done, fail) => {
    const timer = ms === Infinity ? 0 : setTimeout(() => done(make()), ms);
    init.signal?.addEventListener("abort", () => { clearTimeout(timer); fail(new DOMException("The operation was aborted.", "AbortError")); });
  });
  window.fetch = (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (!url.pathname.startsWith("/api/")) return real(input, init);
    const call = { path: url.pathname, method: init.method ?? "GET", at: Math.round(performance.now()), end: null };
    calls.push(call);
    const ended = (promise) => promise.then((reply) => { call.end = "answered " + reply.status; call.endAt = Math.round(performance.now()); return reply; }, (error) => { call.end = "failed"; call.endAt = Math.round(performance.now()); throw error; });
    const net = window.__net;
    if (net === "none") return ended(Promise.reject(new TypeError("Failed to fetch")));
    if (net === "stall") return ended(waitCut(init, Infinity, () => null));
    if (net === "nofield") {
      if (url.pathname === "/api/me") return ended(Promise.resolve(json(401, { error: "signed-out" })));
      if (url.pathname === "/api/auth/config") return ended(Promise.resolve(json(200, { google: false, password: true })));
      return ended(Promise.resolve(json(404, { error: "not-found" })));
    }
    if (net === "slow" && url.pathname === "/api/me") return ended(waitCut(init, 6000, () => json(401, { error: "signed-out", accountRequired: false })));
    return ended(real(input, init));
  };
  const seen = (window.__seen = []);
  const state = () => {
    const sheet = document.querySelector(${js(SIGN_IN)});
    const app = !!document.querySelector(".shell-header");
    if (app) return sheet ? (sheet.querySelector(".account-close") ? "app+sheet" : "app+locked") : "app";
    if (sheet) return sheet.querySelector(".account-close") ? "sheet" : "wall";
    if ((document.body?.textContent ?? "").includes("Checking…")) return "hold";
    return null;
  };
  const look = () => {
    const now = state();
    if (now && seen[seen.length - 1]?.s !== now) seen.push({ s: now, at: Math.round(performance.now()) });
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
})()`;

// ---- The setting in worker/wrangler.jsonc, and startApi's default (no browser) ---------------------------------------

type Wrangler = { vars?: Record<string, string>; env: Record<string, { vars: Record<string, string> }> };
const readWrangler = () => JSON.parse(readFileSync(join(root, "worker", "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "")) as Wrangler;
/** What is wrong with a config's ACCOUNT_REQUIRED lines (cook signin-wall-on, Terry's go Dec 18 2026), one line each. */
function configProblems(config: Wrangler): string[] {
  const problems: string[] = [];
  if (config.vars?.ACCOUNT_REQUIRED === "1") problems.push("the top-level config turns ACCOUNT_REQUIRED on");
  for (const env of ["test", "production"]) if (config.env?.[env]?.vars?.ACCOUNT_REQUIRED !== "1") problems.push(`the ${env} config does not declare ACCOUNT_REQUIRED "1"`);
  return problems;
}
const askConfig = async (base: string) => (await (await fetch(new URL("/api/auth/config", base))).json()) as { accountRequired?: boolean };

await check(NAMES.config, async () => {
  const config = readWrangler();
  same(configProblems(config), [], "worker/wrangler.jsonc ACCOUNT_REQUIRED problems");
  const wrong = structuredClone(config);
  wrong.env.production.vars.ACCOUNT_REQUIRED = "1";
  wrong.env.test.vars.ACCOUNT_REQUIRED = "";
  same(configProblems(wrong), ['the test config does not declare ACCOUNT_REQUIRED "1"'], "production 1 and test empty");
  const started = await startApi({ ...config.env.test.vars, APP_ORIGIN: "https://app.test", RP_ID: "app.test" });
  try {
    same((await askConfig(started.base)).accountRequired, true, "a Worker with the test block's vars, GET /api/auth/config accountRequired");
  } finally {
    await started.worker.dispose();
  }
});

await check(NAMES.defaults, async () => {
  for (const [extra, want] of [[undefined, true], [{ ACCOUNT_REQUIRED: "" }, false]] as const) {
    const started = await startApi(extra);
    try {
      same((await askConfig(started.base)).accountRequired, want, `startApi(${extra ? js(extra) : ""}) GET /api/auth/config accountRequired`);
    } finally {
      await started.worker.dispose();
    }
  }
});

// ---- Workers, sites and one band world on each Worker -----------------------------------------------------------------

let apiBase = "";
const site = await openSite(root, "check-signin-wall", () => apiBase).catch((error: Error) => {
  console.log(`FAIL the app or Chrome did not start: ${error.message.split("\n")[0]}`);
  process.exit(1);
});
const origin = site.origin.replace("127.0.0.1", "localhost");
const vars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
const off = await startApi({ ...vars, ACCOUNT_REQUIRED: "" });
const required = await startApi(vars);
const workers = { off: off.base, required: required.base };
type WorkerName = keyof typeof workers;

const app = await appPage(site, { newPhone: true });
await site.send("Network.enable");

let script: string | null = null;
let launches = 0;
type Launch = { worker?: WorkerName; net?: Net; fresh?: boolean; set?: Record<string, string>; route?: string; width?: number; url?: string; wait?: boolean };
/** One launch of the app. `fresh` clears the phone (storage and cookies) first; `set` writes keys once before the first load; `url` opens a link instead of a route. */
async function launch({ worker = "off", net = "pass", fresh = false, set = {}, route = "#/songs", width = 390, url, wait = true }: Launch) {
  apiBase = workers[worker];
  if (script) await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script });
  launches += 1;
  script = (await site.send("Page.addScriptToEvaluateOnNewDocument", { source: pageScript(`launch-${launches}`, set, net) })).identifier;
  await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 1024 });
  await site.send("Page.navigate", { url: "about:blank" });
  if (fresh) {
    // A brand-new phone has its own Face ID authenticator, as in check:join-links.
    await site.send("WebAuthn.disable");
    await site.send("WebAuthn.enable");
    await site.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
  }
  await site.send("Page.navigate", { url: url ?? `${origin}/${route}` });
  if (wait) await quiet();
}
/** Waits for the launch's GET /api/me to end (answered, failed or cut), then for the screen to settle. */
async function quiet(ms = 9000) {
  for (const end = Date.now() + ms; Date.now() < end; await settle(100)) {
    const done = await site
      .evaluate<boolean>(`!!window.__calls && document.readyState === "complete" && (window.__calls.filter((c) => c.path === "/api/me").length > 0 ? window.__calls.filter((c) => c.path === "/api/me").every((c) => c.end) : performance.now() > 1500)`)
      .catch(() => false);
    if (done) break;
  }
  await settle(700);
}
const seen = () => site.evaluate<{ s: string; at: number }[]>("window.__seen ?? []");
const shown = async () => (await seen()).map((each) => each.s);
const stored = (key = KEY) => site.evaluate<string | null>(`localStorage.getItem(${js(key)})`);
const calls = () => site.evaluate<{ path: string; method: string; at: number; end: string | null; endAt?: number }[]>("window.__calls ?? []");
const text = () => site.evaluate<string>("document.body.textContent ?? ''");
/** Brian's songs, the ones a new phone or account starts with. */
const STARTERS = ["Amazing Grace", "House of the Rising Sun", "Oh! Susanna"];
const listedTitles = () => site.evaluate<string[]>(`[...document.querySelectorAll(".song-list .song-title")].map((t) => t.textContent.trim()).sort()`);
const songCount = () => site.evaluate<number>(`(JSON.parse(localStorage.getItem(${js(LIBRARY)}) ?? "null")?.songs ?? []).length`);
const sheetQ = `document.querySelector(${js(SIGN_IN)})`;
const waitFor = async (expression: string, what: string, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
  const sheetText = await site.evaluate<string>(`${sheetQ}?.textContent ?? "no sheet"`).catch(() => "?");
  throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.href").catch(() => "?")} (seen ${js(await shown().catch(() => []))}; sheet: ${js(sheetText.slice(0, 200))}; errors: ${js(await app.errors().catch(() => []))})`);
};
/** The wall: the sign-in sheet with no ✕, no app behind it, no Sign out button and no signed-out words. */
async function walled(what: string) {
  const look = await site.evaluate<{ sheet: boolean; close: boolean; app: boolean; signOut: boolean; words: string }>(`(() => {
    const sheet = ${sheetQ};
    return { sheet: !!sheet, close: !!sheet?.querySelector(".account-close"), app: !!document.querySelector(".shell-header"),
      signOut: [...(sheet?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Sign out"), words: sheet?.textContent ?? "" };
  })()`);
  assert.ok(look.sheet, `${what}: the sign-in sheet is open`);
  assert.ok(!look.close, `${what}: the sheet has no ✕`);
  assert.ok(!look.app, `${what}: nothing of the app is on the page behind the sheet`);
  assert.ok(!look.signOut, `${what}: no Sign out button on the wall`);
  assert.ok(!SIGNED_OUT_WORDS.test(look.words), `${what}: no signed-out words (${js(look.words.match(SIGNED_OUT_WORDS)?.[0])})`);
}
const atStep = (step: string, ms = 15000) => waitFor(`${sheetQ}?.dataset.step === ${js(step)}`, `the ${step} screen`, ms);
const tap = async (label: string, scope = sheetQ) => {
  const tapped = await site.evaluate<boolean>(`(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(label)} && !b.disabled); el?.click(); return !!el; })()`);
  assert.ok(tapped, `a ${label} button to tap`);
  await settle();
};
/** Create account, filled in and sent with Face ID, from the wall's start screen. */
async function createFromWall(name: string) {
  await atStep("start");
  await tap("New here? Create an account");
  await app.type("Your name (what bandmates see)", name);
  await tap("Sign in with Face ID or fingerprint");
}
/** Create an account with Face ID from the wall's start screen; the sheet closes itself, or Not now and the invite close it. */
async function signUpFromWall(name: string) {
  await createFromWall(name);
  await waitFor(`(() => { const step = ${sheetQ}?.dataset.step; return step === undefined || step === "nudge" || step === "account"; })()`, "the end of Create account");
  if ((await site.evaluate<string | null>(`${sheetQ}?.dataset.step ?? null`)) === "nudge") await tap("Not now");
  await waitFor(`!${sheetQ} || !!${sheetQ}.querySelector(".account-close")`, "the sheet closed or closable after sign-up");
  if (await site.evaluate<boolean>(`!!${sheetQ}`)) await tap("✕", `${sheetQ}?.querySelector(".account-top")`);
  await waitFor(`!!document.querySelector(".shell-header") && !${sheetQ}`, "the app after sign-up");
}

/** One player on each Worker with a band, a friend link and tonight's gig with guest passes. */
async function worldOn(base: string) {
  const terry = await passwordPlayer(base, origin, "Terry Bass", `terry${randomBytes(3).toString("hex")}`);
  const bandId = ok(await terry.call("/api/bands/create", { name: "The Low Tides" }), "Terry makes The Low Tides").bandId as string;
  const share = async (title: string, index: number) => ok(await terry.call("/api/bands/library/share-song", { bandId, song: chart(index, title), choice: "public", localId: null }), `Terry shares ${title}`).songId as string;
  const songIds = [await share("Elks Opener", 0), await share("Elks Closer", 1)];
  const setlistId = ok(await terry.call("/api/bands/library/share-setlist", { bandId, name: "Friday set", songIds, tags: [], choice: "public", localId: null }), "Terry shares Friday set").setlistId as string;
  const gigId = ok(await terry.call("/api/bands/gig/plan", { bandId, setlistId, name: "Friday at the Elks", date: today(), lineup: [terry.userId], leader: terry.userId }), "Terry plans Friday at the Elks").gig.gigId as string;
  const linkOf = async (request: object) => ok(await terry.call("/api/codes", request), `a code for ${js(request)}`) as { code: string; link: string };
  const pass = async (name: string) =>
    ok(await terry.call("/api/bands/guests/create", { bandId, gigId, passId: `pass_${randomBytes(16).toString("base64url")}`, name, canSeeChat: false, canSeeSetlists: false }), `a pass for ${name}`) as { link: string };
  const members = async () => (ok(await terry.call("/api/bands/open", { bandId }), "the band").members as { name: string }[]).map((m) => m.name);
  const friends = async () => (ok(await terry.call("/api/friends"), "Terry's friends").friends as { name: string }[]).map((f) => f.name);
  return { terry, bandId, gigId, linkOf, pass, members, friends };
}

/** The library a phone in use holds: an existing player's 15 songs and 2 setlists. */
let usedLibrary = "";
new Function("localStorage", await existingPhoneScript())({ setItem: (_key: string, text: string) => (usedLibrary = text) });

let world: Awaited<ReturnType<typeof worldOn>>;
let worldOff: Awaited<ReturnType<typeof worldOn>>;

try {
  world = await worldOn(required.base);
  worldOff = await worldOn(off.base);
  const LIB = usedLibrary;
  const builtInCount = (JSON.parse(LIB).songs as unknown[]).length;

  await check(NAMES.newPhone, async () => {
    for (const [width, input] of [[360, "touch"], [1280, "mouse"]] as const) {
      await site.send("Emulation.setTouchEmulationEnabled", { enabled: input === "touch" });
      await launch({ worker: "required", fresh: true, width });
      same(await shown(), ["hold", "wall"], `${width} px: what the launch showed`);
      await walled(`${width} px`);
      same(await stored(), "1", `${width} px: the stored answer`);
      await atStep("start");
      await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await settle(300);
      await walled(`${width} px, after Escape`);
      const corner = await site.evaluate<string>(`document.elementFromPoint(4, 4)?.className ?? ""`);
      assert.ok(corner.includes("account-backdrop"), `${width} px: the backdrop is at the corner (${corner})`);
      if (input === "touch") {
        await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 4, y: 4 }] });
        await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 4, y: 4, button: "left", clickCount: 1 });
        await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 4, y: 4, button: "left", clickCount: 1 });
      }
      await settle(300);
      await walled(`${width} px, after a backdrop ${input === "touch" ? "tap" : "click"}`);
      const reached: string[] = [];
      for (let i = 0; i < 25; i += 1) {
        await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
        await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
        reached.push(await site.evaluate<string>(`(() => { const el = document.activeElement; if (!el || el === document.body) return "body"; return el.closest(${js(SIGN_IN)}) ? "sheet" : (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30); })()`));
      }
      same([...new Set(reached.filter((place) => place !== "sheet" && place !== "body"))], [], `${width} px: what Tab reached outside the sheet`);
      same(await site.evaluate<number>(`document.querySelectorAll("[role=tab], .song-list, .tabs, #sheet-scroll, .nav-menu, .nav-menu-btn, .nav-menu-panel, [data-nav]").length`), 0, `${width} px: tabs, the ☰ menu and My Songs on the page`);
    }
    await site.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  });

  await check(NAMES.noSignal, async () => {
    await launch({ worker: "required", fresh: true, net: "none" });
    same(await shown(), ["hold", "wall"], "what the launch showed");
    await walled("no signal");
    await waitFor(`(${sheetQ}?.textContent ?? "").includes(${js(OFFLINE_WORDS)})`, "the can't-reach words");
    assert.ok(await site.evaluate<boolean>(`[...${sheetQ}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Try again")`), "a Try again button");
    same(await stored(), "1", "the stored answer");
    await site.evaluate(`window.__net = "pass"`);
    await tap("Try again");
    await waitFor(`!(${sheetQ}?.textContent ?? "").includes(${js(OFFLINE_WORDS)})`, "the can't-reach words gone after Try again");
    await walled("after Try again with the signal back");
    same(await stored(), "1", "after Try again: the stored answer");
    await signUpFromWall("Nova Reyes");
    assert.ok((await stored(MARK)) !== null, "signed in: the account mark");
  });

  await check(NAMES.offlineAfter, async () => {
    if ((await stored(MARK).catch(() => null)) === null) throw new Error("needs the account from the no signal case");
    await launch({ worker: "required", net: "none" });
    same(await shown(), ["app"], "a relaunch with no signal");
    // Rule flip (starter-songs-swap): an account made on a new phone has exactly the three starter songs.
    await waitFor(`document.querySelectorAll(".song-list .song-title").length > 0`, "the song list with no signal");
    same(await listedTitles(), STARTERS, "the songs on the phone");
  });

  await check(NAMES.signOut, async () => {
    await launch({ worker: "required", fresh: true });
    await signUpFromWall("Rory Vance");
    await app.openMenu();
    await app.pick("Account");
    await atStep("account");
    await tap("Sign out");
    await atStep("start");
    await walled("after Sign out");
    same(await stored(), "1", "after Sign out: the stored answer");
    same(await stored(MARK), null, "after Sign out: the mark");
    await tap("Sign in with Face ID or fingerprint");
    // The sheet opened from Settings stays open on the account screen, as after any sign-in from it.
    await waitFor(`!!document.querySelector(".shell-header") && (!${sheetQ} || ${sheetQ}.dataset.step === "account")`, "the app after Sign in again");
    if (await site.evaluate<boolean>(`!!${sheetQ}`)) await tap("✕", `${sheetQ}?.querySelector(".account-top")`);
    // The same phone as one signed in before this build: its mark, its library, no stored answer.
    await site.evaluate(`localStorage.removeItem(${js(KEY)})`);
    await launch({ worker: "required" });
    same(await shown(), ["app"], "a phone signed in before this build, at its first launch here");
    same(await stored(), "0", "a phone signed in before this build: the answer its first launch wrote");
    await app.openMenu();
    await app.pick("Account");
    await atStep("account");
    await tap("Sign out");
    await atStep("start");
    await walled("a phone signed in before this build, after Sign out");
    same(await stored(), "1", "a phone signed in before this build, after Sign out: the stored answer");
  });

  await check(NAMES.linkKept, async () => {
    const band = await world.linkOf({ kind: "band", bandId: world.bandId });
    await launch({ worker: "required", fresh: true, url: band.link });
    await waitFor(`(${sheetQ}?.textContent ?? "").includes("Sign in to join the band.")`, "the band invite line on the wall");
    await walled("a band link");
    await signUpFromWall("Band Joiner");
    await waitFor(`(document.querySelector(".band-page .bands-notice")?.textContent ?? "") === "You joined The Low Tides."`, "You joined The Low Tides.");
    same((await world.members()).filter((name) => name === "Band Joiner").length, 1, "Band Joiner's rows in the band");
    await launch({ worker: "required" });
    same((await world.members()).filter((name) => name === "Band Joiner").length, 1, "after a relaunch, Band Joiner's rows in the band");

    const friend = await world.linkOf({ kind: "friend-link" });
    await launch({ worker: "required", fresh: true, url: friend.link });
    await waitFor(`(${sheetQ}?.textContent ?? "").includes("Sign in to add your friend.")`, "the friend invite line on the wall");
    await walled("a friend link");
    await signUpFromWall("Fern Friend");
    await waitFor(`!${sheetQ}`, "the friend link's action");
    for (const end = Date.now() + 10000; Date.now() < end && !(await world.friends()).includes("Fern Friend"); await settle(250));
    same((await world.friends()).filter((name) => name === "Fern Friend").length, 1, "Fern Friend in Terry's friends");
  });

  /** Every sign-in step and every account-screen button the phone showed from now on, as a watcher in the page saw them. */
  const watchSheet = () =>
    site.evaluate(`(() => {
      const steps = (window.__steps = []);
      const look = () => { const step = ${sheetQ}?.dataset.step ?? "no sheet"; if (steps[steps.length - 1] !== step) steps.push(step); };
      look();
      new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true });
    })()`);
  const sheetSteps = () => site.evaluate<string[]>("window.__steps");

  await check(NAMES.notNowCloses, async () => {
    for (const width of [390, 768]) {
      await launch({ worker: "required", fresh: true, width });
      await createFromWall("Nora Quinn");
      await atStep("nudge");
      if (SHOTS) await app.shot(join(SHOTS, `not-now-before-${width}.png`));
      await watchSheet();
      await tap("Not now");
      await waitFor(`!!document.querySelector(".shell-header") && document.querySelectorAll(".song-list .song-title").length > 0`, `${width} px: My Songs`);
      await settle(600);
      same(await sheetSteps(), ["nudge", "no sheet"], `${width} px: what the sheet showed from the tap on`);
      same(await site.evaluate<number>(`document.querySelectorAll(".account-sheet, .account-backdrop").length`), 0, `${width} px: sheets on the page after Not now`);
      const words = await site.evaluate<string>("document.body.innerText");
      for (const risky of ["Sign out", "Delete account"]) assert.ok(!words.includes(risky), `${width} px: no ${risky} on screen after Not now`);
      same(await listedTitles(), STARTERS, `${width} px: the songs My Songs shows`);
      same(await site.evaluate<string>(`document.querySelector(".shell-header [aria-label=Settings]")?.textContent.trim() ?? ""`), "N", `${width} px: the account's initial in the header`);
      if (SHOTS) await app.shot(join(SHOTS, `not-now-after-${width}.png`));
      // Unchanged: a relaunch does not bring the step back, and the account screen still offers the password.
      await launch({ worker: "required", width });
      same(await shown(), ["app"], `${width} px: a relaunch after Not now`);
      await app.openMenu();
      await app.pick("Account");
      await atStep("account");
      assert.ok(await site.evaluate<boolean>(`[...${sheetQ}.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ Add a password")`), `${width} px: + Add a password on the account screen`);
    }
  });

  await check(NAMES.addPassword, async () => {
    await launch({ worker: "required", fresh: true });
    await createFromWall("Pia Lock");
    await atStep("nudge");
    await tap("Add a password");
    await atStep("set-password");
    assert.ok(await site.evaluate<boolean>(`!!${sheetQ}.querySelector("input[type=password]")`), "a password box to fill in");
    same(await site.evaluate<number>(`window.__calls.filter((c) => c.path === "/api/auth/passkey/create/finish" && c.end === "answered 200").length`), 1, "accounts made");
  });

  await check(NAMES.notNowInvite, async () => {
    const band = await world.linkOf({ kind: "band", bandId: world.bandId });
    await launch({ worker: "required", fresh: true, url: band.link, width: 768 });
    await createFromWall("Ida Invite");
    await atStep("nudge");
    await watchSheet();
    await tap("Not now");
    await waitFor(`(document.querySelector(".band-page .bands-notice")?.textContent ?? "") === "You joined The Low Tides."`, "You joined The Low Tides.");
    await settle(600);
    same(await sheetSteps(), ["nudge", "no sheet"], "what the sheet showed from the tap on");
    same((await world.members()).filter((name) => name === "Ida Invite").length, 1, "Ida Invite's rows in the band");
  });

  // PR #379, check:google: Not now closes the sheet, so Account opens a new one, which must not wait for GET /api/auth/config to offer a password.
  await check(NAMES.notNowAccount, async () => {
    await launch({ worker: "required", fresh: true });
    await createFromWall("Wes Waiting");
    await atStep("nudge");
    await tap("Not now");
    await waitFor(`!!document.querySelector(".shell-header") && !${sheetQ}`, "the app after Not now");
    await site.evaluate(`(window.__net = "stall", 0)`);
    await app.openMenu();
    await app.pick("Account");
    await atStep("account");
    await waitFor(`window.__calls.some((c) => c.path === "/api/auth/config" && c.end === null)`, "the new sheet's own config request, still waiting");
    assert.ok(await site.evaluate<boolean>(`[...${sheetQ}.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ Add a password" && !b.disabled)`), "+ Add a password before the config reply");
  });

  await check(NAMES.guestInvite, async () => {
    const pass = await world.pass("Gus Guest");
    await launch({ worker: "required", fresh: true, url: pass.link });
    await waitFor(`(document.querySelector(".guest-pass-sheet")?.textContent ?? "").includes("Join Friday at the Elks as a guest")`, "the pass sheet");
    await settle(1500);
    assert.ok(!(await shown()).includes("wall"), `never the wall (${js(await shown())})`);
    await site.evaluate(`[...document.querySelector(".guest-pass-sheet").querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("Join as a guest")).click()`);
    await waitFor(`location.hash.startsWith("#/gig/")`, "the gig after Join");
    await settle(1000);
    assert.ok(!(await shown()).includes("wall"), `after Join, never the wall (${js(await shown())})`);
  });

  await check(NAMES.guestPass, async () => {
    if ((await stored(GUEST).catch(() => null)) === null) throw new Error("needs the pass from the guest invite case");
    for (const route of ["#/songs", "#/bands"]) {
      await launch({ worker: "required", route });
      await settle(1000);
      assert.ok(!(await shown()).includes("wall") && !(await shown()).includes("hold"), `${route}: never held or walled (${js(await shown())})`);
      await waitFor(`!!document.querySelector(".guest-home")`, `${route}: the guest home`);
    }
    await launch({ worker: "required", net: "none" });
    await settle(1000);
    assert.ok(!(await shown()).includes("wall"), `no signal: never walled (${js(await shown())})`);
    await waitFor(`!!document.querySelector(".guest-home")`, "no signal: the guest home");
  });

  await check(NAMES.cleared, async () => {
    await launch({ worker: "required", fresh: true });
    await signUpFromWall("Iris Purge");
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "local_storage,indexeddb" });
    await launch({ worker: "required" });
    await waitFor(`localStorage.getItem(${js(MARK)}) !== null`, "the account found again");
    await waitFor(`!!document.querySelector(".shell-header") && !${sheetQ}`, "the app, signed in");
    assert.ok(!(await shown()).includes("wall"), `never walled (${js(await shown())})`);
  });

  await check(NAMES.off, async () => {
    const pages = async () => {
      const out: Record<string, string> = {};
      for (const route of ["#/songs", "#/bands", "#/messages"]) {
        await site.evaluate(`location.hash = ${js(route)}`);
        await settle(1500);
        out[route] = await site.evaluate<string>(`document.querySelector(".app")?.innerText ?? ""`);
      }
      return out;
    };
    // Today's app: the base build of this branch, as an existing player's phone with the off Worker.
    // Rule flip (starter-songs-swap): a new phone lists the three starter songs, so only an existing phone reads as the base does on
    // every page. A new phone's Songs page is read by its titles, and its other two pages are still compared with the base's.
    const base = execFileSync("git", ["merge-base", "HEAD", "origin/mls-int-20261113"], { cwd: root, encoding: "utf8" }).trim();
    const baseRoot = mkdtempSync(join(tmpdir(), "signin-wall-base-"));
    execFileSync("sh", ["-c", `git archive ${base} | tar -x -C ${js(baseRoot)}`], { cwd: root });
    symlinkSync(join(root, "node_modules"), join(baseRoot, "node_modules"), "junction");
    let baseApi = workers.off;
    // The base's build reads its data files from the folder it runs in.
    process.chdir(baseRoot);
    const baseSite: Site = await openSite(baseRoot, "check-signin-wall-base", () => baseApi).finally(() => process.chdir(root));
    let today: Record<string, string>;
    try {
      const baseOrigin = baseSite.origin.replace("127.0.0.1", "localhost");
      // New-document scripts (openSite's Hold tip seed) run only while the Page domain is on, as appPage turns it on.
      await baseSite.send("Page.enable");
      await baseSite.send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem(${js(LIBRARY)}, ${js(LIB)}); } catch {}` });
      await baseSite.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await baseSite.send("Page.navigate", { url: `${baseOrigin}/#/songs` });
      await settle(3000);
      today = {};
      for (const route of ["#/songs", "#/bands", "#/messages"]) {
        await baseSite.evaluate(`location.hash = ${js(route)}`);
        await settle(1500);
        today[route] = await baseSite.evaluate<string>(`document.querySelector(".app")?.innerText ?? ""`);
      }
      baseApi = "";
    } finally {
      await baseSite.close();
    }
    for (const [what, opts] of [
      ["an existing phone at 0", { worker: "off", fresh: true, set: { [KEY]: "0", [LIBRARY]: LIB } }],
      ["an existing phone the Worker answers false", { worker: "off", fresh: true, set: { [LIBRARY]: LIB } }],
      ["a new phone at 0", { worker: "off", fresh: true, set: { [KEY]: "0" } }],
      ["a new phone the Worker answers false", { worker: "off", fresh: true }],
    ] as const) {
      await launch(opts as Launch);
      const now = await pages();
      const isNew = what.startsWith("a new phone");
      await site.evaluate(`location.hash = "#/songs"`);
      await settle(1500);
      const listed = await listedTitles();
      if (isNew) same(listed, STARTERS, `${what}: the songs it lists`);
      else same(listed.length, 15, `${what}: how many songs it lists`);
      for (const route of Object.keys(today)) {
        if (isNew && route === "#/songs") continue;
        // nav-hamburger changed the header on purpose: the base's tab row (My Songs, Setlists, Bands) is gone and its title
        // "Groovist" (or "Messages") now reads "Groovist – <section>". A changed title must still name what the base's did;
        // everything else must read as the base does.
        const tabRow = (lines: string[]) => {
          const at = lines.findIndex((line, i) => line === "My Songs" && lines[i + 1] === "Setlists" && lines[i + 2] === "Bands");
          return at === -1 ? lines : [...lines.slice(0, at), ...lines.slice(at + 3)];
        };
        const want = tabRow(today[route].split("\n"));
        const titled = (line: string, base: string | undefined) =>
          line.startsWith(`${APP_NAME} – `) && (base === APP_NAME || base === line.slice(`${APP_NAME} – `.length));
        const got = now[route].split("\n").map((line, i) => (titled(line, want[i]) ? want[i] : line));
        const at = want.findIndex((line, i) => line !== got[i]);
        assert.ok(at === -1 && want.length === got.length, `${what}, ${route}: the page text differs from the base build at line ${at}: got ${js(got.slice(Math.max(0, at - 1), at + 2))}, want ${js(want.slice(Math.max(0, at - 1), at + 2))}`);
      }
      same(await stored(), "0", `${what}: the stored answer`);
    }
  });

  await check(NAMES.inUseOff, async () => {
    for (const [what, net] of [["no signal", "none"], ["a reply slower than 5 seconds", "slow"], ["a reply with no field", "nofield"]] as const) {
      await launch({ worker: "off", fresh: true, set: { [LIBRARY]: LIB }, net });
      if (net === "slow") await settle(2000);
      same(await shown(), ["app"], `${what}: what the launch showed`);
      same(await stored(), "0", `${what}: the stored answer`);
      same(await songCount(), builtInCount, `${what}: songs on the phone`);
      if (net === "none") {
        await launch({ worker: "off", net: "none" });
        same(await shown(), ["app"], `${what}, relaunch: what it showed`);
        same(await songCount(), builtInCount, `${what}, relaunch: songs on the phone`);
        same(await site.evaluate<number>(`document.querySelectorAll(".song-list li, .song-row").length > 0 ? 1 : 0`), 1, `${what}, relaunch: songs listed`);
      }
    }
    // An older library key counts as in use too.
    await launch({ worker: "off", fresh: true, set: { [OLD_LIBRARY]: LIB }, net: "none" });
    same(await shown(), ["app"], "the older library key, no signal: what the launch showed");
    same(await stored(), "0", "the older library key: the stored answer");
  });

  await check(NAMES.inUseRequired, async () => {
    await launch({ worker: "required", fresh: true, set: { [LIBRARY]: LIB } });
    same(await shown(), ["app", "wall"], "what the launch showed");
    await walled("in use, after the 401");
    same(await stored(), "1", "the stored answer");
    const count = await songCount();
    await signUpFromWall("Una Used");
    same(await songCount(), count, "songs on the phone after sign-up");
  });

  await check(NAMES.noAnswer, async () => {
    for (const net of ["none", "nofield"] as const) {
      await launch({ worker: "off", fresh: true, net });
      same(await shown(), ["hold", "wall"], `${net}: what the launch showed`);
      await walled(net);
      same(await stored(), "1", `${net}: the stored answer`);
      if (net === "none") await waitFor(`(${sheetQ}?.textContent ?? "").includes(${js(OFFLINE_WORDS)}) && [...${sheetQ}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Try again")`, "the can't-reach words and Try again");
      else assert.ok(!(await text()).includes(OFFLINE_WORDS), "a reply with no field: no can't-reach words");
    }
    // Try again in the sheet, with the off Worker reachable: the app opens and stores 0.
    await launch({ worker: "off", fresh: true, net: "none" });
    await waitFor(`[...(${sheetQ}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Try again")`, "Try again");
    await site.evaluate(`window.__net = "pass"`);
    await tap("Try again");
    await waitFor(`!!document.querySelector(".shell-header") && !${sheetQ}`, "the app after Try again");
    same(await stored(), "0", "after Try again: the stored answer");
    // The next launch's answer: the app opens and stores 0.
    await launch({ worker: "off", fresh: true, net: "nofield" });
    same(await stored(), "1", "a reply with no field: the stored answer");
    await launch({ worker: "off" });
    same(await shown(), ["hold", "app"], "the next launch, answered false");
    same(await stored(), "0", "the next launch: the stored answer");
  });

  await check(NAMES.secondLaunch, async () => {
    const holdSite = await openSite(root, "check-signin-wall-tip", () => workers.off, [], { showHoldTip: true });
    try {
      await appPage(holdSite, { newPhone: true });
      const band = await world.linkOf({ kind: "band", bandId: world.bandId });
      await holdSite.send("Page.addScriptToEvaluateOnNewDocument", { source: pageScript("second", {}, "none") });
      const look = () => holdSite.evaluate<{ shown: string[]; key: string | null; library: boolean; invite: boolean }>(`({ shown: window.__seen.map((e) => e.s), key: localStorage.getItem(${js(KEY)}), library: localStorage.getItem(${js(LIBRARY)}) !== null, invite: localStorage.getItem("leadSheetsPendingInvite") !== null })`);
      // Launch 1: the link's /c/ page, with no reply to the app's requests.
      const holdOrigin = holdSite.origin.replace("127.0.0.1", "localhost");
      // Where the Worker's /c/ landing sends a live band code (worker/codes.ts codeLanding).
      await holdSite.send("Page.navigate", { url: `${holdOrigin}/?open=bands&code=${band.code}` });
      await settle(4000);
      const first = await look();
      same(first.shown, ["hold", "wall"], "launch 1: what it showed");
      same(first.key, "1", "launch 1: the stored answer");
      // Launch 2: the phone now holds the library and the kept link.
      await holdSite.send("Page.navigate", { url: `${holdOrigin}/#/songs` });
      await settle(4000);
      const second = await look();
      same([second.library, second.invite], [true, true], "launch 2: the library and the kept link are on the phone");
      same(second.shown, ["hold", "wall"], "launch 2: what it showed");
      same(second.key, "1", "launch 2: the stored answer");
      const words = await holdSite.evaluate<string>(`document.querySelector(${js(SIGN_IN)})?.textContent ?? ""`);
      assert.ok(words.includes("Sign in to join the band."), "launch 2: the wall still carries the kept link's line");
    } finally {
      await holdSite.close();
    }
  });

  await check(NAMES.table, async () => {
    const rows = launchTable();
    same(rows.length, 16, "rows in the launch table");
    const failures: string[] = [];
    for (const row of rows) {
      const set: Record<string, string> = row.phone === "empty" ? {} : row.phone === "in use" ? { [LIBRARY]: LIB } : { [LIBRARY]: LIB, [KEY]: row.phone };
      const worker: WorkerName = row.answer === "true" ? "required" : "off";
      const net: Net = row.answer === "no field" ? "nofield" : row.answer === "no reply" ? "none" : "pass";
      await launch({ worker, fresh: true, set, net });
      const got = { shows: await shown(), stored: await stored() };
      if (js(got) !== js({ shows: row.shows, stored: row.stored })) failures.push(`${row.phone} / ${row.answer}: got ${js(got)}, want ${js({ shows: row.shows, stored: row.stored })}`);
    }
    same(failures, [], "launch-table rows that differ");
  });

  await check(NAMES.flip, async () => {
    // In use with no account while the setting is off.
    await launch({ worker: "off", fresh: true, set: { [LIBRARY]: LIB } });
    same(await shown(), ["app"], "setting off: the app");
    const count = await songCount();
    // The setting turns on: the next answer walls the phone.
    await launch({ worker: "required" });
    same(await shown(), ["app", "wall"], "setting on, the next launch: the app, then the wall");
    same(await stored(), "1", "setting on: the stored answer");
    await signUpFromWall("Flip Player");
    same(await songCount(), count, "songs on the phone after sign-up");
  });

  await check(NAMES.ended, async () => {
    await launch({ worker: "required", fresh: true, set: { [LIBRARY]: LIB, [MARK]: "u-gone", [ENDED]: "1", [KEY]: "1" } });
    await atStep("start");
    const look = await site.evaluate<{ app: boolean; close: boolean; signOut: boolean }>(`(() => { const sheet = ${sheetQ}; return { app: !!document.querySelector(".shell-header"), close: !!sheet.querySelector(".account-close"), signOut: [...sheet.querySelectorAll("button")].some((b) => b.textContent.trim() === "Sign out") }; })()`);
    same(look, { app: true, close: false, signOut: true }, "the session-ended sheet: the app behind it, no ✕, its Sign out");
    // The signal drops: the sheet closes and the app shows from the phone, as session-end-keep-data left it.
    await site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      await waitFor(`!${sheetQ} && !!document.querySelector(".shell-header")`, "the app from the phone with no signal");
      same(await shown(), ["app+locked", "app"], "session ended, then no signal: what the phone showed");
    } finally {
      await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    }
  });

  await check(NAMES.oneRequest, async () => {
    for (const worker of ["off", "required"] as const) {
      await launch({ worker, fresh: true });
      await settle(1500);
      const before = (await calls()).filter((call) => !call.path.startsWith("/api/backup"));
      const atLaunch = before.filter((call) => call.at < 6000).map((call) => `${call.method} ${call.path}`);
      if (worker === "off") same(atLaunch, ["GET /api/me"], `${worker}: the launch's /api/ requests`);
      else {
        same(atLaunch.filter((call) => call === "GET /api/me").length >= 1 && atLaunch[0], "GET /api/me", `${worker}: the launch's first request`);
        same(atLaunch.slice(1).every((call) => call === "GET /api/me" || call === "GET /api/auth/config"), true, `${worker}: after the probe, only the open sheet's own requests (${js(atLaunch)})`);
        const sheetAt = (await seen()).find((each) => each.s === "wall")?.at ?? Infinity;
        same(before.filter((call) => call.path === "/api/auth/config" && call.at < sheetAt).length, 0, `${worker}: GET /api/auth/config before the sheet opened`);
      }
    }
  });

  await check(NAMES.timing, async () => {
    await launch({ worker: "off", fresh: true, net: "stall", wait: false });
    await settle(6500);
    const log = await seen();
    same(log.map((each) => each.s), ["hold", "wall"], "no answer: what the launch showed");
    const probe = (await calls()).find((call) => call.path === "/api/me");
    assert.ok(probe, "the launch probe went out");
    const holdFor = log[1].at - probe.at;
    assert.ok(holdFor >= 4900 && holdFor <= 5250, `no answer: the hold ends 5 s after the probe, by 5 s + 250 ms (${holdFor} ms)`);
    for (const [what, set] of [["a phone at 0", { [KEY]: "0", [LIBRARY]: LIB }], ["a phone that held a library", { [LIBRARY]: LIB }]] as const) {
      await launch({ worker: "off", fresh: true, set, net: "stall", wait: false });
      await settle(6000);
      same(await shown(), ["app"], `${what}, no answer: never held, from the first paint`);
    }
  });

  await check(NAMES.variants, async () => {
    const routes = ["#/songs", "#/bands", `#/band/${world.bandId}`, "#/messages", "#/no-such-page", "?google=google-cancelled#/songs", "#/songs/"];
    for (const route of routes) {
      await launch({ worker: "required", fresh: true, route });
      await waitFor(`!!${sheetQ}`, `${route}: the sheet`);
      await settle(500);
      same((await shown()).filter((s) => s !== "hold"), ["wall"], `${route}: what the launch showed after the hold`);
      await walled(route);
      if (route.startsWith("?google=")) await waitFor(`(${sheetQ}?.textContent ?? "").includes("Google sign-in was cancelled.")`, "the Google return's words on the wall");
    }
  });

  await check(NAMES.songChrome, async () => {
    await launch({ worker: "required", fresh: true, route: "#/song/10", set: { [LIBRARY]: LIB, [KEY]: "1" } });
    await walled("#/song/10");
    await signUpFromWall("Sol Chrome");
    await waitFor(`!!document.querySelector(".sheet .sheet-name") && !!document.querySelector(".song-chrome")`, "the song sheet after sign-up");
    // The room settles after the first layout of the open chrome; without it, it stays 0 for good (fix round 1).
    for (const end = Date.now() + 5000; Date.now() < end; await settle(100)) if ((await site.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector(".song-chrome")).marginBottom) || 0`)) > 0) break;
    await settle(300);
    const look = await site.evaluate<{ off: boolean; folded: string | null; room: number; spacer: number; hit: string; covered: boolean }>(`(() => {
      const slot = document.querySelector(".song-chrome");
      const name = document.querySelector(".sheet .sheet-name");
      const box = name.getBoundingClientRect();
      const at = document.elementFromPoint(box.left + Math.min(8, box.width / 2), box.top + box.height / 2);
      return { off: slot.classList.contains("is-off"), folded: slot.querySelector(".song-chrome-bar")?.dataset.folded ?? null,
        room: parseFloat(getComputedStyle(slot).marginBottom) || 0, spacer: document.querySelector(".song-chrome-room")?.getBoundingClientRect().height ?? 0,
        hit: at ? at.className + "" : "nothing", covered: !at || !!at.closest(".song-chrome-bar, .key-readout, .shell-header") || !at.closest(".sheet") };
    })()`);
    assert.ok(!look.off, "the song chrome is on for the song page");
    assert.ok(look.room > 0, `room under the song chrome's slot (${js(look)})`);
    assert.ok(!look.covered, `the sheet's title is not covered (hit ${js(look.hit)})`);
  });

  await check(NAMES.screens, async () => {
    const problems: string[] = [];
    for (const width of [360, 390, 768, 1024, 1280]) {
      await launch({ worker: "required", fresh: true, width });
      await atStep("start");
      for (const theme of ["day", "stage"]) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
        await settle(150);
        if (SHOTS) writeFileSync(join(SHOTS, `wall-${width}-${theme}.png`), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
        const look = await site.evaluate<{ page: number; small: string[]; wrapped: string[]; gradient: boolean; bg: string; fg: string }>(`(() => {
          const sheet = ${sheetQ};
          const controls = [...sheet.querySelectorAll("button, a, input")];
          const small = controls.filter((el) => { const r = el.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map((el) => el.textContent.trim() || el.tagName);
          const lines = (el) => { const range = document.createRange(); range.selectNodeContents(el); return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size; };
          const wrapped = [...sheet.querySelectorAll("button")].filter((el) => lines(el) > 1).map((el) => el.textContent.trim());
          const style = getComputedStyle(sheet);
          return { page: document.documentElement.scrollWidth, small, wrapped, gradient: /gradient/.test(style.backgroundImage) || style.backdropFilter !== "none" && style.backdropFilter !== "", bg: style.backgroundColor, fg: style.color };
        })()`);
        if (look.page > width) problems.push(`${width} ${theme}: sideways scroll ${look.page}`);
        if (look.small.length) problems.push(`${width} ${theme}: under 44 px: ${js(look.small)}`);
        if (width === 360 && look.wrapped.length) problems.push(`${width} ${theme}: buttons on two lines: ${js(look.wrapped)}`);
        if (look.gradient) problems.push(`${width} ${theme}: a gradient or glassy panel`);
        if (look.bg === look.fg) problems.push(`${width} ${theme}: text the color of its panel`);
      }
    }
    same(problems, [], "sign-in screen layout problems");
  });
} finally {
  await site.close();
  await off.worker.dispose();
  await required.worker.dispose();
}

console.log(`\n${ran - failed} of ${ran} cases ok${failed ? `, ${failed} FAIL` : ""}`);
process.exit(failed ? 1 : 0);
