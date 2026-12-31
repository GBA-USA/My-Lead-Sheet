/**
 * Backup on the timer: a phone that stays open, visible, signed in and idle pulls what another device saved on the next
 * 60 s tick, with no reload and no tab switch. Hidden with nothing changed, signed out, or with its session ended, the
 * tick sends nothing. A tick that can't reach the server says so, and the next one pulls again. Hiding still sends what
 * changed with keepalive, and nothing when nothing changed. The network is a mock API in this script that keeps rows by
 * rev, as the Worker does, and counts every /api/backup request from the page.
 * The first case waits for the app's own timer; after it the page's one-minute timers run only when a case fires them.
 */
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { existingPhoneScript } from "./app-page.ts";
import { openSite } from "./chrome.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const settle = (ms = 100) => new Promise((done) => setTimeout(done, ms));
const USER = "u-tick";
const ACCOUNT = { userId: USER, handle: "tick", displayName: "Tick Check", ways: [] };
const TICK_MS = 60_000;

interface Change {
  key: string;
  kind: string;
  value: string | null;
  base: number;
}
interface Row {
  key: string;
  kind: string;
  value: string | null;
  rev: number;
}
interface Seen {
  keepalive: boolean;
  keys: string[];
}
/** The page's backup requests, in order. The other device's own requests are not in it. */
const seen: Seen[] = [];
let lastAt = 0;
/** What the server says to the page: signed in, 401 to everything, or 503 to everything. */
let session: "live" | "over" | "down" = "live";
const stored = new Map<string, Row>();
let rev = 0;
const server = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    const path = new URL(request.url ?? "/", "http://mock").pathname;
    const other = request.headers["x-check-other-device"] === "1";
    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(js(body));
    };
    const backup = path === "/api/backup" && request.method === "POST";
    const body = backup ? (JSON.parse(Buffer.concat(chunks).toString("utf8")) as { since: number; changes: Change[] }) : { since: 0, changes: [] };
    if (backup && !other) {
      seen.push({ keepalive: request.headers["x-check-keepalive"] === "1", keys: body.changes.map((change) => change.key) });
      lastAt = Date.now();
    }
    if (session === "over" && !other) return reply(401, { error: "signed-out" });
    if (session === "down" && !other) return reply(503, { error: "down" });
    if (path === "/api/me") return reply(200, { account: ACCOUNT });
    if (!backup) return reply(404, { error: "not-found" });
    for (const { key, kind, value, base } of body.changes) if ((stored.get(key)?.rev ?? 0) === base) stored.set(key, { key, kind, value, rev: (rev += 1) });
    // As the Worker counts: the rows with a value, by kind. The app says Backed up once these match its own.
    const counts: Record<string, number> = {};
    for (const row of stored.values()) if (row.value !== null) counts[row.kind] = (counts[row.kind] ?? 0) + 1;
    const sent = new Set(body.changes.map((change) => change.key));
    reply(200, { rev, rows: [...stored.values()].filter((row) => row.rev > body.since || sent.has(row.key)), counts });
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
const mockBase = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

let failures = 0;
const results: string[] = [];
async function test(name: string, run: () => Promise<string[]>) {
  let problems: string[];
  try {
    problems = await run();
  } catch (error) {
    problems = [error instanceof Error ? error.message : String(error)];
  }
  if (problems.length > 0) failures += 1;
  results.push(`${problems.length ? "FAIL" : "ok  "} ${name}${problems.length ? `: ${problems.join("; ")}` : ""}`);
  console.log(results.at(-1));
}

const site = await openSite(root, "check-backup-periodic-pull", () => mockBase);
try {
  await site.send("Page.enable");
  await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  // Each fetch carries its keepalive flag to the mock. The page's one-minute timers are kept in __ticks, and stop running
  // on their own once "check-by-hand" is set. __turns counts the visibilitychange and pagehide events the page gets, and
  // __flying the backup requests it has not heard back on.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__turns = 0; window.__flying = 0; window.__ticks = new Map();
      document.addEventListener("visibilitychange", () => (__turns += 1), true);
      addEventListener("pagehide", () => (__turns += 1), true);
      const realFetch = window.fetch.bind(window);
      window.fetch = (input, init = {}) => {
        const headers = new Headers(init.headers);
        headers.set("x-check-keepalive", init.keepalive ? "1" : "0");
        const sent = realFetch(input, { ...init, headers });
        if (String(input).includes("/api/backup")) {
          __flying += 1;
          const landed = () => (__flying -= 1);
          sent.then(landed, landed);
        }
        return sent;
      };
      const realSet = window.setInterval.bind(window), realClear = window.clearInterval.bind(window);
      window.setInterval = (run, ms, ...rest) => {
        if (ms !== ${TICK_MS}) return realSet(run, ms, ...rest);
        const id = realSet(() => sessionStorage.getItem("check-by-hand") === null && run(), ms);
        __ticks.set(id, run);
        return id;
      };
      window.clearInterval = (id) => (__ticks.delete(id), realClear(id));`,
  });
  const until = async (expression: string, what: string, ms = 30_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle()) if (await site.evaluate<boolean>(expression)) return;
    const screen = await site.evaluate<string>("document.readyState + ', ' + JSON.stringify((document.body?.innerText ?? '').slice(0, 200))");
    throw new Error(`timed out waiting for ${what}; the page is ${screen}`);
  };
  /** Waits until the page has an answer to every backup request and none has reached the mock for a second. */
  const quiet = async () => {
    for (const end = Date.now() + 30_000; Date.now() < end; await settle())
      if ((await site.evaluate<number>("__flying")) === 0 && Date.now() - lastAt > 1000) return;
    throw new Error("the page's backup requests never went quiet");
  };
  const loaded = async () => {
    await until(`!!document.querySelector(".shell-header")`, "the app");
    // The app syncs more than once as it starts (launch, then the account's answer), so wait them all out.
    await settle(2000);
    await quiet();
  };
  const reload = async () => {
    await site.evaluate("window.__leaving = true");
    await site.send("Page.reload");
    await until("window.__leaving === undefined", "the reload");
    await loaded();
  };
  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
  await loaded();
  const signInHere = () =>
    site.evaluate(`(() => {
      localStorage.removeItem("leadSheetsSessionEnded");
      localStorage.setItem("leadSheetsSignedIn", ${js(USER)});
      localStorage.setItem("leadSheetsBackupV2", JSON.stringify({ account: ${js(USER)}, pulled: 0, synced: {}, at: null }));
    })()`);
  // An existing player's phone: its 15 songs are the account's own, and the first backups send them up.
  await site.evaluate(await existingPhoneScript());
  /** Every song on the phone but the other device's, as stored. */
  const ownSongs = () => site.evaluate<string>(`JSON.stringify(JSON.parse(localStorage.getItem("leadSheetsLibraryV2")).songs.filter((song) => song.id !== 900))`);
  const fifteen = await ownSongs();
  if ((JSON.parse(fifteen) as unknown[]).length !== 15) throw new Error(`the phone starts with ${(JSON.parse(fifteen) as unknown[]).length} songs, want 15`);
  await signInHere();
  await reload();
  if (seen.length === 0) throw new Error("the first backup never reached the mock");
  // The first sync makes the 15 the account's own; the next one backs them up.
  await reload();
  const sentUp = [...stored.values()].filter((row) => row.key.startsWith("leadSheetsSong.") && row.value !== null).length;
  if (sentUp !== 15) throw new Error(`the account's backup holds ${sentUp} songs after the first launches, want the phone's 15`);

  const NEW_SONG = 900;
  const songKey = `leadSheetsSong.${NEW_SONG}`;
  const shape = await site.evaluate<object>(`JSON.parse(localStorage.getItem("leadSheetsLibraryV2")).songs[1]`);
  if (!shape) throw new Error("the phone has no song to copy the other device's from");
  /** The other device saves this title for the song and backs it up, over the same API. */
  const otherDeviceSaves = async (title: string) => {
    const change = { key: songKey, kind: "song", value: js({ item: { ...shape, id: NEW_SONG, title } }), base: stored.get(songKey)?.rev ?? 0 };
    const answer = await fetch(`${mockBase}/api/backup`, { method: "POST", headers: { "x-check-other-device": "1" }, body: js({ since: rev, changes: [change] }) });
    if (!answer.ok || stored.get(songKey)?.value !== change.value) throw new Error(`the other device's save got ${answer.status}`);
  };
  const heldTitle = () => site.evaluate<string | null>(`JSON.parse(localStorage.getItem("leadSheetsLibraryV2")).songs.find((song) => song.id === ${NEW_SONG})?.title ?? null`);
  const onScreen = (title: string) => site.evaluate<boolean>(`document.body.innerText.includes(${js(title)})`);

  let n = 0;
  /** Saves a new value of one song's timing versions, as the song sheet does, and returns its key. */
  const save = async () => {
    n += 1;
    const key = `leadSheetsScrollVersions.${100 + n}`;
    await site.evaluate(`localStorage.setItem(${js(key)}, ${js(js({ versions: [{ name: `Take ${n}`, seconds: 150 }], selected: 0 }))})`);
    return key;
  };
  const hide = () =>
    site.evaluate(`(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    })()`);
  const show = () =>
    site.evaluate(`(() => {
      delete document.visibilityState;
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    })()`);
  const pagehide = () => site.evaluate(`dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`);
  /** What reached the mock because of `act`, once the page is quiet again. */
  const during = async (act: () => Promise<unknown>) => {
    const before = seen.length;
    await act();
    await settle(1000);
    await quiet();
    return seen.slice(before);
  };
  /** One minute passes: runs the page's one-minute timers once. */
  const tick = () =>
    during(async () => {
      if ((await site.evaluate<number>("[...__ticks.values()].map((run) => run()).length")) === 0) throw new Error("the page has no one-minute timer");
    });

  await test("open and idle: another device's new song arrives on the app's own 60 s tick, with no reload or tab switch", async () => {
    const title = "Song From The Other Phone";
    await site.evaluate("window.__samePage = true; __turns = 0");
    const visible = await site.evaluate<string>("document.visibilityState");
    const before = seen.length;
    await otherDeviceSaves(title);
    const early = await heldTitle();
    for (const end = Date.now() + TICK_MS + 5000; Date.now() < end && (await heldTitle()) === null;) await settle(250);
    // A pull that changes the library is followed by one more sync 0.8 s later (useShareFollow), as on a tab switch.
    await settle(1000);
    await quiet();
    const [held, shown] = [await heldTitle(), await onScreen(title)];
    const same = await site.evaluate<boolean>("window.__samePage === true && __turns === 0");
    const got = seen.slice(before);
    const problems: string[] = [];
    if (visible !== "visible") problems.push(`the page is ${visible}, want visible`);
    if (early !== null) problems.push("the song was there before the tick");
    if ((await ownSongs()) !== fifteen) problems.push("the phone's own 15 songs changed");
    if (held !== title) problems.push(`after ${TICK_MS / 1000 + 5} s the phone holds ${js(held)}, want ${js(title)}`);
    if (!shown) problems.push("the song is not on the Songs screen");
    if (!same) problems.push("the page reloaded or its visibility changed");
    if (got.length < 1 || got.length > 2 || got.some((request) => request.keepalive || request.keys.length > 0))
      problems.push(`the tick sent ${js(got)}, want one plain request with no changes, and at most the follow's own after it`);
    return problems;
  });
  await site.evaluate(`sessionStorage.setItem("check-by-hand", "1")`);

  await test("open and idle: another device's edit of that song arrives on the next tick, and a tick with nothing new sends one request and changes nothing", async () => {
    const title = "Renamed On The Other Phone";
    await otherDeviceSaves(title);
    await tick();
    const [held, shown] = [await heldTitle(), await onScreen(title)];
    const library = await site.evaluate<string>(`localStorage.getItem("leadSheetsLibraryV2")`);
    const again = await tick();
    const problems: string[] = [];
    if (held !== title || !shown) problems.push(`holds ${js(held)}, on screen ${shown}, want ${js(title)}`);
    if (again.length !== 1 || again[0].keys.length > 0) problems.push(`the tick with nothing new sent ${js(again)}, want one request with no changes`);
    if ((await site.evaluate<string>(`localStorage.getItem("leadSheetsLibraryV2")`)) !== library) problems.push("the tick with nothing new changed the library");
    return problems;
  });

  await site.send("Network.enable");
  const signal = (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: !on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const outages = [
    { name: "no signal", reaches: 0, line: "Not backed up · can't reach the server", set: (out: boolean) => signal(!out) },
    { name: "server 503", reaches: 1, line: "Not backed up · the backup didn't go through", set: async (out: boolean) => void (session = out ? "down" : "live") },
  ];
  for (const { name, reaches, line, set } of outages) {
    await test(`${name}: an idle visible tick says the backup failed and changes nothing, and the next tick after it pulls again`, async () => {
      const title = `Saved After ${name}`;
      const status = () => site.evaluate<string>(`[...document.querySelectorAll('[role="status"]')].map((note) => note.innerText).find((text) => /back(ed|ing) up/i.test(text)) ?? "no backup line"`);
      const library = () => site.evaluate<string>(`localStorage.getItem("leadSheetsLibraryV2")`);
      await site.evaluate(`window.__samePage = true; __turns = 0; location.hash = "#/settings"`);
      try {
        await until(`document.body.innerText.includes("Backed up · ")`, "the backup line in Settings");
        const held = await library();
        await during(() => set(true));
        const before = await status();
        const failed = await tick();
        const [said, kept] = [await status(), (await library()) === held];
        // The browser's own "online" event syncs too, so the other device saves only once that is over: the tick alone can pull it.
        await during(() => set(false));
        await otherDeviceSaves(title);
        const early = await heldTitle();
        await tick();
        const [after, pulled] = [await status(), await heldTitle()];
        const problems: string[] = [];
        if (!before.startsWith("Backed up · ")) problems.push(`before the tick the line is ${js(before)}, want "Backed up · …"`);
        if (failed.length !== reaches || failed.some((request) => request.keys.length > 0)) problems.push(`the tick got ${js(failed)} to the server, want ${reaches} with no changes`);
        if (said !== line) problems.push(`after the tick the line is ${js(said)}, want ${js(line)}`);
        if (!kept) problems.push("the failed tick changed the library");
        if (early === title) problems.push("the song was there before the next tick");
        if (pulled !== title || !after.startsWith("Backed up · ")) problems.push(`the next tick holds ${js(pulled)} with the line ${js(after)}, want ${js(title)} and "Backed up · …"`);
        if (!(await site.evaluate<boolean>("window.__samePage === true && __turns === 0"))) problems.push("the page reloaded or its visibility changed");
        return problems;
      } finally {
        await set(false);
        await site.evaluate(`location.hash = "#/songs"`);
        await quiet();
      }
    });
  }

  await test("hidden: a tick with nothing changed here sends nothing, and one with a change sends it", async () => {
    await during(hide);
    await otherDeviceSaves("Saved While Hidden");
    const idle = await tick();
    const back = await during(show);
    const held = await heldTitle();
    await during(hide);
    const key = await save();
    const changed = await tick();
    await during(show);
    const problems: string[] = [];
    if (idle.length !== 0) problems.push(`idle hidden tick sent ${idle.length} requests, want 0`);
    if (back.length === 0 || held !== "Saved While Hidden") problems.push(`coming back sent ${back.length} requests and holds ${js(held)}`);
    if (changed.length !== 1 || !changed[0].keys.includes(key)) problems.push(`hidden tick with a change sent ${js(changed)}, want one request with ${key}`);
    return problems;
  });

  await test("hide and pagehide: each sends a change with keepalive, and nothing when nothing changed", async () => {
    const problems: string[] = [];
    for (const [name, leave] of [["hide", hide], ["pagehide", pagehide]] as const) {
      const key = await save();
      const flushed = await during(leave);
      const again = await during(leave);
      await during(show);
      if (flushed.length !== 1 || !flushed[0].keepalive || !flushed[0].keys.includes(key)) problems.push(`${name} sent ${js(flushed)}, want one keepalive request with ${key}`);
      if (again.length !== 0) problems.push(`${name} with nothing changed sent ${again.length} requests, want 0`);
    }
    return problems;
  });

  await test("session ended: after a sync gets the 401, no tick sends anything, visible or hidden, with a change waiting", async () => {
    session = "over";
    const last = await during(show);
    const ended = await site.evaluate<string | null>(`localStorage.getItem("leadSheetsSessionEnded")`);
    await save();
    const visible = await tick();
    await during(hide);
    const hidden = await tick();
    await during(show);
    const problems: string[] = [];
    if (last.length !== 1 || ended !== "1") problems.push(`the sync with the 401 sent ${last.length} requests and left the ended mark ${js(ended)}, want 1 and "1"`);
    if (visible.length !== 0 || hidden.length !== 0) problems.push(`later ticks sent ${visible.length} visible and ${hidden.length} hidden, want 0 and 0`);
    return problems;
  });

  await test("signed out: a tick on a visible page with a change sends nothing, and signed in again it sends the change", async () => {
    // A phone that may be used with no account, so the app itself is on screen and not the sign-in wall.
    await site.evaluate(`localStorage.setItem("leadSheetsAccountRequired", "0");
      ["leadSheetsSessionEnded", "leadSheetsSignedIn", "leadSheetsBackupV2"].forEach((key) => localStorage.removeItem(key))`);
    await reload();
    await save();
    const out = await tick();
    session = "live";
    await signInHere();
    await reload();
    const key = await save();
    const back = await tick();
    const problems: string[] = [];
    if (out.length !== 0) problems.push(`signed out, the tick sent ${out.length} requests, want 0`);
    if (back.length !== 1 || !back[0].keys.includes(key)) problems.push(`signed in again, the tick sent ${js(back)}, want one request with ${key}`);
    return problems;
  });
} finally {
  await site.close();
  server.close();
}

console.log(failures ? `check:backup-periodic-pull: ${failures} of ${results.length} failed` : `check:backup-periodic-pull passed: ${results.length} cases`);
process.exit(failures ? 1 : 0);
