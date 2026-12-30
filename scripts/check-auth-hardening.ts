/**
 * Account settings and request limits, against the real Worker (Miniflare) and the built app.
 * F1  adding, connecting or removing a way to sign in takes the password, or a recent sign-in when there is none.
 * F2  wrong passwords count per network (an IPv6 one by its /64) and per day, and phones the account has used are spared.
 * F3  new accounts and sign-in starts have a limit per network.
 * F4  password look-ups have a limit per network.
 * U3  the Worker has no address of its own in either deployed env.
 * `check:auth-hardening -- F2` runs only the cases whose name starts with F2. SHOT_DIR saves the F1 screens.
 */
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { unstable_readConfig } from "wrangler";
import { appPage, PASSWORD_PEPPER } from "./app-page.ts";
import { Phone, SoftAuthenticator, startApi, TEST_ORIGIN, TEST_SECRET } from "./api-session.ts";
import { openSite } from "./chrome.ts";
import { startMockGoogle } from "./mock-google.ts";
import { newSalt, passwordKey } from "../src/password.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const only = process.argv[2] ?? "";
const js = JSON.stringify;
const newKey = () => randomBytes(32).toString("base64url");
const MINUTE = 60_000;

const NEW_ACCOUNTS = 40;
const STARTS = 120;
const SALTS = 60;
const DAY_MISSES = 100;
const NETWORK_MISSES = 30;

let failures = 0;
async function check(name: string, run: () => unknown) {
  if (!name.startsWith(only)) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 6).join("\n     ") : String(error)}`);
  }
}

let hosts = 0;
/** An IPv4 address no other case uses. */
const newIp = () => `203.0.${(hosts += 1) >> 8}.${hosts & 255}`;

/** A phone with every cookie its browser would keep, on one network. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a reply is read a field at a time
type Json = Record<string, any>;

class Player extends Phone {
  readonly jar = new Map<string, string>();
  ip = newIp();

  async raw(path: string, body?: object) {
    const cookie = [...this.jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await fetch(new URL(path, this.base), {
      method: body ? "POST" : "GET",
      redirect: "manual",
      headers: { "content-type": "application/json", origin: TEST_ORIGIN, "cf-connecting-ip": this.ip, ...(cookie ? { cookie } : {}) },
      body: body && js(body),
    });
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (value && !/Max-Age=0/.test(line)) this.jar.set(name, value);
      else this.jar.delete(name);
    }
    return response;
  }

  override async call(path: string, body?: object) {
    const response = await this.raw(path, body);
    return { status: response.status, body: (await response.json()) as Json };
  }

  at(ip: string) {
    this.ip = ip;
    return this;
  }
}

const said = ({ status, body }: { status: number; body: Json }) => [status, body.error ?? "ok"];
const kinds = (reply: { body: Json }) => reply.body.account.ways.map((way: { kind: string }) => way.kind);
const until = async (what: string, ms: number, done: () => Promise<boolean>) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((next) => setTimeout(next, 100))) if (await done()) return;
  throw new Error(`timed out waiting for ${what}`);
};

const CLIENT = { clientId: "check-client.apps.example", clientSecret: "check-only-google-secret" };
const google = await startMockGoogle(CLIENT);
const googleVars = (origin: string) => ({
  GOOGLE_ISSUER: google.issuer,
  GOOGLE_CLIENT_ID: CLIENT.clientId,
  GOOGLE_CLIENT_SECRET: CLIENT.clientSecret,
  GOOGLE_REDIRECT_URI: `${origin}/api/auth/google/callback`,
});

async function apiCases() {
  const { worker, base } = await startApi({ PASSWORD_PEPPER, ...googleVars(TEST_ORIGIN) });
  const phone = () => new Player(base, new SoftAuthenticator());
  const create = (who: Player, handle: string, key = newKey()) => who.call("/api/auth/password/create", { name: handle, handle, salt: newSalt(), key });
  const signIn = (who: Player, handle: string, key: string) => who.call("/api/auth/password/sign-in", { handle, key });
  const withPassword = async (handle: string) => {
    const key = newKey();
    const own = phone();
    const made = await create(own, handle, key);
    assert.equal(made.status, 200, `${handle} signs up (${js(made.body)})`);
    return { own, key, userId: made.body.account.userId as string };
  };
  /** The same account under a sign-in from 11 minutes ago, as its cookie would read. */
  const olderSignIn = (userId: string) => {
    const at = Date.now() - 11 * MINUTE;
    const payload = `${userId}.1.${at}.${randomBytes(16).toString("base64url")}.${at}`;
    const older = phone();
    older.jar.set("mls_session", `${payload}.${createHmac("sha256", TEST_SECRET).update(payload).digest("base64url")}`);
    return older;
  };
  const googleUser = (name: string) => ({ sub: `1${randomBytes(9).readUIntBE(0, 6)}`, email: `${name}@example.test`, name });
  const consent = async (url: string, as: ReturnType<typeof googleUser>) => {
    google.signInAs(as);
    return (await fetch(url, { redirect: "manual" })).headers.get("location")!.slice(TEST_ORIGIN.length);
  };
  const back = async (who: Player, address: string) => new URL((await who.raw(address)).headers.get("location")!).searchParams.get("google");
  /** `count` wrong passwords for one name, from as many networks as it takes for none of them to wait. */
  const strangersMiss = async (handle: string, count: number) => {
    for (let sent = 0; sent < count; sent += NETWORK_MISSES - 1) {
      const stranger = phone();
      await Promise.all(Array.from({ length: Math.min(NETWORK_MISSES - 1, count - sent) }, () => signIn(stranger, handle, newKey())));
    }
  };

  try {
    await check("F1 with a password: add, connect and remove take it, and a refusal changes nothing", async () => {
      const { own, key } = await withPassword("fonepass");
      assert.deepEqual(said(await own.call("/api/auth/passkey/add/options", {})), [401, "wrong-password"], "Add another phone with no password");
      assert.deepEqual(said(await own.call("/api/auth/passkey/add/options", { currentKey: newKey() })), [401, "wrong-password"], "Add another phone with a wrong one");
      assert.deepEqual(said(await own.call("/api/auth/google/start", { intent: "link" })), [401, "wrong-password"], "Connect Google with no password");
      const { options } = (await own.call("/api/auth/passkey/add/options", { currentKey: key })).body;
      const added = await own.call("/api/auth/passkey/add/finish", await own.authenticator.create(options));
      assert.deepEqual(kinds(added), ["passkey", "password"], "the right password adds the phone");
      const started = await own.call("/api/auth/google/start", { intent: "link", currentKey: key });
      const user = googleUser("fonepass");
      assert.equal(await back(own, await consent(started.body.url, user)), "linked", "the right password connects Google");
      const ways = { passkey: own.authenticator.ids[0], google: user.sub, password: "password" };
      // A right password clears the name's wrong tries, so the refusals below stay under its five free ones.
      assert.equal((await signIn(phone(), "fonepass", key)).status, 200, "signs in on another phone");
      for (const [kind, id] of Object.entries(ways)) assert.deepEqual(said(await own.call(`/api/me/remove-${kind}`, { id })), [401, "wrong-password"], `Remove ${kind} with no password`);
      assert.deepEqual(kinds(await own.call("/api/me")), ["passkey", "google", "password"], "every way is still there");
      for (const [kind, id] of Object.entries(ways).slice(1)) assert.equal((await own.call(`/api/me/remove-${kind}`, { id, currentKey: key })).status, 200, `Remove ${kind} with the password`);
      assert.deepEqual(kinds(await own.call("/api/me")), ["passkey"], "the two removed ways are gone");
    });

    await check("F1 with no password: a recent sign-in is enough, an older one is asked to sign in again", async () => {
      const own = phone();
      const { userId } = (await own.createAccount("Fresh Face")).body.account;
      const older = olderSignIn(userId);
      assert.equal((await older.call("/api/me")).status, 200, "the older sign-in still works for everything else");
      const { options } = (await own.call("/api/auth/passkey/add/options", {})).body;
      const second = new SoftAuthenticator();
      assert.deepEqual(kinds(await own.call("/api/auth/passkey/add/finish", await second.create(options))), ["passkey", "passkey"], "a recent sign-in adds a phone");
      assert.deepEqual(said(await older.call("/api/auth/passkey/add/options", {})), [403, "reauth-needed"], "an older one does not");
      assert.deepEqual(said(await older.call("/api/auth/google/start", { intent: "link" })), [403, "reauth-needed"], "nor connect Google");
      assert.deepEqual(said(await older.call("/api/me/remove-passkey", { id: second.ids[0] })), [403, "reauth-needed"], "nor remove one");
      assert.equal((await own.call("/api/me/remove-passkey", { id: second.ids[0] })).status, 200, "a recent sign-in removes one");
    });

    await check("F1 last steps: only the sign-in that gave the password can finish", async () => {
      const { own, key } = await withPassword("flaststep");
      const other = phone();
      assert.equal((await signIn(other, "flaststep", key)).status, 200, "a second phone on the account");
      const { options } = (await own.call("/api/auth/passkey/add/options", { currentKey: key })).body;
      assert.deepEqual(said(await other.call("/api/auth/passkey/add/finish", await other.authenticator.create(options))), [400, "wrong-challenge"], "the second phone cannot finish the first one's add");
      const started = await own.call("/api/auth/google/start", { intent: "link", currentKey: key });
      const address = await consent(started.body.url, googleUser("flaststep"));
      other.jar.set("mls_google", own.jar.get("mls_google")!);
      assert.equal(await back(other, address), "wrong-state", "nor its Google link");
      const signUp = (await own.call("/api/auth/passkey/create/options", { name: "Not An Add" })).body.options;
      assert.deepEqual(said(await own.call("/api/auth/passkey/add/finish", await own.authenticator.create(signUp))), [400, "wrong-challenge"], "a sign-up's start is not an add's");
      assert.deepEqual(kinds(await own.call("/api/me")), ["password"], "the account still has one way");
    });

    await check("F1 normal sign-in asks for nothing new, by password, passkey or Google", async () => {
      const { key } = await withPassword("fnormal");
      assert.equal((await signIn(phone(), "fnormal", key)).status, 200, "password");
      const face = phone();
      assert.equal((await face.createAccount("Normal Face")).status, 200, "a new passkey account");
      const again = new Player(base, face.authenticator);
      assert.equal((await again.signIn()).status, 200, "passkey");
      const user = googleUser("fnormal");
      for (const outcome of ["new", "in"]) {
        const browser = phone();
        assert.equal(await back(browser, await consent((await browser.call("/api/auth/google/start", { intent: "sign-in" })).body.url, user)), outcome, `Google, ${outcome}`);
      }
    });

    await check("F2 one network: every spelling of an IPv6 /64 is one count, and other networks go on", async () => {
      const { key } = await withPassword("fnetwork");
      const spellings = (n: number) => [`2001:db8:1:2::${n.toString(16)}`, `2001:0DB8:0001:0002:0000:0000:0000:${n.toString(16).padStart(4, "0")}`, `2001:db8:1:2:${n.toString(16)}::9`][n % 3];
      for (let n = 1; n <= NETWORK_MISSES; n += 1) await signIn(phone().at(spellings(n)), "fnetwork", newKey());
      assert.deepEqual(said(await signIn(phone().at("2001:db8:1:2:ffff:ffff:ffff:ffff"), "fnetwork", key)), [429, "wait"], "a new address on that /64 waits");
      assert.equal((await signIn(phone().at("2001:db8:1:3::1"), "fnetwork", key)).status, 200, "the next /64 does not");
      const ip = newIp();
      for (let n = 1; n <= NETWORK_MISSES; n += 1) await signIn(phone().at(ip), "fnetwork", newKey());
      assert.deepEqual(said(await signIn(phone().at(ip), "fnetwork", key)), [429, "wait"], "an IPv4 address waits");
      assert.deepEqual(said(await signIn(phone().at(`::ffff:${ip}`), "fnetwork", key)), [429, "wait"], "and so does its IPv6 spelling");
      assert.equal((await signIn(phone().at(newIp()), "fnetwork", key)).status, 200, "another IPv4 address does not");
    });

    await check("F2 one day: a new phone waits, a phone the account has used signs in, a made-up mark does not help", async () => {
      const { own, key } = await withPassword("fdaily");
      const stale = phone();
      const ender = phone();
      for (const each of [stale, ender]) assert.equal((await signIn(each, "fdaily", key)).status, 200, "another of the account's phones");
      const { options } = (await ender.call("/api/auth/passkey/add/options", { currentKey: key })).body;
      assert.equal((await ender.call("/api/auth/passkey/add/finish", await ender.authenticator.create(options))).status, 200, "the account has a passkey too");
      assert.equal((await own.call("/api/auth/sign-out", {})).status, 200, "one phone signs out");
      assert.equal((await ender.call("/api/auth/sign-out-everywhere", {})).status, 200, "another signs out everywhere");
      const eve = (await withPassword("feve")).own;
      await eve.call("/api/auth/sign-out", {});

      await strangersMiss("fdaily", DAY_MISSES - 1);
      assert.equal((await signIn(phone(), "fdaily", key)).status, 200, "a new phone signs in while a try is left");
      await strangersMiss("fdaily", 1);
      await strangersMiss("fnobody", DAY_MISSES);
      const refused = await signIn(phone(), "fdaily", key);
      assert.deepEqual(said(refused), [429, "wait"], "a new phone waits once the day's tries are used");
      assert.ok(refused.body.waitMs > 23 * 60 * MINUTE && refused.body.waitMs <= 24 * 60 * MINUTE, `for the rest of the day (${refused.body.waitMs})`);
      const nobody = await signIn(phone(), "fnobody", key);
      assert.deepEqual([said(nobody), Object.keys(nobody.body)], [said(refused), Object.keys(refused.body)], "a name with no account answers the same");

      const mark = own.jar.get("mls_device") ?? "";
      const [id, at, signature] = mark.split(".");
      const forged = [`${id}.${at}.${signature?.replace(/^./, (first) => (first === "A" ? "B" : "A"))}`, `${id}.${Number(at) + 1}.${signature}`, `${id}.${at}.`, eve.jar.get("mls_device") ?? ""];
      for (const value of forged) {
        const stranger = phone();
        stranger.jar.set("mls_device", value);
        assert.deepEqual(said(await signIn(stranger, "fdaily", key)), [429, "wait"], `a mark this server did not give for the account (${forged.indexOf(value)})`);
      }
      assert.equal((await signIn(own, "fdaily", key)).status, 200, "the phone that signed out still signs in");
      assert.equal((await signIn(stale, "fdaily", key)).status, 200, "so does the phone signed out from afar");
      assert.equal((await new Player(base, ender.authenticator).signIn()).status, 200, "and a passkey on any phone");
      assert.deepEqual(said(await signIn(phone(), "fdaily", key)), [429, "wait"], "and those sign-ins give strangers no new tries");
    });

    await check("F2 one day: a used phone has its own count of wrong passwords, in sign-in and in Settings", async () => {
      const { own, key } = await withPassword("fborrowed");
      for (let n = 0; n < DAY_MISSES; n += 1) await own.call("/api/auth/passkey/add/options", { currentKey: newKey() });
      assert.deepEqual(said(await own.call("/api/auth/passkey/add/options", { currentKey: key })), [429, "wait"], "the phone's tries in Settings run out");
      assert.equal((await signIn(phone(), "fborrowed", key)).status, 200, "the owner's other phones go on");
    });

    await check("F3 new accounts: a whole band signs up on one network, then it waits, and other networks go on", async () => {
      const wifi = newIp();
      const replies = await Promise.all(
        Array.from({ length: NEW_ACCOUNTS }, (_, n) => (n % 8 ? create(phone().at(wifi), `fband${n}`) : phone().at(wifi).createAccount(`Band Face ${n}`))),
      );
      assert.ok(replies.every((reply) => reply.status === 200), `${NEW_ACCOUNTS} sign-ups on one Wi-Fi (${js(replies.map(said).find(([status]) => status !== 200))})`);
      const late = await create(phone().at(wifi), "flate");
      assert.deepEqual(said(late), [429, "too-many"], "the next one waits");
      assert.ok(late.body.waitMs > 0 && late.body.waitMs <= 60 * MINUTE, `for at most an hour (${late.body.waitMs})`);
      assert.deepEqual(said(await phone().at(wifi).call("/api/auth/passkey/create/options", { name: "Late Face" })), [429, "too-many"], "with a passkey too, before the phone saves one");
      const late2 = phone().at(wifi);
      assert.equal(await back(late2, await consent((await late2.call("/api/auth/google/start", { intent: "sign-in" })).body.url, googleUser("flate"))), "too-many", "and with Google");
      assert.equal((await create(phone(), "flate")).status, 200, "another network signs up, and the refused @name was not taken");
    });

    await check("F3 last step: a passkey sign-up started before the limit is still counted", async () => {
      const wifi = newIp();
      const early = phone().at(wifi);
      const { options } = (await early.call("/api/auth/passkey/create/options", { name: "Early Face" })).body;
      await Promise.all(Array.from({ length: NEW_ACCOUNTS }, (_, n) => create(phone().at(wifi), `fearly${n}`)));
      assert.deepEqual(said(await early.call("/api/auth/passkey/create/finish", await early.authenticator.create(options))), [429, "too-many"], "its last step waits");
    });

    await check("F3 starts: passkey and Google starts share one count per network", async () => {
      const wifi = "2001:db8:9:9::1";
      const starts = [() => ["/api/auth/passkey/sign-in/options", {}], () => ["/api/auth/google/start", { intent: "sign-in" }], () => ["/api/auth/passkey/create/options", { name: "Starter" }]] as const;
      const start = (n: number, ip = wifi) => phone().at(ip).call(...(starts[n % 3]() as [string, object]));
      const replies = await Promise.all(Array.from({ length: STARTS }, (_, n) => start(n)));
      assert.ok(replies.every((reply) => reply.status === 200), `${STARTS} starts on one Wi-Fi`);
      for (const n of [0, 1, 2]) assert.deepEqual(said(await start(n, "2001:db8:9:9:8::8")), [429, "too-many"], `start ${n} waits`);
      for (const n of [0, 1, 2]) assert.equal((await start(n, "2001:db8:9:a::1")).status, 200, `start ${n} on another network`);
    });

    await check("F4 look-ups: one network runs out, whoever it asks about, and other networks go on", async () => {
      await withPassword("fsalt");
      const wifi = newIp();
      const ask = (handle: string, ip = wifi) => phone().at(ip).call("/api/auth/password/salt", { handle });
      const replies = await Promise.all(Array.from({ length: SALTS }, (_, n) => ask(n % 2 ? "fsalt" : "fsaltnobody")));
      assert.ok(replies.every((reply) => reply.status === 200), `${SALTS} look-ups on one Wi-Fi`);
      const [real, unknown] = [await ask("fsalt"), await ask("fsaltnobody")];
      assert.deepEqual([said(real), Object.keys(real.body)], [[429, "too-many"], ["error", "waitMs"]], "the next one waits, with no salt in the answer");
      assert.deepEqual([said(unknown), Object.keys(unknown.body)], [said(real), Object.keys(real.body)], "a name with no account answers the same");
      assert.equal((await ask("fsalt", newIp())).body.salt, replies[1].body.salt, "another network gets its answer");
    });
  } finally {
    await worker.dispose();
  }
}

/** The same limits with a minute of a fraction of a second, so each one is seen to end. */
async function endingCases() {
  const start = (minuteMs: number) => startApi({ PASSWORD_PEPPER, PASSWORD_MINUTE_MS: String(minuteMs) });

  await check("F3 F4 the network limits end by themselves", async () => {
    const { worker, base } = await start(200);
    try {
      const wifi = newIp();
      const ask = () => new Player(base).at(wifi).call("/api/auth/password/salt", { handle: "anyone" });
      const begin = () => new Player(base).at(wifi).call("/api/auth/passkey/sign-in/options", {});
      const create = (handle: string) => new Player(base).at(wifi).call("/api/auth/password/create", { name: handle, handle, salt: newSalt(), key: newKey() });
      for (const [what, count, minutes, once] of [["look-ups", SALTS, 10, ask], ["starts", STARTS, 10, begin], ["new accounts", NEW_ACCOUNTS, 60, () => create(`end${randomBytes(4).toString("hex")}`)]] as const) {
        await Promise.all(Array.from({ length: count }, once));
        assert.deepEqual(said(await once()), [429, "too-many"], `${what} are full`);
        await until(`${what} to open again`, minutes * 200 + 1500, async () => (await once()).status === 200);
      }
    } finally {
      await worker.dispose();
    }
  });

  await check("F2 the day's limit ends by itself", async () => {
    const { worker, base } = await start(8);
    try {
      const key = newKey();
      assert.equal((await new Player(base).call("/api/auth/password/create", { name: "Day", handle: "fdayend", salt: newSalt(), key })).status, 200, "signs up");
      const signIn = (typed: string) => new Player(base).at(newIp()).call("/api/auth/password/sign-in", { handle: "fdayend", key: typed });
      await Promise.all(Array.from({ length: DAY_MISSES }, () => signIn(newKey())));
      assert.deepEqual(said(await signIn(key)), [429, "wait"], "the day's tries are used");
      await until("the next day", 24 * 60 * 8 + 1500, async () => (await signIn(key)).status === 200);
    } finally {
      await worker.dispose();
    }
  });
}

async function configCase() {
  await check("U3 the site's functions use the service binding, and neither deployed env has a workers.dev address", async () => {
    for (const name of ["api", "c"]) {
      const { onRequest } = (await import(new URL(`../functions/${name}/[[path]].ts`, import.meta.url).href)) as { onRequest: (context: object) => Promise<Response> };
      let bound = 0;
      const env = { API: { fetch: async () => ((bound += 1), new Response("{}")) } };
      await onRequest({ request: new Request(`${TEST_ORIGIN}/${name}/x`), env });
      assert.equal(bound, 1, `functions/${name} asks the API binding`);
    }
    for (const env of [undefined, "test", "production"]) assert.equal(unstable_readConfig({ config: join(root, "worker/wrangler.jsonc"), env }).workers_dev, false, `workers_dev for ${env ?? "the top level"}`);
  });
}

async function screenCase() {
  await check("F1 screen: the confirm step on phones, tablets and laptop, light and dark", async () => {
    let apiBase = "";
    const site = await openSite(root, "check-auth-hardening", () => apiBase);
    const origin = site.origin.replace("127.0.0.1", "localhost");
    const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ...googleVars(origin) });
    apiBase = base;
    try {
      const page = await appPage(site);
      const SHEET = `document.querySelector(".account-sheet[data-step]")`;
      const atStep = (step: string) => page.until(`${SHEET}?.dataset.step === ${js(step)} && ![...${SHEET}.querySelectorAll("button")].every((b) => b.disabled)`, `the ${step} screen`, 15000);
      const title = () => page.text(".account-sheet h2");
      const ways = () => page.texts(".account-ways li > span");
      const tap = (text: string) => page.click(text, SHEET);
      const password = "violet tram 42 lantern";
      const typeCurrent = async (text: string) => {
        await site.evaluate(`${SHEET}.querySelector("input").select()`);
        await page.type("Current password", text);
      };

      await site.send("Page.navigate", { url: `${origin}/#/songs` });
      await page.until(`${SHEET}?.dataset.step === "start"`, "the sign-in screen", 15000);
      const salt = newSalt();
      const status = await site.evaluate<number>(
        `fetch("/api/auth/password/create", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ name: "Rosa Lind", handle: "rosalind", salt, key: await passwordKey(password, salt) }))} }).then((r) => r.status)`,
      );
      assert.equal(status, 200, "Rosa's account");
      await site.send("Page.reload");
      await page.until(`!!document.querySelector(".shell-header [aria-label=Settings]")`, "the app", 15000);
      await page.openMenu();
      await page.pick("Account");
      await atStep("account");

      await tap("+ Connect Google");
      await atStep("confirm");
      assert.equal(await title(), "Connect Google", "Connect Google asks for the password first");
      await tap("Back");
      await atStep("account");

      await tap("+ Add another phone");
      await atStep("confirm");
      assert.equal(await title(), "Add another phone");
      await site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      const shots = process.env.SHOT_DIR;
      if (shots) mkdirSync(shots, { recursive: true });
      for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1024, 768], [1280, 800]]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 1280 });
        for (const theme of ["day", "stage"]) {
          await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await page.until(`innerWidth === ${width}`, `${width} px`);
          const seen = await site.evaluate<{ wide: number; small: string[]; outside: string[]; moving: number }>(`(() => {
            const controls = [...${SHEET}.querySelectorAll("button, input, a")].map((el) => ({ el, box: el.getBoundingClientRect(), name: el.textContent.trim() || el.type }));
            return {
              wide: document.documentElement.scrollWidth,
              small: controls.filter(({ box }) => box.height < 44 || box.width < 44).map(({ name }) => name),
              outside: controls.filter(({ box }) => box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight).map(({ name }) => name),
              moving: ${SHEET}.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
            };
          })()`);
          assert.deepEqual(seen, { wide: width, small: [], outside: [], moving: 0 }, `${width} px, ${theme}: fits, 44 px taps, still`);
          await page.shot(shots && join(shots, `confirm-${width}-${theme}.png`));
        }
      }

      await typeCurrent("not the password");
      await tap("Continue");
      await page.until(`!!${SHEET}.querySelector("[role=alert]")`, "the refusal", 15000);
      assert.equal(await page.text(".account-sheet [role=alert]"), "That current password isn't right. Try again.");
      assert.equal(await site.evaluate(`${SHEET}.dataset.step`), "confirm", "a wrong password stays on the step");
      await typeCurrent(password);
      await tap("Continue");
      await atStep("account");
      assert.equal((await ways()).length, 2, "the right password adds this phone");

      await site.evaluate(`${SHEET}.querySelector(".account-ways button").click()`);
      await atStep("confirm");
      assert.equal(await title(), "Remove Face ID or fingerprint?");
      await typeCurrent(password);
      await tap("Continue");
      await atStep("account");
      assert.match((await ways()).join(), /^Password/, "and removes it");

      await tap("Sign out");
      await atStep("start");
      const steps = `(window.__steps ??= (() => { const seen = []; new MutationObserver(() => { const step = ${SHEET}?.dataset.step; if (step && seen.at(-1) !== step) seen.push(step); }).observe(document.body, { subtree: true, childList: true, attributes: true }); return seen; })())`;
      await site.evaluate(steps);
      await tap("Sign in with a password");
      await atStep("password");
      await page.type("Your @name", "rosalind");
      await page.type("Password", password);
      await tap("Sign in");
      await page.until(`!${SHEET} || ${SHEET}.dataset.step === "account"`, "signed in", 15000);
      assert.ok(!(await site.evaluate<string[]>(steps)).includes("confirm"), "normal sign-in never shows the confirm step");
      assert.deepEqual(await page.errors(), [], "no page errors");
    } finally {
      await site.close();
      await worker.dispose();
    }
  });
}

try {
  await configCase();
  await apiCases();
  await endingCases();
  if ("F1 screen".startsWith(only) || only.startsWith("F1 screen")) await screenCase();
} finally {
  await google.close();
}
console.log(failures ? `check:auth-hardening: ${failures} failed` : "check:auth-hardening passed");
process.exit(failures ? 1 : 0);
