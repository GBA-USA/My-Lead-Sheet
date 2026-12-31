/**
 * check:live-chord-mode-switch. The Chord view switch on the Live screen: Chords, Nashville or Chords only, each
 * musician's own, on real phones through the real Worker.
 *
 * Lee, a plain member, leads. Mo follows, and Gus holds a guest pass and no account. Every case starts a session of its
 * own and clears what the phones chose, so `ONLY=leader,guest` runs any of them alone. `SHOTS=<folder>` keeps the
 * screenshots of the screens case.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

type Json = Record<string, any>;
type Reply = { status: number; body: Json };
type Session = { bandId: string; gigId: string };
type View = "Chords" | "Nashville" | "Chords only";

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newId = (kind: string) => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const BEAT_MS = 60_000 / 92;
const WIDTHS = [360, 390, 768, 1024, 1280];
const VIEWS: View[] = ["Nashville", "Chords only", "Chords"];
/** The first line of Porch Light Waltz, written in G and played by the band in A, as each view shows it. */
const DUE: Record<View, { chords: string; lyrics: boolean }> = {
  Chords: { chords: "A E D", lyrics: true },
  Nashville: { chords: "1 5 4", lyrics: true },
  "Chords only": { chords: "A E D", lyrics: false },
};

const only = process.env.ONLY?.split(",");
let failed = 0;
let where: () => Promise<string> = async () => "";
let cleanUp: () => Promise<void> = async () => {};
async function check(name: string, run: () => Promise<string | void>) {
  if (only && !only.some((start) => name.startsWith(start))) return;
  const from = Date.now();
  try {
    const note = await run();
    console.log(`ok   ${name}${note ? ` (${note})` : ""} [${((Date.now() - from) / 1000).toFixed(1)} s]`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    console.log(`     the phones were at ${await where().catch(() => "?")}`);
  } finally {
    await cleanUp();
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

// ---- the Worker and its players -------------------------------------------------------------------------------

let apiBase = "";
const open = (who: string) => openSite(root, `check-live-chord-mode-switch-${who}`, () => apiBase, ["--autoplay-policy=no-user-gesture-required"]);
const sites: Site[] = await Promise.all(["lee", "mo"].map(open));
// Every phone opens the first site's address, so the Worker has the one origin a real one has.
const origin = sites[0].origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

async function player(name: string, handle: string) {
  const made = await passwordPlayer(base, origin, name, handle);
  const call = made.call.bind(made);
  const first = name.split(" ")[0];
  return Object.assign(made, { first, post: async (path: string, body: object) => ok((await call(path, body, { "X-Song-Shape": "chordpro" })) as Reply, `${first}: ${path}`) });
}
type Player = Awaited<ReturnType<typeof player>>;

// ---- a phone --------------------------------------------------------------------------------------------------

/** Runs before the app on every load. `__sent` is every change to a gig this phone sends, `__sounds` the time of each click handed to the audio clock. */
const HOOKS = `(() => {
  const KINDS = /"kind":"(goTo|section|countIn|tempo|key|stop|scrollStart|scrollStop|end|handOff|accept|takeOver)"/;
  window.__sent = [];
  for (const line of [WebSocket, RTCDataChannel]) {
    const { send } = line.prototype;
    line.prototype.send = function (data) {
      const kind = typeof data === "string" && data.includes('"opId"') ? data.match(KINDS)?.[1] : null;
      if (kind) window.__sent.push(kind);
      return send.call(this, data);
    };
  }
  window.__sounds = [];
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (time = 0) {
    window.__sounds.push(Math.round(time * 1000));
    return start.call(this, time);
  };
})();`;

const STRIP = `document.querySelector(".gig-strip")`;
/** The strip's one way in, whatever its word. */
const STRIP_JOIN = `(${STRIP}?.dataset.strip === "join" ? ${STRIP}.querySelector('button:not([aria-label="Close"])') : null)`;
const BAR = `document.querySelector(".gig-stage .song-chrome-bar")`;
const METRONOME = `document.querySelector(".gig-stage .song-chrome-bar .metronome-pill")`;
const SCROLL = `document.querySelector(".live-nav .scroll-pill")`;
/** The Chord view switch on the Live screen, and the one on the song's own page. */
const LIVE = `document.querySelector(".gig-stage .song-chrome-bar [role=radiogroup][aria-label='Chord view']")`;
const PAGE = `document.querySelector(".app:not(.gig-stage) .controls [role=radiogroup][aria-label='Chord view']")`;
const option = (at: string, view: View) => `[...(${at}?.querySelectorAll("[role=radio]") ?? [])].find((b) => b.textContent.trim() === ${js(view)})`;
const picked = (at: string) => `(${at}?.querySelector("[aria-checked=true]")?.textContent.trim() ?? null)`;
const control = (stage: string) => `document.querySelector('[data-stage=${js(stage)}]')`;
const HANDLE = `document.querySelector("[data-stage-handle]")`;
const PROMPT = `document.querySelector(".version-exit")`;
const SHOWN = `((el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible")`;
const ANSWER = `[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent.trim() === "Click out loud")`;
/** The strips of a phone in a session. */
const IN = ["leading", "syncing", "waiting", "synced"];
/** Every key this feature could leave a choice under. */
const CHOICES = `/^leadSheets(SongDraft|ScrollVersions|Notation)\\./`;

async function phoneOn(site: Site, name: string) {
  await appPage(site);
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOKS });
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const until = (expression: string, what: string, ms = 10_000) => waitFor(`${name}'s phone: ${what}`, ms, () => has(expression));
  const load = async (url: string) => {
    await site.send("Page.navigate", { url });
    await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app", 20_000);
  };
  /** A real touch in the middle of the control, so one that is covered or off the screen takes no tap. */
  const tap = async (target: string, what: string, ms = 10_000) => {
    await until(`${SHOWN}(${target})`, what, ms);
    const at = await evaluate<{ x: number; y: number }>(`(() => { const r = ${target}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const strip = () => evaluate<string>(`${STRIP}?.dataset.strip ?? ""`);
  const phone = {
    site, name, evaluate, until, has, load, tap, strip,
    go: (hash: string) => evaluate(`location.hash = ${js(hash)}`),
    size: (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: px === 360 ? 740 : px < 700 ? 780 : px === 768 ? 1024 : 800, deviceScaleFactor: 1, mobile: px < 1100 }),
    /** Asks again now which gigs are live, as coming back to the app does. */
    look: () => evaluate(`document.dispatchEvent(new Event("visibilitychange"))`),
    async reload(hash?: string) {
      await evaluate(`(window.__old = true, ${hash ? `history.replaceState(null, "", ${js(hash)}), ` : ""}location.reload())`);
      await until(`!window.__old && document.querySelector("#root")?.childElementCount`, "the app again", 20_000);
    },
    /** Drops every choice of view the phone holds, stored or in the page, and opens My Songs. */
    async forget() {
      await evaluate(`Object.keys(localStorage).filter((key) => ${CHOICES}.test(key)).forEach((key) => localStorage.removeItem(key))`);
      await phone.reload("#/songs");
    },
    async signIn(who: Player) {
      await load(`${origin}/#/songs`);
      const post = (path: string, body: object) =>
        evaluate<{ status: number; body: Json }>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
      const { salt } = (await post("/api/auth/password/salt", { handle: who.handle })).body;
      assert.equal((await post("/api/auth/password/sign-in", { handle: who.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, `${who.name} signs in`);
      await evaluate(`(window.__old = true, localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)}), location.reload())`);
      await until(`!window.__old && document.querySelector(".shell-header")`, "the app, signed in", 20_000);
    },
    onStage: (gig: Session, what = "the session's stage", ms = 10_000) =>
      until(`location.hash.startsWith(${js(`#/gig/${gig.bandId}/${gig.gigId}/`)}) && document.querySelector(".live-nav") && ${js(IN)}.includes(${STRIP}?.dataset.strip)`, what, ms),
    /** Into the session from its own sheet, as a player who opens the gig goes, answering the click question the first time. */
    async into(gig: Session) {
      await phone.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
      let looked = 0;
      await waitFor(`${name}'s phone in the session`, 25_000, async () => {
        if (Date.now() - looked > 2_000) {
          looked = Date.now();
          await phone.look();
        }
        await evaluate(`(${ANSWER} ?? ${STRIP_JOIN})?.click()`);
        return IN.includes(await strip());
      });
      await phone.onStage(gig);
    },
    /** The first three chords, whether the words show, and the view the switch at `at` has on. */
    seen: (at = LIVE) =>
      evaluate<{ chords: string | null; lyrics: boolean; on: string | null }>(`({
        chords: document.querySelector("#chord-section :is(.chords, .bars)")?.textContent.trim().split(/\\s+/).slice(0, 3).join(" ") ?? null,
        lyrics: !!document.querySelector("#chord-section .lyrics"), on: ${picked(at)},
      })`),
    async shows(view: View, what: string, at = LIVE, ms = 3_000) {
      let seen: unknown;
      const due = { ...DUE[view], on: view };
      await waitFor("", ms, async () => js((seen = await phone.seen(at))) === js(due)).catch(() => assert.fail(`${name}'s phone ${what}: due ${js(due)}, it shows ${js(seen)}`));
    },
    keyLine: () => evaluate<string>(`document.querySelector(".gig-key-line")?.textContent ?? ""`),
    /** One tap on a view, on the Live screen or the song's own page. */
    pick: (view: View, at = LIVE) => tap(option(at, view), `${view} ${at === LIVE ? "on the Live screen" : "on the song's page"}`, 5_000),
    /** The song's own page in the band, outside Live. */
    async page(hash: string) {
      await phone.go(hash);
      await until(`location.hash === ${js(hash)} && ${SHOWN}(${PAGE}) && document.querySelector("#chord-section :is(.chords, .bars)")`, "the song's own page", 15_000);
    },
    /** Off to My Songs, with half a second for a question to come up. */
    async leave(what: string) {
      await phone.go("#/songs");
      await until(`location.hash === "#/songs" && !document.querySelector(".gig-stage")`, "My Songs");
      await pause(500);
      assert.ok(!(await has(PROMPT)), `no question about saving on ${name}'s phone ${what}`);
    },
    /** A half-second hold, as the leader's controls ask for. */
    async hold(target: string, what: string) {
      await until(target, what);
      for (const type of ["pointerdown", "pointerup"]) {
        await evaluate(`${target}?.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
        await pause(700);
      }
    },
    async drawer(stage: string) {
      await until(`${control(stage)} || ${HANDLE}`, "the drawer");
      if (!(await has(control(stage)))) await tap(HANDLE, "the drawer's handle");
      await until(control(stage), `${stage} in the drawer`);
    },
    clicks: (what: string, ms = 10_000) => waitFor(`${name}'s phone: ${what}`, ms, async () => {
      const before = await evaluate<number>("window.__sounds.length");
      await pause(700);
      return (await evaluate<number>("window.__sounds.length")) > before;
    }),
    synced: () => waitFor(`${name}'s phone to have the band's clock`, 20_000, async () => (await strip()) === "synced"),
    shot: async (file: string) => writeFileSync(join(SHOTS, file), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64")),
  };
  return phone;
}
type Phone = Awaited<ReturnType<typeof phoneOn>>;

try {
  const players = await Promise.all([["Ada Lowe", "adalowe"], ["Lee Orr", "leeorr"], ["Mo Diaz", "modiaz"]].map(([name, handle]) => player(name, handle)));
  const [ada, lee, mo] = players;
  const bandId = (await ada.post("/api/bands/create", { name: "The Late Shift" })).bandId as string;
  const code = (await ada.post("/api/codes", { kind: "band", bandId })).code as string;
  for (const who of [lee, mo]) await who.post("/api/bands/join", { code });
  const share = async (title: string) => {
    const chordpro = [`{title: ${title}}`, "{artist: The Late Shift}", "{key: G}", "{tempo: 92}", "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 60 }, () => "[G]amber [D]bicycle [C]canvas"), "{end_of_verse}"].join("\n");
    return (await ada.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null })).songId as string;
  };
  const [porch, harbor, gone] = [await share("Porch Light Waltz"), await share("Harbor Bell"), await share("Gone Tomorrow")];
  const setlist = async (name: string, songIds: string[], keys: Record<string, number>) =>
    (await ada.post("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], keys, choice: "public", localId: null })).setlistId as string;
  const friday = await setlist("Friday at the Elks", [porch, harbor], { [porch]: 2 });
  const oneSong = await setlist("Nothing Left", [gone], {});
  const REF = `${bandId}/${porch}`;
  const SONG = `#/band/${bandId}/song/${porch}`;
  const DRAFT = `leadSheetsSongDraft.${REF}`;

  const [leePhone, moPhone] = await Promise.all(sites.map((site, i) => phoneOn(site, ["Lee", "Mo"][i])));
  const phones = [leePhone, moPhone];
  await Promise.all([leePhone.signIn(lee), moPhone.signIn(mo)]);
  let gusPhone: Phone | null = null;

  const running: Session[] = [];
  where = async () => (await Promise.all(phones.map(async (phone) => `${phone.name}: ${await phone.evaluate("location.hash.slice(0, 40)")} strip=${await phone.strip()} ${js(await phone.seen())}`))).join(" · ");
  cleanUp = async () => {
    for (const gig of running.splice(0)) await ada.post("/api/bands/gig/end", gig).catch(() => {});
    await Promise.all(phones.map((phone) => phone.forget()));
  };
  const goLive = async (setlistId = friday) => {
    const gig = { bandId, gigId: newId("gig") };
    await lee.post("/api/bands/gig/go-live", { ...gig, setlistId, date: TODAY, lineup: players.map((who) => who.userId) });
    running.push(gig);
    return gig;
  };
  /** Lee leads a new session on Porch Light Waltz, in A, and Mo follows it. */
  const live = async () => {
    const gig = await goLive();
    await Promise.all([leePhone.into(gig), moPhone.into(gig)]);
    await waitFor("Lee to lead", 10_000, async () => (await leePhone.strip()) === "leading");
    return gig;
  };
  const gusIn = async (gig: Session) => {
    if (!gusPhone) {
      const site = await open("gus");
      sites.push(site);
      gusPhone = await phoneOn(site, "Gus");
      phones.push(gusPhone);
    }
    const pass = await ada.post("/api/bands/guests/create", { ...gig, passId: newId("pass"), name: "Gus", canSeeChat: false, canSeeSetlists: false });
    await gusPhone.load(pass.link);
    await gusPhone.tap(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Join as a guest" && !b.disabled)`, "Join as a guest", 15_000);
    await gusPhone.until(`location.hash.startsWith("#/gig/")`, "the gig", 15_000);
    await gusPhone.into(gig);
    return gusPhone;
  };
  /** One tap on each view on `phone`: its chart is redrawn, `other`'s is not, and both stay in the band's key. */
  const eachView = async (phone: Phone, other: Phone) => {
    const [mine, theirs] = [await phone.keyLine(), await other.keyLine()];
    assert.match(mine, /^A\b/, "the band plays it in A");
    assert.equal(mine, theirs, "both phones have the leader's key");
    const otherSees = js(await other.seen());
    const sent = await phone.evaluate<number>("window.__sent.length");
    for (const view of VIEWS) {
      await phone.pick(view);
      await phone.shows(view, `after one tap on ${view}`);
      await pause(300);
      assert.equal(js(await other.seen()), otherSees, `${other.name}'s chart is as it was after ${phone.name}'s ${view}`);
      assert.deepEqual([await phone.keyLine(), await other.keyLine()], [mine, theirs], `the key after ${view}`);
    }
    assert.equal(await phone.evaluate("window.__sent.length"), sent, `${phone.name}'s phone sent the band nothing`);
  };

  // Both answer the click question once, so every case after this joins with no question in the way.
  await live();
  await cleanUp();

  await check("leader: each view redraws the leader's chart in one tap, the member's stays, and both keep the leader's key", async () => {
    await live();
    await eachView(leePhone, moPhone);
  });

  await check("member: each view redraws the member's chart in one tap, the leader's stays, and both keep the leader's key", async () => {
    await live();
    await leePhone.pick("Chords only");
    await leePhone.shows("Chords only", "before Mo's taps");
    await eachView(moPhone, leePhone);
  });

  await check("running: a switch while the band's click and scroll run stops neither, and the member's phone keeps the leader's tempo and key", async () => {
    await live();
    await moPhone.synced();
    await leePhone.tap(METRONOME, "the metronome");
    await Promise.all([leePhone.clicks("the click"), moPhone.clicks("the click")]);
    if ((await leePhone.evaluate(`${SCROLL}?.getAttribute("aria-pressed")`)) !== "true") await leePhone.tap(SCROLL, "the scroll");
    await moPhone.until(`${SCROLL}?.getAttribute("aria-pressed") === "true"`, "the band's scroll");
    await moPhone.until(`document.querySelector("#sheet-scroll").scrollTop > 4`, "the chart moving", 25_000);
    const top = () => moPhone.evaluate<number>(`document.querySelector("#sheet-scroll").scrollTop`);
    const sent = await leePhone.evaluate<number>("window.__sent.length");
    await moPhone.evaluate("(window.__sounds.length = 0, window.__sent.length = 0)");
    for (const view of ["Nashville", "Chords only", "Chords"] as View[]) {
      // The chart moving folds the top bar, and a tap on it opens it again.
      if (await moPhone.has(`${BAR}.hasAttribute("data-folded")`)) await moPhone.tap(`${BAR}.querySelector(".shell-title")`, "the folded bar");
      await moPhone.pick(view);
      await moPhone.shows(view, `after ${view} in a running song`);
      await pause(1_000);
      const from = await top();
      await pause(2_500);
      assert.ok((await top()) > from, `the chart moves on after ${view} (${from} px, then ${await top()} px)`);
      assert.equal(await moPhone.evaluate(`${SCROLL}.getAttribute("aria-pressed")`), "true", `the scroll is on after ${view}`);
      assert.equal(await moPhone.evaluate(`${METRONOME}.getAttribute("aria-pressed")`), "true", `the metronome is on after ${view}`);
    }
    const times = [...new Set(await moPhone.evaluate<number[]>("window.__sounds"))].sort((a, b) => a - b);
    const widest = Math.max(...times.slice(1).map((time, i) => time - times[i]));
    assert.ok(times.length >= 10 && widest < BEAT_MS * 1.2, `no gap in Mo's click (${times.length} clicks, the widest ${widest} ms of a ${Math.round(BEAT_MS)} ms beat)`);
    assert.deepEqual([(await leePhone.evaluate<number>("window.__sent.length")) - sent, await moPhone.evaluate("window.__sent.length")], [0, 0], "nothing was sent to the band");
    // What the leader changes next still reaches the phone that switched.
    const tempo = (phone: Phone) => phone.evaluate<string>(`${METRONOME}?.getAttribute("aria-label")?.match(/(\\d+) bpm/)?.[1] ?? ""`);
    const was = await tempo(leePhone);
    await leePhone.drawer("faster");
    await leePhone.hold(control("faster"), "Faster");
    await waitFor("Lee's own tempo to change", 5_000, async () => (await tempo(leePhone)) !== was);
    await waitFor("Mo's phone to have the leader's new tempo", 5_000, async () => (await tempo(moPhone)) === (await tempo(leePhone)));
    await leePhone.drawer("key-up");
    await leePhone.hold(control("key-up"), "Key up");
    await waitFor("Mo's phone to have the leader's new key", 5_000, async () => !/^A\b/.test(await moPhone.keyLine()) && (await moPhone.keyLine()) === (await leePhone.keyLine()));
    return `${times.length} clicks, widest gap ${widest} ms, tempo ${was} to ${await tempo(moPhone)}`;
  });

  await check("outside-in: a view chosen on the song's own page is the one Live opens with", async () => {
    const gig = await goLive();
    for (const view of ["Nashville", "Chords only"] as View[]) {
      await moPhone.page(SONG);
      await moPhone.pick(view, PAGE);
      await moPhone.until(`${picked(PAGE)} === ${js(view)}`, `${view} on the song's page`);
      await moPhone.into(gig);
      await moPhone.shows(view, "in Live after the song's own page");
    }
  });

  await check("inside-out: a view chosen in Live holds through a reload, and on the song's own page, and never asks to save", async () => {
    await live();
    await moPhone.pick("Nashville");
    await moPhone.shows("Nashville", "in Live");
    await moPhone.reload();
    await moPhone.shows("Nashville", "in Live after a reload", LIVE, 15_000);
    await moPhone.leave("after only switching the view in Live");
    await moPhone.page(SONG);
    // The song's own page is in the key it is written in, G.
    assert.deepEqual(await moPhone.seen(PAGE), { ...DUE.Nashville, on: "Nashville" }, "the song's own page");
    await moPhone.leave("after opening the song it switched in Live");
    await moPhone.reload(SONG);
    await moPhone.until(`${picked(PAGE)} === "Nashville"`, "Nashville on the song's own page after a reload", 15_000);
    await moPhone.leave("after the reload");
  });

  await check("no-prompt: a player who had tried a view and gone back is not asked to save after a switch in Live", async () => {
    const gig = await goLive();
    await moPhone.page(SONG);
    for (const view of ["Nashville", "Chords"] as View[]) {
      await moPhone.pick(view, PAGE);
      await moPhone.until(`${picked(PAGE)} === ${js(view)}`, `${view} on the song's page`);
    }
    await moPhone.leave("with the view back where it was");
    await moPhone.into(gig);
    await moPhone.pick("Chords only");
    await moPhone.shows("Chords only", "in Live");
    await moPhone.leave("on the way out of Live");
    await moPhone.page(SONG);
    assert.equal(await moPhone.evaluate(picked(PAGE)), "Chords only", "the song's own page has the view from Live");
    await moPhone.leave("after the song's own page");
  });

  await check("unsaved: a key changed on the song's own page and not saved is still there, and still asks, after a switch in Live", async () => {
    const gig = await goLive();
    const key = () => moPhone.evaluate<string>(`document.querySelector(".controls .key-name")?.textContent ?? ""`);
    await moPhone.page(SONG);
    const was = await key();
    await moPhone.tap(`document.querySelector(".controls .transpose .step:last-of-type")`, "key up");
    await waitFor("the key to move", 5_000, async () => (await key()) !== was);
    const moved = await key();
    await moPhone.into(gig);
    await moPhone.pick("Nashville");
    await moPhone.shows("Nashville", "in Live, in the band's key");
    await moPhone.page(SONG);
    assert.equal(await key(), moved, "the unsaved key");
    assert.equal(await moPhone.evaluate(picked(PAGE)), "Nashville", "the view from Live");
    await moPhone.go("#/songs");
    await moPhone.until(PROMPT, "the question about the unsaved key", 5_000);
  });

  await check("saved: a saved version's view still comes first, in and out of Live, until a tap in Live, which leaves the version as it was", async () => {
    const gig = await goLive();
    const kept = js({ versions: [{ name: "Mo's way", bpm: 92, marks: [{ at: 0, progress: 0 }, { at: 40, progress: 0.7 }, { at: 120, progress: 1 }], semitones: 0, metronomeBpm: 92, scrollPercent: 100, notation: "nashville" }], selected: 0 });
    const VERSIONS = `localStorage.getItem(${js(`leadSheetsScrollVersions.${REF}`)})`;
    await moPhone.evaluate(`localStorage.setItem(${js(`leadSheetsScrollVersions.${REF}`)}, ${js(kept)})`);
    await moPhone.reload("#/songs");
    await moPhone.page(SONG);
    assert.equal(await moPhone.evaluate(picked(PAGE)), "Nashville", "the saved view on the song's own page");
    await moPhone.into(gig);
    await moPhone.shows("Nashville", "in Live, as saved");
    await moPhone.pick("Chords only");
    await moPhone.shows("Chords only", "in Live after a tap");
    await moPhone.page(SONG);
    assert.equal(await moPhone.evaluate(picked(PAGE)), "Chords only", "the view from Live on the song's own page");
    assert.equal(await moPhone.evaluate(VERSIONS), kept, "the saved version");
    await moPhone.leave("with a saved version");
  });

  await check("guest: a guest has all three, alone on their phone, and the choice holds through a reload and leaves with no question", async () => {
    const gig = await goLive();
    await leePhone.into(gig);
    const gus = await gusIn(gig);
    await eachView(gus, leePhone);
    await gus.pick("Nashville");
    await gus.shows("Nashville", "before the reload");
    await gus.reload();
    await gus.until(`document.querySelector("#chord-section :is(.chords, .bars)")`, "the chart after the reload", 15_000);
    assert.equal((await gus.seen()).chords, DUE.Nashville.chords, "the chart is in numbers before Gus is back in the session");
    // A guest's way back into a session after a reload is a tap on Live.
    await gus.into(gig);
    await gus.shows("Nashville", "after the reload");
    await gus.leave("on the way out of Live");
  });

  await check("accounts: two accounts on one phone each keep their own view", async () => {
    const gig = await live();
    await moPhone.pick("Nashville");
    await moPhone.shows("Nashville", "for Mo");
    const own = () => moPhone.evaluate<string | null>(`localStorage.getItem(${js(`${DRAFT}.${mo.userId}`)})`);
    const kept = await own();
    assert.ok(kept, "Mo's choice is kept under Mo's own account");
    try {
      await moPhone.signIn(ada);
      await moPhone.into(gig);
      await moPhone.shows("Chords", "for Ada, who chose nothing");
      await moPhone.pick("Chords only");
      await moPhone.shows("Chords only", "for Ada");
      assert.equal(await own(), kept, "Mo's choice after Ada's");
    } finally {
      await moPhone.signIn(mo);
    }
    await moPhone.into(gig);
    await moPhone.shows("Nashville", "for Mo again");
    assert.equal(await moPhone.evaluate(`localStorage.getItem(${js(DRAFT)})`), null, "nothing is kept for a signed-out player");
  });

  await check("planned: outside a running session a gig's sheet is as the band planned it, and the player's own view is back in the session and on the song's own page", async () => {
    const sheet = (gig: Session) => `#/gig/${gig.bandId}/${gig.gigId}/0`;
    /** Letters over the words, now and still so after the phone has asked which gigs are live. */
    const asPlanned = async (what: string) => {
      const planned = async () => {
        const { chords, lyrics } = await moPhone.seen();
        return { ok: lyrics && /^[A-G]\S* [A-G]\S* [A-G]\S*$/.test(chords ?? ""), chords, lyrics };
      };
      await moPhone.until(`${LIVE} === null && document.querySelector(".gig-stage #chord-section :is(.chords, .bars)")`, `the sheet ${what}`, 15_000);
      await pause(1_500);
      const seen = await planned();
      assert.ok(seen.ok, `the band's chords over the words ${what} (${js(seen)})`);
      assert.ok(!(await moPhone.has(LIVE)), `no switch ${what}`);
    };
    const { gigId } = (await ada.post("/api/bands/gig/plan", { bandId, setlistId: friday, name: "Friday", date: TODAY })).gig as { gigId: string };
    const gig = { bandId, gigId };
    await moPhone.go(`#/band/${bandId}?s=gigs`);
    await moPhone.until(`document.querySelector('.band-page [data-gig="${gigId}"]')?.textContent.includes("Downloaded ✓")`, "the gig on Mo's phone", 15_000);
    for (const view of ["Chords only", "Nashville"] as View[]) {
      await moPhone.page(SONG);
      await moPhone.pick(view, PAGE);
      await moPhone.until(`${picked(PAGE)} === ${js(view)}`, `${view} on the song's page`);
      // Chords only is left unsaved, Nashville is saved as a version, as the two ways a player keeps a view.
      if (view === "Nashville") {
        await moPhone.go("#/songs");
        await moPhone.tap(`[...document.querySelectorAll(".version-exit button")].find((b) => b.textContent.trim() === "Save")`, "Save");
        await moPhone.until(`!${PROMPT}`, "the view saved");
      }
      await moPhone.go(sheet(gig));
      await asPlanned(`before the session, with ${view} the player's own`);
    }
    await moPhone.reload();
    await asPlanned("before the session, after a reload");

    const session = await live();
    await moPhone.shows("Nashville", "in a running session", LIVE, 10_000);
    // Every chart the reload paints, so a flash of the planned one is seen.
    const { identifier } = (await moPhone.site.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__charts = []; (function look() {
        const chart = document.querySelector("#chord-section :is(.chords, .bars)")?.textContent.trim().split(/\\s+/).slice(0, 3).join(" ");
        if (chart && window.__charts.at(-1) !== chart) window.__charts.push(chart);
        requestAnimationFrame(look);
      })();`,
    })) as { identifier: string };
    await moPhone.reload();
    await moPhone.shows("Nashville", "in the session after a reload", LIVE, 15_000);
    await pause(700);
    assert.deepEqual(await moPhone.evaluate("window.__charts"), [DUE.Nashville.chords], "the charts painted on the way back into the session");
    await moPhone.site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });

    await moPhone.go(sheet(gig));
    await asPlanned("while another session runs");
    await moPhone.go(sheet(session));
    await moPhone.shows("Nashville", "back in the session", LIVE, 10_000);
    // The session ends while the phone is on another site. Back opens the page it played from afresh, as planned, or
    // brings the old page back, which finds the session over and goes to the band's page with the closing words.
    await moPhone.evaluate("void (window.__old = true)");
    await moPhone.site.send("Page.navigate", { url: "about:blank" });
    await moPhone.until(`location.href === "about:blank"`, "another site");
    await lee.post("/api/bands/gig/end", session);
    await moPhone.evaluate("history.back()");
    const afresh = `!window.__old && location.hash.startsWith(${js(`#/gig/${bandId}/${session.gigId}/`)}) && history.state?.gigSong && document.querySelector("#root")?.childElementCount`;
    const bandPage = `location.hash.split("?")[0] === ${js(`#/band/${bandId}`)} && ${SHOWN}(document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})) && !document.querySelector(".gig-stage") && ${SHOWN}(${STRIP}) && ${STRIP}.querySelector(".gig-strip-words")?.textContent === "That's the gig. Nice playing."`;
    const back = await waitFor("Mo's phone: the page it played from afresh, or the band's page with the closing words", 20_000, () => moPhone.evaluate<string>(`(${afresh}) ? "afresh" : (${bandPage}) ? "band page" : ""`));
    console.log(`     Back to the ended session: ${back}`);
    if (back === "afresh") await asPlanned("on the way back to a session that ended meanwhile");
    await moPhone.go("#/songs");
    await moPhone.go(sheet(session));
    await asPlanned("after the session");
    await moPhone.page(SONG);
    assert.equal(await moPhone.evaluate(picked(PAGE)), "Nashville", "the player's own view on the song's own page");
  });

  await check("absent: a session whose song was taken away, one that ended and another gig's sheet have no switch, and the app works", async () => {
    const none = async (what: string) => {
      await pause(700);
      assert.ok(!(await moPhone.has(LIVE)), `no switch on ${what}`);
      assert.ok(await moPhone.has(`${SHOWN}(document.querySelector(".shell-header"))`), `the app is there on ${what}`);
    };
    const gig = await live();
    await moPhone.until(`${SHOWN}(${LIVE})`, "the switch in a session with a song", 5_000);
    const other = await goLive(oneSong);
    await moPhone.go(`#/gig/${bandId}/${other.gigId}/0`);
    await none("the sheet of a gig Mo is not in");
    await moPhone.go(`#/gig/${bandId}/${gig.gigId}/0`);
    await moPhone.until(`${SHOWN}(${LIVE})`, "the switch back in the session");
    await lee.post("/api/bands/gig/end", gig);
    await moPhone.until(`${STRIP}?.dataset.strip === "ended"`, "the end of the session");
    await moPhone.reload("#/songs");
    await moPhone.go(`#/gig/${bandId}/${gig.gigId}/0`);
    await none("the sheet of a session that ended");
    // The other set's one song is taken out of the band while it is live, and Mo is in that session.
    await ada.post("/api/bands/library/unshare-song", { bandId, songId: gone });
    await moPhone.reload("#/songs");
    await moPhone.go(`#/gig/${bandId}/${other.gigId}/0`);
    await waitFor("Mo in the session with no song", 25_000, async () => {
      await moPhone.evaluate(`(${ANSWER} ?? ${STRIP_JOIN})?.click()`);
      return IN.includes(await moPhone.strip());
    });
    assert.ok(!(await moPhone.has(`document.querySelector("#chord-section")`)), "there is no chart");
    await none("a session with no song");
  });

  await check("screens: at five widths, by day and on stage, the three views are whole, 44 px and clear of everything in the top bar", async () => {
    const gig = await live();
    const gus = await gusIn(gig);
    const measure = `(() => {
      const bad = [], sw = ${LIVE};
      if (!${SHOWN}(sw)) return ["no switch"];
      if (document.documentElement.scrollWidth > innerWidth) bad.push("the page scrolls sideways");
      const box = (el) => el.getBoundingClientRect();
      const over = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      const radios = [...sw.querySelectorAll("[role=radio]")];
      if (radios.map((b) => b.textContent.trim()).join() !== "Chords,Nashville,Chords only") bad.push("the labels are " + radios.map((b) => b.textContent));
      if (radios.filter((b) => b.getAttribute("aria-checked") === "true").length !== 1) bad.push("not one view on");
      for (const b of radios) {
        const r = box(b), words = document.createRange();
        words.selectNodeContents(b);
        const w = words.getBoundingClientRect(), name = b.textContent.trim();
        if (r.width < 44 || r.height < 44) bad.push(name + " is " + r.width + " by " + r.height + " px");
        if (w.left < r.left || w.right > r.right || b.scrollWidth > b.clientWidth) bad.push(name + " is cut");
        if (parseFloat(getComputedStyle(b).fontSize) < 12) bad.push(name + " is under 12 px");
        if (r.left < 0 || r.right > innerWidth) bad.push(name + " runs off the side");
        if (!b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))) bad.push(name + " is covered");
      }
      const key = document.querySelector(innerWidth < 600 ? ".gig-key-line" : ".shell-header .shell-title");
      if (!${SHOWN}(key) || !/A/.test(key.textContent)) bad.push("no key above the switch");
      else {
        const words = document.createRange();
        words.selectNodeContents(key);
        const w = words.getBoundingClientRect();
        if (w.bottom > box(sw).top + 0.5) bad.push("the switch is not below the key");
        if ([...document.querySelectorAll(".song-chrome-bar button")].some((el) => ${SHOWN}(el) && !el.closest(".nav-menu-panel") && over(w, box(el)))) bad.push("the key's words touch a button");
      }
      const others = [...document.querySelectorAll(".song-chrome-bar button, .song-chrome-bar a, .song-chrome-bar .shell-title, .gig-key-line, .gig-strip, .gig-strip button")].filter((el) => !sw.contains(el) && !el.closest(".nav-menu-panel") && ${SHOWN}(el));
      if (!others.some((el) => el.matches(".metronome-pill"))) bad.push("no metronome");
      const tall = document.querySelector(".gig-stage .song-chrome-bar").getBoundingClientRect().height;
      if (tall > (innerWidth < 600 ? 116 : 100)) bad.push("the top bar is " + tall + " px tall");
      for (const el of others) if (over(box(sw), box(el))) bad.push("the switch is over " + (el.getAttribute("aria-label") ?? el.textContent));
      return bad;
    })()`;
    const wrong: string[] = [];
    const look = async (role: string, phone: Phone) => {
      for (const theme of ["day", "stage"]) {
        await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        for (const width of WIDTHS) {
          await phone.size(width);
          await pause(250);
          const bad = await phone.evaluate<string[]>(measure);
          if (role === "leader" && !(await phone.has(`${SHOWN}(document.querySelector('.song-chrome-bar button[aria-label^="Change key"]'))`))) bad.push("no key button with the switch");
          if (bad.length) wrong.push(`${role} ${width} ${theme}: ${bad.join("; ")}`);
          if (SHOTS) await phone.shot(`${role}-${width}-${theme}.png`);
        }
      }
    };
    try {
      // One phone on each view, so the pictures show all three.
      for (const [phone, view] of [[moPhone, "Nashville"], [gus, "Chords only"]] as [Phone, View][]) if (await phone.has(LIVE)) await phone.pick(view);
      await look("leader", leePhone);
      await look("guest", gus);
      // The lead is offered to Mo, so "Take it" is on the strip.
      await leePhone.size(390);
      await leePhone.drawer("more");
      await leePhone.tap(control("more"), "•••");
      await leePhone.tap(control("hand-off"), "Hand off");
      await leePhone.hold(`document.querySelector('[data-stage-to="${mo.userId}"]')`, "Mo in the hand-off list");
      const TAKE = `[...(${STRIP}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Take it")`;
      await moPhone.until(TAKE, "Take it on Mo's strip");
      await look("member", moPhone);
      assert.ok(await moPhone.has(TAKE), "Take it is there to the last");
    } finally {
      for (const phone of phones) {
        await phone.evaluate(`document.documentElement.dataset.theme = "stage"`);
        await phone.size(390);
      }
    }
    assert.deepEqual(wrong, []);
    return `3 phones, ${WIDTHS.length} widths, 2 themes`;
  });

  await check("no page errors", async () => {
    for (const phone of phones) assert.deepEqual(await phone.evaluate<string[]>("window.__errors"), [], `${phone.name}'s phone`);
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  await Promise.all(sites.map((site) => site.close()));
  await worker.dispose();
}
if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
