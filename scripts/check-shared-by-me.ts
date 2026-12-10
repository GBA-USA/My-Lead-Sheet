import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SongContent } from "../src/band-library-model.ts";
import type { ChatMessage } from "../src/chat-model.ts";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * check:shared-by-me — "Shared by me" sheet on Setlists: lists band songs, band setlists, friend songs and copy codes
 * the signed-in player still shares, with whom, and Stop sharing behind a confirmation. Real Worker (Miniflare) and
 * headless Edge/Chrome.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Reply = { status: number; body: Record<string, any> };
type Player = Awaited<ReturnType<typeof passwordPlayer>>;

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const newId = () => crypto.randomUUID().replace(/-/g, "");
const PASSWORD = "violet tram 42 lantern";

const seed = JSON.parse(readFileSync(join(root, "data", "library.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
const { id: seedId, ...baseSong } = seed.songs[0];
void seedId;
const chart = (title: string, lyric: string): SongContent => ({
  ...baseSong,
  title,
  artist: "Sam Rivera",
  body: [{ heading: "Verse 1", lines: [{ chords: "G       C", lyrics: lyric }] }],
});

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

function ok(reply: Reply, what: string) {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
}

let apiBase = "";
const site = await openSite(root, "check-shared-by-me", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;

try {
  const app = await appPage(site);

  const size = async (width: number, height = 844) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  await size(390);

  const reloadAt = async (hash: string) => {
    await site.evaluate(`window.__beforeReload = true; location.hash = ${js(hash)}; location.reload()`);
    await app.until(`!window.__beforeReload && !!document.querySelector(".shell-header [aria-label=Settings]")`, `the app after reload at ${hash}`, 20000);
  };

  const goSetlists = async () => {
    if ((await site.evaluate<string>("location.hash")) === "#/setlists") {
      await site.evaluate(`location.hash = "#/songs"`);
      await app.until(`!!document.querySelector(".song-list")`, "My Songs", 15000);
    }
    await site.evaluate(`location.hash = "#/setlists"`);
    await app.until(`location.hash === "#/setlists" && !!document.querySelector(".setlists-actions")`, "the Setlists tab", 15000);
  };

  const signOutBrowser = async () => {
    await site.evaluate(`(async () => {
      await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
      localStorage.removeItem("leadSheetsSignedIn");
      localStorage.removeItem("leadSheetsPhoneOwner");
      await new Promise((done) => { const r = indexedDB.deleteDatabase("mls-phone"); r.onsuccess = r.onerror = r.onblocked = () => done(); });
    })()`);
    await reloadAt("#/songs");
  };

  const signInAs = async (player: Player, hash = "#/setlists") => {
    await signOutBrowser();
    const saltRes = ok(
      await site.evaluate<Reply>(
        `fetch("/api/auth/password/salt", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ handle: player.handle }))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
      ),
      `salt for ${player.name}`,
    );
    const key = await passwordKey(PASSWORD, saltRes.salt as string);
    const loginRes = ok(
      await site.evaluate<Reply>(
        `fetch("/api/auth/password/sign-in", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ handle: player.handle, key }))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
      ),
      `sign in ${player.name}`,
    );
    assert.equal(loginRes.account.userId, player.userId, `signed in as ${player.name}`);
    await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(player.userId)})`);
    await reloadAt(hash);
    if (hash === "#/setlists") await app.until(`!!document.querySelector(".setlists-actions")`, `${player.name} on Setlists`, 15000);
  };

  const tapAt = async (x: number, y: number, how: "mouse" | "touch") => {
    if (how === "mouse") {
      for (const type of ["mousePressed", "mouseReleased"])
        await site.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    } else {
      await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await settle(150);
  };

  const tapElement = async (selector: string, how: "mouse" | "touch") => {
    const box = await site.evaluate<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector(${js(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    assert.ok(box, `${selector} to tap`);
    await tapAt(box.x, box.y, how);
  };

  type ListedRow = { title: string; kind: string; withText: string; hasStop: boolean };
  const listedRows = () =>
    site.evaluate<ListedRow[]>(`[...document.querySelectorAll(".shared-by-me-sheet .shared-by-me-row")].map((row) => ({
      title: row.querySelector(".shared-by-me-title")?.textContent.trim() ?? "",
      kind: row.querySelector(".shared-by-me-kind")?.textContent.trim() ?? "",
      withText: row.querySelector(".shared-by-me-with")?.textContent.trim() ?? "",
      hasStop: [...row.querySelectorAll("button")].some((b) => b.textContent.trim() === "Stop sharing"),
    }))`);

  const clickRowStop = async (title: string) => {
    const clicked = await site.evaluate<boolean>(`(() => {
      const row = [...document.querySelectorAll(".shared-by-me-sheet .shared-by-me-row")].find((r) => r.querySelector(".shared-by-me-title")?.textContent.trim() === ${js(title)});
      const btn = row && [...row.querySelectorAll("button")].find((b) => b.textContent.trim() === "Stop sharing" && !b.disabled);
      btn?.click();
      return !!btn;
    })()`);
    assert.ok(clicked, `Stop sharing button on ${title}`);
    await settle(150);
  };

  const openSharedByMe = async () => {
    await app.click("Shared by me", `document.querySelector(".setlists-actions")`);
    await app.until(`!!document.querySelector(".shared-by-me-sheet[role=dialog]")`, "the Shared by me sheet", 15000);
  };

  // Boot the app signed out first.
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.library();

  await check("signed out shows no button", async () => {
    await goSetlists();
    await settle(300);
    const seen = await site.evaluate<{ hasBtn: boolean; hasSheet: boolean }>(`({
      hasBtn: [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Shared by me"),
      hasSheet: !!document.querySelector(".shared-by-me-sheet"),
    })`);
    assert.equal(seen.hasBtn, false, "no Shared by me button while signed out");
    assert.equal(seen.hasSheet, false, "no Shared by me sheet while signed out");
  });

  // Create two accounts: Sam (sharer) and Mike (bandmate + friend).
  const sam = await passwordPlayer(base, origin, "Sam Rivera", "samrivera");
  const mike = await passwordPlayer(base, origin, "Mike", "mikekeys");

  await check("empty state shows You share nothing yet.", async () => {
    await signInAs(sam, "#/setlists");
    await openSharedByMe();
    await app.until(
      `document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true" && document.querySelector(".shared-by-me-sheet")?.textContent.includes("You share nothing yet.")`,
      "the empty state text",
      15000,
    );
    const text = await app.text(".shared-by-me-sheet");
    assert.ok(text.includes("You share nothing yet."), `empty state says You share nothing yet. (${js(text)})`);
    assert.equal((await listedRows()).length, 0, "no rows when sharing nothing");
    await site.evaluate(`document.querySelector(".shared-by-me-sheet [aria-label=Close]")?.click()`);
    await app.until(`!document.querySelector(".shared-by-me-sheet")`, "sheet closes via Close button", 8000);
  });

  // Set up band + friend + shares owned by Sam.
  const bandId = ok(await sam.call("/api/bands/create", { name: "The Band" }), "Sam creates The Band").bandId as string;
  const invite = ok(await sam.call("/api/codes", { kind: "band", bandId }), "Sam creates band invite").code as string;
  ok(await mike.call("/api/bands/join", { code: invite }), "Mike joins The Band");
  ok(await sam.call("/api/friends/request", { handle: mike.handle }), "Sam requests Mike");
  ok(await mike.call("/api/friends/accept", { userId: sam.userId }), "Mike accepts Sam");

  const bandSong = ok(
    await sam.call("/api/bands/library/share-song", { bandId, song: chart("Band Anthem", "Play it loud together"), choice: "public", localId: null }),
    "Sam shares Band Anthem",
  ).songId as string;
  const porchJam = ok(
    await sam.call("/api/bands/library/share-song", { bandId, song: chart("Porch Jam", "Out on the porch tonight"), choice: "public", localId: null }),
    "Sam shares Porch Jam",
  ).songId as string;
  const fridaySet = ok(
    await sam.call("/api/bands/library/share-setlist", { bandId, name: "Friday Set", songIds: [bandSong], tags: [], choice: "public", localId: null }),
    "Sam shares Friday Set",
  ).setlistId as string;
  void fridaySet;
  void porchJam;

  const friendShareId = newId();
  ok(
    await sam.call("/api/chat/send-song", {
      userId: mike.userId,
      msgId: newId(),
      shareId: friendShareId,
      song: chart("Lantern Hill", "Up the lantern hill tonight"),
      versions: [],
      data: null,
      choice: "public",
      updateOf: null,
    }),
    "Sam sends Mike Lantern Hill",
  );
  const dmRoomId = ok(await mike.call("/api/chat/dm", { userId: sam.userId }), "DM room").roomId as string;

  const roadCode = ok(
    await sam.call("/api/codes", {
      kind: "my-setlist",
      choice: "public",
      name: "Road Set",
      songs: [{ song: chart("Road Song", "Down the open road"), copyId: null }],
      setlistCopyId: null,
    }),
    "Sam creates Road Set copy code",
  ).code as string;
  ok(await mike.call("/api/chat/setlist-code", { code: roadCode }), "Mike scans Road Set copy code");
  const roadCard = (ok(await mike.call("/api/chat/open", { roomId: dmRoomId }), "Mike DM thread").messages as ChatMessage[]).find((m) => m.kind === "setlist");
  assert.ok(roadCard, "Mike holds Road Set card");
  const roadCopyId = JSON.parse(roadCard!.text).copyId as string;

  await check("band and friend shares are listed", async () => {
    await goSetlists();
    await openSharedByMe();
    await app.until(
      `document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true" && document.querySelectorAll(".shared-by-me-row").length === 5`,
      "all 5 shared rows to appear",
      15000,
    );
    const rows = await listedRows();
    const byTitle = new Map(rows.map((r) => [r.title, r]));
    assert.deepEqual(byTitle.get("Friday Set"), { title: "Friday Set", kind: "Setlist", withText: "with The Band", hasStop: true }, "band setlist row");
    assert.deepEqual(byTitle.get("Band Anthem"), { title: "Band Anthem", kind: "Song", withText: "with The Band", hasStop: true }, "band song row");
    assert.deepEqual(byTitle.get("Porch Jam"), { title: "Porch Jam", kind: "Song", withText: "with The Band", hasStop: true }, "standalone band song row");
    assert.deepEqual(byTitle.get("Lantern Hill"), { title: "Lantern Hill", kind: "Song", withText: "with Mike", hasStop: true }, "friend song row");
    assert.equal(byTitle.get("Road Set")?.kind, "Setlist", "copy code setlist kind");
    assert.equal(byTitle.get("Road Set")?.hasStop, true, "copy code has Stop sharing");
    assert.deepEqual(await app.errors(), [], "no page errors");
  });

  await check("Cancel keeps the share", async () => {
    await clickRowStop("Friday Set");
    await app.until(`document.querySelector(".shared-by-me-ask")?.textContent.includes("Stop sharing Friday Set with The Band?")`, "band confirm prompt", 8000);
    const ask = await app.text(".shared-by-me-ask");
    assert.equal(ask.trim(), "Stop sharing Friday Set with The Band?", `exact confirm wording (${js(ask)})`);
    const confirmBtns = await site.evaluate<{ name: string; w: number; h: number }[]>(
      `[...document.querySelectorAll(".shared-by-me-confirm-actions button")].map((b) => ({ name: b.textContent.trim(), w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height }))`,
    );
    assert.deepEqual(confirmBtns.map((b) => b.name), ["Yes, stop", "Cancel"], "Yes, stop and Cancel buttons");
    for (const btn of confirmBtns) assert.ok(btn.w >= 44 && btn.h >= 44, `${btn.name} is ${btn.w}x${btn.h}`);

    await app.click("Cancel", `document.querySelector(".shared-by-me-sheet")`);
    await app.until(`!document.querySelector(".shared-by-me-confirm")`, "confirm closes on Cancel", 8000);
    assert.ok((await listedRows()).some((r) => r.title === "Friday Set"), "Friday Set stays in the sheet");
    const lib = ok(await mike.call("/api/bands/library", { bandId }), "Mike reads band library");
    assert.ok((lib.setlists as { name: string }[]).some((s) => s.name === "Friday Set"), "Friday Set still in The Band for Mike");

    // Also Cancel on the friend share.
    await clickRowStop("Lantern Hill");
    await app.until(`document.querySelector(".shared-by-me-ask")?.textContent.includes("Stop sharing Lantern Hill with Mike?")`, "friend confirm prompt", 8000);
    assert.equal((await app.text(".shared-by-me-ask")).trim(), "Stop sharing Lantern Hill with Mike?", "exact friend confirm wording");
    await app.click("Cancel", `document.querySelector(".shared-by-me-sheet")`);
    await app.until(`!document.querySelector(".shared-by-me-confirm")`, "friend confirm closes", 8000);
    assert.ok((await listedRows()).some((r) => r.title === "Lantern Hill"), "Lantern Hill stays in the sheet");
    const card = (ok(await mike.call("/api/chat/open", { roomId: dmRoomId }), "Mike DM").messages as ChatMessage[]).find((m) => m.ref === friendShareId);
    assert.ok(card?.text.includes("Up the lantern hill tonight"), "Mike's DM card still holds Lantern Hill");
  });

  await check("server error keeps the row", async () => {
    // 1. 500 on stop sharing keeps the row, shows plain words error + Try again, and Try again succeeds once server recovers.
    await site.evaluate(`(() => {
      window.__realFetch = window.fetch;
      window.fetch = function (input, init) {
        const url = String(input?.url ?? input);
        if (url.includes("/api/chat/unsend-song")) {
          return Promise.resolve(new Response(JSON.stringify({ error: "server-error" }), { status: 500, headers: { "content-type": "application/json" } }));
        }
        return window.__realFetch.apply(this, arguments);
      };
    })()`);
    try {
      await clickRowStop("Lantern Hill");
      await app.click("Yes, stop", `document.querySelector(".shared-by-me-sheet")`);
      await app.until(`!!document.querySelector(".shared-by-me-sheet [role=alert]")`, "error banner on 500", 8000);
      const errText = (await app.text(".shared-by-me-sheet [role=alert]")).trim();
      assert.ok(errText.length > 0 && !/500|server-error|ApiError/i.test(errText), `plain words error (${js(errText)})`);
      assert.ok((await listedRows()).some((r) => r.title === "Lantern Hill"), "Lantern Hill row is kept on 500");
      const retryBox = await site.evaluate<{ w: number; h: number } | null>(`(() => {
        const btn = [...document.querySelectorAll(".shared-by-me-sheet button")].find((b) => b.textContent.trim() === "Try again");
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        return { w: r.width, h: r.height };
      })()`);
      assert.ok(retryBox && retryBox.w >= 44 && retryBox.h >= 44, `Try again button is 44px (${js(retryBox)})`);
    } finally {
      await site.evaluate(`if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch; }`);
    }

    await app.click("Try again", `document.querySelector(".shared-by-me-sheet")`);
    await app.until(`![...document.querySelectorAll(".shared-by-me-title")].some((el) => el.textContent.trim() === "Lantern Hill")`, "Lantern Hill leaves after Try again", 15000);
    assert.equal(await app.text(".shared-by-me-sheet [role=alert]"), "", "error clears on success");
    const stoppedCard = (ok(await mike.call("/api/chat/open", { roomId: dmRoomId }), "Mike DM after stop").messages as ChatMessage[]).find((m) => m.ref === friendShareId);
    assert.deepEqual(stoppedCard && JSON.parse(stoppedCard.text), { stopped: true, shareId: friendShareId, title: "Lantern Hill" }, "Mike's card is stopped");

    // 2. 500 on /api/shares/mine load shows plain words error + Try again, and recovers.
    await site.evaluate(`document.querySelector(".shared-by-me-sheet [aria-label=Close]")?.click()`);
    await app.until(`!document.querySelector(".shared-by-me-sheet")`, "sheet closes", 8000);
    await site.evaluate(`(() => {
      window.__realFetch = window.fetch;
      window.fetch = function (input, init) {
        const url = String(input?.url ?? input);
        if (url.includes("/api/shares/mine")) {
          return Promise.resolve(new Response(JSON.stringify({ error: "server-error" }), { status: 500, headers: { "content-type": "application/json" } }));
        }
        return window.__realFetch.apply(this, arguments);
      };
    })()`);
    try {
      await openSharedByMe();
      await app.until(`!!document.querySelector(".shared-by-me-sheet [role=alert]")`, "load error banner on 500", 8000);
      const loadErr = (await app.text(".shared-by-me-sheet [role=alert]")).trim();
      assert.ok(loadErr.length > 0 && !/500|server-error|ApiError/i.test(loadErr), `plain words load error (${js(loadErr)})`);
    } finally {
      await site.evaluate(`if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch; }`);
    }
    await app.click("Try again", `document.querySelector(".shared-by-me-sheet")`);
    await app.until(
      `document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true" && [...document.querySelectorAll(".shared-by-me-title")].some((el) => el.textContent.trim() === "Friday Set")`,
      "list loads after Try again",
      15000,
    );
  });

  const shownWords = new Set<string>();
  await check("each refusal shows its own words, keeps the row, and Close still works", async () => {
    const SIGNED_OUT = "You're signed out. Sign in and try again.";
    const stopCases = [
      { how: "401 signed-out", status: 401, error: "signed-out", words: SIGNED_OUT },
      { how: "403 not-yours", status: 403, error: "not-yours", words: "Only the person who shared this can stop sharing it." },
      { how: "no answer (offline)", status: 0, error: "", words: "Couldn't stop sharing right now. Check your connection and try again." },
      { how: "404 not-found", status: 404, error: "not-found", words: "Couldn't stop sharing right now. Try again." },
    ];
    const loadCases = [
      { how: "401 signed-out", status: 401, error: "signed-out", words: SIGNED_OUT },
      { how: "no answer (offline)", status: 0, error: "", words: "Can't reach the server. Check your connection and try again." },
      { how: "400 bad-request", status: 400, error: "bad-request", words: "Something went wrong. Try again." },
    ];
    const stubPath = (path: string, status: number, error: string) =>
      site.evaluate(`(() => {
        window.__realFetch = window.__realFetch ?? window.fetch;
        window.fetch = function (input, init) {
          const url = String(input?.url ?? input);
          if (url.includes(${js(path)})) {
            if (${status} === 0) return Promise.reject(new TypeError("Failed to fetch"));
            return Promise.resolve(new Response(JSON.stringify({ error: ${js(error)} }), { status: ${status}, headers: { "content-type": "application/json" } }));
          }
          return window.__realFetch.apply(this, arguments);
        };
      })()`);
    const unstub = () => site.evaluate(`if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch; }`);
    const closeSheet = async (what: string) => {
      await site.evaluate(`document.querySelector(".shared-by-me-sheet [aria-label=Close]")?.click()`);
      await app.until(`!document.querySelector(".shared-by-me-sheet")`, `Close shuts the sheet after ${what}`, 8000);
    };
    const alertWords = async () => {
      const words = (await app.text(".shared-by-me-sheet [role=alert]")).trim();
      shownWords.add(words);
      return words;
    };

    await closeSheet("the server-error case");
    try {
      for (const c of stopCases) {
        await openSharedByMe();
        await app.until(`document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true"`, `sheet ready before stop ${c.how}`, 15000);
        await stubPath("/api/bands/library/unshare-song", c.status, c.error);
        await clickRowStop("Porch Jam");
        await app.click("Yes, stop", `document.querySelector(".shared-by-me-sheet")`);
        await app.until(`!!document.querySelector(".shared-by-me-sheet [role=alert]")`, `error banner on stop ${c.how}`, 8000);
        assert.equal(await alertWords(), c.words, `stop ${c.how} words`);
        assert.ok((await listedRows()).some((r) => r.title === "Porch Jam" && r.hasStop), `Porch Jam keeps its row and Stop sharing after stop ${c.how}`);
        await unstub();
        await closeSheet(`stop ${c.how}`);
      }
      const lib = ok(await mike.call("/api/bands/library", { bandId }), "Mike reads The Band library after the refused stops");
      assert.ok((lib.songs as { songId: string }[]).some((s) => s.songId === porchJam), "Porch Jam is still shared with The Band");

      for (const c of loadCases) {
        await stubPath("/api/shares/mine", c.status, c.error);
        await openSharedByMe();
        await app.until(`!!document.querySelector(".shared-by-me-sheet [role=alert]")`, `load error banner on ${c.how}`, 8000);
        assert.equal(await alertWords(), c.words, `load ${c.how} words`);
        await unstub();
        await closeSheet(`load ${c.how}`);
      }
    } finally {
      await unstub();
    }
    await openSharedByMe();
    await app.until(`document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true"`, "sheet ready after the refusal cases", 15000);
    assert.deepEqual(await app.errors(), [], "no page errors");
  });

  await check("every sentence in the MESSAGES table of src/shared-by-me.tsx is shown by a case", async () => {
    const source = readFileSync(join(root, "src", "shared-by-me.tsx"), "utf8").replace(/\r\n/g, "\n");
    const table = /\nconst MESSAGES\b[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source);
    assert.ok(table, "src/shared-by-me.tsx words every refusal from one `const MESSAGES` table, not inline branches");
    const sentences = new Set([...table[1].matchAll(/:\s*"([^"]+)"/g)].map((m) => m[1]));
    assert.ok(sentences.size > 0, "MESSAGES holds the refusal sentences");
    const unshown = [...sentences].filter((s) => !shownWords.has(s));
    assert.deepEqual(unshown, [], "each MESSAGES sentence needs a case that makes the sheet show it");
  });

  await check("Escape and outside tap close the sheet", async () => {
    // Escape closes and returns focus to the Shared by me button.
    await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await app.until(`!document.querySelector(".shared-by-me-sheet")`, "sheet closes on Escape", 8000);
    await app.until(`document.activeElement?.textContent?.trim() === "Shared by me"`, "focus returns to Shared by me button", 5000);

    // Outside tap with mouse closes.
    await openSharedByMe();
    await app.until(`document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true"`, "sheet ready for mouse backdrop tap", 15000);
    const outsidePoint = async () =>
      site.evaluate<{ x: number; y: number }>(`(() => {
        const sheet = document.querySelector(".shared-by-me-sheet").getBoundingClientRect();
        return { x: Math.max(8, Math.round(innerWidth / 2)), y: Math.max(8, Math.round(sheet.top / 2)) };
      })()`);
    const p1 = await outsidePoint();
    await tapAt(p1.x, p1.y, "mouse");
    await app.until(`!document.querySelector(".shared-by-me-sheet")`, "sheet closes on outside mouse tap", 8000);

    // Outside tap with touch closes.
    await openSharedByMe();
    await app.until(`document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true"`, "sheet ready for touch backdrop tap", 15000);
    const p2 = await outsidePoint();
    await tapAt(p2.x, p2.y, "touch");
    await app.until(`!document.querySelector(".shared-by-me-sheet")`, "sheet closes on outside touch tap", 8000);
  });

  // Add one 60-character title to verify wrapping on narrow screens.
  const longTitle = "Midnight".repeat(7) + "Song";
  ok(
    await sam.call("/api/bands/library/share-song", { bandId, song: chart(longTitle, "Wrap this title cleanly"), choice: "public", localId: null }),
    "Sam shares long-title song",
  );

  await check("screens: 360, 390, 768, 1024, 1280 px, light and dark, touch and mouse, 44 px named buttons", async () => {
    const themeBgs = new Map<string, string>();
    try {
      for (const theme of ["day", "stage"] as const) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        for (const [width, height] of [
          [360, 780],
          [390, 844],
          [768, 1024],
          [1024, 768],
          [1280, 800],
        ] as const) {
          const at = `${width}px ${theme}`;
          const how: "touch" | "mouse" = width < 1024 ? "touch" : "mouse";
          await size(width, height);
          const trigger = await site.evaluate<{ over: number; w: number; h: number; name: string; right: number }>(`(() => {
            const btn = document.querySelector(".shared-by-me-btn");
            const r = btn.getBoundingClientRect();
            return { over: document.documentElement.scrollWidth - innerWidth, w: r.width, h: r.height, name: btn.getAttribute("aria-label") || btn.textContent.trim(), right: r.right };
          })()`);
          assert.ok(trigger.over <= 0, `${at}: no sideways scroll before opening (${trigger.over}px)`);
          assert.ok(trigger.w >= 44 && trigger.h >= 44 && trigger.name === "Shared by me", `${at}: trigger button (${js(trigger)})`);
          assert.ok(trigger.right <= width + 0.5, `${at}: trigger fits within ${width}px`);

          await tapElement(".shared-by-me-btn", how);
          await app.until(`document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true"`, `sheet ready at ${at}`, 15000);
          const layout = await site.evaluate<{
            over: number;
            sheet: { left: number; right: number; top: number; bottom: number; bg: string; color: string };
            buttons: { name: string; w: number; h: number; right: number }[];
          }>(`(() => {
            const sheet = document.querySelector(".shared-by-me-sheet");
            const sr = sheet.getBoundingClientRect();
            const css = getComputedStyle(sheet);
            const buttons = [...sheet.querySelectorAll("button")].map((b) => {
              const r = b.getBoundingClientRect();
              return { name: b.getAttribute("aria-label") || b.textContent.trim(), w: r.width, h: r.height, right: r.right };
            });
            return {
              over: document.documentElement.scrollWidth - innerWidth,
              sheet: { left: sr.left, right: sr.right, top: sr.top, bottom: sr.bottom, bg: css.backgroundColor, color: css.color },
              buttons,
            };
          })()`);
          assert.ok(layout.over <= 0, `${at}: no sideways scroll with sheet open (${layout.over}px)`);
          assert.ok(layout.sheet.left >= -0.5 && layout.sheet.right <= width + 0.5, `${at}: sheet fits horizontally (${js(layout.sheet)})`);
          assert.ok(layout.sheet.top >= -0.5 && layout.sheet.bottom <= height + 1, `${at}: sheet fits vertically (${js(layout.sheet)})`);
          assert.ok(layout.buttons.length >= 2, `${at}: sheet has Close and Stop sharing buttons`);
          for (const btn of layout.buttons) {
            assert.ok(btn.w >= 44 && btn.h >= 44, `${at}: button ${btn.name} is ${btn.w}x${btn.h}`);
            assert.ok(btn.name.length > 0, `${at}: button has accessible name`);
            assert.ok(btn.right <= layout.sheet.right + 1, `${at}: button ${btn.name} stays inside sheet`);
          }
          if (width === 390) themeBgs.set(theme, `${layout.sheet.bg}|${layout.sheet.color}`);

          // Verify confirmation buttons at 360px too.
          if (width === 360) {
            await clickRowStop("Friday Set");
            await app.until(`!!document.querySelector(".shared-by-me-confirm")`, `confirm at ${at}`, 5000);
            const cBtns = await site.evaluate<{ name: string; w: number; h: number; right: number; sheetRight: number }[]>(`(() => {
              const sheetRight = document.querySelector(".shared-by-me-sheet").getBoundingClientRect().right;
              return [...document.querySelectorAll(".shared-by-me-confirm button")].map((b) => {
                const r = b.getBoundingClientRect();
                return { name: b.getAttribute("aria-label") || b.textContent.trim(), w: r.width, h: r.height, right: r.right, sheetRight };
              });
            })()`);
            for (const btn of cBtns) {
              assert.ok(btn.w >= 44 && btn.h >= 44 && btn.right <= btn.sheetRight + 1, `${at}: confirm ${btn.name} (${js(btn)})`);
            }
            await app.click("Cancel", `document.querySelector(".shared-by-me-sheet")`);
          }

          await tapElement(".shared-by-me-sheet [aria-label=Close]", how);
          await app.until(`!document.querySelector(".shared-by-me-sheet")`, `sheet closed at ${at}`, 8000);
        }
      }
      assert.notEqual(themeBgs.get("day"), themeBgs.get("stage"), `day and stage themes differ (${js([...themeBgs])})`);
    } finally {
      await site.evaluate(`document.documentElement.dataset.theme = "stage"`);
      await size(390);
    }
  });

  await check("double tap on Yes, stop sends one request", async () => {
    await goSetlists();
    await openSharedByMe();
    await app.until(
      `document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true" && [...document.querySelectorAll(".shared-by-me-title")].some((el) => el.textContent.trim() === "Porch Jam")`,
      "Porch Jam in Shared by me",
      15000,
    );
    await site.evaluate(`(() => {
      window.__stopCalls = 0;
      window.__realFetch = window.fetch;
      window.fetch = function (input, init) {
        if (String(input?.url ?? input).includes("/api/bands/library/unshare-song")) window.__stopCalls += 1;
        return window.__realFetch.apply(this, arguments);
      };
    })()`);
    try {
      await clickRowStop("Porch Jam");
      // Two taps before React paints the busy state: the second must not send a second request or show an error.
      await site.evaluate(`(() => { const yes = document.querySelector(".shared-by-me-yes"); yes.click(); yes.click(); })()`);
      await app.until(`![...document.querySelectorAll(".shared-by-me-title")].some((el) => el.textContent.trim() === "Porch Jam")`, "Porch Jam leaves after a double tap", 15000);
      await settle(600);
      assert.equal(await site.evaluate<number>("window.__stopCalls"), 1, "one unshare request for a double tap");
      assert.equal(await app.text(".shared-by-me-sheet [role=alert]"), "", "no error after a double tap");
    } finally {
      // Close even on a failure, so the next case opens a fresh sheet.
      await site.evaluate(`if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch; }`);
      await site.evaluate(`document.querySelector(".shared-by-me-sheet [aria-label=Close]")?.click()`);
      await app.until(`!document.querySelector(".shared-by-me-sheet")`, "sheet closes", 8000);
    }
  });

  await check("an older server reply without codes or skipped still lists", async () => {
    // A Worker from before copy codes answered only { band, friends }.
    const oldReply = {
      band: [{ bandId, bandName: "The Band", kind: "song", id: "old-band-song", title: "Old Shape Song", sharedAt: 2 }],
      friends: [{ userId: mike.userId, name: "Mike", shareId: "old-friend-share", title: "Old Friend Song", sentAt: 1 }],
    };
    await site.evaluate(`(() => {
      window.__realFetch = window.fetch;
      window.fetch = function (input, init) {
        if (String(input?.url ?? input).includes("/api/shares/mine")) {
          return Promise.resolve(new Response(${js(js(oldReply))}, { status: 200, headers: { "content-type": "application/json" } }));
        }
        return window.__realFetch.apply(this, arguments);
      };
    })()`);
    try {
      await openSharedByMe();
      await app.until(`document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true"`, "old-shape sheet ready", 15000);
      const oldRows = await listedRows();
      assert.deepEqual(
        oldRows,
        [
          { title: "Old Shape Song", kind: "Song", withText: "with The Band", hasStop: true },
          { title: "Old Friend Song", kind: "Song", withText: "with Mike", hasStop: true },
        ],
        `old-shape rows (${js(oldRows)}; ${js(await app.text(".shared-by-me-sheet"))})`,
      );
      assert.ok(!(await app.text(".shared-by-me-sheet")).includes("You share nothing yet."), "no empty state beside rows");
      assert.deepEqual(await app.errors(), [], "no page errors on an old-shape reply");
    } finally {
      await site.evaluate(`if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch; }`);
      await site.evaluate(`document.querySelector(".shared-by-me-sheet [aria-label=Close]")?.click()`);
      await app.until(`!document.querySelector(".shared-by-me-sheet")`, "sheet closes", 8000);
    }
  });

  const closeSheet = async () => {
    await site.evaluate(`document.querySelector(".shared-by-me-sheet [aria-label=Close]")?.click()`);
    await app.until(`!document.querySelector(".shared-by-me-sheet")`, "sheet closes", 8000);
  };
  const pressEscape = async () => {
    await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await settle(150);
  };
  const openWithRow = async (title: string) => {
    await openSharedByMe();
    await app.until(
      `document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true" && [...document.querySelectorAll(".shared-by-me-title")].some((el) => el.textContent.trim() === ${js(title)})`,
      `${title} in Shared by me`,
      15000,
    );
  };

  await check("rooms the server could not check say so, offer Try again, and hide the empty state", async () => {
    // The Worker counts rooms it could not read in `skipped`; an empty list then is not "nothing shared".
    const replies = [
      { band: [], friends: [], codes: [], skipped: 1 },
      { band: [], friends: [], codes: [], skipped: 0 },
    ];
    await site.evaluate(`(() => {
      window.__mineReplies = ${js(replies)};
      window.__mineCalls = 0;
      window.__realFetch = window.fetch;
      window.fetch = function (input, init) {
        if (String(input?.url ?? input).includes("/api/shares/mine")) {
          const reply = window.__mineReplies[Math.min(window.__mineCalls, window.__mineReplies.length - 1)];
          window.__mineCalls += 1;
          return Promise.resolve(new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } }));
        }
        return window.__realFetch.apply(this, arguments);
      };
    })()`);
    const NOTICE = "Some rooms couldn't be checked right now. Try again in a moment.";
    const EMPTY = "You share nothing yet.";
    try {
      await openSharedByMe();
      await app.until(`document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true"`, "skipped sheet ready", 15000);
      const seen = await site.evaluate<{ text: string; retry: { w: number; h: number; name: string } | null }>(`(() => {
        const sheet = document.querySelector(".shared-by-me-sheet");
        const btn = [...sheet.querySelectorAll("button")].find((b) => b.textContent.trim() === "Try again");
        const r = btn?.getBoundingClientRect();
        return { text: sheet.textContent, retry: btn ? { w: r.width, h: r.height, name: btn.getAttribute("aria-label") || btn.textContent.trim() } : null };
      })()`);
      assert.ok(seen.text.includes(NOTICE), `the sheet says some rooms were not checked (${js(seen.text)})`);
      assert.ok(!seen.text.includes(EMPTY), `no "${EMPTY}" while rooms are unchecked (${js(seen.text)})`);
      assert.ok(seen.retry && seen.retry.w >= 44 && seen.retry.h >= 44 && seen.retry.name === "Try again", `a 44 px Try again beside the notice (${js(seen.retry)})`);

      await app.click("Try again", `document.querySelector(".shared-by-me-sheet")`);
      await app.until(
        `window.__mineCalls === 2 && document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true" && document.querySelector(".shared-by-me-sheet").textContent.includes(${js(EMPTY)})`,
        "Try again asks again and shows the empty state once every room was checked",
        15000,
      );
      assert.ok(!(await app.text(".shared-by-me-sheet")).includes(NOTICE), "the notice leaves once every room was checked");
    } finally {
      await site.evaluate(`if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch; }`);
      await closeSheet();
    }
  });

  await check("Escape with the confirm open cancels the confirm and keeps the sheet", async () => {
    await openWithRow("Road Set");
    try {
      await clickRowStop("Road Set");
      await app.until(`!!document.querySelector(".shared-by-me-confirm")`, "Road Set confirm", 5000);
      await pressEscape();
      await app.until(`!document.querySelector(".shared-by-me-confirm")`, "the confirm leaves on Escape", 5000);
      assert.ok(await site.evaluate<boolean>(`!!document.querySelector(".shared-by-me-sheet[role=dialog]")`), "the sheet stays open after Escape on the confirm");
      assert.ok((await listedRows()).some((r) => r.title === "Road Set" && r.hasStop), "Road Set keeps its Stop sharing button");
      await pressEscape();
      await app.until(`!document.querySelector(".shared-by-me-sheet")`, "a second Escape closes the sheet", 8000);
    } finally {
      await closeSheet();
    }
  });

  await check("a slow Stop sharing says Stopping… until the reply", async () => {
    await openWithRow("Road Set");
    // Hold the copy code's stop, then answer 500 so Road Set stays shared for the last case.
    await site.evaluate(`(() => {
      window.__realFetch = window.fetch;
      window.fetch = function (input, init) {
        if (String(input?.url ?? input).includes("/api/chat/unsend-setlist")) {
          return new Promise((resolve) => {
            window.__releaseStop = () => resolve(new Response(JSON.stringify({ error: "server-error" }), { status: 500, headers: { "content-type": "application/json" } }));
          });
        }
        return window.__realFetch.apply(this, arguments);
      };
    })()`);
    try {
      await clickRowStop("Road Set");
      await app.click("Yes, stop", `document.querySelector(".shared-by-me-sheet")`);
      await app.until(`typeof window.__releaseStop === "function"`, "the stop request is out", 5000);
      await settle(300);
      const held = await site.evaluate<{ yes: string; yesOff: boolean; cancelOff: boolean }>(`(() => {
        const yes = document.querySelector(".shared-by-me-yes");
        return { yes: yes?.textContent.trim() ?? "", yesOff: !!yes?.disabled, cancelOff: !!document.querySelector(".shared-by-me-cancel")?.disabled };
      })()`);
      assert.deepEqual(held, { yes: "Stopping…", yesOff: true, cancelOff: true }, "the confirm says Stopping… while the reply is out");
      await site.evaluate("window.__releaseStop()");
      await app.until(`!!document.querySelector(".shared-by-me-sheet [role=alert]")`, "error after the held reply", 8000);
      assert.ok((await listedRows()).some((r) => r.title === "Road Set"), "Road Set is kept on 500");
    } finally {
      await site.evaluate(`window.__releaseStop?.(); delete window.__releaseStop; if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch; }`);
      await closeSheet();
    }
  });

  await check("Shared by me's code blocked: the sheet says it couldn't load, and the next open loads it", async () => {
    // A fresh page has not loaded the sheet's chunk yet; bypass the service worker so the block reaches it.
    await site.send("Network.enable");
    await site.send("Network.setBypassServiceWorker", { bypass: true });
    await site.send("Network.setCacheDisabled", { cacheDisabled: true });
    await site.send("Network.setBlockedURLs", { urls: ["*/assets/shared-by-me-*"] });
    try {
      await reloadAt("#/setlists");
      await app.until(`!!document.querySelector(".setlists-actions")`, "Setlists after reload", 15000);
      await app.click("Shared by me", `document.querySelector(".setlists-actions")`);
      await app.until(`!!document.querySelector(".shared-by-me-sheet[role=alertdialog]")`, "the couldn't-load sheet", 15000);
      const refused = await site.evaluate<{ text: string; sheet: boolean }>(`({
        text: document.querySelector(".shared-by-me-sheet[role=alertdialog] [role=alert]")?.textContent.trim() ?? "",
        sheet: !!document.querySelector(".shared-by-me-sheet[role=dialog]"),
      })`);
      assert.deepEqual(refused, { text: "Shared by me couldn't load. Check your connection and try again.", sheet: false }, "the sheet says why");
      await closeSheet();

      await site.send("Network.setBlockedURLs", { urls: [] });
      await openWithRow("Road Set");
      await closeSheet();
    } finally {
      await site.send("Network.setBlockedURLs", { urls: [] });
      await site.send("Network.setBypassServiceWorker", { bypass: false });
      await site.send("Network.setCacheDisabled", { cacheDisabled: false });
      await site.send("Network.disable");
    }
  });

  await check("an older load that answers after a stop does not bring the row back", async () => {
    // Load 1 lists Race Song with a room unchecked; Try again sends load 2, held; Race Song is stopped while it is out.
    // Load 2 then answers with Race Song still in it: that reply is older than the stop and must not list it again.
    const RACE = "Race Song";
    const raceRow = { bandId, bandName: "The Band", kind: "song", id: "race-song", title: RACE, sharedAt: 5 };
    await site.evaluate(`(() => {
      window.__mineCalls = 0;
      window.__unshareCalls = 0;
      window.__realFetch = window.fetch;
      const answer = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      window.fetch = function (input, init) {
        const url = String(input?.url ?? input);
        if (url.includes("/api/shares/mine")) {
          window.__mineCalls += 1;
          if (window.__mineCalls === 1) return Promise.resolve(answer({ band: [${js(raceRow)}], friends: [], codes: [], skipped: 1 }));
          if (window.__mineCalls === 2) {
            return new Promise((resolve) => { window.__releaseMine = () => resolve(answer({ band: [${js(raceRow)}], friends: [], codes: [], skipped: 0 })); });
          }
          return Promise.resolve(answer({ band: [], friends: [], codes: [], skipped: 0 }));
        }
        if (url.includes("/api/bands/library/unshare-song")) {
          window.__unshareCalls += 1;
          return Promise.resolve(answer({ ok: true }));
        }
        return window.__realFetch.apply(this, arguments);
      };
    })()`);
    try {
      await openWithRow(RACE);
      await app.click("Try again", `document.querySelector(".shared-by-me-sheet")`);
      await app.until(`typeof window.__releaseMine === "function"`, "the second load is out", 5000);
      await clickRowStop(RACE);
      await app.click("Yes, stop", `document.querySelector(".shared-by-me-sheet")`);
      await app.until(`![...document.querySelectorAll(".shared-by-me-title")].some((el) => el.textContent.trim() === ${js(RACE)})`, "Race Song leaves at once", 8000);
      await site.evaluate("window.__releaseMine()");
      await app.until(`document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true"`, "the sheet is ready after the late reply", 8000);
      await settle(400);
      const after = await site.evaluate<{ titles: string[]; unshares: number; empty: boolean }>(`({
        titles: [...document.querySelectorAll(".shared-by-me-title")].map((el) => el.textContent.trim()),
        unshares: window.__unshareCalls,
        empty: document.querySelector(".shared-by-me-sheet").textContent.includes("You share nothing yet."),
      })`);
      assert.deepEqual(after, { titles: [], unshares: 1, empty: true }, "the late reply does not bring Race Song back");
      assert.deepEqual(await app.errors(), [], "no page errors on a late reply");
    } finally {
      await site.evaluate(`window.__releaseMine?.(); delete window.__releaseMine; if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch; }`);
      await closeSheet();
    }
  });

  await check("Stop sharing removes it on both phones", async () => {
    // 1. On Mike's phone, Friday Set is in Shared with me.
    await signInAs(mike, "#/setlists");
    await app.until(
      `document.querySelector(".shared-setlists")?.dataset.ready === "true" && [...document.querySelectorAll(".shared-setlist-row .song-title")].some((el) => el.textContent.trim() === "Friday Set")`,
      "Mike sees Friday Set in Shared with me",
      15000,
    );

    // 2. On Sam's phone, Sam stops sharing Friday Set from Shared by me.
    await signInAs(sam, "#/setlists");
    // Sam's own Shared with me lists the band's setlists too: the second screen on Sam's phone.
    const samSharedHas = `[...document.querySelectorAll(".shared-setlist-row .song-title")].some((el) => el.textContent.trim() === "Friday Set")`;
    await app.until(`document.querySelector(".shared-setlists")?.dataset.ready === "true" && ${samSharedHas}`, "Sam sees Friday Set in his Shared with me", 15000);
    await openSharedByMe();
    await app.until(
      `document.querySelector(".shared-by-me-sheet")?.dataset.ready === "true" && [...document.querySelectorAll(".shared-by-me-title")].some((el) => el.textContent.trim() === "Friday Set")`,
      "Sam sees Friday Set in Shared by me",
      15000,
    );
    await site.evaluate("window.__noReload = true");
    await clickRowStop("Friday Set");
    await app.until(`document.querySelector(".shared-by-me-ask")?.textContent.trim() === "Stop sharing Friday Set with The Band?"`, "Friday Set confirm", 5000);
    await app.click("Yes, stop", `document.querySelector(".shared-by-me-sheet")`);
    await app.until(`![...document.querySelectorAll(".shared-by-me-title")].some((el) => el.textContent.trim() === "Friday Set")`, "Friday Set leaves Sam's list at once", 15000);
    await app.until(`!${samSharedHas}`, "Friday Set leaves Sam's own Shared with me without a reload", 15000);
    assert.equal(await site.evaluate<boolean>("window.__noReload === true"), true, "removed without reloading Sam's page");

    // Stop remaining shares (longTitle, Road Set; Porch Jam went in the double-tap case) so empty state returns.
    for (const remaining of [longTitle, "Road Set"]) {
      await clickRowStop(remaining);
      await app.click("Yes, stop", `document.querySelector(".shared-by-me-sheet")`);
      await app.until(
        `![...document.querySelectorAll(".shared-by-me-title")].some((el) => el.textContent.trim() === ${js(remaining)})`,
        `${remaining} leaves Sam's list`,
        15000,
      );
    }
    await app.until(`document.querySelector(".shared-by-me-sheet")?.textContent.includes("You share nothing yet.")`, "empty state after stopping all shares", 10000);
    await site.evaluate(`document.querySelector(".shared-by-me-sheet [aria-label=Close]")?.click()`);
    await app.until(`!document.querySelector(".shared-by-me-sheet")`, "sheet closes", 8000);

    // 3. On Mike's phone, Friday Set has left Shared with me, and Road Set copy code is gone.
    await signInAs(mike, "#/setlists");
    await app.until(`document.querySelector(".shared-setlists")?.dataset.ready === "true"`, "Mike's Shared with me ready", 15000);
    await settle(600);
    const mikeShared = await site.evaluate<string[]>(`[...document.querySelectorAll(".shared-setlist-row .song-title")].map((el) => el.textContent.trim())`);
    assert.ok(!mikeShared.includes("Friday Set"), `Friday Set left Mike's Shared with me (${js(mikeShared)})`);
    const mikeLib = ok(await mike.call("/api/bands/library", { bandId }), "Mike reads The Band library");
    assert.deepEqual(mikeLib.setlists, [], "no band setlists left on server");
    assert.deepEqual(mikeLib.songs, [], "no band songs left on server");
    const liveRes = ok(await mike.call("/api/shares/live", { ids: [roadCopyId] }), "Mike checks Road Set copy");
    assert.deepEqual(liveRes.gone, [roadCopyId], "Road Set copy code is gone for Mike");
    assert.deepEqual(await app.errors(), [], "no page errors");
  });
} finally {
  await site.close();
  await worker.dispose();
}

console.log(failed ? `check:shared-by-me: ${failed} failed` : "check:shared-by-me passed");
process.exit(failed ? 1 : 0);
