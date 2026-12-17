import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { fileURLToPath } from "node:url";
import { appPage } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { settle, SETTLE_CAP_MS } from "./settle.ts";

/**
 * check:setlist-tap-guard — fast double and triple taps (60 to 250 ms apart) on Save, Add,
 * + Add songs, and Delete setlist in the setlist builder never open Delete setlist, reach
 * Yes, delete, open Share / Show code, or create duplicates, while real two-step delete
 * still works. Tap points are measured from live element bounding boxes across 360, 390,
 * 768, 1024, and 1280 px viewports in light ("day") and dark ("stage") themes.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const SCREENS: readonly { label: string; width: number; height: number; mobile: boolean }[] = [
  { label: "360x780", width: 360, height: 780, mobile: true },
  { label: "390x844", width: 390, height: 844, mobile: true },
  { label: "768x1024", width: 768, height: 1024, mobile: true },
  { label: "1024x768", width: 1024, height: 768, mobile: false },
  { label: "1280x800", width: 1280, height: 800, mobile: false },
];
const THEMES = ["day", "stage"] as const;
const TAP_GAPS_MS = [60, 80, 250] as const;

const TEST_ACCOUNT = {
  userId: "u-tap-guard",
  displayName: "Tap Guard",
  handle: "tapguard",
  ways: [],
};

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

type StoredSetlist = { id: number; name: string; songIds?: number[]; songRefs?: string[] };
type StoredLibrary = { songs: { id: number; chordpro?: string; title?: string }[]; setlists: StoredSetlist[] };
type Box = { x: number; y: number; left: number; top: number; right: number; bottom: number; width: number; height: number };

type WatchState = {
  sawDeleteConfirm: boolean;
  sawYesDelete: boolean;
  sawShareView: boolean;
  sawShowCode: boolean;
  sawPickerAfterReturn: boolean;
};

const boxesOverlap = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

let signedInApi = false;
let apiBase = "";
let apiServer: Server | null = null;
let site: Site | null = null;

try {
  apiServer = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (path === "/api/me") return reply(200, { account: signedInApi ? TEST_ACCOUNT : null });
    if (path === "/api/bands") return reply(200, { bands: signedInApi ? [{ bandId: "band_TapGuard000000000000", name: "Porch Band" }] : [] });
    if (path === "/api/bands/library") return reply(200, { songs: [], setlists: [], aliases: {} });
    if (path === "/api/bands/gig/live") return reply(200, { gigs: [] });
    if (path === "/api/chat") return reply(200, { chats: [] });
    if (path.startsWith("/api/backup")) return reply(200, { rev: 0, rows: [], counts: {} });
    return reply(200, { ok: true });
  });
  await new Promise<void>((resolve) => apiServer!.listen(0, "127.0.0.1", resolve));
  const addr = apiServer.address();
  apiBase = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;

  site = await openSite(
    root,
    "check-setlist-tap-guard",
    () => apiBase,
    process.platform === "win32" ? ["--no-sandbox"] : [],
  );
  // signin-wall setup flip: the stub /api/me answers with no accountRequired field, so a fresh profile starts as a phone whose server said "0".
  await site.send("Page.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: 'try { if (localStorage.getItem("leadSheetsAccountRequired") === null) localStorage.setItem("leadSheetsAccountRequired", "0"); } catch {}' });
} catch (error) {
  console.log(`FAIL setup: app did not start (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  await site?.close();
  apiServer?.close();
  process.exit(1);
}

try {
  const s = site;
  const app = await appPage(s);
  const origin = s.origin.replace("127.0.0.1", "localhost");
  await s.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  const BUILDER = ".setlist-builder[role=dialog]";
  const SETLISTS = "section.setlist";
  const steady = (selector: string, capMs = 150) => settle(s.evaluate, selector, { capMs });

  const setViewport = async (screen: (typeof SCREENS)[number]) => {
    await s.send("Emulation.setDeviceMetricsOverride", {
      width: screen.width,
      height: screen.height,
      deviceScaleFactor: screen.mobile ? 2 : 1,
      mobile: screen.mobile,
    });
    await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };

  const setTheme = async (theme: (typeof THEMES)[number]) => {
    await s.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
    await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };

  const readLibrary = async (): Promise<StoredLibrary> =>
    s.evaluate<StoredLibrary>(`JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || '{"songs":[],"setlists":[]}')`);

  const setlistsNamed = async (name: string) => {
    const lib = await readLibrary();
    return lib.setlists.filter((item) => item.name === name);
  };

  const goSetlists = async () => {
    await s.evaluate(`location.hash = "#/setlists"`);
    await app.until(`location.hash === "#/setlists" && !!document.querySelector(".setlists-new-btn")`, "Setlists screen");
    await steady(".setlists-new-btn", 120);
  };

  const closeDialogs = async () => {
    for (let i = 0; i < 4; i += 1) {
      const open = await s.evaluate<boolean>(`!!document.querySelector("[role=dialog]")`);
      if (!open) return;
      await s.evaluate(`document.querySelector('[role=dialog] [aria-label="Close"]')?.click()`);
      await sleep(80);
    }
    await app.until(`!document.querySelector("[role=dialog]")`, "dialogs closed");
  };

  const openNewBuilder = async () => {
    await closeDialogs();
    await goSetlists();
    const clicked = await s.evaluate<boolean>(`(() => {
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ New setlist");
      btn?.click();
      return !!btn;
    })()`);
    assert.ok(clicked, "+ New setlist button exists");
    await app.until(`!!document.querySelector(".setlist-builder[role=dialog]")`, "New setlist dialog");
    await steady(BUILDER, SETTLE_CAP_MS);
  };

  const openBuilderFor = async (name: string) => {
    await closeDialogs();
    await goSetlists();
    const clicked = await s.evaluate<boolean>(`(() => {
      const sec = [...document.querySelectorAll("section.setlist")].find((el) => el.getAttribute("aria-label") === ${js(name)});
      const btn = sec?.querySelector(".setlist-head button");
      if (!btn || btn.textContent.trim() !== ${js(name)}) return false;
      btn.click();
      return true;
    })()`);
    assert.ok(clicked, `setlist button ${js(name)} exists`);
    await app.until(`!!document.querySelector(".setlist-builder[role=dialog]")`, `builder dialog for ${name}`);
    await steady(BUILDER, SETTLE_CAP_MS);
  };

  const setInputValue = async (selector: string, value: string) => {
    await s.evaluate(`(() => {
      const el = document.querySelector(${js(selector)});
      if (!el) throw new Error("missing input " + ${js(selector)});
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${js(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await sleep(30);
  };

  const buttonBox = async (label: string): Promise<Box> => {
    await steady(BUILDER, SETTLE_CAP_MS);
    const box = await s.evaluate<Box | null>(`(() => {
      const dlg = document.querySelector(".setlist-builder[role=dialog]");
      if (!dlg) return null;
      const btn = [...dlg.querySelectorAll("button")].find((b) => b.textContent.trim() === ${js(label)} && !b.disabled && b.getClientRects().length > 0);
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    })()`);
    assert.ok(box, `button ${js(label)} is visible in the builder`);
    assert.ok(box.width >= 43.5 && box.height >= 43.5, `button ${js(label)} is >= 44x44 px (got ${box.width.toFixed(1)}x${box.height.toFixed(1)})`);
    return box;
  };

  const tapTouch = async (x: number, y: number, id = 1) => {
    const rx = Math.round(x);
    const ry = Math.round(y);
    await s.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: rx, y: ry, id, radiusX: 8, radiusY: 8, force: 1 }],
    });
    await sleep(16);
    await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };

  const multiTap = async (x: number, y: number, count: number, gapMs: number) => {
    for (let i = 0; i < count; i += 1) {
      await tapTouch(x, y, i + 1);
      if (i + 1 < count) await sleep(gapMs);
    }
    await sleep(120);
  };

  const startWatch = async (watchPickerAfterReturn = false) => {
    await s.evaluate(`(() => {
      window.__tapGuardObs?.disconnect();
      const state = {
        sawDeleteConfirm: false,
        sawYesDelete: false,
        sawShareView: false,
        sawShowCode: false,
        sawPickerAfterReturn: false,
        leftPicker: ${js(!watchPickerAfterReturn)},
      };
      const sample = () => {
        if (document.querySelector(".setlist-builder-confirm")) state.sawDeleteConfirm = true;
        if ([...document.querySelectorAll(".setlist-builder button")].some((b) => b.textContent.trim() === "Yes, delete")) state.sawYesDelete = true;
        if (document.querySelector(".setlist-builder-share-view")) state.sawShareView = true;
        if (document.querySelector(".setlist-code-sheet")) state.sawShowCode = true;
        const hasPicker = !!document.querySelector(".setlist-picker");
        if (!hasPicker) state.leftPicker = true;
        else if (state.leftPicker && ${js(watchPickerAfterReturn)}) state.sawPickerAfterReturn = true;
      };
      window.__tapGuardState = state;
      window.__tapGuardSample = sample;
      window.__tapGuardObs = new MutationObserver(sample);
      window.__tapGuardObs.observe(document.body, { childList: true, subtree: true, attributes: true });
    })()`);
  };

  const stopWatch = async (): Promise<WatchState> =>
    s.evaluate<WatchState>(`(() => {
      window.__tapGuardSample?.();
      window.__tapGuardObs?.disconnect();
      const st = window.__tapGuardState || {};
      return {
        sawDeleteConfirm: !!st.sawDeleteConfirm,
        sawYesDelete: !!st.sawYesDelete,
        sawShareView: !!st.sawShareView,
        sawShowCode: !!st.sawShowCode,
        sawPickerAfterReturn: !!st.sawPickerAfterReturn,
      };
    })()`);

  const tickFirstAvailableSong = async (): Promise<string> => {
    const title = await s.evaluate<string>(`(() => {
      const box = [...document.querySelectorAll('.setlist-picker-row input[type="checkbox"]')].find((el) => !el.disabled && !el.checked);
      if (!box) return "";
      box.click();
      return box.closest(".setlist-picker-row")?.querySelector(".song-title")?.textContent?.trim() ?? "";
    })()`);
    assert.ok(title, "an unticked song in the picker");
    await sleep(40);
    return title;
  };

  const builderTitles = () =>
    s.evaluate<string[]>(`[...document.querySelectorAll(".setlist-builder [data-builder-row] .song-title")].map((el) => el.textContent.trim())`);

  const assertBuilderFits = async (context: string) => {
    const audit = await s.evaluate<{ small: string[]; pageW: number; innerW: number }>(`(() => {
      const dlg = document.querySelector(".setlist-builder[role=dialog]");
      const small = [];
      for (const el of dlg?.querySelectorAll("button, input, a") ?? []) {
        if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue;
        const r = el.getBoundingClientRect();
        if (r.height < 43.5 || r.width < 43.5) {
          small.push((el.textContent.trim() || el.getAttribute("aria-label") || el.tagName) + ":" + Math.round(r.width) + "x" + Math.round(r.height));
        }
      }
      return { small, pageW: document.documentElement.scrollWidth, innerW: innerWidth };
    })()`);
    assert.deepEqual(audit.small, [], `${context}: every builder control >= 44x44 px (${js(audit.small)})`);
    assert.ok(audit.pageW <= audit.innerW + 0.5, `${context}: no sideways overflow (${audit.pageW} > ${audit.innerW})`);
  };

  let seq = 0;

  const runSweep = async (mode: "signed-out" | "signed-in") => {
    for (const screen of SCREENS) {
      await setViewport(screen);
      for (const theme of THEMES) {
        await setTheme(theme);
        const ctx = `${mode} ${screen.label} ${theme}`;
        const saveGaps: number[] =
          (screen.width === 360 || screen.width === 1280) && theme === "day" ? [...TAP_GAPS_MS] : [80];

        for (const gapMs of saveGaps) {
          for (const taps of [2, 3] as const) {
            seq += 1;
            const name = `TapSave ${seq}`;
            await openNewBuilder();
            await assertBuilderFits(`${ctx} new`);
            await setInputValue('.setlist-builder input[aria-label="Setlist name"]', name);
            const saveBox = await buttonBox("Save");

            await startWatch(true);
            await multiTap(saveBox.x, saveBox.y, taps, gapMs);
            const watched = await stopWatch();

            assert.equal(watched.sawDeleteConfirm, false, `${ctx} Save x${taps} (${gapMs}ms): delete ask never opened`);
            assert.equal(watched.sawYesDelete, false, `${ctx} Save x${taps} (${gapMs}ms): Yes, delete never reached`);
            assert.equal(watched.sawShareView, false, `${ctx} Save x${taps} (${gapMs}ms): Share never opened`);
            assert.equal(watched.sawShowCode, false, `${ctx} Save x${taps} (${gapMs}ms): Show code never opened`);
            assert.equal(watched.sawPickerAfterReturn, false, `${ctx} Save x${taps} (${gapMs}ms): picker did not open`);

            const matches = await setlistsNamed(name);
            assert.equal(matches.length, 1, `${ctx} Save x${taps} (${gapMs}ms): exactly 1 setlist exists (got ${matches.length})`);
            const heading = await s.evaluate<string>(`document.querySelector(".setlist-builder h2")?.textContent?.trim() ?? ""`);
            assert.equal(heading, name, `${ctx} Save x${taps} (${gapMs}ms): builder stays on ${js(name)} (got ${js(heading)})`);
            await assertBuilderFits(`${ctx} songs after Save`);

            // Add in picker: double and triple tap at the measured Add button box
            const beforeTitles = await builderTitles();
            const addSongsBox = await buttonBox("+ Add songs");
            await tapTouch(addSongsBox.x, addSongsBox.y);
            await app.until(`!!document.querySelector(".setlist-picker")`, `${ctx}: picker opens`);
            const pickedTitle = await tickFirstAvailableSong();
            const addBox = await buttonBox("Add");

            await startWatch(true);
            await multiTap(addBox.x, addBox.y, taps, gapMs);
            const addWatched = await stopWatch();

            assert.equal(addWatched.sawDeleteConfirm, false, `${ctx} Add x${taps} (${gapMs}ms): delete ask never opened`);
            assert.equal(addWatched.sawYesDelete, false, `${ctx} Add x${taps} (${gapMs}ms): Yes, delete never reached`);
            assert.equal(addWatched.sawShareView, false, `${ctx} Add x${taps} (${gapMs}ms): Share never opened`);
            assert.equal(addWatched.sawShowCode, false, `${ctx} Add x${taps} (${gapMs}ms): Show code never opened`);
            assert.equal(addWatched.sawPickerAfterReturn, false, `${ctx} Add x${taps} (${gapMs}ms): picker did not re-open`);
            assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".setlist-picker")`), false, `${ctx} Add x${taps} (${gapMs}ms): returned to songs view`);

            const afterTitles = await builderTitles();
            assert.deepEqual(
              afterTitles,
              [...beforeTitles, pickedTitle],
              `${ctx} Add x${taps} (${gapMs}ms): song added once (got ${js(afterTitles)})`,
            );
            assert.equal((await setlistsNamed(name)).length, 1, `${ctx} Add x${taps} (${gapMs}ms): setlist still exists`);

            // At 80ms on the 3-tap iteration, also verify + Add songs and Delete setlist separation & fast taps
            if (gapMs === 80 && taps === 3) {
              for (const addSongsTaps of [2, 3] as const) {
                const plusBox = await buttonBox("+ Add songs");
                await startWatch(false);
                await multiTap(plusBox.x, plusBox.y, addSongsTaps, 80);
                const plusWatched = await stopWatch();
                assert.equal(plusWatched.sawDeleteConfirm, false, `${ctx} +Add songs x${addSongsTaps}: delete ask never opened`);
                assert.equal(plusWatched.sawYesDelete, false, `${ctx} +Add songs x${addSongsTaps}: Yes, delete never reached`);
                assert.equal(plusWatched.sawShareView, false, `${ctx} +Add songs x${addSongsTaps}: Share never opened`);
                assert.equal(plusWatched.sawShowCode, false, `${ctx} +Add songs x${addSongsTaps}: Show code never opened`);
                assert.equal((await setlistsNamed(name)).length, 1, `${ctx} +Add songs x${addSongsTaps}: setlist still exists`);
                const backBtn = await s.evaluate<boolean>(`(() => { const b = document.querySelector('.setlist-builder [aria-label="Back"]'); b?.click(); return !!b; })()`);
                assert.ok(backBtn, `${ctx}: Back returns from picker`);
                await app.until(`!document.querySelector(".setlist-picker")`, `${ctx}: returned from picker`);
                await steady(BUILDER, 120);
              }

              // Confirm Delete setlist box never overlaps Yes, delete box, and fast taps at Delete never delete
              const delBox = await buttonBox("Delete setlist");
              await tapTouch(delBox.x, delBox.y);
              await app.until(`!!document.querySelector(".setlist-builder-confirm")`, `${ctx}: delete confirm opens`);
              const yesBox = await buttonBox("Yes, delete");
              assert.equal(
                boxesOverlap(delBox, yesBox),
                false,
                `${ctx}: Delete setlist (${delBox.left.toFixed(0)}..${delBox.right.toFixed(0)}) does not overlap Yes, delete (${yesBox.left.toFixed(0)}..${yesBox.right.toFixed(0)})`,
              );
              const keepBox = await buttonBox("Keep");
              await tapTouch(keepBox.x, keepBox.y);
              await app.until(`!document.querySelector(".setlist-builder-confirm")`, `${ctx}: Keep returns to songs`);
              await steady(BUILDER, 120);

              for (const delTaps of [2, 3] as const) {
                const delBox2 = await buttonBox("Delete setlist");
                await multiTap(delBox2.x, delBox2.y, delTaps, 80);
                assert.equal((await setlistsNamed(name)).length, 1, `${ctx} Delete setlist x${delTaps}: setlist still exists`);
                const inConfirm = await s.evaluate<boolean>(`!!document.querySelector(".setlist-builder-confirm")`);
                if (inConfirm) {
                  const keepBox2 = await buttonBox("Keep");
                  await tapTouch(keepBox2.x, keepBox2.y);
                  await app.until(`!document.querySelector(".setlist-builder-confirm")`, `${ctx}: Keep returns to songs`);
                  await steady(BUILDER, 120);
                }
              }
            }

            await closeDialogs();
          }
        }
      }
    }
  };

  // Navigate and load initial library (signed out first)
  await s.send("Page.navigate", { url: `${origin}/#/setlists` });
  await app.library();
  await setViewport(SCREENS[0]);
  await setTheme("day");

  // ---------------------------------------------------------------- Case 1: Happy path
  await check("happy: Save makes one setlist and Add adds picked songs once", async () => {
    const name = "Happy Guard Set";
    await openNewBuilder();
    await setInputValue('.setlist-builder input[aria-label="Setlist name"]', name);
    const saveBox = await buttonBox("Save");
    await tapTouch(saveBox.x, saveBox.y);
    await app.until(`document.querySelector(".setlist-builder h2")?.textContent?.trim() === ${js(name)}`, "builder opens on new setlist");
    await steady(BUILDER, 150);

    const created = await setlistsNamed(name);
    assert.equal(created.length, 1, `Save creates exactly 1 setlist named ${js(name)} (got ${created.length})`);

    const addSongsBox = await buttonBox("+ Add songs");
    await tapTouch(addSongsBox.x, addSongsBox.y);
    await app.until(`!!document.querySelector(".setlist-picker")`, "picker opens");

    const firstTitle = await tickFirstAvailableSong();
    const secondTitle = await tickFirstAvailableSong();
    const addBox = await buttonBox("Add");
    await tapTouch(addBox.x, addBox.y);
    await app.until(`!document.querySelector(".setlist-picker")`, "picker closes after Add");
    await steady(BUILDER, 150);

    const titles = await builderTitles();
    assert.deepEqual(titles, [firstTitle, secondTitle], `Add appends both picked songs once in order (got ${js(titles)})`);
    await closeDialogs();
  });

  // ---------------------------------------------------------------- Case 2: Double and triple tap (signed out, all widths, light & dark)
  await check("double and triple tap (signed out, all widths, light and dark)", async () => {
    await runSweep("signed-out");
  });

  // ---------------------------------------------------------------- Case 3: Synchronous double-submit state guard on Save
  await check("double and triple tap: synchronous double Save creates one setlist", async () => {
    const syncName = "Sync Double Save";
    await setViewport(SCREENS[0]);
    await setTheme("day");
    await openNewBuilder();
    await setInputValue('.setlist-builder input[aria-label="Setlist name"]', syncName);
    await s.evaluate(`(() => {
      const btn = [...document.querySelectorAll(".setlist-builder button")].find((b) => b.textContent.trim() === "Save");
      if (!btn) throw new Error("Save button missing");
      btn.click();
      btn.click();
    })()`);
    await app.until(`document.querySelector(".setlist-builder h2")?.textContent?.trim() === ${js(syncName)}`, "builder opens after sync double Save");
    await sleep(100);
    assert.equal((await setlistsNamed(syncName)).length, 1, "synchronous double-click on Save creates strictly 1 setlist");
    await closeDialogs();
  });

  // ---------------------------------------------------------------- Case 4: Double and triple tap (signed in: Share + Show code + Delete present)
  await check("double and triple tap (signed in, all widths, light and dark)", async () => {
    await closeDialogs();
    signedInApi = true;
    await s.evaluate(`(() => {
      localStorage.setItem("leadSheetsSignedIn", ${js(TEST_ACCOUNT.userId)});
      localStorage.setItem("leadSheetsBackupV2", JSON.stringify({ account: ${js(TEST_ACCOUNT.userId)}, pulled: 0, synced: {}, at: Date.now() }));
    })()`);
    await s.send("Page.reload");
    await sleep(150);
    await app.library();
    await setViewport(SCREENS[0]);
    await setTheme("day");
    await goSetlists();
    await openBuilderFor("Happy Guard Set");
    await app.until(
      `[...document.querySelectorAll(".setlist-builder button")].some((b) => b.textContent.trim() === "Share with a band") && [...document.querySelectorAll(".setlist-builder button")].some((b) => b.textContent.trim() === "Show code")`,
      "signed-in builder renders Share with a band and Show code",
    );
    await closeDialogs();

    await runSweep("signed-in");
  });

  // ---------------------------------------------------------------- Case 5: Real delete (two-step still works, light and dark)
  await check("real delete: Delete setlist then Yes, delete removes the setlist", async () => {
    for (const theme of THEMES) {
      await setViewport(SCREENS[0]);
      await setTheme(theme);
      const name = `Real Delete ${theme}`;
      await openNewBuilder();
      await setInputValue('.setlist-builder input[aria-label="Setlist name"]', name);
      const saveBox = await buttonBox("Save");
      await tapTouch(saveBox.x, saveBox.y);
      await app.until(`document.querySelector(".setlist-builder h2")?.textContent?.trim() === ${js(name)}`, `${theme}: new setlist opens`);
      await steady(BUILDER, 120);

      // Step 1: tap Delete setlist -> ask opens, setlist still exists
      const delBox = await buttonBox("Delete setlist");
      await tapTouch(delBox.x, delBox.y);
      await app.until(`!!document.querySelector(".setlist-builder-confirm")`, `${theme}: delete ask opens`);
      const askText = await app.text(".setlist-builder-confirm");
      assert.ok(askText.includes("Delete this setlist? Your songs stay in My Songs."), `${theme}: delete ask text shown`);
      assert.equal((await setlistsNamed(name)).length, 1, `${theme}: setlist still exists while ask is open`);

      // Keep cancels cleanly
      const keepBox = await buttonBox("Keep");
      await tapTouch(keepBox.x, keepBox.y);
      await app.until(`!document.querySelector(".setlist-builder-confirm")`, `${theme}: Keep returns to songs`);
      assert.equal((await setlistsNamed(name)).length, 1, `${theme}: Keep leaves setlist intact`);

      // Step 2: Delete setlist then Yes, delete removes it
      const delBox2 = await buttonBox("Delete setlist");
      await tapTouch(delBox2.x, delBox2.y);
      await app.until(`!!document.querySelector(".setlist-builder-confirm")`, `${theme}: delete ask opens again`);
      const yesBox = await buttonBox("Yes, delete");
      await tapTouch(yesBox.x, yesBox.y);
      await app.until(`!document.querySelector(".setlist-builder[role=dialog]")`, `${theme}: dialog closes after Yes, delete`);
      await steady(SETLISTS, 150);

      assert.equal((await setlistsNamed(name)).length, 0, `${theme}: setlist removed from storage`);
      const stillListed = await s.evaluate<boolean>(`!!document.querySelector(${js(`section.setlist[aria-label="${name}"]`)})`);
      assert.equal(stillListed, false, `${theme}: setlist removed from Setlists screen`);
    }
  });

  // ---------------------------------------------------------------- Case 6: Synchronous double Yes, delete
  await check("real delete: synchronous double Yes, delete removes one setlist with no error", async () => {
    await setViewport(SCREENS[0]);
    await setTheme("day");
    const made: string[] = [];
    for (const name of ["Sync Delete Keep", "Sync Delete Gone"]) {
      await openNewBuilder();
      await setInputValue('.setlist-builder input[aria-label="Setlist name"]', name);
      const saveBox = await buttonBox("Save");
      await tapTouch(saveBox.x, saveBox.y);
      await app.until(`document.querySelector(".setlist-builder h2")?.textContent?.trim() === ${js(name)}`, `${name} opens`);
      made.push(name);
    }
    const before = (await readLibrary()).setlists.length;
    const delBox = await buttonBox("Delete setlist");
    await tapTouch(delBox.x, delBox.y);
    await app.until(`!!document.querySelector(".setlist-builder-confirm")`, "delete ask opens");
    await s.evaluate(`(() => {
      window.__tapGuardErrors = [];
      window.__tapGuardErrObs?.disconnect();
      const sample = () => {
        for (const el of document.querySelectorAll(".setlist-builder .account-error")) window.__tapGuardErrors.push(el.textContent.trim());
      };
      window.__tapGuardErrObs = new MutationObserver(sample);
      window.__tapGuardErrObs.observe(document.body, { childList: true, subtree: true, characterData: true });
      const yes = [...document.querySelectorAll(".setlist-builder button")].find((b) => b.textContent.trim() === "Yes, delete");
      if (!yes) throw new Error("Yes, delete missing");
      yes.click();
      yes.click();
      sample();
    })()`);
    await app.until(`!document.querySelector(".setlist-builder[role=dialog]")`, "dialog closes after double Yes, delete");
    await sleep(150);
    const errors = await s.evaluate<string[]>(`(() => { window.__tapGuardErrObs?.disconnect(); return window.__tapGuardErrors; })()`);
    assert.deepEqual(errors, [], `double Yes, delete shows no error (got ${js(errors)})`);
    assert.equal((await setlistsNamed(made[1])).length, 0, "the open setlist is deleted");
    assert.equal((await setlistsNamed(made[0])).length, 1, "the other setlist is kept");
    assert.equal((await readLibrary()).setlists.length, before - 1, "exactly one setlist removed");
    assert.equal(await s.evaluate<boolean>(`!!document.querySelector("[role=dialog]")`), false, "no dialog reopens");
  });

  // ---------------------------------------------------------------- Case 7: Save on a full phone, then Save again once it has room
  await check("full phone: a refused Save shows the words and the next Save makes one setlist", async () => {
    await setViewport(SCREENS[0]);
    await setTheme("day");
    const name = "Full Phone Retry";
    await openNewBuilder();
    await setInputValue('.setlist-builder input[aria-label="Setlist name"]', name);
    await s.evaluate(`(() => {
      window.__tapGuardRealSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === "leadSheetsLibraryV2") throw new DOMException("full", "QuotaExceededError");
        return window.__tapGuardRealSetItem.call(this, k, v);
      };
    })()`);
    try {
      const saveBox = await buttonBox("Save");
      await tapTouch(saveBox.x, saveBox.y);
      await app.until(`!!document.querySelector(".setlist-builder [role=alert]")`, "full phone: Save shows an alert");
      const alertText = await app.text(".setlist-builder [role=alert]");
      assert.equal(alertText.trim(), "This phone couldn't save the setlist. Free some space and try again.", "full phone: Save shows the save-failed words");
      assert.equal((await setlistsNamed(name)).length, 0, "full phone: no setlist is made");
    } finally {
      await s.evaluate(`if (window.__tapGuardRealSetItem) Storage.prototype.setItem = window.__tapGuardRealSetItem`);
    }
    const retryBox = await buttonBox("Save");
    await tapTouch(retryBox.x, retryBox.y);
    await app.until(`document.querySelector(".setlist-builder h2")?.textContent?.trim() === ${js(name)}`, "Save after room frees opens the new setlist");
    await steady(BUILDER, 120);
    assert.equal((await setlistsNamed(name)).length, 1, "Save after room frees makes exactly 1 setlist");
    assert.equal(await s.evaluate<boolean>(`!!document.querySelector(".setlist-builder [role=alert]")`), false, "the save-failed words are gone");
    await closeDialogs();
  });
} finally {
  await site?.close();
  apiServer?.close();
}

if (failed > 0) {
  console.log(`check:setlist-tap-guard: ${failed} FAIL`);
  process.exit(1);
}
console.log("check:setlist-tap-guard: all ok");
