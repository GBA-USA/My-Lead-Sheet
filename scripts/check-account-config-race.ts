import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * check:account-config-race — regression for check:a11y-bundle "focus trap"
 * (reports/a11y-layout-bundle/REPORT.md: Account sheet Tab wrapped from last (5) to first (0)
 * ([0,1,3,4,5,6,0,1,2,...])).
 *
 * When a signed-in player opens Account, AccountSheet fetches GET /api/auth/config. On a slow
 * link or loaded CI runner the reply can arrive >200 ms after the sheet opens and insert
 * "Add a password" in the middle of the focusable list, shifting later buttons and breaking
 * focus-trap cycling measured from when data-step="account" first appeared.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

let apiBase = "";
const site = await openSite(root, "check-account-config-race", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

try {
  const app = await appPage(site);
  const until = (expression: string, what: string, ms = 12000) => app.until(expression, what, ms);

  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const realFetch = window.fetch.bind(window);
      window.fetch = async (input, init = {}) => {
        const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const url = new URL(href, location.href);
        if (url.origin === location.origin && url.pathname === "/api/auth/config") {
          const mode = sessionStorage.getItem("cfgRaceMode") || "normal";
          if (mode === "offline") throw new TypeError("Failed to fetch");
          if (mode === "delay") await new Promise((done) => setTimeout(done, 350));
        }
        return realFetch(input, init);
      };
    })();`,
  });

  const key = async (name: "Tab" | "Escape", shift = false) => {
    const code = name === "Tab" ? 9 : 27;
    const baseKey = { key: name, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: shift ? 8 : 0 };
    await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...baseKey });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", ...baseKey });
    await settle(45);
  };

  const openSettingsAccount = async () => {
    await until(`!!document.querySelector(".shell-header [aria-label=Settings]")`, "Settings door");
    await site.evaluate(`document.querySelector(".shell-header [aria-label=Settings]").click()`);
    const accountBtn = `[...document.querySelectorAll(".settings [role=group][aria-label=Account] button")].find((b) => b.textContent.trim() === "Account")`;
    await until(`!!${accountBtn}`, "Account button in Settings");
    await site.evaluate(`${accountBtn}.focus(); ${accountBtn}.click()`);
    return accountBtn;
  };

  const signInSheet = `document.querySelector(".account-sheet[data-step]")`;
  const stopsExpr = `[...(${signInSheet})?.querySelectorAll("button, a[href], input, select, textarea, [tabindex]") ?? []].filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0)`;

  // Sign up Sam once.
  await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`${signInSheet}?.dataset.step === "start"`, "the sign-in wall", 15000);
  await app.click("New here? Create an account", signInSheet);
  await until(`${signInSheet}?.dataset.step === "create"`, "create account step");
  await site.evaluate(`(() => {
    const el = ${signInSheet}.querySelector("input");
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "Sam Rivera");
    el.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await app.click("Sign in with Face ID or fingerprint", signInSheet);
  await until(`(() => { const s = ${signInSheet}?.dataset.step; return s === undefined || s === "nudge" || s === "account"; })()`, "account created", 15000);
  if ((await site.evaluate<string | undefined>(`${signInSheet}?.dataset.step`)) === "nudge") {
    await app.click("Not now", signInSheet);
    await until(`(() => { const s = ${signInSheet}?.dataset.step; return s === undefined || s === "account"; })()`, "after nudge");
  }
  if ((await site.evaluate<string | undefined>(`${signInSheet}?.dataset.step`)) === "account") {
    await app.click("✕", `${signInSheet}?.querySelector(".account-top")`);
  }
  await until(`!${signInSheet} && !!document.querySelector(".shell-header")`, "the app after sign-up", 15000);

  await check("1. delayed /api/auth/config does not insert Add a password mid-Tab or break Account sheet focus-trap wrap", async () => {
    await site.evaluate(`sessionStorage.setItem("cfgRaceMode", "delay")`);
    try {
      await openSettingsAccount();
      await until(`${signInSheet}?.dataset.step === "account"`, "Account sheet open");
      await settle(200);

      const initialCount = await site.evaluate<number>(`${stopsExpr}.length`);
      const hasPasswordInitial = await site.evaluate<boolean>(`(${signInSheet})?.textContent.includes("Add a password") ?? false`);
      assert.equal(hasPasswordInitial, true, `Add a password is already rendered when Account step opens (controls=${initialCount})`);

      const forward: number[] = [];
      for (let i = 0; i < 16; i += 1) {
        await key("Tab", false);
        forward.push(await site.evaluate<number>(`${stopsExpr}.indexOf(document.activeElement)`));
      }
      const wrappedFwd = forward.some((idx, i) => idx === initialCount - 1 && forward[i + 1] === 0);
      assert.ok(wrappedFwd, `Account sheet: Tab wrapped from last (${initialCount - 1}) to first (0) (${js(forward)})`);

      const backward: number[] = [];
      for (let i = 0; i < 16; i += 1) {
        await key("Tab", true);
        backward.push(await site.evaluate<number>(`${stopsExpr}.indexOf(document.activeElement)`));
      }
      const wrappedBack = backward.some((idx, i) => idx === 0 && backward[i + 1] === initialCount - 1);
      assert.ok(wrappedBack, `Account sheet: Shift+Tab wrapped from first (0) to last (${initialCount - 1}) (${js(backward)})`);

      const finalCount = await site.evaluate<number>(`${stopsExpr}.length`);
      assert.equal(finalCount, initialCount, `focusable control count stayed stable (${initialCount} -> ${finalCount})`);

      await key("Escape");
      await until(`!${signInSheet}`, "Account sheet closed");
    } finally {
      await site.evaluate(`sessionStorage.removeItem("cfgRaceMode")`);
      if (await site.evaluate<boolean>(`!!${signInSheet}`)) await key("Escape");
      if (await site.evaluate<boolean>(`!!document.querySelector(".settings-panel")`)) {
        await site.evaluate(`document.querySelector(".settings-panel [aria-label=Close]")?.click()`);
        await until(`!document.querySelector(".settings-panel")`, "Settings closed");
      }
    }
  });

  await check("2. offline /api/auth/config still opens Account step immediately with Sign out", async () => {
    await site.evaluate(`sessionStorage.setItem("cfgRaceMode", "offline")`);
    try {
      await openSettingsAccount();
      await until(`${signInSheet}?.dataset.step === "account"`, "Account sheet opens when config fails offline", 1500);
      const hasSignOut = await site.evaluate<boolean>(`[...(${signInSheet})?.querySelectorAll("button") ?? []].some((b) => b.textContent.trim() === "Sign out")`);
      assert.equal(hasSignOut, true, "Sign out button is present when config fails offline");
      await key("Escape");
      await until(`!${signInSheet}`, "Account sheet closed");
    } finally {
      await site.evaluate(`sessionStorage.removeItem("cfgRaceMode")`);
      if (await site.evaluate<boolean>(`!!document.querySelector(".settings-panel")`)) {
        await site.evaluate(`document.querySelector(".settings-panel [aria-label=Close]")?.click()`);
        await until(`!document.querySelector(".settings-panel")`, "Settings closed");
      }
    }
  });
} finally {
  await site.close();
  await worker.dispose();
}

if (failed) {
  console.log(`check:account-config-race: ${failed} failed`);
  process.exit(1);
}
console.log("check:account-config-race: all passed");
