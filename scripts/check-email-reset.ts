import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Phone, startApi, TEST_ORIGIN, TEST_SECRET } from "./api-session.ts";
import { codeIn, startMockResend } from "./mock-resend.ts";
import { cpuPerTryMs } from "./sign-in-cpu.ts";
import { newSalt } from "../src/password.ts";

/**
 * A mailed 8-digit code that sets a new password and signs every other phone out, and adding or changing the email on a
 * signed-in account, against the real Worker under Miniflare. Mail goes to scripts/mock-resend.ts, never to Resend.
 * `ONLY=<name>` runs the cases whose name has it.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const PEPPER = "check-only-password-pepper-0123456789abcdef";
const MAIL_KEY = "check-only-resend-key-0123456789abcdef";
const MAIL_FROM = "Check <check@app.test>";
/** One minute of the main Worker's mail clock, so a second mail to an address is a second away. Its password clock is the real one. */
const MINUTE_MS = 1000;
/** And of the Worker that lets codes run out. */
const SHORT_MINUTE_MS = 100;
const RACE_ROUNDS = 40;
const SIGNED_OUT_CLOSE = 4401;
const CPU_BAR_MS = 2;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Lets an address be mailed again. */
const nextMinute = () => sleep(MINUTE_MS + 50);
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

type WorkerCode = Pick<
  typeof import("../worker/auth-email.ts"),
  "createEmailTables" | "EMAIL_LIMITS" | "EMAIL_ROUTES" | "mailWait" | "NETWORK_LIMITS"
> &
  Pick<typeof import("../worker/directory-account.ts"), "createAccountTables"> &
  Pick<typeof import("../worker/directory-http.ts"), "handleDirectoryRequest">;

/** The Worker's own modules, bundled so node can run them without workerd. */
async function load(): Promise<WorkerCode> {
  const contents = `export * from "./worker/auth-email.ts"; export { createAccountTables } from "./worker/directory-account.ts"; export { handleDirectoryRequest } from "./worker/directory-http.ts";`;
  const result = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "silent",
  });
  const dir = mkdtempSync(join(tmpdir(), "check-email-reset-code-"));
  try {
    const file = join(dir, "directory.mjs");
    writeFileSync(file, result.outputFiles[0].contents);
    return (await import(pathToFileURL(file).href)) as WorkerCode;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const directory = await load();

await check("limit rule", () => {
  const SECOND = 1000;
  const MIN = 60 * SECOND;
  const HOUR = 60 * MIN;
  const now = 100 * 24 * HOUR;
  const wait = (agoMs: number[], limits = directory.EMAIL_LIMITS) =>
    directory.mailWait(
      agoMs.map((ago) => now - ago),
      limits,
      now,
    );
  assert.equal(wait([]), 0, "a first request");
  assert.equal(wait([0]), 60 * SECOND, "a second at once waits the whole 60 seconds");
  assert.equal(wait([59 * SECOND]), SECOND, "59 seconds later, the last one");
  assert.equal(wait([60 * SECOND]), 0, "60 seconds later, nothing");
  const four = [55, 40, 30, 20].map((ago) => ago * MIN);
  assert.equal(wait(four), 0, "a fifth in an hour");
  assert.equal(wait([...four, 10 * MIN]), 5 * MIN, "a sixth waits until the first is an hour old");
  assert.equal(wait([...four, 30 * SECOND]), 5 * MIN, "the longer of two waits is the one told");
  const nine = [23, 20, 18, 16, 14, 12, 10, 8, 6].map((ago) => ago * HOUR);
  assert.equal(wait(nine), 0, "a tenth in a day");
  assert.equal(wait([...nine, 4 * HOUR]), HOUR, "an eleventh waits until the first is a day old");
  const crowd = Array.from({ length: 20 }, (_, n) => n * MIN);
  assert.equal(wait(crowd.slice(1), directory.NETWORK_LIMITS), 0, "a 20th from one network address in an hour");
  assert.equal(wait(crowd, directory.NETWORK_LIMITS), 41 * MIN, "a 21st waits until the first is an hour old");
});

const mock = await startMockResend();
const mailVars = { MAIL_API_URL: mock.url, MAIL_FROM, RESEND_API_KEY: MAIL_KEY, PASSWORD_PEPPER: PEPPER };

let lastAddress = 0;
/** A phone on its own network address, so one case's limits stay out of the others. */
class OwnAddressPhone extends Phone {
  readonly ip = `198.51.${100 + Math.floor((lastAddress += 1) / 250)}.${lastAddress % 250}`;
  override call(path: string, body?: Record<string, unknown>, headers: Record<string, string> = {}) {
    return super.call(path, body, { "cf-connecting-ip": this.ip, ...headers });
  }
}

const SECRETS = new Set<string>();
const keep = (secret: string) => (SECRETS.add(secret), secret);
/** What a phone sends for a password it just made. */
const newPassword = () => ({ salt: newSalt(), key: keep(randomBytes(32).toString("base64url")) });
type Password = ReturnType<typeof newPassword>;
type Json = Record<string, unknown>;
type Mailed = { ticket: string; code: string };
type Account = { userId: string; handle: string; email: string | null; ways: { kind: string }[] };

const answer = (reply: { status: number; body: Json }) => [reply.status, reply.body.error];
const WRONG_CODE = [401, "wrong-code"];
const WRONG_PASSWORD = [401, "wrong-password"];
/** The next code up, so never the right one. */
const wrong = (right: string) => String((Number(right) + 1) % 10 ** right.length).padStart(right.length, "0");
const emailOf = (handle: string) => `${handle}@example.com`;

const state = mkdtempSync(join(tmpdir(), "check-email-reset-"));
/** Every saved row by table, over all the SQLite files the main Worker wrote. workerd's own `_cf_` tables are left out: an alarm's time is too big for a number. */
function savedTables(): Map<string, Json[]> {
  const tables = new Map<string, Json[]>();
  for (const file of (readdirSync(state, { recursive: true }) as string[]).filter((name) => name.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(state, file), { readOnly: true });
    for (const { name } of db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '_cf_*'`).all() as { name: string }[])
      tables.set(name, [...(tables.get(name) ?? []), ...(db.prepare(`SELECT * FROM "${name}"`).all() as Json[])]);
    db.close();
  }
  return tables;
}
const saved = (table: string) => savedTables().get(table) ?? assert.fail(`no saved table ${table}`);
const hashOf = (ticket: string) => createHash("sha256").update(ticket).digest("base64url");

const signIn = (phone: Phone, handle: string, password: Password) => phone.call("/api/auth/password/sign-in", { handle, key: password.key });
const signUp = (phone: Phone, handle: string, email = emailOf(handle), password = newPassword()) =>
  phone.call("/api/auth/email/sign-up", { name: `Player ${handle}`, handle, email, ...password });
const forgot = (phone: Phone, email: string) => phone.call("/api/auth/email/forgot", { email });
const reset = (phone: Phone, mailed: Mailed, password = newPassword()) => phone.call("/api/auth/email/reset", { ...mailed, ...password });
const addEmail = (phone: Phone, email: string, password?: Password) =>
  phone.call("/api/me/email", { email, ...(password ? { currentKey: password.key } : {}) });
const confirmEmail = (phone: Phone, mailed: Mailed) => phone.call("/api/me/email/confirm", mailed);
const me = async (phone: Phone) => (await phone.call("/api/me")).body.account as Account | undefined;
const wayKinds = (account: Account | undefined) => account?.ways.map((way) => way.kind);

/** The ticket a route answered, with the code from the mail it sent: the next one that address gets. */
async function mailedBy(asking: (email: string) => Promise<{ status: number; body: Json }>, email: string, digits: number): Promise<Mailed> {
  const before = mock.sentTo(email).length;
  const reply = await asking(email);
  assert.equal(reply.status, 200, `a mail is asked for ${email} (${JSON.stringify(reply.body)})`);
  assert.deepEqual(Object.keys(reply.body), ["ticket"], "the reply is a ticket and nothing else");
  const code = codeIn(await mock.mailTo(email, before + 1));
  assert.match(code, new RegExp(`^\\d{${digits}}$`), `the mail to ${email} has a ${digits}-digit code`);
  return { ticket: keep(reply.body.ticket as string), code };
}
const resetCode = (phone: Phone, email: string) => mailedBy((email) => forgot(phone, email), email, 8);
const emailCode = (phone: Phone, email: string, password?: Password) => mailedBy((email) => addEmail(phone, email, password), email, 6);

/** An account made by email sign-up, on a phone that is signed in to it. */
async function byEmail(phone: Phone, handle: string, password = newPassword()) {
  const mailed = await mailedBy((email) => signUp(phone, handle, email, password), emailOf(handle), 6);
  const reply = await phone.call("/api/auth/email/confirm", mailed);
  assert.equal(reply.status, 200, `@${handle} signs up (${JSON.stringify(reply.body)})`);
  return { phone, handle, email: emailOf(handle), password, account: reply.body.account as Account };
}
/** An account with an @name, a password and no email, as every one made before email sign-up is. */
async function byName(phone: Phone, handle: string, password = newPassword()) {
  const reply = await phone.call("/api/auth/password/create", { name: `Player ${handle}`, handle, ...password });
  assert.equal(reply.status, 200, `@${handle} is made (${JSON.stringify(reply.body)})`);
  return { phone, handle, password, account: reply.body.account as Account };
}
async function attach(phone: Phone, email: string, password?: Password) {
  const reply = await confirmEmail(phone, await emailCode(phone, email, password));
  assert.deepEqual([reply.status, reply.body.account?.email], [200, email], `the code puts ${email} on the account`);
}

/** The phone's session as it would be had its sign-in been this long ago, signed as worker/session.ts signs. */
function signedInAgo(phone: Phone, ms: number) {
  const [userId, version, , sid] = phone.cookie.slice("mls_session=".length).split(".");
  const payload = [userId, version, Date.now() - ms, sid, Date.now() - ms].join(".");
  const older = new OwnAddressPhone(phone.base);
  older.cookie = `mls_session=${payload}.${createHmac("sha256", TEST_SECRET).update(payload).digest("base64url")}`;
  return older;
}
/** Another phone holding a copy of this one's cookie, so a reply that clears one leaves the other to try. */
function copyOf(phone: Phone) {
  const copy = new OwnAddressPhone(phone.base);
  copy.cookie = phone.cookie;
  return copy;
}

/** A room socket that has had its first message, and the code it later closes with. */
async function openSocket(phone: Phone, room: string) {
  const ws = new WebSocket(phone.socketUrl(room), { headers: { origin: TEST_ORIGIN, cookie: phone.cookie } } as unknown as string[]);
  const closed = new Promise<number>((done) => ws.addEventListener("close", (event) => done(event.code), { once: true }));
  const first = await Promise.race([
    new Promise((done) => ws.addEventListener("message", () => done("open"), { once: true })),
    closed.then((code) => `closed ${code}`),
    sleep(5000).then(() => "silent"),
  ]);
  assert.equal(first, "open", "the room socket opens");
  return { ws, closed };
}

/**
 * Sends the same requests for two addresses and gives every reply less what differs on each call for any address. `date`
 * is dropped, and the length of a body that holds a `waitMs`.
 */
function recorder(base: string, cookie = "") {
  const ip = new OwnAddressPhone(base).ip;
  const replies: unknown[] = [];
  const post = async (label: string, path: string, body: Json) => {
    const start = performance.now();
    const reply = await fetch(new URL(path, base), {
      method: "POST",
      headers: { "content-type": "application/json", origin: TEST_ORIGIN, "cf-connecting-ip": ip, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
    const json = (await reply.json()) as Json;
    const tookMs = performance.now() - start;
    const headers = [...reply.headers]
      .filter(([name]) => name !== "date")
      .map(([name, value]) => (name === "content-length" && json.waitMs ? name : `${name}: ${value}`));
    const shape = Object.entries(json).map(([key, value]) => [
      key,
      key === "error" ? value : typeof value === "string" ? `${value.length} characters` : typeof value,
    ]);
    replies.push([label, reply.status, shape, headers.sort()]);
    return { json, tookMs };
  };
  return { replies, post, statuses: () => (replies as [string, number][]).map(([, status]) => status) };
}

const { worker, base } = await startApi({ ...mailVars, EMAIL_MINUTE_MS: String(MINUTE_MS) }, state);
const phone = () => new OwnAddressPhone(base);
try {
  await check("reset", async () => {
    const pat = await byEmail(phone(), "pat");
    await nextMinute();
    const laptop = phone();
    const reply = await mailedBy((email) => forgot(laptop, email.toUpperCase()), pat.email, 8);
    const mail = mock.sentTo(pat.email).at(-1)!;
    assert.match(mail.subject, /^\d{4} \d{4} is your Check code$/, `the subject starts with the code (${mail.subject})`);
    assert.match(mail.text, /set a new password/, "the mail says what the code is for");
    assert.equal(laptop.cookie, "", "asking for a code signs nobody in");
    assert.equal((await signIn(phone(), "pat", pat.password)).status, 200, "and leaves the old password working");

    const row = saved("email_codes").find((row) => row.ticket_hash === hashOf(reply.ticket));
    const mac = createHmac("sha256", PEPPER)
      .update(`email-code:reset:${hashOf(reply.ticket)}:${reply.code}`)
      .digest("base64url");
    assert.deepEqual([row?.purpose, row?.code_mac, row?.payload], ["reset", mac, ""], "the code is stored as its MAC, tied to its ticket");

    const next = newPassword();
    for (const [what, body] of Object.entries({ "no salt": { key: next.key }, "a short key": { salt: next.salt, key: "AAAA" } }))
      assert.deepEqual(
        answer(await laptop.call("/api/auth/email/reset", { ...reply, ...body })),
        [400, "bad-request"],
        `${what} is refused and the code is kept`,
      );
    const elsewhere = { origin: "https://other.test" };
    assert.deepEqual(answer(await laptop.call("/api/auth/email/reset", { ...reply, ...next }, elsewhere)), [403, "wrong-origin"], "another site");

    const done = await reset(laptop, { ...reply, code: mail.subject.slice(0, 9) }, next);
    assert.deepEqual(
      [done.status, done.body.account?.userId],
      [200, pat.account.userId],
      `the code as the mail shows it (${JSON.stringify(done.body)})`,
    );
    assert.ok(laptop.cookie.startsWith("mls_session="), "the reset signs in");
    assert.deepEqual(await me(laptop), done.body.account, "GET /api/me is the account it answered");
    for (const typed of ["pat", pat.email]) {
      assert.deepEqual(answer(await signIn(phone(), typed, pat.password)), WRONG_PASSWORD, `the old password by ${typed}`);
      assert.equal((await signIn(phone(), typed, next)).status, 200, `the new one by ${typed}`);
      assert.equal((await phone().call("/api/auth/password/salt", { handle: typed })).body.salt, next.salt, `the new salt for ${typed}`);
    }
    for (const email of ["", "pat", undefined, 7])
      assert.deepEqual(answer(await phone().call("/api/auth/email/forgot", { email })), [400, "bad-email"], `forgot ${email}`);
  });

  await check("other-phones", async () => {
    const a = phone();
    const made = await a.createAccount("Other Phones");
    assert.equal(made.status, 200, "phone A makes an account with a passkey");
    const { handle } = made.body.account as Account;
    const old = newPassword();
    assert.equal((await a.call("/api/me/password", old)).status, 200, "and gives it a password");
    await attach(a, "others@example.com", old);
    const c = new OwnAddressPhone(base, a.authenticator);
    assert.equal((await c.signIn()).status, 200, "phone C signs in with the passkey");
    const rooms = [];
    for (const name of ["Reset Room", "Reset Room Two"]) rooms.push((await a.call("/api/bands/create", { name })).body.bandId as string);
    const sockets = [await openSocket(a, rooms[0]), await openSocket(a, rooms[1]), await openSocket(c, rooms[0])];
    try {
      const bystander = await byName(phone(), "bystander");
      await nextMinute();
      const b = phone();
      const mailed = await resetCode(b, "others@example.com");
      assert.deepEqual([(await me(a))?.handle, sockets[0].ws.readyState], [handle, WebSocket.OPEN], "asking for a code ends nothing");
      assert.equal((await reset(b, mailed)).status, 200, "phone B resets");
      for (const [who, old] of [
        ["A", a],
        ["C", c],
      ] as const)
        assert.deepEqual(answer(await old.call("/api/me")), [401, "signed-out"], `phone ${who} is signed out`);
      for (const end = Date.now() + 5000; Date.now() < end && sockets.some(({ ws }) => ws.readyState === WebSocket.OPEN);) await sleep(20);
      assert.ok(
        sockets.every(({ ws }) => ws.readyState !== WebSocket.OPEN),
        "every open room socket of A and C is closed within 5 seconds",
      );
      // The server's close has come by now, but node tells its code only once the connection under it ends, about 10 seconds on.
      const codes = await Promise.all(sockets.map(({ closed }) => Promise.race([closed, sleep(30_000).then(() => "no code")])));
      assert.deepEqual(codes, Array(3).fill(SIGNED_OUT_CLOSE), "each as signed out");
      assert.equal((await me(b))?.handle, handle, "phone B stays signed in");
      const back = await openSocket(b, rooms[0]);
      back.ws.close();
      assert.ok(await me(bystander.phone), "another account's phone is not signed out");
      const again = new OwnAddressPhone(base, a.authenticator);
      assert.equal((await again.signIn()).status, 200, "the passkey still signs in");
      assert.deepEqual(wayKinds(await me(again)), ["passkey", "password"], "and the account keeps both ways");
    } finally {
      for (const { ws } of sockets) ws.close();
    }
  });

  await check("no-tell", async () => {
    await byEmail(phone(), "known");
    await nextMinute();
    // Warms both routes up, so the times below are their own.
    const warm = phone();
    await forgot(warm, "warmup@example.com");
    await reset(warm, { ticket: "warmup", code: "00000000" });

    const walk = async (email: string) => {
      const { replies, post, statuses } = recorder(base);
      const asked = await post("forgot", "/api/auth/email/forgot", { email });
      const ticket = keep(asked.json.ticket as string);
      await post("forgot again in the same minute", "/api/auth/email/forgot", { email: ` ${email.toUpperCase()}` });
      // Nothing comes for the unknown address; the known one's mail is held back and read after the guesses.
      const guess = "12345678";
      for (let n = 1; n <= 6; n += 1) await post(`reset ${n}`, "/api/auth/email/reset", { ticket, code: guess, ...newPassword() });
      await post("reset with no code", "/api/auth/email/reset", { ticket, ...newPassword() });
      await post("reset with no password", "/api/auth/email/reset", { ticket, code: guess });
      return { replies, statuses: statuses(), tookMs: asked.tookMs, ticket };
    };
    mock.delayMs(1500);
    try {
      const known = await walk("known@example.com");
      const unknown = await walk("unknown@example.com");
      console.log(
        `     forgot answered in ${known.tookMs.toFixed(0)} ms for a known address and ${unknown.tookMs.toFixed(0)} ms for an unknown one, with mail taking 1,500`,
      );
      assert.deepEqual(known.statuses, [200, 429, 401, 401, 401, 401, 401, 401, 401, 400], "the replies this case means to compare");
      for (const [n, reply] of known.replies.entries())
        assert.deepEqual(reply, unknown.replies[n], "a known and an unknown address get the same reply");
      for (const { tookMs } of [known, unknown])
        assert.ok(tookMs < 500, `forgot answered in ${tookMs.toFixed(0)} ms with a mail service that takes 1,500`);
      assert.match(codeIn(await mock.mailTo("known@example.com", 2)), /^\d{8}$/, "the known address got its code");
      assert.deepEqual(
        mock.mails.filter((mail) => mail.to.some((to) => to.startsWith("unknown@"))),
        [],
        "the mock was asked for nothing to the unknown one",
      );
      assert.equal(saved("email_codes").filter((row) => row.ticket_hash === hashOf(unknown.ticket)).length, 0, "and its ticket is on no row");
    } finally {
      mock.delayMs(0);
    }
  });

  await check("once", async () => {
    const who = await byEmail(phone(), "once");
    const signUpCode = await mailedBy((email) => signUp(phone(), "oncetwo", email), "oncetwo@example.com", 6);
    const attachCode = await emailCode(who.phone, "once.new@example.com", who.password);
    for (const [what, mailed] of [
      ["a sign-up code", signUpCode],
      ["an add-email code", attachCode],
    ] as const)
      assert.deepEqual(answer(await reset(phone(), mailed)), WRONG_CODE, `${what} cannot reset`);

    await nextMinute();
    const first = await resetCode(phone(), who.email);
    for (const path of ["/api/auth/email/confirm", "/api/me/email/confirm"])
      assert.deepEqual(answer(await who.phone.call(path, first)), WRONG_CODE, `a reset code does nothing at ${path}`);
    await nextMinute();
    const second = await resetCode(phone(), who.email);
    assert.deepEqual(answer(await reset(phone(), { ticket: second.ticket, code: first.code })), WRONG_CODE, "a code with another request's ticket");
    const next = newPassword();
    assert.equal((await reset(phone(), second, next)).status, 200, "a code works");
    assert.deepEqual(answer(await reset(phone(), second)), WRONG_CODE, "once");
    assert.deepEqual(answer(await reset(phone(), first)), WRONG_CODE, "and ends the one mailed before it");
    const back = phone();
    assert.equal((await signIn(back, "once", next)).status, 200, "the password is the one the first use set");
    assert.deepEqual(answer(await confirmEmail(back, attachCode)), WRONG_CODE, "an add-email code from before the reset is ended too");

    await nextMinute();
    const five = await resetCode(phone(), who.email);
    for (let n = 1; n <= 5; n += 1)
      assert.deepEqual(answer(await reset(phone(), { ...five, code: wrong(five.code) })), WRONG_CODE, `wrong code ${n}`);
    assert.deepEqual(answer(await reset(phone(), five)), WRONG_CODE, "five wrong codes end the ticket, so the right one fails");
    assert.equal(saved("email_codes").filter((row) => row.ticket_hash === hashOf(five.ticket)).length, 0, "its row is gone");

    const twin = await byEmail(phone(), "twin");
    await nextMinute();
    const four = await resetCode(phone(), twin.email);
    for (let n = 1; n <= 4; n += 1)
      assert.deepEqual(answer(await reset(phone(), { ...four, code: wrong(four.code) })), WRONG_CODE, `wrong code ${n}`);
    const both = await Promise.all([reset(phone(), four), reset(phone(), four)]);
    assert.deepEqual(both.map((reply) => reply.status).sort(), [200, 401], "four wrong codes do not, and one code sent twice at once works once");

    const guesser = phone();
    for (let n = 1; n <= 30; n += 1)
      assert.deepEqual(answer(await reset(guesser, { ticket: `guess${n}`, code: "00000000" })), WRONG_CODE, `guess ${n}`);
    assert.deepEqual(
      answer(await reset(guesser, { ticket: "guess31", code: "00000000" })),
      [429, "wait"],
      "30 wrong codes make a network address wait",
    );
  });

  await check("adds-a-password", async () => {
    const owner = phone();
    const account = (await owner.createAccount("Passkey Only")).body.account as Account;
    assert.deepEqual(wayKinds(account), ["passkey"], "the account has a passkey and no password");
    await attach(owner, "passkey.only@example.com");
    await nextMinute();
    const other = phone();
    const next = newPassword();
    const done = await reset(other, await resetCode(other, "passkey.only@example.com"), next);
    assert.deepEqual(
      [done.status, done.body.account?.userId, wayKinds(done.body.account)],
      [200, account.userId, ["passkey", "password"]],
      "the reset adds a password beside it",
    );
    assert.equal((await signIn(phone(), account.handle, next)).status, 200, "the password signs in");
    const again = new OwnAddressPhone(base, owner.authenticator);
    assert.equal((await again.signIn()).body.account?.userId, account.userId, "and so does the passkey");
  });

  await check("waits-cleared", async () => {
    const who = await byEmail(phone(), "waiter");
    for (const typed of ["waiter", who.email]) {
      for (let n = 1; n <= 5; n += 1)
        assert.deepEqual(answer(await signIn(phone(), typed, newPassword())), WRONG_PASSWORD, `wrong try ${n} by ${typed}`);
      assert.deepEqual(answer(await signIn(phone(), typed, newPassword())), [429, "wait"], `five start a wait on ${typed}`);
    }
    await nextMinute();
    assert.equal((await reset(phone(), await resetCode(phone(), who.email))).status, 200, "a reset");
    for (const typed of ["waiter", who.email]) {
      const reply = await signIn(phone(), typed, newPassword());
      assert.deepEqual([reply.status, reply.body], [401, { error: "wrong-password" }], `the next wrong try by ${typed} is the first of a new count`);
    }
  });

  await check("add-email", async () => {
    const old = await byName(phone(), "oldhand");
    assert.equal(old.account.email, null, "an old account has no email");
    const before = mock.mails.length;
    const sends = saved("mail_sends").length;
    assert.deepEqual(answer(await addEmail(old.phone, "old@example.com", newPassword())), WRONG_PASSWORD, "a wrong currentKey");
    assert.deepEqual(answer(await addEmail(old.phone, "old@example.com")), WRONG_PASSWORD, "no currentKey, on a session from just now");
    assert.deepEqual(answer(await addEmail(phone(), "old@example.com", old.password)), [401, "signed-out"], "the right one with no session");
    assert.deepEqual(answer(await addEmail(old.phone, "old@example", old.password)), [400, "bad-email"], "not an address");
    const passkey = phone();
    assert.equal((await passkey.createAccount("Stale Passkey")).status, 200, "a passkey-only account");
    assert.deepEqual(
      answer(await addEmail(signedInAgo(passkey, 11 * 60_000), "stale@example.com")),
      [403, "reauth-needed"],
      "signed in 11 minutes ago",
    );
    await sleep(100);
    assert.deepEqual([mock.mails.length, saved("mail_sends").length], [before, sends], "a refused request mails nothing and is not counted");
    await attach(signedInAgo(passkey, 9 * 60_000), "stale@example.com");

    const mailed = await emailCode(old.phone, "old@example.com", old.password);
    assert.match(mock.sentTo("old@example.com").at(-1)!.text, /confirm your email address/, "the mail says what the code is for");
    assert.equal((await me(old.phone))?.email, null, "the address does nothing until the code is typed");
    assert.deepEqual(answer(await signIn(phone(), "old@example.com", old.password)), WRONG_PASSWORD, "nor signs in");
    assert.deepEqual(answer(await confirmEmail(old.phone, { ...mailed, code: wrong(mailed.code) })), WRONG_CODE, "a wrong code");
    const done = await confirmEmail(old.phone, mailed);
    assert.deepEqual([done.status, done.body.account?.email], [200, "old@example.com"], "the right one attaches it");
    assert.deepEqual(await me(old.phone), done.body.account, "GET /api/me shows it, on the same session");
    assert.deepEqual(answer(await confirmEmail(old.phone, mailed)), WRONG_CODE, "a used code");
    assert.equal((await signIn(phone(), "old@example.com", old.password)).body.account?.userId, old.account.userId, "the address signs in");

    await nextMinute();
    const stale = await resetCode(phone(), "old@example.com");
    await attach(old.phone, "new@example.com", old.password);
    assert.equal(saved("account_emails").filter((row) => row.user_id === old.account.userId).length, 1, "a second add replaces the first");
    assert.deepEqual(answer(await reset(phone(), stale)), WRONG_CODE, "a reset code mailed to the old address no longer opens the account");
    assert.equal((await signIn(phone(), "new@example.com", old.password)).status, 200, "the new address signs in");
    assert.deepEqual(answer(await signIn(phone(), "old@example.com", old.password)), WRONG_PASSWORD, "the old one does not");
    await nextMinute();
    const newcomer = await mailedBy((email) => signUp(phone(), "newcomer", email), "old@example.com", 6);
    const taken = await phone().call("/api/auth/email/confirm", newcomer);
    assert.deepEqual([taken.status, taken.body.account?.handle], [200, "newcomer"], "and is free for someone else");
  });

  await check("add-taken", async () => {
    const owner = await byEmail(phone(), "holder");
    const asker = await byName(phone(), "asker");
    await nextMinute();
    const rows = saved("account_emails");
    const walk = async (email: string) => {
      const { replies, post, statuses } = recorder(base, asker.phone.cookie);
      const body = { email, currentKey: asker.password.key };
      const ticket = keep((await post("add", "/api/me/email", body)).json.ticket as string);
      await post("add again in the same minute", "/api/me/email", body);
      for (let n = 1; n <= 6; n += 1) await post(`confirm ${n}`, "/api/me/email/confirm", { ticket, code: "x" });
      return { replies, statuses: statuses(), ticket };
    };
    const taken = await walk(owner.email);
    const free = await walk("nobody.has@example.com");
    assert.deepEqual(taken.statuses, [200, 429, ...Array(6).fill(401)], "the replies this case means to compare");
    for (const [n, reply] of taken.replies.entries()) assert.deepEqual(reply, free.replies[n], "a taken and a free address get the same reply");
    const notice = await mock.mailTo(owner.email, 2);
    assert.match(notice.subject, /already have an account on Check/, "the taken address gets the notice");
    assert.ok(!/\d/.test(`${notice.subject}${notice.text}`), `with no digits (${notice.subject})`);
    assert.match(codeIn(await mock.mailTo("nobody.has@example.com")), /^\d{6}$/, "the free one gets a code");
    assert.equal(saved("email_codes").filter((row) => row.ticket_hash === hashOf(taken.ticket)).length, 0, "the taken address's ticket is on no row");
    assert.deepEqual(saved("account_emails"), rows, "no account's address changed");
    assert.equal((await signIn(phone(), owner.email, owner.password)).body.account?.userId, owner.account.userId, "the owner still signs in with it");

    const late = await emailCode(asker.phone, "contested@example.com", asker.password);
    await nextMinute();
    const quick = await mailedBy((email) => signUp(phone(), "quickest", email), "contested@example.com", 6);
    assert.equal(
      (await phone().call("/api/auth/email/confirm", quick)).status,
      200,
      "someone else confirms the address while the code is in the mail",
    );
    assert.deepEqual(answer(await confirmEmail(asker.phone, late)), WRONG_CODE, "then the code attaches nothing");
    assert.equal((await me(asker.phone))?.email, null, "and the account is as it was");
  });

  await check("wrong-account", async () => {
    const a = await byName(phone(), "accounta");
    const b = await byName(phone(), "accountb");
    const mailed = await emailCode(a.phone, "for.a@example.com", a.password);
    assert.deepEqual(answer(await confirmEmail(phone(), mailed)), [401, "signed-out"], "A's ticket and code from a signed-out phone");
    assert.deepEqual(answer(await confirmEmail(b.phone, mailed)), WRONG_CODE, "A's ticket and code from account B");
    assert.deepEqual([(await me(a.phone))?.email, (await me(b.phone))?.email], [null, null], "neither account gets the address");
    assert.deepEqual(answer(await confirmEmail(a.phone, mailed)), WRONG_CODE, "a code someone else held is used up");
    await nextMinute();
    await attach(a.phone, "for.a@example.com", a.password);
  });

  await check("race", async () => {
    const players = [];
    for (let round = 0; round < RACE_ROUNDS; round += 1) players.push(await byEmail(phone(), `racer${round}x`));
    await nextMinute();
    const outcomes = new Map<string, number>();
    for (const [round, { phone: k, email, handle, password }] of players.entries()) {
      const old = phone();
      assert.equal((await signIn(old, handle, password)).status, 200, "a second phone signs in");
      const before = [copyOf(k), copyOf(old)];
      const a = phone();
      const mailed = await resetCode(a, email);
      const race = [() => reset(a, mailed), () => k.call("/api/auth/sign-out-everywhere", {})];
      // The one sent first mostly wins, so each goes first in half the rounds.
      const [done, rival] =
        round % 2 ? await Promise.all(race.map((run) => run())) : (await Promise.all(race.reverse().map((run) => run()))).reverse();
      const alive = await Promise.all([a, ...before].map(async (one) => (await one.call("/api/me")).status));
      const outcome = `reset on A ${done.status}, Sign out everywhere on K ${rival.status}, then A ${alive[0]}, sessions from before ${alive.slice(1).join(" ")}`;
      outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
    }
    const report = [...outcomes].map(([outcome, n]) => `${n}x ${outcome}`).join("; ");
    console.log(`     ${report}`);
    const serial = [200, 401].map((rival) => `reset on A 200, Sign out everywhere on K ${rival}, then A 200, sessions from before 401 401`);
    assert.ok(
      [...outcomes.keys()].every((outcome) => serial.includes(outcome)),
      `in ${RACE_ROUNDS} rounds every outcome matches one of the two serial orders: ${report}`,
    );
  });

  await check("shared-limits", async () => {
    const wait = (reply: { status: number; body: Json }) => [reply.status, Object.keys(reply.body), reply.body.error];
    const WAIT = [429, ["error", "waitMs"], "wait"];
    const adder = await byName(phone(), "adder");
    const who = await byEmail(phone(), "sharer");
    await nextMinute();
    const asks: [string, (email: string) => Promise<{ status: number; body: Json }>][] = [
      ["sign-up", (email) => signUp(phone(), "sharing", email)],
      ["forgot", (email) => forgot(phone(), email)],
      ["add an email", (email) => addEmail(adder.phone, email, adder.password)],
    ];
    for (const [n, [first, ask]] of asks.entries()) {
      for (const email of [`share${n}@example.com`, ...(n === 0 ? [who.email] : [])]) {
        assert.equal((await ask(email)).status, 200, `${first} for ${email}`);
        for (const [second, then] of asks) assert.deepEqual(wait(await then(email)), WAIT, `${second} in the same minute, after ${first}`);
      }
    }
    const crowd = phone();
    for (let n = 1; n <= 20; n += 1)
      assert.equal((await forgot(crowd, `crowd${n}@example.com`)).status, 200, `request ${n} from one network address`);
    assert.deepEqual(wait(await signUp(crowd, "crowded")), WAIT, "the 21st, of another kind");
  });

  // Left waiting on purpose, so the saved file has a reset and an add-email code for stored-hashed to look through.
  if ("stored-hashed".includes(only)) {
    const last = await byEmail(phone(), "leftwaiting");
    await nextMinute();
    for (const mailed of [await resetCode(phone(), last.email), await emailCode(last.phone, "left.waiting@example.com", last.password)])
      keep(mailed.code);
  }
} finally {
  await worker.dispose();
}

await check("stored-hashed", () => {
  const tables = savedTables();
  const waiting = tables.get("email_codes") ?? [];
  for (const purpose of ["reset", "attach"])
    assert.ok(
      waiting.some((row) => row.purpose === purpose && row.payload === ""),
      `a ${purpose} code is waiting in the file`,
    );
  const values = [...tables].flatMap(([table, rows]) =>
    rows.flatMap((row) =>
      Object.entries(row).map(([column, value]) => ({
        at: `${table}.${column}`,
        value: value instanceof Uint8Array ? Buffer.from(value).toString("base64url") : String(value),
      })),
    ),
  );
  // A code is short enough to sit inside a long number by chance, so it counts only standing on its own.
  const raw = [...SECRETS].map((secret) => (/^\d{6,8}$/.test(secret) ? new RegExp(`(?<![\\w-])${secret}(?![\\w-])`) : secret));
  assert.deepEqual(
    values.filter(({ value }) => raw.some((secret) => (typeof secret === "string" ? value.includes(secret) : secret.test(value)))),
    [],
    `no ticket, key or code as it was sent (${raw.length} looked for in ${values.length} values)`,
  );
});

const short = await startApi({ ...mailVars, EMAIL_MINUTE_MS: String(SHORT_MINUTE_MS) });
try {
  await check("once: expired", async () => {
    const who = await byEmail(new OwnAddressPhone(short.base), "latecomer");
    const outlive = () => sleep(15 * SHORT_MINUTE_MS + 50);
    await outlive();
    const late = await resetCode(new OwnAddressPhone(short.base), who.email);
    await outlive();
    assert.deepEqual(answer(await reset(new OwnAddressPhone(short.base), late)), WRONG_CODE, "a right reset code after its 15 minutes");
    assert.equal((await signIn(new OwnAddressPhone(short.base), who.handle, who.password)).status, 200, "the password is unchanged");
    const added = await emailCode(who.phone, "late.add@example.com", who.password);
    await outlive();
    assert.deepEqual(answer(await confirmEmail(who.phone, added)), WRONG_CODE, "a right add-email code after its 15 minutes");
    const next = newPassword();
    const intime = await resetCode(new OwnAddressPhone(short.base), who.email);
    assert.equal((await reset(new OwnAddressPhone(short.base), intime, next)).status, 200, "a new one works");
  });
} finally {
  await short.worker.dispose();
}

await check("mail off", async () => {
  const off = await startApi({ PASSWORD_PEPPER: PEPPER });
  try {
    const who = await byName(new OwnAddressPhone(off.base), "nomail");
    const mailed = { ticket: "x", code: "00000000" };
    for (const reply of [
      await forgot(who.phone, "nomail@example.com"),
      await reset(who.phone, mailed),
      await addEmail(who.phone, "nomail@example.com", who.password),
      await confirmEmail(who.phone, mailed),
    ])
      assert.deepEqual(answer(reply), [503, "not-configured"], "a server that sends no mail");
    assert.ok(await me(who.phone), "and the account is untouched");
  } finally {
    await off.worker.dispose();
  }
});

/** Durable Object storage over an in-memory node:sqlite database, with only what a wrong-code reset uses. */
function memoryStorage() {
  const db = new DatabaseSync(":memory:");
  const prepared = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
  const exec = (query: string, ...values: (string | number)[]) => {
    const statement = prepared.get(query) ?? db.prepare(query);
    prepared.set(query, statement);
    const rows = statement.all(...values);
    return { toArray: () => rows, one: () => rows[0] };
  };
  const transactionSync = <T>(run: () => T): T => {
    db.exec("BEGIN");
    const result = run();
    db.exec("COMMIT");
    return result;
  };
  return { sql: { exec }, transactionSync } as unknown as DurableObjectStorage;
}

await check("reset CPU", async () => {
  const storage = memoryStorage();
  directory.createAccountTables(storage.sql);
  directory.createEmailTables(storage.sql);
  const env = { ...mailVars, APP_ORIGIN: TEST_ORIGIN, SESSION_SECRET: TEST_SECRET } as unknown as Parameters<WorkerCode["handleDirectoryRequest"]>[2];
  const body = { code: "00000000", ...newPassword() };
  const attempt = (ticket: string, n: number) =>
    directory.handleDirectoryRequest(
      new Request(`${TEST_ORIGIN}/api/auth/email/reset`, {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.${n % 100}.${ticket.length}` },
        body: JSON.stringify({ ticket, ...body }),
      }),
      storage,
      env,
      directory.EMAIL_ROUTES,
    );
  storage.sql.exec(`INSERT INTO users (user_id, handle, display_name, created_at, session_version) VALUES ('cpu', 'cpucheck', 'Cpu', 0, 1)`);
  for (let n = 0; n < 1000; n += 1)
    storage.sql.exec(
      `INSERT INTO email_codes (ticket_hash, purpose, email, user_id, code_mac, payload, misses, expires_at) VALUES (?, 'reset', 'cpu@example.com', 'cpu', ?, '', 0, ?)`,
      hashOf(`live${n}`),
      hashOf(`mac${n}`),
      Date.now() + 15 * 60_000,
    );
  for (let n = 0; n < 200; n += 1) await attempt("warm-up", n);
  const perTry = await cpuPerTryMs([
    ["wrong code for a live ticket", (n) => attempt(`live${n}`, n), 401],
    ["unknown ticket", (n) => attempt(`none-such-${n}`, n), 401],
  ]);
  const { missed } = storage.sql.exec<{ missed: number }>(`SELECT count(*) AS missed FROM email_codes WHERE misses = 1`).one();
  assert.equal(missed, 1000, "every live try found its row and counted a miss");
  console.log(
    `     reset handler CPU per try: ${Object.entries(perTry)
      .map(([label, ms]) => `${label} ${ms.toFixed(3)} ms`)
      .join(", ")} (bar ${CPU_BAR_MS} ms)`,
  );
  for (const [label, ms] of Object.entries(perTry)) assert.ok(ms < CPU_BAR_MS, `${label} took ${ms.toFixed(3)} ms of CPU`);
});

await check("mock only", () => {
  assert.ok(only || mock.mails.length > 50, `${mock.mails.length} mails were asked for`);
  assert.deepEqual(
    mock.mails.filter((mail) => mail.headers.authorization !== `Bearer ${MAIL_KEY}` || mail.from !== MAIL_FROM),
    [],
    "every mail went to the mock with the check's key and sender",
  );
});

await mock.close();
rmSync(state, { recursive: true, force: true });
if (ran === 0) {
  failures += 1;
  console.log(`FAIL no case is named like "${only}"`);
}
console.log(failures ? `check:email-reset failed (${failures})` : `check:email-reset passed: ${ran} cases, ${mock.mails.length} mails to the mock`);
process.exit(failures ? 1 : 0);
