import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { newSalt, passwordKey } from "../src/password.ts";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { startMockGoogle, type MockUser } from "./mock-google.ts";

/**
 * check:display-name-clean — a display name can't hide behind invisible or direction-flipping characters
 * (worker/directory-account.ts `displayName`, and the name a new Google account takes), and a band's Members rows show
 * each player's @handle (worker/room-members.ts fills it on every BandView reply; src/band-page.tsx shows it after the
 * name). Bidi controls (U+202A-202E, U+2066-2069, U+200E, U+200F, U+061C) and zero-width characters (U+200B, U+200C,
 * U+2060, U+FEFF) go; U+200D stays only inside an emoji sequence, so a joined emoji stays whole. A name of nothing but
 * those is bad-name. Real Worker (Miniflare), a mock Google and headless Edge/Chrome.
 *
 * Cases, by name: "bidi zero-width", "accents emoji", "no literal credential", "member row handle". DNC_SEED moves the
 * 500-string loop's seed; DNC_SHOTS=<folder> saves a screenshot per width and theme; DNC_GOOGLE_CLIENT_SECRET sets the
 * mock Google's client secret (a fresh random one per run otherwise).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Reply = { status: number; body: Record<string, Loose> };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.DNC_SHOTS ?? "";
const SEED = Number(process.env.DNC_SEED ?? 20261215);

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

// ---- displayName itself, bundled from the Worker source so the check reads the code that ships.
const bundle = await build({
  entryPoints: [join(root, "worker/directory-account.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  logLevel: "silent",
});
const { displayName } = (await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`)) as {
  displayName(value: unknown): string;
};
const refusal = (value: unknown) => {
  try {
    return { saved: displayName(value) };
  } catch (error) {
    return { refused: (error as { reason?: string }).reason ?? String(error) };
  }
};

const BIDI = ["\u202A", "\u202B", "\u202C", "\u202D", "\u202E", "\u2066", "\u2067", "\u2068", "\u2069", "\u200E", "\u200F", "\u061C"];
const ZERO_WIDTH = ["\u200B", "\u200C", "\u2060", "\uFEFF"];
const HIDDEN = new Set([...BIDI, ...ZERO_WIDTH]);
const ZWJ = "\u200D";
const PICT = /^\p{Extended_Pictographic}$/u;
const MODIFIER = /^(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])$/u;
const hex = (text: string) => [...text].map((ch) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`).join(" ");

/** A U+200D sits between two pictographs (the one before may carry one FE0F or skin tone). */
function joinsEmoji(chars: string[], at: number) {
  let before = at - 1;
  if (before >= 0 && MODIFIER.test(chars[before])) before -= 1;
  return before >= 0 && PICT.test(chars[before]) && at + 1 < chars.length && PICT.test(chars[at + 1]);
}

/** What the brief's rule saves, worked out code point by code point rather than with the shipped regex. */
function expected(text: string) {
  const chars = [...text].filter((ch) => !HIDDEN.has(ch));
  return chars
    .filter((ch, at) => ch !== ZWJ || joinsEmoji(chars, at))
    .join("")
    .trim()
    .replace(/\s+/g, " ");
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = [
  "a",
  "B",
  "z",
  "é",
  "ñ",
  "Ü",
  "ø",
  "ß",
  "李",
  "Ω",
  "1",
  "-",
  "'",
  " ",
  "  ",
  "\t",
  "\u{1F469}",
  "\u{1F468}",
  "\u{1F467}",
  "\u{1F4BB}",
  "❤",
  "\u{1F3F3}",
  "\u{1F308}",
  "\u{1F3B8}",
  "\uFE0F",
  "\u{1F3FB}",
  "\u{1F3FD}",
  ZWJ,
  ZWJ,
  ZWJ,
  ...BIDI,
  ...ZERO_WIDTH,
];

await check("bidi zero-width (displayName)", () => {
  assert.equal(displayName("Ana\u202E"), "Ana", `"Ana\\u202E" saves as Ana`);
  assert.equal(displayName("A\u200Bna"), "Ana", `"A\\u200Bna" saves as Ana`);
  for (const ch of [...HIDDEN, ZWJ]) {
    assert.equal(displayName(`A${ch}na`), "Ana", `${hex(ch)} inside a name goes`);
    assert.equal(displayName(`${ch} Ana ${ch}`), "Ana", `${hex(ch)} around a name goes, and the spaces it hid trim`);
  }
  assert.equal(displayName("\u202ESam\u202C Rivera"), "Sam Rivera", "a flipped run goes back to plain text");
  for (const only of ["\u200B", "\u200B\u200C\u2060\uFEFF", "\u200D", " \u200B \u202E ", [...HIDDEN, ZWJ].join("")])
    assert.deepEqual(refusal(only), { refused: "bad-name" }, `a name of only ${hex(only)} is bad-name`);
  assert.deepEqual(refusal(`${"a".repeat(40)}\u200B`), { saved: "a".repeat(40) }, "a zero-width character does not count toward the 40");
});

await check("bidi zero-width (seeded 500)", () => {
  const seen = { saved: 0, refused: 0, stripped: 0, keptJoiner: 0 };
  for (let index = 0; index < 500; index += 1) {
    const seed = SEED + index;
    const next = mulberry32(seed);
    const text = Array.from({ length: 1 + Math.floor(next() * 16) }, () => PIECES[Math.floor(next() * PIECES.length)]).join("");
    const want = expected(text);
    const got = refusal(text);
    const where = `seed ${seed} (DNC_SEED=${SEED}, string ${index}) input ${hex(text)}`;
    if (want.length < 1 || want.length > 40) {
      assert.deepEqual(got, { refused: "bad-name" }, `${where}: bad-name`);
      seen.refused += 1;
      continue;
    }
    seen.saved += 1;
    if ([...text].some((ch) => HIDDEN.has(ch))) seen.stripped += 1;
    if (want.includes(ZWJ)) seen.keptJoiner += 1;
    assert.ok("saved" in got, `${where}: refused ${got.refused}`);
    const chars = [...got.saved!];
    const hidden = chars.find((ch) => HIDDEN.has(ch));
    assert.equal(hidden, undefined, `${where}: kept ${hidden && hex(hidden)} in ${hex(got.saved!)}`);
    chars.forEach((ch, at) => ch === ZWJ && assert.ok(joinsEmoji(chars, at), `${where}: a U+200D not between two pictographs in ${hex(got.saved!)}`));
    assert.equal(got.saved, want, `${where}: saved ${hex(got.saved!)}, want ${hex(want)}`);
  }
  // The loop proves nothing unless it saw every kind of string.
  for (const [kind, count] of Object.entries(seen)) assert.ok(count >= 5, `seed ${SEED}: only ${count} ${kind} strings in 500 (${js(seen)})`);
  console.log(`     seed ${SEED}: ${js(seen)}`);
});

const KEPT = [
  "José Ñúñez",
  "Zoë Brontë-Æsir",
  "Łukasz Żółć",
  "李小龍",
  "Ana 🎸",
  "Sam \u{1F469}\u200D\u{1F4BB}",
  "\u{1F468}\u200D\u{1F469}\u200D\u{1F467} Lee",
  "Kim \u{1F469}\u{1F3FD}\u200D\u{1F4BB}",
  "Pat ❤\uFE0F\u200D\u{1F525}",
  "Rae \u{1F3F3}\uFE0F\u200D\u{1F308}",
  "O'Brien",
];

await check("accents emoji (displayName)", () => {
  for (const name of KEPT) assert.equal(displayName(name), name, `${name} (${hex(name)}) saves unchanged`);
  assert.equal(displayName("A\u200Dna"), "Ana", `"A\\u200Dna" saves as Ana`);
  assert.equal(displayName("\u200D\u{1F3B8}"), "\u{1F3B8}", "a joiner with no emoji before it goes");
  assert.equal(displayName("\u{1F3B8}\u200D"), "\u{1F3B8}", "a joiner with no emoji after it goes");
  assert.equal(displayName("\u{1F469}\u200D\u200D\u{1F4BB}"), "\u{1F469}\u{1F4BB}", "a doubled joiner goes");
});

// The laptop guardrail's secrets rule (cooks guardrails-lib.ps1, "hard-coded credential"), run over this PR's code files.
const CREDENTIAL =
  /\b(api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|password|passwd)\b["']?\s*[:=]\s*["'][^"'\s]{16,}["']/i;
const OWNED = [
  "scripts/check-display-name-clean.ts",
  "worker/directory-account.ts",
  "worker/room-members.ts",
  "src/band-page.tsx",
  "src/bands-model.ts",
];

await check("no literal credential", () => {
  const hits = OWNED.flatMap((file) =>
    readFileSync(join(root, file), "utf8")
      .split("\n")
      .flatMap((line, at) => (CREDENTIAL.test(line) ? [`${file}:${at + 1}`] : [])),
  );
  assert.deepEqual(hits, [], `a credential literal sits at ${hits.join(", ")}; read it from process.env or make one per run`);
});

// ---- the Worker: sign-up, the Google name, and the band replies.
const CLIENT = { clientId: "check-client.apps.example", clientSecret: process.env.DNC_GOOGLE_CLIENT_SECRET || randomUUID() };
const mock = await startMockGoogle(CLIENT);
let apiBase = "";
const site = await openSite(root, "check-display-name-clean", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({
  APP_ORIGIN: origin,
  RP_ID: "localhost",
  PASSWORD_PEPPER,
  GOOGLE_ISSUER: mock.issuer,
  GOOGLE_CLIENT_ID: CLIENT.clientId,
  GOOGLE_CLIENT_SECRET: CLIENT.clientSecret,
  GOOGLE_REDIRECT_URI: `${origin}/api/auth/google/callback`,
});
apiBase = base;

/** A phone's cookie jar for the Google round trip, sending the app's Origin, with no automatic redirects. */
class Jar {
  readonly cookies = new Map<string, string>();
  async fetch(url: string, init: RequestInit = {}) {
    const target = url.startsWith(origin) ? new URL(url.slice(origin.length), base) : new URL(url, base);
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await fetch(target, {
      ...init,
      redirect: "manual",
      headers: { ...(init.headers as Record<string, string>), ...(cookie ? { cookie } : {}) },
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const at = pair.indexOf("=");
      if (pair.slice(at + 1) && !/Max-Age=0/.test(line)) this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
      else this.cookies.delete(pair.slice(0, at));
    }
    return response;
  }
  /** Signs in with Google as `as`, typing no name, and gives the new account's display name. */
  async googleName(as: MockUser) {
    const started = await this.fetch("/api/auth/google/start", {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: js({ intent: "sign-in" }),
    });
    assert.equal(started.status, 200, `Google start answers (${started.status})`);
    mock.signInAs(as);
    const consent = await fetch((await started.json()).url, { redirect: "manual" });
    const back = await this.fetch(consent.headers.get("location")!);
    assert.equal(new URL(back.headers.get("location")!).searchParams.get("google"), "new", "a new Google account");
    return (await (await this.fetch("/api/me")).json()).account.displayName as string;
  }
}

try {
  await check("bidi zero-width (sign-up API)", async () => {
    const ana = await passwordPlayer(base, origin, "Ana\u202E", "anaflip");
    assert.equal((await ana.call("/api/me")).body.account.displayName, "Ana", "a password account named Ana\\u202E is saved as Ana");
    const blank = new Phone(base);
    const salt = newSalt();
    const made = await blank.call(
      "/api/auth/password/create",
      { name: "\u200B\u2060\u202E", handle: "blankname", salt, key: await passwordKey("violet tram 42 lantern", salt) },
      { origin },
    );
    assert.deepEqual([made.status, made.body.error], [400, "bad-name"], "a name of only invisible characters is refused bad-name");
  });

  await check("bidi zero-width (Google name)", async () => {
    const gail = { sub: "100000000000000000071", email: "gail@example.test", name: "Gail\u202E\u200B Google" };
    assert.equal(await new Jar().googleName(gail), "Gail Google", "a Google name loses its invisible characters");
    const blank = { sub: "100000000000000000072", email: "blank@example.test", name: "\u200B\u202E\u2060" };
    assert.equal(await new Jar().googleName(blank), "Player", "a Google name of only invisible characters falls back to Player");
    const long = { sub: "100000000000000000073", email: "long@example.test", name: `${"a".repeat(37)}\u{1F469}\u200D\u{1F4BB}` };
    assert.equal(
      await new Jar().googleName(long),
      `${"a".repeat(37)}\u{1F469}`,
      "a long Google name cut at 40 keeps no joiner with nothing after it",
    );
  });

  await check("accents emoji (sign-up API)", async () => {
    const joined = await passwordPlayer(base, origin, "\u{1F468}\u200D\u{1F469}\u200D\u{1F467} Lee", "familylee");
    assert.equal(
      (await joined.call("/api/me")).body.account.displayName,
      "\u{1F468}\u200D\u{1F469}\u200D\u{1F467} Lee",
      "a joined emoji name is saved whole",
    );
  });

  // ---- member row handle: every BandView reply carries handles, and the Members row shows them.
  const app = await appPage(site);
  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  const sam = await site.evaluate<{ userId: string; handle: string }>(`fetch("/api/me").then((r) => r.json()).then((body) => body.account)`);
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const max = await passwordPlayer(base, origin, "Maximiliana Wolfeschlegelstein", "maximilianawolfesch2");
  const flip = await passwordPlayer(base, origin, "Dee\u202E\u200B", "deeflip");
  const handles: Record<string, string> = {
    [sam.userId]: sam.handle,
    [terry.userId]: "terrybass",
    [max.userId]: "maximilianawolfesch2",
    [flip.userId]: "deeflip",
  };
  const created = await appCalls("/api/bands/create", { name: "Porch Band" });
  const bandId = created.body.bandId as string;
  const code = (await appCalls("/api/codes", { kind: "band", bandId })).body.code as string;
  const joined = [];
  for (const who of [terry, max, flip]) joined.push({ who: who.handle, reply: await who.call("/api/bands/join", { code }) });

  await check("member row handle (every BandView reply)", async () => {
    const carries = (reply: Reply, what: string) => {
      assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
      const members = reply.body.members as { userId: string; handle?: string }[];
      for (const member of members)
        assert.equal(member.handle, handles[member.userId], `${what}: ${member.userId} carries @${handles[member.userId]}`);
      return reply.body;
    };
    carries(created, "POST /api/bands/create");
    for (const { who, reply } of joined) carries(reply, `POST /api/bands/join (${who})`);
    carries(await appCalls("/api/bands/open", { bandId }), "POST /api/bands/open");
    carries(await appCalls("/api/bands/make-admin", { bandId, userId: terry.userId }), "POST /api/bands/make-admin");
    carries(await appCalls("/api/bands/remove-admin", { bandId, userId: terry.userId }), "POST /api/bands/remove-admin");
    carries(await appCalls("/api/bands/settings", { bandId, scrollWithLeader: true }), "POST /api/bands/settings");
    const odd = await passwordPlayer(base, origin, "Odd One", "oddone");
    handles[odd.userId] = "oddone";
    carries(await odd.call("/api/bands/join", { code }), "POST /api/bands/join (oddone)");
    const after = carries(await appCalls("/api/bands/remove", { bandId, userId: odd.userId }), "POST /api/bands/remove");
    assert.equal(after.members.length, 4, "four players after Odd One is removed");
    const view = carries(await flip.call("/api/bands/open", { bandId }), "POST /api/bands/open (a member's view)");
    assert.equal(view.members.find((m: { userId: string }) => m.userId === flip.userId).name, "Dee", "Dee\\u202E\\u200B is saved as Dee");
  });

  await check("member row handle (Members row at every width, light and dark)", async () => {
    assert.ok(bandId, `the band (${js(created.body)})`);
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}?s=members`)}`);
    await app.until(
      `document.querySelector(".band-page")?.dataset.band === ${js(bandId)} && document.querySelectorAll(".band-page .bands-members li").length === 4`,
      "the four Members rows",
      15000,
    );
    for (const width of [360, 390, 768, 1024, 1280]) {
      for (const look of ["day", "stage"] as const) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 2, mobile: width < 1024 });
        await site.evaluate(`document.documentElement.dataset.theme = ${js(look)}`);
        await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
        const rows = await site.evaluate<Loose[]>(`[...document.querySelectorAll(".band-page .bands-members li")].map((li) => {
          const tag = li.querySelector(":scope > small:not(.band-member-creator)");
          const probe = document.createElement("i");
          probe.style.color = "var(--text-dim)";
          li.append(probe);
          const dim = getComputedStyle(probe).color;
          probe.remove();
          if (!tag) return { name: li.firstElementChild.textContent.trim(), tag: null };
          const r = tag.getBoundingClientRect();
          const s = getComputedStyle(tag);
          const message = [...li.querySelectorAll("button")].map((b) => b.getBoundingClientRect().height);
          const prev = tag.previousElementSibling;
          const afterName = prev === li.firstElementChild || (!!prev?.classList.contains("band-member-creator") && prev.previousElementSibling === li.firstElementChild);
          return {
            name: li.firstElementChild.firstChild.textContent.trim(), tag: tag.textContent, afterName,
            inside: !li.firstElementChild.contains(tag), color: s.color, dim, oneLine: r.height < parseFloat(s.fontSize) * 2, nowrap: s.whiteSpace === "nowrap",
            ellipsis: s.textOverflow === "ellipsis" && s.overflow === "hidden", whole: tag.scrollWidth <= tag.clientWidth + 1, onScreen: r.left >= 0 && r.right <= innerWidth && r.width > 0,
            buttons: message,
          };
        })`);
        const at = `${width} px ${look}`;
        for (const row of rows) {
          assert.ok(row.tag, `${at}: ${row.name}'s row has an @handle after the name`);
          assert.ok(row.afterName && row.inside, `${at}: ${row.name}'s @handle sits right after the name span, not inside it`);
          assert.equal(row.color, row.dim, `${at}: ${row.name}'s @handle is the muted --text-dim`);
          assert.ok(row.oneLine && row.nowrap && row.ellipsis, `${at}: ${row.name}'s @handle is one line with an ellipsis (${js(row)})`);
          assert.ok(row.whole && row.onScreen, `${at}: ${row.name}'s @handle is whole and on screen (${js(row)})`);
          for (const height of row.buttons) assert.ok(height >= 44, `${at}: ${row.name}'s row buttons keep a 44 px hit box (${height})`);
        }
        assert.deepEqual(
          rows.map((row) => row.tag),
          [`@${sam.handle}`, "@deeflip", "@maximilianawolfesch2", "@terrybass"],
          `${at}: each row shows its own player's @handle`,
        );
        assert.ok(await site.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`), `${at}: the page does not scroll sideways`);
        if (SHOTS) {
          mkdirSync(SHOTS, { recursive: true });
          await site.evaluate(`document.querySelector(".band-page .bands-members").scrollIntoView({ block: "start" })`);
          writeFileSync(
            join(SHOTS, `members-${width}-${look}.png`),
            Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"),
          );
        }
      }
    }
    const names = await app.texts(".bands-members li > span:first-child");
    assert.deepEqual(
      names,
      ["Sam RiveraAdmin", "Dee", "Maximiliana Wolfeschlegelstein", "Terry Bass"],
      "the name span reads exactly as before, the @handle outside it",
    );
    // A row squeezed narrower than its handle cuts the handle with an ellipsis on one line.
    await site.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 844, deviceScaleFactor: 2, mobile: true });
    const squeezed = await site.evaluate<Loose>(`(() => {
      const li = [...document.querySelectorAll(".band-page .bands-members li")].find((row) => row.querySelector(":scope > small:not(.band-member-creator)")?.textContent === "@maximilianawolfesch2");
      li.style.width = "96px";
      const tag = li.querySelector(":scope > small:not(.band-member-creator)");
      const out = { cut: tag.scrollWidth > tag.clientWidth, height: tag.getBoundingClientRect().height, font: parseFloat(getComputedStyle(tag).fontSize), right: tag.getBoundingClientRect().right, edge: li.getBoundingClientRect().right };
      li.style.width = "";
      return out;
    })()`);
    assert.ok(
      squeezed.cut && squeezed.height < squeezed.font * 2 && squeezed.right <= squeezed.edge + 1,
      `a long @handle in a narrow row is cut with an ellipsis on one line (${js(squeezed)})`,
    );
    const errors = (await app.errors()).filter((line) => !/Failed to fetch|NetworkError|AbortError/i.test(line));
    assert.deepEqual(errors, [], "no page errors");
  });
} finally {
  await site.close();
  await worker.dispose();
  await mock.close();
}

console.log(failed ? `check:display-name-clean: ${failed} failed` : "check:display-name-clean: all passed");
process.exit(failed ? 1 : 0);
