/**
 * check:settle. `settle()` from scripts/settle.ts, the one wait a check uses before it taps or reads something that an
 * open, close, navigation or scroll just moved. It runs on the built app in headless Chrome: the real Settings panel,
 * which slides in over 220 ms (src/settings.css `settings-slide`) and not at all under reduced motion, is the moving
 * panel. Only the never-settles and hidden cases use injected test elements.
 *
 * A settled element is on screen with a box that is not zero, nothing animates on it, under it or above it, and its box
 * reads the same on two frames in a row. Past its cap `settle()` rejects with "not found" or "not settled" and the
 * selector, never a pass.
 *
 * `loaded()` is the wait for a navigation made with the page's script held back, the start of every harness check.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openSite, type Site } from "./chrome.ts";
import { returningPhone } from "./app-page.ts";
import { loaded, settle, type Box } from "./settle.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
const WIDTHS = [
  { width: 360, height: 780, deviceScaleFactor: 2, mobile: true },
  { width: 768, height: 1024, deviceScaleFactor: 2, mobile: true },
  { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
];
const PANEL = ".settings-panel";
const DOOR = ".settings-door";
const OPEN_CAP_MS = 1000;
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const ABSENT = /\b(check|assert\.\w+)\(.*(\b(sends|sent|adds) nothing\b|\bdoes not unlock\b|\bhas not opened by itself\b|\bkeeps the stored name\b|\bwrites 0 times\b|\bno jump\b|\bnothing asks for sign-in\b|\bno sign-in asked\b|\basked the network for nothing\b|\bstays after the paste\b|\bdoes not ask for a title\b|\bstays open\b|\bleaves the builder open\b|\bput the held song back\b)/;

let failures = 0;
function check(ok: boolean, message: string) {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
  return ok;
}

const TEST_CSS = `
  @keyframes settle-pulse { from { opacity: 1; } to { opacity: 0.4; } }
  #settle-pulse { position: fixed; left: 8px; top: 8px; width: 40px; height: 40px; background: currentColor; animation: settle-pulse 400ms linear infinite alternate; }
  #settle-gone { display: none; width: 40px; height: 40px; }
  #settle-flat { position: fixed; left: 56px; top: 8px; width: 40px; height: 0; }
  #settle-still { position: fixed; left: 104px; top: 8px; width: 40px; height: 40px; background: currentColor; }
  #settle-fade { position: fixed; left: 152px; top: 8px; width: 40px; height: 40px; animation: settle-pulse 400ms linear infinite alternate; }
  #settle-kid { width: 40px; height: 40px; background: currentColor; }
  #settle-drift { position: fixed; left: 200px; top: 8px; width: 40px; height: 40px; background: currentColor; }
`;

async function main() {
  const site = await openSite(root, "check-settle");
  try {
    await returningPhone(site);
    await run(site);
  } finally {
    await site.close();
  }
}

async function run(site: Site) {
  const { send, evaluate } = site;
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", PHONE);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Page.navigate", { url: `${site.origin}/#/songs` });
  const booted = Date.now() + 20_000;
  for (;;) {
    const up = await evaluate<boolean>(`!!document.querySelector(${js(DOOR)})`).catch(() => false);
    if (up) break;
    if (Date.now() > booted) throw new Error(`the app never showed ${DOOR}`);
    await sleep(50);
  }

  /** True once `selector` is in the layout, read on each frame inside the page, up to `ms`. */
  const appears = (selector: string, ms: number) =>
    evaluate<boolean>(`new Promise((done) => {
      const end = performance.now() + ${ms};
      const look = () => {
        const el = document.querySelector(${js(selector)});
        if (el && el.getClientRects().length > 0) return done(true);
        if (performance.now() > end) return done(false);
        requestAnimationFrame(look);
      };
      look();
    })`);
  const gone = (selector: string, ms: number) =>
    evaluate<boolean>(`new Promise((done) => {
      const end = performance.now() + ${ms};
      const look = () => {
        if (!document.querySelector(${js(selector)})) return done(true);
        if (performance.now() > end) return done(false);
        requestAnimationFrame(look);
      };
      look();
    })`);
  const running = (selector: string) =>
    `(document.querySelector(${js(selector)})?.getAnimations({ subtree: true }) ?? []).filter((a) => a.playState === "running" || a.pending).length`;
  const boxOf = (selector: string) =>
    `(() => { const r = document.querySelector(${js(selector)})?.getBoundingClientRect(); return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null; })()`;
  const same = (a: Box | null, b: Box | null) => !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
  const words = (b: Box | null) => (b ? `${b.x.toFixed(1)},${b.y.toFixed(1)} ${b.width.toFixed(1)}x${b.height.toFixed(1)}` : "none");

  /** Closes Settings if it is open, shows the door at `metrics`, starts a log of animation ends, and taps the door with a real mouse. */
  async function tapDoor(metrics: typeof PHONE) {
    await evaluate(`(() => { if (location.hash !== "#/songs") location.hash = "#/songs"; })()`);
    if (!(await gone(PANEL, 3000))) throw new Error("Settings stayed open after going back to #/songs");
    await send("Emulation.setDeviceMetricsOverride", metrics);
    if (!(await appears(DOOR, 5000))) throw new Error(`no ${DOOR} on screen at ${metrics.width} px`);
    await evaluate(`(() => {
      window.__ends = [];
      if (!window.__endsOn) {
        window.__endsOn = true;
        for (const type of ["animationend", "transitionend"]) document.addEventListener(type, (e) => window.__ends.push({ type, name: e.animationName || e.propertyName, on: e.target.className || e.target.tagName, at: performance.now() }), true);
      }
    })()`);
    const door = await evaluate<Box | null>(boxOf(DOOR));
    if (!door) throw new Error(`no box for ${DOOR}`);
    const x = door.x + door.width / 2;
    const y = door.y + door.height / 2;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
  }

  /** Case 1's body: open Settings at `metrics` and hold `settle()` to the end of its slide. */
  async function slideIn(metrics: typeof PHONE, at: string) {
    await tapDoor(metrics);
    let settled;
    try {
      settled = await settle(evaluate, PANEL, { capMs: OPEN_CAP_MS });
    } catch (error) {
      check(false, `${at}: settle() resolves once the Settings panel has slid in (${(error as Error).message})`);
      return;
    }
    const after = await evaluate<{ running: number; now: Box | null; later: Box | null; ends: { type: string; name: string; on: string; at: number }[]; right: number; inner: number }>(`(async () => {
      const running = ${running(PANEL)};
      const now = ${boxOf(PANEL)};
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const later = ${boxOf(PANEL)};
      const r = document.querySelector(${js(PANEL)}).getBoundingClientRect();
      return { running, now, later, ends: window.__ends, right: r.right, inner: innerWidth };
    })()`);
    const slide = after.ends.find((e) => e.name === "settings-slide");
    check(!!slide, `${at}: the panel really slid in: an animationend for settings-slide came (${js(after.ends.map((e) => e.name))})`);
    check(!!slide && settled.at >= slide.at, `${at}: settle() resolved at or after the slide ended (resolved ${settled.at.toFixed(1)} ms, slide ended ${slide ? slide.at.toFixed(1) : "not yet"} ms)`);
    check(after.running === 0, `${at}: read right after settle(), the panel has no running animation (${after.running} running)`);
    check(same(settled.box, after.now), `${at}: the box settle() gave is the box read right after (${words(settled.box)} against ${words(after.now)})`);
    check(same(after.now, after.later), `${at}: the box read right after matches the box two frames later (${words(after.now)} against ${words(after.later)})`);
    check(Math.abs(after.right - after.inner) <= 0.5, `${at}: the panel's right edge is at the screen's edge, slid all the way in (right ${after.right.toFixed(1)} of ${after.inner})`);
    console.log(`       ${at}: settle() took ${settled.waitedMs.toFixed(0)} ms over ${settled.frames} frames`);
  }

  /** Runs `settle()` on `selector` with `capMs` and returns how it ended, timed from Node. */
  async function outcome(selector: string, capMs: number) {
    const start = Date.now();
    try {
      const value = await settle(evaluate, selector, { capMs });
      return { ok: true as const, ms: Date.now() - start, message: "", value };
    } catch (error) {
      return { ok: false as const, ms: Date.now() - start, message: (error as Error).message, value: null };
    }
  }
  const inject = () =>
    evaluate(`(() => {
      document.getElementById("settle-test")?.remove();
      const box = document.createElement("div");
      box.id = "settle-test";
      box.innerHTML = '<style>' + ${js(TEST_CSS)} + '</style><div id="settle-pulse"></div><div id="settle-gone"></div><div id="settle-flat"></div><div id="settle-still"></div><div id="settle-fade"><div id="settle-kid"></div></div><div id="settle-drift"></div>';
      document.body.append(box);
      const drift = document.getElementById("settle-drift");
      let x = 0;
      const step = () => { if (!drift.isConnected) return; x = (x + 1) % 40; drift.style.left = 200 + x + "px"; requestAnimationFrame(step); };
      requestAnimationFrame(step);
    })()`);
  const unject = () => evaluate(`document.getElementById("settle-test")?.remove()`);

  const cases: [string, () => Promise<void>][] = [];
  const it = (name: string, body: () => Promise<void>) => cases.push([name, body]);

  it("settle: waits for a slide-in to finish", () => slideIn(PHONE, "at 390 px"));

  it("settle: a never-ending animation is not settled", async () => {
    await inject();
    try {
      const cap = 600;
      const out = await outcome("#settle-pulse", cap);
      check(!out.ok, `settle() on an element with an infinite animation rejects (${out.ok ? `resolved after ${out.ms} ms` : out.message})`);
      check(/^not settled: #settle-pulse /.test(out.message) && /animation/.test(out.message), `the error says "not settled", names #settle-pulse and the animation (${js(out.message)})`);
      check(out.ms >= cap - 50 && out.ms <= cap + 500, `it waits out its ${cap} ms cap and rejects within cap + 500 ms (${out.ms} ms)`);
      const kid = await outcome("#settle-kid", 300);
      check(!kid.ok && /^not settled: #settle-kid .*animation/.test(kid.message), `a still element inside a parent that fades forever is "not settled" for the parent's animation (${kid.ok ? `resolved after ${kid.ms} ms` : js(kid.message)})`);
      const drift = await outcome("#settle-drift", 300);
      check(!drift.ok && /^not settled: #settle-drift .*moved/.test(drift.message), `an element a script moves on every frame, with no animation, is "not settled" because its box moved (${drift.ok ? `resolved after ${drift.ms} ms` : js(drift.message)})`);
    } finally {
      await unject();
    }
  });

  it("settle: missing element", async () => {
    const cap = 300;
    const out = await outcome("#settle-nobody", cap);
    check(!out.ok, `settle() on a selector that matches nothing rejects (${out.ok ? `resolved after ${out.ms} ms` : out.message})`);
    check(/^not found: #settle-nobody /.test(out.message), `the error says "not found" and names #settle-nobody (${js(out.message)})`);
    check(out.ms <= cap + 500, `it rejects within cap + 500 ms (${out.ms} ms)`);
  });

  it("settle: hidden element", async () => {
    await inject();
    try {
      for (const [selector, what, why] of [["#settle-gone", "display:none", /hidden/], ["#settle-flat", "a zero-size box", /zero-size/]] as const) {
        const out = await outcome(selector, 300);
        check(!out.ok && out.message.startsWith(`not settled: ${selector} `) && why.test(out.message), `an element with ${what} is "not settled", named ${selector}, and says why (${out.ok ? `resolved after ${out.ms} ms` : js(out.message)})`);
      }
      const still = await outcome("#settle-still", 300);
      check(still.ok && still.value!.frames <= 2 && same(still.value!.box, { x: 104, y: 8, width: 40, height: 40 }), `beside them a still, shown element settles within two frames at its box (${still.ok ? `${still.value!.frames} frames, ${words(still.value!.box)}` : still.message})`);
    } finally {
      await unject();
    }
  });

  it("settle: a long task holds the first frame past the cap", async () => {
    await inject();
    const cap = 300;
    // The helper's first frame callback (its `tick`) runs a long task first, so the stall always falls between the call's start and its first look.
    const hold = () =>
      evaluate(`(() => {
        const raf = window.requestAnimationFrame;
        window.requestAnimationFrame = (cb) => {
          if (cb.name !== "tick") return raf.call(window, cb);
          window.requestAnimationFrame = raf;
          return raf.call(window, (t) => { const s = performance.now(); while (performance.now() - s < ${cap + 150}) {} cb(t); });
        };
      })()`);
    try {
      await hold();
      const still = await outcome("#settle-still", cap);
      check(still.ok && same(still.value!.box, { x: 104, y: 8, width: 40, height: 40 }), `a still element whose first frame comes after the cap still gets its second look and settles at its box (${still.ok ? `${still.value!.frames} frames, ${Math.round(still.value!.waitedMs)} ms, ${words(still.value!.box)}` : js(still.message)})`);
      check(still.ok && still.value!.waitedMs >= cap, `the page really held its frames past the ${cap} ms cap (${still.ok ? `${Math.round(still.value!.waitedMs)} ms` : "rejected"})`);
      for (const [selector, why] of [["#settle-pulse", /animation/], ["#settle-drift", /moved/]] as const) {
        await hold();
        const out = await outcome(selector, cap);
        check(!out.ok && out.message.startsWith(`not settled: ${selector} `) && why.test(out.message) && !/no frame came/.test(out.message) && out.ms <= cap + 500, `behind the same long task ${selector} is still "not settled" on its own frame, not the backstop, within cap + 500 ms (${out.ok ? `resolved after ${out.ms} ms` : `${out.ms} ms, ${js(out.message)}`})`);
      }
    } finally {
      await unject();
    }
  });

  it("settle: reduced motion", async () => {
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    try {
      await tapDoor(PHONE);
      if (!check(await appears(PANEL, 3000), "with reduced motion a tap on the door opens Settings")) return;
      const moving = await evaluate<number>(running(PANEL));
      check(moving === 0, `with reduced motion the panel shows no running animation as it appears (${moving} running)`);
      const out = await outcome(PANEL, OPEN_CAP_MS);
      check(out.ok && out.value!.frames <= 2, `settle() resolves within two animation frames (${out.ok ? `${out.value!.frames} frames, ${out.ms} ms` : out.message})`);
      const right = await evaluate<{ right: number; inner: number; ends: { name: string }[] }>(`({ right: document.querySelector(${js(PANEL)}).getBoundingClientRect().right, inner: innerWidth, ends: window.__ends })`);
      check(Math.abs(right.right - right.inner) <= 0.5 && !right.ends.some((e) => e.name === "settings-slide"), `and the panel is in place with no slide (right ${right.right.toFixed(1)} of ${right.inner}, ends ${js(right.ends.map((e) => e.name))})`);
    } finally {
      await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    }
  });

  it("settle: widths", async () => {
    for (const metrics of WIDTHS) await slideIn(metrics, `at ${metrics.width} px`);
  });

  it("settle: loaded waits for a page whose script is held back", async () => {
    await evaluate(`location.assign("/?settle-load")`);
    await send("Emulation.setScriptExecutionDisabled", { value: true });
    try {
      let out;
      try {
        out = await loaded(evaluate, "?settle-load");
      } catch (error) {
        check(false, `loaded() resolves once ?settle-load has loaded (${(error as Error).message})`);
        return;
      }
      const page = await evaluate<{ search: string; state: string; app: number }>(`({ search: location.search, state: document.readyState, app: document.getElementById("root")?.childElementCount ?? -1 })`);
      check(page.search === "?settle-load" && page.state === "complete", `read right after loaded(), the page is ?settle-load and complete (${js(page)}, waited ${out.waitedMs} ms)`);
      check(page.app === 0, `the app's script was held back: #root is empty (${page.app} children)`);
      const cap = 300;
      const start = Date.now();
      const never = await loaded(evaluate, "?settle-never", { capMs: cap }).then(() => "", (error: Error) => error.message);
      const ms = Date.now() - start;
      check(/^not loaded: \?settle-never/.test(never), `loaded() for a page that never comes rejects "not loaded" naming it (${js(never)})`);
      check(ms >= cap && ms <= cap + 500, `it waits out its ${cap} ms cap and rejects within cap + 500 ms (${ms} ms)`);
    } finally {
      await send("Emulation.setScriptExecutionDisabled", { value: false });
    }
  });

  it("settle: no \"sends nothing\" assert reads right after a settle", async () => {
    const files = readdirSync(join(root, "scripts")).filter((name) => /^check-.*\.ts$/.test(name) && name !== "check-settle.ts" && /from "\.\/settle\.ts"/.test(readFileSync(join(root, "scripts", name), "utf8")));
    check(files.length >= 3, `the checks that wait through settle() are found (${js(files)})`);
    let seen = 0;
    for (const name of files) {
      const lines = readFileSync(join(root, "scripts", name), "utf8").split(/\r?\n/);
      const shape = new Set(["settle", ...lines.flatMap((line) => [...line.matchAll(/const (\w+) = \([^)]*\) => settle\(/g)].map((m) => m[1]))]);
      let wait = /$^/g;
      const lastWait = (j: number) => [...lines[j].matchAll(wait)].at(-1)?.[1];
      const braces = (line: string) => (line.match(/}/g)?.length ?? 0) - (line.match(/{/g)?.length ?? 0);
      // A helper whose own last wait is a settle (tapAt, pressEscape) hands its caller the same two-frame return.
      for (let grew = true; grew; ) {
        grew = false;
        wait = new RegExp(`await (sleep|until|soon|${[...shape].join("|")})\\(`, "g");
        lines.forEach((line, k) => {
          const helper = /^\s*const (\w+) = async \([^)]*\) => \{\s*$/.exec(line)?.[1];
          if (!helper || shape.has(helper)) return;
          let end = k, depth = 0;
          do depth -= braces(lines[end]); while (depth > 0 && ++end < lines.length);
          let m = end;
          while (m > k && !lastWait(m)) m -= 1;
          const last = m > k ? lastWait(m) : undefined;
          if (last && shape.has(last)) {
            shape.add(helper);
            grew = true;
          }
        });
      }
      lines.forEach((line, i) => {
        if (!ABSENT.test(line) || /^\s*await check\("[^"]*", async\b/.test(line)) return;
        seen += 1;
        // Every path to the assert counts: a skippable `if` block is one path through it and one around it.
        const ends: number[] = [];
        let j = i - 1;
        for (; j >= 0 && !lastWait(j) && !/^\s*(it|await check)\(/.test(lines[j]); j -= 1) {
          if (!/^\s*}\s*$/.test(lines[j])) continue;
          let k = j, depth = 0;
          do depth += braces(lines[k]); while (depth > 0 && --k >= 0);
          if (k < 0 || !/^\s*if \(.*\{\s*$/.test(lines[k]) || lines.slice(k, j).some((l) => /^\s*}\s*else\b/.test(l))) continue;
          let m = j - 1;
          while (m > k && !lastWait(m)) m -= 1;
          if (m > k) ends.push(m);
          j = k + 1;
        }
        if (j >= 0) ends.push(j);
        for (const end of ends) {
          const last = lastWait(end);
          if (last && shape.has(last)) check(false, `scripts/${name}:${i + 1} reads that nothing happened right after ${last}() at line ${end + 1}, which returns once a still box reads twice (about two frames): hold the old window with a sleep after it`);
        }
      });
    }
    check(seen >= 42, `the "sends nothing", "adds nothing", "does not unlock", "has not opened by itself", "keeps the stored name", "writes 0 times", "no jump", "nothing asks for sign-in", "no sign-in asked", "asked the network for nothing", "stays after the paste", "does not ask for a title", "stays open", "leaves the builder open" and "put the held song back" asserts in those checks are found (${seen})`);
  });

  for (const [name, body] of cases) {
    const before = failures;
    try {
      await body();
    } catch (error) {
      check(false, `${name}: ${(error as Error).message}`);
    }
    console.log(`${failures === before ? "ok  " : "FAIL"} ${name}`);
  }
}

await main().catch((error) => {
  failures += 1;
  console.log(`FAIL check:settle could not run: ${(error as Error).stack ?? error}`);
});
if (failures > 0) {
  console.log(`check:settle: ${failures} FAIL`);
  process.exit(1);
}
console.log("check:settle passed");
