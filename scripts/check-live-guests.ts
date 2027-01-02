/**
 * check:live-guests. The guests of a Live session, for whoever may end it: the ••• row with its count, the list, Remove
 * and Reset code, through the real Worker on three phones, each its own headless Chrome.
 *
 * Lee, a plain member, leads. Mo is a plain follower who is made an admin and then the backup. Ada is the band's admin.
 * Guests join through the setlist's code as their phones do, straight to the API. Each case starts a session of its
 * own, so `ONLY=L1,L3` runs any of them alone. `SEED=<n>` replays L1's made-up names. `SHOTS=<folder>` keeps L6's screenshots.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { passwordKey } from "../src/password.ts";
import { newId, ok, Phone as Caller, startApi, type Reply } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { settle } from "./settle.ts";

type Gig = { bandId: string; gigId: string };
type Guest = { passId: string; name: string; joinedAt: number | null; here: boolean };

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const SEED = Number(process.env.SEED ?? Date.now() % 1_000_000);
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const WIDTHS = [360, 390, 768, 1024, 1280];
const MANY = 34;
const MARKUP = `<b id="hit">Zoe</b> & "Al"`;
const REMOVED = "Removed. To keep them out, reset the code.";
const ASKS_RESET = "The printed code stops working. Guests already here stay.";
const NOTE = "Bandmates open this setlist. Anyone else can follow along while you play it Live.";

const only = process.env.ONLY?.split(",");
let failed = 0;
let cleanUp: () => Promise<void> = async () => {};
async function check(name: string, run: () => Promise<string | void>) {
  if (only && !only.some((id) => name.startsWith(`${id} `))) return;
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

let apiBase = "";
const sites: Site[] = await Promise.all(["lee", "mo", "ada"].map((who) => openSite(root, `check-live-guests-${who}`, () => apiBase)));
// Every phone opens the first site's address, so the Worker has the one origin a real one has.
const origin = sites[0].origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

async function player(name: string, handle: string) {
  const made = await passwordPlayer(base, origin, name, handle);
  return Object.assign(made, { post: async (path: string, body: object) => ok((await made.call(path, body, { "X-Song-Shape": "chordpro" })) as Reply, `${name}: ${path}`) });
}
type Player = Awaited<ReturnType<typeof player>>;

// ---- what a phone shows -----------------------------------------------------------------------------------------

const MENU = `document.querySelector("[data-stage-menu]")`;
const ROW = `document.querySelector('[data-stage-menu] [data-stage="guests"]')`;
const SHEET = `document.querySelector("[data-live-guests]")`;
const CODE = `document.querySelector(".shared-setlist-open")`;
const guestRow = (name: string) => `[...(${SHEET}?.querySelectorAll("[data-guest]") ?? [])].find((li) => li.querySelector("[data-guest-name]").textContent === ${js(name)})`;
const button = (text: string, scope: string) => `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled)`;
const says = (words: string, scope: string) => `[...(${scope}?.querySelectorAll("p") ?? [])].some((p) => p.textContent.trim() === ${js(words)})`;

async function phoneOn(site: Site, name: string) {
  await appPage(site);
  await site.send("Network.enable");
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const until = (expression: string, what: string, ms = 10_000) => waitFor(`${name}'s phone: ${what}`, ms, () => has(expression));
  const tap = async (target: string, what: string) => {
    await until(target, what);
    await evaluate(`${target}.click()`);
  };
  const load = async (url: string) => {
    await site.send("Page.navigate", { url });
    await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app", 20_000);
  };
  const strip = () => evaluate<string>(`document.querySelector(".gig-strip")?.dataset.strip ?? ""`);
  const phone = {
    site, name, evaluate, has, until, tap, strip,
    offline: (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    size: (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: px < 700 ? 780 : px === 768 ? 1024 : 800, deviceScaleFactor: 1, mobile: px < 1100 }),
    async escape() {
      for (const type of ["keyDown", "keyUp"]) await site.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    },
    async signIn(who: Player) {
      await load(`${origin}/#/songs`);
      const post = (path: string, body: object) =>
        evaluate<{ status: number; body: { salt: string } }>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
      const { salt } = (await post("/api/auth/password/salt", { handle: who.handle })).body;
      assert.equal((await post("/api/auth/password/sign-in", { handle: who.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, `${who.name} signs in`);
      await evaluate(`(window.__old = true, localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)}), location.reload())`);
      await until(`!window.__old && document.querySelector(".shell-header")`, "the app, signed in", 20_000);
      // Every /api call is noted. `__answer` may stand in for the server on a path, and `__hold` keeps its answers back.
      await evaluate(`(() => {
        const real = window.fetch;
        window.__asked = []; window.__answer = {}; window.__hold = {}; window.__held = [];
        window.fetch = async (input, init) => {
          const path = String(input);
          if (path.startsWith("/api/")) __asked.push(path);
          const stand = __answer[path];
          if (stand) return new Response(JSON.stringify(stand.body), { status: stand.status, headers: { "content-type": "application/json" } });
          const held = __hold[path];
          const reply = await real(input, init);
          if (held) { __held.push(path); await held.promise; }
          return reply;
        };
      })()`);
    },
    async into(gig: Gig) {
      await evaluate(`location.hash = ${js(`#/gig/${gig.bandId}/${gig.gigId}/0`)}`);
      let looked = 0;
      await waitFor(`${name}'s phone in the session`, 25_000, async () => {
        if (Date.now() - looked > 2_000) {
          looked = Date.now();
          await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
        }
        await evaluate(`(${button("Dot only", "document")} ?? ${button("Live", `document.querySelector(".gig-strip")`)})?.click()`);
        return ["leading", "syncing", "waiting", "synced"].includes(await strip());
      });
      await until(`document.querySelector(".live-nav")`, "the gig's sheet");
    },
    async menu() {
      if (await has(MENU)) return;
      const more = `document.querySelector('[data-stage="more"]')`;
      await until(`${more} || document.querySelector("[data-stage-handle]")`, "••• or the drawer");
      if (!(await has(more))) await tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle");
      await tap(more, "•••");
      await until(MENU, "the menu");
    },
    async guests() {
      await phone.menu();
      await tap(ROW, "the Guests row");
      await until(SHEET, "the Guests sheet");
    },
    names: () => evaluate<string[]>(`[...document.querySelectorAll("[data-live-guests] [data-guest-name]")].map((el) => el.textContent)`),
    /** Show code for the band's setlist, from Setlists, and the link under it. */
    async showCode(key: string) {
      await evaluate(`location.hash = ${js(`#/setlists?band=${key.split("/")[0]}`)}`);
      await tap(`document.querySelector(${js(`.shared-setlists[data-ready=true] .shared-setlist-row[data-key="${key}"]`)})`, "the setlist's row");
      await tap(button("Show code", CODE), "Show code");
      await until(`${CODE}.querySelector(".codes-link")`, "the code");
    },
    link: () => evaluate<string>(`${CODE}?.querySelector(".codes-link")?.textContent.trim() ?? ""`),
  };
  return phone;
}

/** Names as people type them and as they never should: markup, quotes, right-to-left, emoji, long words, single letters. */
function madeUpNames(seed: number, count: number): string[] {
  let state = seed || 1;
  const next = (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
  const parts = ["Zoe", "<i>", "</i>", "&amp;", "&", `"`, "'", "مريم", "דנה", "李雷", "🎸", "👩‍🎤", "Ólafur", "O’Neil", "{x}", "${y}", "\\n", "%20", "W".repeat(18), "ij", "<img src=x onerror=alert(1)>", "-", "null", "0", "__proto__"];
  return Array.from({ length: count }, (_, i) => `${i} ${Array.from({ length: 1 + next(3) }, () => parts[next(parts.length)]).join(next(2) ? " " : "")}`.slice(0, 40));
}

try {
  const [ada, lee, mo] = await Promise.all([["Ada Lowe", "adalowe"], ["Lee Orr", "leeorr"], ["Mo Diaz", "modiaz"]].map(([name, handle]) => player(name, handle)));
  const bandId = (await ada.post("/api/bands/create", { name: "The Late Shift" })).bandId as string;
  const invite = (await ada.post("/api/codes", { kind: "band", bandId })).code as string;
  for (const who of [lee, mo]) await who.post("/api/bands/join", { code: invite });
  const chordpro = ["{title: Porch Light Waltz}", "{artist: The Late Shift}", "{key: G}", "{tempo: 92}", "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 24 }, () => "[G]amber [D]bicycle [C]canvas"), "{end_of_verse}"].join("\n");
  const songIds = [(await ada.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null })).songId as string];
  const setlistId = (await ada.post("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds, tags: [], choice: "public", localId: null })).setlistId as string;
  const codeOf = async () => (await ada.post("/api/codes", { kind: "band-setlist", bandId, setlistId })).code as string;

  const phones = await Promise.all(sites.map((site, i) => phoneOn(site, ["Lee", "Mo", "Ada"][i])));
  const [leePhone, moPhone, adaPhone] = phones;
  await Promise.all([leePhone.signIn(lee), moPhone.signIn(mo), adaPhone.signIn(ada)]);

  let session: Gig | null = null;
  cleanUp = async () => {
    for (const phone of phones) {
      await phone.offline(false);
      await phone.evaluate(`(window.__answer = {}, Object.values(window.__hold).forEach((held) => held.resolve()), window.__hold = {}, window.__held = [], true)`);
    }
    if (session) await ada.post("/api/bands/gig/end", session).catch(() => {});
    session = null;
    for (const phone of phones) {
      await phone.evaluate(`(location.hash = "#/songs", document.dispatchEvent(new Event("visibilitychange")), true)`);
      await phone.until(`!${button("Live", `document.querySelector(".gig-strip")`)}`, "the old offer to go").catch(() => {});
    }
  };
  const live = async (joining = [leePhone]) => {
    const gigId = newId("gig");
    const date = new Date();
    const today = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    await lee.post("/api/bands/gig/go-live", { bandId, gigId, setlistId, date: today, lineup: [lee, mo, ada].map((who) => who.userId) });
    session = { bandId, gigId };
    const gig = session;
    await Promise.all(joining.map((phone) => phone.into(gig)));
    return gig;
  };
  /** Someone outside the band scans the code with no account and types a name. */
  const scan = async (code: string, name: string) => {
    const guest = new Caller(base);
    const claimKey = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
    return { guest, reply: (await guest.call("/api/guest/setlist/join", { code, name, claimKey }, { origin })) as Reply };
  };
  const join1 = async (code: string, name: string) => {
    const { guest, reply } = await scan(code, name);
    ok(reply, `${name} joins`);
    return guest;
  };
  const onServer = async (gig: Gig) => ((await ada.post("/api/bands/gig/guests", gig)).guests as Guest[]).map((guest) => guest.name);

  await check("L1 the leader's ••• counts the guests, and the list shows every one of them by the name they typed", async () => {
    const gig = await live();
    const code = await codeOf();
    const names = [MARKUP, ...Array.from({ length: MANY - 1 }, (_, i) => `Guest ${i + 1}`)];
    for (const name of names) await join1(code, name);
    await leePhone.menu();
    await leePhone.until(`${ROW}?.textContent.trim() === ${js(`Guests · ${MANY}`)}`, `the row with ${MANY}`);
    await leePhone.guests();
    assert.deepEqual(await leePhone.names(), names, "the list, in the order they came");
    assert.equal(await leePhone.has(`document.querySelector("#hit")`), false, "a name with markup makes no element");
    const reach = `(() => {
      const unseen = [];
      for (const row of ${SHEET}.querySelectorAll("[data-guest]")) {
        row.scrollIntoView({ block: "nearest" });
        for (const el of [row.querySelector("[data-guest-name]"), row.querySelector("button")]) {
          const box = el.getBoundingClientRect();
          const top = document.elementFromPoint(box.left + Math.min(box.width, 20) / 2, box.top + box.height / 2);
          if (box.left < 0 || box.right > innerWidth || !el.contains(top)) unseen.push(row.querySelector("[data-guest-name]").textContent);
        }
      }
      return [...new Set(unseen)];
    })()`;
    assert.deepEqual(await leePhone.evaluate<string[]>(reach), [], "every guest and their Remove can be scrolled to");
    // Nobody touches the phone: the open sheet finds the next guest by itself.
    await join1(code, "Late Lou");
    await leePhone.until(guestRow("Late Lou"), "a guest who came while the sheet was open", 14_000);
    assert.equal((await onServer(gig)).length, MANY + 1, "as many as the server has");

    const made = madeUpNames(SEED, 520);
    await leePhone.escape();
    await leePhone.until(`!${SHEET}`, "Escape to close the sheet");
    const body = { guests: made.map((name, i) => ({ passId: `pass_${i}`, name, joinedAt: i, here: i % 2 === 0 })) satisfies Guest[] };
    await leePhone.evaluate(`(window.__answer["/api/bands/gig/guests"] = ${js({ status: 200, body })}, true)`);
    await leePhone.guests();
    await leePhone.until(`${SHEET}.querySelectorAll("[data-guest]").length === 520`, "520 guests");
    assert.deepEqual(await leePhone.names(), made, `SEED=${SEED}: each name shows as it was typed`);
    assert.deepEqual(await leePhone.evaluate<string[]>(reach), [], `SEED=${SEED}: each can be scrolled to`);
    assert.equal(await leePhone.evaluate<number>(`${SHEET}.querySelectorAll("[data-guest-name] *").length`), 0, `SEED=${SEED}: no name makes an element`);
    return `${MANY + 1} joined, 520 made-up names, SEED=${SEED}`;
  });

  await check("L2 Remove takes one guest off the list, a refused one keeps the row with words, and no signal offers Retry", async () => {
    const gig = await live([leePhone]);
    const code = await codeOf();
    for (const name of ["Ana", "Ben", "Cy"]) await join1(code, name);
    await leePhone.guests();
    await leePhone.until(guestRow("Cy"), "the three guests");

    // A list the server sent before the Remove lands after it. It must not put the guest back.
    await leePhone.evaluate(`(() => { const held = {}; held.promise = new Promise((done) => (held.resolve = done)); __hold["/api/bands/gig/guests"] = held; })()`);
    await leePhone.until(`window.__held.length === 1`, "the sheet to ask again by itself", 14_000);
    await leePhone.tap(`${guestRow("Ben")}?.querySelector("button:not([disabled])")`, "Remove for Ben");
    await leePhone.until(`!(${guestRow("Ben")})`, "Ben to go");
    await leePhone.until(says(REMOVED, SHEET), "the words about the code");
    await leePhone.evaluate(`(__hold["/api/bands/gig/guests"].resolve(), delete __hold["/api/bands/gig/guests"], new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 300)))))`);
    assert.deepEqual([await leePhone.names(), await onServer(gig)], [["Ana", "Cy"], ["Ana", "Cy"]], "an older list does not bring Ben back");
    assert.equal(await leePhone.has(`document.querySelector("[role=alertdialog]")`), false, "Remove asks nothing first");

    const path = "/api/bands/gig/guests/remove";
    await leePhone.evaluate(`(window.__answer[${js(path)}] = { status: 403, body: { error: "not-allowed" } }, true)`);
    // Written down as it happens: the next list would bring a dropped row back before the names are read.
    await leePhone.evaluate(`(window.__anaWent = false, new MutationObserver(() => { if (!(${guestRow("Ana")})) window.__anaWent = true; }).observe(document.body, { childList: true, subtree: true, characterData: true }), true)`);
    await leePhone.tap(`${guestRow("Ana")}?.querySelector("button:not([disabled])")`, "Remove for Ana");
    await leePhone.until(`${SHEET}.querySelector("[role=alert]")?.textContent.trim() === "Only the leader, the backup or a band admin can do that."`, "the words for a refused Remove");
    assert.deepEqual([await leePhone.names(), await leePhone.has(says(REMOVED, SHEET))], [["Ana", "Cy"], false], "the row stays and nothing says Removed");
    assert.equal(await leePhone.has("window.__anaWent"), false, "the row never left the list, not even until the next one came");

    // The server took Cy out and only its answer was lost: the words stand while Cy is listed, and go once Cy has.
    await leePhone.evaluate(`(window.__answer[${js(path)}] = { status: 503, body: {} }, true)`);
    await leePhone.tap(`${guestRow("Cy")}?.querySelector("button:not([disabled])")`, "Remove for Cy");
    await leePhone.until(`${guestRow("Cy")} && ${SHEET}.querySelector("[role=alert]")?.textContent.trim() === "No answer yet. Check your signal and tap Remove again."`, "the words for a Remove with no answer");
    const cy = ((await ada.post("/api/bands/gig/guests", gig)).guests as Guest[]).find((guest) => guest.name === "Cy")!;
    await ada.post(path, { ...gig, passId: cy.passId });
    await leePhone.until(`!(${guestRow("Cy")})`, "the sheet to find Cy gone by itself", 14_000);
    assert.equal(await leePhone.has(`${SHEET}.querySelector("[role=alert]")`), false, "the words go with the guest they were about");
    await leePhone.evaluate(`(delete window.__answer[${js(path)}], true)`);

    await leePhone.escape();
    await leePhone.until(`!${SHEET}`, "Escape to close the sheet");
    await leePhone.offline(true);
    await leePhone.guests();
    await leePhone.until(button("Retry", SHEET), "Retry with no signal");
    assert.equal(await leePhone.has(says("No guests yet.", SHEET)), false, "no signal is not no guests");
    await leePhone.offline(false);
    await leePhone.tap(button("Retry", SHEET), "Retry");
    await leePhone.until(`${guestRow("Ana")} && !${button("Retry", SHEET)}`, "the list, once back");
  });

  await check("L3 Reset code asks once, from the Guests sheet and from the code sheet, and the next code is a new one", async () => {
    const gig = await live([leePhone]);
    const first = await codeOf();
    await join1(first, "Ana");
    await leePhone.guests();
    await leePhone.until(guestRow("Ana"), "Ana");
    await leePhone.tap(button("Reset code", SHEET), "Reset code");
    await leePhone.until(says(ASKS_RESET, SHEET), "the question");
    assert.equal(await codeOf(), first, "asking resets nothing");
    await leePhone.tap(button("Keep code", SHEET), "Keep code");
    await leePhone.until(`!(${says(ASKS_RESET, SHEET)})`, "the question to go");
    assert.equal(await codeOf(), first, "Keep code keeps it");
    await leePhone.tap(button("Reset code", SHEET), "Reset code again");
    await leePhone.until(says(ASKS_RESET, SHEET), "the question again");
    await leePhone.tap(button("Reset code", SHEET), "the answer");
    await leePhone.until(says("Code reset. Show code gives the new one.", SHEET), "the words after");
    assert.notEqual((await scan(first, "Dee")).reply.status, 200, "the printed code lets nobody in");
    assert.deepEqual([await leePhone.names(), await onServer(gig)], [["Ana"], ["Ana"]], "Ana stays");
    await leePhone.escape();
    await leePhone.until(`!${SHEET}`, "Escape to close the sheet");

    await leePhone.showCode(`${bandId}/${setlistId}`);
    const second = await leePhone.link();
    assert.ok(second && !second.endsWith(first), "Show code gives another code after the reset");
    await leePhone.tap(button("Reset code", CODE), "Reset code on the code sheet");
    await leePhone.until(says(ASKS_RESET, CODE), "the question on the code sheet");
    await leePhone.tap(button("Reset code", CODE), "the answer on the code sheet");
    await waitFor("a new code on the code sheet", 8_000, async () => {
      const now = await leePhone.link();
      return now && now !== second;
    });
    await leePhone.until(says("Code reset. The code above is the new one.", CODE), "the words on the code sheet");
    assert.notEqual((await scan(second.split("/c/")[1], "Eve")).reply.status, 200, "the code that was on screen lets nobody in");
    ok((await scan((await leePhone.link()).split("/c/")[1], "Fay")).reply, "the code on screen now lets a guest in");
    assert.deepEqual(await onServer(gig), ["Ana", "Fay"], "the guests after both resets");
  });

  await check("L4 a plain follower gets no Guests row and no Reset code; any admin and the backup get both", async () => {
    const gig = await live([leePhone, moPhone, adaPhone]);
    await join1(await codeOf(), "Ana");
    const LIST = "/api/bands/gig/guests";
    const reopen = async () => {
      if (await moPhone.has(MENU)) await moPhone.escape();
      await moPhone.until(`!${MENU}`, "the menu closed");
      await moPhone.evaluate(`(window.__asked = [], true)`);
      await moPhone.menu();
    };
    await reopen();
    // The server has refused this phone by the time the row's absence is read.
    await moPhone.until(`window.__asked.includes(${js(LIST)})`, "the ask");
    const refused = await mo.call(LIST, gig);
    assert.equal(refused.status, 403, "the server refuses a plain follower");
    await moPhone.evaluate(`new Promise((done) => setTimeout(done, 1000))`);
    assert.deepEqual([await moPhone.has(ROW), await moPhone.has(SHEET)], [false, false], "a follower's menu has no Guests");

    await ada.post("/api/bands/make-admin", { bandId, userId: mo.userId });
    await reopen();
    await moPhone.until(`${ROW}?.textContent.trim() === "Guests · 1"`, "the row for a second admin");
    await ada.post("/api/bands/remove-admin", { bandId, userId: mo.userId });

    await adaPhone.guests();
    await adaPhone.until(`${guestRow("Ana")}?.querySelector("button") && ${button("Reset code", SHEET)}`, "the admin's Remove and Reset code");

    await leePhone.menu();
    await leePhone.tap(`document.querySelector('[data-stage="change-backup"]')`, "Change backup");
    await leePhone.tap(`document.querySelector('[data-stage-backup=${js(mo.userId)}]')`, "Mo");
    await waitFor("the server to hold Mo as the backup", 8_000, async () => (await mo.call(LIST, gig)).status === 200);
    await reopen();
    await moPhone.guests();
    await moPhone.until(`${guestRow("Ana")}?.querySelector("button") && ${button("Reset code", SHEET)}`, "the backup's Remove and Reset code");
    // The lead moves on while the sheet is open: the next ask is refused, and the names go with it.
    await leePhone.menu();
    await leePhone.tap(`document.querySelector('[data-stage="change-backup"]')`, "Change backup");
    await leePhone.tap(`document.querySelector('[data-stage-backup=""]')`, "No backup");
    await moPhone.until(`!${guestRow("Ana")} && !${button("Reset code", SHEET)} && ${SHEET}?.querySelector("[role=alert]")`, "the names to go once Mo is not the backup", 16_000);

    await moPhone.evaluate(`(window.__asked = [], true)`);
    await moPhone.showCode(`${bandId}/${setlistId}`);
    await moPhone.until(`window.__asked.includes(${js(LIST)})`, "the code sheet to ask who may");
    await moPhone.evaluate(`new Promise((done) => setTimeout(done, 1000))`);
    assert.equal(await moPhone.has(button("Reset code", CODE)), false, "a follower's code sheet has no Reset code");
    await adaPhone.showCode(`${bandId}/${setlistId}`);
    await adaPhone.until(button("Reset code", CODE), "the admin's code sheet has Reset code");
  });

  await check("L5 the code sheet says guests can follow along, above the code, and the old words are gone", async () => {
    await adaPhone.showCode(`${bandId}/${setlistId}`);
    const seen = await adaPhone.evaluate<{ note: boolean; above: boolean; old: boolean }>(`(() => {
      const note = [...${CODE}.querySelectorAll("p")].find((p) => p.textContent.trim() === ${js(NOTE)});
      const qr = ${CODE}.querySelector(".codes-qr");
      return { note: !!note, above: !!note && !!(note.compareDocumentPosition(qr) & Node.DOCUMENT_POSITION_FOLLOWING), old: ${CODE}.textContent.includes("Only members of") };
    })()`);
    assert.deepEqual(seen, { note: true, above: true, old: false });
  });

  await check("L6 at 360 to 1280 px, light and dark, the sheets fit, controls are 44 px, and the Guests row covers none of the chart", async () => {
    await live();
    const code = await codeOf();
    for (const name of ["Ana", MARKUP, "Wolfeschlegelsteinhausenbergerdorffabcde", "Cy", "Dee", "Eli", "Fay", "Gil", "Hal", "Ivy", "Jo", "Kai"]) await join1(code, name);
    await leePhone.site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    const fits = (scope: string) => leePhone.evaluate<string[]>(`(() => {
      const bad = [];
      if (document.documentElement.scrollWidth > innerWidth) bad.push("the page scrolls sideways");
      for (const el of ${scope}.querySelectorAll("button, p, h2, [data-guest-name]")) {
        el.scrollIntoView({ block: "center" });
        const box = el.getBoundingClientRect();
        const what = el.textContent.trim().slice(0, 24);
        if (box.left < 0 || box.right > innerWidth + 0.5) bad.push(what + " runs off the side");
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline") bad.push(what + " is cut off");
        if (el.tagName === "BUTTON" && (box.height < 44 || box.width < 44)) bad.push(what + " is " + box.width + " by " + box.height);
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        if (!el.contains(top)) bad.push(what + " is covered by " + top?.className);
      }
      return bad;
    })()`);
    const shot = async (name: string) => {
      if (!SHOTS) return;
      const { data } = await leePhone.site.send("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
    };
    const themed = async (what: string, px: number, ready: string, scope: string) => {
      for (const theme of ["stage", "day"]) {
        await leePhone.evaluate(`(document.documentElement.dataset.theme = ${js(theme)}, true)`);
        await settle(leePhone.evaluate, ready);
        assert.deepEqual(await fits(scope), [], `${what} at ${px} px, ${theme}`);
        await shot(`${what}-${px}-${theme}`);
      }
    };
    try {
      for (const px of WIDTHS) {
        await leePhone.size(px);
        assert.equal(await leePhone.has(`document.querySelector('[data-stage="guests"], [data-live-guests]')`), false, `at ${px} px nothing about guests is on the stage while ••• is closed`);
        await leePhone.menu();
        await leePhone.until(`${ROW}?.textContent.trim() === "Guests · 12"`, "the row with 12");
        await settle(leePhone.evaluate, "[data-stage-menu]");
        const over = await leePhone.evaluate<{ inside: boolean; taller: number; tall: number }>(`(() => {
          const menu = ${MENU}, row = ${ROW}, box = row.getBoundingClientRect(), all = menu.getBoundingClientRect();
          const inside = box.top >= all.top && box.bottom <= all.bottom + 0.5 && box.left >= all.left && box.right <= all.right + 0.5;
          row.style.display = "none";
          const taller = all.height - menu.getBoundingClientRect().height;
          row.style.display = "";
          return { inside, taller, tall: box.height };
        })()`);
        assert.ok(over.inside && over.tall >= 44 && over.taller <= over.tall + 8, `at ${px} px the row sits inside the menu and adds at most one row to it (${js(over)})`);
        await themed("menu", px, "[data-stage-menu]", MENU);
        await leePhone.guests();
        await leePhone.until(guestRow("Kai"), "the guests");
        await leePhone.tap(button("Reset code", SHEET), "Reset code");
        await leePhone.until(says(ASKS_RESET, SHEET), "the question");
        await themed("guests", px, "[data-live-guests]", SHEET);
        await leePhone.escape();
        await leePhone.until(`!${SHEET}`, "Escape to close the sheet");
        if (await leePhone.has(MENU)) await leePhone.escape();
        await leePhone.until(`!${MENU}`, "Escape to close the menu");
      }
      await leePhone.showCode(`${bandId}/${setlistId}`);
      await leePhone.until(button("Reset code", CODE), "Reset code on the code sheet");
      for (const px of WIDTHS) {
        await leePhone.size(px);
        await themed("code", px, ".shared-setlist-open", `${CODE}.querySelector("[data-band-code]")`);
      }
    } finally {
      await leePhone.evaluate(`(document.documentElement.dataset.theme = "stage", true)`);
      await leePhone.site.send("Emulation.setEmulatedMedia", { features: [] });
      await leePhone.size(390);
    }
  });

  for (const phone of phones) {
    const errors = await phone.evaluate<string[]>("window.__errors");
    if (errors.length > 0) {
      failed += 1;
      console.log(`FAIL no page errors on ${phone.name}'s phone: ${js(errors)}`);
    }
  }
} finally {
  await Promise.all(sites.map((site) => site.close()));
  await worker.dispose();
}
console.log(failed ? `${failed} failed` : "all ok");
process.exit(failed ? 1 : 0);
