import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import { openSite } from "./chrome.ts";
import {
  type LookState,
  type Outbound,
  GLIDE_MS,
  initialLook,
  touchAction,
  startDrag,
  dragTo,
  release,
  easeOut,
  tick,
  tagText,
  showBandLine,
} from "../src/look-ahead.ts";

const tests: { name: string; fn: () => void }[] = [];
let failed = 0;

function test(name: string, fn: () => void): void {
  tests.push({ name, fn });
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    console.error(`  FAIL: ${message}`);
    failed++;
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    console.error(
      `  FAIL: ${message} (got ${actual}, expected ${expected})`
    );
    failed++;
  }
}

function countOutbound(
  ...results: { state: LookState; out: Outbound[] }[]
): number {
  return results.reduce((sum, r) => sum + r.out.length, 0);
}

test("touchAction in gig", () => {
  assertEqual(touchAction(true), "look-ahead", "touchAction(true)");
});

test("touchAction not in gig", () => {
  assertEqual(touchAction(false), "stop-scroll", "touchAction(false)");
});

test("startDrag outside gig leaves state locked", () => {
  const s = initialLook(300);
  const result = startDrag(s, false);
  assertEqual(result.state.mode, "locked", "mode is locked");
  assertEqual(result.state.px, 300, "px unchanged");
  assertEqual(tagText(result.state), "", "tagText is empty");
  assertEqual(result.out.length, 0, "out is empty");
});

test("startDrag in gig transitions to looking", () => {
  const s = initialLook(300);
  const result = startDrag(s, true);
  assertEqual(result.state.mode, "looking", "mode is looking");
  assertEqual(tagText(result.state), "Looking ahead", "tagText correct");
  assertEqual(showBandLine(result.state), true, "showBandLine true");
  assertEqual(result.out.length, 0, "out is empty");
});

test("dragTo while looking updates px", () => {
  const s = initialLook(300);
  const looking = startDrag(s, true).state;
  const result = dragTo(looking, 900);
  assertEqual(result.state.px, 900, "px is 900");
  assertEqual(result.out.length, 0, "out is empty");
});

test("dragTo clamps negative to 0", () => {
  const s = initialLook(300);
  const looking = startDrag(s, true).state;
  const result = dragTo(looking, -50);
  assertEqual(result.state.px, 0, "px is 0");
});

test("dragTo while locked does nothing", () => {
  const s = initialLook(300);
  const result = dragTo(s, 900);
  assertEqual(result.state.mode, "locked", "mode unchanged");
  assertEqual(result.state.px, 300, "px unchanged");
});

test("tick while looking leaves px unchanged", () => {
  const s = initialLook(300);
  const looking = startDrag(s, true).state;
  const dragged = dragTo(looking, 900).state;
  const result = tick(dragged, 500, 300);
  assertEqual(result.px, 900, "px unchanged");
  assertEqual(result.mode, "looking", "mode unchanged");
});

test("full drag+release+ticks produces zero Outbound messages", () => {
  const s = initialLook(300);
  const r1 = startDrag(s, true);
  const r2 = dragTo(r1.state, 900);
  const r3 = release(r2.state, 1000);
  const r4 = tick(r3.state, 1100, 300);
  const r5 = tick(r4, 1200, 300);
  const r6 = tick(r5, 1400, 300);
  const total = countOutbound(r1, r2, r3);
  assertEqual(r6.mode, "locked", "locked after glide");
  assertEqual(total, 0, "total Outbound messages");
});

test("release at t=1000 then tick at 1200 px between values", () => {
  const s = initialLook(300);
  const looking = startDrag(s, true).state;
  const dragged = dragTo(looking, 900).state;
  const released = release(dragged, 1000).state;
  const ticked = tick(released, 1200, 300);
  assert(
    ticked.px > 300 && ticked.px < 900,
    `px ${ticked.px} between 300 and 900`
  );
});

test("tick at 1400 locks at band place", () => {
  const s = initialLook(300);
  const looking = startDrag(s, true).state;
  const dragged = dragTo(looking, 900).state;
  const released = release(dragged, 1000).state;
  const ticked = tick(released, 1400, 300);
  assertEqual(ticked.mode, "locked", "mode locked");
  assertEqual(ticked.px, 300, "px exactly bandPx");
});

test("tick at 1399 not yet locked", () => {
  const s = initialLook(300);
  const looking = startDrag(s, true).state;
  const dragged = dragTo(looking, 900).state;
  const released = release(dragged, 1000).state;
  const ticked = tick(released, 1399, 300);
  assertEqual(ticked.mode, "gliding", "mode still gliding");
  assert(ticked.px !== 300, "px not yet at bandPx");
});

test("band moves during drag before release", () => {
  const s = initialLook(300);
  const looking = startDrag(s, true).state;
  const dragged = dragTo(looking, 900).state;
  const released = release(dragged, 1000).state;
  const ticked1 = tick(released, 1400, 500); // band moved to 500
  assertEqual(ticked1.px, 500, "px locked at new band place");
});

test("release at 1000 drag to 900 band at 300->500 tick at 1450", () => {
  const s = initialLook(300);
  const looking = startDrag(s, true).state;
  const dragged = dragTo(looking, 900).state;
  const released = release(dragged, 1000).state;
  const ticked = tick(released, 1450, 500);
  assertEqual(ticked.mode, "locked", "mode locked");
  assertEqual(ticked.px, 500, "px at new band place");
});

test("glide is monotonic toward band", () => {
  const s = initialLook(300);
  const looking = startDrag(s, true).state;
  const dragged = dragTo(looking, 900).state;
  const released = release(dragged, 1000).state;

  let prev = 900;
  for (let t = 1000 + 50; t < 1000 + GLIDE_MS; t += 50) {
    const current = tick(released, t, 300).px;
    const distFromBand = Math.abs(current - 300);
    const prevDistFromBand = Math.abs(prev - 300);
    assert(
      distFromBand < prevDistFromBand || distFromBand === prevDistFromBand,
      `monotonic at t=${t}: ${current} toward 300`
    );
    prev = current;
  }
});

test("easeOut(0) = 0", () => {
  assertEqual(easeOut(0), 0, "easeOut(0)");
});

test("easeOut(1) = 1", () => {
  assertEqual(easeOut(1), 1, "easeOut(1)");
});

test("easeOut(2) clamped to 1", () => {
  assertEqual(easeOut(2), 1, "easeOut(2)");
});

test("locked tick follows bandPx", () => {
  const s = initialLook(300);
  const ticked = tick(s, 1000, 500);
  assertEqual(ticked.px, 500, "px follows bandPx");
  assertEqual(ticked.mode, "locked", "mode locked");
});

// Run all tests
for (const t of tests) {
  try {
    t.fn();
    console.log(`ok ${t.name}`);
  } catch (e) {
    console.error(`FAIL ${t.name} (exception: ${e})`);
    failed++;
  }
}

// The wired flow in Chrome at 390×844 (PLAN.md 7.18): the real sheet and `useAutoScroll` on a band clock the page holds
// still or moves on, driven by touch events from DevTools. The timed motion runs the chart's top at the view's top to its
// bottom at the view's bottom over 100 s of band time, so the band's place at band second `t` is start + (end − start) · t/100
// and the song is `t`/100 of the way down the chart.
const root = fileURLToPath(new URL("..", import.meta.url));
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
const RUNTIME_S = 100;
const HARNESS = `
  import { useEffect, useLayoutEffect, useReducer, useState } from "react";
  import { createRoot } from "react-dom/client";
  import { useBandFollow } from "./src/gig-live.tsx";
  import { reduce, startGig } from "./src/gig-state.ts";
  import { useAutoScroll } from "./src/hooks.ts";
  import { LeadSheet } from "./src/sheet.tsx";
  import { DEFAULT_METRONOME_PREFS } from "./src/metronome.ts";
  import "./src/styles.css";
  import "./src/metronome.css";

  const w = window;
  const motion = { kind: "timed", rate: 1, progressAt: (at) => Math.min(1, Math.max(0, at / ${RUNTIME_S})), startAt: (p) => p * ${RUNTIME_S}, holdOpening: false };
  const bandTime = () => w.__band;
  function Harness({ song, gig, playing, bare }) {
    const [on, setOn] = useState(true);
    // Between songs there is no chart to place the band on: the scroll starts with no #chord-section.
    useLayoutEffect(() => void (bare && document.getElementById("chord-section")?.removeAttribute("id")), []);
    // A redial, as when a phone drops out and rescans, hands the scroll a new band clock reading the same band time.
    const [time, setTime] = useState(() => (gig ? bandTime : undefined));
    w.__redial = () => setTime(() => () => w.__band);
    useAutoScroll(on, motion, "plan", (reason) => { w.__stops.push(reason); setOn(false); }, time);
    const metronome = { bpm: 96, playing, setBpm() {}, nudge() {}, toggle() {}, stop() {}, prefs: DEFAULT_METRONOME_PREFS, setPrefs: (patch) => w.__prefs.push(patch) };
    return (
      <div className="scroll" id="sheet-scroll" style={{ height: "100vh" }}>
        <LeadSheet song={song} scale={1} semitones={0} notation="notes" metronome={metronome} />
      </div>
    );
  }
  let mounted = null;
  w.__mount = (song, gig, playing = false, bare = false) => {
    mounted?.unmount();
    w.__stops = [];
    w.__prefs = [];
    w.__band = 0;
    mounted = createRoot(document.getElementById("root"));
    mounted.render(<Harness song={song} gig={gig} playing={playing} bare={bare} />);
  };
  w.__unmount = () => {
    mounted?.unmount();
    mounted = null;
  };

  // Two phones in one gig: each is an iframe running this bundle, and both read one gig state the page holds, moved
  // only by the real reduce, so a tap from anyone but the leader is refused as it is on the band's phones.
  w.__newGig = () => {
    const gig = {
      state: startGig({ gigId: "g-drag", order: ["s-one"], leader: "lee", admin: "lee", backup: null, lineup: ["lee", "sam"], route: "auto", scrollAlong: true, now: 0 }),
      band: 0,
      ops: 0,
      taps: [],
      listeners: new Set(),
    };
    gig.tap = (me, body) => {
      gig.ops += 1;
      const out = reduce(gig.state, { ...body, opId: me + "-" + gig.ops, epoch: gig.state.epoch }, { by: me, now: gig.band, lead: 150 });
      gig.taps.push({ by: me, kind: body.kind, fromSec: body.fromSec ?? null, ok: out.ok });
      if (out.ok) gig.state = out.state;
      gig.listeners.forEach((listener) => listener());
      return out;
    };
    gig.setBand = (ms) => {
      gig.band = ms;
      gig.listeners.forEach((listener) => listener());
    };
    w.__gig = gig;
  };
  function Phone({ song, me }) {
    const gig = w.top.__gig;
    const [, redraw] = useReducer((n) => n + 1, 0);
    useEffect(() => {
      gig.listeners.add(redraw);
      return () => void gig.listeners.delete(redraw);
    }, []);
    const [session] = useState(() => ({
      view: () => ({ state: gig.state, leading: gig.state.leader === me }),
      bandNow: () => gig.band,
      bandAt: () => gig.band,
      click: () => null,
      tap: (body) => gig.tap(me, body),
    }));
    const [on, setOn] = useState(false);
    const metronome = { bpm: 96, playing: false, setBpm() {}, nudge() {}, toggle() {}, stop() {}, prefs: DEFAULT_METRONOME_PREFS, setPrefs() {} };
    const time = useBandFollow({ pack: null, session }, { current: () => {} }, metronome, song, { setScrolling: setOn });
    useAutoScroll(on, motion, "plan", (reason) => { w.__stops.push(reason); setOn(false); }, time);
    return (
      <div className="scroll" id="sheet-scroll" style={{ height: "100vh" }}>
        <LeadSheet song={song} scale={1} semitones={0} notation="notes" metronome={metronome} />
      </div>
    );
  }
  let phone = null;
  w.__mountPhone = (song, me) => {
    phone?.unmount();
    document.getElementById("root").replaceChildren();
    w.__stops = [];
    w.__prefs = [];
    phone = createRoot(document.getElementById("root"));
    phone.render(<Phone song={song} me={me} />);
  };
  w.__sent = 0;
  const count = (owner, name) => {
    const real = owner?.[name];
    if (!real) return;
    owner[name] = function (...args) {
      w.__sent += 1;
      return real.apply(this, args);
    };
  };
  count(window, "fetch");
  count(navigator, "sendBeacon");
  count(WebSocket.prototype, "send");
  count(globalThis.RTCDataChannel?.prototype, "send");
  count(XMLHttpRequest.prototype, "send");
  count(BroadcastChannel.prototype, "postMessage");
`;

async function browserCases(): Promise<number> {
  let failures = 0;
  const check = (ok: boolean, message: string) => {
    if (!ok) failures += 1;
    console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
  };
  const library = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: { title: string; body: unknown[] }[] };
  const base = library.songs.find((song) => song.title === "Give Me One Reason")!;
  const song = { ...base, body: [...base.body, ...base.body, ...base.body] };
  const bundled = await bundle({
    stdin: { contents: HARNESS, resolveDir: root, loader: "tsx", sourcefile: "look-ahead-harness.tsx" },
    bundle: true,
    write: false,
    outdir: join(root, ".look-ahead-harness"),
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    loader: { ".woff2": "empty", ".woff": "empty", ".svg": "dataurl", ".png": "dataurl" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const script = bundled.outputFiles.find((file) => file.path.endsWith(".js"))!.text;
  const css = bundled.outputFiles.filter((file) => file.path.endsWith(".css")).map((file) => file.text).join("\n");

  const site = await openSite(root, "check-look-ahead");
  const { send, evaluate } = site;
  try {
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", PHONE);
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const loaded = new Promise((resolve) => setTimeout(resolve, 1500));
    await send("Page.navigate", { url: `${site.origin}/look-ahead-harness` });
    await loaded;
    await evaluate(`(() => {
      document.open();
      document.write('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><div id="root"></div></body></html>');
      document.close();
      const style = document.createElement("style");
      style.textContent = ${JSON.stringify(css)};
      document.head.append(style);
    })()`);
    await send("Runtime.evaluate", { expression: script });

    const frames = (count = 1) => evaluate(`new Promise((done) => { let left = ${count}; const tick = () => (--left > 0 ? requestAnimationFrame(tick) : done(null)); requestAnimationFrame(tick); })`);
    const pause = (ms: number) => evaluate(`new Promise((done) => setTimeout(done, ${ms}))`);
    type Seen = { top: number; start: number; end: number; chartHeight: number; tag: string | null; line: number | null; stops: string[]; sent: number; prefs: number; bare: boolean };
    const seen = () =>
      evaluate<Seen>(`(() => {
        const el = document.getElementById("sheet-scroll");
        const chart = document.getElementById("chord-section") ?? el.querySelector(".chart");
        const start = chart.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
        const tag = document.querySelector("article.sheet .look-tag");
        const line = chart.querySelector(".band-line");
        return {
          top: el.scrollTop,
          start,
          end: start + chart.offsetHeight - el.clientHeight,
          chartHeight: chart.offsetHeight,
          tag: tag && tag.getClientRects().length ? tag.innerText.trim() : null,
          line: line && line.getClientRects().length ? line.getBoundingClientRect().top - chart.getBoundingClientRect().top : null,
          stops: window.__stops,
          sent: window.__sent,
          prefs: window.__prefs.length,
          bare: !document.getElementById("chord-section"),
        };
      })()`);
    const bandPlace = (s: Seen, second: number) => s.start + (s.end - s.start) * (second / RUNTIME_S);
    const setBand = async (second: number) => {
      await evaluate(`window.__band = ${second * 1000}`);
      await frames(8);
    };
    const X = 200;
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", y = 0) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: X, y }] });
    /** A slow finger from y 700 to 460, so the sheet scrolls about 240 px ahead and no fling follows. */
    const dragUp = async () => {
      await touch("touchStart", 700);
      for (let y = 690; y >= 460; y -= 10) {
        await touch("touchMove", y);
        await frames(1);
      }
      await pause(150);
      await touch("touchMove", 460);
      await frames(4);
    };
    /** Lets go and reports how long the sheet took, from the touchend, to sit within 2 px of `target`. */
    const letGoTo = async (target: number) => {
      await evaluate(`(() => {
        const el = document.getElementById("sheet-scroll");
        window.__landed = null;
        window.__released = null;
        window.__track = [];
        addEventListener("touchend", () => (window.__released = performance.now()), { capture: true, once: true });
        const watch = () => {
          if (window.__released !== null) window.__track.push(el.scrollTop);
          if (window.__released !== null && Math.abs(el.scrollTop - ${target}) < 2) return (window.__landed = performance.now() - window.__released);
          requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
      })()`);
      await touch("touchEnd");
      await pause(700);
      return evaluate<number | null>("window.__landed");
    };
    /** `letGoTo` the band's place at `second`. */
    const letGo = async (second: number) => letGoTo(bandPlace(await seen(), second));
    const wheel = () => send("Input.dispatchMouseEvent", { type: "mouseWheel", x: X, y: 400, deltaX: 0, deltaY: 300 });
    const near = (a: number | null, b: number, tolerance: number) => a !== null && Math.abs(a - b) <= tolerance;
    /** The frames from the last release to landing on `target`: each one no farther from it than the one before, and at least five in between, so it glides and does not jump. */
    const glide = async (target: number) => {
      const track = await evaluate<number[]>("window.__track");
      const away = track.map((top) => Math.abs(top - target));
      const toward = away.every((each, i) => i === 0 || each <= away[i - 1] + 1);
      const between = new Set(track.filter((top, i) => away[i] > 2 && Math.abs(top - track[0]) > 2).map(Math.round)).size;
      return { ok: toward && between >= 5, words: `toward ${toward}, ${between} frames in between` };
    };

    // Sanity: a counted send is seen, so a zero below means nothing went out.
    await evaluate(`fetch("data:,probe").catch(() => {}); window.__sent`);
    check((await evaluate<number>("window.__sent")) === 1, "the outbound counter sees a send (control)");

    await evaluate(`window.__mount(${JSON.stringify(song)}, true)`);
    await frames(10);
    await evaluate("window.__sent = 0");
    await setBand(30);
    let s = await seen();
    check(s.end - s.start > 1500 && near(s.top, bandPlace(s, 30), 2), `in a gig the locked sheet sits on the band's place (top ${s.top.toFixed(1)}, band ${bandPlace(s, 30).toFixed(1)})`);
    check(s.tag === null && s.line === null, "a locked sheet shows no tag and no gold line");

    await touch("touchStart", 600);
    await frames(2);
    const pressed = await seen();
    await setBand(32);
    const pressedOn = await seen();
    await touch("touchEnd");
    await frames(2);
    s = await seen();
    check(
      pressed.tag === null && pressed.line === null && pressedOn.tag === null && near(pressedOn.top, bandPlace(pressedOn, 32), 2) && s.tag === null && near(s.top, bandPlace(s, 32), 2) && s.stops.length === 0,
      `a tap on the chart in a gig does not look ahead: no tag, and the sheet keeps following the band under the finger (tag ${JSON.stringify(pressed.tag)}, then ${JSON.stringify(pressedOn.tag)} at top ${pressedOn.top.toFixed(1)}, band ${bandPlace(pressedOn, 32).toFixed(1)}, after the lift ${JSON.stringify(s.tag)})`,
    );
    await setBand(30);

    await evaluate(`document.getElementById("sheet-scroll").scrollTo(0, 0)`);
    await frames(3);
    s = await seen();
    check(
      s.tag === null && s.line === null && near(s.top, bandPlace(s, 30), 2),
      `a scroll the app writes (its reset to the top on a new route) is not looking ahead: no tag, and the sheet is back on the band (tag ${JSON.stringify(s.tag)}, top ${s.top.toFixed(1)}, band ${bandPlace(s, 30).toFixed(1)})`,
    );

    await dragUp();
    s = await seen();
    const ahead = s.top;
    check(
      s.tag === "Looking ahead" && s.stops.length === 0 && s.sent === 0 && ahead - bandPlace(s, 30) > 100,
      `a drag in a gig shows 'Looking ahead' and sends no message on any link (tag ${JSON.stringify(s.tag)}, stops ${JSON.stringify(s.stops)}, sent ${s.sent}, ahead by ${(ahead - bandPlace(s, 30)).toFixed(1)} px)`,
    );
    check(
      near(s.line, 0.3 * s.chartHeight, 3),
      `the thin gold line marks the band's place while looking ahead (line at ${s.line?.toFixed(1)} px down the chart, song at ${(0.3 * s.chartHeight).toFixed(1)})`,
    );
    await pause(300);
    s = await seen();
    check(near(s.top, ahead, 1), `while looking the band's scroll leaves this phone's chart where the finger put it (${ahead.toFixed(1)} then ${s.top.toFixed(1)})`);

    let landed = await letGo(30);
    s = await seen();
    check(
      landed !== null && landed <= 450 && near(s.top, bandPlace(s, 30), 2),
      `on release the scroll reaches the band's place within 450 ms (took ${landed?.toFixed(0)} ms, top ${s.top.toFixed(1)}, band ${bandPlace(s, 30).toFixed(1)})`,
    );
    let glided = await glide(bandPlace(s, 30));
    check(glided.ok, `the release glides to the band's place frame by frame, never jumping (${glided.words})`);
    check(s.tag === null && s.line === null, `once locked again the tag and the gold line are gone (tag ${JSON.stringify(s.tag)}, line ${s.line})`);

    await dragUp();
    const before = (await seen()).top;
    await setBand(50);
    s = await seen();
    const heldWhileBandMoved = near(s.top, before, 1);
    check(near(s.line, 0.5 * s.chartHeight, 3), `the gold line follows the band while looking ahead (line ${s.line?.toFixed(1)}, song ${(0.5 * s.chartHeight).toFixed(1)})`);
    landed = await letGo(50);
    s = await seen();
    check(
      heldWhileBandMoved && landed !== null && landed <= 450 && near(s.top, bandPlace(s, 50), 2),
      `if the band moved during the drag it lands on the new place (held ${heldWhileBandMoved}, took ${landed?.toFixed(0)} ms, top ${s.top.toFixed(1)}, band ${bandPlace(s, 50).toFixed(1)})`,
    );
    glided = await glide(bandPlace(s, 50));
    check(glided.ok, `after the band moved, the release glides toward the new place, never the old one (${glided.words})`);
    await setBand(60);
    s = await seen();
    check(near(s.top, bandPlace(s, 60), 2), `after the glide the sheet is locked to the band again (top ${s.top.toFixed(1)}, band ${bandPlace(s, 60).toFixed(1)})`);
    check(s.stops.length === 0 && s.sent === 0, `the whole look ahead sent nothing and never stopped the band's scroll (stops ${JSON.stringify(s.stops)}, sent ${s.sent})`);

    await dragUp();
    await evaluate("window.__redial()");
    await frames(10);
    s = await seen();
    const redialed = s.tag === null && s.line === null && near(s.top, bandPlace(s, 60), 2);
    await touch("touchEnd");
    await frames(4);
    await setBand(70);
    s = await seen();
    check(
      redialed && near(s.top, bandPlace(s, 70), 2) && s.stops.length === 0,
      `a phone that drops out and rescans mid-look goes back to the band's place, locked, with no tag (back ${redialed}, top ${s.top.toFixed(1)}, band ${bandPlace(s, 70).toFixed(1)})`,
    );
    await dragUp();
    s = await seen();
    const againTag = s.tag;
    landed = await letGo(70);
    s = await seen();
    check(
      againTag === "Looking ahead" && landed !== null && landed <= 450 && s.tag === null,
      `after the rescan a drag looks ahead and glides back again (tag ${JSON.stringify(againTag)}, took ${landed?.toFixed(0)} ms)`,
    );

    await dragUp();
    await touch("touchEnd");
    await pause(120);
    await touch("touchStart", 700);
    await frames(2);
    s = await seen();
    const caught = s.top;
    const caughtTag = s.tag;
    const caughtAway = caught - bandPlace(s, 70);
    await pause(300);
    s = await seen();
    const heldCaught = near(s.top, caught, 15);
    landed = await letGo(70);
    s = await seen();
    check(
      caughtAway > 20 && caughtTag === "Looking ahead" && heldCaught && landed !== null && landed <= 450 && near(s.top, bandPlace(s, 70), 2) && s.tag === null,
      `a finger that catches the chart mid-glide holds it there, looking ahead, and the next release glides back (caught ${caughtAway.toFixed(1)} px off the band, tag ${JSON.stringify(caughtTag)}, held ${heldCaught}, took ${landed?.toFixed(0)} ms)`,
    );

    await setBand(30);
    await wheel();
    await pause(50);
    await touch("touchStart", 600);
    await frames(2);
    s = await seen();
    const stopped = s.top;
    const stoppedAway = stopped - bandPlace(s, 30);
    await pause(500);
    s = await seen();
    const heldStill = s.top - stopped;
    const heldTag = s.tag;
    landed = await letGo(30);
    s = await seen();
    check(
      stoppedAway > 150 && Math.abs(heldStill) <= 2 && heldTag === "Looking ahead" && landed !== null && landed <= 450 && near(s.top, bandPlace(s, 30), 2),
      `a finger that lands just after a wheel holds the chart still, looking ahead, until it lifts (ahead ${stoppedAway.toFixed(1)} px, moved ${heldStill.toFixed(1)} px in 500 ms, tag ${JSON.stringify(heldTag)}, took ${landed?.toFixed(0)} ms)`,
    );

    await dragUp();
    await touch("touchEnd");
    await pause(120);
    const midGlide = (await seen()).top;
    await evaluate(`(() => {
      const el = document.getElementById("sheet-scroll");
      window.__landed = null;
      window.__wheeled = performance.now();
      window.__watching = false;
      const watch = () => {
        if (window.__watching && Math.abs(el.scrollTop - window.__target) < 2) return (window.__landed = performance.now() - window.__wheeled);
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    })()`);
    await wheel();
    await frames(6);
    s = await seen();
    const pastGlide = s.top - midGlide;
    const wheelMidTag = s.tag;
    await evaluate(`window.__target = ${bandPlace(s, 30)}; window.__watching = true`);
    await pause(900);
    landed = await evaluate<number | null>("window.__landed");
    s = await seen();
    check(
      pastGlide >= 150 && wheelMidTag === "Looking ahead" && landed !== null && landed <= 600 && near(s.top, bandPlace(s, 30), 2) && s.tag === null,
      `a wheel that arrives mid-glide looks ahead from there, then glides back to the band (past the glide by ${pastGlide.toFixed(1)} px, tag ${JSON.stringify(wheelMidTag)}, landed ${landed?.toFixed(0)} ms after the wheel)`,
    );

    // DevTools touch makes no fling, so a scroll with no input of its own just after the lift stands in for one.
    await dragUp();
    await touch("touchEnd");
    await evaluate(`document.getElementById("sheet-scroll").scrollBy(0, 300)`);
    await frames(4);
    s = await seen();
    const flung = s.top - bandPlace(s, 30);
    const flungTag = s.tag;
    await pause(900);
    s = await seen();
    check(
      flung > 400 && flungTag === "Looking ahead" && near(s.top, bandPlace(s, 30), 2) && s.tag === null,
      `the fling after a look's release keeps looking ahead from where it carries the chart, then glides back (ahead ${flung.toFixed(1)} px, tag ${JSON.stringify(flungTag)}, then top ${s.top.toFixed(1)}, band ${bandPlace(s, 30).toFixed(1)}, tag ${JSON.stringify(s.tag)})`,
    );

    await evaluate(`window.__mount(${JSON.stringify(song)}, true, true)`);
    await frames(10);
    await setBand(30);
    const pill = await evaluate<{ x: number; y: number } | null>(`(() => {
      const pill = document.querySelector("article.sheet .beat-pill");
      if (!pill) return null;
      const box = pill.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    })()`);
    if (pill) {
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pill] });
      await frames(2);
      const during = await seen();
      await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await frames(4);
      s = await seen();
      check(
        during.tag === null && s.tag === null && s.prefs === 1 && s.stops.length === 0,
        `tapping the beat pill in a gig changes Sound and Dot and does not look ahead (tag ${JSON.stringify(during.tag)}, taps ${s.prefs}, stops ${JSON.stringify(s.stops)})`,
      );

      // The pill stops its pointerdown, so a pan that starts on it reaches the sheet only as scrolling.
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pill] });
      for (let dy = 10; dy <= 240; dy += 10) {
        await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: pill.x, y: pill.y + dy }] });
        await frames(1);
      }
      await pause(150);
      await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: pill.x, y: pill.y + 240 }] });
      await frames(4);
      s = await seen();
      const back = bandPlace(s, 30) - s.top;
      const panTag = s.tag;
      landed = await letGo(30);
      s = await seen();
      check(
        panTag === "Looking ahead" && back > 150 && landed !== null && landed <= 450 && near(s.top, bandPlace(s, 30), 2) && s.tag === null && s.stops.length === 0,
        `a pan that starts on the beat pill in a gig looks back and glides to the band on release (back ${back.toFixed(1)} px, tag ${JSON.stringify(panTag)}, took ${landed?.toFixed(0)} ms, stops ${JSON.stringify(s.stops)})`,
      );

      await wheel();
      await frames(6);
      s = await seen();
      const wheeled = s.top - bandPlace(s, 30);
      const wheelTag = s.tag;
      await pause(700);
      s = await seen();
      check(
        wheelTag === "Looking ahead" && wheeled > 150 && near(s.top, bandPlace(s, 30), 2) && s.tag === null && s.stops.length === 0,
        `a wheel in a gig looks ahead, then glides back to the band once the sheet is still (ahead ${wheeled.toFixed(1)} px, tag ${JSON.stringify(wheelTag)}, then top ${s.top.toFixed(1)}, band ${bandPlace(s, 30).toFixed(1)}, tag ${JSON.stringify(s.tag)})`,
      );

      // A finger on the pill reaches the sheet only as touchstart, so it alone must keep the quiet timer from letting go.
      await setBand(30);
      await wheel();
      await pause(50);
      await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pill] });
      await frames(2);
      s = await seen();
      const pillStopped = s.top;
      const pillAway = pillStopped - bandPlace(s, 30);
      await pause(500);
      s = await seen();
      const pillHeld = s.top - pillStopped;
      const pillHeldTag = s.tag;
      landed = await letGo(30);
      s = await seen();
      check(
        pillAway > 150 && Math.abs(pillHeld) <= 2 && pillHeldTag === "Looking ahead" && landed !== null && landed <= 450 && near(s.top, bandPlace(s, 30), 2) && s.tag === null,
        `a finger on the beat pill just after a wheel holds the chart still, looking ahead, until it lifts (ahead ${pillAway.toFixed(1)} px, moved ${pillHeld.toFixed(1)} px in 500 ms, tag ${JSON.stringify(pillHeldTag)}, took ${landed?.toFixed(0)} ms)`,
      );
    } else check(false, "the beat pill shows while the metronome plays");

    await evaluate(`window.__mount(${JSON.stringify(song)}, true, false, true)`);
    await frames(10);
    s = await seen();
    const bareFrom = s.top;
    await dragUp();
    s = await seen();
    const bareAhead = s.top;
    const bareTag = s.tag;
    landed = await letGoTo(0);
    s = await seen();
    check(
      s.bare && near(bareFrom, 0, 2) && bareAhead > 100 && bareTag === "Looking ahead" && landed !== null && landed <= 450 && near(s.top, 0, 2) && s.tag === null && s.stops.length === 0,
      `between songs (no band place on a chart) a drag looks ahead and glides back to the top (no #chord-section ${s.bare}, ahead ${bareAhead.toFixed(1)} px, tag ${JSON.stringify(bareTag)}, took ${landed?.toFixed(0)} ms, top ${s.top.toFixed(1)}, tag after ${JSON.stringify(s.tag)})`,
    );

    await evaluate(`window.__mount(${JSON.stringify(song)}, false)`);
    await frames(30);
    const touchedAt = (await seen()).top;
    await touch("touchStart", 600);
    await frames(2);
    await touch("touchEnd");
    await frames(4);
    s = await seen();
    const releasedAt = s.top;
    const releasedTag = s.tag;
    await pause(2500);
    const touchLater = await seen();
    check(
      s.stops.length === 0 && releasedTag === null && releasedAt - touchedAt >= -1 && touchLater.stops.length === 0 && touchLater.tag === null && touchLater.top > releasedAt + 2,
      `outside a gig a touch keeps scrolling from where the sheet was (stops ${JSON.stringify(touchLater.stops)}, tag ${JSON.stringify(releasedTag)}, top ${touchedAt.toFixed(1)} at the touch, ${releasedAt.toFixed(1)} at the lift, ${touchLater.top.toFixed(1)} 2.5 s later)`,
    );

    // A made-up chart with the same sections and chords, so the drag cases carry no real lyrics.
    const WORDS = ["paper", "lantern", "river", "slow", "copper", "morning", "window", "road", "summer", "train"];
    const madeLine = (length: number, seed: number) => {
      let line = "";
      for (let i = seed; line.length < length; i++) line += (line ? " " : "") + WORDS[i % WORDS.length];
      return line.slice(0, length).trimEnd();
    };
    const madeUp = {
      ...song,
      id: "made-up-drag",
      title: "Paper Lanterns",
      artist: "Test Band",
      body: (song.body as { heading: string; lines: Record<string, string>[] }[]).map((section, s) => ({
        ...section,
        lines: section.lines.map((line, l) =>
          line.lyrics !== undefined ? { ...line, lyrics: madeLine(line.lyrics.length, s + l) } : line.note !== undefined ? { note: "Instrumental, made up for the check" } : line,
        ),
      })),
    };
    // Rule 1, solo: a drag leaves the sheet where the finger put it and the scroll goes on from there, at 390 and 360.
    const speedOf = (at: Seen) => (at.end - at.start) / RUNTIME_S;
    for (const width of [390, 360]) {
      await send("Emulation.setDeviceMetricsOverride", { ...PHONE, width });
      await evaluate(`window.__mount(${JSON.stringify(madeUp)}, false)`);
      await frames(30);
      await dragUp();
      const during = await seen();
      const stamp = `(() => ({ top: document.getElementById("sheet-scroll").scrollTop, at: performance.now() }))()`;
      await evaluate(`addEventListener("touchend", () => (window.__lifted = ${stamp}), { capture: true, once: true })`);
      await touch("touchEnd");
      await frames(2);
      const soon = await evaluate<{ top: number; at: number }>(stamp);
      await pause(1000);
      const later = await seen();
      const last = await evaluate<{ top: number; at: number }>(stamp);
      const lift = await evaluate<{ top: number; at: number }>("window.__lifted");
      const speed = speedOf(later);
      const moved = last.top - lift.top;
      const want = (speed * (last.at - lift.at)) / 1000;
      const soonMax = (speed * (soon.at - lift.at)) / 1000 + 2;
      check(
        during.stops.length === 0 && during.tag === null && near(lift.top, during.top, 1) && soon.top - lift.top >= -1 && soon.top - lift.top <= soonMax && later.stops.length === 0 && later.tag === null && near(moved, want, speed * 0.05 + 2),
        `D1 at ${width} px, outside a gig a drag with Scroll on stays where the finger left it and scrolls on from there (stops ${JSON.stringify(later.stops)}, tag ${JSON.stringify(later.tag)}, top ${lift.top.toFixed(1)} at the lift, ${soon.top.toFixed(1)} ${(soon.at - lift.at).toFixed(0)} ms later, then moved ${moved.toFixed(1)} px in ${((last.at - lift.at) / 1000).toFixed(2)} s, want ${want.toFixed(1)})`,
      );
    }
    await evaluate("window.__unmount()");

    // Rules 2 and 3: two phones side by side, the leader on the left and Sam on the right, each with the real
    // useBandFollow and useAutoScroll over one gig that the leader's scroll started at band time 0.
    await evaluate(`window.__bundle = ${JSON.stringify(script)}; window.__css = ${JSON.stringify(css)}`);
    for (const width of [360, 390]) {
      await send("Emulation.setDeviceMetricsOverride", { ...PHONE, width: width * 2 });
      await evaluate(`(() => {
        document.querySelectorAll("iframe").forEach((frame) => frame.remove());
        document.getElementById("root").style.display = "none";
        window.__newGig();
        window.__gig.tap("lee", { kind: "scrollStart", version: null, rate: 1, fromSec: 0 });
        ["lee", "sam"].forEach((me, i) => {
          const frame = document.createElement("iframe");
          frame.style.cssText = "position:fixed;top:0;left:" + i * ${width} + "px;width:${width}px;height:844px;border:0";
          document.body.append(frame);
          const doc = frame.contentDocument;
          doc.open();
          doc.write('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><div id="root"></div></body></html>');
          doc.close();
          const style = doc.createElement("style");
          style.textContent = window.__css;
          doc.head.append(style);
          const code = doc.createElement("script");
          code.textContent = window.__bundle;
          doc.body.append(code);
          frame.contentWindow.__mountPhone(${JSON.stringify(madeUp)}, me);
        });
      })()`);
      await frames(10);
      const phoneSeen = (i: number) =>
        evaluate<Seen & { rev: number; taps: { by: string; kind: string; fromSec: number | null; ok: boolean }[]; startAt: number | null }>(`(() => {
          const win = document.querySelectorAll("iframe")[${i}].contentWindow;
          const el = win.document.getElementById("sheet-scroll");
          const chart = win.document.getElementById("chord-section");
          const start = chart.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
          const tag = win.document.querySelector("article.sheet .look-tag");
          const steps = window.__gig.state.scroll;
          return {
            top: el.scrollTop,
            start,
            end: start + chart.offsetHeight - el.clientHeight,
            chartHeight: chart.offsetHeight,
            tag: tag && tag.getClientRects().length ? tag.innerText.trim() : null,
            line: null,
            stops: win.__stops,
            sent: win.__sent,
            prefs: 0,
            bare: false,
            rev: window.__gig.state.rev,
            taps: window.__gig.taps,
            startAt: steps[steps.length - 1].value?.startAt ?? null,
          };
        })()`);
      const bandTo = async (second: number) => {
        await evaluate(`window.__gig.setBand(${second * 1000})`);
        await frames(8);
      };
      const fingerAt = (i: number) => async (type: "touchStart" | "touchMove" | "touchEnd", y = 0) =>
        send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: i * width + width / 2, y }] });
      const dragOn = async (i: number) => {
        const finger = fingerAt(i);
        await finger("touchStart", 700);
        for (let y = 690; y >= 460; y -= 10) {
          await finger("touchMove", y);
          await frames(1);
        }
        await pause(150);
        await finger("touchMove", 460);
        await frames(4);
      };

      await bandTo(1);
      await bandTo(31);
      let lee = await phoneSeen(0);
      let sam = await phoneSeen(1);
      const onPlace = lee.top > lee.start && near(sam.top, lee.top, 2) && lee.stops.length === 0 && sam.stops.length === 0;
      const leeBefore = lee;

      await dragOn(0);
      const leeDuring = await phoneSeen(0);
      await fingerAt(0)("touchEnd");
      await frames(2);
      const leeLifted = await phoneSeen(0);
      await pause(500);
      lee = await phoneSeen(0);
      sam = await phoneSeen(1);
      const leeSent = lee.taps.filter((tap) => tap.by === "lee" && tap.kind === "scrollStart" && tap.ok).length - 1;
      const dragged = leeLifted.top - leeBefore.top;
      check(
        onPlace && leeDuring.tag === null && near(leeLifted.top, leeDuring.top, 3) && near(lee.top, leeLifted.top, 2) && lee.tag === null && lee.stops.length === 0,
        `D4 at ${width} px, the leader's drag stays where the leader left it: no 'Looking ahead', no glide back (both on the band first ${onPlace}, tag ${JSON.stringify(leeDuring.tag)} during and ${JSON.stringify(lee.tag)} after, top ${leeDuring.top.toFixed(1)} at the lift, ${leeLifted.top.toFixed(1)} just after, ${lee.top.toFixed(1)} 500 ms later, stops ${JSON.stringify(lee.stops)})`,
      );
      check(
        dragged > 100 && leeSent === 1 && near(sam.top, lee.top, 2) && sam.tag === null && sam.stops.length === 0,
        `D5 at ${width} px, on release the leader's place goes to the band once and Sam's phone goes there (dragged ${dragged.toFixed(1)} px, scrollStart sent ${leeSent}, Sam ${sam.top.toFixed(1)} against the leader's ${lee.top.toFixed(1)}, tag ${JSON.stringify(sam.tag)}, stops ${JSON.stringify(sam.stops)})`,
      );

      const startAt = lee.startAt ?? 0;
      await bandTo(51);
      const leeOn = await phoneSeen(0);
      const samOn = await phoneSeen(1);
      const wantOn = speedOf(leeOn) * ((51_000 - startAt) / 1000);
      check(
        near(leeOn.top - lee.top, wantOn, 2) && near(samOn.top - sam.top, wantOn, 2) && near(samOn.top, leeOn.top, 2) && leeOn.stops.length === 0 && samOn.stops.length === 0,
        `D4/D5 at ${width} px, the band's scroll runs on from the leader's new place on both phones (leader moved ${(leeOn.top - lee.top).toFixed(1)} px, Sam ${(samOn.top - sam.top).toFixed(1)} px, want ${wantOn.toFixed(1)}; Sam ${samOn.top.toFixed(1)}, leader ${leeOn.top.toFixed(1)})`,
      );

      const revBefore = samOn.rev;
      const tapsBefore = samOn.taps.length;
      await dragOn(1);
      const samDuring = await phoneSeen(1);
      const leeWhile = await phoneSeen(0);
      await evaluate(`(() => {
        const win = document.querySelectorAll("iframe")[1].contentWindow;
        const el = win.document.getElementById("sheet-scroll");
        window.__landed = null;
        window.__released = null;
        win.addEventListener("touchend", () => (window.__released = win.performance.now()), { capture: true, once: true });
        const watch = () => {
          if (window.__released !== null && Math.abs(el.scrollTop - ${leeWhile.top}) < 2) return (window.__landed = win.performance.now() - window.__released);
          win.requestAnimationFrame(watch);
        };
        win.requestAnimationFrame(watch);
      })()`);
      await fingerAt(1)("touchEnd");
      await pause(700);
      const landedBack = await evaluate<number | null>("window.__landed");
      const samBack = await phoneSeen(1);
      const leeAfter = await phoneSeen(0);
      check(
        samDuring.tag === "Looking ahead" && samDuring.top - leeWhile.top > 100 && near(leeWhile.top, samOn.top, 2) && landedBack !== null && landedBack <= 450 && samBack.tag === null && near(samBack.top, leeAfter.top, 2) && samBack.rev === revBefore && samBack.taps.length === tapsBefore && samBack.sent === 0 && near(leeAfter.top, leeOn.top, 2),
        `D6 at ${width} px, Sam's drag looks ahead on Sam's phone only and glides back to the leader in 400 ms, with no band move (tag ${JSON.stringify(samDuring.tag)}, ahead ${(samDuring.top - leeWhile.top).toFixed(1)} px, back in ${landedBack?.toFixed(0)} ms, band rev ${revBefore} then ${samBack.rev}, taps ${tapsBefore} then ${samBack.taps.length}, sent ${samBack.sent}, leader at ${leeAfter.top.toFixed(1)} against ${leeOn.top.toFixed(1)})`,
      );

      // A phone that drops out and opens the gig again starts on a fresh sheet at the top.
      await evaluate(`document.querySelectorAll("iframe")[1].contentWindow.__mountPhone(${JSON.stringify(madeUp)}, "sam")`);
      await frames(10);
      const rejoined = await phoneSeen(1);
      const leeNow = await phoneSeen(0);
      check(
        near(rejoined.top, leeNow.top, 2) && rejoined.tag === null && rejoined.stops.length === 0 && rejoined.rev === samBack.rev,
        `D5 at ${width} px, a phone that opens the gig again after the leader's drag lands on the leader's place (Sam ${rejoined.top.toFixed(1)}, leader ${leeNow.top.toFixed(1)}, tag ${JSON.stringify(rejoined.tag)}, band rev ${samBack.rev} then ${rejoined.rev})`,
      );

      // The leader's finger rests on the sheet while band time moves 5 s, then lifts without having moved it.
      const leeTaps = (at: { taps: { by: string; kind: string }[] }) => at.taps.filter((tap) => tap.by === "lee" && tap.kind === "scrollStart").length;
      const restFrom = await phoneSeen(0);
      await fingerAt(0)("touchStart", 700);
      await frames(4);
      await bandTo(56);
      await fingerAt(0)("touchEnd");
      await frames(4);
      await bandTo(61);
      const leeRested = await phoneSeen(0);
      const samRested = await phoneSeen(1);
      check(
        near(leeRested.top, samRested.top, 2) && leeRested.top - restFrom.top > 20 && leeTaps(leeRested) === leeTaps(restFrom) && leeRested.tag === null && leeRested.stops.length === 0 && samRested.stops.length === 0,
        `D4 at ${width} px, a leader's touch that does not move the sheet keeps the leader with the band and sends no new place (leader ${leeRested.top.toFixed(1)}, Sam ${samRested.top.toFixed(1)}, leader moved ${(leeRested.top - restFrom.top).toFixed(1)} px over 10 s of band time, scrollStart ${leeTaps(restFrom)} then ${leeTaps(leeRested)}, stops ${JSON.stringify(leeRested.stops)})`,
      );
    }
  } catch (error) {
    check(false, `the look-ahead page could not run: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await site.close();
  }
  return failures;
}

const browserFailures = await browserCases();
if (failed === 0 && browserFailures === 0) {
  console.log("look-ahead: all checks passed");
  process.exit(0);
} else {
  process.exit(1);
}
