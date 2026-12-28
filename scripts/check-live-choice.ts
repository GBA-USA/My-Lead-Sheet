/**
 * check:live-choice. Live on a band setlist opens one sheet: Play Solo, or Go Live with Band with a picker for who's
 * playing tonight, in the real App in headless Chrome against the real Worker.
 *
 * Sam holds the phone and is a plain member. Terry made the band, Mike and Dana are members on phones of their own, and
 * Lee signs in on Sam's phone at the end. Every case goes live on a setlist of its own, so one session never blocks another.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { GigState, Op } from "../src/gig-state.ts";
import { startApi } from "./api-session.ts";
import { passwordKey } from "../src/password.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { bandPageReady } from "./nav-band.ts";

type Reply = { status: number; body: unknown };
type Session = { gigId: string; setlistId: string; status: string; leader: string; lineup: string[] };
type Player = Awaited<ReturnType<typeof passwordPlayer>>;

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const newGigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const HOUR = 3_600_000;
const SLOW_MS = 9_000;
const NO_SIGNAL = "Go Live needs a signal.";

/** ONLY=name,name runs the cases whose names start so, for one case at a time or a mutation. */
const only = process.env.ONLY?.split(",");
let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  if (only && !only.some((start) => name.startsWith(start))) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function bundled<T>(contents: string): Promise<T> {
  const out = await build({ stdin: { contents, resolveDir: root, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`) as Promise<T>;
}
const { reduce } = await bundled<Pick<typeof import("../src/gig-state.ts"), "reduce">>(`export { reduce } from "./src/gig-state.ts";`);

await check("picker-model: only the starter is ticked, and stays ticked; a retry keeps its gig id and a changed lineup gets a new one", async () => {
  const { choiceReducer: next, runningOn } = await bundled<typeof import("../src/live-choice-model.ts")>(`export * from "./src/live-choice-model.ts";`);
  const members = ["sam", "mike", "dana"].map((userId) => ({ userId, name: userId, role: "member" as const }));
  const band = { members, running: null };
  const start = next(next({ step: "choice" }, { type: "read", note: {} }), { type: "band", band, me: "sam", gigId: "g1" });
  assert.ok(start.step === "picking");
  assert.deepEqual([start.lineup, start.gigId], [["sam"], "g1"], "the starter alone");
  assert.equal(next(start, { type: "toggle", userId: "sam", gigId: "g2" }), start, "the starter can't be taken off");
  const ticked = next(start, { type: "toggle", userId: "mike", gigId: "g2" });
  assert.ok(ticked.step === "picking");
  assert.deepEqual([ticked.lineup, ticked.gigId], [["sam", "mike"], "g2"], "a changed lineup is a new ask");
  const lost = next(next(ticked, { type: "send" }), { type: "failed", problem: "lost" });
  assert.ok(lost.step === "picking");
  assert.deepEqual([lost.lineup, lost.gigId, lost.busy], [["sam", "mike"], "g2", false], "a retry sends the same lineup under the same id");
  const untick = next(ticked, { type: "toggle", userId: "mike", gigId: "g3" });
  assert.deepEqual(untick.step === "picking" && untick.lineup, ["sam"], "a second tap takes a player off");
  const gigs = [{ gig: { setlistId: "s1", status: "ended", gigId: "a" } }, { gig: { setlistId: "s2", status: "live", gigId: "b" } }, { gig: { setlistId: "s1", status: "planned", gigId: "c" } }];
  assert.equal(runningOn(gigs as never, "s1"), null, "an ended or planned gig is no session");
  assert.equal(runningOn(gigs as never, "s2")?.gigId, "b", "a live one is");
});

let apiBase = "";
const site = await openSite(root, "check-live-choice", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;
const sockets: WebSocket[] = [];
let mikeSite: Site | null = null;

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  // Every /api/ call the page makes, and one trap: `drop` loses a reply that landed, `hang` never answers, `stub` answers for the server,
  // `fail` answers once with the status given and the server never hears it, `slow` holds a reply that landed for SLOW_MS.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const real = window.fetch.bind(window);
      window.__calls = [];
      window.__trap = null;
      window.fetch = async (input, init) => {
        const path = new URL(typeof input === "string" ? input : input.url ?? input, location.href).pathname;
        if (path.startsWith("/api/")) window.__calls.push({ path, body: init?.body ? JSON.parse(init.body) : null });
        const trap = window.__trap;
        if (trap?.path !== path) return real(input, init);
        if (trap.kind !== "stub") window.__trap = null;
        if (trap.kind === "stub") return new Response(JSON.stringify(trap.reply), { status: 200, headers: { "content-type": "application/json" } });
        if (trap.kind === "slow") { const reply = await real(input, init); await new Promise((done) => setTimeout(done, ${SLOW_MS})); return reply; }
        if (trap.kind === "fail") return new Response(JSON.stringify({ error: "refused" }), { status: trap.reply, headers: { "content-type": "application/json" } });
        if (trap.kind === "drop") { await real(input, init); throw new TypeError("the reply was lost"); }
        return new Promise((_, fail) => init?.signal?.addEventListener("abort", () => fail(new DOMException("aborted", "AbortError"))));
      };
    })()`,
  });
  const offline = (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const trap = (kind: "drop" | "hang" | "stub" | "fail" | "slow" | null, path = "", reply: unknown = null) => site.evaluate(`void (window.__trap = ${kind ? js({ kind, path, reply }) : "null"})`);
  const calls = (path?: string) => site.evaluate<{ path: string; body: { gigId?: string } | null }[]>(`window.__calls${path ? `.filter((c) => c.path === ${js(path)})` : ""}`);

  const [terry, mike, dana] = [await passwordPlayer(base, origin, "Terry Bass", "terrybass"), await passwordPlayer(base, origin, "Mike Keys", "mikekeys"), await passwordPlayer(base, origin, "Dana Drums", "danadrums")];
  const did = async <T = unknown>(who: Player, path: string, body: object, what: string) => {
    const reply = (await who.call(path, body)) as Reply;
    assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
    return reply.body as T;
  };
  const bandId = (await did<{ bandId: string }>(terry, "/api/bands/create", { name: "The Low Tides" }, "Terry makes the band")).bandId;
  const code = (await did<{ code: string }>(terry, "/api/codes", { kind: "band", bandId }, "an invite")).code;
  for (const who of [mike, dana]) await did(who, "/api/bands/join", { code }, `${who.name} joins`);
  const songIds: string[] = [];
  for (const title of ["Harbor Lights", "Salt Road"]) {
    const song = { title, artist: "The Low Tides", key: "G", tempo: 100, chordpro: `{title: ${title}}\n[G]Down to the [C]water` };
    songIds.push((await did<{ songId: string }>(terry, "/api/bands/library/share-song", { bandId, song, choice: "public", localId: null }, `Terry shares ${title}`)).songId);
  }
  const SETS = ["Solo", "Duo", "Drop", "Changed", "Joined", "Asked", "Idle", "Friday", "Sunday", "Mikes", "Danas", "Same", "Again", "Stuck", "Next", "Handed", "Slow", "Tapped", "Signal", "Close", "Switch"];
  const sets: Record<string, string> = {};
  for (const name of SETS) sets[name] = (await did<{ setlistId: string }>(terry, "/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null }, `Terry shares ${name}`)).setlistId;

  // The service worker holds the sheet's own file, so its first open works with no signal.
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await site.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
  if (!(await site.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await site.send("Page.reload");
  await app.until("!!navigator.serviceWorker?.controller", "the service worker", 60000);
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall", 15000);
  await app.signUp("Sam Rivera");
  await app.library();
  const pageCall = (path: string, body: object) =>
    site.evaluate<Reply>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
  const samId = (await site.evaluate<{ account: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`)).account.userId;
  assert.equal((await pageCall("/api/bands/join", { code })).status, 200, "Sam joins");

  const SHEET = `document.querySelector(".live-choice-sheet")`;
  const VIEW = `document.querySelector(".shared-setlist-open")`;
  const step = (name: string, ms = 8000) => app.until(`${SHEET}?.dataset.step === ${js(name)}`, `the sheet's ${name} step`, ms);
  const tap = (words: string) => app.click(words, SHEET);
  const alert = () => site.evaluate<string>(`${SHEET}?.querySelector("[role=alert]")?.textContent ?? ""`);
  const ticks = () => site.evaluate<{ name: string; on: boolean; locked: boolean }[]>(`[...${SHEET}.querySelectorAll("input[type=checkbox]")].map((i) => ({ name: i.nextElementSibling.firstChild.textContent, on: i.checked, locked: i.disabled }))`);
  const tick = (name: string) => site.evaluate(`[...${SHEET}.querySelectorAll("label")].find((l) => l.textContent.startsWith(${js(name)})).click()`);
  const key = async (name: string) => {
    for (const type of ["keyDown", "keyUp"]) await site.send("Input.dispatchKeyEvent", { type, key: name, code: name, windowsVirtualKeyCode: name === "Escape" ? 27 : 9 });
    await settle(100);
  };
  const openSet = async (name: string) => {
    await site.evaluate(`location.hash = "#/songs"`);
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await site.evaluate(`document.querySelector(".gig-strip [aria-label=Close]")?.click()`);
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}`)}`);
    const row = `document.querySelector(${js(`.band-page .band-setlist-row[data-name="${name}"]`)})`;
    await app.until(`${bandPageReady(bandId)} && !!${row}`, `the ${name} row`, 15000);
    await site.evaluate(`${row}.click()`);
    await app.until(`!!${VIEW}?.querySelector(".band-setlist-songs")`, `the ${name} view`, 15000);
  };
  const openLive = async (name: string) => {
    await openSet(name);
    await site.evaluate(`[...${VIEW}.querySelectorAll("button")].find((b) => b.textContent.trim() === "Live").focus()`);
    await app.click("Live", VIEW);
    await step("choice");
  };
  const openPicker = async (name: string) => {
    await openLive(name);
    await tap("Go Live with Band");
    await step("picking");
  };
  const strip = `document.querySelector(".gig-strip")`;
  /** The phone is in the session, past the click question it is asked once. */
  const inSession = async (gigId: string, keys: string[], what: string) => {
    await app.until(`!!document.querySelector(".gig-question") || location.hash.startsWith(${js(`#/gig/${bandId}/${gigId}`)})`, `${what}: the session`, 15000);
    if (await site.evaluate<boolean>(`!!document.querySelector(".gig-question")`)) await app.click("Dot only", `document.querySelector(".gig-question")`);
    await app.until(`location.hash === ${js(`#/gig/${bandId}/${gigId}/0`)} && ${js(keys)}.includes(${strip}?.dataset.strip)`, `${what} (strip ${await site.evaluate(`${strip}?.dataset.strip`)})`, 15000);
  };
  const sessionsOn = async (name: string) => {
    const list = await did<Record<"gigs" | "past", { gig: Session }[]>>(terry, "/api/bands/gig/list", { bandId }, "the band's gigs");
    return [...list.gigs, ...list.past].map((view) => view.gig).filter((gig) => gig.setlistId === sets[name]);
  };
  const goLiveAs = async (who: Player, name: string, lineup: string[]) =>
    (await did<{ gig: Session }>(who, "/api/bands/gig/go-live", { bandId, gigId: newGigId(), setlistId: sets[name], date: today(), lineup }, `${who.name} goes live on ${name}`)).gig.gigId;
  const end = (gigId: string) => did(terry, "/api/bands/gig/end", { bandId, gigId }, "Terry ends it");

  /** A bandmate's own phone in the session, holding the newest state it hears. */
  const phoneIn = async (who: Player, gigId: string) => {
    const ws = new WebSocket(who.socketUrl(bandId), { headers: { origin, cookie: who.cookie } } as unknown as string[]);
    sockets.push(ws);
    const phone = { ws, state: null as GigState | null };
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.kind === "hello") for (const kind of ["join-gig", "gig-state"]) ws.send(js({ kind, gigId }));
      if (message.kind === "gig-state" && message.state?.gigId === gigId) phone.state = message.state;
    });
    await until(() => phone.state !== null, `${who.name} hears the session`);
    return phone;
  };
  const until = async (seen: () => boolean | Promise<boolean>, what: string, ms = 8000) => {
    for (const stop = Date.now() + ms; Date.now() < stop; await settle(50)) if (await seen()) return;
    throw new Error(`timed out waiting for ${what}`);
  };

  await check("solo-no-request: Play Solo opens song 1 with no request, also with no signal on the sheet's first open", async () => {
    await openSet("Solo");
    await settle(1000);
    for (const signal of [false, true]) {
      await offline(!signal);
      try {
        const before = (await calls()).length;
        await app.click("Live", VIEW);
        await step("choice");
        await tap("Play Solo");
        await app.until(`location.hash === ${js(`#/live/band/${bandId}/${sets.Solo}/0`)} && document.querySelector(".sheet .sheet-name")?.textContent.trim() === "Harbor Lights"`, "song 1");
        // The app asks which gigs are live every 30 s wherever it is; that timer is not this sheet's.
        const sent = (await calls()).slice(before).map((call) => call.path).filter((path) => path !== "/api/bands/gig/live");
        assert.deepEqual(sent, [], `no request ${signal ? "with" : "without"} a signal`);
        assert.equal(await site.evaluate<boolean>(`!!${SHEET}`), false, "the sheet is gone");
      } finally {
        await offline(false);
      }
      await openSet("Solo");
      await settle(1000);
    }
    assert.deepEqual(await sessionsOn("Solo"), [], "and no session");
  });

  await check("go-live-starts and only-ticked: Sam ticks Mike and leads; Dana is not on the lineup, and Mike's phone follows Sam", async () => {
    await openPicker("Duo");
    assert.equal(await app.text(".live-choice-sheet h2"), "Who's playing tonight");
    const [first, ...others] = await ticks();
    assert.deepEqual(first, { name: "Sam Rivera", on: true, locked: true }, "Sam first, ticked and locked");
    const off = (name: string) => ({ name, on: false, locked: false });
    assert.deepEqual(others.toSorted((a, b) => a.name.localeCompare(b.name)), ["Dana Drums", "Mike Keys", "Terry Bass"].map(off), "nobody else is ticked");
    await tick("Mike Keys");
    await tap("Go Live");
    await app.until(`!${SHEET}`, "the sheet to close");
    const [gig, ...more] = await sessionsOn("Duo");
    assert.deepEqual(more, [], "one session");
    await inSession(gig.gigId, ["leading"], "Sam leads");
    assert.match(await app.text(".gig-strip-words"), /You're leading/, "the strip says so");
    assert.deepEqual([gig.status, gig.leader, gig.lineup.toSorted()], ["live", samId, [samId, mike.userId].toSorted()], "live, led by Sam, with only Sam and Mike");
    const liveFor = async (who: Player) => (await did<{ gigs: { gigId: string }[] }>(who, "/api/bands/gig/live", {}, "live gigs")).gigs.map((item) => item.gigId).includes(gig.gigId);
    assert.deepEqual([await liveFor(mike), await liveFor(dana)], [true, false], "Mike is offered it and Dana is not");
    const phone = await phoneIn(mike, gig.gigId);
    assert.equal(phone.state!.leader, samId, "Mike's phone follows Sam");
    await app.click("Next");
    await until(() => phone.state!.current.at(-1)!.value === songIds[1], "Sam's Next to reach Mike's phone");
    await end(gig.gigId);
    await app.until(`${strip}?.dataset.strip === "ended"`, "the end");
  });

  await check("retry-one-session: the reply is lost once, and Try again joins the one session it made", async () => {
    await openPicker("Drop");
    await tick("Mike Keys");
    await trap("drop", "/api/bands/gig/go-live");
    const before = (await calls("/api/bands/gig/go-live")).length;
    await tap("Go Live");
    await app.until(`(${SHEET}?.querySelector("[role=alert]")?.textContent ?? "").includes(${js(NO_SIGNAL)})`, "the no-signal words");
    assert.deepEqual((await ticks()).filter((row) => row.on).map((row) => row.name), ["Sam Rivera", "Mike Keys"], "the ticks are kept");
    await tap("Try again");
    await app.until(`!${SHEET}`, "the sheet to close");
    const sent = (await calls("/api/bands/gig/go-live")).slice(before).map((call) => call.body!.gigId!);
    assert.deepEqual([sent.length, new Set(sent).size], [2, 1], "both tries carry one gig id");
    const all = await sessionsOn("Drop");
    assert.deepEqual(all.map((gig) => [gig.gigId, gig.status]), [[sent[0], "live"]], "one session, not two");
    await inSession(sent[0], ["leading"], "Sam leads it");
    await end(sent[0]);
  });

  await check("retry-changed-lineup: ticking someone else after a lost reply finds the session already made", async () => {
    await openPicker("Changed");
    await trap("drop", "/api/bands/gig/go-live");
    await tap("Go Live");
    await app.until(`!!${SHEET}?.querySelector("[role=alert]")`, "the no-signal words");
    await tick("Dana Drums");
    await tap("Go Live");
    await step("running");
    const all = await sessionsOn("Changed");
    assert.deepEqual(all.map((gig) => [gig.status, gig.lineup]), [["live", [samId]]], "one session, with the first lineup");
    await tap("Join Live");
    await inSession(all[0].gigId, ["leading"], "Sam leads it");
    await end(all[0].gigId);
  });

  await check("already-live: Join Live for a player on the lineup", async () => {
    const gigId = await goLiveAs(mike, "Joined", [mike.userId, samId]);
    await openLive("Joined");
    await tap("Go Live with Band");
    await step("running");
    assert.match(await site.evaluate<string>(`${SHEET}.textContent`), /Started by Mike Keys\./, "who started it");
    await tap("Join Live");
    await inSession(gigId, ["syncing", "synced", "waiting", "quiet", "dropped"], "Sam follows Mike");
    assert.equal((await sessionsOn("Joined")).length, 1, "no second session");
    await end(gigId);
  });

  await check("already-live: the ask for a member who is not on the lineup, and the strip offers Join gig once let in", async () => {
    const gigId = await goLiveAs(mike, "Asked", [mike.userId]);
    await openLive("Asked");
    await tap("Go Live with Band");
    await step("running");
    assert.equal(await site.evaluate<boolean>(`[...${SHEET}.querySelectorAll("button")].some((b) => b.textContent === "Join Live")`), false, "no Join Live");
    await tap("Ask to join");
    await app.until(`${SHEET}.textContent.includes("Asked.")`, "the ask sent");
    const asks = async () => ((await did<{ asks?: { userId: string }[] }>(mike, "/api/bands/gig/open", { bandId, gigId }, "Mike's gig")).asks ?? []).map((item) => item.userId);
    assert.deepEqual(await asks(), [samId], "Mike is asked");
    await key("Escape");
    await site.evaluate(`location.hash = "#/songs"`);
    await did(mike, "/api/bands/gig/admit", { bandId, gigId, userId: samId }, "Mike lets Sam in");
    await site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await app.until(`${strip}?.dataset.strip === "join" && ${strip}.textContent.includes("Asked is live")`, "Join gig on the strip");
    await end(gigId);
  });

  await check("idle-session: Start a new session is refused while one is going, and works past one left idle for 8 hours", async () => {
    const old = await goLiveAs(mike, "Idle", [mike.userId, samId]);
    await openLive("Idle");
    await tap("Go Live with Band");
    await step("running");
    await tap("Start a new session");
    await step("picking");
    await tap("Go Live");
    await step("running");
    assert.match(await alert(), /still going/, "why it was refused");
    const phone = await phoneIn(mike, old);
    const op = { kind: "goTo", key: songIds[1], opId: "op-idle", epoch: phone.state!.epoch } as Op;
    const now = Date.now() as never;
    const out = reduce(phone.state!, op, { by: mike.userId, now, lead: 0 });
    assert.ok(out.ok, "Mike's song change");
    phone.ws.send(js({ kind: "gig-op", op, state: { ...out.state, changedAt: Date.now() - 8 * HOUR - 1000 }, at: now }));
    const watcher = await phoneIn(mike, old);
    await until(() => Date.now() - watcher.state!.changedAt >= 8 * HOUR, "the idle state");
    await tap("Start a new session");
    await step("picking");
    await tap("Go Live");
    await app.until(`!${SHEET}`, "the sheet to close");
    const all = await sessionsOn("Idle");
    const fresh = all.find((gig) => gig.gigId !== old)!;
    assert.deepEqual([all.length, all.find((gig) => gig.gigId === old)!.status, fresh.status, fresh.leader], [2, "ended", "live", samId], "the idle one is over and Sam's is live");
    await inSession(fresh.gigId, ["leading"], "Sam leads the new one");
    await end(fresh.gigId);
  });

  /** Sam goes live on a setlist from the sheet, with `players` ticked, and the sheet closes. */
  const samGoesLive = async (name: string, players: string[] = []) => {
    await openPicker(name);
    for (const who of players) await tick(who);
    await tap("Go Live");
    await app.until(`!${SHEET}`, "the sheet to close");
    return (await sessionsOn(name)).at(-1)!.gigId;
  };
  /** Join Live from the sheet of a setlist that is live already. */
  const joinFromSheet = async (name: string) => {
    await openLive(name);
    await tap("Go Live with Band");
    await step("running");
    await tap("Join Live");
  };
  const statusOf = async (name: string) => (await sessionsOn(name)).map((gig) => gig.status);
  const endCalls = async () => (await calls("/api/bands/gig/end")).map((call) => call.body!.gigId!);
  const FOLLOWS = ["syncing", "synced", "waiting", "quiet", "dropped"];

  await check("second-setlist: Sam goes live on Sunday while leading Friday; Friday ends, and Mike's phone says so, not that Sam's phone isn't answering", async () => {
    // Mike signs in on a real phone of his own, which keeps every strip it shows.
    const phone = (mikeSite = await openSite(root, "check-live-choice-mike", () => apiBase));
    const his = await appPage(phone);
    await phone.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => {
        window.__strips = [];
        const note = () => { const key = ${strip}?.dataset.strip; if (key && window.__strips.at(-1) !== key) window.__strips.push(key); };
        new MutationObserver(note).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-strip"] });
      })()`,
    });
    await phone.send("Page.navigate", { url: `${origin}/#/songs` });
    await his.until(`document.readyState === "complete" && !!document.querySelector("#root")?.childElementCount`, "Mike's app", 20_000);
    const post = (path: string, body: object) =>
      phone.evaluate<Reply>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
    const { salt } = (await post("/api/auth/password/salt", { handle: mike.handle })).body as { salt: string };
    assert.equal((await post("/api/auth/password/sign-in", { handle: mike.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, "Mike signs in");
    await phone.evaluate(`(window.__old = true, localStorage.setItem("leadSheetsSignedIn", ${js(mike.userId)}), location.reload())`);
    await his.until(`!window.__old && !!document.querySelector(".shell-header")`, "Mike's app, signed in", 20_000);

    const friday = await samGoesLive("Friday", ["Mike Keys"]);
    await inSession(friday, ["leading"], "Sam leads Friday");
    await phone.evaluate(`location.hash = ${js(`#/gig/${bandId}/${friday}/0`)}`);
    await phone.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await his.until(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Join gig")`, "Join gig on Mike's phone", 15_000);
    await his.click("Join gig", strip);
    await his.until(`!!document.querySelector(".gig-question")`, "the click question on Mike's phone", 15_000);
    await his.click("Dot only", `document.querySelector(".gig-question")`);
    await his.until(`["synced", "syncing"].includes(${strip}?.dataset.strip)`, "Mike in Friday", 15_000);

    const before = (await endCalls()).length;
    const sunday = await samGoesLive("Sunday");
    await inSession(sunday, ["leading"], "Sam leads Sunday");
    assert.deepEqual([await statusOf("Friday"), await statusOf("Sunday")], [["ended"], ["live"]], "Friday is over and Sunday is on");
    const { gigs } = await did<{ gigs: { gig: Session }[] }>(terry, "/api/bands/gig/list", { bandId }, "the band's gigs");
    assert.deepEqual(gigs.map((view) => view.gig).filter((gig) => gig.status === "live").map((gig) => gig.gigId), [sunday], "the band has Sunday live and nothing else");
    assert.deepEqual((await endCalls()).slice(before), [friday], "one end, for Friday");
    await his.until(`${strip}?.dataset.strip === "ended"`, "the end on Mike's phone");
    // A phone whose leader went away says so within 12 s.
    await settle(12_000);
    const strips = await phone.evaluate<string[]>("window.__strips");
    assert.ok(!strips.includes("quiet") && !strips.includes("dropped"), `Mike never waits on a phone that left: ${js(strips)}`);
    assert.equal(strips.at(-1), "ended", "and his strip still says it ended");
    await end(sunday);
  });

  await check("player-switches: a player who joins another session leaves the first, which goes on", async () => {
    const [mikes, danas] = [await goLiveAs(mike, "Mikes", [mike.userId, samId]), await goLiveAs(dana, "Danas", [dana.userId, samId])];
    const before = (await endCalls()).length;
    await joinFromSheet("Mikes");
    await inSession(mikes, FOLLOWS, "Sam follows Mike");
    await joinFromSheet("Danas");
    await inSession(danas, FOLLOWS, "Sam follows Dana");
    assert.deepEqual([await statusOf("Mikes"), await statusOf("Danas")], [["live"], ["live"]], "both go on");
    assert.deepEqual((await endCalls()).slice(before), [], "and Sam's phone ends nothing");
    for (const gigId of [mikes, danas]) await end(gigId);
  });

  await check("same-session: the leader opening the session again ends nothing, and neither does a start whose reply is lost until Try again takes Sam in", async () => {
    const same = await samGoesLive("Same");
    await inSession(same, ["leading"], "Sam leads");
    const before = (await endCalls()).length;
    await joinFromSheet("Same");
    await inSession(same, ["leading"], "Sam still leads");
    assert.deepEqual([await statusOf("Same"), (await endCalls()).slice(before)], [["live"], []], "the session goes on");

    await openPicker("Again");
    await trap("drop", "/api/bands/gig/go-live");
    await tap("Go Live");
    await app.until(`!!${SHEET}?.querySelector("[role=alert]")`, "the no-signal words");
    assert.deepEqual([await statusOf("Same"), (await endCalls()).slice(before), await site.evaluate(`${strip}?.dataset.strip`)], [["live"], [], "leading"], "Sam still leads the first");
    await tap("Try again");
    await app.until(`!${SHEET}`, "the sheet to close");
    const again = await sessionsOn("Again");
    assert.equal(again.length, 1, "one new session");
    await inSession(again[0].gigId, ["leading"], "Sam leads the new one");
    assert.deepEqual([await statusOf("Same"), await statusOf("Again"), (await endCalls()).slice(before)], [["ended"], ["live"], [same]], "and only the first is ended, once");
    await end(again[0].gigId);
  });

  await check("end-fails: when the first session can't be ended Sam still leads it and is told; Join Live again ends it, and a lead someone else holds is just left", async () => {
    const stuck = await samGoesLive("Stuck");
    await inSession(stuck, ["leading"], "Sam leads");
    await trap("fail", "/api/bands/gig/end", 503);
    const next = await samGoesLive("Next");
    await app.until(`!!${strip}?.querySelector("[role=alert]")`, "the strip to say it didn't work");
    await settle(500);
    assert.deepEqual([await site.evaluate(`${strip}?.dataset.strip`), await statusOf("Stuck")], ["leading", ["live"]], "Sam leads the first session still");
    await joinFromSheet("Next");
    await inSession(next, ["leading"], "Sam leads the second");
    assert.deepEqual([await statusOf("Stuck"), await statusOf("Next")], [["ended"], ["live"]], "and the first is over");

    await trap("fail", "/api/bands/gig/end", 403);
    const handed = await samGoesLive("Handed");
    await inSession(handed, ["leading"], "Sam goes on into the third");
    assert.deepEqual([await statusOf("Next"), await statusOf("Handed")], [["live"], ["live"]], "a session Sam may not end goes on");
    for (const gigId of [next, handed]) await end(gigId);
  });

  await check("slow-end: Join Live tapped while the first session's end is still unanswered takes Sam in once, and the late answer moves nothing", async () => {
    const first = await samGoesLive("Slow");
    await inSession(first, ["leading"], "Sam leads");
    await trap("slow", "/api/bands/gig/end");
    const from = Date.now();
    const second = await samGoesLive("Tapped");
    const join = `[...document.querySelectorAll('.live-banner [data-live-gig="${second}"] button')].find((b) => b.textContent.trim() === "Join Live" && !b.disabled)`;
    await until(async () => {
      await site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
      return site.evaluate<boolean>(`!!${join}`);
    }, "the setlist to offer the second session, with the first ended");
    assert.deepEqual([await statusOf("Slow"), await site.evaluate(`${strip}?.dataset.strip`)], [["ended"], "ended"], "the first is over, and Sam is not taken into the second yet");
    await site.evaluate(`${join}.click()`);
    await inSession(second, ["leading"], "Sam leads the second");
    assert.ok(Date.now() - from < SLOW_MS, "before the end is answered");
    await site.evaluate(`(() => {
      window.__strips = [];
      const note = () => window.__strips.push(${strip}?.dataset.strip ?? "none");
      new MutationObserver(note).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-strip"] });
    })()`);
    await app.click("Next");
    const place = `document.querySelector(".sheet .sheet-name")?.textContent.trim() === "Salt Road"`;
    await app.until(place, "song 2");
    await settle(from + SLOW_MS + 1500 - Date.now());
    assert.deepEqual(await site.evaluate<string[]>("[...new Set(window.__strips)]"), ["leading"], "Sam leads all along");
    assert.equal(await site.evaluate<boolean>(place), true, "and stays on song 2");
    await end(second);
  });

  await check("offline: Go Live says it needs a signal, a wait can be left, and 15 s with no reply gives it back", async () => {
    await openLive("Signal");
    await offline(true);
    try {
      await tap("Go Live with Band");
      await step("unread");
      assert.ok((await alert()).startsWith(NO_SIGNAL), `it needs a signal (${await alert()})`);
      await tap("Back");
      await step("choice");
    } finally {
      await offline(false);
    }
    await trap("hang", "/api/bands/open");
    await tap("Go Live with Band");
    await step("reading");
    await tap("Back");
    await tap("Go Live with Band");
    await step("picking");
    await trap("hang", "/api/bands/gig/go-live");
    const from = Date.now();
    await tap("Go Live");
    const free = () => site.evaluate<string[]>(`[...${SHEET}.querySelectorAll("button")].filter((b) => !b.disabled).map((b) => b.getAttribute("aria-label") ?? b.textContent.trim())`);
    assert.deepEqual(await free(), ["Close", "Back"], "Close and Back work while it waits");
    await app.until(`!!${SHEET}?.querySelector("[role=alert]")`, "the wait to end", 20_000);
    const waited = Date.now() - from;
    assert.ok(waited > 14_000 && waited < 18_000, `it gave up at about 15 s (${waited} ms)`);
    assert.ok((await alert()).startsWith(NO_SIGNAL), "with the same words");
    assert.deepEqual(await free(), ["Close", "Try again", "Back"], "and is usable");
    await tap("Back");
    await tap("Play Solo");
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent.trim() === "Harbor Lights"`, "Play Solo after it");
  });

  await check("escape: Escape and a tap outside close the sheet only, and focus returns to Live, or to the row whose menu opened it", async () => {
    const focused = (what: string, node: string) => app.until(`!${SHEET} && document.activeElement === ${node}`, what);
    const LIVE = `[...${VIEW}.querySelectorAll("button")].find((b) => b.textContent.trim() === "Live")`;
    const outside = async () => {
      for (const type of ["mousePressed", "mouseReleased"]) await site.send("Input.dispatchMouseEvent", { type, x: 12, y: 12, button: "left", clickCount: 1 });
    };
    await openLive("Close");
    await key("Escape");
    await focused("Escape returns to Live", LIVE);
    await app.click("Live", VIEW);
    await step("choice");
    await tap("Go Live with Band");
    await step("picking");
    assert.equal(await site.evaluate<boolean>(`${SHEET}.contains(document.activeElement)`), true, "focus is in the sheet");
    await outside();
    await focused("a tap outside returns to Live", LIVE);

    await site.evaluate(`location.hash = "#/setlists"`);
    const row = `document.querySelector('.shared-setlist-row[data-name="Close"]')`;
    await app.until(`!!${row}`, "the row under Shared with me", 15000);
    for (const [how, close] of [["Escape", () => key("Escape")], ["a tap outside", outside]] as const) {
      await site.evaluate(`${row}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
      await app.until(`!!document.querySelector(".hold-menu")`, "the row's menu");
      await app.click("Live", `document.querySelector(".hold-menu")`);
      await step("choice");
      await close();
      await focused(`${how} returns to the row`, row);
    }
  });

  await check("screens: both steps fit phones, tablets and a laptop in light and dark, with a big band and 44 px taps", async () => {
    const names = ["Sam Rivera", "Bartholomew Featherstonehaugh-Montgomery", ...Array.from({ length: 14 }, (_, i) => `Player ${i + 1}`)];
    const members = names.map((name, i) => ({ userId: i === 0 ? samId : `u${i}`, name, role: "member", handle: `player${i}` }));
    try {
      for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1024, 768], [1280, 800]]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1280 });
        await openLive("Close");
        for (const at of ["choice", "picking"]) {
          if (at === "picking") {
            await trap("stub", "/api/bands/open", { bandId, name: "The Low Tides", role: "member", members, scrollWithLeader: true });
            await tap("Go Live with Band");
            await step("picking");
            await trap(null);
            await tick("Bartholomew");
          }
          for (const theme of ["day", "stage"]) {
            await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
            const seen = await site.evaluate<{ page: number; box: number[]; small: string[]; hidden: string[] }>(`(() => {
              const box = (el) => el.getBoundingClientRect();
              const s = box(${SHEET});
              const taps = [...${SHEET}.querySelectorAll("button, label")];
              return {
                page: document.documentElement.scrollWidth,
                box: [s.left, s.top, s.right, s.bottom],
                small: taps.filter((el) => box(el).height < 44 || box(el).width < 44).map((el) => el.textContent),
                hidden: [...${SHEET}.querySelectorAll("button")].filter((el) => box(el).top < s.top || box(el).bottom > s.bottom).map((el) => el.textContent),
              };
            })()`);
            const where = `${at} at ${width} px ${theme} (${js(seen)})`;
            assert.ok(seen.page <= width && seen.box[0] >= 0 && seen.box[1] >= 0 && seen.box[2] <= width && seen.box[3] <= height, `on screen: ${where}`);
            assert.deepEqual([seen.small, seen.hidden], [[], []], `every tap is 44 px and in view: ${where}`);
            if (shots) await app.shot(`${shots}/${at}-${width}-${theme}.png`);
          }
        }
        await key("Escape");
      }
    } finally {
      await trap(null);
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    }
  });

  await check("friend-setlist-unchanged: a friend's setlist goes straight to song 1, from its menu and its view", async () => {
    const id = await site.evaluate<number>(`(() => {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}");
      lib.setlists ??= [];
      const id = Math.max(900, ...lib.setlists.map((s) => s.id)) + 1;
      lib.setlists.push({ id, name: "Dana Picks", songIds: [1, 2], copy: { id: "copy-dana-picks-in", canSendOn: true, from: { name: "Dana" }, link: true } });
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
      return id;
    })()`);
    await site.send("Page.reload");
    await app.until(`document.readyState === "complete" && !!document.querySelector(".shell-header")`, "the app again", 15000);
    const row = `document.querySelector('.shared-setlist-row[data-name="Dana Picks"]')`;
    for (const how of ["menu", "view"]) {
      await site.evaluate(`location.hash = "#/setlists"`);
      await app.until(`!!${row}`, "Dana's setlist", 15000);
      if (how === "menu") await site.evaluate(`${row}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
      else await site.evaluate(`${row}.click()`);
      const scope = how === "menu" ? `document.querySelector(".hold-menu")` : VIEW;
      await app.until(`!!${scope}`, `Dana's ${how}`);
      await app.click("Live", scope);
      assert.equal(await site.evaluate<boolean>(`!!${SHEET}`), false, `no sheet from the ${how}`);
      await app.until(`location.hash === ${js(`#/live/${id}/0`)} && !!document.querySelector(".sheet .sheet-name")`, `song 1 from the ${how}`);
    }
  });

  await check("sheet-not-loaded: when the sheet's code can't load, Play Solo and Close still work, and the next tap loads it", async () => {
    const NOTE = `document.querySelector("[role=dialog]")`;
    const openNote = async () => {
      await app.click("Live", VIEW);
      await app.until(`${NOTE}?.querySelector("[role=alert]")?.textContent === "Go Live with Band couldn't load. Play Solo still works."`, "the couldn't-load note", 20000);
    };
    await site.send("Network.setBypassServiceWorker", { bypass: true });
    await site.send("Network.setBlockedURLs", { urls: ["*/assets/live-choice-*"] });
    try {
      await site.evaluate(`window.__beforeReload = true; location.reload()`);
      await app.until(`!window.__beforeReload && document.readyState === "complete" && !!document.querySelector(".shell-header")`, "the app with the sheet's code blocked", 20000);
      await openSet("Solo");
      await openNote();
      await app.click("Close", NOTE);
      await app.until(`!${NOTE} && !!${VIEW}`, "Close goes back to the setlist");
      await openNote();
      await key("Escape");
      await app.until(`!${NOTE} && !!${VIEW}`, "Escape goes back to the setlist");
      await openNote();
      await app.click("Play Solo", NOTE);
      await app.until(`location.hash === ${js(`#/live/band/${bandId}/${sets.Solo}/0`)} && document.querySelector(".sheet .sheet-name")?.textContent.trim() === "Harbor Lights"`, "song 1");
      await site.send("Network.setBlockedURLs", { urls: [] });
      await openLive("Solo");
      await key("Escape");
    } finally {
      await site.send("Network.setBlockedURLs", { urls: [] });
      await site.send("Network.setBypassServiceWorker", { bypass: false });
    }
  });

  await check("account-switch: the next account on this phone sees no ticks from the first", async () => {
    await openPicker("Switch");
    await tick("Mike Keys");
    await key("Escape");
    await app.openMenu();
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "account"`, "the Account sheet");
    await app.click("Sign out", `document.querySelector(".account-sheet[data-step]")`);
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the wall", 15000);
    await app.signUp("Lee Switch");
    assert.equal((await pageCall("/api/bands/join", { code })).status, 200, "Lee joins");
    await openPicker("Switch");
    assert.deepEqual((await ticks()).filter((row) => row.on || row.locked), [{ name: "Lee Switch", on: true, locked: true }], "only Lee is ticked");
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), []));
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  for (const ws of sockets) ws.close();
  await mikeSite?.close();
  await site.close();
  await worker.dispose();
}
if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
