import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, settle, WIDTH } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * Signed out, My Songs tells the visitor to sign in to add songs and offers the Sign in button, and a search that finds
 * nothing keeps its Nothing matches line and adds the same offer under it. Signed in, My Songs is as before. Signs a
 * phone in, so run it under `flock /tmp/mls-auth-checks.lock`. Set SHOTS to a folder to save each width and theme.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS ?? "";
if (shots) mkdirSync(shots, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);

const WORDS = {
  prompt: "Sign in to add songs",
  searched: "Sign in to add songs you don't see.",
  button: "Sign in",
  add: "+ Add a song",
  importFiles: "Import files",
};
const PROMPT = `document.querySelector(".songs-sign-in")`;
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"];
const MISS = "Zzqx Nowhere";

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

let apiBase = "";
const site = await openSite(root, "check-songs-signed-out-prompt", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;

try {
  const app = await appPage(site);
  await site.send("Network.enable");

  /** The words of the prompt line, without its button, and the button's words; null when there is no prompt. */
  const prompt = () =>
    site.evaluate<{ words: string; button: string; count: number } | null>(`(() => {
      const all = document.querySelectorAll(".songs-sign-in");
      const line = all[0];
      if (!line) return null;
      const button = line.querySelector("button");
      const words = [...line.childNodes].filter((node) => node !== button).map((node) => node.textContent).join("").trim();
      return { words, button: button?.textContent.trim() ?? "", count: all.length };
    })()`);
  const buttonsNamed = (text: string) =>
    site.evaluate<number>(`[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === ${js(text)}).length`);
  const searchEmpty = () => site.evaluate<string | null>(`document.querySelector(".search-empty")?.textContent ?? null`);
  const search = async (text: string) => {
    await site.evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search songs"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${js(text)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await settle(150);
  };
  const width = async (px: number) => {
    await site.send(
      "Emulation.setDeviceMetricsOverride",
      px < 1000 ? { width: px, height: 844, deviceScaleFactor: 2, mobile: true } : { width: px, height: 800, deviceScaleFactor: 1, mobile: false },
    );
    await settle(200);
  };
  const theme = (name: string | null) =>
    site.evaluate(
      name === null ? `document.documentElement.removeAttribute("data-theme")` : `document.documentElement.setAttribute("data-theme", ${js(name)})`,
    );
  const offline = (on: boolean) =>
    site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const noErrors = async () => assert.deepEqual(await app.errors(), [], "the page logged no errors");
  const atStart = () => app.until(`document.querySelector(".account-sheet")?.dataset.step === "start"`, "the sign-in sheet", 8000);
  const closeSheet = async () => {
    await site.evaluate(`document.querySelector(".account-sheet .account-close")?.click()`);
    await app.until(`!document.querySelector(".account-sheet")`, "the sheet to close", 5000);
  };
  const tapPromptSignIn = async () => {
    await app.until(`!!${PROMPT}?.querySelector("button")`, "the prompt's Sign in button", 5000);
    await app.click(WORDS.button, PROMPT);
  };

  /** At each width and theme, the prompt line is on screen inside the page, and its button is at least 44 px tall. */
  const fitsEverywhere = async (label: string) => {
    const colors = new Map<string, string>();
    for (const name of THEMES) {
      await theme(name);
      for (const px of WIDTHS) {
        await width(px);
        await site.evaluate(`${PROMPT}?.scrollIntoView({ block: "center" })`);
        await settle(80);
        const box = await site.evaluate<{
          left: number;
          right: number;
          top: number;
          bottom: number;
          view: number;
          height: number;
          page: number;
          button: number;
          color: string;
        } | null>(`(() => {
          const line = ${PROMPT};
          if (!line) return null;
          const r = line.getBoundingClientRect();
          const b = line.querySelector("button").getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, view: innerWidth, height: innerHeight, page: document.documentElement.scrollWidth, button: b.height, color: getComputedStyle(line).color };
        })()`);
        assert.ok(box, `${label}: the prompt is there at ${px}px ${name}`);
        assert.ok(
          box.left >= 0 && box.right <= box.view + 0.5 && box.page <= box.view && box.top >= 0 && box.bottom <= box.height,
          `${label}: the prompt fits on screen at ${px}px ${name} (${js(box)})`,
        );
        assert.ok(box.button >= 44, `${label}: the Sign in button is at least 44 px tall at ${px}px ${name} (${box.button})`);
        colors.set(name, box.color);
        if (shots) await app.shot(join(shots, `${label}-${px}-${name}.png`));
      }
    }
    assert.notEqual(colors.get("day"), colors.get("stage"), `${label}: the prompt takes its colour from the theme (${js([...colors])})`);
    await theme(null);
    await width(WIDTH);
  };

  // ---- a phone that never signed in, on My Songs
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.library();
  await app.until(`document.querySelectorAll(".song-list .song-title").length > 0`, "My Songs");

  await check(
    "prompt: signed out, My Songs says Sign in to add songs with a Sign in button, no + Add a song, and it fits at 360 to 1280 px in light and dark",
    async () => {
      await app.until(`!!${PROMPT}`, "the signed-out prompt", 5000);
      assert.deepEqual(await prompt(), { words: WORDS.prompt, button: WORDS.button, count: 1 }, "one prompt line, its words and its Sign in button");
      assert.equal(await buttonsNamed(WORDS.add), 0, "no + Add a song signed out");
      assert.equal(await buttonsNamed(WORDS.importFiles), 0, "no Import files signed out");
      assert.ok((await site.evaluate<number>(`document.querySelectorAll(".song-list .song-title").length`)) > 0, "the sample library still shows");
      await fitsEverywhere("prompt");
      await noErrors();
    },
  );

  await check("prompt: tapping its Sign in opens the sign-in sheet, and closing it leaves My Songs as it was", async () => {
    await tapPromptSignIn();
    await atStart();
    assert.ok((await app.texts(".account-sheet button")).includes("New here? Create an account"), "the usual sign-in sheet");
    await closeSheet();
    assert.equal((await prompt())?.words, WORDS.prompt, "the prompt is still there after closing");
    await noErrors();
  });

  await check(
    "empty search prompt: signed out, a search with no hits keeps its Nothing matches line, adds Sign in to add songs you don't see. with Sign in, and shows no + Add a song",
    async () => {
      await search(MISS);
      await app.until(`(document.querySelector(".search-empty")?.textContent ?? "") !== ""`, "the no-results line", 5000);
      assert.equal(await searchEmpty(), `Nothing matches "${MISS}"`, "the Nothing matches line is as before, alone in its element");
      assert.deepEqual(await prompt(), { words: WORDS.searched, button: WORDS.button, count: 1 }, "one prompt, the search words and Sign in");
      assert.equal(
        await site.evaluate<boolean>(`!!document.querySelector(".search-empty .songs-sign-in, .songs-sign-in .search-empty")`),
        false,
        "the prompt and the Nothing matches line are separate lines",
      );
      assert.equal(await buttonsNamed(WORDS.add), 0, "no + Add a song");
      await fitsEverywhere("empty-search");
      await tapPromptSignIn();
      await atStart();
      await closeSheet();
      await search("");
      assert.equal((await prompt())?.words, WORDS.prompt, "clearing the search brings the My Songs prompt back");
      await noErrors();
    },
  );

  await check("offline prompt: signed out with no signal, the prompt, the empty search prompt and the Sign in button all work the same", async () => {
    await search("");
    await offline(true);
    try {
      await settle(300);
      assert.deepEqual(await prompt(), { words: WORDS.prompt, button: WORDS.button, count: 1 }, "the prompt offline");
      await search(MISS);
      assert.equal(await searchEmpty(), `Nothing matches "${MISS}"`, "Nothing matches offline");
      assert.deepEqual(await prompt(), { words: WORDS.searched, button: WORDS.button, count: 1 }, "the empty search prompt offline");
      await tapPromptSignIn();
      await atStart();
      await closeSheet();
      await search("");
    } finally {
      await offline(false);
    }
    await noErrors();
  });

  await site.evaluate("window.__noReload = true");

  await check(
    "signed in: after signing up from the prompt's Sign in, there is no prompt, and + Add a song, Import files and the empty search are as before",
    async () => {
      await search("");
      await tapPromptSignIn();
      await atStart();
      await app.click("New here? Create an account");
      await app.type("Your name (what bandmates see)", "Robin Prompt");
      await app.click("Sign in with Face ID or fingerprint");
      await app.until(`["nudge", "account"].includes(document.querySelector(".account-sheet")?.dataset.step)`, "the end of Create account", 15000);
      if ((await site.evaluate<string>(`document.querySelector(".account-sheet").dataset.step`)) === "nudge") await app.click("Not now");
      await closeSheet();
      await app.until(`!${PROMPT}`, "the prompt to go once signed in", 5000);
      assert.equal(await buttonsNamed(WORDS.add), 1, "+ Add a song is back");
      assert.equal(await buttonsNamed(WORDS.importFiles), 1, "Import files is back");
      assert.equal(
        await site.evaluate<boolean>(`document.querySelector(".song-list-actions")?.textContent.includes("Sign in")`),
        false,
        "the actions row offers no Sign in",
      );
      await search(MISS);
      assert.equal(await searchEmpty(), `Nothing matches "${MISS}"`, "the Nothing matches line signed in");
      assert.equal(await prompt(), null, "no prompt under it signed in");
      await search("");
      await noErrors();
    },
  );

  await check("sign out then back in: the prompt comes back on sign-out and goes on sign-in with no reload", async () => {
    await search("");
    await app.openMenu();
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the Account screen");
    await app.click("Sign out", `document.querySelector(".account-sheet")`);
    await app.until(`!localStorage.getItem("leadSheetsSignedIn")`, "signed out", 8000);
    await closeSheet();
    await app.closeMenu();
    await app.until(`!!${PROMPT}`, "the prompt back once signed out", 5000);
    assert.equal((await prompt())?.words, WORDS.prompt, "the prompt's words signed out");
    assert.equal(await buttonsNamed(WORDS.add), 0, "no + Add a song once signed out");
    await tapPromptSignIn();
    await atStart();
    await app.click("Sign in with Face ID or fingerprint");
    await app.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "signed back in", 15000);
    await closeSheet();
    await app.until(`!${PROMPT}`, "the prompt gone once signed back in", 5000);
    assert.equal(await buttonsNamed(WORDS.add), 1, "+ Add a song once signed back in");
    assert.equal(await site.evaluate<boolean>("window.__noReload === true"), true, "the page never reloaded");
    await noErrors();
  });

  await check("signed-in relaunch: with /api/me unreachable, then answering, a signed-in phone is never told to sign in", async () => {
    await site.send("Page.enable");
    const { identifier } = await site.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__promptSeen = false;
        new MutationObserver(() => { if (document.querySelector(".songs-sign-in")) window.__promptSeen = true; }).observe(document, { childList: true, subtree: true });`,
    });
    const relaunch = async () => {
      await site.send("Page.reload");
      await app.library();
      await app.until(`document.querySelectorAll(".song-list .song-title").length > 0`, "My Songs after the relaunch");
    };
    const seen = () => site.evaluate<boolean>("window.__promptSeen || !!document.querySelector('.songs-sign-in')");
    try {
      await site.send("Network.setBlockedURLs", { urls: ["*/api/me*"] });
      try {
        await relaunch();
        assert.ok(await site.evaluate<string | null>(`localStorage.getItem("leadSheetsSignedIn")`), "the phone still holds its signed-in mark");
        assert.equal(await seen(), false, "no prompt at first paint while /api/me is unreachable");
        await settle(3000);
        assert.equal(await seen(), false, "no prompt 3 s on while /api/me is unreachable");
        await search(MISS);
        assert.equal(await searchEmpty(), `Nothing matches "${MISS}"`, "Nothing matches while /api/me is unreachable");
        assert.equal(await prompt(), null, "no prompt under an empty search while /api/me is unreachable");
        assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".account-sheet")`), false, "no sign-in sheet");
        await search("");
      } finally {
        await site.send("Network.setBlockedURLs", { urls: [] });
      }
      await relaunch();
      await app.until(
        `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === ${js(WORDS.add)})`,
        "+ Add a song once /api/me answers",
        8000,
      );
      assert.equal(await seen(), false, "no prompt from first paint to the /api/me answer");
    } finally {
      await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    }
    await noErrors();
  });
} finally {
  await site.close();
  await worker.dispose();
}

if (failed) {
  console.log(`check:songs-signed-out-prompt: ${failed} failed`);
  process.exit(1);
}
console.log("check:songs-signed-out-prompt passed");
