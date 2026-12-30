/**
 * check:message-alerts. A new message shows on the player's initial soon after it arrives, and Settings lists it as a link
 * that opens its thread at that message. Real phones, each its own headless Chrome, through the real Worker.
 *
 * Mo's phone is the one under test. Ada writes to Mo alone, and Leopoldine writes to their band. Every case starts with
 * nothing unread, so `ONLY=a,h` runs any of them alone. With no ONLY they run in LANES side by side, each lane with a
 * Worker and phones of its own, because a, b and cost wait for the real one-minute refresh. `SHOTS=<folder>` keeps the
 * screenshots of the screens case.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

type Json = Record<string, any>;
type Reply = { status: number; body: Json };
type Row = { text: string; href: string; width: number; height: number };

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const MINUTE_MS = 60_000;
/** One refresh is due within a minute, and its answer a few seconds later. */
const REFRESHED_MS = MINUTE_MS + 5_000;
const WIDTHS = [360, 390, 768, 1024, 1280];
const BAND = "The Late Shift and Friends Orchestra";
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newId = (kind: string) => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const now = new Date();
const TODAY = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

const LANES = ["a", "b", "cost", "c,d,e,f,g", "h,i,j,still", "ten,screens"];
if (!process.env.ONLY) {
  const lane = (cases: string) =>
    new Promise<number>((done) => {
      let out = "";
      const run = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], { env: { ...process.env, ONLY: cases }, stdio: ["ignore", "pipe", "pipe"] });
      for (const stream of [run.stdout, run.stderr]) stream.setEncoding("utf8").on("data", (text: string) => (out += text));
      run.on("close", (code) => {
        console.log(`lane ${cases}: exit ${code}\n${out.trimEnd()}`);
        done(code ?? 1);
      });
    });
  const codes = await Promise.all(LANES.map(lane));
  process.exit(codes.some((code) => code !== 0) ? 1 : 0);
}

const only = process.env.ONLY.split(",");
let failed = 0;
let cleanUp: () => Promise<void> = async () => {};
async function check(name: string, run: () => Promise<string | void>) {
  if (name.includes(":") && !only.includes(name.split(":")[0])) return;
  const from = Date.now();
  try {
    const note = await run();
    console.log(`ok   ${name}${note ? ` (${note})` : ""} [${((Date.now() - from) / 1000).toFixed(1)} s]`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await cleanUp();
  }
}

/** Polls `probe` until it is true, for at most `ms`, and says so. */
async function within(ms: number, probe: () => Promise<boolean>): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) if (await probe().catch(() => false)) return true;
  return false;
}
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
  return reply.body;
};

// ---- the Worker and its players -------------------------------------------------------------------------------

let apiBase = "";
const open = (who: string) => openSite(root, `check-message-alerts-${who}`, () => apiBase, ["--autoplay-policy=no-user-gesture-required"]);
const sites: Site[] = [await open("mo")];
const origin = sites[0].origin.replace("127.0.0.1", "localhost");
// Accounts are not required here, so a signed-out visitor reaches the app and its Guest door.
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "" });
apiBase = base;

async function player(name: string, handle: string) {
  const made = await passwordPlayer(base, origin, name, handle);
  const call = made.call.bind(made);
  return Object.assign(made, {
    post: async (path: string, body: object) => ok((await call(path, body, { "X-Song-Shape": "chordpro" })) as Reply, `${name}: ${path}`),
    inbox: async () => ok((await call("/api/chat")) as Reply, `${name}: the inbox`).chats as Json[],
  });
}
type Player = Awaited<ReturnType<typeof player>>;

// ---- a phone --------------------------------------------------------------------------------------------------

/** Runs before the app on every load. `__inbox` is when this phone asked for its inbox, and `__slowOpen` holds each thread's messages back that many ms. */
const HOOKS = `(() => {
  window.__inbox = [];
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const { pathname } = new URL(String(input?.url ?? input), location.href);
    if (pathname === "/api/chat") window.__inbox.push(performance.now());
    if (pathname === "/api/chat/open" && window.__slowOpen) return new Promise((done) => setTimeout(done, window.__slowOpen)).then(() => real(input, init));
    return real(input, init);
  };
})();`;

const DOOR = `document.querySelector(".shell-header [aria-label=Settings]")`;
const BADGE = `document.querySelector(".settings-door .chat-badge")`;
const PANEL = `document.querySelector(".settings-panel")`;
const PILL = `document.querySelector(".shell-header .live-pill")`;
const GROUP = `[...document.querySelectorAll(".settings-group")].find((g) => g.querySelector("h2")?.textContent.trim() === "New messages")`;
const STRIP = `(document.querySelector(".gig-strip")?.dataset.strip ?? "")`;
const ANSWER = `[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent.trim() === "Click out loud")`;
/** The newest line with these words, since earlier cases leave the same ones in the thread. */
const lineOf = (words: string) => `[...document.querySelectorAll(".room .chat-line")].findLast((line) => line.querySelector(".chat-bubble")?.textContent === ${js(words)})`;
/** Wholly inside the thread's own scrolling box. */
const inView = (words: string) => `((line) => { if (!line) return false; const a = line.getBoundingClientRect(), b = line.closest(".chat-messages").getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; })(${lineOf(words)})`;

async function phoneOn(site: Site, name: string) {
  await appPage(site);
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOKS });
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const until = async (expression: string, what: string, ms = 10_000) => assert.ok(await within(ms, () => has(expression)), `${name}'s phone: ${what} (waited ${ms / 1000} s, at ${await evaluate("location.hash")})`);
  const phone = {
    site, evaluate, has, until,
    load: async (url: string) => {
      await site.send("Page.navigate", { url });
      await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app opens", 20_000);
    },
    /** A real touch in the middle of the control, so one that is covered or off the screen takes no tap. */
    tap: async (target: string, what: string) => {
      await until(`((el) => !!el && el.getClientRects().length > 0)(${target})`, `${what} is on screen`);
      const at = await evaluate<{ x: number; y: number }>(`(() => { const el = ${target}; el.scrollIntoView({ block: "nearest" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
      await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    },
    go: async (hash: string) => {
      await evaluate(`location.hash = ${js(hash)}`);
      await until(`location.hash === ${js(hash)}`, `goes to ${hash}`);
    },
    size: (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: px < 700 ? 780 : px === 768 ? 1024 : 800, deviceScaleFactor: 1, mobile: px < 1100 }),
    badge: () => evaluate<number>(`Number(${BADGE}?.dataset.count ?? 0)`),
    /** The count on the initial, once it is `count`. */
    counts: async (count: number, when: string, ms = 5_000) => {
      const right = await within(ms, async () => (await phone.badge()) === count);
      assert.ok(right, `the initial shows ${await phone.badge()} new, not ${count}, ${when} (waited ${ms / 1000} s)`);
    },
    /** A screen change, which has always asked for the inbox at once. */
    turn: async (hash = "#/songs") => {
      await phone.go("#/setlists");
      await pause(150);
      await phone.go(hash);
    },
    openPanel: async () => {
      await phone.tap(DOOR, "the initial");
      await until(PANEL, "Settings opens");
      await pause(300);
    },
    closePanel: async () => {
      if (!(await has(PANEL))) return;
      await evaluate(`${PANEL}.querySelector("[aria-label=Close]").click()`);
      await until(`!${PANEL}`, "Settings closes");
    },
    groups: () => evaluate<string[]>(`[...document.querySelectorAll(".settings-group > h2")].map((h) => h.textContent.trim())`),
    rows: () => evaluate<Row[]>(`[...(${GROUP}?.querySelectorAll("a[href]") ?? [])].map((a) => { const r = a.getBoundingClientRect(); return { text: a.innerText.replace(/\\s+/g, " ").trim(), href: a.getAttribute("href"), width: r.width, height: r.height }; })`),
    /** The rows once there are `count` of them, with New messages the first group. */
    lists: async (count: number) => {
      const groups = await phone.groups();
      assert.equal(groups[0], "New messages", `Settings opens with the group ${js(groups[0])} first, not "New messages"`);
      const right = await within(5_000, async () => (await phone.rows()).length === count);
      const rows = await phone.rows();
      assert.ok(right, `New messages has ${rows.length} rows, not ${count}: ${js(rows.map((row) => row.text))}`);
      return rows;
    },
    row: (words: string) => `[...(${GROUP}?.querySelectorAll("a[href]") ?? [])].find((a) => a.textContent.includes(${js(words)}))`,
    offline: (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    visible: (on: boolean) => evaluate(`(Object.defineProperty(document, "visibilityState", { configurable: true, get: () => ${js(on ? "visible" : "hidden")} }), document.dispatchEvent(new Event("visibilitychange")))`),
    asks: () => evaluate<number[]>("window.__inbox"),
    signIn: async (who: Player) => {
      await phone.load(`${origin}/#/songs`);
      const post = (path: string, body: object) =>
        evaluate<{ status: number; body: Json }>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
      const { salt } = (await post("/api/auth/password/salt", { handle: who.handle })).body;
      assert.equal((await post("/api/auth/password/sign-in", { handle: who.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, `${who.name} signs in`);
      await evaluate(`(window.__old = true, localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)}), location.reload())`);
      await until(`!window.__old && document.querySelector(".settings-door.is-signed-in")`, "the app, signed in", 20_000);
    },
    /** Into the session this phone leads, answering the click question the first time. */
    onStage: async (gig: { bandId: string; gigId: string }) => {
      await phone.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
      let looked = 0;
      const joined = await within(25_000, async () => {
        if (Date.now() - looked > 2_000) {
          looked = Date.now();
          await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
        }
        await evaluate(`(${ANSWER} ?? (${STRIP} === "join" ? document.querySelector('.gig-strip button:not([aria-label="Close"])') : null))?.click()`);
        return has(`["leading", "syncing", "waiting", "synced"].includes(${STRIP}) && document.querySelector(".gig-stage .live-nav")`);
      });
      assert.ok(joined, `${name} is in the session, on its stage`);
    },
    shot: async (file: string) => writeFileSync(join(SHOTS, file), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64")),
  };
  return phone;
}

try {
  const [ada, lee, mo] = await Promise.all([["Ada Lowe", "adalowe"], ["Leopoldine Orr-Fitzwilliam", "leeorr"], ["Mo Diaz", "modiaz"]].map(([name, handle]) => player(name, handle)));
  const bandId = (await ada.post("/api/bands/create", { name: BAND })).bandId as string;
  const code = (await ada.post("/api/codes", { kind: "band", bandId })).code as string;
  for (const who of [lee, mo]) await who.post("/api/bands/join", { code });
  const chordpro = ["{title: Porch Light Waltz}", "{artist: The Late Shift}", "{key: G}", "{tempo: 92}", "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 60 }, () => "[G]amber [D]bicycle [C]canvas"), "{end_of_verse}"].join("\n");
  const { songId } = await ada.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null });
  const { setlistId } = await ada.post("/api/bands/library/share-setlist", { bandId, name: "Friday at the Elks", songIds: [songId], tags: [], choice: "public", localId: null });
  const adaRoom = (await ada.post("/api/chat/dm", { userId: mo.userId })).roomId as string;
  const leeRoom = (await lee.post("/api/chat/dm", { userId: mo.userId })).roomId as string;
  const say = async (who: Player, roomId: string, ...texts: string[]) => {
    const seqs: number[] = [];
    for (const text of texts) seqs.push((await who.post("/api/chat/send", { roomId, text, msgId: newId("m").replace(/\W/g, "") })).message.seq);
    return seqs;
  };

  const phone = await phoneOn(sites[0], "Mo");
  const phones = [phone];
  /** One more phone, on its own browser. */
  const another = async (name: string) => {
    const site = await open(name.toLowerCase());
    sites.push(site);
    phones.push(await phoneOn(site, name));
    return phones[phones.length - 1];
  };
  await phone.signIn(mo);
  await phone.site.send("Network.enable");

  const running: { by: Player; gig: { bandId: string; gigId: string } }[] = [];
  const goLive = async (by: Player) => {
    const gig = { bandId, gigId: newId("gig") };
    await by.post("/api/bands/gig/go-live", { ...gig, setlistId, date: TODAY, lineup: [by.userId] });
    running.push({ by, gig });
    return gig;
  };
  /** No session, nothing muted, nothing unread, and Mo on My Songs with no badge. */
  cleanUp = async () => {
    for (const { by, gig } of running.splice(0)) await by.post("/api/bands/gig/end", gig).catch(() => {});
    for (const chat of await mo.inbox()) {
      await mo.post("/api/chat/mute", { roomId: chat.roomId, mutedUntil: null });
      await mo.post("/api/chat/read", { roomId: chat.roomId, seq: chat.lastSeq });
    }
    await phone.offline(false);
    await phone.closePanel();
    await phone.turn();
    await within(10_000, async () => (await phone.badge()) === 0 && !(await phone.has(PILL)));
  };
  await cleanUp();
  /** Two from Ada to Mo, then one from Leopoldine to the band, all on Mo's phone. */
  const three = async () => {
    const [first, second] = await say(ada, adaRoom, "Can you bring the capo?", "And the blue folder");
    const [band] = await say(lee, bandId, "Load in is at six");
    await phone.turn();
    await phone.counts(3, "after two messages from Ada and one in the band");
    return { first, second, band };
  };

  await check("a: a message that arrives while the player sits on My Songs shows on the initial with no tap", async () => {
    await pause(1_000);
    const [asked] = await say(ada, adaRoom, "Are you up?");
    assert.ok(asked > 0 && (await phone.badge()) === 0, "nothing is unread before it arrives");
    const from = Date.now();
    await phone.counts(1, "with the phone left alone on My Songs", REFRESHED_MS);
    assert.equal(await phone.evaluate("location.hash"), "#/songs", "the phone is still on My Songs");
    return `after ${((Date.now() - from) / 1000).toFixed(0)} s`;
  });

  await check("b: a band message counts once a joined player steps off the stage, and on the stage only a direct message does", async () => {
    const gig = await goLive(mo);
    await phone.onStage(gig);
    await phone.go("#/songs");
    await phone.until(PILL, "off the stage, the session goes on");
    await pause(1_000);
    await say(lee, bandId, "Who has the set list?");
    await phone.counts(1, "off the stage with the session still live, after a band message", REFRESHED_MS);
    await say(ada, adaRoom, "Break a leg");
    await phone.turn();
    await phone.counts(2, "off the stage, after a direct message too");
    await phone.onStage(gig);
    await phone.counts(1, "back on the stage, where the band is quiet and the direct message is not");
    await phone.openPanel();
    const rows = await phone.lists(1);
    assert.match(rows[0].text, /Break a leg/, "on the stage Settings lists what the initial counts");
    await phone.closePanel();
    await phone.go("#/songs");
    await phone.counts(2, "off the stage again");
  });

  await check("c: two messages from Ada and one in the band are three rows at the top, newest first, and opening Settings clears none", async () => {
    await three();
    await phone.openPanel();
    const rows = await phone.lists(3);
    assert.deepEqual((await phone.groups()).slice(0, 2), ["New messages", "Look"], "New messages is above Look");
    for (const [i, parts] of [["Leopoldine Orr-Fitzwilliam", BAND, "Load in is at six"], ["Ada Lowe", "And the blue folder"], ["Ada Lowe", "Can you bring the capo?"]].entries()) {
      for (const part of parts) assert.ok(rows[i].text.includes(part), `row ${i + 1} has ${js(part)}: ${js(rows[i].text)}`);
      assert.match(rows[i].text, /\d{1,2}:\d{2}/, `row ${i + 1} has its time: ${js(rows[i].text)}`);
    }
    await pause(1_500);
    assert.equal(await phone.badge(), 3, "the initial still shows 3 with Settings open");
    await phone.closePanel();
    await phone.turn();
    await pause(500);
    assert.equal(await phone.badge(), 3, "and after it is closed");
    assert.equal((await mo.inbox()).reduce((sum, chat) => sum + chat.lastSeq - chat.lastReadSeq, 0), 3, "and the server still has 3 unread");
  });

  await check("d: the band row opens the band's thread at that message, clears it alone, and Back returns to the screen before Settings", async () => {
    const { band } = await three();
    await phone.openPanel();
    await phone.lists(3);
    await phone.tap(phone.row("Load in is at six"), "the band's row");
    await phone.until(`!${PANEL} && location.hash.startsWith(${js(`#/messages/${bandId}`)})`, "Settings closes on the band's thread");
    assert.ok((await phone.evaluate<string>("location.hash")).endsWith(`=${band}`), `the address names message ${band}`);
    await phone.until(inView("Load in is at six"), "the message is in view");
    await phone.until(`${lineOf("Load in is at six")}.getAnimations({ subtree: true }).length > 0`, "the message is highlighted", 1_500);
    await phone.until(`${lineOf("Load in is at six")}.getAnimations({ subtree: true }).length === 0`, "the highlight goes");
    await phone.counts(2, "after the band's message was read");
    await phone.openPanel();
    const left = await phone.lists(2);
    assert.ok(left.every((row) => row.text.includes("Ada Lowe")), `Ada's two rows are left: ${js(left)}`);
    await phone.closePanel();
    await phone.evaluate("history.back()");
    await phone.until(`location.hash === "#/songs"`, "Back returns to My Songs");
    assert.ok(!(await phone.has(PANEL)), "with Settings closed");
  });

  await check("e: Ada's first row opens Ada's thread, and both of Ada's messages clear", async () => {
    await three();
    await phone.openPanel();
    await phone.lists(3);
    await phone.tap(phone.row("Can you bring the capo?"), "Ada's first row");
    await phone.until(`!${PANEL} && location.hash.startsWith(${js(`#/messages/${adaRoom}`)})`, "Settings closes on Ada's thread");
    await phone.until(inView("Can you bring the capo?"), "Ada's first message is in view");
    await phone.counts(1, "after Ada's thread was shown, with the band's still unread");
    await phone.openPanel();
    const left = await phone.lists(1);
    assert.ok(left[0].text.includes("Load in is at six"), `the band's row is left: ${js(left)}`);
    assert.ok(await within(3_000, async () => (await mo.inbox()).every((chat) => (chat.lastSeq === chat.lastReadSeq) === (chat.roomId !== bandId))), "the server has the band's thread alone unread");
  });

  await check("f: a muted thread has no badge and no rows, and unmuted it has both", async () => {
    await mo.post("/api/chat/mute", { roomId: bandId, mutedUntil: Number.MAX_SAFE_INTEGER });
    await say(lee, bandId, "Nobody hears this");
    await phone.turn();
    await pause(700);
    assert.equal(await phone.badge(), 0, "no badge for a muted thread");
    await phone.openPanel();
    assert.equal((await phone.groups())[0], "Look", "Settings starts at Look, with no New messages");
    await phone.closePanel();
    await mo.post("/api/chat/mute", { roomId: bandId, mutedUntil: null });
    await phone.turn();
    await phone.counts(1, "once it is unmuted");
    await phone.openPanel();
    await phone.lists(1);
  });

  await check("g: with no signal each thread has a row from the inbox the phone holds, and nothing reports an error", async () => {
    await three();
    await phone.offline(true);
    await phone.openPanel();
    const rows = await phone.lists(3);
    assert.ok(rows[0].text.includes("Load in is at six") && rows[0].text.includes(BAND), `the band's newest: ${js(rows)}`);
    assert.ok(rows[1].text.includes("And the blue folder") && rows[1].text.includes("Ada Lowe"), `Ada's newest: ${js(rows)}`);
    assert.equal(rows[2].text, "1 more in Ada Lowe", "Ada's other one is counted");
    await pause(1_000);
    assert.equal(await phone.evaluate("document.querySelectorAll('[role=alert], [role=alertdialog]').length"), 0, "no error on screen");
    assert.equal(await phone.badge(), 3, "the initial keeps its count");
  });

  await check("h: twelve unread in one thread are 5 rows and \"7 more\", which opens the thread at the first of them", async () => {
    const long = (n: number) => `Verse note ${n} of twelve. ${"Hold the last chord and watch for the cutoff. ".repeat(4).trim()}`;
    await say(ada, adaRoom, ...Array.from({ length: 12 }, (_, i) => long(i + 1)));
    await phone.turn();
    await phone.counts(12, "after twelve messages");
    await phone.openPanel();
    const rows = await phone.lists(6);
    for (const [i, n] of [12, 11, 10, 9, 8].entries()) assert.ok(rows[i].text.includes(`Verse note ${n} of twelve`), `row ${i + 1} is message ${n}: ${js(rows[i].text)}`);
    assert.equal(rows[5].text, "7 more in Ada Lowe");
    await phone.tap(phone.row("7 more in"), "the 7 more row");
    await phone.until(`!${PANEL} && ${inView(long(1))}`, "the thread opens at the first unread message");
    assert.ok(!(await phone.has(inView(long(12)))), "far above the newest one, so the thread did scroll to it");
    await phone.counts(0, "after the thread was shown");
  });

  await check("still: on a slow network the groups under New messages do not move as the messages load", async () => {
    await three();
    await phone.evaluate("window.__slowOpen = 1500");
    try {
      await phone.openPanel();
      const look = () => phone.evaluate<number>(`[...document.querySelectorAll(".settings-group > h2")].find((h) => h.textContent.trim() === "Look").getBoundingClientRect().top`);
      const [before, early] = [await look(), await phone.rows()];
      assert.ok(early.some((row) => row.text.includes("1 more in Ada Lowe")), `the messages are still on their way: ${js(early)}`);
      await phone.lists(3);
      await phone.until(phone.row("Can you bring the capo?"), "every message is listed");
      assert.equal(await look(), before, "Look stays where it was");
    } finally {
      await phone.evaluate("window.__slowOpen = 0");
    }
  });

  await check("ten: three busy threads share ten rows, newest first, and each says how many more it has", async () => {
    await say(ada, adaRoom, ...Array.from({ length: 6 }, (_, i) => `Ada ${i + 1}`));
    await say(lee, leeRoom, ...Array.from({ length: 6 }, (_, i) => `Lee ${i + 1}`));
    await say(ada, bandId, ...Array.from({ length: 6 }, (_, i) => `Band ${i + 1}`));
    await phone.turn();
    await phone.counts(18, "after six messages in each of three threads");
    await phone.openPanel();
    const texts = (await phone.lists(13)).map((row) => row.text);
    assert.deepEqual(texts.slice(0, 10).map((text) => /(Ada|Lee|Band) \d/.exec(text)?.[0]), [6, 5, 4, 3, 2].flatMap((n) => [`Band ${n}`]).concat([6, 5, 4, 3, 2].map((n) => `Lee ${n}`)));
    assert.deepEqual(texts.slice(10).sort(), [`1 more in ${BAND}`, "1 more in Leopoldine Orr-Fitzwilliam", "6 more in Ada Lowe"].sort());
  });

  await check("i: the Live pill and the badge do not overlap, at five widths, and over nine the badge reads 9+", async () => {
    const gig = await goLive(mo);
    await phone.onStage(gig);
    await phone.go("#/songs");
    await say(ada, adaRoom, ...Array.from({ length: 12 }, (_, i) => `Note ${i + 1}`));
    await phone.turn();
    await phone.counts(12, "after twelve messages");
    const wrong: string[] = [];
    try {
      for (const hash of ["#/songs", "#/messages", `#/band/${bandId}/song/${songId}`]) {
        await phone.go(hash);
        await phone.until(`${PILL} && ${BADGE}`, `the Live pill and the badge on ${hash}`);
        for (const width of WIDTHS) {
          await phone.size(width);
          await pause(200);
          const m = await phone.evaluate<{ gap: number; width: number; height: number; right: number; wide: number; sideways: number; font: string; ring: string; under: string; reads: string }>(`(() => {
            const badge = ${BADGE}, b = badge.getBoundingClientRect(), p = ${PILL}.getBoundingClientRect(), door = ${DOOR}.getBoundingClientRect(), style = getComputedStyle(badge);
            const probe = document.body.appendChild(document.createElement("i")); probe.style.color = "var(--bg)"; const under = getComputedStyle(probe).color; probe.remove();
            return { gap: b.left - p.right, width: b.width, height: b.height, right: b.right, wide: innerWidth, sideways: document.documentElement.scrollWidth - innerWidth, font: style.fontSize, ring: style.boxShadow, under, reads: getComputedStyle(badge, "::after").content + badge.textContent, corner: b.left + b.width / 2 > door.left + door.width / 2 && b.top + b.height / 2 < door.top + door.height / 2 };
          })()`);
          const at = `${hash.split("/")[1]} ${width}`;
          if (m.gap < 2) wrong.push(`${at}: the badge is ${m.gap} px from the Live pill`);
          if (m.width < 22 || m.height < 22) wrong.push(`${at}: the badge is ${m.width} by ${m.height}`);
          if (parseFloat(m.font) < 13) wrong.push(`${at}: its type is ${m.font}`);
          if (m.right > m.wide || m.sideways > 0) wrong.push(`${at}: it runs off the screen (${m.right} of ${m.wide}, ${m.sideways} sideways)`);
          if (!m.ring.includes(m.under)) wrong.push(`${at}: no ring in the background color (${m.ring})`);
          if (!(m as Json).corner) wrong.push(`${at}: it is not at the initial's upper right`);
          if (m.reads !== '"9+"') wrong.push(`${at}: it reads ${m.reads}`);
        }
      }
    } finally {
      await phone.size(390);
    }
    assert.deepEqual(wrong, []);
  });

  await check("j: signed out or a guest, there is no badge, no New messages and no request for an inbox", async () => {
    const gus = await another("Gus");
    const nothing = async (who: string) => {
      await pause(700);
      assert.equal(await gus.badge(), 0, `${who} has no badge`);
      await gus.openPanel();
      assert.ok(!(await gus.groups()).includes("New messages"), `${who} has no New messages`);
      await gus.closePanel();
      assert.deepEqual(await gus.asks(), [], `${who} asks for no inbox`);
    };
    await gus.load(`${origin}/#/songs`);
    await gus.until(DOOR, "the Guest door", 15_000);
    await nothing("a signed-out visitor");
    const gig = await goLive(mo);
    const pass = await ada.post("/api/bands/guests/create", { ...gig, passId: newId("pass"), name: "Gus", canSeeChat: true, canSeeSetlists: false });
    await gus.load(pass.link);
    await gus.tap(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Join as a guest" && !b.disabled)`, "Join as a guest");
    await gus.until(`location.hash.startsWith("#/gig/")`, "the gig", 15_000);
    await say(lee, bandId, "Welcome, Gus");
    await gus.until(DOOR, "the Guest door on the gig");
    await nothing("a guest on the gig");
    await gus.go("#/songs");
    await gus.until(DOOR, "the Guest door off the gig");
    await nothing("a guest off the gig");
  });

  await check("screens: the group, its rows and the thread read at five widths, light and dark", async () => {
    await three();
    await say(ada, adaRoom, ...Array.from({ length: 6 }, (_, i) => `Take ${i + 1} of the long one. ${"Listen to the second chorus before Friday. ".repeat(3).trim()}`));
    await phone.turn();
    await phone.counts(9, "with nine unread");
    const wrong: string[] = [];
    try {
      await phone.openPanel();
      await phone.lists(7);
      for (const theme of ["day", "stage"]) {
        await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        for (const width of WIDTHS) {
          await phone.size(width);
          await pause(250);
          const m = await phone.evaluate<{ sideways: number; panel: number; rows: { name: string; left: number; right: number; top: number; bottom: number; reached: boolean; cut: string[] }[]; edge: { left: number; right: number } }>(`(() => {
            const panel = ${PANEL}, edge = panel.getBoundingClientRect();
            panel.scrollTop = 0;
            const rows = [...${GROUP}.querySelectorAll("a[href]")].map((a) => {
              const r = a.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              const cut = [...a.querySelectorAll("span, time")].filter((el) => { const b = el.getBoundingClientRect(); return b.width < 40 || b.left < r.left - 0.5 || b.right > r.right + 0.5 || b.bottom > r.bottom + 0.5; }).map((el) => el.textContent);
              return { name: a.textContent, left: r.left, right: r.right, top: r.top, bottom: r.bottom, reached: r.bottom > innerHeight || a.contains(hit), cut };
            });
            return { sideways: document.documentElement.scrollWidth - innerWidth, panel: panel.scrollWidth - panel.clientWidth, rows, edge: { left: edge.left, right: edge.right } };
          })()`);
          const at = `${width} ${theme}`;
          if (m.sideways > 0 || m.panel > 0) wrong.push(`${at}: scrolls sideways (${m.sideways}, panel ${m.panel})`);
          for (const [i, row] of m.rows.entries()) {
            if (row.bottom - row.top < 43.9 || row.right - row.left < 43.9) wrong.push(`${at}: row ${i + 1} is ${row.right - row.left} by ${row.bottom - row.top}`);
            if (row.left < m.edge.left || row.right > m.edge.right) wrong.push(`${at}: row ${i + 1} runs out of Settings`);
            if (!row.reached) wrong.push(`${at}: a tap does not reach row ${i + 1}`);
            if (row.cut.length) wrong.push(`${at}: row ${i + 1} squeezes ${js(row.cut)}`);
            if (i > 0 && row.top < m.rows[i - 1].bottom) wrong.push(`${at}: row ${i + 1} is over row ${i}`);
          }
          if (SHOTS) await phone.shot(`panel-${width}-${theme}.png`);
        }
      }
      await phone.tap(phone.row("3 more in Ada Lowe"), "the 3 more row");
      await phone.until(`!${PANEL} && ${inView("Can you bring the capo?")}`, "Ada's thread at the first unread message");
      if (SHOTS) {
        for (const theme of ["day", "stage"]) {
          await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          for (const width of WIDTHS) {
            await phone.size(width);
            await pause(250);
            await phone.shot(`thread-${width}-${theme}.png`);
          }
        }
      }
      await phone.counts(1, "with the band's message left");
    } finally {
      await phone.evaluate(`document.documentElement.dataset.theme = "stage"`);
      await phone.size(390);
    }
    assert.deepEqual(wrong, []);
    return `${WIDTHS.length} widths, 2 themes`;
  });

  await check("cost: the refresh asks once a minute while a song is on screen, and never while hidden or on the stage", async () => {
    const [stage, hidden] = await Promise.all([another("Leopoldine"), another("Ada")]);
    await Promise.all([stage.signIn(lee), hidden.signIn(ada), phone.go("#/song/1")]);
    await stage.onStage(await goLive(lee));
    await hidden.visible(false);
    await pause(3_000);
    await Promise.all(phones.map((which) => which.evaluate("window.__inbox.length = 0")));
    await pause(2 * MINUTE_MS + 5_000);
    const asks = await phone.asks();
    assert.ok(asks.length === 2 || asks.length === 3, `${asks.length} inbox requests in 125 s on a song`);
    for (const [i, at] of asks.slice(1).entries()) assert.ok(at - asks[i] > MINUTE_MS - 1_000, `two requests ${Math.round(at - asks[i])} ms apart`);
    assert.deepEqual(await stage.asks(), [], "no inbox request in 125 s on the stage");
    assert.deepEqual(await hidden.asks(), [], "no inbox request in 125 s hidden");
    await stage.go("#/songs");
    await stage.until("window.__inbox.length === 1", "leaving the stage asks at once");
    await hidden.visible(true);
    await hidden.until("window.__inbox.length === 1", "coming back asks at once");
    return `${asks.length} in 125 s on a song, 0 on the stage, 0 hidden`;
  });

  await check("no page errors", async () => {
    for (const which of phones) assert.deepEqual(await which.evaluate<string[]>("window.__errors"), []);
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
