/**
 * check:live-tempo-save. The leader of a live session who also shared the song gives a song with no tempo a speed, the
 * band plays it, and once the band leaves the song its copy keeps that speed.
 *
 * Cases (a) to (g) run the leader's stage hook, `useLiveTempoSave` in src/live-tempo-save.ts, with React in Node over the
 * real gig state and the real Worker. A phone is one copy of the bundle with its own storage, network and timers, so a
 * reload is a new copy on the same storage. Every request to `edit-song` is counted at the phone's network. A tree with
 * no such module is a phone that saves nothing. The stage cases run the real app on three phones, each its own headless
 * Chrome: Lee leads, Mo's click is on, Ada's is off.
 *
 * `ONLY=<starts of case names, by comma>` runs some of the cases: `ONLY="("` the Node ones, with no Chrome, and
 * `ONLY=stage` the ones on three phones. `SHOTS=<folder>` keeps a picture of the stage note at each width.
 */
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { GigState, Op } from "../src/gig-state.ts";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { fakeDom } from "./fake-dom.ts";

type Json = Record<string, any>;
type Player = Awaited<ReturnType<typeof passwordPlayer>>;
type OpBody = Op extends infer O ? (O extends Op ? Omit<O, "opId" | "epoch"> : never) : never;

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newId = (kind: string) => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const day = new Date();
const TODAY = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
const EDIT = "/api/bands/library/edit-song";
/** Longer than the hook takes to look at the band again, so a second save would show. */
const LOOKED_MS = 1_200;
/** The phone's own limit for a request (`READ_TIMEOUT_MS` in src/within.ts). */
const ANSWER_MS = 15_000;

const only = process.env.ONLY?.split(",");
let failed = 0;
async function check(name: string, run: () => Promise<string | void>) {
  if (only && !only.some((start) => name.startsWith(start))) return;
  const from = Date.now();
  try {
    const note = await run();
    console.log(`ok   ${name}${note ? ` (${note})` : ""} [${((Date.now() - from) / 1000).toFixed(1)} s]`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
async function waitFor<T>(what: string, ms: number, probe: () => Promise<T | null | undefined | false> | T | null | undefined | false): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(40)) {
    const value = await probe();
    if (value) return value;
  }
  throw new Error(`${what}: not within ${ms / 1000} s`);
}

// ---- the Worker and the band ------------------------------------------------------------------------------------

let apiBase = "";
const LOUD = "--autoplay-policy=no-user-gesture-required";
const onStage = !only || only.some((start) => start.startsWith("stage"));
const sites: Site[] = onStage ? await Promise.all(["lee", "mo", "ada"].map((who) => openSite(root, `check-live-tempo-save-${who}`, () => apiBase, [LOUD]))) : [];
const origin = sites[0]?.origin.replace("127.0.0.1", "localhost") ?? "http://localhost:5173";
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

const post = async (who: Player, path: string, body: object) => {
  const reply = await who.call(path, body, { "X-Song-Shape": "chordpro" });
  assert.equal(reply.status, 200, `${who.name}: ${path} (${reply.status} ${js(reply.body)})`);
  return reply.body;
};
const chart = (title: string, tempo: number | null) =>
  [`{title: ${title}}`, "{artist: The Late Shift}", "{key: F#m}", ...(tempo === null ? [] : [`{tempo: ${tempo}}`]), "{time: 4/4}", '{start_of_verse: label="Verse"}', ...Array.from({ length: 12 }, () => "[F#m]amber [D]bicycle [C#m]canvas"), "{end_of_verse}"].join("\n");

try {
  // ---- the bundle ------------------------------------------------------------------------------------------------

  const made = existsSync(join(root, "src/live-tempo-save.ts"));
  const contents = `
    export { startGig, reduce } from "./src/gig-state.ts";
    export { createElement } from "react";
    export { createRoot } from "react-dom/client";
    ${made ? `export { useLiveTempoSave } from "./src/live-tempo-save.ts";` : "export const useLiveTempoSave = () => {};"}
  `;
  const { outputFiles } = await build({
    stdin: { contents, resolveDir: root, loader: "tsx" }, bundle: true, write: false, outdir: "out", format: "iife", globalName: "app", platform: "browser", jsx: "automatic", logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" }, loader: { ".css": "empty", ".woff2": "empty", ".woff": "empty", ".svg": "dataurl" },
  });
  const code = `${outputFiles.find((file) => file.path.endsWith(".js"))!.text}\nreturn app;`;

  const [ada, lee, mo] = await Promise.all([["Ada Lowe", "adalowe"], ["Lee Orr", "leeorr"], ["Mo Diaz", "modiaz"]].map(([name, handle]) => passwordPlayer(base, origin, name, handle)));
  const bandId = (await post(lee, "/api/bands/create", { name: "The Late Shift" })).bandId as string;
  const invite = (await post(lee, "/api/codes", { kind: "band", bandId })).code as string;
  for (const who of [ada, mo]) await post(who, "/api/bands/join", { code: invite });
  let shared = 0;
  const share = async (who: Player, tempo: number | null, title = `Harbor Bell ${(shared += 1)}`) =>
    (await post(who, "/api/bands/library/share-song", { bandId, song: { chordpro: chart(title, tempo) }, choice: "public", localId: null })).songId as string;
  const rowOf = async (songId: string) => {
    const row = ((await post(mo, "/api/bands/library", { bandId })).songs as Json[]).find((each) => each.songId === songId)!;
    return { rev: row.rev as number, chordpro: row.song.chordpro as string, tempo: Number(/\{tempo: ([^}]+)\}/.exec(row.song.chordpro)?.[1] ?? 0) || null };
  };
  const setTempo = async (who: Player, songId: string, tempo: number) => {
    const row = await rowOf(songId);
    await post(who, EDIT, { bandId, songId, base: row.rev, song: { chordpro: row.chordpro.replace("{time:", `{tempo: ${tempo}}\n{time:`) } });
  };

  // ---- the leader's phone, in Node -------------------------------------------------------------------------------

  type Song = { songId: string; tempo: number | null };
  /** What one phone keeps through a reload: its storage, its network, and what went over it. */
  const device = (who: Player) => ({
    who,
    storage: new Map<string, string>([["leadSheetsSignedIn", who.userId]]),
    online: true,
    edits: [] as Json[],
    reads: 0,
    /** Requests out with no answer yet. */
    waiting: 0,
    /** Runs as an `edit-song` is about to go out. */
    beforeEdit: null as null | (() => Promise<void>),
    /** The next save reaches the server, and its answer never comes back. */
    loseReply: false,
  });
  type Device = ReturnType<typeof device>;

  /** The app started on this phone. `kill` is the page going away: its timers stop and it hears nothing more. */
  function open(on: Device) {
    const dom = fakeDom();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const listeners = new Map<string, Set<(event: object) => void>>();
    let alive = true;
    const addEventListener = (type: string, run: (event: object) => void) => void listeners.set(type, (listeners.get(type) ?? new Set()).add(run));
    const removeEventListener = (type: string, run: (event: object) => void) => void listeners.get(type)?.delete(run);
    const timed = (set: typeof setTimeout | typeof setInterval) => (run: () => void, ms?: number) => {
      const id = set(run, ms) as ReturnType<typeof setTimeout>;
      timers.add(id);
      return id;
    };
    const phone: Json = {
      document: Object.assign(dom.document, { addEventListener, removeEventListener }),
      localStorage: {
        get length() { return on.storage.size; },
        key: (n: number) => [...on.storage.keys()][n] ?? null,
        getItem: (key: string) => on.storage.get(key) ?? null,
        setItem: (key: string, value: string) => void on.storage.set(key, String(value)),
        removeItem: (key: string) => void on.storage.delete(key),
      },
      location: { origin, hash: "#/songs", href: `${origin}/#/songs` },
      navigator: { userAgent: "check", get onLine() { return on.online; } },
      setTimeout: timed(setTimeout), setInterval: timed(setInterval), clearTimeout, clearInterval,
      requestAnimationFrame: (run: (t: number) => void) => timed(setTimeout)(() => run(performance.now()), 16),
      cancelAnimationFrame: clearTimeout,
      addEventListener, removeEventListener,
      HTMLIFrameElement: class {},
      async fetch(path: string, init: RequestInit) {
        if (!alive || !on.online) throw new TypeError("Failed to fetch");
        const body = JSON.parse(String(init.body ?? "{}")) as Json;
        on.waiting += 1;
        try {
          if (path === EDIT) {
            on.edits.push(body);
            await on.beforeEdit?.();
          } else if (path === "/api/bands/library") on.reads += 1;
          const reply = await on.who.call(path, body, { "X-Song-Shape": "chordpro" });
          if (path === EDIT && on.loseReply) {
            on.loseReply = false;
            throw new TypeError("Failed to fetch");
          }
          return new Response(js(reply.body), { status: reply.status });
        } finally {
          on.waiting -= 1;
        }
      },
    };
    phone.window = phone;
    phone.self = phone;
    const names = Object.keys(phone);
    const app = new Function(...names, code)(...names.map((name) => phone[name])) as Json;
    return {
      app, dom,
      fire: (type: string) => listeners.get(type)?.forEach((run) => run({ type })),
      kill() {
        alive = false;
        for (const id of timers) clearTimeout(id);
        listeners.clear();
      },
    };
  }

  /** A gig on Lee's stage, over the real gig state on a band clock the case moves on. */
  async function stage(on: Device, songs: Song[], leader = on.who) {
    const page = open(on);
    let skipped = 0;
    const bandNow = () => Date.now() + skipped;
    const lineup = [ada, lee, mo].map((who) => who.userId);
    let state = page.app.startGig({ gigId: "gig", order: songs.map((song) => song.songId), leader: leader.userId, admin: ada.userId, backup: null, lineup, route: "auto", scrollAlong: false, now: bandNow() }) as GigState;
    let ops = 0;
    let signal = true;
    const taps: string[] = [];
    const said: string[] = [];
    const act = (who: Player, op: OpBody) => {
      const out = page.app.reduce(state, { ...op, opId: `op-${(ops += 1)}`, epoch: state.epoch }, { by: who.userId, now: bandNow(), lead: 0 });
      assert.ok(out.ok, `setup: ${who.name}'s ${op.kind} is taken (${js(out)})`);
      state = out.state;
    };
    const session = {
      view: () => ({ state, leading: state.leader === on.who.userId, signal }),
      bandNow,
      bandAt: (local: number) => local + skipped,
      click: () => state.click,
      tap: (op: OpBody) => (taps.push(op.kind), act(on.who, op), { ok: true, state }),
    };
    const live = { gig: { bandId, gigId: "gig" }, session, me: on.who.userId, names: {}, asks: [], leave() {} };
    const shownSong = () => songs.find((song) => song.songId === [...state.current].reverse().find((step) => step.at <= bandNow())!.value)!;
    function InGig() {
      const song = shownSong();
      page.app.useLiveTempoSave(live, { ref: `${bandId}/${song.songId}`, tempo: song.tempo }, (words: string) => void said.push(words));
      return null;
    }
    const react = page.app.createRoot(page.dom.container);
    const render = async (shown = true) => {
      react.render(shown ? page.app.createElement(InGig) : null);
      await pause(30);
    };
    await render();
    return {
      page, taps, said, render,
      state: () => state,
      async does(op: OpBody, who = on.who) {
        act(who, op);
        await render();
      },
      /** The band plays on for `ms`, and what was on its way lands with no message. */
      async plays(ms: number) {
        skipped += ms;
        await pause(LOOKED_MS / 2);
      },
      next: (key: string) => ({ kind: "goTo", key, tempo: { bpm: songs.find((song) => song.songId === key)!.tempo, beatsPerBar: 4 } }) as OpBody,
      loseRoom: () => void (signal = false),
    };
  }
  const countIn = (bpm: number) => ({ kind: "countIn", bpm, beatsPerBar: 4, bars: 1, version: null, rate: 1 }) as OpBody;
  /**
   * Long enough for the hook to look again, and then for the server to answer what the phone asked. A save goes out only
   * after the read before it is answered, so a count taken sooner says nothing. Idle for ten looks in a row is done.
   */
  const settled = async (on: Device) => {
    await pause(LOOKED_MS);
    let idle = 0;
    await waitFor("the phone's requests answered", ANSWER_MS, () => (idle = on.waiting ? 0 : idle + 1) >= 10);
  };
  /** Waits for the one save, then long enough for a second to show. */
  const oneSave = async (on: Device, what: string) => {
    await waitFor("a save", 3_000, () => on.edits.length > 0).catch(() => {});
    await settled(on);
    assert.equal(on.edits.length, 1, `${what}: ${on.edits.length} edit-song requests, expected 1`);
  };
  const noSave = async (on: Device, what: string) => {
    await settled(on);
    assert.equal(on.edits.length, 0, `${what}: ${on.edits.length} edit-song requests, expected 0`);
  };

  await Promise.all([
    check("(a) leader and owner, no tempo: count in at 77, nudge to 78, next song: one save, and the band's row has tempo 78", async () => {
      const [bell, mill] = [await share(lee, null), await share(lee, 96)];
      const before = await rowOf(bell);
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(77));
      await gig.plays(9_000);
      await gig.does({ kind: "tempo", bpm: 78 });
      await gig.plays(9_000);
      await gig.does(gig.next(mill));
      assert.equal(on.edits.length, 0, "nothing is saved before the band has moved");
      await gig.plays(9_000);
      await oneSave(on, "after the move");
      const after = await rowOf(bell);
      assert.equal(after.tempo, 78, "the band's row");
      assert.equal(after.chordpro.replace("{tempo: 78}\n", ""), before.chordpro, "nothing else in the chart changed");
      assert.deepEqual(gig.said, ["Tempo 78 saved to previous song"], "one note on Lee's stage");
      assert.ok(![...on.storage].some(([key, value]) => value.includes(bell) || key.startsWith("leadSheetsLibrary")), `Lee's phone keeps nothing of it, and nothing went to My Songs (${js([...on.storage.keys()])})`);
      // Back to it later in the gig at another speed: it has a tempo now.
      await gig.does(gig.next(bell));
      await gig.plays(9_000);
      await gig.does({ kind: "tempo", bpm: 84 });
      await gig.plays(9_000);
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await oneSave(on, "after the song came round again");
      assert.equal((await rowOf(bell)).tempo, 78, "the first tempo stays");
      gig.page.kill();
    }),

    check("(a2) Next taken back before it lands saves nothing, and a look at another screen mid-song does not end the song", async () => {
      const [bell, mill] = [await share(lee, null), await share(lee, 96)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(77));
      await gig.plays(9_000);
      await gig.does(gig.next(mill));
      await gig.does({ kind: "undo", target: gig.state().last!.opId });
      await gig.render(false);
      await gig.plays(30_000);
      await noSave(on, "still on the song");
      await gig.does({ kind: "tempo", bpm: 78 });
      await gig.plays(9_000);
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await oneSave(on, "after the move");
      assert.equal((await rowOf(bell)).tempo, 78, "the band's row");
      gig.page.kill();
    }),

    check("(b) a song already at 100 nudged to 104: no save", async () => {
      const [bell, mill] = [await share(lee, 100), await share(lee, 96)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: 100 }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(100));
      await gig.plays(9_000);
      await gig.does({ kind: "tempo", bpm: 104 });
      await gig.plays(9_000);
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await noSave(on, "after the move");
      assert.equal((await rowOf(bell)).tempo, 100, "the band's row");
      assert.deepEqual(gig.said, [], "and no note");
      gig.page.kill();
    }),

    check("(b2) a no-tempo song the band never clicked on: no save", async () => {
      const [bell, mill, late] = [await share(lee, null), await share(lee, 96), await share(lee, null)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: mill, tempo: 96 }, { songId: late, tempo: null }]);
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await gig.does(countIn(96));
      await gig.plays(9_000);
      // The click runs into the last song and waits there: Mill Road's 96 is not its tempo.
      await gig.does(gig.next(late));
      await gig.plays(9_000);
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await noSave(on, "after both");
      gig.page.kill();
    }),

    check("(c) a leader who did not share the song: no save, and a forced request is refused by the Worker with not-yours", async () => {
      const [bell, mill] = [await share(mo, null), await share(lee, 96)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(77));
      await gig.plays(9_000);
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await noSave(on, "after the move");
      const row = await rowOf(bell);
      const forced = await lee.call(EDIT, { bandId, songId: bell, base: row.rev, song: { chordpro: row.chordpro.replace("{time:", "{tempo: 77}\n{time:") } });
      assert.deepEqual([forced.status, forced.body.error], [403, "not-yours"], "the forced request");
      assert.equal((await rowOf(bell)).tempo, null, "the band's row");
      assert.deepEqual(gig.said, [], "and no note");
      gig.page.kill();
    }),

    check("(d) no signal at the move: nothing on stage, another account on the phone sends nothing, and after reconnect and a reload there is one save", async () => {
      const [bell, mill] = [await share(lee, null), await share(lee, 96)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(78));
      await gig.plays(9_000);
      on.online = false;
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await noSave(on, "with no signal");
      assert.deepEqual(gig.said, [], "a failed save says nothing");
      gig.page.kill();
      on.online = true;
      on.who = mo;
      on.storage.set("leadSheetsSignedIn", mo.userId);
      const theirs = open(on);
      theirs.fire("online");
      await noSave(on, "with Mo signed in");
      theirs.kill();
      on.who = lee;
      on.storage.set("leadSheetsSignedIn", lee.userId);
      const again = open(on);
      again.fire("online");
      await oneSave(on, "after the reload");
      assert.equal((await rowOf(bell)).tempo, 78, "the band's row");
      again.kill();
      const third = open(on);
      await settled(on);
      assert.equal(on.edits.length, 1, "and one more reload sends nothing");
      third.kill();
    }),

    check("(d2) the save lands and its answer is lost: the next look finds the tempo there, so it is sent once", async () => {
      const [bell, mill] = [await share(lee, null), await share(lee, 96)];
      const on = device(lee);
      const { rev } = await rowOf(bell);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(78));
      await gig.plays(9_000);
      on.loseReply = true;
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await oneSave(on, "after the move");
      const reads = on.reads;
      gig.page.fire("online");
      await waitFor("the phone to look again", 3_000, () => on.reads > reads);
      await oneSave(on, "after the next look");
      const row = await rowOf(bell);
      assert.deepEqual([row.tempo, row.rev], [78, rev + 1], "the band's row, changed once");
      gig.page.kill();
    }),

    check("(d3) the sign-in ends mid-song: the tempo waits on the phone, and is saved once after signing in again", async () => {
      const [bell, mill] = [await share(lee, null), await share(lee, 96)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(78));
      await gig.plays(9_000);
      on.storage.set("leadSheetsSessionEnded", "1");
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await noSave(on, "with the sign-in ended");
      gig.page.kill();
      on.storage.delete("leadSheetsSessionEnded");
      const again = open(on);
      await oneSave(on, "after signing in again");
      assert.equal((await rowOf(bell)).tempo, 78, "the band's row");
      again.kill();
    }),

    check("(e) the row gained a tempo meanwhile: not overwritten, before the phone looks or between its look and its save", async () => {
      const [bell, late, mill] = [await share(lee, null), await share(lee, null), await share(lee, 96)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: late, tempo: null }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(78));
      await gig.plays(9_000);
      await setTempo(lee, bell, 120);
      await gig.does(gig.next(late));
      await gig.plays(9_000);
      await noSave(on, "the row had one before the look");
      assert.equal((await rowOf(bell)).tempo, 120, "the band's first row");
      await gig.does(countIn(78));
      await gig.plays(9_000);
      on.beforeEdit = () => ((on.beforeEdit = null), setTempo(lee, late, 121));
      await gig.does(gig.next(mill));
      await gig.plays(9_000);
      await oneSave(on, "the row gained one after the look");
      assert.equal((await rowOf(late)).tempo, 121, "the band's second row");
      gig.page.fire("online");
      await oneSave(on, "and the phone does not try again");
      assert.deepEqual(gig.said, [], "and no note");
      gig.page.kill();
    }),

    check("(f) a hand-off before the song ends: the old leader's phone saves, once", async () => {
      const [bell, mill] = [await share(lee, null), await share(lee, 96)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(78));
      await gig.plays(9_000);
      await gig.does({ kind: "handOff", to: mo.userId });
      await gig.does({ kind: "accept" }, mo);
      await oneSave(on, "after the hand-off");
      assert.equal((await rowOf(bell)).tempo, 78, "the band's row");
      await gig.does({ kind: "tempo", bpm: 90 }, mo);
      await gig.plays(9_000);
      await gig.does(gig.next(mill), mo);
      await gig.plays(9_000);
      await oneSave(on, "after Mo moved the band on");
      gig.page.kill();
    }),

    check("(f2) the end of the gig saves, also when the phone only sees its room close", async () => {
      const [bell, late] = [await share(lee, null), await share(lee, null)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }]);
      await gig.does(countIn(78));
      await gig.plays(9_000);
      await gig.does({ kind: "end" });
      await gig.render(false);
      await oneSave(on, "after the end");
      assert.equal((await rowOf(bell)).tempo, 78, "the band's row");
      gig.page.kill();

      const other = device(lee);
      const closed = await stage(other, [{ songId: late, tempo: null }]);
      await closed.does(countIn(79));
      await closed.plays(9_000);
      await closed.render(false);
      closed.loseRoom();
      await closed.plays(1_000);
      await closed.plays(60_000);
      await oneSave(other, "after the room closed");
      assert.equal((await rowOf(late)).tempo, 79, "the band's row");
      closed.page.kill();
    }),

    check("(g) the save sends no session change: the band's state is the same before and after it", async () => {
      const [bell, mill] = [await share(lee, null), await share(lee, 96)];
      const on = device(lee);
      const gig = await stage(on, [{ songId: bell, tempo: null }, { songId: mill, tempo: 96 }]);
      await gig.does(countIn(78));
      await gig.plays(9_000);
      await gig.does(gig.next(mill));
      const before = js(gig.state());
      await gig.plays(9_000);
      await oneSave(on, "after the move");
      assert.equal((await rowOf(bell)).tempo, 78, "the save went through");
      assert.deepEqual(gig.taps, [], "changes the save sent to the band");
      assert.equal(js(gig.state()), before, "the band's state");
      gig.page.kill();
    }),
  ]);

  // ---- the real stage, on three phones ---------------------------------------------------------------------------

  /**
   * Writes down when each click will sound, in wall time, the changes the page sends to the gig, the band's click after
   * each, and when each stage note came and went: a note is up for 2.5 s, which a look from outside can miss on a busy computer.
   */
  const LISTENER = `(() => {
    window.__clicks = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (at) { const s = this.context.getOutputTimestamp(); window.__clicks.push(performance.timeOrigin + s.performanceTime + (at - s.contextTime) * 1000); return start.call(this, at); };
    window.__edits = [];
    const ask = window.fetch;
    window.fetch = (path, init) => (path === ${js(EDIT)} && window.__edits.push(JSON.parse(init.body).songId), ask(path, init));
    window.__notes = [];
    new MutationObserver(() => {
      const words = document.querySelector("[data-stage-note]")?.textContent ?? null;
      const last = window.__notes.at(-1);
      if (last && last.until === null && last.words !== words) last.until = performance.now();
      if (words === null || (last && last.until === null)) return;
      window.__notes.push({ words, from: performance.now(), until: null });
      // The stage takes a note down from its frame loop, so with no more frames this one stays up to be measured.
      if (words === window.__keep) window.requestAnimationFrame = () => 0;
    }).observe(document, { childList: true, subtree: true, characterData: true });
    window.__sent = [];
    for (const line of [WebSocket, RTCDataChannel]) {
      const send = line.prototype.send;
      line.prototype.send = function (data) {
        if (typeof data === "string" && data.includes('"opId"')) {
          const found = JSON.parse(data);
          if (found.op && !window.__sent.some((each) => each.opId === found.op.opId)) window.__sent.push({ opId: found.op.opId, kind: found.op.kind, bpm: found.op.bpm, click: found.state?.click });
        }
        return send.call(this, data);
      };
    }
  })();`;
  const ICON = `document.querySelector(".gig-stage .song-chrome-bar .metronome-pill")`;
  const SHEET = `document.querySelector(".metronome-sheet")`;
  const control = (name: string) => `document.querySelector('[data-stage=${js(name)}]')`;
  const buttonNamed = (text: string) => `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled)`;

  type Sent = { kind: string; bpm?: number; click?: GigState["click"] };
  async function phoneOn(site: Site, who: Player) {
    await appPage(site);
    await site.send("Page.addScriptToEvaluateOnNewDocument", { source: LISTENER });
    const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
    const until = (expression: string, what: string, ms = 10_000) => waitFor(`${who.name}'s phone: ${what}`, ms, () => evaluate<boolean>(`!!(${expression})`).catch(() => false));
    const shellUp = (what: string) => until(`!window.__old && document.querySelector(".shell-header")`, what, 20_000);
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app", 20_000);
    const send = (path: string, body: object) =>
      evaluate<{ status: number; body: Json }>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
    const { salt } = (await send("/api/auth/password/salt", { handle: who.handle })).body;
    assert.equal((await send("/api/auth/password/sign-in", { handle: who.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, `${who.name} signs in`);
    await evaluate(`(window.__old = true, localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)}), location.reload())`);
    await shellUp("the app, signed in");
    const phone = {
      evaluate, until,
      /** Touches the target once it has stopped moving: the landing chip's row comes and goes above the bar and shifts the drawer's handle. */
      async tap(target: string, what: string) {
        await until(`${target}?.getClientRects().length`, what);
        const place = () => evaluate<{ x: number; y: number }>(`(() => { const r = ${target}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        let at = await place();
        await waitFor(`${who.name}'s phone: ${what}, standing still`, 10_000, async () => {
          const was = at;
          await pause(150);
          at = await place();
          return was.x === at.x && was.y === at.y;
        });
        await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
        await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      },
      async hold(name: string) {
        await until(control(name), name);
        for (const type of ["pointerdown", "pointerup"]) {
          await evaluate(`${control(name)}.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
          await pause(700);
        }
      },
      type: (text: string) => site.send("Input.insertText", { text }),
      async into(gigId: string, words: string) {
        await evaluate(`location.hash = ${js(`#/gig/${bandId}/${gigId}/0`)}`);
        let looked = 0;
        await waitFor(`${who.name}'s phone ${words}`, 30_000, async () => {
          if (Date.now() - looked > 2_000) {
            looked = Date.now();
            await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
          }
          await evaluate(`(${buttonNamed("Click out loud")} ?? ([...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Live" && !b.disabled)))?.click()`);
          return (await evaluate<string>(`document.querySelector(".gig-strip")?.dataset.strip ?? ""`)) === words;
        });
      },
      title: (words: string) => until(`document.querySelector(".sheet-name")?.textContent === ${js(words)}`, `the song ${words}`),
      sent: () => evaluate<Sent[]>("window.__sent"),
      /** The `edit-song` requests this page has sent for a song. A save the page before left waiting is another song's. */
      edits: (songId: string) => evaluate<number>(`window.__edits.filter((id) => id === ${js(songId)}).length`),
      /** The clicks this phone sounded after wall time `from`. */
      clicks: (from: number) => evaluate<number[]>(`window.__clicks.filter((at) => at > ${from})`),
      quiet: (what: string) => waitFor(`${who.name}'s phone: ${what}`, 8_000, async () => {
        const from = Date.now() + 200;
        await pause(1_400);
        return (await phone.clicks(from)).length === 0;
      }),
      async home() {
        await evaluate(`(window.__old = true, location.hash = "#/songs", location.reload())`);
        await shellUp("the app again");
      },
    };
    return phone;
  }

  if (onStage) {
    const [leePhone, moPhone, adaPhone] = await Promise.all([lee, mo, ada].map((who, i) => phoneOn(sites[i], who)));
    const [porch, mill] = [await share(lee, 120, "Porch Light Waltz"), await share(lee, 96, "Mill Road")];
    const NEXT = `document.querySelector('.live-nav [aria-label="Next song"]')`;
    /** Each case has songs of its own, because a tempo one case gives a song stays with it. */
    const live = async (name: string, songIds: string[], followers: (typeof moPhone)[]) => {
      const gigId = newId("gig");
      const { setlistId } = await post(lee, "/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null });
      await post(lee, "/api/bands/gig/go-live", { bandId, gigId, setlistId, date: TODAY, lineup: [lee, mo, ada].map((who) => who.userId) });
      // A follower opens the app now: one left open since an earlier case may still offer to join that case's gig.
      await Promise.all([leePhone.into(gigId, "leading"), ...followers.map((phone) => phone.home().then(() => phone.into(gigId, "synced")))]);
      return () => post(lee, "/api/bands/gig/end", { bandId, gigId });
    };
    /** The first click a phone sounds against the band's first bar line at the new tempo. */
    const fromTheBar = async (phone: typeof moPhone, from: number, { value: grid }: GigState["click"][number]) => {
      const first = (await waitFor("the first click", 8_000, async () => (await phone.clicks(from)).length >= 2 && phone.clicks(from)))[0];
      const beats = ((first - grid!.startAt) * grid!.bpm) / 60_000;
      assert.ok(Math.abs(beats - Math.round(beats)) < 0.15, `the first click is on a beat (${beats.toFixed(2)} beats in)`);
      assert.equal(Math.abs(Math.round(beats) % grid!.beatsPerBar), 0, `and on a bar line (beat ${beats.toFixed(2)})`);
    };

    await check("stage (first step): with the click stopped, Lee taps the metronome on a song with no tempo, types 77, taps it again, and the band counts in at 77", async () => {
      const end = await live("First step", [porch, await share(lee, null, "Harbor Bell"), mill], []);
      await leePhone.tap(NEXT, "Next");
      await leePhone.title("Harbor Bell");
      await leePhone.tap(ICON, "the metronome");
      await leePhone.until(`${SHEET} && document.activeElement?.getAttribute("aria-label") === "Metronome speed in bpm"`, "the Tempo sheet, in its speed field");
      await leePhone.type("77");
      await leePhone.tap(`${SHEET}.querySelector('[aria-label="Close"]')`, "Close");
      await leePhone.until(`!${SHEET}`, "the sheet closed");
      await leePhone.tap(ICON, "the metronome again");
      const sent = await waitFor("the count-in", 5_000, async () => (await leePhone.sent()).find((op) => op.kind === "countIn"));
      assert.equal(sent.bpm, 77, "the count-in's speed");
      // The count-in's chip raises the handle and moves it back down when the count-in lands.
      await leePhone.until('!document.querySelector("[data-stage-chip]")', "the count-in to land");
      await leePhone.tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle");
      await leePhone.hold("faster");
      await leePhone.until(`document.querySelector("[data-stage-bpm]")?.textContent === "78"`, "78 in the drawer");
      await end();
      await leePhone.home();
    });

    await check("stage (save): Lee sets 77, nudges to 78 and taps Next: one save, the note for 2.5 s, and it fits at five widths in stage and day; the end of the gig saves too", async () => {
      const NOTE = `document.querySelector("[data-stage-note]")`;
      const [first, second, last] = [await share(lee, null, "Quiet Street"), await share(lee, null, "Blue Lantern"), await share(lee, null, "Closing Time")];
      const end = await live("Case save", [first, second, last], []);
      const setSpeed = async (bpm: string) => {
        await leePhone.tap(ICON, "the metronome");
        await leePhone.until(`${SHEET} && document.activeElement?.getAttribute("aria-label") === "Metronome speed in bpm"`, "the Tempo sheet, in its speed field");
        await leePhone.evaluate("document.activeElement.select()");
        await leePhone.type(bpm);
        await leePhone.tap(`${SHEET}.querySelector('[aria-label="Close"]')`, "Close");
        await leePhone.until(`!${SHEET}`, "the sheet closed");
      };
      await setSpeed("77");
      await leePhone.tap(ICON, "the metronome again");
      // The count-in's chip raises the handle and moves it back down when the count-in lands.
      await leePhone.until('!document.querySelector("[data-stage-chip]")', "the count-in to land");
      await leePhone.tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle");
      await leePhone.hold("faster");
      await leePhone.until(`document.querySelector("[data-stage-bpm]")?.textContent === "78"`, "78 in the drawer");
      await leePhone.tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle, to close it");
      // The nudge lands on a bar line, up to 3.2 s away.
      await pause(4_000);
      await leePhone.tap(NEXT, "Next");
      await leePhone.title("Blue Lantern");
      await waitFor("the save", 10_000, async () => (await leePhone.edits(first)) > 0);
      const shown = `window.__notes.find((note) => note.words === "Tempo 78 saved to previous song")`;
      await leePhone.until(shown, "the note");
      await leePhone.until(`${shown}.until !== null`, "the note gone", 5_000);
      const shownMs = Math.round(await leePhone.evaluate<number>(`${shown}.until - ${shown}.from`));
      assert.ok(shownMs > 1_800 && shownMs < 3_200, `the note is up for about 2.5 s (${shownMs} ms)`);
      assert.equal((await rowOf(first)).tempo, 78, "the band's row");
      assert.equal(await leePhone.edits(first), 1, "edit-song requests for Quiet Street");

      await setSpeed("90");
      await pause(4_000);
      await leePhone.evaluate(`(window.__keep = "Tempo 90 saved to previous song", true)`);
      await leePhone.tap(NEXT, "Next");
      await leePhone.until(`${NOTE}?.textContent === "Tempo 90 saved to previous song"`, "the second note");
      await pause(100);
      for (const theme of ["stage", "day"]) {
        await leePhone.evaluate(`(document.documentElement.dataset.theme = ${js(theme)}, true)`);
        for (const width of [360, 390, 768, 1024, 1280]) {
          await sites[0].send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: true });
          await pause(150);
          const fit = await leePhone.evaluate<Json>(`(() => { const n = ${NOTE}; const r = n.getBoundingClientRect(); return { words: n.textContent, left: r.left, right: r.right, bottom: r.bottom, cut: n.scrollWidth > n.clientWidth, page: document.documentElement.scrollWidth, wide: innerWidth, high: innerHeight }; })()`);
          assert.ok(fit.wide === width && fit.page <= width && !fit.cut && fit.left >= 0 && fit.right <= width && fit.bottom <= fit.high, `the note fits at ${width} px in ${theme} (${js(fit)})`);
          if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `note-${width}-${theme}.png`), Buffer.from((await sites[0].send("Page.captureScreenshot", { format: "png" })).data, "base64"));
        }
      }
      await sites[0].send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      assert.equal((await rowOf(second)).tempo, 90, "the band's second row");
      assert.deepEqual([await leePhone.edits(first), await leePhone.edits(second)], [1, 1], "edit-song requests for each song");
      await end();
      await leePhone.home();

      const closing = await live("Case end", [last], []);
      await setSpeed("85");
      await leePhone.tap(ICON, "the metronome again");
      await leePhone.until(`document.querySelector('[data-stage-handle]')`, "the stage");
      await pause(1_000);
      await closing();
      await waitFor("the tempo saved after the end of the gig", 15_000, async () => (await rowOf(last)).tempo === 85);
      assert.equal(await leePhone.edits(last), 1, "edit-song requests for the last song");
      await leePhone.home();
    });

    await check("stage (g): the click runs into a song with no tempo: Mo is silent until Lee sets one, then clicks from a bar line with no tap, and Ada, whose click is off, stays silent", async () => {
      const end = await live("Case g", [porch, await share(lee, null, "Harbor Light"), mill], [moPhone, adaPhone]);
      await leePhone.tap(ICON, "the metronome");
      await waitFor("Ada's click", 8_000, async () => (await adaPhone.clicks(0)).length > 0);
      await adaPhone.tap(ICON, "the metronome, off");
      await adaPhone.until(`${ICON}.getAttribute("aria-pressed") === "false"`, "the button off");
      await adaPhone.quiet("silence");
      await leePhone.tap(NEXT, "Next");
      await Promise.all([leePhone, moPhone].map((phone) => phone.title("Harbor Light")));
      await Promise.all([leePhone, moPhone].map((phone) => phone.quiet("silence on a song with no tempo")));
      const from = Date.now();
      await pause(1_500);
      assert.deepEqual(await moPhone.clicks(from), [], "Mo hears nothing while no tempo is known");
      const moSent = (await moPhone.sent()).length;
      await leePhone.tap(ICON, "the metronome");
      await leePhone.until(SHEET, "the Tempo sheet");
      await leePhone.type("77");
      await leePhone.tap(`${SHEET}.querySelector('[aria-label="Close"]')`, "Close");
      const sent = await waitFor("a tempo sent to the band", 5_000, async () => (await leePhone.sent()).find((op) => op.kind === "tempo" || (op.kind === "countIn" && op.bpm === 77)));
      assert.equal(sent.bpm, 77, "the band's tempo");
      await fromTheBar(moPhone, from, sent.click!.at(-1)!);
      await pause(1_500);
      assert.deepEqual(await adaPhone.clicks(from), [], "Ada hears nothing");
      assert.equal(await adaPhone.evaluate(`${ICON}.getAttribute("aria-pressed")`), "false", "and Ada's button still reads off");
      assert.equal((await moPhone.sent()).length, moSent, "Mo's phone sent nothing");
      await end();
    });
  }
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
process.exit(0);
