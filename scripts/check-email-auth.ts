import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Phone, startApi, TEST_ORIGIN } from "./api-session.ts";
import { codeIn, startMockResend } from "./mock-resend.ts";
import { newSalt, passwordKey } from "../src/password.ts";

/**
 * Sign-up with an email address, a password and a mailed code, and sign-in by email or @name, against the real Worker
 * under Miniflare. Mail goes to scripts/mock-resend.ts, never to Resend. `ONLY=<name>` runs the cases whose name has it.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const PEPPER = "check-only-password-pepper-0123456789abcdef";
const MAIL_KEY = "check-only-resend-key-0123456789abcdef";
const MAIL_FROM = "Check <check@app.test>";
/** One minute of the main Worker: long enough that a second request lands inside the 60-second cooldown on a busy machine. */
const MINUTE_MS = 1000;
/** And of the Worker that lets codes run out. */
const SHORT_MINUTE_MS = 100;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const only = process.env.ONLY ?? "";
let failures = 0;
let ran = 0;
async function check(name: string, run: () => void | Promise<void>) {
  if (!name.includes(only)) return;
  ran += 1;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The Worker's own modules, bundled so node can run their pure parts. */
async function load() {
  const contents = `export * from "./src/email.ts"; export * from "./worker/mail.ts"; export { drawCode, mailWait, EMAIL_LIMITS, NETWORK_LIMITS } from "./worker/auth-email.ts"; export { HIDDEN } from "./worker/refused.ts";`;
  const result = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "silent",
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].contents).toString("base64")}`) as Promise<
    typeof import("../src/email.ts") &
      typeof import("../worker/mail.ts") &
      Pick<typeof import("../worker/auth-email.ts"), "drawCode" | "mailWait" | "EMAIL_LIMITS" | "NETWORK_LIMITS"> & { HIDDEN: RegExp }
  >;
}
const code = await load();

await check("normalizeEmail", () => {
  const long = (local: number, domain: number) => `${"a".repeat(local)}@${"b".repeat(domain - 4)}.com`;
  const good: [string, string][] = [
    ["pat@example.com", "pat@example.com"],
    ["  Pat@Example.COM \n", "pat@example.com"],
    ["pat.smith@example.com", "pat.smith@example.com"],
    ["pat+band@example.com", "pat+band@example.com"],
    ["p@a.b", "p@a.b"],
    ["o'neil_%/=?^{|}~!#$&*-@example.co.uk", "o'neil_%/=?^{|}~!#$&*-@example.co.uk"],
    ["\u200Bpat\u200D@exam\u00ADple.com\uFEFF", "pat@example.com"],
    ["\u202Epat@example.com\u202C", "pat@example.com"],
    ["ｐａｔ＠ｅｘａｍｐｌｅ．ｃｏｍ", "pat@example.com"],
    ["pat@xn--bcher-kva.example", "pat@xn--bcher-kva.example"],
    [long(64, 189), long(64, 189)],
  ];
  for (const [typed, want] of good) assert.equal(code.normalizeEmail(typed), want, `${JSON.stringify(typed)} is an address`);
  assert.equal(long(64, 189).length, 254, "the longest good address is 254 characters");
  const bad: unknown[] = [
    undefined,
    null,
    7,
    {},
    ["pat@example.com"],
    "",
    "pat",
    "@pat",
    "pat@",
    "@example.com",
    "pat@example",
    "pat@@example.com",
    "a@b@example.com",
  ];
  bad.push(
    ".pat@example.com",
    "pat.@example.com",
    "pa..t@example.com",
    "pa t@example.com",
    "pat@exa mple.com",
    "pat@-example.com",
    "pat@example-.com",
    "pat@example..com",
    "pat@example.com.",
  );
  bad.push(
    "pat@exa_mple.com",
    "pät@example.com",
    "pat@bücher.example",
    '"pat"@example.com',
    "pat<x>@example.com",
    "pat,sam@example.com",
    "pat@[127.0.0.1]",
    long(65, 100),
    long(64, 190),
  );
  for (const typed of bad) assert.equal(code.normalizeEmail(typed), "", `${JSON.stringify(typed)} is not an address`);
  for (let at = 0; at <= 0xffff; at += 1) {
    const char = String.fromCharCode(at);
    if (char.match(code.HIDDEN))
      assert.equal(
        code.normalizeEmail(`p${char}at@example.com`),
        "pat@example.com",
        `U+${at.toString(16)}, hidden in names (worker/refused.ts), is dropped here too`,
      );
  }
});

await check("normalizeEmail: seeded", () => {
  let seed = 20261227;
  const random = (below: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * below);
  };
  // With letters NFKC turns into capitals (\u2122 is "TM"), into "@" or "/", or into nothing an address may hold.
  const alphabet = [..."abzAZ019.@@+-_'%\"<>, \t\n\0\u200B\u00AD\uFF20\uFF21\u00A0\u212A\u0130\u2100\u2122\uFE6B\u3002\u00DF"];
  let accepted = 0;
  for (let n = 0; n < 20_000; n += 1) {
    const drawn = Array.from({ length: 1 + random(14) }, () => alphabet[random(alphabet.length)]).join("");
    const typed = n % 2 ? `${drawn}@ex${drawn.slice(0, 2)}.com` : drawn;
    const email = code.normalizeEmail(typed);
    if (!email) continue;
    accepted += 1;
    const from = `${JSON.stringify(typed)} gave ${JSON.stringify(email)}`;
    assert.equal(code.normalizeEmail(email), email, `${from}, which is its own normal form`);
    assert.equal(code.normalizeEmail(` ${email.toUpperCase()} `), email, `${from}, in any capitals and with spaces around it`);
    assert.match(email, /^[!-?A-~]+@[!-?A-~]+$/, `${from}, printable ASCII with one @`);
    assert.doesNotMatch(email, /[<>",]/, `${from}, with nothing that could add a second address`);
    assert.deepEqual(code.signInName(email), { kind: "email", email }, `${from}, which signs in as an email`);
  }
  assert.ok(accepted >= 200, `${accepted} of 20,000 inputs were addresses`);
});

await check("signInName", () => {
  assert.deepEqual(code.signInName("@Pat"), { kind: "handle", handle: "pat" });
  assert.deepEqual(code.signInName("pat"), { kind: "handle", handle: "pat" });
  assert.deepEqual(code.signInName(" Pat@Example.com"), { kind: "email", email: "pat@example.com" });
  assert.deepEqual(code.signInName(undefined), { kind: "handle", handle: "" });
  for (const handle of ["pat", "patbass2", "a".repeat(20), "123"])
    for (const typed of [handle, `@${handle}`]) assert.equal(code.signInName(typed).kind, "handle", `${typed} never reads as an email`);
});

await check("codes", () => {
  for (const digits of [6, 8]) {
    const first = new Map<string, number>();
    for (let n = 0; n < 10_000; n += 1) {
      const drawn = code.drawCode(digits);
      assert.match(drawn, new RegExp(`^\\d{${digits}}$`), `${drawn} is ${digits} digits`);
      first.set(drawn[0], (first.get(drawn[0]) ?? 0) + 1);
    }
    for (const digit of "0123456789")
      assert.ok(first.get(digit)! >= 800 && first.get(digit)! <= 1200, `${digits} digits: ${digit} comes first ${first.get(digit)} times in 10,000`);
  }
});

await check("limit rule", () => {
  const MIN = 60_000;
  const now = 5_000 * MIN;
  const ago = (...minutes: number[]) => minutes.map((minute) => now - minute * MIN);
  const wait = (times: number[], limits = code.EMAIL_LIMITS) => code.mailWait(times, limits, now) / MIN;
  assert.equal(wait([]), 0, "a first request");
  assert.equal(wait(ago(0.25)), 0.75, "15 seconds after one: the rest of the 60");
  assert.equal(wait(ago(1)), 0, "60 seconds after one");
  assert.equal(wait(ago(50, 40, 30, 20)), 0, "a fifth in an hour");
  assert.equal(wait(ago(50, 40, 30, 20, 10)), 10, "a sixth waits until the oldest is an hour old");
  assert.equal(wait(ago(60, 40, 30, 20, 10)), 0, "and is let in when it is");
  const day = ago(1400, 1300, 1200, 1100, 1000, 900, 800, 700, 600);
  assert.equal(wait(day), 0, "a tenth in a day");
  assert.equal(wait([...day, ...ago(500)]), 40, "an eleventh waits until the oldest is a day old");
  assert.equal(wait([...day, ...ago(500)].reverse()), 40, "in any order");
  assert.equal(wait(ago(...Array.from({ length: 19 }, (_, n) => n)), code.NETWORK_LIMITS), 0, "a 20th from one network address in an hour");
  assert.equal(wait(ago(...Array.from({ length: 20 }, (_, n) => n)), code.NETWORK_LIMITS), 41, "a 21st waits");
});

const mock = await startMockResend();
const mailVars = { MAIL_API_URL: mock.url, MAIL_FROM, RESEND_API_KEY: MAIL_KEY, PASSWORD_PEPPER: PEPPER };

await check("mails", async () => {
  const env = { ...mailVars };
  assert.equal(code.mailReady(env), true, "with every var the server sends mail");
  for (const name of Object.keys(mailVars)) assert.equal(code.mailReady({ ...env, [name]: "" }), false, `with no ${name} it does not`);
  const confirm = code.confirmMail("Band Book <x@app.test>", "a@app.test", "012345");
  assert.equal(confirm.subject, "012 345 is your Band Book code", "the confirm subject");
  assert.match(confirm.text, /^012 345\n[\s\S]*confirm your email address[\s\S]*15 minutes[\s\S]*ignore this mail/, "the confirm words");
  const reset = code.resetMail("Band Book <x@app.test>", "a@app.test", "49302011");
  assert.equal(reset.subject, "4930 2011 is your Band Book code", "the reset subject");
  assert.match(reset.text, /set a new password/, "the reset words");
  assert.equal(code.confirmMail("x@app.test", "a@app.test", "012345").subject, "012 345 is your code", "a sender with no name");
  assert.equal(code.haveAccountMail("x@app.test", "a@app.test").subject, "You already have an account", "a sender with no name");

  const logged: unknown[][] = [];
  const real = console.error;
  console.error = (...args) => logged.push(args);
  try {
    mock.failWith(500);
    await code.mailer(env)!(confirm);
    mock.failWith(0);
    await code.mailer({ ...env, MAIL_API_URL: "http://127.0.0.1:1/emails" })!(confirm);
  } finally {
    console.error = real;
    mock.failWith(0);
  }
  assert.deepEqual(
    logged,
    [
      ["mail-failed", 500],
      ["mail-failed", "no-answer"],
    ],
    "a failed send logs its status and never the address, the code or the key",
  );
});

// Not awaited here: the give-up takes 15 seconds, so it runs beside the cases below.
const hanging = check("mail-hangs", async () => {
  let reached = 0;
  const silent = createServer(() => (reached += 1));
  await new Promise<void>((done) => silent.listen(0, "127.0.0.1", done));
  const logged: unknown[][] = [];
  const real = console.error;
  console.error = (...args) => (args[0] === "mail-failed" ? logged.push(args) : real(...args));
  try {
    const url = `http://127.0.0.1:${(silent.address() as AddressInfo).port}/emails`;
    const sending = code.mailer({ ...mailVars, MAIL_API_URL: url })!(code.confirmMail(MAIL_FROM, "a@app.test", "012345"));
    const end = await Promise.race([sending.then(() => "gave up"), sleep(20_000).then(() => "still waiting")]);
    assert.deepEqual([reached, end], [1, "gave up"], "20 seconds after asking a mail service that never answers");
    assert.deepEqual(logged, [["mail-failed", "no-answer"]], "and it is logged");
  } finally {
    console.error = real;
    silent.close();
    silent.closeAllConnections();
  }
});

const SECRETS = new Set<string>();
const CODES = new Set<string>();
const keep = (secret: string) => (SECRETS.add(secret), secret);
const newKey = () => keep(randomBytes(32).toString("base64url"));

let lastAddress = 0;
/** A phone on its own network address, so one case's limits stay out of the others. */
class OwnAddressPhone extends Phone {
  readonly ip = `198.51.${100 + Math.floor((lastAddress += 1) / 250)}.${lastAddress % 250}`;
  override call(path: string, body?: Record<string, unknown>, headers: Record<string, string> = {}) {
    return super.call(path, body, { "cf-connecting-ip": this.ip, ...headers });
  }
}

type Person = { name: string; handle: string; email: string; salt: string; key: string };
const person = (handle: string, more: Partial<Person> = {}): Person => ({
  name: `Player ${handle}`,
  handle,
  email: `${handle}@example.com`,
  salt: newSalt(),
  key: newKey(),
  ...more,
});

async function signUp(phone: Phone, who: Person) {
  const reply = await phone.call("/api/auth/email/sign-up", who);
  if (reply.body.ticket) keep(reply.body.ticket);
  return reply;
}
/** Signs up and reads the code from the mail: what the confirm step takes. */
async function asked(phone: Phone, who: Person, nth = 1): Promise<{ ticket: string; code: string }> {
  const reply = await signUp(phone, who);
  assert.equal(reply.status, 200, `sign-up for ${who.email} (${JSON.stringify(reply.body)})`);
  const mailed = codeIn(await mock.mailTo(who.email, nth));
  assert.match(mailed, /^\d{6}$/, `the mail to ${who.email} has a 6-digit code`);
  CODES.add(mailed);
  return { ticket: reply.body.ticket, code: mailed };
}
const confirm = (phone: Phone, body: { ticket: string; code: string }) => phone.call("/api/auth/email/confirm", body);
/** The next code up, so never the right one. */
const wrong = (right: string) => String((Number(right) + 1) % 1_000_000).padStart(6, "0");
const signIn = (phone: Phone, handle: string, key: string) => phone.call("/api/auth/password/sign-in", { handle, key });
const answer = (reply: { status: number; body: Record<string, unknown> }) => [reply.status, reply.body.error];
const WRONG_CODE = [401, "wrong-code"];

async function made(phone: Phone, who: Person) {
  const reply = await confirm(phone, await asked(phone, who));
  assert.equal(reply.status, 200, `confirm for ${who.email} (${JSON.stringify(reply.body)})`);
  return reply.body.account as { userId: string; handle: string; displayName: string; email: string | null; ways: { kind: string }[] };
}

const state = mkdtempSync(join(tmpdir(), "check-email-auth-"));
type Row = Record<string, unknown>;
/** Every saved row by table, over all the SQLite files a Worker wrote. */
function savedTables(folder = state): Map<string, Row[]> {
  const tables = new Map<string, Row[]>();
  for (const file of (readdirSync(folder, { recursive: true }) as string[]).filter((name) => name.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(folder, file), { readOnly: true });
    for (const { name } of db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[])
      tables.set(name, [...(tables.get(name) ?? []), ...(db.prepare(`SELECT * FROM "${name}"`).all() as Row[])]);
    db.close();
  }
  return tables;
}
const saved = (table: string, folder = state) => savedTables(folder).get(table) ?? assert.fail(`no saved table ${table}`);

/** An account the sign-in case made, tried again once mail is turned off. */
let madeByEmail: { who: Person; userId: string } | undefined;

const { worker, base } = await startApi({ ...mailVars, EMAIL_MINUTE_MS: String(MINUTE_MS) }, state);
const phone = () => new OwnAddressPhone(base);
try {
  await check("send-after-reply", async () => {
    // Warms the Worker up without asking for a mail, so the time below is the route's own.
    assert.deepEqual(answer(await signUp(phone(), person("warmup", { email: "nobody" }))), [400, "bad-email"]);
    mock.delayMs(1500);
    try {
      const start = Date.now();
      const reply = await signUp(phone(), person("slowmail"));
      const tookMs = Date.now() - start;
      assert.equal(reply.status, 200, JSON.stringify(reply.body));
      assert.ok(tookMs < 500, `sign-up answered in ${tookMs} ms with a mail service that takes 1,500`);
      const mail = await mock.mailTo("slowmail@example.com");
      const arrivedMs = mail.answeredAt - start;
      assert.ok(arrivedMs >= 1400 && arrivedMs < 5000, `the send went on after the reply and finished (${arrivedMs} ms)`);
    } finally {
      mock.delayMs(0);
    }
  });

  await check("sign-up", async () => {
    const pat = phone();
    const who = person("patbass", {
      name: "Zebulon Quill",
      handle: "@PatBass",
      email: " Pat.Bass@Example.com ",
      key: keep(await passwordKey(keep("violet tram 42 lantern"), newSalt())),
    });
    const reply = await signUp(pat, who);
    assert.deepEqual([reply.status, Object.keys(reply.body)], [200, ["ticket"]], "the reply is a ticket and nothing else");
    assert.match(reply.body.ticket, /^[A-Za-z0-9_-]{43}$/, "32 random bytes");
    assert.equal(pat.cookie, "", "sign-up signs nobody in");
    const mail = await mock.mailTo("pat.bass@example.com");
    assert.equal(mock.mails.filter((sent) => sent.to.includes("pat.bass@example.com")).length, 1, "one mail");
    assert.deepEqual(mail.to, ["pat.bass@example.com"], "to the address and nobody else");
    assert.equal(mail.from, MAIL_FROM, "From is the var");
    assert.equal(mail.headers.authorization, `Bearer ${MAIL_KEY}`, "with the check's key");
    assert.ok(mail.headers["user-agent"], "with a User-Agent, which the mail service demands");
    assert.match(mail.subject, /^\d{3} \d{3} is your Check code$/, `the subject starts with the code (${mail.subject})`);
    for (const typed of ["zebulon", "quill", "patbass", "pat.bass"])
      assert.ok(!`${mail.subject}\n${mail.text}`.toLowerCase().includes(typed), `the mail does not hold "${typed}"`);
    CODES.add(codeIn(mail));
    const early = await signIn(phone(), "patbass", who.key);
    assert.deepEqual(answer(early), [401, "wrong-password"], "no account exists before the code is typed");
    assert.equal(saved("users").filter((row) => row.handle === "patbass").length, 0, "and no users row");

    const done = await confirm(pat, { ticket: reply.body.ticket, code: mail.subject.slice(0, 7) });
    assert.equal(done.status, 200, `the code as the mail shows it, space and all (${JSON.stringify(done.body)})`);
    assert.ok(pat.cookie.startsWith("mls_session="), "confirm signs in");
    const { account } = (await pat.call("/api/me")).body;
    assert.deepEqual(account, done.body.account, "GET /api/me is the account confirm answered");
    assert.deepEqual(
      [account.handle, account.displayName, account.email, account.ways.map((way: { kind: string }) => way.kind)],
      ["patbass", "Zebulon Quill", "pat.bass@example.com", ["password"]],
    );
  });

  await check("refusals", async () => {
    const holder = phone();
    await made(holder, person("holder"));
    const cases: [string, Record<string, unknown>, number][] = [
      ["bad-name", { name: " " }, 400],
      ["bad-handle", { handle: "no spaces!" }, 400],
      ["handle-reserved", { handle: "admin" }, 400],
      ["handle-taken", { handle: "holder" }, 409],
      ["bad-email", { email: "pat@example" }, 400],
      ["bad-email", { email: undefined }, 400],
      ["bad-request", { key: "AAAA" }, 400],
      ["bad-request", { salt: undefined }, 400],
    ];
    const before = mock.mails.length;
    for (const [reason, change, status] of cases)
      assert.deepEqual(
        answer(await phone().call("/api/auth/email/sign-up", { ...person("refused"), ...change })),
        [status, reason],
        JSON.stringify(change),
      );
    assert.deepEqual(
      answer(await phone().call("/api/auth/email/sign-up", { ...person("refused") }, { origin: "https://other.test" })),
      [403, "wrong-origin"],
      "another site",
    );
    await sleep(100);
    assert.equal(mock.mails.length, before, "a refused sign-up mails nothing");
    assert.equal((await signUp(phone(), person("refused"))).status, 200, "and does not use up the address's minute");
    for (const body of [{}, { ticket: 7, code: 7 }, { ticket: "", code: "" }, { ticket: "x".repeat(4000), code: "000000" }])
      assert.deepEqual(answer(await phone().call("/api/auth/email/confirm", body)), WRONG_CODE, `confirm ${JSON.stringify(body).slice(0, 40)}`);
  });

  await check("sign-in", async () => {
    const who = person("sam", { email: "sam.keys@example.com" });
    const { userId } = await made(phone(), who);
    madeByEmail = { who, userId };
    for (const typed of ["sam.keys@example.com", "SAM.KEYS@EXAMPLE.COM", " sam.keys@example.com ", "sam", "@Sam"]) {
      const laptop = phone();
      const salt = await laptop.call("/api/auth/password/salt", { handle: typed });
      assert.deepEqual([salt.status, salt.body], [200, { salt: who.salt }], `the stored salt for ${typed}`);
      const reply = await signIn(laptop, typed, who.key);
      assert.deepEqual(
        [reply.status, reply.body.account?.userId, reply.body.account?.email],
        [200, userId, "sam.keys@example.com"],
        `${typed} signs in`,
      );
      assert.equal((await laptop.call("/api/me")).body.account?.userId, userId, `${typed} has a session`);
      assert.ok(!/salt|key_mac|session_version/.test(JSON.stringify(reply.body)), "and the reply holds no part of the password row");
    }
    const miss = (typed: string) => signIn(phone(), typed, newKey());
    for (let n = 1; n <= 4; n += 1)
      assert.deepEqual((await miss("sam.keys@example.com")).body, { error: "wrong-password" }, `wrong try ${n} by email`);
    const fifth = await miss("Sam.Keys@example.com");
    assert.deepEqual(answer(fifth), [401, "wrong-password"], "the fifth, in other capitals, is on the same count");
    assert.ok(fifth.body.waitMs > 0, "and starts a wait");
    assert.deepEqual(answer(await miss("sam.keys@example.com")), [429, "wait"], "a sixth by email waits");
    const byName = await miss("sam");
    assert.deepEqual(
      [byName.status, byName.body],
      [401, { error: "wrong-password" }],
      "a sixth by @name does not: a shared wait would tie the two names together",
    );
    assert.equal((await signIn(phone(), "sam.keys@example.com", who.key)).status, 200, "the wait never blocks the right password");
  });

  await check("no-tell", async () => {
    const owner = phone();
    const taken = person("owner", { email: "taken@example.com" });
    await made(owner, taken);
    await sleep(MINUTE_MS + 50);
    const users = saved("users").length;
    const codes = saved("email_codes").length;

    /** Every reply a stranger can get about an address, less what differs on each call for any address. */
    const walk = async (email: string, handle: string) => {
      const ip = phone().ip;
      const replies: unknown[] = [];
      const post = async (label: string, path: string, body: Record<string, unknown>) => {
        const reply = await fetch(new URL(path, base), {
          method: "POST",
          headers: { "content-type": "application/json", origin: TEST_ORIGIN, "cf-connecting-ip": ip },
          body: JSON.stringify(body),
        });
        const json = (await reply.json()) as Row;
        const headers = [...reply.headers]
          .filter(([name]) => name !== "date")
          .map(([name, value]) => (name === "content-length" && json.waitMs ? name : `${name}: ${value}`));
        replies.push([
          label,
          reply.status,
          Object.entries(json).map(([key, value]) => [
            key,
            key === "error" ? value : typeof value === "string" ? `${value.length} characters` : typeof value,
          ]),
          headers.sort(),
        ]);
        return json;
      };
      const typed = person(handle, { email });
      const { ticket } = (await post("sign-up", "/api/auth/email/sign-up", typed)) as { ticket: string };
      keep(ticket);
      await post("sign-up again in the same minute", "/api/auth/email/sign-up", { ...typed, email: email.toUpperCase() });
      await post("sign-up with a taken @name", "/api/auth/email/sign-up", { ...typed, handle: "owner" });
      // The taken address already had the mail that made its account.
      const mail = await mock.mailTo(email, email === taken.email ? 2 : 1);
      const guess = wrong(codeIn(mail) || "123456");
      for (let n = 1; n <= 6; n += 1) await post(`confirm ${n}`, "/api/auth/email/confirm", { ticket, code: guess });
      const salts = [
        await post("salt", "/api/auth/password/salt", { handle: email }),
        await post("salt again", "/api/auth/password/salt", { handle: email }),
      ];
      assert.equal(salts[0].salt, salts[1].salt, `${email}'s salt is the same every time`);
      for (let n = 1; n <= 6; n += 1) await post(`wrong password ${n}`, "/api/auth/password/sign-in", { handle: email, key: newKey() });
      return { replies, mail, ticket };
    };
    const known = await walk("taken@example.com", "strangerone");
    const free = await walk("free@example.com", "strangertwo");
    assert.equal(known.replies.length, 17, "17 replies compared");
    for (const [n, reply] of known.replies.entries()) assert.deepEqual(reply, free.replies[n], "a taken and a free address get the same reply");
    assert.deepEqual(
      (known.replies as [string, number][]).slice(0, 4).map(([, status]) => status),
      [200, 429, 409, 401],
      "and they are the replies this case means to compare",
    );

    assert.ok(!/\d/.test(`${known.mail.subject}${known.mail.text}`), `the notice has no digits (${known.mail.subject})`);
    assert.match(known.mail.subject, /already have an account on Check/, "it says the address has an account");
    assert.match(codeIn(free.mail), /^\d{6}$/, "the free address got a code");
    assert.equal(saved("users").length, users, "no account was made");
    assert.equal(
      saved("email_codes").filter((row) => row.ticket_hash === createHash("sha256").update(known.ticket).digest("base64url")).length,
      0,
      `the taken address's ticket matches no row (${codes} rows before)`,
    );
  });

  await check("code-rules", async () => {
    const first = person("fivewrong");
    const five = await asked(phone(), first);
    const tries = phone();
    for (let n = 1; n <= 5; n += 1)
      assert.deepEqual(answer(await confirm(tries, { ...five, code: wrong(five.code) })), WRONG_CODE, `wrong code ${n}`);
    assert.deepEqual(answer(await confirm(tries, five)), WRONG_CODE, "five wrong codes end the ticket, so the right one fails");

    const four = await asked(phone(), person("fourwrong"));
    for (let n = 1; n <= 4; n += 1)
      assert.deepEqual(answer(await confirm(tries, { ...four, code: wrong(four.code) })), WRONG_CODE, `wrong code ${n}`);
    assert.equal((await confirm(phone(), four)).status, 200, "four do not");
    assert.deepEqual(answer(await confirm(phone(), four)), WRONG_CODE, "a used code");

    const stranger = person("strangerkey", { email: "both@example.com" });
    const player = person("playerkey", { email: "both@example.com" });
    const theirs = await asked(phone(), stranger);
    await sleep(MINUTE_MS + 50);
    const mine = await asked(phone(), player, 2);
    for (const [who, one] of [
      ["the first", theirs],
      ["the second", mine],
    ] as const) {
      const hash = createHash("sha256").update(one.ticket).digest("base64url");
      const row = saved("email_codes").find((row) => row.ticket_hash === hash);
      assert.equal(
        row?.code_mac,
        createHmac("sha256", PEPPER).update(`email-code:sign-up:${hash}:${one.code}`).digest("base64url"),
        `${who} sign-up's stored code is tied to its own ticket`,
      );
    }
    assert.deepEqual(
      answer(await confirm(phone(), { ticket: mine.ticket, code: theirs.code })),
      WRONG_CODE,
      "the stranger's code in the player's tab",
    );
    assert.deepEqual(answer(await confirm(phone(), { ticket: theirs.ticket, code: mine.code })), WRONG_CODE, "and the other way round");
    const done = await confirm(phone(), mine);
    assert.deepEqual([done.status, done.body.account?.handle], [200, "playerkey"], "the player's code with the player's ticket");
    assert.deepEqual(answer(await confirm(phone(), theirs)), WRONG_CODE, "the second to confirm");
    assert.equal((await signIn(phone(), "both@example.com", player.key)).status, 200, "the player's password opens the account");
    assert.deepEqual(answer(await signIn(phone(), "both@example.com", stranger.key)), [401, "wrong-password"], "the stranger's does not");

    const race = await asked(phone(), person("tworaces"));
    const both = await Promise.all([confirm(phone(), race), confirm(phone(), race)]);
    assert.deepEqual(both.map((reply) => reply.status).sort(), [200, 401], "one code sent twice at once makes one account");
  });

  await check("limits", async () => {
    const owner = person("limited", { email: "limited@example.com" });
    await made(phone(), owner);
    await sleep(MINUTE_MS + 50);
    /** Five requests a minute apart, and what each too-early or sixth one is told. The taken address has asked once already. */
    const hour = async (email: string, asksBefore: number) => {
      const told: unknown[] = [];
      for (let n = asksBefore + 1; n <= 5; n += 1) {
        assert.equal((await signUp(phone(), person("anybody", { email }))).status, 200, `request ${n} for ${email}`);
        const early = await signUp(phone(), person("anybody", { email }));
        assert.ok(early.body.waitMs > 0, "a second in the same minute waits");
        // After the fifth, the hour's wait is the longer one and is the one told.
        if (n < 5) assert.ok(early.body.waitMs <= MINUTE_MS, `the rest of the minute (${early.body.waitMs} ms)`);
        if (n > 1) told.push([early.status, early.body.error, Object.keys(early.body)]);
        await sleep(Math.min(early.body.waitMs, MINUTE_MS) + 20);
      }
      const sixth = await signUp(phone(), person("anybody", { email }));
      assert.ok(
        sixth.body.waitMs > MINUTE_MS && sixth.body.waitMs < 60 * MINUTE_MS,
        `the 6th in an hour waits for the hour, not the minute (${sixth.body.waitMs} ms)`,
      );
      told.push([sixth.status, sixth.body.error, Object.keys(sixth.body)]);
      return told;
    };
    const [taken, free] = await Promise.all([hour("limited@example.com", 1), hour("unlimited@example.com", 0)]);
    assert.deepEqual(taken, free, "a taken and a free address are told the same");
    assert.deepEqual(taken, Array(5).fill([429, "wait", ["error", "waitMs"]]), "429 wait with waitMs each time");

    const crowd = phone();
    for (let n = 1; n <= 20; n += 1) assert.equal((await signUp(crowd, person(`crowd${n}`))).status, 200, `request ${n} from one network address`);
    for (const email of ["crowd21@example.com", "holder@example.com"]) {
      const late = await signUp(crowd, person("crowd21", { email }));
      assert.deepEqual(
        [late.status, Object.keys(late.body), late.body.error, late.body.waitMs > MINUTE_MS],
        [429, ["error", "waitMs"], "wait", true],
        `the 21st, for ${email}`,
      );
    }
    assert.equal((await signUp(phone(), person("crowd21"))).status, 200, "another network address is not held up");

    const guesser = phone();
    const right = await asked(phone(), person("guessed"));
    for (let n = 1; n <= 30; n += 1)
      assert.deepEqual(answer(await confirm(guesser, { ticket: `guess${n}`, code: "000000" })), WRONG_CODE, `guess ${n}`);
    assert.deepEqual(answer(await confirm(guesser, right)), [429, "wait"], "30 wrong codes make a network address wait, whatever it sends next");
    assert.deepEqual(answer(await signIn(guesser, "limited", owner.key)), [429, "wait"], "for passwords too: it is one count");
    assert.equal((await confirm(phone(), right)).status, 200, "the player on another network address is not held up");
  });

  await check("handle-race", async () => {
    const mailed = await asked(phone(), person("racer"));
    const quick = await phone().call("/api/auth/password/create", { name: "Quick", handle: "racer", salt: newSalt(), key: newKey() });
    assert.equal(quick.status, 200, "someone else takes @racer");
    const late = await confirm(phone(), mailed);
    assert.deepEqual(
      [late.status, late.body.account?.handle, late.body.account?.email],
      [200, "racer2", "racer@example.com"],
      "the account is @racer2",
    );
  });

  await check("delete", async () => {
    const who = person("leaver");
    const leaver = phone();
    const { userId } = await made(leaver, who);
    assert.equal(saved("account_emails").filter((row) => row.user_id === userId).length, 1, "the address is stored");
    assert.equal((await leaver.call("/api/me/delete", { confirm: "DELETE", currentKey: who.key })).status, 200, "delete");
    assert.equal(
      saved("account_emails").filter((row) => row.user_id === userId || row.email === who.email).length,
      0,
      "its account_emails row is gone",
    );
    assert.equal(saved("email_codes").filter((row) => row.email === who.email).length, 0, "and any code for it");
    assert.deepEqual(answer(await signIn(phone(), who.email, who.key)), [401, "wrong-password"], "the address no longer signs in");
    assert.deepEqual(
      answer(await signUp(phone(), person("leaver", { email: "stranger@example.com" }))),
      [409, "handle-taken"],
      "the deleted @name is held, so sign-up says so before it mails a code",
    );
    await sleep(MINUTE_MS + 50);
    const again = await confirm(phone(), await asked(phone(), person("leavertwo", { email: who.email }), 2));
    assert.deepEqual([again.status, again.body.account?.email], [200, who.email], "the same address signs up again, with no hold");
  });

  await check("mail-down", async () => {
    const who = person("unlucky");
    mock.failWith(500);
    const before = mock.mails.length;
    try {
      const reply = await signUp(phone(), who);
      assert.deepEqual([reply.status, Object.keys(reply.body)], [200, ["ticket"]], "the reply is the same with the mail service down");
      for (const end = Date.now() + 5000; mock.mails.length === before && Date.now() < end;) await sleep(10);
      assert.equal(mock.mails.at(-1)?.status, 500, "the send was tried and refused");
    } finally {
      mock.failWith(0);
    }
    await sleep(MINUTE_MS + 50);
    assert.equal(mock.mails.length, before + 1, "and not tried again by itself");
    assert.equal((await confirm(phone(), await asked(phone(), who))).status, 200, "Send again works once it is back");
  });

  await check("old-accounts: mail on", async () => {
    assert.equal((await phone().call("/api/auth/config")).body.email, true, "config says email");
    const old = person("oldhand");
    const reply = await phone().call("/api/auth/password/create", { name: "Old Hand", handle: "@OldHand", salt: old.salt, key: old.key });
    assert.deepEqual(
      [reply.status, reply.body.account?.handle, reply.body.account?.email],
      [200, "oldhand", null],
      "password/create still makes an account, with no email",
    );
    assert.equal((await signIn(phone(), "@oldhand", old.key)).status, 200, "and it signs in by @name");
  });

  // Left waiting on purpose, so the saved file has codes, tickets and pending sign-ups for stored-hashed to look through.
  if (!only || "stored-hashed".includes(only))
    for (const handle of ["pendingone", "pendingtwo"])
      await asked(phone(), person(handle, { key: keep(await passwordKey(keep(`${handle} long passphrase`), newSalt())) }));
} finally {
  await worker.dispose();
}

await check("stored-hashed", () => {
  const tables = savedTables();
  const pending = tables.get("email_codes") ?? [];
  assert.ok(
    pending.length >= 2 && (tables.get("mail_sends") ?? []).length >= 2,
    `the file holds codes in waiting (${pending.length}) and send counts`,
  );
  const text = (value: unknown) => (value instanceof Uint8Array ? Buffer.from(value).toString("base64url") : String(value));
  const values = [...tables].flatMap(([table, rows]) =>
    rows.flatMap((row) => Object.entries(row).map(([column, value]) => ({ at: `${table}.${column}`, value: text(value) }))),
  );
  assert.ok(
    [...SECRETS].some((secret) => pending.some((row) => row.ticket_hash === createHash("sha256").update(secret).digest("base64url"))),
    "a ticket is there as its SHA-256",
  );
  const leaked = values.filter(({ value }) => [...SECRETS].some((secret) => value.includes(secret)));
  assert.deepEqual(leaked, [], `no ticket, password or key (${SECRETS.size} looked for in ${values.length} values)`);
  // A code is 6 digits, which any long number can hold by chance, so only a code standing on its own counts.
  assert.ok(CODES.size >= 10, `${CODES.size} codes were mailed`);
  const bare = [...CODES]
    .flatMap((mailed) => [mailed, `${mailed.slice(0, 3)} ${mailed.slice(3)}`])
    .map((shown) => new RegExp(`(?<![\\w-])${shown}(?![\\w-])`));
  assert.deepEqual(
    values.filter(({ value }) => bare.some((pattern) => pattern.test(value))),
    [],
    "no code",
  );
  assert.ok(
    (tables.get("mail_sends") ?? []).every((row) => /^[A-Za-z0-9_-]{43}$/.test(String(row.counter))),
    "send counts hold no address as typed",
  );
});

const shortState = mkdtempSync(join(tmpdir(), "check-email-auth-short-"));
const short = await startApi({ ...mailVars, EMAIL_MINUTE_MS: String(SHORT_MINUTE_MS) }, shortState);
const shortPhone = () => new OwnAddressPhone(short.base);
try {
  await Promise.all([
    check("code-rules: expired", async () => {
      const waiting = () => saved("email_codes", shortState).map((row) => row.email);
      const late = await asked(shortPhone(), person("latecomer"));
      assert.ok(waiting().includes("latecomer@example.com"), "a sign-up waits in the saved file");
      await sleep(15 * SHORT_MINUTE_MS + 50);
      assert.deepEqual(answer(await confirm(shortPhone(), late)), WRONG_CODE, "a right code after its 15 minutes");
      await asked(shortPhone(), person("nextcomer"));
      const kept = waiting();
      assert.ok(kept.includes("nextcomer@example.com"), "the next sign-up waits in its turn");
      assert.ok(!kept.includes("latecomer@example.com"), `and the one that ran out is deleted (kept: ${kept.join(", ")})`);
      const intime = await asked(shortPhone(), person("latecomer"), 2);
      assert.equal((await confirm(shortPhone(), intime)).status, 200, "a new one works");
    }),
    check("limits: a day", async () => {
      const hour = 60 * SHORT_MINUTE_MS;
      let mailed = 0;
      let waitMs = 0;
      // Asks again after every wait of an hour or less, so only the day's limit can end it at 10.
      for (let tries = 0; tries < 40 && mailed <= 10 && waitMs <= hour; tries += 1) {
        await sleep(waitMs);
        const reply = await signUp(shortPhone(), person("dayone"));
        if (reply.status === 200) mailed += 1;
        else assert.deepEqual(answer(reply), [429, "wait"], `after ${mailed} mails`);
        waitMs = reply.body.waitMs ?? 0;
      }
      assert.equal(mailed, 10, `one address was sent ${mailed} mails in a day, not 10`);
      assert.ok(waitMs > hour && waitMs <= 24 * hour, `the 11th waits for the day (${waitMs / SHORT_MINUTE_MS} minutes)`);
    }),
  ]);
} finally {
  await short.worker.dispose();
}

await check("old-accounts: mail off", async () => {
  // The same saved accounts under a Worker with a pepper and no mail vars, as Live is and as a rollback would be.
  const off = await startApi({ PASSWORD_PEPPER: PEPPER }, state);
  try {
    const visitor = new OwnAddressPhone(off.base);
    const config = await visitor.call("/api/auth/config");
    assert.deepEqual(config.body, { google: false, password: true, email: false, accountRequired: true }, "config says no email");
    const before = mock.mails.length;
    assert.deepEqual(answer(await visitor.call("/api/auth/email/sign-up", person("nomail"))), [503, "not-configured"], "sign-up");
    assert.deepEqual(answer(await visitor.call("/api/auth/email/confirm", { ticket: "x", code: "000000" })), [503, "not-configured"], "confirm");
    const plain = person("plainhand");
    assert.equal(
      (await visitor.call("/api/auth/password/create", { name: "Plain", handle: plain.handle, salt: plain.salt, key: plain.key })).status,
      200,
      "password/create",
    );
    assert.equal((await signIn(new OwnAddressPhone(off.base), "plainhand", plain.key)).status, 200, "sign-in by @name");
    assert.equal(mock.mails.length, before, "no mail");
    if (!madeByEmail) assert.ok(only, "the sign-in case made an account");
    else {
      const { who, userId } = madeByEmail;
      for (const typed of [who.email, who.handle]) {
        const reply = await signIn(new OwnAddressPhone(off.base), typed, who.key);
        assert.deepEqual(
          [reply.status, reply.body.account?.userId],
          [200, userId],
          `an account made by email still signs in with ${typed} after mail is turned off`,
        );
      }
    }
  } finally {
    await off.worker.dispose();
  }
});

await check("no-resend-host", () => {
  const host = ["resend", "com"].join(".");
  const files = ["scripts", "src", "worker"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !/\.wrangler|node_modules/.test(entry.parentPath))
      .map((entry) => join(entry.parentPath, entry.name)),
  );
  const scanned = files.filter((file) => !file.startsWith(join(root, "worker")) || file.endsWith(".ts"));
  assert.ok(scanned.length > 100, `${scanned.length} files scanned`);
  assert.deepEqual(
    scanned.filter((file) => readFileSync(file, "utf8").toLowerCase().includes(host)),
    [],
    "no code file names the mail service's host, so only the vars slots can",
  );
  assert.ok(only || mock.mails.length > 50, `${mock.mails.length} mails were asked for`);
  assert.deepEqual(
    mock.mails.filter((mail) => mail.headers.authorization !== `Bearer ${MAIL_KEY}` || mail.from !== MAIL_FROM),
    [],
    "each with the check's key and sender",
  );
});

await hanging;
await mock.close();
for (const folder of [state, shortState]) rmSync(folder, { recursive: true, force: true });
if (ran === 0) {
  failures += 1;
  console.log(`FAIL no case is named like "${only}"`);
}
console.log(failures ? `check:email-auth failed (${failures})` : `check:email-auth passed: ${ran} cases, ${mock.mails.length} mails to the mock`);
process.exit(failures ? 1 : 0);
