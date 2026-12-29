/**
 * check:live-banner. While a band session is live, the band page and that setlist offer Join Live to the players on its
 * lineup, and Ask to join tonight's lineup to the band's other members, in the real App in headless Chrome against the real Worker.
 *
 * Sam holds the phone and is a plain member. Terry made the band, Mike goes live from a phone of his own, Lee signs in on
 * Sam's phone, and Robin opens a guest pass there. Every case goes live on a setlist of its own and ends what it started.
 * Sam meets the click question first in ticked-sees-join: once it is answered, the app joins Sam in on the band page and
 * on a band setlist, which has the band page around it, by itself. The cases that need Join Live to stay on screen come
 * before it, or leave the session first (`openOffer`): a session Sam left is offered and never joined without a tap.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { BAND_SECTION_NAMES, bandPageReady, bandSectionNames } from "./nav-band.ts";

/** What the routes this check calls answer with, each its own part. */
type Reply = { status: number; body: { bandId: string; code: string; songId: string; setlistId: string; gig: { gigId: string }; asks?: unknown[] } };
type Player = Awaited<ReturnType<typeof passwordPlayer>>;

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const newId = (kind: string) => `${kind}_${randomBytes(16).toString("base64url")}`;
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
/** The brief's limit for a banner to come or go: one 15 s read of the gig list, and its answer. */
const SOON = 20_000;
const ASK = "Ask to join tonight's lineup";
const ASKED = "Asked. You're in as soon as the leader or an admin lets you in.";
const NO_SIGNAL = "No signal. Joining needs a connection.";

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

await check("sessions-model: live gigs only, the caller's own first, one setlist's when asked, and none for a guest", async () => {
  const out = await build({
    stdin: { contents: `export { liveSessions } from "./src/live-banner.tsx";`, resolveDir: root, loader: "ts" },
    bundle: true, write: false, outdir: "out", format: "esm", platform: "node", jsx: "automatic", logLevel: "silent",
    banner: { js: `import { createRequire as __cr } from "node:module"; const require = __cr(${js(import.meta.url)});` },
  });
  const code = out.outputFiles.find((file) => file.path.endsWith(".js"))!.text;
  const { liveSessions } = (await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)) as typeof import("../src/live-banner.tsx");
  const view = (gigId: string, setlistId: string, status: string, lineup: string[]) => ({ gig: { gigId, setlistId, status, lineup } });
  const gigs = [view("a", "s1", "live", ["mike"]), view("b", "s2", "live", ["mike", "sam"]), view("c", "s1", "planned", ["sam"]), view("d", "s1", "ended", ["sam"])] as never;
  const read = (me: string, setlistId?: string) => liveSessions(gigs, me, setlistId).map((item) => [item.gig.gigId, item.playing]);
  assert.deepEqual(read("sam"), [["b", true], ["a", false]]);
  assert.deepEqual(read("sam", "s1"), [["a", false]]);
  assert.deepEqual(read("guest_abc"), []);
  assert.deepEqual(liveSessions(null, "sam"), []);
});

let apiBase = "";
const site = await openSite(root, "check-live-banner", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  // Every /api/ call the page makes, every banner it draws, and one trap: a path that answers `status` until the trap is lifted.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const real = window.fetch.bind(window);
      window.__calls = [];
      window.__trap = null;
      window.__drawn = 0;
      new MutationObserver((all) => {
        for (const { addedNodes } of all) for (const node of addedNodes) if (node.nodeType === 1 && (node.matches(".live-banner") || node.querySelector(".live-banner"))) window.__drawn += 1;
      }).observe(document, { childList: true, subtree: true });
      window.fetch = async (input, init) => {
        const path = new URL(typeof input === "string" ? input : input.url ?? input, location.href).pathname;
        if (path.startsWith("/api/")) window.__calls.push(path);
        if (window.__trap?.path !== path) return real(input, init);
        return new Response(JSON.stringify({ error: window.__trap.reason }), { status: window.__trap.status, headers: { "content-type": "application/json" } });
      };
    })()`,
  });
  const offline = (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const trap = (path: string, status: number, reason: string) => site.evaluate(`void (window.__trap = ${js({ path, status, reason })})`);
  const untrap = () => site.evaluate("void (window.__trap = null)");
  const listReads = () => site.evaluate<number>(`window.__calls.filter((path) => path === "/api/bands/gig/list").length`);

  const [terry, mike] = [await passwordPlayer(base, origin, "Terry Bass", "terrybass"), await passwordPlayer(base, origin, "Mike Keys", "mikekeys")];
  const did = async (who: Player, path: string, body: object, what: string) => {
    const reply = (await who.call(path, body)) as Reply;
    assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
    return reply.body;
  };
  const bandId: string = (await did(terry, "/api/bands/create", { name: "The Low Tides" }, "Terry makes the band")).bandId;
  const code: string = (await did(terry, "/api/codes", { kind: "band", bandId }, "an invite")).code;
  await did(mike, "/api/bands/join", { code }, "Mike joins");
  const song = { title: "Harbor Lights", artist: "The Low Tides", key: "G", tempo: 100, chordpro: "{title: Harbor Lights}\n[G]Down to the [C]water" };
  const songId = (await did(terry, "/api/bands/library/share-song", { bandId, song, choice: "public", localId: null }, "Terry shares a song")).songId;
  const sets: Record<string, string> = {};
  for (const name of ["Quiet", "Reads", "Asked", "Late", "Signal", "Wide", "Wider", "Refused", "Friday", "Switch", "Guest", "Nearly", "Forgotten", "Forgotten too", "Stale offer"]) {
    sets[name] = (await did(terry, "/api/bands/library/share-setlist", { bandId, name, songIds: [songId], tags: [], choice: "public", localId: null }, `Terry shares ${name}`)).setlistId;
  }
  /** Mike goes live on a setlist from his own phone. */
  const goLive = async (name: string, lineup: string[] = []): Promise<string> =>
    (await did(mike, "/api/bands/gig/go-live", { bandId, gigId: newId("gig"), setlistId: sets[name], date: today(), lineup: [mike.userId, ...lineup] }, `Mike goes live on ${name}`)).gig.gigId;
  const end = (gigId: string) => did(terry, "/api/bands/gig/end", { bandId, gigId }, "Terry ends it");

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall", 20000);
  await app.signUp("Sam Rivera");
  await app.library();
  const pageCall = (path: string, body: object) =>
    site.evaluate<Reply>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
  const samId = (await site.evaluate<{ account: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`)).account.userId;
  assert.equal((await pageCall("/api/bands/join", { code })).status, 200, "Sam joins");

  const BANNER = `document.querySelector(".live-banner")`;
  const STRIP = `document.querySelector(".gig-strip")`;
  const row = (gigId: string) => `document.querySelector(${js(`.live-banner [data-live-gig="${gigId}"]`)})`;
  const button = (words: string, scope = BANNER) => `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(words)})`;
  const offers = (gigId: string, words: string) => `!!(${button(words, row(gigId))}) && !(${button(words, row(gigId))}).disabled`;
  /** The app coming back into view, which reads the gig list now. Only where a case is not about the 15 s read itself. */
  const lookAgain = () => site.evaluate(`void document.dispatchEvent(new Event("visibilitychange"))`);
  const bannerWords = () => site.evaluate<string>(`${BANNER}?.textContent ?? ""`);
  const openBand = async () => {
    await site.evaluate(`location.hash = "#/songs"`);
    await app.until(`!document.querySelector(".band-page")`, "the band page gone");
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}`)}`);
    await app.until(`${bandPageReady(bandId)} && !!document.querySelector(".band-page .band-setlist-row")`, "the band page", 15000);
  };
  /** The setlist from the band page's own list, or from Shared with me, whose row goes to the same address. */
  const openSet = async (name: string, from: "band" | "shared") => {
    if (from === "band") await openBand();
    else {
      await site.evaluate(`location.hash = "#/songs"`);
      await app.until(`!!document.querySelector(".song-list")`, "My Songs");
      await site.evaluate(`location.hash = "#/setlists"`);
    }
    const setRow = `document.querySelector(${js(`${from === "band" ? ".band-page .band-setlist-row" : ".shared-setlist-row"}[data-name="${name}"]`)})`;
    await app.until(`!!${setRow}`, `the ${name} row`, 15000);
    await site.evaluate(`${setRow}.click()`);
    await app.until(`location.hash === ${js(`#/band/${bandId}?s=setlists&set=${sets[name]}`)} && !!document.querySelector(".band-setlist-view .band-setlist-songs")`, `the ${name} setlist`, 15000);
  };
  /** The setlist with Join Live on it. Sam, taken in there without a tap once the click question is answered, leaves first. */
  const openOffer = async (name: string, gigId: string) => {
    await openSet(name, "shared");
    if (await site.evaluate<boolean>(`Object.values(JSON.parse(localStorage.getItem("leadSheetsPersonal") ?? "{}")).some((own) => own.clickAsked)`)) {
      await app.until(`["waiting", "syncing", "synced", "quiet", "dropped"].includes(${STRIP}?.dataset.strip)`, "Sam taken in", SOON);
      assert.equal(await site.evaluate<boolean>(`!!${BANNER}`), false, "no banner while in the session");
      await site.evaluate(`location.hash = ${js(`#/gig/${bandId}/${gigId}/0`)}`);
      const EXIT = `document.querySelector('[data-stage="exit"]')`;
      const LEAVE = `document.querySelector('[data-live-exit] [data-exit="go"]:not([disabled])')`;
      await app.until(`${EXIT}?.textContent.trim() === "Leave"`, "Leave on the session's top bar", 15000);
      await site.evaluate(`${EXIT}.click()`);
      await app.until(`!!${LEAVE}`, "Leave's question");
      await site.evaluate(`${LEAVE}.click()`);
      await app.until(`!${EXIT} && !location.hash.startsWith("#/gig/")`, "Sam out of the session", 15000);
      await openSet(name, "shared");
    }
    await app.until(offers(gigId, "Join Live"), "Join Live", SOON);
  };
  const reload = async () => {
    await site.evaluate("window.__before = true; location.reload()");
    await app.until(`!window.__before && document.readyState === "complete" && !!document.querySelector(".shell-header")`, "the app again", 20000);
  };

  await check("no-gigs-in-menu: the band menu lists Setlists, Chat and Members, and a live session adds nothing to it", async () => {
    const gigId = await goLive("Quiet", [samId]);
    await openBand();
    await app.until(offers(gigId, "Join Live"), "the banner", SOON);
    assert.deepEqual(await bandSectionNames(site), [...BAND_SECTION_NAMES]);
    const PANEL = `document.querySelector(".nav-menu-panel")`;
    const toggle = (href: string) => `${PANEL}?.querySelector(${js(href)})?.parentElement?.querySelector("button[aria-expanded]")`;
    await site.evaluate(`document.querySelector(".shell-header .nav-menu-btn").click()`);
    for (const at of ["[data-nav=bands]", `a[href="#/band/${bandId}?s=setlists"]`]) {
      await app.until(`!!${toggle(at)}`, `the menu's ${at}`);
      await site.evaluate(`(() => { const t = ${toggle(at)}; if (t.getAttribute("aria-expanded") !== "true") t.click(); })()`);
    }
    const PARTS = `(() => { const id = ${toggle(`a[href="#/band/${bandId}?s=setlists"]`)}?.getAttribute("aria-controls"); return [...(document.getElementById(id)?.querySelectorAll("a[href]") ?? [])].map((a) => a.textContent.trim()); })()`;
    await app.until(`${PARTS}.length > 0`, "the band's menu rows");
    assert.deepEqual(await site.evaluate<string[]>(PARTS), ["Setlists", "Chat", "Members"]);
    await site.evaluate(`document.querySelector(".shell-header .nav-menu-btn").click()`);
    await end(gigId);
  });

  await check("four-reads: the band page reads the gig list every 15 s, 4 times a minute, also with a setlist open and a session live", async () => {
    const gigId = await goLive("Reads", [samId]);
    await openSet("Reads", "band");
    await app.until(offers(gigId, "Join Live"), "the banner over the open setlist", SOON);
    assert.equal(await site.evaluate<number>(`document.querySelectorAll(".live-banner").length`), 1, "one banner, not one more in the setlist");
    const from = await listReads();
    await app.until(`window.__calls.filter((path) => path === "/api/bands/gig/list").length > ${from}`, "a read", SOON);
    const start = await listReads();
    // Two reads in the half minute after one. A second poll anywhere on the page makes it four.
    await settle(31_000);
    assert.equal((await listReads()) - start, 2);
    await end(gigId);
  });

  let asked = "";
  await check("unticked-sees-ask: an unticked member asks and reads that it is waiting, also after a reload and on the setlist", async () => {
    await openBand();
    asked = await goLive("Asked");
    await lookAgain();
    await app.until(offers(asked, ASK), "the ask on the band page", SOON);
    assert.equal(await site.evaluate<boolean>(`!!${button("Join Live")}`), false, "no Join Live for a member who isn't on the lineup");
    await trap("/api/bands/gig/ask", 500, "server-error");
    await app.click(ASK, BANNER);
    await app.until(`!!${BANNER}?.querySelector(".live-banner-error") && ${offers(asked, ASK)}`, "an ask that failed says so and can be sent again");
    await untrap();
    await app.click(ASK, BANNER);
    await app.until(`${row(asked)}?.textContent.includes(${js(ASKED)})`, "the ask waiting");
    assert.equal(await site.evaluate<boolean>(`!!${button(ASK)}`), false, "nothing left to tap");
    await reload();
    await app.until(`${row(asked)}?.textContent.includes(${js(ASKED)})`, "still waiting after a reload", SOON);
    await openSet("Asked", "shared");
    await app.until(`${row(asked)}?.textContent.includes(${js(ASKED)})`, "waiting on the setlist too", SOON);
  });

  await check("ask-then-admitted: once let in, the banner offers Join Live with no reload", async () => {
    asked ||= await goLive("Asked");
    await openBand();
    await app.until(`!!${row(asked)}`, "the session", SOON);
    // An ask already waiting is read back a moment after the row shows, and takes the button away.
    if (await site.evaluate<boolean>(offers(asked, ASK))) await site.evaluate(`${button(ASK)}?.click()`);
    await app.until(`${row(asked)}?.textContent.includes(${js(ASKED)})`, "the ask waiting");
    await site.evaluate("window.__same = true");
    await did(mike, "/api/bands/gig/admit", { bandId, gigId: asked, userId: samId }, "Mike lets Sam in");
    await app.until(offers(asked, "Join Live"), "Join Live", SOON);
    assert.equal(await site.evaluate<boolean>("window.__same === true"), true, "the same page, never reloaded");
    await end(asked);
    await lookAgain();
    await app.until(`!${BANNER}`, "the banner gone after End, for a member who never joined", SOON);
  });

  await check("ask-too-late: an ask into a session that just ended clears the banner at once", async () => {
    const gigId = await goLive("Late");
    await openBand();
    await app.until(offers(gigId, ASK), "the ask", SOON);
    await end(gigId);
    await site.evaluate(`${button(ASK)}?.click()`);
    await app.until(`!${BANNER}`, "no banner", 4000);
  });

  await check("offline: with no signal the banner says so, takes no tap but Try again, and comes back with the signal", async () => {
    const gigId = await goLive("Signal", [samId]);
    await openBand();
    await app.until(offers(gigId, "Join Live"), "the banner", SOON);
    try {
      await offline(true);
      await app.until(`${BANNER}?.textContent.includes(${js(NO_SIGNAL)}) && ${button("Join Live")}?.disabled === true`, "the no-signal words");
      await app.click("Try again", BANNER);
      await app.until(`!!${button("Try again")} && !${button("Try again")}.disabled`, "Try again back after a failed try");
      assert.ok((await bannerWords()).includes(NO_SIGNAL));
    } finally {
      await offline(false);
    }
    await lookAgain();
    await app.until(offers(gigId, "Join Live"), "Join Live once the signal is back", SOON);
    // A phone with bars and a server it can't reach: only a try can tell.
    await openSet("Signal", "shared");
    await app.until(offers(gigId, "Join Live"), "the setlist's banner", SOON);
    try {
      await offline(true);
      await app.until(`!!${button("Try again")}`, "Try again on the setlist");
      await trap("/api/bands/gig/list", 503, "server-error");
      await site.evaluate(`${button("Try again")}.click()`);
      await settle(300);
    } finally {
      await offline(false);
    }
    await settle(300);
    assert.ok((await bannerWords()).includes(NO_SIGNAL), "bars alone don't clear a try the server never answered");
    await untrap();
    await app.click("Try again", BANNER);
    await app.until(`${offers(gigId, "Join Live")} && !(${BANNER}.textContent.includes(${js(NO_SIGNAL)}))`, "Try again brings Join Live back", 4000);
    await end(gigId);
  });

  await check("screens: a session to join and one to ask into fit every screen, in both themes, with full-size buttons", async () => {
    const gigs = [await goLive("Wide", [samId]), await goLive("Wider")];
    await openBand();
    await app.until(`${offers(gigs[0], "Join Live")} && ${offers(gigs[1], ASK)}`, "both rows", SOON);
    try {
      for (const width of [360, 390, 768, 1024, 1280]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 800, deviceScaleFactor: 1, mobile: width < 1100 });
        for (const theme of ["day", "stage"]) {
          await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await settle(400);
          const seen = await site.evaluate<{ wide: number; small: number[]; inside: boolean }>(`(() => {
            const box = ${BANNER}.getBoundingClientRect();
            const buttons = [...${BANNER}.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
            return { wide: document.documentElement.scrollWidth - innerWidth, small: buttons.map((b) => Math.round(Math.min(b.height, b.width))).filter((n) => n < 44), inside: buttons.length === 2 && buttons.every((b) => b.left >= box.left && b.right <= box.right) && box.left >= 0 && box.right <= innerWidth };
          })()`);
          assert.deepEqual(seen, { wide: 0, small: [], inside: true }, `${width} px ${theme}`);
          if (shots) await app.shot(`${shots}/banner-${width}-${theme}.png`);
        }
      }
    } finally {
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    }
    for (const gigId of gigs) await end(gigId);
  });

  await check("setlist-refused: a setlist's banner goes when the server refuses its band's gigs", async () => {
    const gigId = await goLive("Refused", [samId]);
    await openSet("Refused", "shared");
    await app.until(offers(gigId, "Join Live"), "the banner", SOON);
    await trap("/api/bands/gig/list", 403, "not-a-member");
    await lookAgain();
    await app.until(`!${BANNER}`, "no banner once refused", SOON);
    await untrap();
    await end(gigId);
  });

  let friday = "";
  await check("ticked-sees-join: within 20 s of Go Live a ticked member sees Join Live on the band page and the setlist, and joins", async () => {
    await openBand();
    friday = await goLive("Friday", [samId]);
    await app.until(offers(friday, "Join Live"), "Join Live on the band page", SOON);
    assert.ok((await bannerWords()).includes("Friday is live"), await bannerWords());
    await openSet("Quiet", "shared");
    await settle(1500);
    assert.equal(await site.evaluate<boolean>(`!!${BANNER}`), false, "another setlist says nothing");
    await openSet("Friday", "shared");
    await app.until(offers(friday, "Join Live"), "Join Live on the setlist", SOON);
    await app.click("Join Live", BANNER);
    await app.until(`!!document.querySelector(".gig-question")`, "the click question", 15000);
    await app.click("Dot only", `document.querySelector(".gig-question")`);
    await app.until(`location.hash.startsWith(${js(`#/gig/${bandId}/${friday}`)}) && ["waiting", "syncing", "synced"].includes(${STRIP}?.dataset.strip)`, "the session", 15000);
  });

  await check("ended-clears: a joined player sees no banner, and none comes back when the session ends", async () => {
    assert.ok(friday, "ticked-sees-join comes first");
    const from = await listReads();
    await openBand();
    await app.until(`window.__calls.filter((path) => path === "/api/bands/gig/list").length > ${from}`, "the page's gigs");
    await settle(1500);
    assert.equal(await site.evaluate<boolean>(`!!${BANNER}`), false, `no banner while joined: ${await bannerWords()}`);
    const drawn = await site.evaluate<number>("window.__drawn");
    await end(friday);
    await app.until(`${STRIP}?.dataset.strip === "ended"`, "the strip says it ended", SOON);
    await settle(1000);
    await app.click("✕", STRIP);
    await settle(SOON - 1000);
    assert.equal(await site.evaluate<number>("window.__drawn"), drawn, "no banner for the ended session, not even for a moment");
  });

  /**
   * Mike's phone in the session, whose last change was `hours` ago, as the room holds it. The socket stays closed after,
   * so nobody leads on the air.
   */
  const leftIdle = async (gigId: string, hours: number) => {
    const ws = new WebSocket(mike.socketUrl(bandId), { headers: { origin, cookie: mike.cookie } } as unknown as string[]);
    const at = Date.now() - hours * 3_600_000;
    try {
      await new Promise<void>((done, fail) => {
        const timer = setTimeout(() => fail(new Error(`the room never held ${gigId} as idle`)), 8000);
        let sent = false;
        ws.addEventListener("message", (event) => {
          const message = JSON.parse(String(event.data));
          if (message.kind === "gig-refused") fail(new Error(`Mike's change is refused: ${message.refused}`));
          if (message.kind === "hello") for (const kind of ["join-gig", "gig-state"]) ws.send(js({ kind, gigId }));
          if (message.kind !== "gig-state" || message.state?.gigId !== gigId) return;
          if (message.state.changedAt === at) return void (clearTimeout(timer), done());
          if (sent) return;
          sent = true;
          const op = { kind: "stop", opId: `op-${gigId}`, epoch: message.state.epoch };
          ws.send(js({ kind: "gig-op", op, state: { ...message.state, rev: message.state.rev + 1, recentOps: [op.opId], changedAt: at }, at: Date.now() }));
          ws.send(js({ kind: "gig-state", gigId }));
        });
      });
    } finally {
      ws.close();
    }
  };
  const statusOf = async (gigId: string) => {
    const list = (await did(terry, "/api/bands/gig/list", { bandId }, "the band's gigs")) as unknown as Record<"gigs" | "past", { gig: { gigId: string; status: string } }[]>;
    return [...list.gigs, ...list.past].find((view) => view.gig.gigId === gigId)?.gig.status;
  };

  await check("nearly-idle: a session idle for just under 8 hours is still offered, and Join Live opens it", async () => {
    const [playing, waiting] = [await goLive("Nearly", [samId]), await goLive("Wider")];
    await openOffer("Nearly", playing);
    for (const gigId of [playing, waiting]) await leftIdle(gigId, 7.9);
    const from = await listReads();
    await openSet("Wider", "shared");
    await app.until(offers(waiting, ASK), "the ask", SOON);
    await openSet("Nearly", "shared");
    await app.until(`window.__calls.filter((path) => path === "/api/bands/gig/list").length > ${from} && ${offers(playing, "Join Live")}`, "Join Live", SOON);
    await app.click("Join Live", BANNER);
    await app.until(`!!document.querySelector(".gig-question") || location.hash.startsWith("#/gig/")`, "the way in", 15000);
    if (await site.evaluate<boolean>(`!!document.querySelector(".gig-question")`)) await app.click("Dot only", `document.querySelector(".gig-question")`);
    await app.until(`location.hash.startsWith(${js(`#/gig/${bandId}/${playing}`)}) && ["waiting", "syncing", "synced", "quiet", "dropped"].includes(${STRIP}?.dataset.strip)`, "the session", 15000);
    assert.equal(await statusOf(playing), "live");
    for (const gigId of [playing, waiting]) await end(gigId);
    await app.until(`${STRIP}?.dataset.strip === "ended"`, "the end", SOON);
    await app.click("✕", STRIP);
  });

  await check("idle-not-offered: a session nobody touched for 9 hours is ended: no Join Live, no ask, and an ask sent anyway is refused", async () => {
    await site.evaluate(`location.hash = "#/songs"`);
    const [playing, waiting] = [await goLive("Forgotten", [samId]), await goLive("Forgotten too")];
    for (const gigId of [playing, waiting]) await leftIdle(gigId, 9);
    const drawn = await site.evaluate<number>("window.__drawn");
    const from = await listReads();
    await openBand();
    await app.until(`window.__calls.filter((path) => path === "/api/bands/gig/list").length > ${from}`, "the page's gigs");
    await settle(2000);
    assert.equal(await site.evaluate<number>("window.__drawn"), drawn, `no banner is drawn: ${await bannerWords()}`);
    assert.ok(!["getting", "waiting", "syncing", "synced", "quiet", "dropped"].includes(await site.evaluate<string>(`${STRIP}?.dataset.strip ?? ""`)), "and the phone is not taken in");
    assert.deepEqual([await statusOf(playing), await statusOf(waiting)], ["ended", "ended"]);
    const asked = await pageCall("/api/bands/gig/ask", { bandId, gigId: waiting });
    assert.deepEqual([asked.status, asked.body], [409, { error: "gig-ended" }]);
    if (shots) await app.shot(`${shots}/idle-not-offered.png`);
  });

  await check("idle-while-shown: Join Live on an offer read just before the session went idle says it ended, and opens no dead session", async () => {
    const gigId = await goLive("Stale offer", [samId]);
    await openOffer("Stale offer", gigId);
    await site.evaluate(`(() => {
      window.__strips = [];
      const note = () => { const key = ${STRIP}?.dataset.strip; if (key && window.__strips.at(-1) !== key) window.__strips.push(key); };
      new MutationObserver(note).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-strip"] });
    })()`);
    await leftIdle(gigId, 9);
    await app.click("Join Live", BANNER);
    await app.until(`${STRIP}?.dataset.strip === "ended"`, "the strip says it ended", SOON);
    await settle(1500);
    const strips = await site.evaluate<string[]>("window.__strips");
    assert.ok(!strips.some((key) => ["synced", "quiet", "dropped"].includes(key)), `never a leader who isn't there: ${js(strips)}`);
    await app.click("✕", STRIP);
  });

  await check("account-switch: the next account on this phone sees its own state, not the last one's ask or place", async () => {
    const waiting = await goLive("Switch");
    const playing = await goLive("Wide", [samId]);
    await did(mike, "/api/bands/gig/open", { bandId, gigId: waiting }, "Mike sees it");
    assert.equal((await pageCall("/api/bands/gig/ask", { bandId, gigId: waiting })).status, 200, "Sam asks");
    await site.evaluate(`location.hash = "#/songs"`);
    await app.openMenu();
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "account"`, "the Account sheet");
    await app.click("Sign out", `document.querySelector(".account-sheet[data-step]")`);
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the wall", 15000);
    assert.equal(await site.evaluate<boolean>(`!!${BANNER}`), false, "a signed-out phone shows no banner");
    await app.signUp("Lee Switch");
    assert.equal((await pageCall("/api/bands/join", { code })).status, 200, "Lee joins the band");
    await openBand();
    await app.until(`${offers(waiting, ASK)} && ${offers(playing, ASK)}`, "Lee's own ask on both", SOON);
    await settle(1000);
    assert.ok(!(await bannerWords()).includes(ASKED), "Sam's ask is not Lee's");
    assert.equal(await site.evaluate<boolean>(`!!${button("Join Live")}`), false, "Sam's place is not Lee's");
    for (const gigId of [waiting, playing]) await end(gigId);
  });

  await check("guest-sees-nothing: a signed-out visitor and a guest see no banner, and their forced asks are refused", async () => {
    const gigId = await goLive("Guest");
    const pass: string = (await did(terry, "/api/bands/guests/create", { bandId, gigId, passId: newId("pass"), name: "Robin", canSeeChat: false, canSeeSetlists: true }, "a guest pass")).code;
    const nothingOnBand = async (who: string) => {
      await site.evaluate(`location.hash = ${js(`#/band/${bandId}`)}`);
      await settle(4000);
      assert.equal(await site.evaluate<number>("window.__drawn"), 0, `${who} is drawn no banner`);
      const refused = await pageCall("/api/bands/gig/ask", { bandId, gigId });
      assert.ok([401, 403].includes(refused.status), `${who}'s ask is refused (${refused.status} ${js(refused.body)})`);
      assert.ok(!js(refused.body).includes("Guest"), "and the refusal names no session");
    };
    const fresh = async (url: string) => {
      await site.send("Page.navigate", { url: "about:blank" });
      await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
      await site.send("Network.clearBrowserCookies");
      await site.send("Page.navigate", { url });
    };
    await fresh(`${origin}/#/band/${bandId}`);
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall", 20000);
    await nothingOnBand("a signed-out visitor");
    await fresh(`${origin}/c/${pass}`);
    await app.until(`!!document.querySelector(".guest-pass-sheet") && !!(${button("Join as a guest", "document")})`, "the pass", 20000);
    await app.click("Join as a guest");
    await app.until(`location.hash.startsWith(${js(`#/gig/${bandId}/${gigId}`)})`, "the guest's gig", 15000);
    await nothingOnBand("a guest");
    const asks = (await did(terry, "/api/bands/gig/open", { bandId, gigId }, "Terry looks")).asks ?? [];
    assert.deepEqual(asks, [], "nobody waits on the session");
    await end(gigId);
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), []));
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await site.close();
  await worker.dispose();
}
if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
