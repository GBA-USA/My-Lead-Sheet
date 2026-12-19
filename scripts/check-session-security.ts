/**
 * check:session-security — sign out ends that phone's session on the server, a password change or account delete needs
 * the current password, and wrong tries by someone else never lock out the right password (cook session-security).
 *
 * Cases, each printed by name: copy refused, renewed copy, old cookie, socket closes, password needs current, reauth,
 * delete needs current, lockout, cookie loop (500 seeded random payloads; `SEED=<n>` replays one run), password form.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Phone, TEST_SECRET, startApi } from "./api-session.ts";
import { openSite } from "./chrome.ts";
import { newSalt, passwordKey } from "../src/password.ts";

const PEPPER = "check-only-password-pepper-0123456789abcdef";
const MINUTE_MS = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const LOOP = 500;
const root = fileURLToPath(new URL("..", import.meta.url));
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const randomKey = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const only = process.argv.slice(2);

let failures = 0;
async function check(name: string, body: () => Promise<void>) {
  if (only.length && !only.includes(name)) return;
  try {
    await body();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** A cookie value signed with the test secret, as worker/session.ts signs: the dot-joined parts, then an HMAC-SHA256. */
const signed = (...parts: (string | number)[]) => {
  const payload = parts.join(".");
  return `${payload}.${createHmac("sha256", TEST_SECRET).update(payload).digest("base64url")}`;
};
const valueOf = (phone: Phone) => phone.cookie.slice("mls_session=".length);
const partsOf = (phone: Phone) => valueOf(phone).split(".");
/** The same cookie with its issue time moved back, re-signed, every other part kept (old or new shape). */
const aged = (phone: Phone, ms: number) => {
  const parts = partsOf(phone).slice(0, -1);
  parts[2] = String(Number(parts[2]) - ms);
  return signed(...parts);
};
const holding = (base: string, value: string) => {
  const phone = new Phone(base);
  phone.cookie = `mls_session=${value}`;
  return phone;
};

let address = 0;
/** A phone on its own network address, so one case's wrong tries never hold up another's. */
const onAddress = (base: string, ip?: string) => {
  address += 1;
  const phone = new Phone(base);
  const call = phone.call.bind(phone);
  const from = ip ?? `203.0.113.${address}`;
  phone.call = (path, body, headers = {}) => call(path, body, { "cf-connecting-ip": from, ...headers });
  return phone;
};

async function makePasswordAccount(base: string, name: string, handle: string, password: string) {
  const phone = onAddress(base);
  const salt = newSalt();
  const made = await phone.call("/api/auth/password/create", { name, handle, salt, key: await passwordKey(password, salt) });
  assert.equal(made.status, 200, `${name} makes a password account (${JSON.stringify(made.body)})`);
  return { phone, salt, userId: made.body.account.userId as string };
}

async function signInWithPassword(phone: Phone, handle: string, password: string) {
  const { salt } = (await phone.call("/api/auth/password/salt", { handle })).body;
  return phone.call("/api/auth/password/sign-in", { handle, key: await passwordKey(password, salt) });
}

type Socket = { ws: WebSocket; opened: boolean };
function openSocket(phone: Phone, room: string): Promise<Socket> {
  const ws = new WebSocket(phone.socketUrl(room), { headers: { origin: "https://app.test", cookie: phone.cookie } } as unknown as string[]);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ws, opened: false }), 5000);
    ws.addEventListener("message", () => (clearTimeout(timer), resolve({ ws, opened: true })), { once: true });
    ws.addEventListener("close", () => (clearTimeout(timer), resolve({ ws, opened: false })), { once: true });
  });
}
/** True once the server has closed the socket, false if it is still open after `ms`. */
async function closedWithin(socket: Socket, ms: number) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (socket.ws.readyState !== WebSocket.OPEN) return true;
  return false;
}

/** A small seeded PRNG (mulberry32), so a failing loop can be replayed with SEED. */
function prng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function apiChecks() {
  const { worker, base } = await startApi({ PASSWORD_PEPPER: PEPPER, PASSWORD_MINUTE_MS: String(MINUTE_MS) });
  const sockets: WebSocket[] = [];
  try {
    await check("copy refused", async () => {
      const phone = new Phone(base);
      assert.equal((await phone.createAccount("Copy Owner")).status, 200, "an account is made");
      const second = new Phone(base, phone.authenticator);
      assert.equal((await second.signIn()).status, 200, "a second phone signs in to the same account");
      const copy = holding(base, valueOf(phone));
      assert.equal((await copy.call("/api/me")).status, 200, "the copied cookie works before sign-out");
      const out = await phone.call("/api/auth/sign-out", {});
      assert.deepEqual([out.status, phone.cookie], [200, ""], "plain Sign out succeeds and clears the cookie");
      assert.equal((await copy.call("/api/me")).status, 401, "the copied cookie gets 401 at once after Sign out");
      assert.equal((await copy.call("/api/rooms/copy-room")).status, 401, "and cannot read a room");
      assert.equal((await second.call("/api/me")).status, 200, "the account's second phone stays signed in");
      const raw = await fetch(new URL("/api/me", base));
      assert.equal(raw.status, 401, "a raw request with no cookie is 401");
    });

    await check("renewed copy", async () => {
      const phone = new Phone(base);
      await phone.createAccount("Renew Owner");
      const stale = holding(base, aged(phone, 2 * DAY_MS));
      assert.equal((await stale.call("/api/me")).status, 200, "a two-day-old copy of the session still works");
      assert.ok(stale.lastSetCookie && valueOf(stale) !== aged(phone, 2 * DAY_MS), "and is renewed");
      const renewed = valueOf(stale);
      assert.equal(partsOf(stale)[3], partsOf(phone)[3], "the renewed cookie keeps the session id");
      assert.equal((await phone.call("/api/auth/sign-out", {})).status, 200, "the original signs out");
      assert.equal((await holding(base, renewed).call("/api/me")).status, 401, "the renewed copy is refused too");
      assert.equal(
        (await holding(base, aged(holding(base, renewed), 3 * DAY_MS)).call("/api/me")).status,
        401,
        "and renewing it again cannot revive it",
      );
    });

    await check("old cookie", async () => {
      const phone = new Phone(base);
      await phone.createAccount("Old Cookie");
      const [userId, version] = partsOf(phone);
      const old = signed(userId, version, Date.now() - 60_000);
      const oldPhone = holding(base, old);
      assert.equal((await oldPhone.call("/api/me")).status, 200, "a no-sid cookie signed with the session secret still signs in");
      assert.equal((await oldPhone.call("/api/auth/sign-out", {})).status, 200, "plain Sign out with it succeeds");
      assert.equal((await holding(base, old).call("/api/me")).status, 401, "a copy of the old cookie is refused after Sign out");
      const renewedOld = signed(userId, version, Date.now() - 2 * DAY_MS);
      const renewing = holding(base, renewedOld);
      assert.equal((await renewing.call("/api/me")).status, 200, "another old cookie, two days old, still works");
      assert.equal((await holding(base, renewedOld).call("/api/auth/sign-out", {})).status, 200, "its original signs out");
      assert.equal((await renewing.call("/api/me")).status, 401, "a renewed copy of that old cookie is refused too");
      assert.equal((await phone.call("/api/me")).status, 200, "the account's own new-shape session stays signed in");
    });

    await check("socket closes", async () => {
      const phone = new Phone(base);
      await phone.createAccount("Socket Owner");
      const other = new Phone(base, phone.authenticator);
      await other.signIn();
  // A room with no band or DM meta is no-room (abuse-hardening), so the sockets open in two bands this account makes.
  const bandOf = async (name: string) => (await phone.call("/api/bands/create", { name })).body.bandId as string;
  const secRoom = await bandOf("Sec Room");
  const secRoom2 = await bandOf("Sec Room 2");
      const mine = await openSocket(phone, secRoom);
      const theirs = await openSocket(other, secRoom);
      const elsewhere = await openSocket(phone, secRoom2);
      sockets.push(mine.ws, theirs.ws, elsewhere.ws);
      assert.ok(mine.opened && theirs.opened && elsewhere.opened, "both sessions open room sockets");
      const copy = holding(base, valueOf(phone));
      assert.equal((await phone.call("/api/auth/sign-out", {})).status, 200, "plain Sign out");
      assert.equal(await closedWithin(mine, 5000), true, "the signed-out session's socket closes");
      assert.equal(await closedWithin(elsewhere, 2000), true, "in every room it had open");
      assert.equal(theirs.ws.readyState, WebSocket.OPEN, "the other session's socket stays open");
      const late = await openSocket(copy, "sec-room");
      sockets.push(late.ws);
      assert.equal(late.opened, false, "a copy of the signed-out cookie cannot open a new socket");
    });

    await check("password needs current", async () => {
      const { phone, salt } = await makePasswordAccount(base, "Pat Current", "patcurrent", "violet tram 42 lantern");
      const second = onAddress(base);
      assert.equal((await signInWithPassword(second, "patcurrent", "violet tram 42 lantern")).status, 200, "a second phone signs in");
      const version = partsOf(phone)[1];
      const nextSalt = newSalt();
      const next = { salt: nextSalt, key: await passwordKey("brand new passphrase 9", nextSalt) };
      const none = await phone.call("/api/me/password", next);
      assert.deepEqual([none.status, none.body.error], [401, "wrong-password"], "no currentKey: 401");
      const wrong = await phone.call("/api/me/password", { ...next, currentKey: await passwordKey("not the password 1", salt) });
      assert.deepEqual([wrong.status, wrong.body.error], [401, "wrong-password"], "a wrong currentKey: 401");
      assert.equal(partsOf(phone)[1], version, "session_version unchanged");
      assert.equal((await second.call("/api/me")).status, 200, "the second phone is still signed in");
      assert.equal((await signInWithPassword(onAddress(base), "patcurrent", "violet tram 42 lantern")).status, 200, "the password is unchanged");
      const stranger = await new Phone(base).call("/api/me/password", { ...next, currentKey: await passwordKey("violet tram 42 lantern", salt) });
      assert.equal(stranger.status, 401, "with no cookie the route is 401 even with the right currentKey");
      const right = await phone.call("/api/me/password", { ...next, currentKey: await passwordKey("violet tram 42 lantern", salt) });
      assert.equal(right.status, 200, "the right currentKey changes it");
      assert.equal((await second.call("/api/me")).status, 401, "and signs out every other phone");
      assert.equal((await signInWithPassword(onAddress(base), "patcurrent", "brand new passphrase 9")).status, 200, "the new password works");
    });

    await check("reauth", async () => {
      const phone = new Phone(base);
      await phone.createAccount("No Password");
      const [userId, version, , sid] = partsOf(phone);
      const at = (ago: number) => holding(base, signed(userId, version, Date.now() - ago, sid, Date.now() - ago));
      const salt = newSalt();
      const first = { salt, key: await passwordKey("first password here 1", salt) };
      const stale = await at(11 * 60_000).call("/api/me/password", first);
      assert.deepEqual([stale.status, stale.body.error], [403, "reauth-needed"], "an 11-minute-old session: reauth-needed 403");
      const renewedStale = holding(base, signed(userId, version, Date.now() - 2 * DAY_MS, sid, Date.now() - 2 * DAY_MS));
      assert.equal((await renewedStale.call("/api/me")).status, 200, "a two-day-old session renews");
      const afterRenew = await renewedStale.call("/api/me/password", first);
      assert.deepEqual([afterRenew.status, afterRenew.body.error], [403, "reauth-needed"], "a renewed session is still not fresh");
      const deleteStale = await at(11 * 60_000).call("/api/me/delete", { confirm: "DELETE" });
      assert.deepEqual(
        [deleteStale.status, deleteStale.body.error],
        [403, "reauth-needed"],
        "delete from an 11-minute-old session: reauth-needed 403",
      );
      const fresh = await at(2 * 60_000).call("/api/me/password", first);
      assert.equal(fresh.status, 200, `a 2-minute-old session sets the first password (${JSON.stringify(fresh.body)})`);
    });

    await check("delete needs current", async () => {
      const { phone, salt } = await makePasswordAccount(base, "Del Current", "delcurrent", "violet tram 42 lantern");
      const wrong = await phone.call("/api/me/delete", { confirm: "DELETE", currentKey: await passwordKey("not the password 1", salt) });
      assert.deepEqual([wrong.status, wrong.body.error], [401, "wrong-password"], "a wrong currentKey: refused");
      const none = await phone.call("/api/me/delete", { confirm: "DELETE" });
      assert.deepEqual([none.status, none.body.error], [401, "wrong-password"], "no currentKey: refused");
      assert.equal((await phone.call("/api/me")).status, 200, "the account is still there and signed in");
      assert.equal((await signInWithPassword(onAddress(base), "delcurrent", "violet tram 42 lantern")).status, 200, "its password still signs in");
      const right = await phone.call("/api/me/delete", { confirm: "DELETE", currentKey: await passwordKey("violet tram 42 lantern", salt) });
      assert.equal(right.status, 200, "the right currentKey deletes it");
      assert.equal((await signInWithPassword(onAddress(base), "delcurrent", "violet tram 42 lantern")).status, 401, "then it is gone");
    });

    await check("lockout", async () => {
      await makePasswordAccount(base, "Lock Owner", "lockowner", "violet tram 42 lantern");
      // The right key is worked out before the wrong tries, so 600,000 PBKDF2 rounds cannot outlast the wait.
      const { salt } = (await onAddress(base).call("/api/auth/password/salt", { handle: "lockowner" })).body;
      const rightKey = await passwordKey("violet tram 42 lantern", salt);
      const attacker = onAddress(base, "198.18.0.1");
      let last;
      for (let n = 1; n <= 6; n += 1) last = await attacker.call("/api/auth/password/sign-in", { handle: "lockowner", key: randomKey() });
      assert.equal(last!.status, 429, "after 6 wrong tries on @lockowner from address A the name is waiting");
      const owner = onAddress(base, "198.18.0.2");
      const right = await owner.call("/api/auth/password/sign-in", { handle: "lockowner", key: rightKey });
      assert.equal(right.status, 200, `the right password from address B signs in during the wait (${JSON.stringify(right.body)})`);
      for (let n = 1; n <= 6; n += 1) await attacker.call("/api/auth/password/sign-in", { handle: "lockowner", key: randomKey() });
      const wrongB = await onAddress(base, "198.18.0.3").call("/api/auth/password/sign-in", { handle: "lockowner", key: randomKey() });
      assert.deepEqual([wrongB.status, wrongB.body.error], [429, "wait"], "a wrong try during the wait gets 429");
      const crowd = onAddress(base, "198.18.0.4");
      await Promise.all(Array.from({ length: 30 }, (_, n) => crowd.call("/api/auth/password/sign-in", { handle: `crowd${n}x`, key: randomKey() })));
      const blocked = await crowd.call("/api/auth/password/sign-in", { handle: "lockowner", key: rightKey });
      assert.deepEqual(
        [blocked.status, blocked.body.error],
        [429, "wait"],
        "the address counter still runs first: a waiting address is refused even with the right password",
      );
    });

    await check("cookie loop", async () => {
      const seed = Number(process.env.SEED) || Date.now() % 2147483647;
      const random = prng(seed);
      const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
      const accounts: { userId: string; version: string }[] = [];
      for (let n = 0; n < 4; n += 1) {
        const phone = new Phone(base);
        await phone.createAccount(`Loop ${n}`);
        const [userId, version] = partsOf(phone);
        accounts.push({ userId, version });
      }
      const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.";
      const wrongs: string[] = [];
      for (let n = 0; n < LOOP; n += 1) {
        const { userId, version } = pick(accounts);
        const issuedAt = Date.now() - Math.floor(random() * 89 * DAY_MS);
        const sid = Buffer.from(Array.from({ length: 16 }, () => Math.floor(random() * 256))).toString("base64url");
        const shape = random() < 0.5 ? "old" : "new";
        let value = shape === "old" ? signed(userId, version, issuedAt) : signed(userId, version, issuedAt, sid, issuedAt);
        const tampered = random() < 0.4;
        if (tampered) {
          // A changed payload character, or the signature's first character (it carries 6 full bits, unlike the last).
          const signatureAt = value.lastIndexOf(".") + 1;
          const at = random() < 0.5 ? signatureAt : Math.floor(random() * (signatureAt - 1));
          const swap = pick([...chars].filter((char) => char !== value[at]));
          value = value.slice(0, at) + swap + value.slice(at + 1);
        }
        const revoked = !tampered && random() < 0.3;
        if (revoked) await holding(base, value).call("/api/auth/sign-out", {});
        const status = (await holding(base, value).call("/api/me")).status;
        const want = tampered || revoked ? 401 : 200;
        if (status !== want) wrongs.push(`#${n} ${shape}${tampered ? " tampered" : ""}${revoked ? " revoked" : ""}: ${status}, want ${want}`);
      }
      assert.deepEqual(wrongs.slice(0, 5), [], `seed ${seed}: ${wrongs.length} of ${LOOP} payloads answered wrong (replay with SEED=${seed})`);
      console.log(`     cookie loop seed ${seed}: ${LOOP} payloads, all answered right`);
    });
  } finally {
    for (const ws of sockets) ws.close();
    await worker.dispose();
  }
}

async function screenChecks() {
  await check("password form", async () => {
    let apiBase = "";
    const site = await openSite(root, "check-session-security", () => apiBase);
    const origin = site.origin.replace("127.0.0.1", "localhost");
    const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER: PEPPER });
    apiBase = base;
    const js = JSON.stringify;
    const until = async (expression: string, what: string, ms = 15000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
      throw new Error(`timed out waiting for ${what} (${await site.evaluate<string>(`document.querySelector(".account-sheet")?.innerText ?? ""`)})`);
    };
    const atStep = (name: string) => until(`document.querySelector(".account-sheet")?.dataset.step === ${js(name)}`, `the ${name} screen`);
    const click = (text: string) =>
      site.evaluate<boolean>(
        `(() => { const el = [...document.querySelectorAll(".account-sheet button")].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled); el?.click(); return !!el; })()`,
      );
    const type = async (label: string, text: string) => {
      await site.evaluate(
        `(() => { const input = [...document.querySelectorAll(".account-sheet label")].find((l) => l.textContent.trim() === ${js(label)}).control; input.focus(); input.select(); })()`,
      );
      await site.send("Input.insertText", { text });
    };
    const labels = () => site.evaluate<string[]>(`[...document.querySelectorAll(".account-sheet label")].map((l) => l.textContent.trim())`);
    const alert = () =>
      until(`!!document.querySelector(".account-sheet [role=alert]")`, "an error").then(() =>
        site.evaluate<string>(`document.querySelector(".account-sheet [role=alert]").textContent`),
      );
    const layout = () =>
      site.evaluate<{ small: string[]; wrapped: string[]; page: number; width: number; bg: string; fancy: string[] }>(`(() => {
        // The password form itself; the sheet's privacy link below it is not this cook's.
        const box = document.querySelector(".account-sheet .account-form");
        const controls = [...box.querySelectorAll("button, a, input")].filter((el) => el.getBoundingClientRect().width > 0);
        const small = controls.filter((el) => el.tagName !== "INPUT" && el.getBoundingClientRect().height < 44).map((el) => el.textContent.trim() + " " + Math.round(el.getBoundingClientRect().height));
        const wrapped = [...box.querySelectorAll("label, button")].filter((el) => { const r = el.getBoundingClientRect(); const line = parseFloat(getComputedStyle(el).lineHeight) || 20; return r.width > 0 && el.tagName === "LABEL" && r.height > line * 1.6; }).map((el) => el.textContent.trim());
        const fancy = [...box.querySelectorAll("*")].filter((el) => { const s = getComputedStyle(el); return s.backgroundImage.includes("gradient") || (s.backdropFilter && s.backdropFilter !== "none"); }).map((el) => el.className);
        return { small, wrapped, page: document.documentElement.scrollWidth, width: innerWidth, bg: getComputedStyle(document.querySelector(".account-sheet")).backgroundColor, fancy };
      })()`);
    try {
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
      await site.send("Page.enable");
      await site.send("Page.navigate", { url: `${origin}/#/songs` });
      // Re-pin (signin-wall-on): a new phone opens on the sign-in wall (no ✕, no app behind it), already at the start screen.
      await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" && !document.querySelector(".account-close") && !document.querySelector(".shell-header")`, "the sign-in wall");
      await atStep("start");
      assert.ok(await click("New here? Create an account"));
      await atStep("create");
      await type("Your name (what bandmates see)", "Form Check");
      assert.ok(await click("Make a password"));
      await atStep("make-password");
      await type("Password", "violet tram 42 lantern");
      assert.ok(await click("Make account"));
      // Re-pin (signin-wall-on): made from the wall, the sheet closes itself into the app; the account screen is opened from Settings.
      await until(`document.querySelector(".account-sheet")?.dataset.step === "account" || (!document.querySelector(".account-sheet") && !!document.querySelector(".shell-header [aria-label=Settings]"))`, "the account screen or the app");
      if (!(await site.evaluate<boolean>(`document.querySelector(".account-sheet")?.dataset.step === "account"`))) {
        await site.evaluate(`document.querySelector(".shell-header [aria-label=Settings]").click()`);
        await until(`[...document.querySelectorAll(".settings button")].some((b) => b.textContent.trim() === "Account" && !b.disabled)`, "Settings");
        await site.evaluate(`[...document.querySelectorAll(".settings button")].find((b) => b.textContent.trim() === "Account").click()`);
      }
      await atStep("account");
      // Re-pin (signin-wall-on): opened from Settings, the account screen lists its ways to sign in once GET /api/me answers.
      await until(`[...document.querySelectorAll(".account-sheet button")].some((b) => b.textContent.trim() === "Change password" && !b.disabled)`, "Change password on the account screen");
      assert.ok(await click("Change password"));
      await atStep("set-password");
      assert.deepEqual(await labels(), ["Current password", "New password"], "Change password asks for the current password first");
      const backgrounds = new Set<string>();
      // Light is the app's Day theme and dark its default Stage theme (src/storage.ts THEMES), chosen in Settings, as check:guest-no-account sets them.
      for (const [theme, saved] of [
        ["light", "day"],
        ["dark", "stage"],
      ]) {
        await site.evaluate(`localStorage.setItem("leadSheetsTheme", ${js(saved)}); document.documentElement.dataset.theme = ${js(saved)}`);
        for (const width of [360, 390, 768, 1024, 1280]) {
          await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 });
          await sleep(150);
          const seen = await layout();
          assert.ok(seen.page <= seen.width, `no sideways scroll at ${width} px ${theme} (${seen.page} > ${seen.width})`);
          assert.deepEqual(seen.small, [], `controls are 44 px tall at ${width} px ${theme}`);
          assert.deepEqual(seen.wrapped, [], `labels stay on one line at ${width} px ${theme}`);
          assert.deepEqual(seen.fancy, [], `no gradients or glassy panels at ${width} px ${theme}`);
          backgrounds.add(`${theme}:${seen.bg}`);
        }
      }
      assert.equal(new Set([...backgrounds].map((entry) => entry.split(":")[1])).size, 2, `light and dark differ (${[...backgrounds].join(", ")})`);
      await type("Current password", "not the password 1");
      await type("New password", "changed in chrome 77");
      assert.ok(await click("Save password"));
      assert.match(await alert(), /current password/i, "a wrong current password is turned down in plain words");
      await type("Current password", "violet tram 42 lantern");
      await type("New password", "changed in chrome 77");
      assert.ok(await click("Save password"));
      await atStep("account");
      assert.ok(await click("Delete account"));
      await atStep("delete");
      assert.ok((await labels()).includes("Current password"), "Delete account asks for the current password");
    } finally {
      await site.close();
      await worker.dispose();
    }
  });
}

await apiChecks();
await screenChecks();
console.log(failures ? `check:session-security: ${failures} failed` : "check:session-security passed");
process.exit(failures ? 1 : 0);
