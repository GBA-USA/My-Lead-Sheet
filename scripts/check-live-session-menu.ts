/**
 * check:live-session-menu. The ••• of a live gig, on five real phones, each its own headless Chrome, through the real
 * Worker: who is connected and synced, letting a late joiner in, handing off, ending, and leaving. Leave and End are one
 * button on the top bar with one question (live-exit.tsx); check:live-stage-controls covers it on its own.
 *
 * Lee, a plain member, starts each session and leads it. Mo is a plain player, Ada the band's admin, Kit joins late, and
 * Gus holds a guest pass and no account. Pat is on the lineup and never comes; Sy is a socket in the gig that never
 * downloaded the set. Every case starts a session of its own, so `ONLY=let-in,keys` runs any of them alone.
 * `SHOTS=<folder>` keeps the screenshots of the screens case.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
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
const ENDED_WITHIN_MS = 5_000;
const HOLD_MS = 700;
/** Leave or End on the top bar, and the question it asks. */
const EXIT = `document.querySelector('[data-stage="exit"]')`;
const QUESTION = `document.querySelector("[data-live-exit]")`;
const WIDTHS = [360, 390, 768, 1024, 1280];
/** The strips of a phone in the session. Only taking the lead needs the band's clock, so only that waits for `synced`. */
const IN = ["leading", "syncing", "waiting", "synced"];

const only = process.env.ONLY?.split(",");
let failed = 0;
let where: () => Promise<string> = async () => "";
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
let cleanUp: () => Promise<void> = async () => {};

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

// ---- the Worker, the band and its players ---------------------------------------------------------------------

let apiBase = "";
const sites: Site[] = await Promise.all(["lee", "mo", "ada", "kit", "gus"].map((who) => openSite(root, `check-live-session-menu-${who}`, () => apiBase)));
// Every phone opens the first site's address, so the Worker has the one origin a real one has.
const origin = sites[0].origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;
const sockets: WebSocket[] = [];

async function player(name: string, handle: string) {
  const made = await passwordPlayer(base, origin, name, handle);
  const call = made.call.bind(made);
  const first = name.split(" ")[0];
  return Object.assign(made, { first, post: async (path: string, body: object, what = path) => ok((await call(path, body, { "X-Song-Shape": "chordpro" })) as Reply, `${first}: ${what}`) });
}
type Player = Awaited<ReturnType<typeof player>>;

// ---- a phone --------------------------------------------------------------------------------------------------

const MENU = `document.querySelector("[data-stage-menu]")`;
const control = (stage: string) => `document.querySelector('[data-stage=${js(stage)}]')`;
const ASKS = `[...document.querySelectorAll("[data-stage-menu] [data-ask]")].map((el) => el.dataset.ask)`;

async function phoneOn(site: Site, name: string) {
  await appPage(site);
  await site.send("Network.enable");
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const until = (expression: string, what: string, ms = 10_000) => waitFor(`${name}'s phone: ${what}`, ms, () => evaluate<boolean>(`!!(${expression})`));
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const load = async (url: string) => {
    await site.send("Page.navigate", { url });
    await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app", 20_000);
  };
  const button = (text: string, scope = "document") => `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled)`;
  const tap = async (target: string, what: string, ms = 10_000) => {
    await until(target, what, ms);
    await evaluate(`${target}.click()`);
  };
  const pointer = (target: string, type: string) => evaluate(`${target}?.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
  const hold = async (target: string, what: string, ms = HOLD_MS) => {
    await until(target, what);
    await pointer(target, "pointerdown");
    await pause(ms);
    await pointer(target, "pointerup");
  };
  const strip = () => evaluate<string>(`document.querySelector(".gig-strip")?.dataset.strip ?? ""`);
  const phone = {
    site, name, evaluate, until, has, load, button, tap, hold, strip,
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
    /** Into the session the way a player goes: Join gig when it is offered, and the click question the first time. */
    async into(gig: Session, strips = IN) {
      await phone.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
      await phone.join(strips);
      await until(`location.hash.startsWith(${js(`#/gig/${gig.bandId}/${gig.gigId}/`)}) && document.querySelector(".live-nav")`, "the gig's sheet");
    },
    async join(strips = IN) {
      let looked = 0;
      await waitFor(`${name}'s phone in the session`, 25_000, async () => {
        if (Date.now() - looked > 2_000) {
          looked = Date.now();
          await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
        }
        await evaluate(`(${button("Dot only")} ?? ${button("Live", `document.querySelector(".gig-strip")`)})?.click()`);
        return strips.includes(await strip());
      });
    },
    /** Opens •••, through the stage drawer on the phone that leads. */
    async menu() {
      if (await has(MENU)) return;
      // A phone that has just joined has neither until the band's state reaches it.
      await until(`${control("more")} || document.querySelector("[data-stage-handle]")`, "••• or the drawer");
      if (!(await has(control("more")))) await tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle");
      await tap(control("more"), "•••");
      await until(MENU, "the menu");
    },
    /** What the open menu offers, by control, with a disabled one marked. */
    controls: () => evaluate<string[]>(`[...${MENU}.querySelectorAll("[data-stage]")].map((b) => b.dataset.stage + (b.disabled ? " off" : ""))`),
    roster: () => evaluate<Record<string, string>>(`Object.fromEntries([...document.querySelectorAll("[data-stage-menu] [data-player]")].map((li) => [li.querySelector(".session-name").textContent, li.querySelector(".session-word").textContent]))`),
    asks: () => evaluate<string[]>(ASKS),
    /** The word on the exit, and out by it: the button, then the question's own. */
    exit: () => evaluate<string>(`${EXIT}?.textContent ?? ""`),
    async out(word: "Leave" | "End") {
      await tap(`(${EXIT}?.textContent === ${js(word)} ? ${EXIT} : null)`, `the button with the word ${word}`);
      await tap(`${QUESTION}?.querySelector('[data-exit="go"]:not([disabled])')`, `${word} in the question`);
    },
    letIn: (who: Player) => tap(`[...document.querySelectorAll('[data-stage-menu] [data-ask="${who.userId}"] button')].find((b) => b.textContent.trim() === "Let in" && !b.disabled)`, `Let in for ${who.first}`),
  };
  return phone;
}

type Session = { bandId: string; gigId: string };

try {
  const players = await Promise.all(
    [["Ada Lowe", "adalowe"], ["Lee Orr", "leeorr"], ["Mo Diaz", "modiaz"], ["Kit Lark", "kitlark"], ["Joy Fenn", "joyfenn"], ["Pat Reed", "patreed"], ["Sy Voss", "syvoss"]].map(([name, handle]) => player(name, handle)),
  );
  const [ada, lee, mo, kit, joy, pat, sy] = players;
  const bandId = (await ada.post("/api/bands/create", { name: "The Late Shift" })).bandId as string;
  const code = (await ada.post("/api/codes", { kind: "band", bandId })).code as string;
  for (const who of players.slice(1)) await who.post("/api/bands/join", { code });
  const songIds: string[] = [];
  for (const title of ["Porch Light Waltz", "Harbor Bell"]) {
    const chordpro = [`{title: ${title}}`, "{artist: The Late Shift}", "{key: G}", "{tempo: 92}", "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 24 }, () => "[G]amber [D]bicycle [C]canvas"), "{end_of_verse}"].join("\n");
    songIds.push((await ada.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null })).songId);
  }
  const setlistId = (await ada.post("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds, tags: [], choice: "public", localId: null })).setlistId as string;

  const [leePhone, moPhone, adaPhone, kitPhone, gusPhone] = await Promise.all(sites.map((site, i) => phoneOn(site, ["Lee", "Mo", "Ada", "Kit", "Gus"][i])));
  const phones = [leePhone, moPhone, adaPhone, kitPhone, gusPhone];
  await Promise.all([leePhone.signIn(lee), moPhone.signIn(mo), adaPhone.signIn(ada), kitPhone.signIn(kit)]);

  let session: Session | null = null;
  where = async () => (await Promise.all(phones.map(async (phone) => `${phone.name}: ${await phone.evaluate("location.hash")} strip=${await phone.strip()}`))).join(" · ");
  cleanUp = async () => {
    for (const ws of sockets.splice(0)) ws.close();
    for (const phone of phones) await phone.offline(false);
    if (session) await ada.post("/api/bands/gig/end", session).catch(() => {});
    session = null;
    // Each phone reads again which gigs are live, so no offer of this case's gig is left for the next one to tap.
    await Promise.all(phones.map(async (phone) => {
      await phone.go("#/songs");
      await phone.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
      await phone.until(`!${phone.button("Live", `document.querySelector(".gig-strip")`)}`, "the old offer to go").catch(() => {});
    }));
  };
  /** Lee goes live with `lineup`, and the named phones join: `leePhone` always, as its leader. */
  const live = async (lineup: Player[], joining: typeof phones = []) => {
    const gigId = newId("gig");
    await lee.post("/api/bands/gig/go-live", { bandId, gigId, setlistId, date: TODAY, lineup: [lee, ...lineup].map((who) => who.userId) });
    session = { bandId, gigId };
    const gig = session;
    await Promise.all([leePhone, ...joining].map((phone) => phone.into(gig)));
    return gig;
  };
  const status = async (gig: Session) => (await ada.post("/api/bands/gig/open", gig)).gig as { status: string; lineup: string[] };
  const lineupHas = (gig: Session, who: Player) => waitFor(`${who.first} on the lineup`, 5_000, async () => (await status(gig)).lineup.includes(who.userId));
  /** Gus opens a pass's link on a phone with no account, and follows the gig. */
  const gusIn = async (gig: Session) => {
    const pass = await ada.post("/api/bands/guests/create", { ...gig, passId: newId("pass"), name: "Gus", canSeeChat: false, canSeeSetlists: false });
    await gusPhone.load(pass.link);
    await gusPhone.tap(gusPhone.button("Join as a guest"), "Join as a guest", 15_000);
    await gusPhone.until(`location.hash.startsWith("#/gig/")`, "the gig", 15_000);
    await gusPhone.into(gig);
  };
  /** A bandmate's phone in the gig's room that has not downloaded the set. */
  const socketIn = async (who: Player, gig: Session) => {
    const ws = new WebSocket(who.socketUrl(bandId), { headers: { origin, cookie: who.cookie } } as unknown as string[]);
    sockets.push(ws);
    let joined = false;
    ws.addEventListener("message", (event) => {
      const { kind } = JSON.parse(String(event.data));
      if (kind === "hello") ws.send(js({ kind: "join-gig", gigId: gig.gigId }));
      if (kind === "gig") joined = true;
    });
    await waitFor(`${who.first}'s socket in the gig`, 8_000, () => joined);
  };

  await check("roster-shows: every joined player sees who is connected, not connected and not synced; a guest has Leave on the top bar and no •••", async () => {
    const gig = await live([mo, ada, pat, sy], [moPhone, adaPhone]);
    await Promise.all([gusIn(gig), socketIn(sy, gig)]);
    await lee.post("/api/bands/gig/open", gig);
    const want = { Lee: "Connected", Mo: "Connected", Ada: "Connected", Pat: "Not connected", Sy: "Not synced" };
    for (const phone of [leePhone, moPhone, adaPhone]) {
      await phone.menu();
      let seen: Record<string, string> = {};
      await waitFor(`${phone.name}'s roster`, 8_000, async () => js((seen = await phone.roster())) === js(want)).catch(() => assert.deepEqual(seen, want, `${phone.name}'s roster`));
    }
    assert.match(await moPhone.evaluate<string>(`document.querySelector('[data-player="${lee.userId}"]').textContent`), /Leader/, "the leader is marked");
    assert.match(await moPhone.evaluate<string>(`document.querySelector('[data-player="${mo.userId}"]').textContent`), /You/, "and this phone's player");
    assert.deepEqual(await moPhone.controls(), ["cancel"], "a plain player's menu changes nothing in the gig");
    assert.equal(await gusPhone.exit(), "Leave", "a guest has Leave on the top bar");
    assert.ok(!(await gusPhone.has(control("more"))), "and no •••, which would show no roster, no names and no asks");
    await gusPhone.out("Leave");
    await gusPhone.until(gusPhone.button("Live", `document.querySelector(".gig-strip")`), "the gig offered to Gus again");
    assert.equal((await status(gig)).status, "live", "the gig goes on without Gus");
  });

  await check("let-in: the leader lets a waiting player in with one tap, so does an admin who isn't leading, and a plain player sees no ask", async () => {
    const gig = await live([mo, ada], [moPhone, adaPhone]);
    for (const phone of [leePhone, moPhone, adaPhone]) await phone.menu();
    for (const [late, phone, other] of [[kit, leePhone, adaPhone], [joy, adaPhone, leePhone]] as const) {
      await late.post("/api/bands/gig/ask", gig);
      for (const each of [phone, other]) await each.until(`${ASKS}.includes(${js(late.userId)})`, `${late.first}'s ask in the menu`, 5_000);
      assert.deepEqual(await moPhone.asks(), [], "Mo sees no ask in the menu");
      assert.ok(!(await moPhone.has(`document.querySelector("[data-ask]")`)), "nor anywhere else");
      await phone.letIn(late);
      await lineupHas(gig, late);
      for (const each of [phone, other]) await each.until(`!${ASKS}.length`, `${late.first}'s ask to go`, 5_000);
      await moPhone.until(`document.querySelector('[data-stage-menu] [data-player="${late.userId}"]')`, `${late.first} on the roster`, 5_000);
    }
  });

  await check("hand-off-to-admitted: the leader hands off to the player just let in, who then has End and the waiting ask; the old leader has neither", async () => {
    const gig = await live([mo], [moPhone]);
    await kit.post("/api/bands/gig/ask", gig);
    await leePhone.menu();
    await leePhone.letIn(kit);
    await lineupHas(gig, kit);
    await kitPhone.into(gig, ["synced"]);
    await joy.post("/api/bands/gig/ask", gig);
    await leePhone.until(`${ASKS}.includes(${js(joy.userId)})`, "Joy's ask on Lee's phone");
    assert.equal(await leePhone.exit(), "End", "Lee, leading, has End");
    await leePhone.tap(control("hand-off"), "Hand off");
    await leePhone.hold(`document.querySelector('[data-stage-to="${kit.userId}"]')`, "Kit in the hand-off list");
    await kitPhone.tap(kitPhone.button("Take it"), "Take it on Kit's strip");
    await waitFor("Kit to lead", 5_000, async () => (await kitPhone.strip()) === "leading");
    await leePhone.until(`!document.querySelector("[data-stage-handle]")`, "the lead gone from Lee's phone");
    await Promise.all([kitPhone.menu(), leePhone.menu()]);
    assert.equal(await kitPhone.exit(), "End", "Kit has End, and must hand off before leaving");
    await kitPhone.until(`${ASKS}.includes(${js(joy.userId)})`, "Joy's ask on Kit's phone", 5_000);
    assert.deepEqual([await leePhone.exit(), await leePhone.controls()], ["Leave", ["cancel"]], "Lee may leave now, and has no End");
    assert.deepEqual(await leePhone.asks(), [], "and sees no ask");
    assert.ok(!(await leePhone.has(`document.querySelector("[data-ask]")`)), "on the strip either");
    await kitPhone.letIn(joy);
    await lineupHas(gig, joy);
  });

  await check("player-leaves: Mo leaves, the session goes on, and Mo is offered it again and goes back only by a tap", async () => {
    const gig = await live([mo], [moPhone]);
    await leePhone.menu();
    await waitFor("Mo Connected on Lee's phone", 8_000, async () => (await leePhone.roster()).Mo === "Connected");
    const leave = async () => {
      await moPhone.out("Leave");
      await moPhone.until(`location.hash === ${js(`#/band/${bandId}`)} && ${moPhone.button("Live", `document.querySelector(".gig-strip")`)}`, "the band page, with Join gig");
    };
    await leave();
    await waitFor("Mo Not connected on Lee's phone", 8_000, async () => (await leePhone.roster()).Mo === "Not connected");
    assert.equal((await status(gig)).status, "live", "the session is live");
    assert.equal(await leePhone.strip(), "leading", "and Lee still leads it");
    // Mo answered the click question before, so these screens would take the phone in by themselves had Mo not left.
    for (const hash of [`#/band/${bandId}`, `#/gig/${bandId}/${gig.gigId}`]) {
      await moPhone.go(hash);
      for (const end = Date.now() + 2_000; Date.now() < end; await pause(100)) assert.equal(await moPhone.strip(), "join", `Mo stays out on ${hash.split("/")[1]}`);
    }
    await moPhone.tap(moPhone.button("Live", `document.querySelector(".gig-strip")`), "Live");
    await waitFor("Mo back in the session", 15_000, async () => IN.includes(await moPhone.strip()));
    await leave();
    // The band setlist's own Live offers Join Live.
    await moPhone.go(`#/band/${bandId}`);
    await moPhone.until(bandPageReady(bandId), "the band page", 15_000);
    await moPhone.tap(`document.querySelector('.band-page .band-setlist-row[data-name="Tonight"]')`, "the setlist's row", 15_000);
    await moPhone.tap(moPhone.button("Live", `document.querySelector(".shared-setlist-open")`), "Live");
    await moPhone.tap(moPhone.button("Go Live with Band"), "Go Live with Band");
    await moPhone.tap(moPhone.button("Live", `document.querySelector(".live-banner")`), "Live");
    await waitFor("Mo in the session by Join Live", 15_000, async () => IN.includes(await moPhone.strip()));
  });

  await check("leader-must-hand-off: the leader has End and no Leave, on the top bar or in •••, and End waits for an answer", async () => {
    const gig = await live([mo], []);
    await leePhone.menu();
    assert.ok(!(await leePhone.controls()).some((each) => /leave|end| off/.test(each.replace("hand-off", ""))), `no way out in ••• (${js(await leePhone.controls())})`);
    assert.equal(await leePhone.exit(), "End", "the top bar has End");
    await leePhone.tap(EXIT, "End");
    await leePhone.until(`${QUESTION}?.textContent.includes("End Live for everyone?")`, "the question");
    await pause(500);
    assert.equal(await leePhone.strip(), "leading", "Lee still leads");
    assert.equal((await status(gig)).status, "live", "and the gig is live");
  });

  await check("end-for-all: End alone ends nothing, and End for everyone ends the session on every phone within 5 s", async () => {
    const gig = await live([mo, ada], [moPhone, adaPhone]);
    await gusIn(gig);
    await leePhone.tap(EXIT, "End");
    await pause(700);
    assert.equal((await status(gig)).status, "live", "End alone ends nothing");
    const from = Date.now();
    await leePhone.tap(`${QUESTION}?.querySelector('[data-exit="go"]')`, "End for everyone");
    await Promise.all([leePhone, moPhone, adaPhone, gusPhone].map((phone) => waitFor(`${phone.name}'s phone to say the gig ended`, ENDED_WITHIN_MS, async () => (await phone.strip()) === "ended")));
    const took = Date.now() - from;
    assert.ok(took < ENDED_WITHIN_MS, `every phone says so within 5 s of the press (${took} ms)`);
    assert.equal((await status(gig)).status, "ended", "and it is over on the server");
    return `${took} ms from the press, on the slowest phone`;
  });

  await check("offline: with no signal, let in and End say so and offer a retry that works, and a player can still leave", async () => {
    const gig = await live([mo], [moPhone]);
    await kit.post("/api/bands/gig/ask", gig);
    await leePhone.menu();
    await leePhone.until(`${ASKS}.length`, "Kit's ask");
    await leePhone.offline(true);
    await leePhone.until(`document.querySelector("[data-session-offline]")?.textContent.startsWith("No signal.")`, "the no-signal line");
    await leePhone.letIn(kit);
    await leePhone.until(`document.querySelector("[data-stage-menu] [data-ask] [role=alert]")?.textContent.includes("Try again")`, "the let-in's own words");
    await leePhone.out("End");
    await leePhone.until(`${QUESTION}?.querySelector("[role=alert]")?.textContent === "Ending needs a signal, so the gig is still on."`, "End's words", 5_000);
    assert.equal(await leePhone.evaluate(`${QUESTION}.querySelector('[data-exit="go"]').textContent`), "Try again", "End offers a retry");
    const during = await status(gig);
    assert.deepEqual([during.status, during.lineup.includes(kit.userId)], ["live", false], "nothing reached the server");
    await moPhone.offline(true);
    await moPhone.out("Leave");
    await waitFor("Mo out of the session", 5_000, async () => (await moPhone.strip()) === "join");
    await leePhone.offline(false);
    await leePhone.until(`!document.querySelector("[data-session-offline]")`, "the no-signal line to go");
    await leePhone.letIn(kit);
    await lineupHas(gig, kit);
    await leePhone.tap(`${QUESTION}?.querySelector('[data-exit="go"]:not([disabled])')`, "Try again");
    await waitFor("the end", ENDED_WITHIN_MS, async () => (await leePhone.strip()) === "ended");
  });

  await check("keys: Escape closes the menu and focus returns to its button; the leader's drawer stays until the next Escape", async () => {
    await live([mo], [moPhone]);
    const onMore = `document.activeElement?.dataset.stage === "more"`;
    await moPhone.menu();
    assert.equal(await moPhone.evaluate(`${control("more")}.getAttribute("aria-expanded")`), "true", "••• says the menu is open");
    await moPhone.evaluate(`document.activeElement?.blur()`);
    await moPhone.escape();
    await moPhone.until(`!${MENU} && ${onMore}`, "the menu closed and focus on •••", 2_000);
    for (const panel of ["", "hand-off"]) {
      await leePhone.menu();
      if (panel) await leePhone.tap(control(panel), panel);
      if (panel) await leePhone.until(`document.querySelector('[data-stage-panel="hand-off"]')`, "the hand-off list");
      await leePhone.evaluate(`document.activeElement?.blur()`);
      await leePhone.escape();
      await leePhone.until(`!${MENU} && !document.querySelector("[data-stage-panel]") && ${onMore}`, `the ${panel || "menu"} closed and focus on •••`, 2_000);
      assert.ok(await leePhone.has(`document.querySelector("[data-stage-drawer-body]")`), "the drawer is still open");
    }
    await leePhone.escape();
    await leePhone.until(`!document.querySelector("[data-stage-drawer-body]")`, "the drawer closed", 2_000);
    assert.equal(await leePhone.strip(), "leading", "Escape ends and leaves nothing");
  });

  await check("menu-not-loaded: when the menu's code can't load, ••• says so, and the next open with a signal shows it", async () => {
    const gig = await live([mo], []);
    await moPhone.site.send("Network.setBypassServiceWorker", { bypass: true });
    await moPhone.site.send("Network.setBlockedURLs", { urls: ["*/assets/live-session-menu-*"] });
    try {
      await moPhone.evaluate(`(window.__old = true, location.reload())`);
      await moPhone.until(`!window.__old && document.querySelector(".shell-header")`, "the app again", 20_000);
      await moPhone.into(gig);
      await moPhone.tap(control("more"), "•••");
      await moPhone.until(`document.querySelector(".stage-roles [role=status]")?.textContent.includes("check your signal")`, "the words in the menu's place");
      await moPhone.site.send("Network.setBlockedURLs", { urls: [] });
      await moPhone.tap(control("more"), "••• to close");
      await moPhone.tap(control("more"), "••• again");
      await moPhone.until(MENU, "the menu");
    } finally {
      await moPhone.site.send("Network.setBlockedURLs", { urls: [] });
      await moPhone.site.send("Network.setBypassServiceWorker", { bypass: false });
    }
  });

  await check("screens: at 360 to 1280 px the menu fits its phone, and every control in it is 44 px and can be reached", async () => {
    const gig = await live([mo, pat], [moPhone]);
    await joy.post("/api/bands/gig/ask", gig);
    await Promise.all([leePhone.menu(), moPhone.menu()]);
    await leePhone.until(`${ASKS}.length && document.querySelector("[data-player]")`, "the ask and the roster");
    await moPhone.until(`document.querySelector("[data-player]")`, "the roster");
    try {
      for (const phone of [leePhone, moPhone]) {
        for (const px of WIDTHS) {
          await phone.size(px);
          await pause(250);
          const bad = await phone.evaluate<string[]>(`(() => {
            const bad = [];
            if (document.documentElement.scrollWidth > innerWidth) bad.push("the page scrolls sideways");
            const menu = ${MENU};
            for (const el of [...menu.querySelectorAll("button, [data-player]"), ${control("more")}]) {
              const what = el.dataset.stage ?? el.dataset.player ?? el.textContent;
              el.scrollIntoView({ block: "center" });
              const box = el.getBoundingClientRect();
              if (box.left < 0 || box.right > innerWidth) bad.push(what + " runs off the side");
              if (el.tagName === "BUTTON" && box.height < 44) bad.push(what + " is " + box.height + " px tall");
              const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
              if (!el.contains(top) && !top?.contains(el)) bad.push(what + " is covered by " + top?.className);
              const card = el.tagName === "BUTTON" && el.closest("[data-ask]");
              if (card && getComputedStyle(card).backgroundColor === getComputedStyle(el).backgroundColor) bad.push(what + " is the colour of its card, so it doesn't look like a button");
            }
            for (let el = menu; el; el = el.parentElement) el.scrollTop = 0;
            return bad;
          })()`);
          assert.deepEqual(bad, [], `${phone.name}'s menu at ${px} px: ${bad.join(", ")}`);
          for (const theme of SHOTS ? ["stage", "day"] : []) {
            await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
            await pause(150);
            const { data } = await phone.site.send("Page.captureScreenshot", { format: "png" });
            writeFileSync(join(SHOTS, `${phone === leePhone ? "leader" : "player"}-${px}-${theme}.png`), Buffer.from(data, "base64"));
          }
        }
      }
    } finally {
      for (const phone of [leePhone, moPhone]) {
        await phone.evaluate(`document.documentElement.dataset.theme = "stage"`);
        await phone.size(390);
      }
    }
  });

  await check("no page errors", async () => {
    for (const phone of phones) assert.deepEqual(await phone.evaluate<string[]>("window.__errors"), [], `${phone.name}'s phone`);
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  for (const ws of sockets) ws.close();
  await Promise.all(sites.map((site) => site.close()));
  await worker.dispose();
}
if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
