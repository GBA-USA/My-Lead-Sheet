import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { SongContent } from "../src/band-library-model.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * Accessibility & layout bundle (VET4 V4-15, V4-16, V4-17, V4-22, V4-24, V4-26).
 * Real headless Chrome against the built app and a local Worker, light and dark across five widths
 * (360, 390, 768, 1024, 1280 px) plus 1920 px for wide desktop drawer and form layout.
 *
 * `CASE=<regex>` runs only cases whose name matches.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

/** Optional: CHECK_CPU_THROTTLE=4 slows the page's CPU 4 times from its first load on. Unset (CI), nothing is slowed. */
const cpuThrottle = Number(process.env.CHECK_CPU_THROTTLE || 1);
if (!(cpuThrottle >= 1)) throw new Error(`CHECK_CPU_THROTTLE must be a number of 1 or more, not ${process.env.CHECK_CPU_THROTTLE}`);
if (cpuThrottle > 1) console.log(`CPU throttling: ${cpuThrottle}x`);

/** The same tab, slowed by `cpuThrottle`. Set again after each load, since a load can move the tab to a new process. */
async function slowed(site: Site): Promise<Site> {
  if (cpuThrottle === 1) return site;
  const slow = () => site.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
  await slow();
  return {
    ...site,
    send: async (method, params) => {
      const reply = await site.send(method, params);
      if (method === "Page.navigate" || method === "Page.reload") await slow();
      return reply;
    },
  };
}

const newId = () => crypto.randomUUID().replace(/-/g, "");
const newGigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const dayFromNow = (days: number) => {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};

const WIDTHS = [360, 390, 768, 1024, 1280];
const WIDE_WIDTHS = [1280, 1920];
const THEMES = { light: "day", dark: "stage" } as const;
const only = process.env.CASE ? new RegExp(process.env.CASE, "i") : null;

const seed = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as { songs: (SongContent & { id: number })[] };
const contentOf = ({ id: _id, ...song }: SongContent & { id: number }): SongContent => song;

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  if (only && !only.test(name)) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

let apiBase = "";
const site = await slowed(await openSite(root, "check-a11y-bundle", () => apiBase));
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

try {
  const app = await appPage(site);
  await site.send("DOM.enable");
  await site.send("Accessibility.enable");
  /**
   * Stub out external catalog lookups so no request leaves this machine. `sessionStorage.a11yFail` maps an API path to
   * "offline" (the fetch rejects, as with no signal) or a status the server answers with, and lasts across reloads.
   * `__a11yWaiting` counts the app's own requests still out, so `steadyDialog` knows when nothing more can arrive.
   */
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const realFetch = window.fetch.bind(window);
      window.__a11yWaiting = 0;
      window.fetch = (input, init = {}) => {
        const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const url = new URL(href, location.href);
        const fail = JSON.parse(sessionStorage.getItem("a11yFail") || "{}")[url.pathname];
        if (url.origin === location.origin && fail === "offline") return Promise.reject(new TypeError("Failed to fetch"));
        if (url.origin === location.origin && fail) return Promise.resolve(new Response(JSON.stringify({ error: "unavailable" }), { status: fail, headers: { "content-type": "application/json" } }));
        if (url.origin === location.origin) {
          window.__a11yWaiting += 1;
          return realFetch(input, init).finally(() => { window.__a11yWaiting -= 1; });
        }
        return Promise.resolve(new Response(JSON.stringify({ created: "2026-12-15T00:00:00.000Z", count: 0, offset: 0, recordings: [], results: [] }), { status: 200, headers: { "content-type": "application/json" } }));
      };
    })();`,
  });

  type Reply = { status: number; body: Record<string, any> };
  const appCalls = (path: string, body?: object) =>
    site.evaluate<Reply>(
      body === undefined
        ? `fetch(${js(path)}).then(async (r) => ({ status: r.status, body: await r.json() }))`
        : `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const until = (expression: string, what: string, ms = 12000) => app.until(expression, what, ms);
  const painted = (count = 3) =>
    site.evaluate(`new Promise((done) => { let left = ${count}; const tick = () => (--left > 0 ? requestAnimationFrame(tick) : done(null)); requestAnimationFrame(tick); })`);
  const screen = async (width: number, height = 844) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
    await painted();
  };
  const setTheme = async (name: string) => {
    await site.evaluate(`document.documentElement.dataset.theme = ${js(name)}`);
    await painted();
  };
  const key = async (name: "Tab" | "Escape", shift = false) => {
    const code = name === "Tab" ? 9 : 27;
    const baseKey = { key: name, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, modifiers: shift ? 8 : 0 };
    await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...baseKey });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", ...baseKey });
    await settle(45);
  };
  /** The controls Tab can reach in a dialog, in order. */
  const tabStops = (dialogExpr: string) =>
    `[...(${dialogExpr})?.querySelectorAll("button, a[href], input, select, textarea, [tabindex]") ?? []].filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0)`;
  /**
   * Waits until a dialog is ready for keys: on top, holding focus, its requests answered, and the same controls for 300 ms.
   * The Account sheet adds its Add buttons once /api/auth/config answers, so controls counted before that are too few.
   */
  const steadyDialog = (dialogExpr: string, what: string) =>
    until(
      `(() => {
        const dialog = ${dialogExpr};
        const box = dialog?.getBoundingClientRect();
        const ready = !!dialog && window.__a11yWaiting === 0 && dialog.contains(document.activeElement)
          && dialog.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
          && dialog.getAnimations({ subtree: true }).every((a) => a.playState !== "running");
        const stops = ready ? ${tabStops(dialogExpr)} : [];
        const last = window.__a11ySteady;
        const same = ready && last?.dialog === dialog && last.stops.length === stops.length && last.stops.every((el, i) => el === stops[i]);
        if (!same) window.__a11ySteady = { dialog: ready ? dialog : null, stops, since: performance.now() };
        return same && performance.now() - last.since >= 300;
      })()`,
      `${what} to be ready for keys`,
    );
  /** One Escape on a dialog that is ready for it, then waits for the dialog to be gone. */
  const escapeDialog = async (dialogExpr: string, what: string) => {
    await steadyDialog(dialogExpr, what);
    await key("Escape");
    await until(`!${dialogExpr}`, `${what} closed`);
  };
  const settledPanel = () =>
    until(
      `(() => { const p = document.querySelector(".settings-panel"); return !!p && p.getAnimations({ subtree: true }).every((a) => a.playState !== "running" && a.playState !== "pending"); })()`,
      "settled Settings panel",
    );
  const openSettings = async () => {
    if (!(await site.evaluate<boolean>(`!!document.querySelector(".settings-panel")`))) {
      await until(`!!document.querySelector(".shell-header [aria-label=Settings]")`, "Settings door");
      await site.evaluate(`document.querySelector(".shell-header [aria-label=Settings]").click()`);
    }
    await settledPanel();
    await painted();
  };
  const closeSettings = async () => {
    if (await site.evaluate<boolean>(`!!document.querySelector(".settings-panel")`)) {
      await site.evaluate(`document.querySelector(".settings-panel [aria-label=Close]")?.click()`);
      await until(`!document.querySelector(".settings-panel")`, "Settings panel to close");
      await painted();
    }
  };
  const clearAndType = async (inputExpr: string, text: string) => {
    await site.evaluate(`(() => {
      const el = ${inputExpr};
      if (!el) throw new Error("missing input");
      el.focus();
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(el, "");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await settle(40);
    if (text) {
      await site.send("Input.insertText", { text });
      await settle(80);
    }
  };
  /** Types up to and past `max`, reads the field's status line at each step, then empties the field so its counter cannot answer for the next one. */
  const probeCounter = async (scopeExpr: string, inputExpr: string, max: number) => {
    const threshold = Math.ceil(max * 0.8);
    const status = (count: number) =>
      `[...((${scopeExpr})?.querySelectorAll("[role=status]") ?? [])].find((el) => el.textContent.trim().startsWith(${js(`${count}/${max}`)}))`;
    await clearAndType(inputExpr, "a".repeat(threshold - 1));
    const shownBelow80 = await site.evaluate<boolean>(`!!${status(threshold - 1)}`);
    await site.send("Input.insertText", { text: "b" });
    await settle(80);
    const shownAt80 = await site.evaluate<boolean>(`!!${status(threshold)}`);
    await site.send("Input.insertText", { text: "c".repeat(max - threshold + 6) });
    await settle(80);
    const atMax = await site.evaluate<{ len: number; text: string; fits: string }>(`(() => {
      const el = ${status(max)};
      const scope = (${scopeExpr})?.getBoundingClientRect();
      const r = el?.getBoundingClientRect();
      const fits = !el ? "" : [
        r.left < -0.5 || r.right > window.innerWidth + 0.5 ? "outside the screen" : "",
        scope && (r.left < scope.left - 0.5 || r.right > scope.right + 0.5) ? "outside its sheet" : "",
        el.scrollWidth > el.clientWidth + 1 ? "text clipped" : "",
        document.documentElement.scrollWidth > window.innerWidth + 0.5 ? "page scrolls sideways" : "",
      ].filter(Boolean).join(", ");
      return { len: (${inputExpr})?.value.length ?? -1, text: el?.textContent ?? "", fits };
    })()`);
    await clearAndType(inputExpr, "");
    return {
      threshold,
      max,
      shownBelow80,
      shownAt80,
      atMaxLen: atMax.len,
      shownAtMax: atMax.text.length > 0,
      limitWords: /limit|full|max/i.test(atMax.text),
      fits: atMax.fits,
    };
  };

  // --- Shared setup: sign up Sam (recording the Create-account 40-char counter along the way) ---
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const ann = await passwordPlayer(base, origin, "Ann Horn", "annhorn");

  const bandId = (await terry.call("/api/bands/create", { name: "The Porch Lights" })).body.bandId as string;
  const invite = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
  const sharedSongs: string[] = [];
  for (const song of seed.songs.slice(0, 2)) {
    const r = await terry.call("/api/bands/library/share-song", { bandId, song: contentOf(song), choice: "public", localId: null });
    assert.equal(r.status, 200, `Terry shares ${song.title}`);
    sharedSongs.push(r.body.songId as string);
  }
  const setlistId = (
    await terry.call("/api/bands/library/share-setlist", { bandId, name: "Friday Set", songIds: sharedSongs, tags: [], choice: "public", localId: null })
  ).body.setlistId as string;

  // A band Sam does NOT belong to, with a planned gig for the non-member case.
  const secretBandId = (await terry.call("/api/bands/create", { name: "Secret Trio" })).body.bandId as string;
  const secretSongId = (
    await terry.call("/api/bands/library/share-song", { bandId: secretBandId, song: contentOf(seed.songs[0]), choice: "public", localId: null })
  ).body.songId as string;
  const secretSetlistId = (
    await terry.call("/api/bands/library/share-setlist", { bandId: secretBandId, name: "Secret Set", songIds: [secretSongId], tags: [], choice: "public", localId: null })
  ).body.setlistId as string;
  const secretGigId = (
    await terry.call("/api/bands/gig/plan", {
      bandId: secretBandId,
      setlistId: secretSetlistId,
      gigId: newGigId(),
      name: "Members Only Gig",
      date: dayFromNow(3),
      lineup: [terry.userId],
      leader: terry.userId,
    })
  ).body.gig.gigId as string;

  await screen(390);
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  const signInSheet = `document.querySelector(".account-sheet[data-step]")`;
  await until(`${signInSheet}?.dataset.step === "start"`, "the sign-in wall", 15000);
  await app.click("New here? Create an account", signInSheet);
  await until(`${signInSheet}?.dataset.step === "create"`, "the create account step");
  const accountNameCounter = await probeCounter(signInSheet, `${signInSheet}.querySelector("input")`, 40);
  await clearAndType(`${signInSheet}.querySelector("input")`, "Sam Rivera");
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

  const sam = (await appCalls("/api/me")).body.account as { userId: string; handle: string };
  assert.ok(sam?.userId, "Sam signed in");
  assert.equal((await appCalls("/api/bands/join", { code: invite })).status, 200, "Sam joins The Porch Lights");
  assert.equal((await terry.call("/api/bands/make-admin", { bandId, userId: sam.userId })).status, 200, "Sam is admin in The Porch Lights");

  const fridayGigId = (
    await terry.call("/api/bands/gig/plan", {
      bandId,
      setlistId,
      gigId: newGigId(),
      name: "Friday at the Elks",
      date: dayFromNow(2),
      lineup: [terry.userId, sam.userId],
      leader: sam.userId,
    })
  ).body.gig.gigId as string;

  // Friends & DM setup: Terry and Ann both become friends with Sam.
  assert.equal((await terry.call("/api/friends/request", { handle: sam.handle })).status, 200, "Terry requests Sam");
  assert.equal((await appCalls("/api/friends/accept", { userId: terry.userId })).status, 200, "Sam accepts Terry");
  assert.equal((await ann.call("/api/friends/request", { handle: sam.handle })).status, 200, "Ann requests Sam");
  assert.equal((await appCalls("/api/friends/accept", { userId: ann.userId })).status, 200, "Sam accepts Ann");
  const terryDm = (await terry.call("/api/chat/dm", { userId: sam.userId })).body.roomId as string;
  assert.equal((await terry.call("/api/chat/send", { roomId: terryDm, msgId: newId(), text: "See you at soundcheck" })).status, 200, "Terry messages Sam");

  const planGigId = newGigId();

  // =========================================================================
  // 1. Focus trap (Account sheet + New setlist dialog)
  // =========================================================================
  await check("focus trap: Tab and Shift+Tab stay inside Account and New setlist and Escape returns focus to the opener at five widths in light and dark", async () => {
    const tabCycle = async (dialogExpr: string, where: string, steps: number) => {
      await steadyDialog(dialogExpr, where);
      const stopsExpr = tabStops(dialogExpr);
      const count = await site.evaluate<number>(`${stopsExpr}.length`);
      assert.ok(count >= 3, `${where}: expected >= 3 focusable controls, got ${count}`);
      const inDialog = `(() => { const d = ${dialogExpr}; return !!d && (document.activeElement === d || d.contains(document.activeElement)); })()`;
      assert.equal(await site.evaluate<boolean>(inDialog), true, `${where}: initial focus is inside dialog`);

      const forward: number[] = [];
      for (let i = 0; i < steps; i += 1) {
        await key("Tab", false);
        assert.equal(await site.evaluate<boolean>(inDialog), true, `${where}: Tab #${i + 1} left the dialog`);
        forward.push(await site.evaluate<number>(`${stopsExpr}.indexOf(document.activeElement)`));
      }
      const wrappedFwd = forward.some((idx, i) => idx === count - 1 && forward[i + 1] === 0);
      assert.ok(wrappedFwd, `${where}: Tab wrapped from last (${count - 1}) to first (0) (${js(forward)})`);

      const backward: number[] = [];
      for (let i = 0; i < steps; i += 1) {
        await key("Tab", true);
        assert.equal(await site.evaluate<boolean>(inDialog), true, `${where}: Shift+Tab #${i + 1} left the dialog`);
        backward.push(await site.evaluate<number>(`${stopsExpr}.indexOf(document.activeElement)`));
      }
      const wrappedBack = backward.some((idx, i) => idx === 0 && backward[i + 1] === count - 1);
      assert.ok(wrappedBack, `${where}: Shift+Tab wrapped from first (0) to last (${count - 1}) (${js(backward)})`);
    };

    try {
      for (const width of WIDTHS) {
        await screen(width);
        for (const [look, themeName] of Object.entries(THEMES)) {
          await setTheme(themeName);
          const at = `${width} px ${look}`;

          // --- Account sheet ---
          await site.evaluate(`location.hash = "#/songs"`);
          await until(`!!document.querySelector(".song-list")`, `${at}: My Songs`);
          await openSettings();
          const accountBtn = `[...document.querySelectorAll(".settings [role=group][aria-label=Account] button")].find((b) => b.textContent.trim() === "Account")`;
          await until(`!!${accountBtn}`, `${at}: Account button in Settings`);
          await site.evaluate(`${accountBtn}.focus(); ${accountBtn}.click()`);
          await until(`${signInSheet}?.dataset.step === "account"`, `${at}: Account sheet open`);
          await tabCycle(signInSheet, `${at} Account sheet`, 16);
          await key("Escape");
          await until(`!${signInSheet}`, `${at}: Account sheet closes on Escape`);
          await settle(100);
          assert.equal(
            await site.evaluate<boolean>(`document.activeElement === ${accountBtn}`),
            true,
            `${at}: Escape on Account sheet returns focus to Account button`,
          );
          await closeSettings();

          // --- New setlist dialog ---
          await site.evaluate(`location.hash = "#/setlists"`);
          await until(`!!document.querySelector(".setlists-new-btn")`, `${at}: + New setlist button`);
          await site.evaluate(`(() => { const b = document.querySelector(".setlists-new-btn"); b.focus(); b.click(); })()`);
          const builder = `document.querySelector(".setlist-builder[role=dialog]")`;
          await until(`!!${builder}?.querySelector("input")`, `${at}: New setlist dialog open`, 15000);
          await tabCycle(builder, `${at} New setlist dialog`, 10);
          await key("Escape");
          await until(`!${builder}`, `${at}: New setlist dialog closes on Escape`);
          await settle(100);
          assert.equal(
            await site.evaluate<boolean>(`document.activeElement === document.querySelector(".setlists-new-btn")`),
            true,
            `${at}: Escape on New setlist returns focus to + New setlist`,
          );
        }
      }
    } finally {
      // A case that failed with a dialog open must not fail the next one: an Account sheet left open takes New setlist's Escape.
      await site.evaluate(`document.querySelectorAll(".account-sheet .account-close, .setlist-builder .account-close").forEach((b) => b.click())`);
      await closeSettings();
      await setTheme("stage");
      await screen(390);
    }
  });

  // =========================================================================
  // 2. Visible length counters
  // =========================================================================
  await check("counter: all ten text fields show length counter from 80% and a limit message when full, inside the screen, at five widths in light and dark", async () => {
    const assertCounter = (name: string, r: Awaited<ReturnType<typeof probeCounter>>) => {
      assert.equal(r.shownBelow80, false, `${name}: no counter below 80% (${r.threshold - 1}/${r.max})`);
      assert.equal(r.shownAt80, true, `${name}: counter shows at 80% (${r.threshold}/${r.max})`);
      assert.equal(r.atMaxLen, r.max, `${name}: value stops at limit ${r.max}, got ${r.atMaxLen}`);
      assert.equal(r.shownAtMax, true, `${name}: counter shows ${r.max}/${r.max} at limit`);
      assert.equal(r.limitWords, true, `${name}: limit message shows at ${r.max}/${r.max}`);
      assert.equal(r.fits, "", `${name}: counter at ${r.max}/${r.max} fits (${r.fits})`);
    };

    assertCounter("Account display name (create)", accountNameCounter);

    try {
      for (const width of WIDTHS) {
        await screen(width);
        for (const [theme, themeName] of Object.entries(THEMES)) {
          await setTheme(themeName);
          const look = `${width} px ${theme}`;

          // New setlist name (limit 60), then the rename box on the setlist it makes (limit 60)
          await site.evaluate(`location.hash = "#/setlists"`);
          await until(`!!document.querySelector(".setlists-new-btn")`, `${look}: + New setlist`);
          await site.evaluate(`document.querySelector(".setlists-new-btn").click()`);
          const builder = `document.querySelector(".setlist-builder[role=dialog]")`;
          const nameBox = `${builder}.querySelector("input.setlist-builder-name")`;
          await until(`!!${builder}?.querySelector("input")`, `${look}: New setlist dialog`, 15000);
          assertCounter(`${look} New setlist name`, await probeCounter(builder, nameBox, 60));
          await clearAndType(nameBox, "Rename me");
          await site.evaluate(`${builder}.querySelector("form.account-form button[type=submit]").click()`);
          await until(`!!${builder} && !${builder}.querySelector("form.account-form") && ${nameBox}?.value === "Rename me"`, `${look}: the new setlist opens for editing`);
          assertCounter(`${look} Setlist rename`, await probeCounter(builder, nameBox, 60));
          await escapeDialog(builder, `${look}: New setlist`);

          // Song editor Title & Artist (limit 200), chart (limit 12000)
          await site.evaluate(`location.hash = "#/songs"`);
          const addBtn = `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ Add a song")`;
          await until(`!!${addBtn}`, `${look}: + Add a song`);
          await site.evaluate(`${addBtn}.click()`);
          const editor = `document.querySelector(".song-editor[role=dialog]")`;
          await until(`!!${editor}`, `${look}: Song editor`);
          const editorField = (label: string) => `[...${editor}.querySelectorAll("label")].find((l) => l.textContent.trim() === ${js(label)})?.control`;
          assertCounter(`${look} Song editor Title`, await probeCounter(editor, editorField("Title"), 200));
          assertCounter(`${look} Song editor Artist`, await probeCounter(editor, editorField("Artist"), 200));
          assertCounter(`${look} Song editor chart`, await probeCounter(editor, `${editor}.querySelector("textarea.song-editor-text")`, 12000));
          // Close song editor without saving
          await app.click("Cancel", editor);
          const ask = `${editor}?.querySelector(".song-editor-ask")`;
          if (await site.evaluate<boolean>(`!!${ask}`)) {
            await site.evaluate(`[...${ask}.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("Discard"))?.click()`);
          }
          await until(`!${editor}`, `${look}: Song editor closed`);

          // Gig plan fields (Gig name 60, Venue 120, Address 120, Notes 500)
          await site.evaluate(`location.hash = ${js(`#/band/${bandId}/plan/${planGigId}?setlist=${setlistId}`)}`);
          const planForm = `document.querySelector(".plan-gig .gig-plan")`;
          await until(`!!${planForm}`, `${look}: Gig plan form`, 15000);
          const planField = (label: string) => `[...${planForm}.querySelectorAll("label")].find((l) => l.textContent.trim() === ${js(label)})?.control`;
          assertCounter(`${look} Gig plan name`, await probeCounter(planForm, planField("Gig name"), 60));
          assertCounter(`${look} Gig plan Venue`, await probeCounter(planForm, planField("Venue"), 120));
          assertCounter(`${look} Gig plan Address`, await probeCounter(planForm, planField("Address"), 120));
          assertCounter(`${look} Gig plan Notes`, await probeCounter(planForm, planField("Notes"), 500));
          await app.click("Cancel", planForm);
          await until(`!${planForm}`, `${look}: Gig plan cancelled`);
        }
      }
    } finally {
      await setTheme("stage");
      await screen(390);
    }
  });

  // =========================================================================
  // 3. Tap target sizes (>= 44x44 px) on owned screens at 5 widths, light & dark
  // =========================================================================
  await check("tap size: every button, link and toggle on owned screens is at least 44x44 px at 360, 390, 768, 1024 and 1280 px in light and dark", async () => {
    const shortIn = (scopeSelector: string) =>
      site.evaluate<string[]>(`(() => {
        const scope = document.querySelector(${js(scopeSelector)});
        if (!scope) return ["missing scope " + ${js(scopeSelector)}];
        const els = [...scope.querySelectorAll("button, a[href], input[type=checkbox], input[type=radio], [role=switch], [role=radio]")];
        const bad = [];
        for (const el of els) {
          if (el.closest("[hidden]")) continue;
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") continue;
          if (!el.getClientRects().length) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 43.5 || r.height < 43.5) {
            const label = el.getAttribute("aria-label") || el.textContent.trim().slice(0, 30) || el.getAttribute("type") || el.tagName.toLowerCase();
            bad.push(el.tagName.toLowerCase() + "(" + label + ")=" + Math.round(r.width) + "x" + Math.round(r.height));
          }
        }
        return bad;
      })()`);

    const problems: string[] = [];
    const audit = async (where: string, selector: string) => {
      const bad = await shortIn(selector);
      if (bad.length) problems.push(`${where}: ${bad.join(", ")}`);
    };

    try {
      for (const width of WIDTHS) {
        await screen(width);
        for (const [look, themeName] of Object.entries(THEMES)) {
          await setTheme(themeName);
          const at = `${width} px ${look}`;

          // Settings + Account + Friends
          await site.evaluate(`location.hash = "#/songs"`);
          await until(`!!document.querySelector(".song-list")`, `${at}: My Songs`);
          await openSettings();
          await audit(`${at} Settings`, ".settings-panel");

          await app.click("Account", `document.querySelector(".settings [role=group][aria-label=Account]")`);
          await until(`${signInSheet}?.dataset.step === "account"`, `${at}: Account sheet`);
          await painted();
          await audit(`${at} Account`, ".account-sheet[data-step]");
          await key("Escape");
          await until(`!${signInSheet}`, `${at}: Account closed`);

          await app.click("Friends", `document.querySelector(".settings [role=group][aria-label=Account]")`);
          await until(`!!document.querySelector(".friends-sheet .friends-friends li")`, `${at}: Friends sheet`, 15000);
          await painted();
          await audit(`${at} Friends`, ".friends-sheet");
          await key("Escape");
          await until(`!document.querySelector(".friends-sheet")`, `${at}: Friends closed`);
          await closeSettings();

          // New setlist
          await site.evaluate(`location.hash = "#/setlists"`);
          await until(`!!document.querySelector(".setlists-new-btn")`, `${at}: + New setlist`);
          await site.evaluate(`document.querySelector(".setlists-new-btn").click()`);
          const builder = `document.querySelector(".setlist-builder[role=dialog]")`;
          await until(`!!${builder}`, `${at}: New setlist`, 15000);
          await painted();
          await audit(`${at} New setlist`, ".setlist-builder");
          await escapeDialog(builder, `${at}: New setlist`);

          // Gig plan
          await site.evaluate(`location.hash = ${js(`#/band/${bandId}/plan/${planGigId}?setlist=${setlistId}`)}`);
          await until(`!!document.querySelector(".plan-gig .gig-plan")`, `${at}: Gig plan`, 15000);
          await painted();
          await audit(`${at} Gig plan`, ".plan-gig");

          // Gig view
          await site.evaluate(`location.hash = ${js(`#/gig/${bandId}/${fridayGigId}`)}`);
          await until(`!!document.querySelector(${js(`.gig-view[data-gig="${fridayGigId}"]`)}) && !document.querySelector(".gig-view").textContent.includes("Loading")`, `${at}: Gig view`, 15000);
          await painted();
          await audit(`${at} Gig view`, ".gig-view");

          // Chat (DM room)
          await site.evaluate(`location.hash = ${js(`#/messages/${terryDm}`)}`);
          await until(`!!document.querySelector(${js(`.room[data-room="${terryDm}"] .chat-composer`)})`, `${at}: Chat room`, 15000);
          await painted();
          await audit(`${at} Chat`, ".room");
        }
      }
    } finally {
      await closeSettings();
      await setTheme("stage");
      await screen(390);
    }
    assert.deepEqual(problems, [], problems.slice(0, 8).join(" | "));
  });

  // =========================================================================
  // 4. Wide layout: Settings drawer (1280 & 1920) + Gig-plan form centered
  // =========================================================================
  await check("wide layout: settings drawer has no horizontal scroll or clipping and gig-plan form is not pinned left at 1280 and 1920 px in light and dark", async () => {
    const checkDrawerOverflow = () =>
      site.evaluate<{ pageWide: boolean; panelScroll: boolean; clipped: string[]; detail: string }>(`(() => {
        const panel = document.querySelector(".settings-panel");
        const pr = panel.getBoundingClientRect();
        const clipped = [];
        for (const el of panel.querySelectorAll("button, a, h2, h3, p, input, .settings-sample, .settings-step, .settings-line-row, .settings-pill")) {
          if (el.closest("[hidden]")) continue;
          const style = getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden" || !el.getClientRects().length) continue;
          const r = el.getBoundingClientRect();
          if (r.left < pr.left - 0.5 || r.right > pr.right + 0.5) {
            clipped.push((el.className || el.tagName.toLowerCase()) + "(" + Math.round(r.left) + ".." + Math.round(r.right) + " vs " + Math.round(pr.left) + ".." + Math.round(pr.right) + ")");
          }
        }
        return {
          pageWide: document.documentElement.scrollWidth > window.innerWidth + 0.5,
          panelScroll: panel.scrollWidth > panel.clientWidth + 0.5,
          clipped,
          detail: "page=" + document.documentElement.scrollWidth + "/" + window.innerWidth + " panel=" + panel.scrollWidth + "/" + panel.clientWidth,
        };
      })()`);

    try {
      for (const width of WIDE_WIDTHS) {
        await screen(width, 900);
        for (const [look, themeName] of Object.entries(THEMES)) {
          await setTheme(themeName);
          const at = `${width} px ${look}`;

          // Settings drawer at default and max text size
          await site.evaluate(`location.hash = "#/songs"`);
          await until(`!!document.querySelector(".song-list")`, `${at}: My Songs`);
          await openSettings();
          const defFit = await checkDrawerOverflow();
          assert.equal(defFit.pageWide, false, `${at} Settings (default): page overflow (${defFit.detail})`);
          assert.equal(defFit.panelScroll, false, `${at} Settings (default): drawer horizontal overflow (${defFit.detail})`);
          assert.deepEqual(defFit.clipped, [], `${at} Settings (default): clipped children`);

          // Bump text size to max and verify no horizontal scroll or clipping
          for (let i = 0; i < 10; i += 1) {
            const clicked = await site.evaluate<boolean>(`(() => { const b = document.querySelector(".settings-panel [aria-label='Larger text']"); if (!b || b.disabled) return false; b.click(); return true; })()`);
            if (!clicked) break;
          }
          await painted();
          const maxFit = await checkDrawerOverflow();
          assert.equal(maxFit.pageWide, false, `${at} Settings (max text): page overflow (${maxFit.detail})`);
          assert.equal(maxFit.panelScroll, false, `${at} Settings (max text): drawer horizontal overflow (${maxFit.detail})`);
          assert.deepEqual(maxFit.clipped, [], `${at} Settings (max text): clipped children`);
          // Restore default text size
          await site.evaluate(`localStorage.removeItem("leadSheetsTextScale")`);
          await closeSettings();

          // Gig-plan form not pinned left
          await site.evaluate(`location.hash = ${js(`#/band/${bandId}/plan/${planGigId}?setlist=${setlistId}`)}`);
          await until(`!!document.querySelector(".plan-gig .gig-plan")`, `${at}: Gig plan form`, 15000);
          await painted();
          const form = await site.evaluate<{ pageWide: boolean; left: number; right: number; width: number; inner: number }>(`(() => {
            const r = document.querySelector(".plan-gig .gig-plan").getBoundingClientRect();
            return { pageWide: document.documentElement.scrollWidth > window.innerWidth + 0.5, left: r.left, right: r.right, width: r.width, inner: window.innerWidth };
          })()`);
          assert.equal(form.pageWide, false, `${at} Gig plan: no sideways scroll`);
          assert.ok(form.left > 100, `${at} Gig plan: form is not pinned to the left edge (left=${Math.round(form.left)})`);
          const rightMargin = form.inner - form.right;
          assert.ok(Math.abs(form.left - rightMargin) <= 24, `${at} Gig plan: form is balanced (left=${Math.round(form.left)}, right=${Math.round(rightMargin)})`);
        }
      }
    } finally {
      await closeSettings();
      await setTheme("stage");
      await screen(390);
    }
  });

  // =========================================================================
  // 5. Non-member gig link: denial only, never Get ready
  // =========================================================================
  await check("non-member: opening a gig link as a non-member shows only the denial and never Get ready at five widths in light and dark", async () => {
    try {
      for (const width of WIDTHS) {
        await screen(width);
        for (const [look, themeName] of Object.entries(THEMES)) {
          await setTheme(themeName);
          const at = `${width} px ${look}`;
          await site.evaluate(`location.hash = "#/songs"`);
          await until(`!!document.querySelector(".song-list")`, `${at}: My Songs`);

          // Watch every DOM mutation from the moment we navigate to the gig link
          await site.evaluate(`(() => {
            window.__sawGetReady = false;
            window.__gigWatch?.disconnect();
            const scan = () => {
              const view = document.querySelector(".gig-view");
              if (!view) return;
              if (view.textContent.includes("Getting this gig ready") || [...view.querySelectorAll("button")].some((b) => b.textContent.trim() === "Get ready")) {
                window.__sawGetReady = true;
              }
            };
            window.__gigWatch = new MutationObserver(scan);
            window.__gigWatch.observe(document.body, { childList: true, subtree: true, characterData: true });
          })()`);

          await site.evaluate(`location.hash = ${js(`#/gig/${secretBandId}/${secretGigId}`)}`);
          await until(`!!document.querySelector(${js(`.gig-view[data-gig="${secretGigId}"] [role=alert]`)})`, `${at}: non-member denial`, 15000);
          await settle(250);

          const seen = await site.evaluate<{ sawGetReady: boolean; alert: string; fullText: string; buttons: string[]; links: string[]; pageWide: boolean }>(`(() => {
            window.__gigWatch?.disconnect();
            const view = document.querySelector(".gig-view");
            return {
              sawGetReady: !!window.__sawGetReady,
              alert: view?.querySelector("[role=alert]")?.textContent.trim() ?? "",
              fullText: view?.textContent ?? "",
              buttons: [...(view?.querySelectorAll("button") ?? [])].map((b) => b.textContent.trim()),
              links: [...(view?.querySelectorAll("a") ?? [])].map((a) => a.textContent.trim()),
              pageWide: document.documentElement.scrollWidth > window.innerWidth + 0.5,
            };
          })()`);

          assert.equal(seen.sawGetReady, false, `${at}: Get ready never flashed for non-member`);
          assert.match(seen.alert, /not in this band/i, `${at}: denial message shown (${js(seen.alert)})`);
          assert.ok(!seen.fullText.includes("Get ready") && !seen.fullText.includes("Getting this gig ready"), `${at}: no Get ready text`);
          assert.deepEqual(seen.buttons, [], `${at}: denial only, no buttons (${js(seen.buttons)})`);
          assert.deepEqual(seen.links, [], `${at}: denial only, no Back to the band link (${js(seen.links)})`);
          assert.equal(seen.pageWide, false, `${at}: no sideways overflow`);
        }
      }
    } finally {
      await setTheme("stage");
      await screen(390);
    }
  });

  // =========================================================================
  // 6. Chat and DM input accessible names + DM header names the other person
  // =========================================================================
  await check("input names: chat and DM inputs have accessible names and the DM header names the other person at five widths in light and dark", async () => {
    const assertAccessibleComposer = async (scopeSelector: string, where: string) => {
      const domCheck = await site.evaluate<{ found: boolean; ariaLabel: string; visibleLabels: string[] }>(`(() => {
        const box = document.querySelector(${js(`${scopeSelector} .chat-composer textarea`)});
        if (!box) return { found: false, ariaLabel: "", visibleLabels: [] };
        const visibleLabels = [...(box.labels ?? [])]
          .filter((l) => !l.hidden && getComputedStyle(l).display !== "none" && getComputedStyle(l).visibility !== "hidden" && l.textContent.trim().length > 0)
          .map((l) => l.textContent.trim());
        return { found: true, ariaLabel: (box.getAttribute("aria-label") ?? "").trim(), visibleLabels };
      })()`);
      assert.equal(domCheck.found, true, `${where}: composer textarea exists`);
      assert.ok(
        domCheck.ariaLabel.length > 0 || domCheck.visibleLabels.length > 0,
        `${where}: textarea has non-hidden label or aria-label (got aria-label=${js(domCheck.ariaLabel)}, labels=${js(domCheck.visibleLabels)})`,
      );

      // Verify real Chrome Accessibility Tree computed name
      const doc = (await site.send("DOM.getDocument", { depth: 1 })) as { root: { nodeId: number } };
      const q = (await site.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: `${scopeSelector} .chat-composer textarea` })) as { nodeId: number };
      assert.ok(q.nodeId > 0, `${where}: DOM nodeId for textarea`);
      const ax = (await site.send("Accessibility.getPartialAXTree", { nodeId: q.nodeId, fetchRelatives: false })) as {
        nodes: { name?: { value?: string } }[];
      };
      const axName = ax.nodes?.[0]?.name?.value?.trim() ?? "";
      assert.ok(axName.length > 0, `${where}: Chrome AX tree computed name is non-empty (${js(axName)})`);
    };

    // Start in standalone band room so route.name is already "room", then open a brand-new DM with Ann
    // (simulating room->room navigation where useInbox does not re-fetch on screen change).
    await site.evaluate(`location.hash = ${js(`#/messages/${bandId}`)}`);
    await until(`!!document.querySelector(${js(`.room[data-room="${bandId}"] .chat-composer textarea`)})`, "standalone band room", 15000);
    const annDm = (await appCalls("/api/chat/dm", { userId: ann.userId })).body.roomId as string;
    assert.ok(annDm.startsWith("dm_"), `Ann DM created (${annDm})`);

    try {
      for (const width of WIDTHS) {
        await screen(width);
        for (const [look, themeName] of Object.entries(THEMES)) {
          await setTheme(themeName);
          const at = `${width} px ${look}`;

          // Inline band chat
          await site.evaluate(`location.hash = ${js(`#/band/${bandId}?s=chat`)}`);
          await until(`!!document.querySelector(".band-page .room .chat-composer textarea")`, `${at}: inline band chat`, 15000);
          await painted();
          await assertAccessibleComposer(".band-page .room", `${at} inline band chat`);

          // Standalone band room -> direct jump to Ann's DM (tests fresh DM header without inbox reload)
          await site.evaluate(`location.hash = ${js(`#/messages/${bandId}`)}`);
          await until(`!!document.querySelector(${js(`.room[data-room="${bandId}"] .chat-composer textarea`)})`, `${at}: band room`, 15000);
          await assertAccessibleComposer(`.room[data-room="${bandId}"]`, `${at} band room`);

          await site.evaluate(`location.hash = ${js(`#/messages/${annDm}`)}`);
          await until(`!!document.querySelector(${js(`.room[data-room="${annDm}"] .chat-composer textarea`)})`, `${at}: Ann DM room`, 15000);
          await settle(300);
          await assertAccessibleComposer(`.room[data-room="${annDm}"]`, `${at} Ann DM`);
          const annHeading = await site.evaluate<string>(`document.querySelector(${js(`.room[data-room="${annDm}"] .room-top h2`)})?.textContent.trim() ?? ""`);
          assert.equal(annHeading, "Ann Horn", `${at}: Ann DM header names Ann Horn, not ${js(annHeading)}`);

          // Terry's DM room
          await site.evaluate(`location.hash = ${js(`#/messages/${terryDm}`)}`);
          await until(`!!document.querySelector(${js(`.room[data-room="${terryDm}"] .chat-composer textarea`)})`, `${at}: Terry DM room`, 15000);
          await settle(200);
          await assertAccessibleComposer(`.room[data-room="${terryDm}"]`, `${at} Terry DM`);
          const terryHeading = await site.evaluate<string>(`document.querySelector(${js(`.room[data-room="${terryDm}"] .room-top h2`)})?.textContent.trim() ?? ""`);
          assert.equal(terryHeading, "Terry Bass", `${at}: Terry DM header names Terry Bass, not ${js(terryHeading)}`);
        }
      }
    } finally {
      await setTheme("stage");
      await screen(390);
    }
  });

  // =========================================================================
  // 7. High-contrast borders on Plan gig controls (regression for check:ux-theme-sweep)
  // =========================================================================
  await check("high contrast borders: every visible control on Plan gig keeps a 2 px border and >= 44 px hit box in high contrast at 390, 768 and 1280 px", async () => {
    const problems: string[] = [];
    try {
      await site.evaluate(`location.hash = ${js(`#/band/${bandId}/plan/${planGigId}?setlist=${setlistId}`)}`);
      await until(`!!document.querySelector(".plan-gig .gig-plan")`, "Gig plan form for high contrast", 15000);
      await setTheme("contrast");
      for (const width of [390, 768, 1280]) {
        await screen(width);
        const found = await site.evaluate<string[]>(`(() => {
          const scope = document.querySelector(".plan-gig");
          if (!scope) return ["missing .plan-gig"];
          const controls = [...scope.querySelectorAll('button, input:not([type="hidden"]), select, textarea, [role="button"]:not(button), [role="switch"]:not(button)')];
          const bad = [];
          for (const el of controls) {
            if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
            const box = el.getBoundingClientRect();
            if (box.width <= 1 || box.height <= 1) continue;
            const style = getComputedStyle(el);
            const sides = ["Top", "Right", "Bottom", "Left"].filter((side) => parseFloat(style["border" + side + "Width"]) < 2 || style["border" + side + "Style"] === "none");
            const label = (el.getAttribute("aria-label") || el.textContent.trim() || el.getAttribute("type") || el.tagName.toLowerCase()).slice(0, 30);
            if (sides.length) bad.push("border:" + el.tagName.toLowerCase() + "(" + label + ")");
            if (el.matches("button, input[type=checkbox], input[type=radio]") && (box.width < 43.5 || box.height < 43.5)) {
              bad.push("size:" + el.tagName.toLowerCase() + "(" + label + ")=" + Math.round(box.width) + "x" + Math.round(box.height));
            }
          }
          return bad;
        })()`);
        if (found.length) problems.push(`@${width}: ${found.join(", ")}`);
      }
    } finally {
      await setTheme("stage");
      await screen(390);
    }
    assert.deepEqual(problems, [], problems.join(" | "));
  });

  // =========================================================================
  // 8. Gig link when gig/open cannot answer: a member keeps Get ready, a non-member hears the denial when the signal returns
  // =========================================================================
  await check("gig unreachable: a member with no pack keeps Get ready offline, after reconnecting and on a 503, never a bare page, and a non-member gets the denial as the signal returns", async () => {
    await site.send("Network.enable");
    const offline = (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const failing = (paths: Record<string, "offline" | number>) => site.evaluate(`sessionStorage.setItem("a11yFail", ${js(js(paths))})`);
    const offGigId = (
      await terry.call("/api/bands/gig/plan", { bandId, setlistId, gigId: newGigId(), name: "Rain Date", date: dayFromNow(4), lineup: [terry.userId, sam.userId], leader: terry.userId })
    ).body.gig.gigId as string;
    const view = `document.querySelector(${js(`.gig-view[data-gig="${offGigId}"]`)})`;
    const getReady = `[...(${view}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Get ready")`;
    /** Opens the gig from My Songs and records every moment its page shows neither Loading, nor Get ready, nor a denial. */
    const openWatched = async (band: string, gigId: string) => {
      await site.evaluate(`location.hash = "#/songs"`);
      await until(`!!document.querySelector(".song-list")`, "My Songs");
      await site.evaluate(`(() => {
        window.__bare = [];
        window.__gigWatch?.disconnect();
        const scan = () => {
          const view = document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)});
          if (!view) return;
          const ready = [...view.querySelectorAll("button")].some((b) => b.textContent.trim() === "Get ready");
          if (!ready && !view.textContent.includes("Loading") && !view.querySelector("[role=alert]")) window.__bare.push(view.textContent.trim().slice(0, 60));
        };
        window.__gigWatch = new MutationObserver(scan);
        window.__gigWatch.observe(document.body, { childList: true, subtree: true, characterData: true });
      })()`);
      await site.evaluate(`location.hash = ${js(`#/gig/${band}/${gigId}`)}`);
    };
    const bare = () => site.evaluate<string[]>(`window.__bare`);

    try {
      // Load the gig screen once with a signal, so going offline later cannot stop the app's own files.
      await site.evaluate(`location.hash = ${js(`#/gig/${bandId}/${fridayGigId}`)}`);
      await until(`!!document.querySelector(${js(`.gig-view[data-gig="${fridayGigId}"]`)})`, "the gig screen loaded online", 15000);

      await offline(true);
      await until(`!navigator.onLine`, "the phone offline");
      await openWatched(bandId, offGigId);
      await until(`${getReady} && ${view}.textContent.includes("Needs a connection")`, "offline: Needs a connection and Get ready", 6000);
      await settle(2000);
      assert.equal(await site.evaluate<boolean>(getReady), true, "offline: Get ready still shows 2 s later");
      await offline(false);
      await until(`navigator.onLine`, "the phone online");
      await settle(1500);
      assert.equal(await site.evaluate<boolean>(getReady), true, "back online: Get ready shows 1.5 s after reconnecting");
      assert.deepEqual(await bare(), [], "offline and reconnect: the gig page is never bare");

      await failing({ "/api/bands/gig/open": 503 });
      await openWatched(bandId, offGigId);
      await until(getReady, "503: Get ready", 6000);
      await settle(1500);
      assert.equal(await site.evaluate<boolean>(getReady), true, "503: Get ready still shows 1.5 s later");
      assert.deepEqual(await bare(), [], "503: the gig page is never bare");
      await failing({});

      await offline(true);
      await until(`!navigator.onLine`, "the phone offline for the non-member");
      await openWatched(secretBandId, secretGigId);
      await until(`!!document.querySelector(${js(`.gig-view[data-gig="${secretGigId}"]`)})`, "offline non-member: gig screen", 6000);
      await settle(500);
      await offline(false);
      await until(`!!document.querySelector(${js(`.gig-view[data-gig="${secretGigId}"] [role=alert]`)})`, "non-member: the denial within 4 s of the signal returning", 4000);
    } finally {
      await failing({});
      await offline(false);
      await site.evaluate(`window.__gigWatch?.disconnect()`);
    }
  });

  // =========================================================================
  // 9. DM header when the chat list cannot be read: the other person's name from the messages, else "Chat"
  // =========================================================================
  await check("dm header fallback: with the chat list unreadable the DM header names the sender from the messages, and a DM with no messages reads Chat", async () => {
    const heading = (roomId: string) => site.evaluate<string>(`document.querySelector(${js(`.room[data-room="${roomId}"] .room-top h2`)})?.textContent.trim() ?? ""`);
    /** A hash-only Page.navigate stays in the same document and keeps the inbox already read, so reload for real. */
    const openRoom = async (roomId: string) => {
      await site.evaluate(`location.hash = ${js(`#/messages/${roomId}`)}; window.__beforeReload = true`);
      await site.send("Page.reload", {});
      await until(`!window.__beforeReload && !!document.querySelector(${js(`.room[data-room="${roomId}"] .chat-composer textarea`)})`, `room ${roomId} after a reload`, 15000);
    };
    try {
      await site.evaluate(`sessionStorage.setItem("a11yFail", ${js(js({ "/api/chat": "offline" }))})`);
      await openRoom(terryDm);
      await until(`${js("Terry Bass")} === document.querySelector(${js(`.room[data-room="${terryDm}"] .room-top h2`)})?.textContent.trim()`, "Terry DM header", 8000).catch(() => {});
      const terryHeading = await heading(terryDm);
      assert.equal(terryHeading, "Terry Bass", `chat list unreadable: Terry's DM header names Terry from the messages, not ${js(terryHeading)}`);
      const annDm = (await appCalls("/api/chat/dm", { userId: ann.userId })).body.roomId as string;
      await openRoom(annDm);
      await settle(1000);
      const annHeading = await heading(annDm);
      assert.equal(annHeading, "Chat", `chat list unreadable, no messages: the DM header reads Chat, not ${js(annHeading)}`);
    } finally {
      await site.evaluate(`sessionStorage.removeItem("a11yFail")`);
      await site.send("Page.navigate", { url: `${origin}/#/songs` });
      await until(`!!document.querySelector(".song-list")`, "My Songs after the DM header case", 15000);
    }
  });

  const errors = await app.errors();
  assert.deepEqual(errors, [], `no page errors in run (${js(errors.slice(0, 5))})`);
} catch (error) {
  failed += 1;
  console.log(`FAIL the run stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  await site.close();
  await worker.dispose();
}

if (failed) {
  console.log(`check:a11y-bundle: ${failed} failed`);
  process.exit(1);
}
console.log("check:a11y-bundle: all passed");
