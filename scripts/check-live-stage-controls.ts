/**
 * check:live-stage-controls. The metronome icon and the Leave or End button on a live gig's top bar, on three phones,
 * each its own headless Chrome, through the real Worker. Lee's and Mo's may sound at once; Ada's waits for a tap, as a
 * phone's does.
 *
 * Lee, a plain member, starts each session and leads it. Mo follows. Ada, the band's admin, is there to take the lead in
 * end-refused. Every case starts a session of its own, so `ONLY=leave,stay` runs any of them alone. A click counts as
 * heard when the page starts an oscillator, and a change to the gig as sent when the page puts one on a socket or a data
 * channel. `SHOTS=<folder>` keeps the screenshots of the widths case.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { bandPageReady } from "./nav-band.ts";

type Json = Record<string, any>;
type Reply = { status: number; body: Json };

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newId = (kind: string) => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const BPM = 120;
const HOLD_MS = 700;
const WIDTHS = [360, 390, 768, 884, 1024, 1280];
const THEMES = ["day", "stage"];
/** The strips of a phone in the session. */
const IN = ["leading", "syncing", "waiting", "synced"];

const only = process.env.ONLY?.split(",");
let failed = 0;
let where: () => Promise<string> = async () => "";
let cleanUp: () => Promise<void> = async () => {};
async function check(name: string, run: () => Promise<string | void> | string | void) {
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
async function waitFor<T>(what: string, ms: number, probe: () => Promise<T | null | undefined | false> | T | null | undefined | false): Promise<T> {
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

// ---- the Worker and the phones ----------------------------------------------------------------------------------

let apiBase = "";
const sites: Site[] = await Promise.all(["lee", "mo", "ada"].map((who) => openSite(root, `check-live-stage-controls-${who}`, () => apiBase, who === "ada" ? [] : ["--autoplay-policy=no-user-gesture-required"])));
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

/** Counts the clicks the page sounds and the changes to a gig it sends, and lets a case answer End itself. */
const LISTENER = `(() => {
  window.__clicks = 0;
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...args) { window.__clicks += 1; return start.apply(this, args); };
  window.__sent = [];
  for (const line of [WebSocket, RTCDataChannel]) {
    const send = line.prototype.send;
    line.prototype.send = function (data) {
      const kind = typeof data === "string" && data.includes('"opId"') ? data.match(/"kind":"(countIn|stop|end|handOff|accept|takeOver|goTo|tempo)"/)?.[1] : null;
      if (kind) window.__sent.push(kind);
      return send.call(this, data);
    };
  }
  const real = window.fetch.bind(window);
  window.__end = null;
  window.fetch = (input, init) => (window.__end && String(input?.url ?? input).includes("/api/bands/gig/end") ? window.__end() : real(input, init));
})();`;

const CHROME_BAR = `document.querySelector(".song-chrome-bar")`;
const ICON = `document.querySelector(".gig-stage .song-chrome-bar .metronome-pill")`;
const PILL = `document.querySelector(".beat-pill")`;
const SHOWN = `((el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible")`;
/** The exit by its word, among the top bar's buttons. */
const exitButton = (word: string) => `[...(${CHROME_BAR}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(word)} && ${SHOWN}(b))`;
const DIALOG = `document.querySelector("[data-live-exit]")`;
const choice = (word: string) => `[...(${DIALOG}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(word)} && !b.disabled)`;
const control = (stage: string) => `document.querySelector('[data-stage=${js(stage)}]')`;
const MENU = `document.querySelector("[data-stage-menu]")`;

async function phoneOn(site: Site, name: string) {
  await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: LISTENER });
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const until = (expression: string, what: string, ms = 10_000) => waitFor(`${name}'s phone: ${what}`, ms, () => evaluate<boolean>(`!!(${expression})`));
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const load = async (url: string) => {
    await site.send("Page.navigate", { url });
    await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app", 20_000);
  };
  const button = (text: string, scope = "document") => `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled)`;
  /** A real touch in the middle of the control, so one that is covered or off the screen takes no tap. */
  const tap = async (target: string, what: string, ms = 10_000) => {
    await until(`${SHOWN}(${target})`, what, ms);
    const at = await evaluate<{ x: number; y: number }>(`(() => { const r = ${target}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const strip = () => evaluate<string>(`document.querySelector(".gig-strip")?.dataset.strip ?? ""`);
  const phone = {
    site, name, evaluate, until, has, load, button, tap, strip,
    go: (hash: string) => evaluate(`location.hash = ${js(hash)}`),
    offline: (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    size: (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: px < 700 ? 780 : px === 768 ? 1024 : 800, deviceScaleFactor: 1, mobile: px < 1100 }),
    async escape() {
      for (const type of ["keyDown", "keyUp"]) await site.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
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
    /** Into the session the way a player goes: Join gig when it is offered, and Click out loud the first time. */
    async into(gig: Session) {
      await phone.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
      let looked = 0;
      await waitFor(`${name}'s phone in the session`, 25_000, async () => {
        if (Date.now() - looked > 2_000) {
          looked = Date.now();
          await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
        }
        await evaluate(`(${button("Click out loud")} ?? ${button("Join gig", `document.querySelector(".gig-strip")`)})?.click()`);
        return IN.includes(await strip());
      });
      await until(`location.hash.startsWith(${js(`#/gig/${gig.bandId}/${gig.gigId}/`)}) && document.querySelector(".live-nav")`, "the gig's sheet");
    },
    synced: () => waitFor(`${name}'s phone to have the band's clock`, 20_000, async () => (await strip()) === "synced"),
    /** What the icon says it is: on or off, and its name. */
    icon: () => evaluate<{ on: string; name: string }>(`(() => { const b = ${ICON}; return { on: b.getAttribute("aria-pressed"), name: b.getAttribute("aria-label") }; })()`),
    /** How many clicks this phone sounds over `ms`. */
    async heard(ms: number) {
      const before = await evaluate<number>("window.__clicks");
      await pause(ms);
      return (await evaluate<number>("window.__clicks")) - before;
    },
    clicks: (what: string, ms = 8_000) => waitFor(`${name}'s phone: ${what}`, ms, async () => (await phone.heard(700)) > 0),
    quiet: (what: string, ms = 8_000) => waitFor(`${name}'s phone: ${what}`, ms, async () => (await phone.heard(1_200)) === 0),
    sent: () => evaluate<string[]>("window.__sent"),
    /** Opens •••, through the stage drawer on the phone that leads. */
    async menu() {
      if (await has(MENU)) return;
      await until(`${control("more")} || document.querySelector("[data-stage-handle]")`, "••• or the drawer");
      if (!(await has(control("more")))) await tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle");
      await tap(control("more"), "•••");
      await until(MENU, "the menu");
    },
    /** Taps the exit and waits for its question. */
    async ask(word: "Leave" | "End") {
      await tap(exitButton(word), `the button with the word ${word}`);
      await until(DIALOG, `the question ${word} asks`);
      await until(`document.activeElement?.closest("[data-live-exit]")`, "the focus in the question");
    },
    question: () => evaluate<string>(`${DIALOG}?.querySelector("h2")?.textContent ?? ""`),
    problem: () => evaluate<string>(`${DIALOG}?.querySelector("[role=alert]")?.textContent ?? ""`),
  };
  return phone;
}
type Phone = Awaited<ReturnType<typeof phoneOn>>;
type Session = { bandId: string; gigId: string };

// ---- the words, as a function of who this phone is ---------------------------------------------------------------

await check("words: the exit's word and question for a leader, a follower, a role not known yet and a gig that ended", async () => {
  // Bundled here, so a base without the file fails this case and not the whole run.
  const { build } = await import("esbuild");
  const contents = `export { exitOf } from "./src/live-exit.tsx"; export { exitQuestion } from "./src/live-session-menu.tsx";`;
  const { outputFiles } = await build({ stdin: { contents, resolveDir: root, loader: "ts" }, bundle: true, write: false, outdir: "out", format: "esm", platform: "node", jsx: "automatic", logLevel: "silent", loader: { ".css": "empty", ".woff2": "empty", ".woff": "empty", ".svg": "dataurl" }, banner: { js: `import { createRequire } from "node:module"; const require = createRequire(${js(join(root, "package.json"))});` } });
  const file = join(mkdtempSync(join(tmpdir(), "check-live-stage-controls-")), "exit.mjs");
  writeFileSync(file, outputFiles.find((each) => each.path.endsWith(".js"))!.text);
  type Exit = "Leave" | "End";
  const { exitOf, exitQuestion } = (await import(pathToFileURL(file).href)) as { exitOf: (leads: boolean | undefined, ended: boolean) => Exit | null; exitQuestion: (exit: Exit) => { ask: string; yes: string; no: string } };
  assert.deepEqual([exitOf(true, false), exitOf(false, false), exitOf(undefined, false)], ["End", "Leave", "Leave"], "leading, following, and a phone that does not know yet");
  for (const leads of [true, false, undefined]) assert.equal(exitOf(leads, true), null, "an ended gig has no exit");
  assert.deepEqual(exitQuestion("End"), { ask: "End Live for everyone?", yes: "End for everyone", no: "Keep playing" }, "what End asks");
  assert.deepEqual(exitQuestion("Leave"), { ask: "Leave the live session? The band keeps playing.", yes: "Leave", no: "Stay" }, "what Leave asks");
});

try {
  const players = await Promise.all([["Ada Lowe", "adalowe"], ["Lee Orr", "leeorr"], ["Mo Diaz", "modiaz"]].map(([name, handle]) => player(name, handle)));
  const [ada, lee, mo] = players;
  const bandId = (await ada.post("/api/bands/create", { name: "The Late Shift" })).bandId as string;
  const code = (await ada.post("/api/codes", { kind: "band", bandId })).code as string;
  for (const who of [lee, mo]) await who.post("/api/bands/join", { code });
  const songIds: string[] = [];
  for (const [title, tempo] of [["Porch Light Waltz", `{tempo: ${BPM}}`], ["Harbor Bell", ""]]) {
    const chordpro = [`{title: ${title}}`, "{artist: The Late Shift}", "{key: F#m}", tempo, "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 40 }, () => "[F#m]amber [D]bicycle [C#m]canvas"), "{end_of_verse}"].filter(Boolean).join("\n");
    songIds.push((await ada.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null })).songId);
  }
  const setlistId = (await ada.post("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds, tags: [], choice: "public", localId: null })).setlistId as string;

  const [leePhone, moPhone, adaPhone] = await Promise.all(sites.map((site, i) => phoneOn(site, ["Lee", "Mo", "Ada"][i])));
  const phones = [leePhone, moPhone, adaPhone];
  await Promise.all([leePhone.signIn(lee), moPhone.signIn(mo), adaPhone.signIn(ada)]);

  let session: Session | null = null;
  where = async () => (await Promise.all(phones.map(async (phone) => `${phone.name}: ${await phone.evaluate("location.hash")} strip=${await phone.strip()}`))).join(" · ");
  cleanUp = async () => {
    for (const phone of phones) {
      await phone.offline(false);
      await phone.evaluate("window.__end = null");
    }
    if (session) await ada.post("/api/bands/gig/end", session).catch(() => {});
    session = null;
    // A fresh page for each case: nothing one case turned off, armed or left open is there for the next.
    await Promise.all(phones.map(async (phone) => {
      await phone.go("#/songs");
      await phone.evaluate(`(window.__old = true, location.reload())`);
      await phone.until(`!window.__old && document.querySelector(".shell-header")`, "the app again", 20_000).catch(() => {});
    }));
  };
  /** Lee goes live, and the named phones join, Lee's always, as its leader. */
  const live = async (joining: Phone[] = [moPhone]) => {
    const gigId = newId("gig");
    await lee.post("/api/bands/gig/go-live", { bandId, gigId, setlistId, date: TODAY, lineup: players.map((who) => who.userId) });
    session = { bandId, gigId };
    const gig = session;
    await Promise.all([leePhone, ...joining].map((phone) => phone.into(gig)));
    await waitFor("Lee to lead", 10_000, async () => (await leePhone.strip()) === "leading");
    return gig;
  };
  const status = async (gig: Session) => ((await ada.post("/api/bands/gig/open", gig)).gig as { status: string }).status;
  const roster = (phone: Phone) => phone.evaluate<Record<string, string>>(`Object.fromEntries([...document.querySelectorAll("[data-stage-menu] [data-player]")].map((li) => [li.querySelector(".session-name").textContent, li.querySelector(".session-word").textContent]))`);
  const onBandPage = (phone: Phone, what = "the band page") => phone.until(`location.hash === ${js(`#/band/${bandId}`)} && ${bandPageReady(bandId)}`, what, 15_000);
  const offStage = (phone: Phone) => phone.until(`!document.querySelector(".gig-stage") && !document.querySelector(".live-nav")`, "off the stage");

  await check("metronome-leader: a tap on the top bar's metronome starts the band's click and Mo's beat pill shows; a second tap stops it on both", async () => {
    await live();
    await moPhone.synced();
    await leePhone.until(`${SHOWN}(${ICON})`, "the metronome button on the top bar");
    assert.equal((await leePhone.icon()).on, "false", "it reads off while the band's click is stopped");
    assert.ok(!(await moPhone.has(PILL)), "Mo has no beat pill yet");
    await leePhone.tap(ICON, "the metronome");
    await moPhone.until(PILL, "the beat pill");
    await leePhone.until(PILL, "the beat pill");
    assert.equal((await leePhone.icon()).on, "true", "Lee's button reads on");
    await Promise.all([leePhone.clicks("the click"), moPhone.clicks("the click")]);
    assert.deepEqual(await leePhone.sent(), ["countIn"], "one count-in went out");
    await leePhone.tap(ICON, "the metronome");
    for (const phone of [leePhone, moPhone]) await phone.until(`!${PILL}`, "the beat pill gone");
    await Promise.all([leePhone.quiet("silence"), moPhone.quiet("silence")]);
    assert.equal((await leePhone.icon()).on, "false", "and Lee's button reads off");
    assert.deepEqual(await leePhone.sent(), ["countIn", "stop"], "one stop went out");
  });

  await check("metronome-drawer: a click the leader's drawer started is stopped by one tap on the top bar, and starts again by one", async () => {
    await live([]);
    await leePhone.tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle");
    const pointer = (type: string) => leePhone.evaluate(`${control("count-in")}.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
    await leePhone.until(control("count-in"), "Count in in the drawer");
    await pointer("pointerdown");
    await pause(HOLD_MS);
    await pointer("pointerup");
    await leePhone.until(`${ICON}?.getAttribute("aria-pressed") === "true"`, "the top bar's button on");
    await leePhone.tap(ICON, "the metronome");
    await leePhone.until(`!${PILL}`, "the click stopped");
    await leePhone.tap(ICON, "the metronome");
    await leePhone.until(PILL, "the click again");
    assert.deepEqual(await leePhone.sent(), ["countIn", "stop", "countIn"], "each tap sent one change");
  });

  await check("metronome-follower: Mo's tap turns the band's click off on Mo's phone alone, sends nothing, and the next tap brings it back", async () => {
    await live();
    await moPhone.synced();
    await leePhone.tap(ICON, "the metronome");
    await Promise.all([leePhone.clicks("the click"), moPhone.clicks("the click")]);
    const before = (await moPhone.sent()).length;
    await moPhone.tap(ICON, "the metronome");
    await moPhone.quiet("silence");
    assert.equal((await moPhone.icon()).on, "false", "Mo's button reads off");
    assert.ok(!(await moPhone.has(PILL)), "and Mo's beat pill is gone");
    assert.ok((await leePhone.heard(1_500)) > 0, "Lee's phone clicks on");
    assert.equal((await leePhone.icon()).on, "true", "and Lee's button still reads on");
    const saved = await moPhone.evaluate<{ sound?: boolean } | null>(`JSON.parse(localStorage.getItem(Object.keys(localStorage).find((key) => /metronome/i.test(key)) ?? "") ?? "null")`);
    assert.notEqual(saved?.sound, false, "Mo's saved sound setting is as it was");
    await moPhone.tap(ICON, "the metronome");
    await moPhone.clicks("the click back");
    assert.equal((await moPhone.icon()).on, "true", "Mo's button reads on");
    assert.equal((await moPhone.sent()).length, before, `Mo's phone sent no change (${js(await moPhone.sent())})`);
  });

  await check("follower-armed: with the click stopped Mo turns it on, the button reads on, nothing sounds, and Mo's phone clicks from Lee's next count-in", async () => {
    await live();
    await moPhone.synced();
    await moPhone.tap(ICON, "the metronome, off");
    await moPhone.until(`${ICON}.getAttribute("aria-pressed") === "false"`, "the button off");
    await moPhone.tap(ICON, "the metronome, on");
    await moPhone.until(`${ICON}.getAttribute("aria-pressed") === "true"`, "the button on");
    assert.equal(await moPhone.heard(2_500), 0, "nothing sounds while the band's click is stopped");
    assert.ok(!(await moPhone.has(PILL)), "and no beat pill shows");
    assert.deepEqual(await moPhone.sent(), [], "Mo's phone sent nothing");
    assert.equal(await leePhone.heard(500), 0, "Lee's phone is quiet too");
    await leePhone.tap(ICON, "the metronome");
    await moPhone.clicks("the click from the count-in");
  });

  await check("no-tempo: on a song with no tempo Lee's tap asks for one, and Mo's still turns the click off and on", async () => {
    await live();
    await moPhone.synced();
    await leePhone.tap(`document.querySelector('.live-nav [aria-label="Next song"]')`, "Next");
    for (const phone of [leePhone, moPhone]) await phone.until(`document.querySelector(".sheet-name")?.textContent === "Harbor Bell"`, "the second song");
    await moPhone.tap(ICON, "the metronome");
    await moPhone.until(`${ICON}.getAttribute("aria-pressed") === "false"`, "Mo's button off");
    assert.ok(!(await moPhone.has(`document.querySelector(".metronome-sheet")`)), "with no Tempo sheet on Mo's phone");
    await leePhone.tap(ICON, "the metronome");
    await leePhone.until(`document.querySelector(".metronome-sheet")`, "the Tempo sheet");
    assert.equal(await leePhone.heard(1_000), 0, "and nothing sounds");
  });

  await check("leave: one tap on Leave opens the question, Leave puts Mo on the band page and off Lee's roster, and the session goes on", async () => {
    const gig = await live();
    await leePhone.menu();
    await waitFor("Mo Connected on Lee's phone", 10_000, async () => (await roster(leePhone)).Mo === "Connected");
    await moPhone.ask("Leave");
    assert.equal(await moPhone.question(), "Leave the live session? The band keeps playing.");
    await moPhone.tap(choice("Leave"), "Leave in the question");
    await onBandPage(moPhone);
    await offStage(moPhone);
    assert.ok(!(await moPhone.has(DIALOG)), "the question is gone");
    await waitFor("Mo off Lee's roster", 10_000, async () => (await roster(leePhone)).Mo !== "Connected");
    assert.equal(await status(gig), "live", "the session goes on");
    assert.equal(await leePhone.strip(), "leading", "and Lee still leads it");
    for (const end = Date.now() + 2_000; Date.now() < end; await pause(100)) assert.equal(await moPhone.strip(), "join", "Mo is offered it again, and stays out until a tap");
  });

  await check("end: Lee ends it for everyone with one tap and one answer, and both phones are off the stage with the ended words", async () => {
    const gig = await live();
    await leePhone.ask("End");
    assert.equal(await leePhone.question(), "End Live for everyone?");
    assert.ok(await leePhone.has(choice("Keep playing")), "with Keep playing beside it");
    await leePhone.tap(choice("End for everyone"), "End for everyone");
    for (const phone of [leePhone, moPhone]) {
      await phone.until(`document.querySelector('.gig-strip[data-strip="ended"]')?.textContent.includes("That's the gig")`, "the ended words");
      await onBandPage(phone);
      await offStage(phone);
    }
    assert.equal(await status(gig), "ended", "the gig is over on the server");
  });

  await check("end-refused: Lee lost the lead a moment ago, so End answers 403, says so kindly, the gig stays live and the button reads Leave", async () => {
    const gig = await live([moPhone, adaPhone]);
    await adaPhone.synced();
    await leePhone.ask("End");
    await adaPhone.menu();
    await adaPhone.until(control("take-lead"), "Take the lead on Ada's phone");
    const pointer = (type: string) => adaPhone.evaluate(`${control("take-lead")}?.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
    await pointer("pointerdown");
    await pause(HOLD_MS);
    await pointer("pointerup");
    await waitFor("Ada to lead", 10_000, async () => (await adaPhone.strip()) === "leading");
    await leePhone.tap(choice("End for everyone"), "End for everyone");
    await waitFor("the kind words", 10_000, async () => (await leePhone.problem()) === "You're not leading now, so the gig goes on.");
    assert.equal(await status(gig), "live", "the gig is live");
    await leePhone.until(exitButton("Leave"), "the button reading Leave");
    assert.ok(!(await leePhone.has(exitButton("End"))), "and no End");
    await leePhone.tap(choice("Close"), "Close");
    await leePhone.until(`!${DIALOG}`, "the question gone");
    await leePhone.ask("Leave");
  });

  await check("end-refused-first: a 403 that comes before the news of a new leader turns the button to Leave by itself", async () => {
    const gig = await live();
    await leePhone.evaluate(`window.__end = () => Promise.resolve(new Response('{"error":"not-allowed"}', { status: 403, headers: { "content-type": "application/json" } }))`);
    await leePhone.ask("End");
    await leePhone.tap(choice("End for everyone"), "End for everyone");
    await waitFor("the kind words", 10_000, async () => (await leePhone.problem()) === "You're not leading now, so the gig goes on.");
    await leePhone.until(exitButton("Leave"), "the button reading Leave");
    assert.equal(await status(gig), "live", "the gig is live");
  });

  await check("handed-the-lead: Mo is handed the lead with Leave's question open, so the question goes and the button reads End", async () => {
    await live();
    await moPhone.synced();
    await leePhone.menu();
    await leePhone.tap(control("hand-off"), "Hand off");
    const to = `document.querySelector('[data-stage-to="${mo.userId}"]')`;
    await leePhone.until(to, "Mo in the hand-off list");
    for (const type of ["pointerdown", "pointerup"]) {
      await leePhone.evaluate(`${to}?.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
      await pause(HOLD_MS);
    }
    await moPhone.until(moPhone.button("Take it"), "Take it on the strip");
    await moPhone.ask("Leave");
    // Mo's other hand is on the strip's Take it.
    await moPhone.evaluate(`${moPhone.button("Take it")}.click()`);
    await moPhone.until(exitButton("End"), "the button reading End");
    assert.ok(!(await moPhone.has(DIALOG)), "the question to leave is gone");
    await leePhone.until(exitButton("Leave"), "Lee's button reading Leave");
  });

  await check("stay: Stay, Keep playing, Escape and a tap outside each close the question, send nothing and give the focus back to the button", async () => {
    const gig = await live();
    await leePhone.evaluate(`window.__end = () => { window.__ended = true; return Promise.reject(new TypeError("no")); }`);
    for (const [phone, word, no] of [[moPhone, "Leave", "Stay"], [leePhone, "End", "Keep playing"]] as const) {
      for (const way of [no, "Escape", "outside"]) {
        await phone.ask(word);
        if (way === "Escape") await phone.escape();
        else if (way === "outside") await phone.evaluate(`document.querySelector(".version-exit-backdrop").click()`);
        else await phone.tap(choice(way), way);
        await phone.until(`!${DIALOG} && document.activeElement === ${exitButton(word)}`, `${way} to close it and focus on ${word}`, 3_000);
      }
      assert.deepEqual(await phone.sent(), [], `${phone.name}'s phone sent no change`);
      assert.ok(IN.includes(await phone.strip()), `${phone.name} is still in the session`);
    }
    assert.ok(!(await leePhone.has("window.__ended")), "and End was not asked of the server");
    assert.equal(await status(gig), "live", "the session is live");
  });

  await check("no-dead-dots: no control on the sheet opens a menu whose rows are all off, for the leader or a member", async () => {
    await live();
    await moPhone.synced();
    for (const phone of [leePhone, moPhone]) {
      assert.ok(!(await phone.has(`${CHROME_BAR}.querySelector('[aria-label="More"]')`)), `${phone.name}'s top bar has no ⋯`);
      if (phone === leePhone) await phone.tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle");
      const openers = await phone.evaluate<number>(`(window.__openers = [...document.querySelectorAll(".app button")].filter((b) => (b.hasAttribute("aria-haspopup") || b.hasAttribute("aria-expanded") || b.dataset.stage === "more") && ${SHOWN}(b))).length`);
      assert.ok(openers > 0, "something opens");
      for (let i = 0; i < openers; i += 1) {
        const dead = await phone.evaluate<string | null>(`(async () => {
          const opener = window.__openers[${i}];
          if (!opener.isConnected) return null;
          const name = opener.getAttribute("aria-label") ?? opener.textContent;
          const before = new Set(document.querySelectorAll("button"));
          opener.click();
          await new Promise((done) => setTimeout(done, 400));
          const rows = [...document.querySelectorAll("button")].filter((b) => !before.has(b) && ${SHOWN}(b));
          return rows.length > 0 && rows.every((b) => b.disabled) ? name + ": " + rows.map((b) => b.textContent).join(", ") : null;
        })()`);
        assert.equal(dead, null, `${phone.name}: a menu of dead rows`);
        await phone.escape();
        await pause(150);
      }
    }
  });

  await check("menu-keeps-rest: ••• still shows the asks and the roster, with no Leave, no End and no row that is off", async () => {
    await live();
    for (const phone of [leePhone, moPhone]) {
      await phone.menu();
      await waitFor(`${phone.name}'s roster`, 10_000, async () => js(Object.keys(await roster(phone)).sort()) === js(["Ada", "Lee", "Mo"]));
      const rows = await phone.evaluate<string[]>(`[...${MENU}.querySelectorAll("button")].map((b) => b.textContent.trim() + (b.disabled ? " (disabled)" : ""))`);
      assert.deepEqual(rows.filter((row) => /\(disabled\)|leave|\bend\b/i.test(row)), [], `${phone.name}'s menu (${js(rows)})`);
      assert.ok(await phone.has(exitButton(phone === leePhone ? "End" : "Leave")), "the exit is on the top bar");
    }
    // A member who joined the band after the lineup was set asks in, and the leader's menu shows the ask.
    const kit = await player("Kit Lark", `kitlark${Date.now().toString(36)}`);
    await kit.post("/api/bands/join", { code });
    await kit.post("/api/bands/gig/ask", session!);
    await leePhone.until(`${MENU}?.querySelector('[data-ask="${kit.userId}"]')`, "Kit's ask in the menu");
  });

  await check("gig-ended-elsewhere: the gig ends on the server while each question is open, and each closes with the ended words", async () => {
    const gig = await live();
    await Promise.all([leePhone.ask("End"), moPhone.ask("Leave")]);
    await ada.post("/api/bands/gig/end", gig);
    for (const phone of [leePhone, moPhone]) {
      await phone.until(`!${DIALOG}`, "the question gone", 15_000);
      await phone.until(`document.querySelector('.gig-strip[data-strip="ended"]')?.textContent.includes("That's the gig")`, "the ended words");
      await onBandPage(phone);
    }
  });

  await check("no-signal: Leave works with none, End says it needs one and the gig stays live, and an answer that never comes locks nothing", async () => {
    const gig = await live();
    await moPhone.offline(true);
    await moPhone.ask("Leave");
    await moPhone.tap(choice("Leave"), "Leave in the question");
    await offStage(moPhone);
    await leePhone.offline(true);
    await leePhone.ask("End");
    await leePhone.tap(choice("End for everyone"), "End for everyone");
    await waitFor("End's words", 5_000, async () => (await leePhone.problem()) === "Ending needs a signal, so the gig is still on.");
    assert.equal(await status(gig), "live", "the gig is live");
    await leePhone.offline(false);
    await leePhone.evaluate(`window.__end = () => new Promise(() => {})`);
    await leePhone.tap(choice("Try again"), "Try again");
    assert.ok(await leePhone.has(`[...${DIALOG}.querySelectorAll("button")].some((b) => b.disabled)`), "it waits for the answer");
    await waitFor("the words for no answer", 20_000, async () => (await leePhone.problem()) === "No answer yet. Check your signal and try again.");
    assert.ok(!(await leePhone.has(`[...${DIALOG}.querySelectorAll("button")].some((b) => b.disabled)`)), "and no button stays off");
    await leePhone.evaluate("window.__end = null");
    await leePhone.tap(choice("Try again"), "Try again");
    await onBandPage(leePhone);
    assert.equal(await status(gig), "ended", "the retry ended it");
  });

  await check("widths: at 360 to 1280 px, in day and stage, the top bar is two rows at most, nothing in it overlaps and every control is 44 px or more", async () => {
    await live();
    await moPhone.synced();
    const wrong: string[] = [];
    for (const phone of [leePhone, moPhone]) {
      const role = phone === leePhone ? "leader" : "follower";
      const word = phone === leePhone ? "End" : "Leave";
      for (const px of WIDTHS) {
        await phone.size(px);
        for (const theme of THEMES) {
          await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          for (const folded of [false, true]) {
            await phone.evaluate(`document.getElementById("sheet-scroll").scrollTop = ${folded ? 500 : 0}`);
            await phone.until(`${CHROME_BAR}.hasAttribute("data-folded") === ${folded}`, folded ? "the bar folded" : "the bar open", 5_000);
            await pause(200);
            const bad = await phone.evaluate<string[]>(`(() => {
              const bad = [];
              if (document.documentElement.scrollWidth > innerWidth) bad.push("the page scrolls sideways");
              const bar = ${CHROME_BAR};
              const parts = [...bar.querySelectorAll("button, a, .shell-title, .gig-key-line")].filter(${SHOWN}).map((el) => {
                const range = document.createRange();
                range.selectNodeContents(el);
                // Under 600 px the open bar has the key and BPM on the line below, so only the title's place in the set has to be whole.
                const cut = ${!folded && px >= 390 && px < 600} && el.matches(".shell-title");
                if (cut) range.setEnd(el.firstChild, "1 of 2".length);
                const isControl = el.matches("button, a");
                return { el, isControl, name: el.getAttribute("aria-label") ?? el.textContent.trim(), box: isControl ? el.getBoundingClientRect() : range.getBoundingClientRect(), whole: cut ? range.getBoundingClientRect().right <= el.getBoundingClientRect().right : el.scrollWidth <= el.clientWidth };
              });
              for (const { el, isControl, name, box, whole } of parts) {
                if (box.left < 0 || box.right > innerWidth) bad.push(name + " runs off the side");
                if (!isControl && !whole) bad.push(name + " is cut");
                if (!isControl) continue;
                if (box.width < 44 || box.height < 44) bad.push(name + " is " + box.width + " by " + box.height + " px");
                const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
                if (!el.contains(top)) bad.push(name + " is covered by " + (top?.className || top?.tagName));
              }
              parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
                if (a.box.left < b.box.right - 0.5 && b.box.left < a.box.right - 0.5 && a.box.top < b.box.bottom - 0.5 && b.box.top < a.box.bottom - 0.5) bad.push(a.name + " overlaps " + b.name);
              }));
              const rows = new Set(parts.filter((part) => part.isControl).map((part) => Math.round((part.box.top + part.box.bottom) / 2 / 10)));
              if (rows.size > 2) bad.push(rows.size + " rows of controls");
              if (bar.getBoundingClientRect().height > 116) bad.push("the bar is " + bar.getBoundingClientRect().height + " px tall");
              if (!parts.some((part) => part.el === ${ICON})) bad.push("no metronome button");
              if (!parts.some((part) => part.isControl && part.el.textContent.trim() === ${js(word)})) bad.push("no ${word}");
              const title = bar.querySelector(".shell-title").textContent;
              // The place in a long set needs more room than this one's.
              const pen = document.createElement("canvas").getContext("2d");
              pen.font = getComputedStyle(bar.querySelector(".shell-title")).font;
              const longest = innerWidth < 390 ? "10/12" : "10 of 12";
              if (pen.measureText(longest).width > bar.querySelector(".shell-title").clientWidth) bad.push(longest + " would be cut");
              if (innerWidth < 390 ? title !== "1/2" : !/^1 of 2 · /.test(title)) bad.push("the title reads " + title);
              return bad;
            })()`);
            if (bad.length) wrong.push(`the ${role}'s ${folded ? "folded " : ""}top bar at ${px} px in ${theme}: ${bad.join("; ")}`);
          }
          await phone.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
          await phone.until(`!${CHROME_BAR}.hasAttribute("data-folded")`, "the bar open");
          const shot = async (state: string) => {
            if (!SHOTS) return;
            await pause(250);
            const { data } = await phone.site.send("Page.captureScreenshot", { format: "png" });
            writeFileSync(join(SHOTS, `${role}-${px}-${theme}-${state}.png`), Buffer.from(data, "base64"));
          };
          await shot("closed");
          await phone.ask(word);
          const cramped = await phone.evaluate<string[]>(`[...${DIALOG}.querySelectorAll("button")].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 44 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || b.scrollWidth > b.clientWidth; }).map((b) => b.textContent)`);
          if (cramped.length) wrong.push(`the ${role}'s question at ${px} px in ${theme} has no room for ${cramped.join(", ")}`);
          await shot("open");
          await phone.escape();
          await phone.until(`!${DIALOG}`, "the question gone");
        }
      }
    }
    assert.deepEqual(wrong, []);
  });

  await check("locked-sound: a phone the browser lets make no sound yet, back in the gig by itself, clicks after its first tap anywhere", async () => {
    await live([adaPhone]);
    // The page starts over, so nothing has been tapped on it, and Ada, who joined before, goes back in without a tap.
    await adaPhone.evaluate(`(window.__old = true, location.reload())`);
    await adaPhone.until(`!window.__old && document.querySelector(".shell-header")`, "the app again", 20_000);
    await adaPhone.synced();
    await leePhone.tap(ICON, "the metronome");
    await adaPhone.until(PILL, "the beat pill");
    await adaPhone.tap(`document.querySelector(".sheet-name")`, "the song's title");
    await adaPhone.clicks("the click");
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
