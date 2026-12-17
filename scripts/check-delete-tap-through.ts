import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { openSite, type Site } from "./chrome.ts";
import { returningPhone } from "./app-page.ts";
import { settle } from "./settle.ts";

/**
 * check:delete-tap-through — after Delete on a song the player made, the page goes to My Songs at once, so a fast
 * second or third tap of the same finger lands on the My Songs row now under it. For 500 ms after a Delete that went
 * through, taps do nothing (src/hooks.ts `shieldTaps`, started in src/song-editor.tsx DeleteSong); then taps work again.
 * Cancel and a Delete the phone could not write start no shield. Taps are real touch input (CDP), aimed at the live
 * button boxes at 360, 390, 768, 1024 and 1280 px, light ("day") and dark ("stage"), and once with reduced motion.
 * Every timing bound is read from the page's own event times (`event.timeStamp`), the lower bound as well as the upper.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

const SHIELD_MS = 500;
const SCREENS = [
  { label: "360x780", width: 360, height: 780, mobile: true },
  { label: "390x844", width: 390, height: 844, mobile: true },
  { label: "768x1024", width: 768, height: 1024, mobile: true },
  { label: "1024x768", width: 1024, height: 768, mobile: false },
  { label: "1280x800", width: 1280, height: 800, mobile: false },
] as const;
type Screen = (typeof SCREENS)[number];
const THEMES = ["day", "stage"] as const;
type Theme = (typeof THEMES)[number];
/** The window capture listeners a shield adds: one each for these. */
const SHIELDED = ["pointerdown", "pointerup", "click"];

const FIRST_ID = 9001;
const SONGS = Array.from({ length: 80 }, (_, i) => ({
  id: FIRST_ID + i,
  chordpro: [`{title: Tap Song ${String(i).padStart(2, "0")}}`, "{key: G}", "{start_of_verse: Verse}", "[G]Paper boats on a [D]silver tide", "{end_of_verse}"].join("\n"),
}));
const LIBRARY = { songs: SONGS, setlists: [], seedPrints: { songs: {}, setlists: {} }, lastSongId: FIRST_ID + SONGS.length - 1 };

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

/** Every pointerdown, pointerup and click the page gets, seen first: it is the first window capture listener, added before the app runs. */
const RECORDER = `(() => {
  window.__taps = [];
  for (const type of ${js(SHIELDED)}) {
    addEventListener(type, (event) => {
      const target = event.target instanceof Element ? event.target : null;
      window.__taps.push({
        type,
        t: event.timeStamp,
        trusted: event.isTrusted,
        row: target?.closest(".song-row")?.getAttribute("href") ?? null,
        button: target?.closest("button")?.textContent.trim() ?? null,
      });
    }, true);
  }
})()`;

type Tap = { type: string; t: number; trusted: boolean; row: string | null; button: string | null };
type Point = { x: number; y: number };

const site: Site = await openSite(root, "check-delete-tap-through", undefined, process.platform === "win32" ? ["--no-sandbox"] : []);
try {
  await returningPhone(site);
  await site.send("Page.enable");
  await site.send("DOMDebugger.enable").catch(() => {});
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: RECORDER });
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });

  /** Waits inside the page, frame by frame, until `expression` is true; resolves the page time it first was, or rejects past `capMs`. */
  const until = async (expression: string, what: string, capMs = 5000): Promise<number> => {
    const at = await site.evaluate<number | null>(`new Promise((done) => {
      const start = performance.now();
      const tick = () => {
        let yes = false;
        try { yes = !!(${expression}); } catch {}
        if (yes) return done(performance.now());
        if (performance.now() - start > ${capMs}) return done(null);
        requestAnimationFrame(tick);
      };
      tick();
    })`);
    if (at === null) throw new Error(`${what} did not come within ${capMs} ms`);
    return at;
  };
  /** Waits until the page clock reads `pageMs` or later, then two more frames so anything due then has run. */
  const untilPageTime = async (pageMs: number, what: string) => {
    const at = await site.evaluate<number | null>(`new Promise((done) => {
      const cap = setTimeout(() => done(null), Math.max(0, ${pageMs} - performance.now()) + 3000);
      const after = (frames) => frames === 0 ? (clearTimeout(cap), done(performance.now())) : requestAnimationFrame(() => after(frames - 1));
      const tick = () => performance.now() >= ${pageMs} ? after(2) : requestAnimationFrame(tick);
      tick();
    })`);
    if (at === null) throw new Error(`${what}: the page made no frames`);
    return at;
  };
  const steady = (selector: string) => settle(site.evaluate, selector, { capMs: 1500 });

  await until(`!!document.querySelector(".app")`, "the app");
  await site.evaluate(`localStorage.setItem("leadSheetsLibraryV2", ${js(js(LIBRARY))})`);
  await site.send("Page.navigate", { url: `${site.origin}/?n=1#/songs` });
  await until(`!!document.querySelector(".song-list .song-row")`, "My Songs");
  await site.evaluate(`document.fonts.ready`);

  const touch = (type: "touchStart" | "touchEnd", at: Point) =>
    site.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: Math.round(at.x), y: Math.round(at.y), id: 1, radiusX: 1, radiusY: 1 }] });
  const tap = async (at: Point) => {
    await touch("touchStart", at);
    await touch("touchEnd", at);
  };
  const taps = () => site.evaluate<Tap[]>(`window.__taps.splice(0)`);
  const clicks = (list: Tap[]) => list.filter((each) => each.type === "click" && each.trusted);

  /** The page's capture listeners on window for pointerdown, pointerup and click, counted by DevTools (the recorder's three included). */
  const listeners = async () => {
    const win = await site.send("Runtime.evaluate", { expression: "window" });
    try {
      const { listeners: all } = await site.send("DOMDebugger.getEventListeners", { objectId: win.result.objectId });
      return (all as { type: string; useCapture: boolean }[]).filter((each) => each.useCapture && SHIELDED.includes(each.type)).length;
    } finally {
      await site.send("Runtime.releaseObject", { objectId: win.result.objectId });
    }
  };
  const BASE = await listeners();
  assert.ok(BASE >= SHIELDED.length, `the recorder's listeners are counted (${BASE})`);

  const look = async (screen: Screen, theme: Theme, reducedMotion = false) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width: screen.width, height: screen.height, deviceScaleFactor: screen.mobile ? 2 : 1, mobile: screen.mobile });
    await site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reducedMotion ? "reduce" : "no-preference" }] });
    await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
  };
  const center = (selector: string, text: string | null) =>
    site.evaluate<Point | null>(`(() => {
      const text = ${js(text)};
      const el = [...document.querySelectorAll(${js(selector)})].find((each) => (text === null || each.textContent.trim() === text) && !each.disabled);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
    })()`);
  const stored = (id: number) =>
    site.evaluate<boolean>(`(JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}").songs ?? []).some((song) => song.id === ${id})`);

  let next = FIRST_ID;
  /** Page time of the last Delete that went through; the next case starts once its shield is over. */
  let lastDeleteAt = -Infinity;
  /** Opens song `id` from My Songs, its More menu, and Delete; returns the Delete question's buttons, measured once it is still. */
  const openDelete = async (id: number) => {
    if (lastDeleteAt > 0) await untilPageTime(lastDeleteAt + SHIELD_MS + 100, "the last Delete's shield is over");
    await site.evaluate(`location.hash = "#/songs"`);
    await until(`location.hash === "#/songs" && !!document.querySelector(".song-list .song-row")`, "My Songs");
    const rows = await site.evaluate<{ top: number; bottom: number }[]>(`[...document.querySelectorAll(".song-list .song-row")].map((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })`);
    await site.evaluate(`location.hash = ${js(`#/song/${id}`)}`);
    await until(`location.hash === ${js(`#/song/${id}`)} && !!document.querySelector(".sheet .sheet-name")`, `song ${id}`);
    await steady(`.shell-header [aria-label="More"]`);
    const more = await center(`.shell-header [aria-label="More"]`, null);
    assert.ok(more, "the More button is on screen");
    await tap(more);
    await until(`!!document.querySelector("[role=menu]")`, "the More menu");
    await steady("[role=menu]");
    const item = await center("[role=menu] button", "Delete");
    assert.ok(item, "Delete in the More menu");
    await tap(item);
    await until(`!!document.querySelector("[role=alertdialog]")`, "the Delete question");
    await steady("[role=alertdialog]");
    const del = await center("[role=alertdialog] button", "Delete");
    const cancel = await center("[role=alertdialog] button", "Cancel");
    assert.ok(del && cancel, "Delete and Cancel are on screen and tappable");
    // Signed in, the rows sit 52 px higher and Delete's centre can fall in the 8 px gap between two rows: tap the nearest point of Delete that is over a row.
    const box = await site.evaluate<{ top: number; bottom: number }>(`(() => { const r = [...document.querySelectorAll("[role=alertdialog] button")].find((each) => each.textContent.trim() === "Delete").getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })()`);
    const ys = rows.map((row) => Math.min(Math.max(del.y, row.top + 2), row.bottom - 2)).filter((y) => y > box.top + 2 && y < box.bottom - 2);
    if (ys.length) del.y = ys.reduce((best, y) => (Math.abs(y - del.y) < Math.abs(best - del.y) ? y : best));
    await taps();
    return { del, cancel, more };
  };
  /** The first trusted click on the Delete question's Delete button: the moment the shield starts. */
  const deleteClick = (list: Tap[]) => {
    const click = clicks(list).find((each) => each.button === "Delete");
    assert.ok(click, "the tap reached Delete");
    lastDeleteAt = click.t;
    return click;
  };
  const rowUnder = (at: Point) => `document.elementFromPoint(${at.x}, ${at.y})?.closest(".song-list .song-row")`;

  /**
   * Triple tap: the Delete tap, a second tap as soon as a My Songs row is under the finger, and a third 300 ms after
   * Delete. Then a fourth tap 600 ms after Delete, which opens the row under the finger.
   */
  const tripleThenLater = async (screen: Screen, theme: Theme, reducedMotion = false) => {
    const name = `${screen.label} ${theme}${reducedMotion ? " reduced motion" : ""}`;
    const id = next++;
    let deleteAt = 0;
    let point: Point | null = null;
    await check(`triple tap on Delete confirm at ${name}: song deleted, My Songs on screen, no song opened`, async () => {
      await look(screen, theme, reducedMotion);
      const { del } = await openDelete(id);
      point = del;
      await tap(del);
      await until(`location.hash === "#/songs" && !!${rowUnder(del)}`, "a My Songs row under the finger");
      await tap(del);
      const first = await taps();
      deleteAt = deleteClick(first).t;
      await untilPageTime(deleteAt + 300, "300 ms after Delete");
      await tap(del);
      await untilPageTime(deleteAt + SHIELD_MS + 100, "600 ms after Delete");
      const all = [...first, ...(await taps())];
      const downs = all.filter((each) => each.type === "pointerdown" && each.trusted && each.t > deleteAt);
      assert.equal(downs.length, 2, `two more taps reached the page after Delete (${downs.length})`);
      const [second, third] = downs.map((each) => each.t - deleteAt);
      assert.ok(second > 0 && second < 300, `the second tap came ${second.toFixed(0)} ms after Delete, between 0 and 300`);
      assert.ok(third >= 300 && third < SHIELD_MS, `the third tap came ${third.toFixed(0)} ms after Delete, between 300 and ${SHIELD_MS}`);
      assert.equal(await site.evaluate<string>("location.hash"), "#/songs", "My Songs is still on screen; no song opened");
      assert.ok(downs.every((each) => each.row !== null), "both extra taps landed on a My Songs row");
      assert.equal(await stored(id), false, "the song is deleted");
      assert.ok(await site.evaluate<boolean>(`!!document.querySelector(".song-list .song-row") && !document.querySelector("[role=menu], [role=alertdialog], [role=dialog]")`), "the list shows with no menu or sheet open");
    });
    await check(`a tap 600 ms after Delete at ${name} opens the song under it`, async () => {
      assert.ok(point && deleteAt > 0, "the triple tap ran");
      await untilPageTime(deleteAt + SHIELD_MS + 100, "600 ms after Delete");
      assert.equal(await site.evaluate<string>("location.hash"), "#/songs", "My Songs is on screen before the tap");
      const href = await site.evaluate<string | null>(`${rowUnder(point)}?.getAttribute("href") ?? null`);
      assert.ok(href, "a My Songs row is under the finger");
      await tap(point);
      await until(`location.hash === ${js(href)}`, `the song at ${href}`, 3000);
      const later = clicks(await taps());
      assert.equal(later.length, 1, "one click");
      const gap = later[0].t - deleteAt;
      assert.ok(gap >= SHIELD_MS + 100 && gap < SHIELD_MS + 2000, `the tap came ${gap.toFixed(0)} ms after Delete, from 600 ms on`);
    });
  };

  for (const screen of SCREENS) for (const theme of THEMES) await tripleThenLater(screen, theme);
  await tripleThenLater(SCREENS[1], "day", true);
  await look(SCREENS[1], "day");

  for (const [screen, theme] of [[SCREENS[1], "day"], [SCREENS[4], "stage"]] as const) {
    await check(`listener removed: at ${screen.label} ${theme} Delete adds the shield's three listeners and they are gone from 500 ms on`, async () => {
      await look(screen, theme);
      const id = next++;
      const { del } = await openDelete(id);
      assert.equal(await listeners(), BASE, "no shield before Delete");
      await tap(del);
      const deleteAt = deleteClick(await taps()).t;
      const during = await listeners();
      const duringAt = await site.evaluate<number>("performance.now()");
      assert.ok(duringAt - deleteAt < SHIELD_MS, `read inside the window (${(duringAt - deleteAt).toFixed(0)} ms)`);
      assert.equal(during - BASE, SHIELDED.length, `the shield adds ${SHIELDED.length} capture listeners (${during - BASE})`);
      let goneAt: number | null = null;
      let lastHeld = duringAt;
      for (const end = Date.now() + 3000; goneAt === null && Date.now() < end; ) {
        const count = await listeners();
        const now = await site.evaluate<number>("performance.now()");
        if (count === BASE) goneAt = now;
        else lastHeld = now;
      }
      assert.ok(goneAt !== null, "the shield's listeners are gone within 3 s");
      assert.ok(goneAt - deleteAt >= SHIELD_MS, `gone ${(goneAt - deleteAt).toFixed(0)} ms after Delete, not before ${SHIELD_MS}`);
      assert.ok(lastHeld - deleteAt < SHIELD_MS + 50, `still there ${(lastHeld - deleteAt).toFixed(0)} ms after Delete, past ${SHIELD_MS}`);
      await untilPageTime(deleteAt + SHIELD_MS + 1000, "1.5 s after Delete");
      assert.equal(await listeners(), BASE, "nothing comes back later");
    });
  }

  for (const [screen, theme] of [[SCREENS[1], "day"], [SCREENS[4], "stage"]] as const) {
    await check(`triple tap held at ${screen.label} ${theme}: a third tap that stays down past 500 ms opens no row's hold menu`, async () => {
      await look(screen, theme);
      const id = next++;
      const { del } = await openDelete(id);
      await tap(del);
      await until(`location.hash === "#/songs" && !!${rowUnder(del)}`, "a My Songs row under the finger");
      await tap(del);
      const first = await taps();
      const deleteAt = deleteClick(first).t;
      await untilPageTime(deleteAt + 300, "300 ms after Delete");
      await touch("touchStart", del);
      try {
        // The row's hold is 500 ms (src/hooks.ts HOLD_MS), up to 250 ms more after a busy spell: 300 + 500 + 250 < 1100.
        await untilPageTime(deleteAt + 1100, "1.1 s after Delete, the finger still down");
        const downs = [...first, ...(await taps())].filter((each) => each.type === "pointerdown" && each.trusted && each.t > deleteAt);
        assert.equal(downs.length, 2, `two more presses reached the page after Delete (${downs.length})`);
        const held = downs[1].t - deleteAt;
        assert.ok(held >= 300 && held < SHIELD_MS, `the held press began ${held.toFixed(0)} ms after Delete, between 300 and ${SHIELD_MS}`);
        assert.ok(downs[1].row !== null, "the held press is on a My Songs row");
        assert.ok(!(await site.evaluate<boolean>(`!!document.querySelector("[role=menu]")`)), "no hold menu opened while the finger stayed down");
      } finally {
        await touch("touchEnd", del);
        await taps();
      }
      assert.equal(await stored(id), false, "the song is deleted");
    });
  }

  await check("listener removed: the shield's listeners stay for the whole 500 ms", async () => {
    await look(SCREENS[1], "day");
    const id = next++;
    const { del } = await openDelete(id);
    await tap(del);
    const deleteAt = deleteClick(await taps()).t;
    await untilPageTime(deleteAt + SHIELD_MS - 80, "420 ms after Delete");
    const count = await listeners();
    const at = await site.evaluate<number>("performance.now()");
    assert.ok(at - deleteAt < SHIELD_MS, `read ${(at - deleteAt).toFixed(0)} ms after Delete, inside the window`);
    assert.equal(count - BASE, SHIELDED.length, `the shield is still there at ${(at - deleteAt).toFixed(0)} ms`);
  });

  for (const [screen, theme] of [[SCREENS[0], "stage"], [SCREENS[4], "day"]] as const) {
    await check(`Cancel in the Delete sheet at ${screen.label} ${theme}: no shield, the next tap works at once, and a Delete after it shields`, async () => {
      await look(screen, theme);
      const id = next++;
      const { cancel, more } = await openDelete(id);
      await tap(cancel);
      await until(`!document.querySelector("[role=alertdialog]")`, "the question closes");
      assert.equal(await listeners(), BASE, "Cancel adds no listener");
      await tap(more);
      await until(`!!document.querySelector("[role=menu]")`, "the More menu after Cancel", 1000);
      const list = clicks(await taps());
      const cancelAt = list.find((each) => each.button === "Cancel")?.t;
      const moreAt = list.find((each) => cancelAt !== undefined && each.t > cancelAt)?.t;
      assert.ok(cancelAt !== undefined && moreAt !== undefined, "both taps reached the page");
      assert.ok(moreAt - cancelAt > 0 && moreAt - cancelAt < SHIELD_MS, `the next tap came ${(moreAt - cancelAt).toFixed(0)} ms after Cancel, inside 500 ms, and worked`);
      assert.equal(await site.evaluate<string>("location.hash"), `#/song/${id}`, "the song stays open");
      assert.equal(await stored(id), true, "the song is kept");
      await steady("[role=menu]");
      const item = await center("[role=menu] button", "Delete");
      assert.ok(item, "Delete in the More menu");
      await tap(item);
      await until(`!!document.querySelector("[role=alertdialog]")`, "the Delete question");
      await steady("[role=alertdialog]");
      const del = await center("[role=alertdialog] button", "Delete");
      assert.ok(del, "Delete is tappable");
      await taps();
      await tap(del);
      deleteClick(await taps());
      assert.equal(await listeners() - BASE, SHIELDED.length, "the Delete that goes through shields");
      assert.equal(await stored(id), false, "and deletes");
    });
  }

  await check("Delete the phone can't write: no shield, and the next Delete tap retries at once and deletes", async () => {
    await look(SCREENS[1], "stage");
    const id = next++;
    const { del } = await openDelete(id);
    await site.evaluate(`(() => {
      const setItem = Storage.prototype.setItem;
      window.__restoreSetItem = () => { Storage.prototype.setItem = setItem; };
      Storage.prototype.setItem = function (key, value) {
        if (key === "leadSheetsLibraryV2") throw new DOMException("Full", "QuotaExceededError");
        return setItem.call(this, key, value);
      };
    })()`);
    try {
      await tap(del);
      await until(`!!document.querySelector("[role=alertdialog] [role=alert]")`, "the couldn't-delete line", 1500);
      assert.equal(await listeners(), BASE, "a failed Delete adds no listener");
      assert.equal(await stored(id), true, "the song stays stored");
    } finally {
      await site.evaluate("window.__restoreSetItem()");
    }
    const again = await center("[role=alertdialog] button", "Delete");
    assert.ok(again, "Delete is still tappable");
    await tap(again);
    await until(`location.hash === "#/songs"`, "My Songs after the retry", 1500);
    const list = clicks(await taps()).filter((each) => each.button === "Delete");
    assert.equal(list.length, 2, "both Delete taps reached the button");
    lastDeleteAt = list[1].t;
    const gap = list[1].t - list[0].t;
    assert.ok(gap > 0 && gap < SHIELD_MS, `the retry came ${gap.toFixed(0)} ms after the failed tap, inside 500 ms, and worked`);
    assert.equal(await stored(id), false, "the retry deletes the song");
    assert.equal(await listeners() - BASE, SHIELDED.length, "the Delete that goes through shields");
  });

  type Fit = { label: string; width: number; height: number; lines: number; clipped: boolean; inside: boolean; color: string; background: string };
  /** The Delete question's buttons as drawn, and the colors the theme's variables resolve to on a probe in the same sheet. */
  const fits = () =>
    site.evaluate<{ buttons: Fit[]; onScreen: boolean; tokens: Record<string, string> }>(`(() => {
      const sheet = document.querySelector("[role=alertdialog]");
      const box = sheet.getBoundingClientRect();
      const probe = document.createElement("span");
      sheet.append(probe);
      const resolve = (prop, token) => { probe.style[prop] = "var(" + token + ")"; const value = getComputedStyle(probe)[prop]; probe.style[prop] = ""; return value; };
      const tokens = { text: resolve("color", "--text"), danger: resolve("color", "--danger"), surface: resolve("backgroundColor", "--surface") };
      probe.remove();
      const buttons = [...sheet.querySelectorAll(".song-data-actions button")].map((button) => {
        const r = button.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(button);
        const style = getComputedStyle(button);
        return {
          label: button.textContent.trim(), width: r.width, height: r.height,
          lines: new Set([...range.getClientRects()].map((each) => Math.round(each.top))).size,
          clipped: button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1,
          inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5,
          color: style.color, background: style.backgroundColor,
        };
      });
      return { buttons, onScreen: box.left >= 0 && box.right <= innerWidth + 0.5 && box.top >= 0 && box.bottom <= innerHeight + 0.5, tokens };
    })()`);

  for (const screen of SCREENS) for (const theme of THEMES) {
    await check(`Delete question at ${screen.label} ${theme}: Cancel and Delete are 44 px or more, one line, inside the sheet, theme colors`, async () => {
      await look(screen, theme);
      const { cancel } = await openDelete(next);
      const { buttons, onScreen, tokens } = await fits();
      assert.deepEqual(buttons.map((each) => each.label), ["Cancel", "Delete"], "Cancel and Delete");
      assert.ok(onScreen, "the sheet is inside the screen");
      for (const each of buttons) {
        assert.ok(each.width >= 44 && each.height >= 44, `${each.label} is ${each.width.toFixed(0)}x${each.height.toFixed(0)} px, at least 44x44`);
        assert.equal(each.lines, 1, `${each.label} is on one line`);
        assert.ok(!each.clipped, `${each.label} is not cut off`);
        assert.ok(each.inside, `${each.label} is inside the sheet`);
        assert.equal(each.background, tokens.surface, `${each.label} background is var(--surface)`);
      }
      assert.equal(buttons[0].color, tokens.text, "Cancel text is var(--text)");
      assert.equal(buttons[1].color, tokens.danger, "Delete text is var(--danger)");
      await tap(cancel);
      await until(`!document.querySelector("[role=alertdialog]")`, "the Delete question closed");
      await taps();
    });
  }
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
} finally {
  await site.close();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("all ok");
