/**
 * check:key-control-findable. The leader of a live session finds the key at the top of the sheet and changes it there.
 *
 * Lee leads and Mo follows, each on a headless Chrome of its own, through the real Worker. Gus, a guest, opens a third for
 * the one case that needs him. The cases share one session and run in order, and each starts from the first song in the
 * key it is written in. `ONLY=<starts of case names, by comma>` runs some of them, and `SHOTS=<folder>` keeps the screenshots.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { settle as still } from "./settle.ts";

type Json = Record<string, any>;
type Reply = { status: number; body: Json };

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newId = (kind: string) => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const day = new Date();
const TODAY = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"];
/** The most the open top bar may be, in px, and what it is for everyone who does not lead. The folded bar is one row. */
const barPx = (px: number) => (px < 600 ? 116 : 100);
const FOLDED_PX = 58;
/** The strips of a phone in the session. */
const IN = ["leading", "syncing", "waiting", "synced"];
/** Longer than the half second a drawer control is held. */
const HOLD_MS = 700;
/** A key change is on every phone 150 ms after the tap. Undo has to work for a person, who takes longer than that. */
const PERSON_MS = 1_200;

const only = process.env.ONLY?.split(",");
let failed = 0;
let where: () => Promise<string> = async () => "";
let settle: () => Promise<void> = async () => {};
async function check(name: string, run: () => Promise<string | void>) {
  if (only && !only.some((start) => name.startsWith(start))) return;
  const from = Date.now();
  try {
    await settle();
    const note = await run();
    console.log(`ok   ${name}${note ? ` (${note})` : ""} [${((Date.now() - from) / 1000).toFixed(1)} s]`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    console.log(`     the phones were at ${await where().catch(() => "?")}`);
  }
}
/** Polls `probe` until it gives a value, for at most `ms`. */
async function waitFor<T>(what: string, ms: number, probe: () => Promise<T | null | undefined | false>): Promise<T> {
  let last = "";
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`${what}: not within ${ms / 1000} s${last ? ` (${last})` : ""}`);
}
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
  return reply.body;
};

/** Runs before the app on every load: `__ops` is the kind of every gig change this phone makes, once each, `__sounds` how many clicks it has played. */
const HOOKS = `(() => {
  window.__ops = [];
  const seen = new Set();
  for (const line of [WebSocket, RTCDataChannel]) {
    const { send } = line.prototype;
    line.prototype.send = function (data) {
      try {
        const op = JSON.parse(data).op;
        if (op?.opId && !seen.has(op.opId)) seen.add(op.opId), window.__ops.push(op.kind);
      } catch {}
      return send.call(this, data);
    };
  }
  window.__sounds = 0;
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (time) {
    window.__sounds += 1;
    return start.call(this, time);
  };
})();`;

const SHOWN = `((el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible")`;
const BAR = `document.querySelector(".gig-stage .song-chrome-bar")`;
/** The top control, by the name a player's screen reader says. */
const KEY = `document.querySelector('.song-chrome-bar button[aria-label^="Change key"]')`;
const PANEL = `document.querySelector('.song-chrome-bar [role="group"][aria-label="Change key"]')`;
const DOWN = `${PANEL}?.querySelector('[aria-label="Key down"]')`;
const UP = `${PANEL}?.querySelector('[aria-label="Key up"]')`;
const HANDLE = `document.querySelector("[data-stage-handle]")`;
const METRONOME = `document.querySelector(".gig-stage .song-chrome-bar .metronome-pill")`;
const SCROLL = `document.querySelector(".live-nav .scroll-pill")`;
const TITLE = `document.querySelector(".sheet .sheet-name")`;
const control = (stage: string) => `document.querySelector('[data-stage=${js(stage)}]')`;
const UNDO = control("undo");
const view = (name: string) => `[...document.querySelectorAll(".song-chrome-bar .live-chord-mode [role=radio]")].find((b) => b.textContent.trim() === ${js(name)})`;
type Header = { height: number; rows: number; bad: string[]; strip: number; boxes: Record<string, number[]> };
/** The top bar as a player sees it: how tall, how many rows of controls, where each part is as [left, top, width, height], what is wrong with it, and how tall the strip above it is. */
const HEADER = `(() => {
  const bar = ${BAR}, bad = [], folded = bar.hasAttribute("data-folded");
  if (document.documentElement.scrollWidth > innerWidth) bad.push("the page scrolls sideways");
  const parts = [...bar.querySelectorAll("button, a, .shell-title, .gig-key-line")].filter((el) => ${SHOWN}(el) && !el.closest('.nav-menu-panel, [role="group"][aria-label="Change key"]')).map((el) => {
    const words = document.createRange();
    words.selectNodeContents(el);
    const control = el.matches("button, a"), title = el.matches(".shell-title");
    // From 390 px a phone's title may lose its tail, which the key line under it repeats, but not its place in the set.
    if (title && !folded && innerWidth >= 390 && innerWidth < 600) words.setEnd(el.firstChild, el.textContent.indexOf(" ·"));
    return { el, control, name: title ? "the title" : el.matches(".gig-key-line") ? "the key line" : (el.getAttribute("aria-label") ?? el.textContent.trim()), words: words.getBoundingClientRect(), box: el.getBoundingClientRect() };
  });
  for (const { el, control, name, words, box } of parts) {
    if (box.left < 0 || box.right > innerWidth || box.top < 0) bad.push(name + " runs off the screen");
    if (el.textContent.trim() && (words.left < box.left - 0.5 || words.right > box.right + 0.5 || words.top < box.top - 0.5 || words.bottom > box.bottom + 0.5)) bad.push(name + " is cut");
    if (el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize) < 12) bad.push(name + " is under 12 px");
    if (!control) continue;
    if (box.width < 44 || box.height < 44) bad.push(name + " is " + box.width + " by " + box.height + " px");
    for (const x of [box.left + 6, box.left + box.width / 2, box.right - 6]) {
      const on = document.elementFromPoint(x, box.top + box.height / 2);
      if (!el.contains(on)) bad.push(name + " is covered by " + (on?.className || on?.tagName));
    }
  }
  const at = (part) => (part.control ? part.box : part.words);
  parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
    const p = at(a), q = at(b);
    if (p.left < q.right - 0.5 && q.left < p.right - 0.5 && p.top < q.bottom - 0.5 && q.top < p.bottom - 0.5) bad.push(a.name + " overlaps " + b.name);
  }));
  const rows = [];
  for (const { box } of parts.filter((part) => part.control)) {
    const middle = (box.top + box.bottom) / 2;
    if (!rows.some((row) => Math.abs(row - middle) < 10)) rows.push(middle);
  }
  const round = (n) => Math.round(n * 10) / 10;
  return { height: bar.getBoundingClientRect().height, rows: rows.length, bad: [...new Set(bad)], strip: document.querySelector(".gig-strip")?.getBoundingClientRect().height ?? 0, boxes: Object.fromEntries(parts.map(({ name, box }) => [name, [box.left, box.top, box.width, box.height].map(round)])) };
})()`;
/** Every top bar this run measured, by player, width and theme. `SHOTS` keeps it beside the pictures, so two builds can be compared. */
const layouts: Record<string, Header> = {};
/** The session this phone's stage bar holds, from React's own tree, so a case can force a change no control offers. */
const SESSION = `(() => {
  const bar = document.querySelector(".live-nav");
  let fiber = bar?.[Object.keys(bar).find((name) => name.startsWith("__reactFiber$"))];
  while (fiber && !fiber.memoizedProps?.gig?.session) fiber = fiber.return;
  return fiber?.memoizedProps.gig.session;
})()`;

let apiBase = "";
const open = (who: string) => openSite(root, `check-key-control-findable-${who}`, () => apiBase, ["--autoplay-policy=no-user-gesture-required"]);
const sites: Site[] = await Promise.all(["lee", "mo"].map(open));
// Every phone opens the first site's address, so the Worker has the one origin a real one has.
const origin = sites[0].origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

async function player(name: string, handle: string) {
  const made = await passwordPlayer(base, origin, name, handle);
  const call = made.call.bind(made);
  return Object.assign(made, { post: async (path: string, body: object) => ok((await call(path, body, { "X-Song-Shape": "chordpro" })) as Reply, `${name}: ${path}`) });
}
type Player = Awaited<ReturnType<typeof player>>;
type Session = { bandId: string; gigId: string };

async function phoneOn(site: Site, name: string) {
  await appPage(site);
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOKS });
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const until = (expression: string, what: string, ms = 5_000) => waitFor(`${name}'s phone: ${what}`, ms, () => has(expression));
  const strip = () => evaluate<string>(`document.querySelector(".gig-strip")?.dataset.strip ?? ""`);
  const touch = async (at: { x: number; y: number }) => {
    await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const phone = {
    site, name, evaluate, has, until, strip, touch,
    /** A real touch in the middle of the control, so one that is covered or off the screen takes no tap. */
    async tap(target: string, what: string) {
      await until(`${SHOWN}(${target})`, what);
      await touch(await evaluate(`(() => { const r = ${target}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`));
    },
    async hold(target: string, what: string) {
      await until(target, what);
      for (const type of ["pointerdown", "pointerup"]) {
        await evaluate(`${target}?.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
        await pause(HOLD_MS);
      }
    },
    async press(key: "Enter" | "Tab" | "Escape") {
      const code = { Enter: 13, Tab: 9, Escape: 27 }[key];
      await site.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: code, ...(key === "Enter" ? { text: "\r" } : {}) });
      await site.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code });
    },
    size: (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: px < 700 ? 780 : px === 768 ? 1024 : 800, deviceScaleFactor: 1, mobile: px < 1100 }),
    load: async (url: string) => {
      await site.send("Page.navigate", { url });
      await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app", 20_000);
    },
    async signIn(who: Player) {
      await phone.load(`${origin}/#/songs`);
      const post = (path: string, body: object) =>
        evaluate<Reply>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
      const { salt } = (await post("/api/auth/password/salt", { handle: who.handle })).body;
      assert.equal((await post("/api/auth/password/sign-in", { handle: who.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, `${who.name} signs in`);
      await evaluate(`(window.__old = true, localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)}), location.reload())`);
      await until(`!window.__old && document.querySelector(".shell-header")`, "the app, signed in", 20_000);
    },
    /** Into the session the way a player goes, with Click out loud the first time. */
    async into(gig: Session) {
      await evaluate(`location.hash = ${js(`#/gig/${gig.bandId}/${gig.gigId}/0`)}`);
      let looked = 0;
      await waitFor(`${name}'s phone in the session`, 25_000, async () => {
        if (Date.now() - looked > 2_000) {
          looked = Date.now();
          await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
        }
        await evaluate(`([...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Click out loud") ?? [...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Live"))?.click()`);
        return IN.includes(await strip());
      });
      await until(`document.querySelector(".live-nav") && document.querySelector("#chord-section")`, "the gig's sheet", 10_000);
    },
    /** The key this phone's gig has for the song it plays, and the key its top bar and its sheet name. */
    seen: () =>
      evaluate<{ song: string; keys: Record<string, number>; top: string; sheet: string; chord: string }>(`({
        song: ${TITLE}?.textContent ?? "",
        keys: ${SESSION}?.view().state?.keys ?? {},
        top: document.querySelector(".gig-key-line")?.textContent.split(" · ")[0] ?? "",
        sheet: document.querySelector(".sheet .meta")?.textContent.match(/Key: (.*?) •/)?.[1] ?? "",
        chord: document.querySelector("#chord-section .chords")?.textContent.trim().split(/\\s+/)[0] ?? "",
      })`),
    ops: () => evaluate<string[]>("window.__ops"),
    /** The top bar open, as it stands with the sheet at its start. */
    async top() {
      await evaluate(`void (document.getElementById("sheet-scroll").scrollTop = 0)`);
      await until(`${BAR} && !${BAR}.hasAttribute("data-folded")`, "the top bar open");
    },
    /** The key button, which has no reason to take longer than this once the stage is up. */
    keyButton: () => until(`${SHOWN}(${KEY})`, "the key button at the top", 2_000),
    async openKey() {
      await phone.keyButton();
      await phone.tap(KEY, "the key button at the top");
      await until(`${SHOWN}(${PANEL})`, "Down and Up");
    },
    /** The top bar once it is still at `px`, open or folded. */
    async header(px: number, folded = false) {
      await phone.size(px);
      await until(`innerWidth === ${px}`, `${px} px`);
      if (folded) {
        await evaluate(`void (document.getElementById("sheet-scroll").scrollTop = 500)`);
        await until(`${BAR}?.hasAttribute("data-folded")`, "the top bar folded");
      } else await phone.top();
      await still(evaluate, ".gig-stage .song-chrome-bar");
      const header = await evaluate<Header>(HEADER);
      layouts[`${name} ${px} ${await evaluate("document.documentElement.dataset.theme")}${folded ? " folded" : ""}${(await has(KEY)) ? " leads" : ""}`] = header;
      return header;
    },
    async drawer(want: boolean) {
      if ((await evaluate(`${HANDLE}?.getAttribute("aria-expanded")`)) !== String(want)) await evaluate(`${HANDLE}.click()`);
      await until(`${HANDLE}.getAttribute("aria-expanded") === ${js(String(want))}`, want ? "the drawer open" : "the drawer closed");
    },
    async shot(file: string) {
      if (!SHOTS) return;
      await pause(250);
      writeFileSync(join(SHOTS, file), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    },
  };
  return phone;
}
type Phone = Awaited<ReturnType<typeof phoneOn>>;

/** What is wrong with the controls in `list` on this screen: off it, under 44 px, or covered by something else. */
const wrongWith = (list: string) => `${list}.filter(${SHOWN}).flatMap((el) => {
  const box = el.getBoundingClientRect();
  const name = el.getAttribute("aria-label") ?? el.textContent.trim();
  const bad = [];
  if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) bad.push(name + " runs off the screen");
  if (box.width < 44 || box.height < 44) bad.push(name + " is " + box.width + " by " + box.height + " px");
  const on = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  if (!el.contains(on)) bad.push(name + " is covered by " + (on?.className || on?.tagName));
  return bad;
})`;
const STAGE_CONTROLS = `[...document.querySelectorAll(".song-chrome-bar button, .live-nav button:not(:disabled), [data-stage-handle], .stage-corners-slot button")]`;

/** The first song's key names from its written Ab, and what its first chord reads there. */
const AT: Record<number, string> = { [-1]: "G", 0: "Ab", 1: "A", 2: "Bb" };
const PORCH = "Porch Light Waltz";
const PLAIN = "Old Mill Reel";
const NO_KEY = "Gravel Road Hum";
const CAPO = "Lantern on the Levee";
const MAJORS = "Ferry Lights";
const MINORS = "The Long Way Home from the County Fair at Midnight in the Rain";
/** Every key as the top bar names it, from C up: in full, and short as a chart writes it. */
const MAJOR = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"].map((root) => [`${root} major`, root]);
const MINOR = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"].map((root) => [`${root} minor`, `${root}m`]);
const PLACE = /^\d+( of |\/)\d+( ·)?$/;
type KeyText = { part: string; words: string; cut: boolean; over: string[] };
/** What the top bar's title and key line show a player: the words laid out, whether any of them is cut, and what lies over them. */
const KEY_TEXTS = `(() => {
  const bar = ${BAR};
  const meets = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const shown = [...bar.querySelectorAll(".shell-title, .gig-key-line")].filter(${SHOWN}).map((el) => {
    // A line wrapped wholly under a clipped box is not on the screen.
    const box = el.getBoundingClientRect(), clips = getComputedStyle(el).overflowY !== "visible";
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), rects = [];
    let words = "";
    while (walk.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      const laid = [...range.getClientRects()].filter((r) => r.width > 0 && !(clips && r.top >= box.bottom - 0.5));
      if (laid.length) words += walk.currentNode.data, rects.push(...laid);
    }
    return { el, part: el.matches(".shell-title") ? "title" : "key line", words: words.replace(/\\s+/g, " ").trim(), rects };
  });
  const controls = [...bar.querySelectorAll("button, a")].filter((el) => ${SHOWN}(el) && !el.closest('.nav-menu-panel, [role="group"][aria-label="Change key"]'));
  return shown.map(({ el, part, words, rects }) => {
    const box = el.getBoundingClientRect();
    return {
      part, words,
      cut: el.scrollWidth > el.clientWidth || rects.some((r) => r.left < Math.max(box.left, 0) - 0.5 || r.right > Math.min(box.right, innerWidth) + 0.5 || r.top < Math.max(box.top, 0) - 0.5 || r.bottom > box.bottom + 0.5),
      over: [...controls.filter((other) => rects.some((r) => meets(r, other.getBoundingClientRect()))).map((other) => other.getAttribute("aria-label") ?? other.textContent.trim()), ...shown.filter((other) => other.el !== el && other.rects.some((q) => rects.some((r) => meets(r, q)))).map((other) => other.part)],
    };
  });
})()`;
/** What stops a player from reading the key `full`, or `short`, in those words. A part with the place in the set alone names no key. */
const unread = (texts: KeyText[], [full, short]: string[]) => {
  const names = (words: string) => [full, short].some((key) => ` ${words} `.includes(` ${key} `));
  const wrong = texts.filter(({ words }) => !PLACE.test(words)).flatMap(({ part, words, cut, over }) => [
    ...(cut ? [`the ${part} "${words}" is cut`] : []),
    ...(words.includes("…") ? [`the ${part} "${words}" is shortened`] : []),
    ...(names(words) ? [] : [`the ${part} "${words}" does not name ${full}`]),
    ...over.map((other) => `${other} lies over the ${part} "${words}"`),
  ]);
  return texts.some(({ words }) => names(words)) ? wrong : [...wrong, `${full} is nowhere in the top bar`];
};

try {
  const [ana, lee, mo] = await Promise.all([["Ana Lowe", "analowe"], ["Lee Orr", "leeorr"], ["Mo Diaz", "modiaz"]].map(([name, handle]) => player(name, handle)));
  const bandId = (await ana.post("/api/bands/create", { name: "The Late Shift" })).bandId as string;
  const code = (await ana.post("/api/codes", { kind: "band", bandId })).code as string;
  for (const who of [lee, mo]) await who.post("/api/bands/join", { code });
  const songIds: string[] = [];
  // The second song names no key at all, and the third says in so many words that it has none.
  for (const [title, key, chords] of [[PORCH, ["{key: Ab}"], "Ab Db Eb"], [PLAIN, [], "C F G"], [NO_KEY, ["{x_key_label: }"], "C F G"], [CAPO, ["{key: F#m}", "{x_key_label: F# minor (capo 2, played as Em)}"], "F#m Bm C#"], ...["Slow Boat", "Tin Roof", "Corn Moon", "Mail Train", "Salt Road", "Late Bus"].map((name) => [name, ["{key: G}"], "G C D"] as const), [MAJORS, ["{key: C}"], "C F G"], [MINORS, ["{key: Cm}"], "Cm Fm G"]] as const) {
    const [one, four, five] = chords.split(" ");
    const line = `[${one}]amber [${four}]bicycle [${five}]canvas`;
    const chordpro = [`{title: ${title}}`, "{artist: The Late Shift}", ...key, "{tempo: 120}", "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 60 }, () => line), "{end_of_verse}"].join("\n");
    songIds.push((await ana.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null })).songId);
  }
  const [porch] = songIds;
  const setlistId = (await ana.post("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds, tags: [], choice: "public", localId: null })).setlistId as string;

  const [leePhone, moPhone] = await Promise.all(sites.map((site, i) => phoneOn(site, ["Lee", "Mo"][i])));
  const phones = [leePhone, moPhone];
  await Promise.all([leePhone.signIn(lee), moPhone.signIn(mo)]);
  where = async () => (await Promise.all(phones.map(async (phone) => `${phone.name}: strip=${await phone.strip()} ${js(await phone.seen())}`))).join(" · ");

  const gig = { bandId, gigId: newId("gig") };
  await lee.post("/api/bands/gig/go-live", { ...gig, setlistId, date: TODAY, lineup: [lee, mo, ana].map((who) => who.userId) });
  await Promise.all([leePhone.into(gig), moPhone.into(gig)]);
  await waitFor("Lee to lead", 10_000, async () => (await leePhone.strip()) === "leading");
  await waitFor("Mo's phone to have the band's clock", 20_000, async () => (await moPhone.strip()) === "synced");
  await leePhone.until(METRONOME, "the live controls", 10_000);

  /** Within `ms`, each phone plays the first song `semitones` from Ab, by its gig, its top bar and its sheet. */
  const allShow = (semitones: number, ms = 1_000, of: Phone[] = phones) =>
    Promise.all(of.map((phone) => waitFor(`${phone.name}'s phone shows ${AT[semitones]} major`, ms, async () => {
      const seen = await phone.seen();
      const name = `${AT[semitones]} major`;
      if (seen.song === PORCH && (seen.keys[porch] ?? 0) === semitones && seen.top === name && seen.sheet === name && seen.chord === AT[semitones]) return true;
      throw new Error(js(seen));
    })));
  /** Lee's session puts the band somewhere, past the screen, so a case can start from a known place. */
  const lead = (body: object) => leePhone.evaluate<{ ok: boolean; refused?: string }>(`${SESSION}.tap(${js(body)})`);
  const toSong = async (index: number, title: string) => {
    await lead({ kind: "goTo", key: songIds[index] });
    for (const phone of phones) await phone.until(`${TITLE}?.textContent === ${js(title)}`, title);
  };
  settle = async () => {
    await leePhone.size(390);
    if ((await leePhone.strip()) !== "leading") return;
    if (await leePhone.has(control("unlock"))) await leePhone.hold(control("unlock"), "Hold to unlock");
    await leePhone.evaluate(`void (${PANEL} && ${KEY}?.click())`);
    await leePhone.drawer(false);
    await lead({ kind: "scrollStop" });
    await lead({ kind: "stop" });
    await toSong(0, PORCH);
    await lead({ kind: "key", song: porch, semitones: 0 });
    await allShow(0, 3_000);
    for (const phone of phones) {
      await phone.until(`!${SCROLL} || ${SCROLL}.getAttribute("aria-pressed") === "false"`, "the scroll stopped");
      await phone.top();
    }
  };

  for (const px of WIDTHS) {
    await check(`leader-${px}: at ${px} px the leader sees the key button at the top with the drawer closed, and the key once`, async () => {
      const notes = new Set<string>();
      await leePhone.size(px);
      for (const theme of THEMES) {
        await leePhone.evaluate(`void (document.documentElement.dataset.theme = ${js(theme)})`);
        await leePhone.top();
        await pause(300);
        assert.equal(await leePhone.evaluate(`${HANDLE}.getAttribute("aria-expanded")`), "false", "the drawer is closed");
        await leePhone.keyButton();
        const button = await leePhone.evaluate<{ name: string; words: string; expanded: string; row: boolean }>(`({ name: ${KEY}.getAttribute("aria-label"), words: ${KEY}.innerText.trim(), expanded: ${KEY}.getAttribute("aria-expanded"), row: !!${KEY}.closest(".gig-key-row") })`);
        assert.equal(button.name, "Change key: Ab major");
        assert.match(button.words, /^(Change key|Key:?)$/, "its words say what it is for");
        assert.equal(button.expanded, "false");
        assert.ok(button.row, "it is in the key row");
        // From 600 px the title names the key and the row does not repeat it. Under that the row does, and the title's tail is as it was.
        const shown = await leePhone.evaluate<string>(px < 600 ? `[...document.querySelector(".gig-key-row").children].map((el) => el.innerText).join(" ")` : `${BAR}.innerText`);
        assert.equal(shown.split("Ab major").length - 1, 1, `the key is there once (${js(shown)})`);
        assert.deepEqual(await leePhone.evaluate(wrongWith(STAGE_CONTROLS)), [], `every stage control is whole and clear in ${theme}`);
        assert.ok(await leePhone.evaluate<boolean>("document.documentElement.scrollWidth <= innerWidth"), "the page does not scroll sideways");
        notes.add(button.words);
        await leePhone.shot(`leader-${px}-${theme}.png`);
        await leePhone.openKey();
        assert.deepEqual(await leePhone.evaluate(wrongWith(`[...${PANEL}.querySelectorAll("button"), ${KEY}, ${METRONOME}, ${control("exit")}, ...document.querySelectorAll(".live-nav .stage-step:not(:disabled)")]`)), [], `Down, Up and what stands round them are whole and clear in ${theme}`);
        await leePhone.shot(`open-${px}-${theme}.png`);
        await leePhone.tap(KEY, "the key button again");
        await leePhone.until(`!${PANEL}`, "a second tap closes it");
      }
      return `reads "${[...notes].join(" / ")}"`;
    });
  }

  for (const px of WIDTHS) {
    await check(`fit-${px}: at ${px} px the leader's top bar holds the key button and the three chord views in two rows and ${barPx(px)} px, and each works in one tap`, async () => {
      const wrong: string[] = [];
      await leePhone.keyButton();
      for (const theme of THEMES) {
        await leePhone.evaluate(`void (document.documentElement.dataset.theme = ${js(theme)})`);
        const folded = await leePhone.header(px, true);
        if (folded.height > FOLDED_PX) folded.bad.push(`the bar is ${folded.height} px tall`);
        wrong.push(...folded.bad.map((bad) => `${theme}, folded: ${bad}`));
        const open = await leePhone.header(px);
        if (open.height > barPx(px)) open.bad.push(`the bar is ${open.height} px tall, over ${barPx(px)} px`);
        if (open.rows > 2) open.bad.push(`${open.rows} rows of controls`);
        for (const name of ["Change key: Ab major", "Chords", "Nashville", "Chords only"]) if (!open.boxes[name]) open.bad.push(`no ${name}`);
        wrong.push(...open.bad.map((bad) => `${theme}: ${bad}`));
        await leePhone.shot(`fit-${px}-${theme}.png`);
      }
      assert.deepEqual(wrong, []);
      await leePhone.tap(KEY, "the key button");
      await leePhone.until(`${SHOWN}(${DOWN}) && ${SHOWN}(${UP})`, "Down and Up after one tap");
      await still(leePhone.evaluate, '.song-chrome-bar [role="group"][aria-label="Change key"]');
      const over = await leePhone.evaluate<string[]>(`(() => {
        const panel = ${PANEL}.getBoundingClientRect();
        return [...${BAR}.querySelectorAll("button, a, .gig-key-line")].filter((el) => ${SHOWN}(el) && !el.closest('.nav-menu-panel, [role="group"][aria-label="Change key"]')).filter((el) => { const r = el.getBoundingClientRect(); return r.left < panel.right && panel.left < r.right && r.top < panel.bottom && panel.top < r.bottom; }).map((el) => el.textContent.trim() || el.getAttribute("aria-label"));
      })()`);
      assert.deepEqual(over, [], "Down and Up open clear of the key's name and every other control");
      // Straight from the open panel, as a player would.
      await leePhone.tap(view("Nashville"), "Nashville");
      await leePhone.until(`${view("Nashville")}?.getAttribute("aria-checked") === "true" && !document.querySelector("#chord-section .chords").textContent.includes("Ab")`, "numbers after one tap");
      assert.equal((await moPhone.seen()).chord, "Ab", "Mo's own view stays");
      await leePhone.tap(view("Chords"), "Chords");
      await allShow(0);
    });
  }

  await check("fit-long-key: a key with a long caveat keeps the phone's top bar in its two rows, whole", async () => {
    await toSong(3, CAPO);
    for (const px of [360, 390]) {
      const { height, rows, bad } = await leePhone.header(px);
      assert.deepEqual({ height, rows, bad }, { height: barPx(px), rows: 2, bad: [] }, `at ${px} px`);
    }
  });

  /** Who does not lead has the bar they had before the leader's button moved: the same rows at the same heights, lower by the strip above the bar and no more, and nothing wrong in it. */
  const asItWas = async (phone: Phone, px: number) => {
    const { height, rows, bad, strip, boxes } = await phone.header(px);
    assert.deepEqual({ height, rows, bad }, { height: barPx(px), rows: 2, bad: [] }, `${phone.name}'s top bar at ${px} px`);
    const at = (name: string) => boxes[name]?.slice(1).filter((_, i) => i !== 1);
    const under = (top: number) => Math.round((top + strip) * 10) / 10;
    assert.deepEqual([at("Chords"), at("the key line")], px < 600 ? [[under(72), 44], [under(56), 16]] : [[under(56), 44], undefined], `the chord views and the key line stand where they did, under a strip of ${strip} px, at ${px} px`);
    assert.ok(!Object.keys(boxes).some((name) => name.startsWith("Change key")), "no key button");
  };

  await check("open-changes-nothing: a tap on the button opens Down and Up, and no phone's key moves", async () => {
    const before = await leePhone.ops();
    await leePhone.openKey();
    assert.equal(await leePhone.evaluate(`${KEY}.getAttribute("aria-expanded")`), "true");
    await pause(PERSON_MS);
    await allShow(0);
    assert.deepEqual(await leePhone.ops(), before, "Lee's phone sent no change");
  });

  await check("key-words: on a phone a tap on the key's own name opens the panel too", async () => {
    await leePhone.keyButton();
    await leePhone.tap(`document.querySelector(".gig-key-line")`, "the key's name");
    await leePhone.until(`${SHOWN}(${PANEL})`, "Down and Up");
  });

  await check("one-tap: one tap on Up, or on Down, moves the key one semitone for the leader and the member", async () => {
    await leePhone.openKey();
    const before = (await leePhone.ops()).length;
    await leePhone.tap(UP, "Up");
    await allShow(1);
    assert.deepEqual((await leePhone.ops()).slice(before), ["key"], "one change went out");
    assert.equal(await leePhone.evaluate(`${KEY}.getAttribute("aria-label")`), "Change key: A major", "the button names the new key");
    assert.ok(await leePhone.has(PANEL), "the panel stays for another tap");
    await leePhone.tap(DOWN, "Down");
    await allShow(0);
    await leePhone.tap(DOWN, "Down");
    await allShow(-1);
  });

  await check("undo: a person's moment after the tap, the one Undo puts the key back on both phones, then goes", async () => {
    await leePhone.openKey();
    await leePhone.tap(UP, "Up");
    await allShow(1);
    await pause(PERSON_MS);
    assert.equal(await leePhone.evaluate(`document.querySelectorAll('[data-stage="undo"]').length`), 1, "one Undo");
    assert.deepEqual(await leePhone.evaluate(wrongWith(`[${UNDO}]`)), []);
    await leePhone.shot("undo-390.png");
    await leePhone.tap(UNDO, "Undo");
    await allShow(0);
    await leePhone.until(`!${UNDO}`, "Undo gone once used", 1_000);
    // Left alone, it goes by itself, and it never takes back a key after the band has moved on.
    await leePhone.evaluate(`${UP}?.click() ?? ${KEY}.click()`);
    if (!(await leePhone.evaluate<number>(`${SESSION}.view().state.keys[${js(porch)}]`))) await leePhone.tap(UP, "Up");
    await allShow(1);
    await leePhone.until(UNDO, "Undo again", 1_000);
    await leePhone.until(`!${UNDO}`, "Undo gone by itself", 7_000);
    await allShow(1);
  });

  await check("undo-moved-on: Undo for a key goes when the band moves to the next song", async () => {
    await leePhone.openKey();
    await leePhone.tap(UP, "Up");
    await allShow(1);
    await leePhone.tap(`document.querySelector('.live-nav [aria-label="Next song"]')`, "Next");
    await leePhone.until(`${TITLE}?.textContent === ${js(PLAIN)}`, PLAIN);
    await pause(400);
    assert.ok(!(await leePhone.has(UNDO)), "no Undo for the last song's key");
  });

  await check("keyboard: Enter opens it, Tab reaches Down and Up, Enter changes the key, and Escape closes it back on the button", async () => {
    await leePhone.keyButton();
    await leePhone.evaluate(`${KEY}.focus()`);
    await leePhone.press("Enter");
    await leePhone.until(PANEL, "Down and Up");
    const names: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      await leePhone.press("Tab");
      names.push(await leePhone.evaluate(`document.activeElement?.getAttribute("aria-label") ?? ""`));
    }
    assert.deepEqual(names, ["Key down", "Key up"]);
    await leePhone.press("Enter");
    await allShow(1);
    await leePhone.press("Escape");
    await leePhone.until(`!${PANEL}`, "the panel closed", 1_000);
    assert.ok(await leePhone.has(`document.activeElement === ${KEY}`), "focus is back on the button");
    await allShow(1);
  });

  await check("outside: a tap outside closes the panel, and a tap on Next still goes to the next song", async () => {
    await leePhone.openKey();
    await leePhone.touch({ x: 195, y: 500 });
    await leePhone.until(`!${PANEL}`, "the panel closed", 1_000);
    await leePhone.openKey();
    await leePhone.tap(`document.querySelector('.live-nav [aria-label="Next song"]')`, "Next");
    await leePhone.until(`!${PANEL}`, "the panel closed", 1_000);
    for (const phone of phones) await phone.until(`${TITLE}?.textContent === ${js(PLAIN)}`, "the next song");
  });

  await check("runs-on: the band's scroll and click keep going while the panel is open, used and closed", async () => {
    await leePhone.tap(METRONOME, "the metronome button");
    await leePhone.until(`${SESSION}.view().state.click.at(-1)?.value`, "the band's click on");
    await leePhone.tap(SCROLL, "Scroll");
    await leePhone.until(`document.getElementById("sheet-scroll").scrollTop > 30`, "the sheet moving", 20_000);
    // The bar folds as the sheet moves; a tap on it opens it, as on any song.
    if (!(await leePhone.has(`${SHOWN}(${KEY})`))) await leePhone.tap(`document.querySelector(".shell-title")`, "the folded bar");
    await leePhone.openKey();
    const look = () => leePhone.evaluate<{ top: number; sounds: number }>(`({ top: document.getElementById("sheet-scroll").scrollTop, sounds: window.__sounds })`);
    const goes = async (when: string) => {
      const from = await look();
      await pause(1_500);
      const to = await look();
      assert.ok(to.top > from.top, `the sheet still moves ${when} (${from.top} to ${to.top})`);
      assert.ok(to.sounds > from.sounds, `the click still sounds ${when}`);
      assert.equal(await leePhone.evaluate(`${SCROLL}.getAttribute("aria-pressed")`), "true", `Scroll is still on ${when}`);
    };
    await goes("with the panel open");
    assert.ok(await leePhone.has(`${SHOWN}(${UP})`), "the panel stays up as the sheet moves");
    await leePhone.tap(UP, "Up");
    await allShow(1);
    await goes("after the key changed");
    await leePhone.press("Escape");
    await leePhone.until(`!${PANEL}`, "the panel closed", 1_000);
    await goes("with the panel closed");
    assert.deepEqual((await leePhone.ops()).slice(-3), ["countIn", "scrollStart", "key"], "nothing else was sent");
  });

  /** A phone that does not lead: the key as plain words, no control for it, and a change forced past the screen is refused. */
  const cannot = async (phone: Phone) => {
    for (const px of WIDTHS) {
      await phone.size(px);
      await pause(250);
      assert.ok(!(await phone.has(`${KEY} || ${PANEL}`)), `no key button at ${px} px`);
      assert.ok((await phone.evaluate<string>(`${BAR}.innerText`)).includes("Ab major"), `the key is named at ${px} px`);
      await asItWas(phone, px);
      if (px === 390 || px === 1280) await phone.shot(`${phone.name === "Gus" ? "guest" : "member"}-${px}.png`);
    }
    await phone.size(390);
    await phone.tap(`document.querySelector(".gig-key-line")`, "the key's name");
    await pause(400);
    assert.ok(!(await phone.has(PANEL)), "a tap on the key's name opens nothing");
    const forced = await phone.evaluate(`${SESSION}.tap({ kind: "key", song: ${js(porch)}, semitones: 2 })`);
    assert.deepEqual(forced, { ok: false, refused: "not-allowed" });
    await pause(PERSON_MS);
    await allShow(0);
  };
  await check("steady: a key change never makes the chart jump, at rest or as it scrolls, while Undo is up and as it goes", async () => {
    const line = '.sheet > .meta';
    const chartTop = () => leePhone.evaluate<number>(`document.getElementById("chord-section").getBoundingClientRect().top`);
    const wordsWide = () => leePhone.evaluate<number>(`(() => { const words = document.createRange(); words.selectNodeContents(document.querySelector(${js(line)})); const p = document.querySelector(${js(line)}); const was = p.style.cssText; p.style.whiteSpace = "nowrap"; const { width } = words.getBoundingClientRect(); p.style.cssText = was; return width; })()`);
    // The line that names the key gets a width that holds "A major" and not "Ab major", as a phone's own font may make it.
    const flat = await wordsWide();
    await lead({ kind: "key", song: porch, semitones: 1 });
    await allShow(1);
    const natural = await wordsWide();
    await lead({ kind: "key", song: porch, semitones: 0 });
    await allShow(0);
    assert.ok(flat > natural + 1, `Ab major is the wider name (${flat} and ${natural})`);
    await leePhone.evaluate(`void (document.querySelector(${js(line)}).style.maxWidth = ${js(`${(flat + natural) / 2}px`)})`);
    try {
      const before = await chartTop();
      await leePhone.openKey();
      await leePhone.tap(UP, "Up");
      await allShow(1);
      await leePhone.until(UNDO, "Undo", 1_000);
      assert.ok(Math.abs((await chartTop()) - before) < 1, `at rest the chart stays where it was (${before} to ${await chartTop()})`);
      await leePhone.press("Escape");
      await lead({ kind: "key", song: porch, semitones: 0 });
      await allShow(0);
      await leePhone.evaluate(`void (document.getElementById("sheet-scroll").scrollTop = 150)`);
      await leePhone.tap(SCROLL, "Scroll");
      await leePhone.until(`document.getElementById("sheet-scroll").scrollTop > 155`, "the sheet moving", 20_000);
      if (!(await leePhone.has(`${SHOWN}(${KEY})`))) await leePhone.tap(`document.querySelector(".shell-title")`, "the folded bar");
      await leePhone.openKey();
      await leePhone.evaluate(`(() => {
        const el = document.getElementById("sheet-scroll");
        window.__tops = [];
        const frame = () => { window.__tops?.push(el.scrollTop); if (window.__tops) requestAnimationFrame(frame); };
        frame();
      })()`);
      await leePhone.tap(UP, "Up");
      await allShow(1);
      await leePhone.until(UNDO, "Undo as the sheet moves", 1_000);
      await leePhone.until(`!${UNDO}`, "Undo gone by itself", 7_000);
      await pause(300);
      const tops = await leePhone.evaluate<number[]>("(() => { const tops = window.__tops; window.__tops = null; return tops; })()");
      const steps = tops.slice(1).map((top, i) => top - tops[i]);
      // The sheet moves about 13 px a second, so a step this long is a jump and not a late frame.
      assert.ok(Math.max(...steps) < 8 && Math.min(...steps) > -2, `no frame jumps (${Math.min(...steps)} to ${Math.max(...steps)} px)`);
      assert.ok(tops.at(-1)! > tops[0] + 20, `the sheet moved on (${tops[0]} to ${tops.at(-1)})`);
    } finally {
      await leePhone.evaluate(`void (document.querySelector(${js(line)}).style.maxWidth = "")`);
    }
  });

  await check("no-blank-line: the line that names the key is one line where every key fits on one, and in no key does it move the chart", async () => {
    // Written in C, whose name is one of the shorter ones, so the longer names have to count too.
    const plain = songIds[1];
    await toSong(1, PLAIN);
    for (const phone of [leePhone, moPhone]) {
      const line = `document.querySelector(".sheet > .meta")`;
      /** The line's height in lines, how wide its words are on one line, and how far under its top the chart starts. */
      const look = () => phone.evaluate<{ lines: number; wide: number; chart: number }>(`(() => {
        const p = ${line}, box = p.getBoundingClientRect(), range = document.createRange(), was = p.style.whiteSpace;
        const out = { lines: box.height / parseFloat(getComputedStyle(p).lineHeight), wide: 0, chart: document.getElementById("chord-section").getBoundingClientRect().top - box.top };
        p.style.whiteSpace = "nowrap";
        range.selectNodeContents(p);
        out.wide = range.getBoundingClientRect().width;
        p.style.whiteSpace = was;
        return out;
      })()`);
      const inEveryKey = async () => {
        const seen = [];
        for (let semitones = 0; semitones < 12; semitones += 1) {
          await lead({ kind: "key", song: plain, semitones });
          await phone.until(`(${SESSION}.view().state.keys?.[${js(plain)}] ?? 0) === ${semitones}`, `the key ${semitones} up`, 1_000);
          await pause(100);
          seen.push(await look());
        }
        return seen;
      };
      try {
        await phone.size(560);
        const roomy = await inEveryKey();
        assert.ok(roomy.every(({ lines }) => Math.abs(lines - 1) < 0.1), `${phone.name}: no blank line under it (${js(roomy.map(({ lines }) => +lines.toFixed(2)))} lines)`);
        const wide = roomy.map((each) => each.wide);
        assert.ok(Math.max(...wide) > Math.min(...wide) + 1, `the keys' names differ in width (${js(wide)})`);
        await phone.evaluate(`void (${line}.style.maxWidth = ${js(`${Math.max(...wide) - 1}px`)})`);
        const tight = (await inEveryKey()).map(({ chart }) => chart);
        assert.ok(Math.max(...tight) - Math.min(...tight) < 1, `${phone.name}: where some keys need two lines the chart stands still (${js(tight)})`);
      } finally {
        await phone.evaluate(`void (${line}.style.maxWidth = "")`);
        await phone.size(390);
        await lead({ kind: "key", song: plain, semitones: 0 });
      }
    }
  });

  await check("member: a member sees the key with no control, and cannot change it", () => cannot(moPhone));

  await check("guest: a guest sees the key with no control, and cannot change it", async () => {
    const site = await open("gus");
    sites.push(site);
    const gusPhone = await phoneOn(site, "Gus");
    const pass = await ana.post("/api/bands/guests/create", { ...gig, passId: newId("pass"), name: "Gus", canSeeChat: false, canSeeSetlists: false });
    await gusPhone.load(pass.link);
    await gusPhone.until(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Join as a guest" && !b.disabled)`, "Join as a guest", 15_000);
    await gusPhone.tap(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Join as a guest")`, "Join as a guest");
    await gusPhone.until(`location.hash.startsWith("#/gig/")`, "the gig", 15_000);
    await gusPhone.into(gig);
    await allShow(0, 10_000, [gusPhone]);
    await cannot(gusPhone);
    assert.deepEqual(await gusPhone.evaluate("window.__errors"), []);
  });

  await check("locked: the stage lock takes the key button away, the key stays named, and unlocking brings it back", async () => {
    await leePhone.keyButton();
    const leads = await leePhone.header(390);
    await leePhone.drawer(true);
    await leePhone.tap(control("lock"), "Stage lock");
    await leePhone.until(control("unlock"), "the stage locked");
    for (const px of WIDTHS) {
      await leePhone.size(px);
      await pause(250);
      await asItWas(leePhone, px);
      if (px === 390) assert.equal(leads.height, layouts["Lee 390 stage"].height, "locking the stage does not move the chart");
      assert.ok(!(await leePhone.has(`${KEY} || ${PANEL}`)), `no key button at ${px} px`);
      assert.ok((await leePhone.evaluate<string>(`${BAR}.innerText`)).includes("Ab major"), `the key is named at ${px} px`);
    }
    await leePhone.size(390);
    await leePhone.shot("locked-390.png");
    await leePhone.tap(`document.querySelector(".gig-key-line")`, "the key's name");
    await pause(PERSON_MS);
    await allShow(0);
    await leePhone.hold(control("unlock"), "Hold to unlock");
    await leePhone.until(`${SHOWN}(${KEY})`, "the key button back");
  });

  await check("no-key: a song that names no key counts as C and changes from there, one whose key is unknown has no button, and nothing breaks", async () => {
    await toSong(1, PLAIN);
    await leePhone.openKey();
    assert.equal(await leePhone.evaluate(`${KEY}.getAttribute("aria-label")`), "Change key: C major");
    await leePhone.tap(UP, "Up");
    await leePhone.until(`${KEY}.getAttribute("aria-label") === "Change key: Db major"`, "Db major", 1_000);
    await toSong(2, NO_KEY);
    const words = await leePhone.evaluate<string>(`document.querySelector(".gig-key-line").textContent`);
    assert.ok(!words.includes("major"), `its key really is unknown (${js(words)})`);
    assert.ok(!(await leePhone.has(`${KEY} || ${PANEL}`)), "no key button with no key to name");
    assert.ok(await leePhone.has(`${SHOWN}(${METRONOME})`), "the rest of the row is there");
    assert.equal(await leePhone.evaluate(`${SESSION}.view().state.keys?.[${js(songIds[2])}] ?? 0`), 0);
  });

  await check("room: at the widths in between, and with a long key on a phone, the key, the BPM and the button are whole", async () => {
    /** The words in the title from 600 px, or in the key row under it, all inside their box and on the screen. */
    const cut = () => leePhone.evaluate<string[]>(`[innerWidth < 600 ? ".gig-key-line" : ".shell-title"].flatMap((name) => {
      const el = document.querySelector(name);
      const range = document.createRange();
      range.selectNodeContents(el);
      const words = range.getBoundingClientRect(), box = el.getBoundingClientRect(), around = (el.closest(".live-key") ?? el).getBoundingClientRect();
      const out = words.left < box.left - 0.5 || words.right > box.right + 0.5 || words.top < around.top - 0.5 || words.bottom > around.bottom + 0.5 || words.left < 0 || words.right > innerWidth;
      return out ? [el.textContent + " is cut at " + innerWidth + " px"] : [];
    })`);
    const wrong: string[] = [];
    const look = async (widths: number[]) => {
      for (const px of widths) {
        await leePhone.size(px);
        await leePhone.top();
        await pause(250);
        wrong.push(...(await cut()), ...(await leePhone.evaluate<string[]>(wrongWith(`[...${BAR}.querySelectorAll("button")]`))).map((bad) => `${bad} at ${px} px`));
      }
    };
    await leePhone.keyButton();
    await look([599, 600, 640, 699, 700, 884]);
    await toSong(3, CAPO);
    await look([360, 390, 599]);
    await leePhone.size(360);
    await pause(250);
    await leePhone.shot("long-key-360.png");
    assert.deepEqual(wrong, []);
  });

  await check("no-song: the gig's own page has no song up and no key button, and the button is back with the song", async () => {
    await leePhone.keyButton();
    const hash = await leePhone.evaluate<string>("location.hash");
    await leePhone.evaluate(`location.hash = ${js(`#/gig/${gig.bandId}/${gig.gigId}`)}`);
    await leePhone.until(`!document.querySelector("#chord-section")`, "no sheet");
    assert.ok(!(await leePhone.has(`document.querySelector('[aria-label^="Change key"]')`)), "no key button");
    await leePhone.evaluate(`location.hash = ${js(hash)}`);
    await leePhone.until(`${SHOWN}(${KEY})`, "the key button again", 10_000);
    await allShow(0, 3_000);
  });

  await check("drawer: the drawer's key steps still work on the same value, and its tempo and the metronome button too", async () => {
    await leePhone.openKey();
    await leePhone.tap(UP, "Up");
    await allShow(1);
    await leePhone.press("Escape");
    await leePhone.drawer(true);
    assert.equal(await leePhone.evaluate(`document.querySelector("[data-stage-key]").textContent`), "A major", "the drawer has the key set at the top");
    await leePhone.hold(control("key-up"), "the drawer's plus");
    await allShow(2);
    assert.equal(await leePhone.evaluate(`${KEY}.getAttribute("aria-label")`), "Change key: Bb major", "the top has the key set in the drawer");
    const bpm = () => leePhone.evaluate<number>(`${SESSION}.view().state.click.at(-1)?.value?.bpm ?? 0`);
    await leePhone.tap(METRONOME, "the metronome button");
    await waitFor("the band's click at 120", 3_000, async () => (await bpm()) === 120);
    await leePhone.hold(control("faster"), "Faster");
    await waitFor("the band's click at 121", 3_000, async () => (await bpm()) === 121);
    await leePhone.tap(METRONOME, "the metronome button");
    await waitFor("the band's click off", 3_000, async () => (await bpm()) === 0);
    await allShow(2);
  });

  /** The leader and the member each at `px`, with what stops either from reading the key their top bar is in. */
  const readKey = async (key: string[], at: string) =>
    (await Promise.all(phones.map(async (phone) => unread(await phone.evaluate<KeyText[]>(KEY_TEXTS), key).map((bad) => `${at}, ${phone.name}: ${bad}`)))).flat();
  const inKey = async (index: number, semitones: number, [full]: string[]) => {
    await lead({ kind: "key", song: songIds[index], semitones });
    for (const phone of phones) await phone.until(`document.querySelector(".gig-key-line")?.textContent.startsWith(${js(`${full} `)})`, full);
  };
  const bars = async (px: number, folded = false) => {
    for (const phone of phones) {
      const { height, bad } = await phone.header(px, folded);
      assert.deepEqual(bad, [], `${phone.name}'s top bar at ${px} px${folded ? ", folded" : ""}`);
      assert.ok(height <= (folded ? FOLDED_PX : barPx(px)), `${phone.name}'s top bar is ${height} px tall at ${px} px`);
    }
  };
  const inTheme = (theme: string) => Promise.all(phones.map((phone) => phone.evaluate(`void (document.documentElement.dataset.theme = ${js(theme)})`)));

  for (const px of [360, 390, 393, 430, 600, 700, 768, 1024, 1280]) {
    await check(`key-whole-${px}: at ${px} px the leader and a member can read every key in the top bar, whole, on song 12 of 12`, async () => {
      const wrong: string[] = [];
      try {
        for (const [index, title, keys] of [[10, MAJORS, MAJOR], [11, MINORS, MINOR]] as const) {
          await toSong(index, title);
          await bars(px);
          // Every key once in each form its name takes: on a phone, short beside the BPM, and in full.
          for (const [semitones, key] of [...keys.entries()].filter(([at]) => [393, 600, 1280].includes(px) || at === 1 || at === 8)) {
            await inKey(index, semitones, key);
            wrong.push(...(await readKey(key, "open")));
          }
        }
        // The widest names, as the bar stands and folded, in both themes.
        for (const theme of THEMES) {
          await inTheme(theme);
          for (const semitones of [6, 8, 10]) {
            const key = MINOR[semitones];
            await inKey(11, semitones, key);
            for (const folded of [false, true]) {
              await bars(px, folded);
              wrong.push(...(await readKey(key, `${theme}, ${folded ? "folded" : "open"}`)));
              if (semitones === 10) for (const phone of phones) await phone.shot(`key-${phone === leePhone ? "leader" : "member"}-${px}-${theme}${folded ? "-folded" : ""}.png`);
            }
          }
        }
      } finally {
        await lead({ kind: "key", song: songIds[10], semitones: 0 });
        await lead({ kind: "key", song: songIds[11], semitones: 0 });
        await moPhone.size(390);
      }
      assert.deepEqual([...new Set(wrong)], []);
    });
  }

  await check("key-whole-caveat: a key with a long caveat is named whole, and nothing in it ends in dots", async () => {
    const wrong: string[] = [];
    await toSong(3, CAPO);
    for (const px of [360, 393, 768, 1280]) {
      for (const folded of [false, true]) {
        await bars(px, folded);
        wrong.push(...(await readKey(["F# minor", "F#m"], `${px} px, ${folded ? "folded" : "open"}`)));
      }
    }
    await moPhone.size(390);
    assert.deepEqual(wrong, []);
  });

  await check("key-whole-caught: a key line too narrow for its key is caught at 360 and 393 px", async () => {
    await toSong(11, MINORS);
    await inKey(11, 10, MINOR[10]);
    for (const px of [360, 393]) {
      for (const phone of phones) {
        await phone.header(px);
        // A title with no room for the key beside the place leaves it to the line below, whole, and shows no part of it.
        await phone.evaluate(`void (document.querySelector(".shell-title").style.maxWidth = "72px")`);
        assert.deepEqual(unread(await phone.evaluate<KeyText[]>(KEY_TEXTS), MINOR[10]), [], `${phone.name}'s key beside a tight title at ${px} px`);
        await phone.evaluate(`void (document.querySelector(".shell-title").style.maxWidth = "")`);
        const line = async () => (await phone.evaluate<KeyText[]>(KEY_TEXTS)).filter(({ part }) => part === "key line");
        assert.deepEqual(unread(await line(), MINOR[10]), [], `${phone.name}'s key line is whole at ${px} px`);
        await phone.evaluate(`void (document.querySelector(".gig-key-line").style.cssText = "width: 40px; overflow: hidden; text-overflow: ellipsis")`);
        const caught = unread(await line(), MINOR[10]);
        await phone.evaluate(`void (document.querySelector(".gig-key-line").style.cssText = "")`);
        assert.ok(caught.some((bad) => bad.endsWith("is cut")), `${phone.name}'s cut key line is caught at ${px} px (${js(caught)})`);
      }
    }
    await lead({ kind: "key", song: songIds[11], semitones: 0 });
    await moPhone.size(390);
  });

  await check("key-whole-none: a song with no key has its BPM and place, no key and no key button, in the same bar", async () => {
    await toSong(2, NO_KEY);
    for (const px of [360, 393, 768, 1280]) {
      await bars(px);
      for (const phone of phones) {
        const texts = await phone.evaluate<KeyText[]>(KEY_TEXTS);
        const all = texts.map(({ words }) => words).join(" ");
        assert.match(all, px < 390 ? /^3\/12 / : /^3 of 12\b/, `${phone.name}'s place at ${px} px`);
        assert.ok(all.includes("~120 bpm") && !/[A-G][#b]?( major| minor|m\b)|undefined|null/.test(all), `${phone.name} sees the BPM and no key at ${px} px (${js(all)})`);
        assert.ok(texts.some(({ words, cut }) => words.includes("~120 bpm") && !cut), `${phone.name}'s BPM is whole at ${px} px`);
        assert.ok(!(await phone.has(KEY)), `no key button at ${px} px`);
      }
    }
    await moPhone.size(390);
  });

  await check("handed-over: Take it is clear on the next leader's phone, and the key button goes with the lead", async () => {
    await leePhone.keyButton();
    await leePhone.drawer(true);
    await leePhone.tap(control("more"), "•••");
    await leePhone.tap(control("hand-off"), "Hand off");
    await leePhone.hold(`document.querySelector('[data-stage-to=${js(mo.userId)}]')`, "Mo");
    const take = `[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Take it")`;
    await moPhone.until(take, "Take it");
    assert.deepEqual(await moPhone.evaluate(wrongWith(`[${take}]`)), []);
    await moPhone.tap(take, "Take it");
    await moPhone.top();
    await moPhone.until(`${SHOWN}(${KEY})`, "the key button on the new leader's phone");
    await leePhone.until(`!${KEY}`, "no key button on the old leader's phone");
    await moPhone.openKey();
    await moPhone.tap(DOWN, "Down");
    await allShow(-1);
  });

  await check("no page errors", async () => {
    for (const phone of phones) assert.deepEqual(await phone.evaluate("window.__errors"), [], `${phone.name}'s phone`);
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  if (SHOTS) writeFileSync(join(SHOTS, "layouts.json"), JSON.stringify(layouts, null, 1));
  await Promise.all(sites.map((site) => site.close()));
  await worker.dispose();
}

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
