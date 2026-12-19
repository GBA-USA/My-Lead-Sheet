import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as handles from "../src/handle.ts";
import { newSalt, passwordKey } from "../src/password.ts";
import { Phone, startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle, WIDTH } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * Sign out asks first when the account has no way back in, the next person on the phone sees a blank @name, and
 * reserved @names (admin, root, support and the like) cannot be registered. Signs phones in, so run it under
 * `flock /tmp/mls-auth-checks.lock`. Set SHOTS to a folder to save the ask screen at each width in light and dark.
 *
 * - one tap: a password account signs out, and signs out everywhere, with one tap, no ask
 * - no way back asks: a Preview account (no way to sign back in) asks before Sign out and Sign out everywhere; Keep keeps it
 * - no way back asks: answered with the server unreachable, the ask stays and keeps the account; one tap after reconnect signs out
 * - no way back asks: a tap on Sign out before the sheet's slow opening /api/me reply keeps the ask up when the reply lands
 * - no way back asks: a slow opening /api/me that comes back signed out moves the ask to Sign in, not a stuck Account
 * - no way back asks: the ask fits at 360, 390, 768, 1024 and 1280 px, light and dark
 * - prefill: after sign-out the @name box (and the name box) is empty for the next person
 * - prefill: after Delete account the name and @name boxes are empty for the next person
 * - prefill: a signed-out refusal (a second phone ended the session) empties the @name box for the next person
 * - reserved: in the app the name Admin suggests admin2, and a typed @admin is refused in plain words
 * - reserved: raw register requests for admin and its case and @ variants are refused, with and without headers
 * - reserved: an ordinary name still registers; the route checks the @name's type and length
 * - reserved: Face ID sign-up named Admin or Root gets the next free @name, never the reserved one
 * - reserved: a seeded 500-name loop over handleFromName and the reserved check
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const js = JSON.stringify;
const HANDLE = /^[a-z0-9]{3,20}$/;
const PASSWORD = "violet tram 42 lantern";
const MUST_RESERVE = ["admin", "root", "support"];
const SHEET = `document.querySelector(".account-sheet")`;
const WIDTHS = [360, 390, 768, 1024, 1280];

type Account = { userId: string; handle: string; ways: unknown[] };

// The reserved check is new, so it is looked up by name: before it exists, the cases that need it fail by name instead of the import failing.
const reservedHandle = (handles as Record<string, unknown>).reservedHandle as ((value: unknown) => boolean) | undefined;
const needReserved = () => {
  assert.equal(typeof reservedHandle, "function", "src/handle.ts exports reservedHandle");
  return reservedHandle!;
};

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** A small seeded random source, so the 500-name loop is the same every run. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let apiBase = "";
const site = await openSite(root, "check-account-signout-handles", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const vars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
// signin-flip-account: the Preview-off Workers require an account; the Preview-on Worker stays as it is (Preview is out of
// this cook's scope, docs/PLAN-signin-guest.md section 9 Q5), so its no-way-back cases keep their Bands-tab entry.
const open = await startApi({ ...vars, PREVIEW_OPEN_ACCESS: "1", ACCOUNT_REQUIRED: "" });
const closed = await startApi({ ...vars, ACCOUNT_REQUIRED: "1" });
const bare = await startApi({ PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__steps = [];
      new MutationObserver(() => {
        const step = document.querySelector(".account-sheet")?.dataset.step;
        if (step && __steps.at(-1) !== step) __steps.push(step);
      }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-step"] });`,
  });

  // Re-pin (signin-flip-account): after Sign out the sign-in screen is a new sheet, which opens on "loading" before "start";
  // that is the sheet opening, not an ask, so the steps a tap went through leave it out.
  const steps = () => site.evaluate<string[]>(`window.__steps.filter((step) => step !== "loading")`);
  const atStep = (name: string, ms = 8000) => app.until(`${SHEET}?.dataset.step === ${js(name)}`, `the ${name} screen`, ms);
  const sheetText = () => site.evaluate<string>(`${SHEET}?.innerText ?? ""`);
  const sheetButtons = () => app.texts(".account-sheet button");
  const fieldValue = (label: string) =>
    site.evaluate<string | null>(
      `[...document.querySelectorAll(".account-sheet label")].find((l) => l.textContent.trim() === ${js(label)})?.control?.value ?? null`,
    );
  const signOutCalls = () =>
    site.evaluate<string[]>(
      `performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => p.startsWith("/api/auth/sign-out"))`,
    );
  const inPage = (path: string) =>
    site.evaluate<{ status: number; body: { account?: Account } }>(
      `fetch(${js(path)}).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const me = async () => (await inPage("/api/me")).body.account;

  /** The sign-in screen with no ✕ and nothing of the app behind it: a phone with no account where one is required. */
  const WALL = `(() => { const sheet = document.querySelector(".account-sheet[data-step]"); return !!sheet && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`;
  const walled = () => site.evaluate<boolean>(WALL);
  /**
   * A browser that has never opened the app: no cookie, nothing stored, on My Songs, pointed at `worker`. Re-pin
   * (signin-flip-account): on a Worker that requires an account that is the sign-in screen, not My Songs.
   */
  const fresh = async (worker: { base: string }) => {
    apiBase = worker.base;
    await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 844, deviceScaleFactor: 2, mobile: true });
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    if (worker === open) await app.library();
    else await app.until(WALL, "the sign-in screen on a new phone", 15000);
  };
  /** Settings, then Sign in or Account; on the sign-in screen with no account the start screen is already open. */
  const openAccount = async (step: "start" | "account") => {
    if (step === "start" && (await walled())) return atStep("start");
    await app.openMenu();
    await app.pick(step === "start" ? "Sign in" : "Account");
    await atStep(step);
  };
  /** Closes the sheet and Settings; on the sign-in screen with no account there is nothing to close, and no ✕ to tap. */
  const closeSheet = async () => {
    if (await walled()) {
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".account-close")`), false, "the sign-in screen has no ✕");
      return;
    }
    await site.evaluate(
      `${SHEET} && [...document.querySelectorAll(".account-sheet button")].find((b) => b.textContent.trim() === "✕")?.click(); true`,
    );
    await app.closeMenu();
  };
  /**
   * The account screen after a sign-in or a new account. Re-pin (signin-flip-account): signed in from the sign-in screen
   * with no account, the sheet closes and the app opens, so the account screen is opened from Settings.
   */
  const toAccount = async () => {
    await app.until(`${SHEET}?.dataset.step === "account" || (!document.querySelector(".account-sheet[data-step]") && !!document.querySelector(".shell-header"))`, "the account screen, or the app after a sign-in from the sign-in screen", 20000);
    if ((await site.evaluate<string | null>(`${SHEET}?.dataset.step ?? null`)) !== "account") await openAccount("account");
  };
  const signInWithPassword = async (handle: string) => {
    await app.click("Sign in with a password");
    await atStep("password");
    await app.type("Your @name", handle);
    await app.type("Password", PASSWORD);
    await app.click("Sign in");
    await toAccount();
  };

  await check("one tap: a password account signs out, and signs out everywhere, with one tap, no ask", async () => {
    await fresh(closed);
    const pat = await passwordPlayer(closed.base, origin, "Pat Lane", "patlane");
    await openAccount("start");
    await signInWithPassword(pat.handle);
    assert.equal((await me())?.userId, pat.userId, "the browser is Pat");
    await site.evaluate("window.__steps = []; true");
    await app.click("Sign out");
    await atStep("start", 5000);
    assert.deepEqual(await steps(), ["start"], "Sign out went straight to the start screen, with no ask on the way");
    assert.equal(await me(), undefined, "the server signed the browser out");

    await signInWithPassword(pat.handle);
    await site.evaluate("window.__steps = []; true");
    await app.click("Sign out everywhere");
    await atStep("start", 5000);
    assert.deepEqual(await steps(), ["start"], "Sign out everywhere went straight to the start screen, with no ask on the way");
    assert.ok((await signOutCalls()).includes("/api/auth/sign-out-everywhere"), "the tap sent Sign out everywhere");
    assert.equal(await me(), undefined, "the server signed the browser out everywhere");
    await closeSheet();
  });

  await check("prefill: after sign-out the @name box and the name box are empty for the next person", async () => {
    await fresh(closed);
    const pat = await passwordPlayer(closed.base, origin, "Pat Moss", "patmoss");
    await openAccount("start");
    await signInWithPassword(pat.handle);
    await app.click("Sign out");
    await atStep("start", 5000);
    await app.click("Sign in with a password");
    await atStep("password");
    assert.equal(await fieldValue("Your @name"), "", "the next person's @name box is blank, not Pat's @name");
    assert.equal(await fieldValue("Password"), "", "and the password box is blank");
    await app.click("Back");
    await atStep("start");

    // The same with an account made in this sheet: its name and @name do not carry over to the next person.
    await app.click("New here? Create an account");
    await atStep("create");
    await app.type("Your name (what bandmates see)", "Quinn Hart");
    await app.click("Make a password");
    await atStep("make-password");
    assert.equal(await fieldValue("Username (your public @name)"), "quinnhart", "the @name box suggests quinnhart from the name");
    await app.type("Password", PASSWORD);
    await app.click("Make account");
    await toAccount();
    assert.equal((await me())?.handle, "quinnhart", "the browser is @quinnhart");
    await app.click("Sign out");
    await atStep("start", 5000);
    await app.click("New here? Create an account");
    await atStep("create");
    assert.equal(await fieldValue("Your name (what bandmates see)"), "", "the next person's name box is blank, not Quinn Hart");
    await app.type("Your name (what bandmates see)", "Rae Lin");
    await app.click("Make a password");
    await atStep("make-password");
    assert.equal(await fieldValue("Username (your public @name)"), "raelin", "the @name box suggests raelin from the new name, not quinnhart");
    await closeSheet();
  });

  await check("prefill: after Delete account the name and @name boxes are empty for the next person", async () => {
    await fresh(closed);
    await openAccount("start");
    await app.click("New here? Create an account");
    await atStep("create");
    await app.type("Your name (what bandmates see)", "Tess Vane");
    await app.click("Make a password");
    await atStep("make-password");
    await app.type("Password", PASSWORD);
    await app.click("Make account");
    await toAccount();
    assert.equal((await me())?.handle, "tessvane", "the browser is @tessvane");
    await app.click("Delete account");
    await atStep("delete");
    await app.type("Current password", PASSWORD);
    await app.type("Type DELETE to confirm", "DELETE");
    await app.click("Delete");
    await atStep("start", 8000);
    assert.equal(await me(), undefined, "the account is gone and the browser is signed out");
    await app.click("New here? Create an account");
    await atStep("create");
    assert.equal(await fieldValue("Your name (what bandmates see)"), "", "the next person's name box is blank, not Tess Vane");
    await app.type("Your name (what bandmates see)", "Uma Reyes");
    await app.click("Make a password");
    await atStep("make-password");
    assert.equal(await fieldValue("Username (your public @name)"), "umareyes", "the @name box suggests umareyes, not tessvane");
    await closeSheet();
  });

  await check("prefill: a signed-out refusal (a second phone ended the session) empties the @name box for the next person", async () => {
    await fresh(closed);
    const pat = await passwordPlayer(closed.base, origin, "Pat Reed", "patreed");
    await openAccount("start");
    await signInWithPassword(pat.handle);
    const ended = await site.evaluate<number>(
      `fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.status)`,
    );
    assert.equal(ended, 200, "the session ended behind the sheet's back, as Sign out everywhere on a second phone does");
    await app.click("Change password");
    await atStep("set-password");
    await app.type("Current password", PASSWORD);
    await app.type("New password", "another tram 77 lantern sky");
    await app.click("Save password");
    await atStep("start", 10000);
    assert.equal((await app.text(".account-error")).trim(), "", "back at Sign in after the session ended, with no signed-out line");
    assert.equal(await me(), undefined, "the browser is signed out");
    await app.click("Sign in with a password");
    await atStep("password");
    assert.equal(await fieldValue("Your @name"), "", "the next person's @name box is blank, not Pat's @name");
    await closeSheet();
    assert.deepEqual(await app.errors(), [], "the page logged no errors");
  });

  await check("reserved: in the app the name Admin suggests admin2, and a typed @admin is refused in plain words", async () => {
    await fresh(closed);
    await openAccount("start");
    await app.click("New here? Create an account");
    await atStep("create");
    await app.type("Your name (what bandmates see)", "Admin");
    await app.click("Make a password");
    await atStep("make-password");
    const handleBox = "Username (your public @name)";
    const suggested = await fieldValue(handleBox);

    // The player types the reserved @name over the suggestion anyway.
    await site.evaluate(
      `[...document.querySelectorAll(".account-sheet label")].find((l) => l.textContent.trim() === ${js(handleBox)}).control.select(); true`,
    );
    await app.type(handleBox, "@Admin");
    assert.equal(await fieldValue(handleBox), "@Admin", "the @name box now holds @Admin");
    await app.type("Password", PASSWORD);
    await app.click("Make account");
    await app.until(`!!document.querySelector(".account-error")?.textContent.trim()`, "the refusal words", 20000);
    const words = await app.text(".account-error");
    assert.equal(
      words.trim(),
      "That @name is kept for the app, so nobody can take it. Pick another.",
      `the player reads why @admin is refused, not a generic error (${js(words)})`,
    );
    assert.equal(await site.evaluate<string>(`${SHEET}.dataset.step`), "make-password", "the sheet stays on Make a password to pick another");
    assert.equal(await me(), undefined, "no account was made");

    // Picking another @name from there makes the account.
    await site.evaluate(
      `[...document.querySelectorAll(".account-sheet label")].find((l) => l.textContent.trim() === ${js(handleBox)}).control.select(); true`,
    );
    await app.type(handleBox, "adminfan");
    await app.click("Make account");
    await toAccount();
    assert.equal((await me())?.handle, "adminfan", "the second pick makes @adminfan");
    await closeSheet();
    assert.equal(suggested, "admin2", `the @name box moved past the reserved admin, as Face ID and Google do (${js(suggested)})`);
  });

  await check(
    "no way back asks: a Preview account with no way to sign back in asks before Sign out and Sign out everywhere; Keep keeps it",
    async () => {
      await fresh(open);
      await site.evaluate(`document.getElementById("tab-bands").click()`);
      await app.until(
        `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ New band")`,
        "the Bands tab, signed in as a Preview account",
        10000,
      );
      const first = await me();
      assert.ok(first, "the browser entered as a Preview account");
      assert.deepEqual(first.ways, [], "the Preview account has no way to sign back in");
      await openAccount("account");

      for (const button of ["Sign out", "Sign out everywhere"]) {
        await app.click(button);
        await atStep("sign-out", 3000);
        const words = await sheetText();
        assert.ok(words.includes("Sign out?"), `${button}: the ask is titled Sign out? (${js(words)})`);
        assert.ok(words.includes("You will lose this account."), `${button}: the ask says the account will be lost (${js(words)})`);
        const buttons = await sheetButtons();
        assert.ok(buttons.includes("Keep") && buttons.includes("Sign out"), `${button}: the ask offers Keep and Sign out (${js(buttons)})`);
        assert.deepEqual(await signOutCalls(), [], `${button}: nothing was sent to the server before the answer`);
        await app.click("Keep");
        await atStep("account");
        assert.equal((await me())?.userId, first.userId, `${button} then Keep: still the same account`);
      }

      // Sign out everywhere, answered Sign out, signs this account out for good.
      await app.click("Sign out everywhere");
      await atStep("sign-out", 3000);
      await app.click("Sign out", SHEET);
      await app.until(`${SHEET}?.dataset.step !== "sign-out"`, "the ask to close", 8000);
      assert.deepEqual(await signOutCalls(), ["/api/auth/sign-out-everywhere"], "the answer sent Sign out everywhere once");
      assert.notEqual((await me())?.userId, first.userId, "the browser is no longer the first Preview account");
      await closeSheet();

      // A new launch on the Bands tab enters a new Preview account (once per launch); its plain Sign out asks too, and the answer signs it out.
      await site.send("Page.reload");
      await app.library();
      await site.evaluate(`document.getElementById("tab-bands").click()`);
      await app.until(
        `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ New band")`,
        "the Bands tab as a new Preview account",
        10000,
      );
      const second = await me();
      assert.ok(second && second.userId !== first.userId && second.ways.length === 0, "a second Preview account with no way back");
      await openAccount("account");
      await app.click("Sign out");
      await atStep("sign-out", 3000);
      await app.click("Sign out", SHEET);
      await app.until(`${SHEET}?.dataset.step !== "sign-out"`, "the ask to close", 8000);
      assert.ok((await signOutCalls()).includes("/api/auth/sign-out"), "the answer sent Sign out");
      assert.notEqual((await me())?.userId, second.userId, "the browser is no longer the second Preview account");
      await closeSheet();
      assert.deepEqual(await app.errors(), [], "the page logged no errors");
    },
  );

  await check(
    "no way back asks: answered with the server unreachable, the ask stays and keeps the account; one tap after reconnect signs out",
    async () => {
      await fresh(open);
      await site.evaluate(`document.getElementById("tab-bands").click()`);
      await app.until(
        `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ New band")`,
        "the Bands tab, signed in as a Preview account",
        10000,
      );
      const first = await me();
      assert.ok(first && first.ways.length === 0, "a Preview account with no way back");
      await openAccount("account");
      await app.click("Sign out");
      await atStep("sign-out", 3000);
      const network = (offline: boolean) =>
        site.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await network(true);
      try {
        await app.click("Sign out", SHEET);
        await app.until(`!!document.querySelector(".account-error")?.textContent.trim()`, "the offline words", 8000);
        assert.equal(
          (await app.text(".account-error")).trim(),
          "Can't reach the server. Check your connection and try again.",
          "the player reads that the server is out of reach",
        );
        assert.equal(await site.evaluate<string>(`${SHEET}.dataset.step`), "sign-out", "the ask stays up to try again");
      } finally {
        await network(false);
      }
      assert.equal((await me())?.userId, first.userId, "the server still holds the same account");
      await site.evaluate("performance.clearResourceTimings(); true");
      await app.click("Sign out", SHEET);
      await atStep("start", 8000);
      await settle(500);
      assert.deepEqual(await signOutCalls(), ["/api/auth/sign-out"], "after reconnect one tap sends one Sign out, with no replay of the offline try");
      assert.notEqual((await me())?.userId, first.userId, "the browser is no longer the Preview account");
      await closeSheet();
      assert.deepEqual(await app.errors(), [], "the page logged no errors");
    },
  );

  await check("no way back asks: a tap before the sheet's slow opening /api/me reply keeps the ask up when the reply lands", async () => {
    await fresh(open);
    await site.evaluate(`document.getElementById("tab-bands").click()`);
    await app.until(
      `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ New band")`,
      "the Bands tab, signed in as a Preview account",
      10000,
    );
    const first = await me();
    assert.ok(first && first.ways.length === 0, "a Preview account with no way back");
    // A slow network for /api/me: every reply asked for while the gate is shut waits until the ask is up, then lands.
    await site.evaluate(`(() => {
      const real = window.fetch;
      const held = [];
      window.__realFetch = real;
      window.__held = held;
      window.__meLanded = false;
      window.fetch = (input, init) => {
        if (String(input) !== "/api/me") return real(input, init);
        return new Promise((resolve, reject) => held.push(() => real(input, init).then(resolve, reject)));
      };
      window.__releaseMe = () => {
        window.fetch = real;
        Promise.allSettled(held.map((go) => go())).then(() => setTimeout(() => { window.__meLanded = true; }, 250));
      };
      return true;
    })()`);
    try {
      await openAccount("account");
      await app.until("window.__held.length > 0", "the sheet's opening /api/me, held", 5000);
      await site.evaluate("window.__steps = []; true");
      await app.click("Sign out");
      await atStep("sign-out", 3000);
      await site.evaluate("window.__releaseMe(); true");
      await app.until("window.__meLanded", "the held /api/me reply to land", 8000);
      assert.deepEqual(await steps(), ["sign-out"], "the ask stayed up when the late reply landed, with no jump back to Account");
      assert.ok((await sheetText()).includes("Sign out?"), "the player still reads Sign out?");
      assert.deepEqual(await signOutCalls(), [], "nothing was sent to the server before the answer");
      await app.click("Keep");
      await atStep("account");
      assert.equal((await me())?.userId, first.userId, "Keep keeps the same account");
    } finally {
      await site.evaluate("if (window.__realFetch) window.fetch = window.__realFetch; true");
    }
    await closeSheet();
    assert.deepEqual(await app.errors(), [], "the page logged no errors");
  });

  await check("no way back asks: a slow opening /api/me that comes back signed out moves the ask to Sign in, not a stuck Account", async () => {
    await fresh(open);
    await site.evaluate(`document.getElementById("tab-bands").click()`);
    await app.until(
      `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ New band")`,
      "the Bands tab, signed in as a Preview account",
      10000,
    );
    const first = await me();
    assert.ok(first && first.ways.length === 0, "a Preview account with no way back");
    await site.evaluate(`(() => {
      const real = window.fetch;
      const held = [];
      window.__realFetch = real;
      window.__held = held;
      window.__meLanded = false;
      window.fetch = (input, init) => {
        if (String(input) !== "/api/me") return real(input, init);
        return new Promise((resolve, reject) => held.push(() => real(input, init).then(resolve, reject)));
      };
      window.__releaseMe = () => {
        window.fetch = real;
        Promise.allSettled(held.map((go) => go())).then(() => setTimeout(() => { window.__meLanded = true; }, 250));
      };
      return true;
    })()`);
    try {
      await openAccount("account");
      await app.until("window.__held.length > 0", "the sheet's opening /api/me, held", 5000);
      await app.click("Sign out");
      await atStep("sign-out", 3000);
      // Another tab ends the session while the reply is held, so the late reply is a 401.
      await site.evaluate(`window.__realFetch("/api/auth/sign-out", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", "X-Song-Shape": "chordpro" }, body: "{}",
      }).then(() => true)`);
      await site.evaluate("window.__steps = []; window.__releaseMe(); true");
      await app.until("window.__meLanded", "the held /api/me reply to land", 8000);
      await atStep("start", 8000);
      assert.ok(!(await sheetText()).includes("Sign out?"), "the ask for an account that is already gone is closed");
      assert.notEqual((await me())?.userId, first.userId, "the server no longer holds the Preview account for this browser");
    } finally {
      await site.evaluate("if (window.__realFetch) window.fetch = window.__realFetch; true");
    }
    await closeSheet();
    assert.deepEqual(await app.errors(), [], "the page logged no errors");
  });

  await check("no way back asks: the ask fits at 360, 390, 768, 1024 and 1280 px, light and dark", async () => {
    await fresh(open);
    await site.evaluate(`document.getElementById("tab-bands").click()`);
    await app.until(
      `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ New band")`,
      "the Bands tab, signed in as a Preview account",
      10000,
    );
    await openAccount("account");
    await app.click("Sign out");
    await atStep("sign-out", 3000);
    if (shots) mkdirSync(shots, { recursive: true });
    for (const width of WIDTHS) {
      const phone = width < 600;
      await site.send(
        "Emulation.setDeviceMetricsOverride",
        phone ? { width, height: 800, deviceScaleFactor: 2, mobile: true } : { width, height: 900, deviceScaleFactor: 1, mobile: false },
      );
      for (const theme of ["day", "stage"]) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}; true`);
        await settle(250);
        const seen = await site.evaluate<{
          page: number;
          sheet: { left: number; right: number; top: number; bottom: number };
          buttons: { text: string; left: number; right: number; top: number; bottom: number; color: string; background: string }[];
        }>(`(() => {
          const sheet = ${SHEET};
          const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
          return {
            page: document.documentElement.scrollWidth,
            sheet: box(sheet),
            buttons: [...sheet.querySelectorAll("button")].filter((b) => ["Keep", "Sign out"].includes(b.textContent.trim())).map((b) => ({ text: b.textContent.trim(), ...box(b), color: getComputedStyle(b).color, background: getComputedStyle(b).backgroundColor })),
          };
        })()`);
        const where = `${width} px ${theme === "day" ? "light" : "dark"}`;
        assert.ok(seen.page <= width, `${where}: no sideways scroll (page ${seen.page})`);
        assert.deepEqual(seen.buttons.map((b) => b.text).sort(), ["Keep", "Sign out"], `${where}: Keep and Sign out both show`);
        for (const b of seen.buttons) {
          assert.ok(
            b.left >= seen.sheet.left - 0.5 && b.right <= seen.sheet.right + 0.5 && b.left >= 0 && b.right <= width,
            `${where}: ${b.text} sits inside the sheet (${js(b)} in ${js(seen.sheet)})`,
          );
          assert.ok(b.bottom > b.top + 30, `${where}: ${b.text} is a full-size button (${b.bottom - b.top} px tall)`);
          assert.notEqual(b.color, b.background, `${where}: ${b.text} text shows against its own background`);
        }
        await app.shot(shots ? `${shots}/ask-${width}-${theme === "day" ? "light" : "dark"}.png` : undefined);
      }
    }
    await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 844, deviceScaleFactor: 2, mobile: true });
    await site.evaluate(`delete document.documentElement.dataset.theme; true`);
    await app.click("Keep");
    await atStep("account");
    await closeSheet();
  });

  const salt = newSalt();
  const key = await passwordKey(PASSWORD, salt);
  const register = (handle: unknown, headers: Record<string, string>, name = "Some Player") =>
    fetch(new URL("/api/auth/password/create", bare.base), { method: "POST", headers, body: js({ name, handle, salt, key }) }).then(async (r) => ({
      status: r.status,
      body: (await r.json().catch(() => ({}))) as { error?: string; account?: Account },
    }));
  const FULL = { "content-type": "application/json", origin: TEST_ORIGIN };
  const signInAs = async (handle: string) => {
    const phone = new Phone(bare.base);
    const { body } = await phone.call("/api/auth/password/salt", { handle });
    return phone.call("/api/auth/password/sign-in", { handle, key: await passwordKey(PASSWORD, body.salt) });
  };

  await check("reserved: raw register requests for admin and its case and @ variants are refused, with and without headers", async () => {
    for (const handle of ["admin", "ADMIN", "@admin", "@Admin", "  @ROOT ", "support"]) {
      const full = await register(handle, FULL);
      assert.deepEqual(
        [full.status, full.body.error],
        [400, "handle-reserved"],
        `${js(handle)} with the app's headers is refused as reserved (${js(full)})`,
      );
      const originOnly = await register(handle, { origin: TEST_ORIGIN });
      assert.deepEqual(
        [originOnly.status, originOnly.body.error],
        [400, "handle-reserved"],
        `${js(handle)} with Origin and no content-type is refused as reserved (${js(originOnly)})`,
      );
      const none = await register(handle, {});
      assert.ok(none.status >= 400 && none.status < 500, `${js(handle)} with no headers is refused (${js(none)})`);
      assert.equal(none.body.account, undefined, `${js(handle)} with no headers makes no account`);
    }
    for (const handle of ["admin", "root", "support"]) {
      const tried = await signInAs(handle);
      assert.equal(tried.status, 401, `no account @${handle} exists afterwards (${js(tried)})`);
    }
    const reserved = needReserved();
    for (const typed of ["admin", "Admin", "ADMIN", "@admin", "@Admin", " @admin ", "@ROOT", "Support"])
      assert.equal(reserved(typed), true, `the name check refuses ${js(typed)}, ignoring case and a leading @`);
    for (const typed of ["adminton", "rootbeer", "supporter", "samrivera", "", 42, null])
      assert.equal(reserved(typed), false, `the name check lets ${js(typed)} through`);
  });

  await check("reserved: an ordinary name still registers, and the route checks the @name's type and length", async () => {
    for (const handle of ["rileyjames", "@RootBeer"]) {
      const made = await register(handle, FULL, "Riley James");
      assert.equal(made.status, 200, `${js(handle)} registers (${js(made)})`);
      assert.equal(made.body.account?.handle, handles.normalizeHandle(handle), `as @${handles.normalizeHandle(handle)}`);
    }
    for (const handle of [42, ["admin"], { handle: "admin" }, null, true, "ab", "a".repeat(21), "bad name", "admin!"]) {
      const tried = await register(handle, FULL);
      assert.deepEqual([tried.status, tried.body.error], [400, "bad-handle"], `${js(handle)} is refused as a bad @name (${js(tried)})`);
    }
  });

  await check("reserved: Face ID sign-up named Admin or Root gets the next free @name, never the reserved one", async () => {
    const reserved = needReserved();
    for (const name of ["Admin", "ROOT", "Ádmin", "Support"]) {
      const phone = new Phone(bare.base);
      const options = await phone.call("/api/auth/passkey/create/options", { name });
      assert.equal(options.status, 200, `${name}: create options answer`);
      assert.ok(
        !reserved(options.body.options.user.name),
        `${name}: the passkey's suggested @name is not reserved (${options.body.options.user.name})`,
      );
      const made = await phone.call("/api/auth/passkey/create/finish", await phone.authenticator.create(options.body.options));
      assert.equal(made.status, 200, `${name}: signs up (${js(made.body)})`);
      const handle = made.body.account.handle as string;
      assert.match(handle, HANDLE, `${name}: @${handle} fits the @name rule`);
      assert.ok(!reserved(handle), `${name}: @${handle} is not reserved`);
      assert.ok(handle.startsWith(handles.handleFromName(name)), `${name}: @${handle} still comes from the name`);
    }
  });

  await check("reserved: a seeded 500-name loop over handleFromName and the reserved check", async () => {
    const reserved = needReserved();
    const random = seeded(20261213);
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const SYLLABLES = ["sam", "ri", "ve", "ra", "jo", "lin", "mae", "ko", "tu", "dan", "ell", "ix", "no", "pha", "qu", "zé", "ño", "ø", "an"];
    const MARKS = ["", "", "@", " @", "  "];
    const caseFlip = (text: string) => [...text].map((ch) => (random() < 0.5 ? ch.toUpperCase() : ch)).join("");
    const list = (handles as Record<string, unknown>).RESERVED_HANDLES as readonly string[] | undefined;
    assert.ok(
      Array.isArray(list) && MUST_RESERVE.every((word) => list.includes(word)),
      `src/handle.ts lists the reserved @names in one place, with ${MUST_RESERVE.join(", ")}`,
    );
    assert.ok(list.length <= 30 && list.every((word) => HANDLE.test(word)), `the list is short and each entry is a plain @name (${js(list)})`);
    let reservedSeen = 0;
    let containing = 0;
    for (let index = 0; index < 500; index += 1) {
      const fromList = index % 5 === 0;
      const syllables = Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(SYLLABLES));
      // Every seventh ordinary name carries a reserved word inside it ("samadmin"), which stays free: only the exact @name is kept.
      if (!fromList && index % 7 === 0) {
        syllables.splice(Math.floor(random() * (syllables.length + 1)), 0, pick(MUST_RESERVE));
        containing += 1;
      }
      const base = fromList ? pick(MUST_RESERVE) : syllables.join(random() < 0.3 ? " " : "");
      const typed = `${pick(MARKS)}${caseFlip(base)}${random() < 0.2 ? " " : ""}`;
      const suggested = handles.handleFromName(typed);
      assert.match(suggested, /^[a-z0-9]{0,20}$/, `#${index} ${js(typed)}: handleFromName gives a-z and 0-9 only, at most 20 (${suggested})`);
      assert.equal(
        reserved(typed),
        reserved(handles.normalizeHandle(typed)),
        `#${index} ${js(typed)}: the check reads the typed form the way the Directory stores it`,
      );
      assert.equal(reserved(typed), reserved(caseFlip(handles.normalizeHandle(typed))), `#${index} ${js(typed)}: the check ignores case`);
      if (fromList) {
        reservedSeen += 1;
        assert.equal(reserved(typed), true, `#${index} ${js(typed)}: a reserved @name typed with any case, @ or spaces is refused`);
        assert.equal(
          reserved(suggested),
          true,
          `#${index} ${js(typed)}: the name it suggests (${suggested}) is reserved too, so sign-up moves past it`,
        );
      } else {
        // Ordinary syllables never spell a reserved word, and one buried inside a longer name ("samadmin") stays free.
        assert.equal(reserved(suggested), false, `#${index} ${js(typed)}: ${suggested} is an ordinary @name, free to take`);
      }
    }
    assert.equal(reservedSeen, 100, "the loop tried 100 reserved names");
    assert.ok(containing > 30, `the loop tried ${containing} ordinary names with a reserved word inside`);
    // Sign-up from a reserved display name never lands on the reserved @name, through the real Worker, for a seeded sample.
    for (let index = 0; index < 12; index += 1) {
      const name = `${pick(MARKS).trim()}${caseFlip(pick(MUST_RESERVE))}`;
      const phone = new Phone(bare.base);
      const made = await phone.createAccount(name);
      assert.equal(made.status, 200, `sample ${index} ${js(name)} signs up (${js(made.body)})`);
      assert.ok(!reserved(made.body.account.handle), `sample ${index} ${js(name)}: @${made.body.account.handle} is not reserved`);
    }
  });
} finally {
  await site.close();
  await open.worker.dispose();
  await closed.worker.dispose();
  await bare.worker.dispose();
}

if (failed) {
  console.log(`check:account-signout-handles: ${failed} failed`);
  process.exit(1);
}
console.log("check:account-signout-handles passed");
