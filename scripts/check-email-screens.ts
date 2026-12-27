import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { EMAIL_CODE_KEY } from "../src/data-kinds.ts";
import { newSalt, passwordKey } from "../src/password.ts";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { codeIn, startMockResend } from "./mock-resend.ts";

/**
 * The sign-in sheet on a server that sends mail (sign-up, sign-in, forgot, reset, add or change an email), and today's
 * sheet on one that does not: the built app in headless Chrome against real Workers, with scripts/mock-resend.ts for the
 * mail. Signs in with 600,000-round passwords, so on a shared box run it under `flock /tmp/mls-auth-checks.lock`.
 *
 * `ONLY=<name>` runs the cases whose name has it. `SHOTS=<dir>` saves each step at 390 and 1280 px, day and stage.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const only = process.env.ONLY ?? "";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

/** passwordPlayer's password. */
const PASSWORD = "violet tram 42 lantern";
const NEW_PASSWORD = "copper kite 77 harbor";
const SHEET = `document.querySelector(".account-sheet[data-step]")`;
const OFFLINE = "Can't reach the server. Check your connection and try again.";
const WRONG_CODE = "That code isn't right or has run out. Check it, or send a new one.";
const BAD_EMAIL = "That doesn't look like an email address. Check it and try again.";
const MAIL_ON_WRONG = "That email or @name and password don't match. Check both and try again.";
const MAIL_OFF_WRONG = "That @name and password don't match. Check both and try again.";
const PLACEHOLDER = "Password and login reset is coming. For now, sign in another way you set up, or create a new account.";
const CREATE = "New here? Create an account";
const NAME_LABEL = "Your name (what bandmates see)";
const USERNAME_LABEL = "Username (your public @name)";
const WIDTHS = [360, 390, 768, 1024, 1280];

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

// ---- The rules with no screen ----------------------------------------------------------------------------------------

type Rules = Pick<typeof import("../src/account-email.tsx"), "resumedCode" | "codeStepName" | "waitWords" | "mailWaitWords" | "codeWaitWords">;
/** The app's own module, bundled so node can run it. */
async function loadRules(): Promise<Rules> {
  const built = await build({
    entryPoints: [join(root, "src/account-email.tsx")],
    bundle: true,
    write: false,
    outdir: "unused",
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    logLevel: "silent",
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString("base64")}`)) as Rules;
}

await check("unit: resume rule", async () => {
  const { resumedCode, codeStepName } = await loadRules();
  const now = 1_800_000_000_000;
  const MIN = 60_000;
  const record = (change: object = {}) =>
    js({ purpose: "sign-up", email: "pat@example.com", ticket: "t", sentAt: now - MIN, userId: null, ...change });
  const opens = (stored: string | null, userId: string | null, at = now) => {
    const sent = resumedCode(stored, at, userId);
    return sent && codeStepName(sent.purpose);
  };
  assert.equal(opens(record(), null), "email-code", "a sign-up, signed out");
  assert.equal(opens(record({ purpose: "reset" }), null), "reset", "a reset, signed out");
  assert.equal(opens(record({ purpose: "attach", userId: "A" }), "A"), "email-code", "an attach, on the account that asked");
  assert.equal(opens(record(), "A"), null, "a sign-up, signed in");
  assert.equal(opens(record({ purpose: "reset" }), "A"), null, "a reset, signed in");
  assert.equal(opens(record({ purpose: "attach", userId: "A" }), "B"), null, "an attach, on another account");
  assert.equal(opens(record({ purpose: "attach", userId: "A" }), null), null, "an attach, signed out");
  assert.equal(opens(record({ purpose: "attach" }), null), null, "an attach that names no account");
  assert.equal(opens(record({ sentAt: now - 15 * MIN + 1 }), null), "email-code", "just under 15 minutes old");
  assert.equal(opens(record({ sentAt: now - 15 * MIN }), null), null, "15 minutes old");
  assert.equal(opens(record({ sentAt: now + 1 }), null), null, "sent in the future (the clock moved back)");
  for (const [what, stored] of [
    ["none", null],
    ["not JSON", "{"],
    ["null", "null"],
    ["a number", "7"],
    ["no ticket", record({ ticket: undefined })],
    ["no email", record({ email: 3 })],
    ["an unknown purpose", record({ purpose: "other" })],
  ] as const)
    assert.equal(opens(stored, null), null, `a record that is ${what}`);
});

await check("unit: wait words", async () => {
  const { waitWords, mailWaitWords, codeWaitWords } = await loadRules();
  const said = [0, 1, 1000, 1001, 40_000, 59_000, 59_001, 60_000, 60_001, 12 * 60_000].map(waitWords);
  assert.deepEqual(said, [
    "1 second",
    "1 second",
    "1 second",
    "2 seconds",
    "40 seconds",
    "59 seconds",
    "60 seconds",
    "1 minute",
    "2 minutes",
    "12 minutes",
  ]);
  assert.equal(mailWaitWords(40_000), "We may have sent a code already. You can ask again in 40 seconds.");
  assert.equal(mailWaitWords(12 * 60_000), "Too many tries. Try again in 12 minutes.");
  assert.equal(codeWaitWords(40_000), "Too many tries. Try again in 40 seconds.");
});

let lastAddress = 0;
/** A phone's own network address, so one case's mail limits stay out of the others. */
const ownAddress = () => ({ "cf-connecting-ip": `198.51.100.${(lastAddress += 1)}` });

// ---- One phone in Chrome ---------------------------------------------------------------------------------------------

/**
 * On every page: logs each /api/ call and follows `__rules`, one use each, for what no real Worker does on cue. `hold`
 * keeps a request back until `__go()`, `lose` sends it and drops the reply, `answer` replies in the Worker's place.
 */
const PAGE_NET = `(() => {
  const real = window.fetch.bind(window);
  window.__api = [];
  window.__rules = [];
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
    if (path.startsWith("/api/")) __api.push(path);
    const at = __rules.findIndex((rule) => rule.path === path);
    if (at < 0) return real(input, init);
    const [rule] = __rules.splice(at, 1);
    if (rule.kind === "answer") return new Response(JSON.stringify(rule.body), { status: rule.status, headers: { "content-type": "application/json" } });
    if (rule.kind === "hold") await new Promise((go) => (window.__go = go));
    const reply = await real(input, init);
    if (rule.kind === "lose") throw new TypeError("the reply was lost");
    return reply;
  };
})();`;
type Rule = { path: string; kind: "hold" | "lose" } | { path: string; kind: "answer"; status: number; body: object };

async function phoneTab(site: Site, origin: string) {
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_NET });
  const evaluate = site.evaluate;
  const step = () => evaluate<string | null>(`${SHEET}?.dataset.step ?? null`);
  const until = async (expression: string, what: string, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle(50)) if (await evaluate<boolean>(expression).catch(() => false)) return;
    const seen = await evaluate<string>(
      `(${SHEET}?.dataset.step ?? "no sheet") + ": " + (${SHEET}?.innerText ?? document.body.innerText.slice(0, 200))`,
    ).catch(() => "?");
    throw new Error(`timed out waiting for ${what} (saw ${seen.replaceAll("\n", " | ")})`);
  };
  const atStep = (name: string) => until(`${SHEET}?.dataset.step === ${js(name)}`, `the ${name} step`);
  const button = (text: string) => `[...(${SHEET}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)})`;
  const tap = async (text: string) => {
    await until(`(() => { const b = ${button(text)}; return !!b && !b.disabled; })()`, `a ${text} button to tap`);
    await evaluate(`${button(text)}.click()`);
  };
  const field = (label: string) => `[...(${SHEET}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === ${js(label)})?.control`;
  /** Types over what the box holds. */
  const type = async (label: string, text: string) => {
    await until(`!!${field(label)}`, `a ${label} box`);
    await evaluate(`(() => { const box = ${field(label)}; box.focus(); box.select(); })()`);
    await site.send("Input.insertText", { text });
  };
  const alert = () => evaluate<string>(`${SHEET}?.querySelector("[role=alert]")?.textContent ?? ""`);
  const says = (text: string) => until(`${SHEET}?.querySelector("[role=alert]")?.textContent === ${js(text)}`, `the words "${text}"`);
  const open = async (hash = "#/songs") => {
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Page.navigate", { url: `${origin}/${hash}` });
  };
  return {
    ...app,
    site,
    evaluate,
    step,
    until,
    atStep,
    tap,
    type,
    says,
    alert,
    open,
    has: (label: string) => evaluate<boolean>(`!!${field(label)}`),
    value: (label: string) => evaluate<string>(`${field(label)}.value`),
    disabled: (text: string) => evaluate<boolean>(`${button(text)}.disabled`),
    sheetText: () => evaluate<string>(`${SHEET}?.innerText ?? ""`),
    title: () => evaluate<string>(`${SHEET}?.querySelector("h2")?.textContent ?? ""`),
    buttons: () => evaluate<string[]>(`[...${SHEET}.querySelectorAll("button")].map((b) => b.textContent.trim())`),
    labels: () => evaluate<string[]>(`[...${SHEET}.querySelectorAll("label")].map((l) => l.textContent.trim())`),
    record: () =>
      evaluate<{ purpose: string; email: string; ticket: string; userId: string | null } | null>(
        `JSON.parse(localStorage.getItem(${js(EMAIL_CODE_KEY)}) ?? "null")`,
      ),
    calls: () => evaluate<string[]>(`window.__api`),
    rule: (rule: Rule) => evaluate(`void __rules.push(${js(rule)})`),
    release: () => evaluate(`void __go()`),
    signal: (on: boolean) =>
      site.send("Network.emulateNetworkConditions", { offline: !on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    /** Moves this page's clock on, until the next load. */
    later: (ms: number) => evaluate(`void (Date.now = ((was) => () => was() + ${ms})(Date.now))`),
    reload: async () => {
      await evaluate(`void (window.__old = true)`);
      await site.send("Page.reload");
      await until(`!window.__old && !!document.querySelector(".app")`, "the page to load again");
    },
    /** A wiped phone on the sign-in wall. */
    fresh: async () => {
      await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await site.send("Network.setExtraHTTPHeaders", { headers: ownAddress() });
      await site.send("Page.navigate", { url: "about:blank" });
      await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
      await site.send("Network.clearBrowserCookies");
      await site.send("Page.navigate", { url: `${origin}/#/songs` });
      await atStep("start");
      await until(`!!${button("Sign in with a password")}`, "Sign in with a password");
    },
    /** From the start screen to the sign-up form, filled in but not sent. */
    fillSignUp: async (name: string, email: string) => {
      await tap(CREATE);
      await type(NAME_LABEL, name);
      await tap("Sign up with email");
      await atStep("make-password");
      await type("Email", email);
      await type("Password", PASSWORD);
    },
    signIn: async (typed: string, password = PASSWORD, label = "Email or @name") => {
      await tap("Sign in with a password");
      await type(label, typed);
      await type("Password", password);
      await tap("Sign in");
    },
    /** The account screen, from the app. */
    openAccount: async () => {
      await app.library();
      await app.openMenu();
      await app.pick("Account");
      await until(`!!${SHEET} && ${SHEET}.dataset.step !== "loading"`, "the account sheet");
    },
    inApp: () => until(`!${SHEET} && !!document.querySelector(".shell-header")`, "the app with no sheet"),
  };
}

const mock = await startMockResend();
let apiBase = "";
const site = await openSite(root, "check-email-screens", () => apiBase);
// A second profile, with its own cookies and storage. It opens the first one's address.
const second = await openSite(root, "check-email-screens", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const base = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
const mail = { MAIL_API_URL: mock.url, MAIL_FROM: "Check <check@app.test>", RESEND_API_KEY: "check-only-resend-key-0123456789abcdef" };
/** The mail clock's minute on the main Worker: a second mail to an address is 4 seconds away, and a code works for a minute. */
const MINUTE_MS = 4000;
const main = await startApi({ ...base, ...mail, EMAIL_MINUTE_MS: String(MINUTE_MS) });
/** The real minute, for the words that name one. */
const slow = await startApi({ ...base, ...mail });
/** Codes that run out after a second and a half. */
const quick = await startApi({ ...base, ...mail, EMAIL_MINUTE_MS: "100" });
const noMail = await startApi(base);
apiBase = main.base;

const codeTo = async (email: string, count = 1) => codeIn(await mock.mailTo(email, count));
/** The next code up, so never the right one. */
const wrong = (right: string) => String((Number(right) + 1) % 10 ** right.length).padStart(right.length, "0");
const mailsTo = (email: string) => mock.mails.filter((sent) => sent.to.includes(email)).length;
const player = (name: string, handle: string, at = main.base) => passwordPlayer(at, origin, name, handle);
/** An account with an email, made straight through the API. */
async function emailPlayer(name: string, handle: string, email: string, at = main.base) {
  const phone = new Phone(at);
  const salt = newSalt();
  const asked = await phone.call(
    "/api/auth/email/sign-up",
    { name, handle, email, salt, key: await passwordKey(PASSWORD, salt) },
    { origin, ...ownAddress() },
  );
  assert.equal(asked.status, 200, `${name} asks to sign up (${js(asked.body)})`);
  const made = await phone.call("/api/auth/email/confirm", { ticket: asked.body.ticket, code: await codeTo(email) }, { origin });
  assert.equal(made.status, 200, `${name} signs up (${js(made.body)})`);
  return phone;
}

try {
  const phone = await phoneTab(site, origin);
  const { tap, type, atStep, says, until } = phone;
  /** The phone has the reply to Send again, which empties the code box. The mail can land first. */
  const counting = () =>
    until(
      `/^Send again in/.test([...${SHEET}.querySelectorAll("button")].find((b) => b.textContent.startsWith("Send again")).textContent)`,
      "a new countdown",
    );

  await check("sign-up-walk", async () => {
    const email = "pat@example.com";
    await phone.fresh();
    await tap(CREATE);
    await atStep("create");
    assert.ok(
      (await phone.buttons()).includes("Sign up with email") && !(await phone.buttons()).includes("Make a password"),
      "the password button reads Sign up with email",
    );
    await type(NAME_LABEL, "Pat Bass");
    await tap("Sign up with email");
    await atStep("make-password");
    assert.equal(await phone.title(), "Sign up with email");
    assert.deepEqual(await phone.labels(), ["Email", USERNAME_LABEL, "Password"]);
    assert.equal(await phone.value(USERNAME_LABEL), "patbass", "the username is filled in from the name");
    assert.equal(await phone.disabled("Make account"), true, "Make account waits for the fields");
    await type("Email", " Pat@Example.com ");
    await type("Password", "1234567890");
    await tap("Make account");
    await until(`/common passwords/.test(${SHEET}?.querySelector("[role=alert]")?.textContent)`, "a common password refused on the phone");
    assert.equal(mailsTo(email), 0, "and no mail is asked for");
    await type("Password", PASSWORD);
    await tap("Make account");
    await atStep("email-code");
    assert.equal(await phone.title(), "Check your email");
    assert.ok((await phone.sheetText()).includes(`We sent a 6-digit code to ${email}. It works for 15 minutes.`), await phone.sheetText());
    const code = await codeTo(email);
    assert.match(code, /^\d{6}$/);
    assert.equal(await phone.disabled("Confirm"), true, "Confirm waits for the code");
    await type("Code", code.slice(0, 5));
    assert.equal(await phone.disabled("Confirm"), true, "and for all of it");
    const box = await phone.evaluate<string[]>(
      `(() => { const box = [...${SHEET}.querySelectorAll("input")][0]; return [box.inputMode, box.autocomplete]; })()`,
    );
    assert.deepEqual(box, ["numeric", "one-time-code"], "the code box");
    await type("Code", ` ${code.slice(0, 3)} ${code.slice(3)} `);
    await tap("Confirm");
    await atStep("account");
    const text = await phone.sheetText();
    assert.ok(text.includes("@patbass") && text.includes(email) && text.includes("Change email"), `the account screen shows the address (${text})`);
    await phone.reload();
    await phone.library();
    await phone.inApp();
    await phone.openAccount();
    assert.ok((await phone.sheetText()).includes(email), "after a reload the phone is still signed in");
  });

  await check("sign-in-walk", async () => {
    const email = "sam@example.com";
    await emailPlayer("Sam Keys", "samkeys", email);
    for (const typed of [email, " SAM@Example.com", "samkeys", "@SamKeys"]) {
      await phone.fresh();
      await phone.signIn(typed);
      await phone.inApp();
      await phone.openAccount();
      assert.ok((await phone.sheetText()).includes("@samkeys"), `${typed} signs in`);
    }
    await phone.fresh();
    for (const typed of [email, "samkeys"]) {
      await phone.signIn(typed, "not the password 1");
      await says(MAIL_ON_WRONG);
      await tap("Back");
      await atStep("start");
    }
    // An email left in the sign-in box is no @name to offer at sign-up.
    await tap(CREATE);
    await type(NAME_LABEL, "Sam Keys");
    await tap("Sign in with a password").catch(() => {});
    await tap("I already have an account");
    await phone.signIn(email, "not the password 1");
    await says(MAIL_ON_WRONG);
    await tap("Back");
    await tap(CREATE);
    await tap("Sign up with email");
    await atStep("make-password");
    assert.equal(await phone.value(USERNAME_LABEL), "samkeys", "the username is made from the name, not the typed email");
  });

  await check("forgot-walk", async () => {
    const email = "finn@example.com";
    await emailPlayer("Finn Drums", "finndrums", email);
    const other = await phoneTab(second, origin);
    await other.fresh();
    await other.signIn("finndrums");
    await other.inApp();

    await phone.fresh();
    await tap("Sign in with a password");
    await type("Email or @name", email);
    await tap("Forgot your login?");
    await atStep("forgot");
    assert.equal(await phone.value("Email"), email, "the address in the sign-in box is filled in");
    const words = await phone.sheetText();
    for (const line of [
      "Type the email on your account. If it has one, we send a code to set a new password.",
      "Signed up with Google or Face ID? Sign in that way. An account with no email has no reset.",
    ])
      assert.ok(words.includes(line), `the forgot screen says "${line}"`);
    await settle(MINUTE_MS + 100);
    await tap("Send code");
    await atStep("reset");
    assert.equal(await phone.title(), "Set a new password");
    assert.ok((await phone.sheetText()).includes(`If ${email} is on an account, we sent an 8-digit code.`));
    const code = await codeTo(email, 2);
    assert.match(code, /^\d{8}$/);
    await type("Code", `${code.slice(0, 4)} ${code.slice(4)}`);
    assert.equal(await phone.disabled("Save password"), true, "Save password waits for the new password");
    await type("New password", NEW_PASSWORD);
    await tap("Save password");
    await phone.inApp();
    assert.equal(await phone.record(), null, "the record is gone");
    await phone.openAccount();
    assert.ok((await phone.sheetText()).includes("@finndrums"), "the reset signs this phone in");

    await other.reload();
    await other.atStep("start");
    assert.ok((await other.buttons()).includes("Sign out") && !(await other.buttons()).includes("✕"), "the other phone sees the session-ended sheet");
    await other.signIn(email, PASSWORD);
    await other.says(MAIL_ON_WRONG);
    await other.type("Password", NEW_PASSWORD);
    await other.tap("Sign in");
    await other.inApp();

    // An address on no account walks the same way and gets no mail.
    await phone.fresh();
    await tap("Forgot your login?");
    await type("Email", "nobody@example.com");
    await tap("Send code");
    await atStep("reset");
    await settle(300);
    assert.equal(mailsTo("nobody@example.com"), 0, "an unknown address is sent nothing");
  });

  await check("add-email-walk", async () => {
    await player("Ada Horn", "adahorn");
    await phone.fresh();
    await phone.signIn("adahorn");
    await phone.inApp();
    await phone.openAccount();
    assert.ok((await phone.sheetText()).includes("Add one so you can reset your password."), "an account with no address is offered one");
    await tap("+ Add an email");
    await atStep("add-email");
    assert.equal(await phone.title(), "Add an email");
    assert.ok((await phone.sheetText()).includes("@adahorn"));
    assert.deepEqual(await phone.labels(), ["Current password", "Email"]);
    const add = async (email: string, count = 1) => {
      await type("Current password", PASSWORD);
      await type("Email", email);
      await tap("Send code");
      await atStep("email-code");
      await type("Code", await codeTo(email, count));
      await tap("Confirm");
      await atStep("account");
    };
    await add("ada@example.com");
    assert.ok((await phone.sheetText()).includes("ada@example.com"), "the account screen shows the address");
    await tap("Change email");
    await atStep("add-email");
    assert.equal(await phone.title(), "Change email");
    assert.equal(await phone.value("Email"), "", "the box starts empty");
    await add("ada.new@example.com");
    const text = await phone.sheetText();
    assert.ok(text.includes("ada.new@example.com") && !text.includes("ada@example.com"), `the new address replaces the old one (${text})`);
    assert.equal(await phone.record(), null, "and no record is left");
  });

  await check("resume", async () => {
    const email = "rae@example.com";
    await phone.fresh();
    await phone.fillSignUp("Rae Reload", email);
    await tap("Make account");
    await atStep("email-code");
    const kept = await phone.evaluate<string>(`localStorage.getItem(${js(EMAIL_CODE_KEY)})`);
    assert.deepEqual(
      Object.keys(JSON.parse(kept)).sort(),
      ["email", "purpose", "sentAt", "ticket", "userId"],
      "the record holds what the plan lists",
    );
    const code = await codeTo(email);
    const stored = await phone.evaluate<string>(`JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })`);
    assert.ok(!stored.includes(code) && !stored.includes(PASSWORD), "no code and no password is kept on the phone");
    await phone.reload();
    await atStep("email-code");
    assert.ok((await phone.sheetText()).includes(email), "a reload comes back to the code step with its address");
    await type("Code", code);
    await tap("Confirm");
    await atStep("account");
    assert.equal(await phone.record(), null, "after success the record is gone");
    await tap("Sign out");
    await atStep("start");
    assert.equal(await phone.record(), null, "after Sign out no record is left");
    await tap(CREATE);
    assert.equal(await phone.value(NAME_LABEL), "");
    await type(NAME_LABEL, "Next Person");
    await tap("Sign up with email");
    await atStep("make-password");
    assert.equal(await phone.value("Email"), "", "and the email box is empty for the next person");

    // The password is gone after a reload, so Send again asks for the form again.
    await phone.fresh();
    await phone.fillSignUp("Ray Again", "ray@example.com");
    await tap("Make account");
    await atStep("email-code");
    await phone.reload();
    await atStep("email-code");
    await phone.later(61_000);
    await tap("Send again");
    await atStep("create");
    await type(NAME_LABEL, "Ray Again");
    await tap("Sign up with email");
    await atStep("make-password");
    assert.equal(await phone.value("Email"), "ray@example.com", "the form keeps the address");
    assert.equal(await phone.record(), null, "and the old code is given up");

    // A reset resumes too. Then its owner signs out of the session-ended sheet with the code still out.
    const zed = "zed@example.com";
    const zedPhone = await emailPlayer("Zed Ends", "zedends", zed);
    await phone.fresh();
    await phone.signIn("zedends");
    await phone.inApp();
    await zedPhone.call("/api/auth/sign-out-everywhere", {}, { origin });
    await phone.reload();
    await atStep("start");
    await tap("Forgot your login?");
    await type("Email", zed);
    await settle(MINUTE_MS + 100);
    await tap("Send code");
    await atStep("reset");
    await phone.reload();
    await atStep("reset");
    assert.equal((await phone.record())?.email, zed);
    await tap("Sign out");
    await atStep("start");
    assert.equal(await phone.record(), null, "Sign out with a code still out leaves no record");
    await tap("Forgot your login?");
    assert.equal(await phone.value("Email"), "", "nor the address in the box");
    await phone.reload();
    await atStep("start");

    // An attach code comes back for the account that asked, and for no other.
    await player("Amy Asks", "amyasks");
    await player("Bob Next", "bobnext");
    const ask = async (handle: string, address: string) => {
      await phone.fresh();
      await phone.signIn(handle);
      await phone.inApp();
      await phone.openAccount();
      await tap("+ Add an email");
      await type("Current password", PASSWORD);
      await type("Email", address);
      await tap("Send code");
      await atStep("email-code");
    };
    await ask("amyasks", "amy@example.com");
    await phone.reload();
    await phone.openAccount();
    await atStep("email-code");
    const record = await phone.evaluate<string>(`localStorage.getItem(${js(EMAIL_CODE_KEY)})`);
    await type("Code", await codeTo("amy@example.com"));
    await tap("Confirm");
    await atStep("account");
    assert.ok((await phone.sheetText()).includes("amy@example.com"), "the resumed code adds the address");
    await phone.fresh();
    await phone.signIn("bobnext");
    await phone.inApp();
    await phone.evaluate(`localStorage.setItem(${js(EMAIL_CODE_KEY)}, ${js(record)})`);
    await phone.reload();
    await phone.openAccount();
    await until(`${SHEET}.innerText.includes("+ Add an email")`, "Bob's account screen");
    await settle(300);
    assert.equal(await phone.step(), "account", "another account opens on its own screen");
    assert.ok(!(await phone.sheetText()).includes("amy@"), "with nothing of Amy's");
    assert.equal(await phone.record(), null, "and her record goes");
  });

  await check("resume: a sign-out in another tab takes the address along", async () => {
    await player("Oz Other", "ozother");
    /** What this tab hears when another one signs out (src/storage.ts). That tab has cleared the phone already. */
    const signedOutElsewhere = () =>
      phone.evaluate(`(() => {
        const oldValue = localStorage.getItem("leadSheetsSignedIn");
        localStorage.removeItem("leadSheetsSignedIn");
        localStorage.removeItem(${js(EMAIL_CODE_KEY)});
        window.dispatchEvent(new StorageEvent("storage", { key: "leadSheetsSignedIn", oldValue, newValue: null, storageArea: localStorage }));
      })()`);
    for (const from of ["add-email", "email-code"]) {
      await phone.fresh();
      await phone.signIn("ozother");
      await phone.inApp();
      await phone.openAccount();
      await tap("+ Add an email");
      await type("Current password", PASSWORD);
      await type("Email", "oz@example.com");
      if (from === "email-code") await tap("Send code");
      await atStep(from);
      await signedOutElsewhere();
      await atStep("start");
      assert.ok(!(await phone.sheetText()).includes("oz@"), `from ${from}: no address on the sheet`);
      await tap(CREATE);
      await type(NAME_LABEL, "Next Person");
      await tap("Sign up with email");
      await atStep("make-password");
      assert.equal(await phone.value("Email"), "", `from ${from}: the next person's email box is empty`);
    }
  });

  await check("states: sending, no signal, bad address", async () => {
    await phone.fresh();
    await phone.fillSignUp("Una Slow", "not an address");
    const before = (await phone.calls()).length;
    await tap("Make account");
    await says(BAD_EMAIL);
    assert.equal((await phone.calls()).length, before, "a bad address is caught before anything is sent");
    await type("Email", "una@example.com");
    await phone.signal(false);
    await tap("Make account");
    await says(OFFLINE);
    assert.deepEqual(
      [await phone.value("Email"), await phone.value("Password")],
      ["una@example.com", PASSWORD],
      "with no signal the typed fields stay",
    );
    await phone.signal(true);
    await phone.rule({ path: "/api/auth/email/sign-up", kind: "hold" });
    await tap("Make account");
    await until(`typeof window.__go === "function"`, "the request to be on its way");
    assert.equal(await phone.disabled("Make account"), true, "the button is off while the request runs");
    await phone.release();
    await atStep("email-code");
    await type("Code", await codeTo("una@example.com"));
    await phone.signal(false);
    await tap("Confirm");
    await says(OFFLINE);
    await phone.signal(true);
    await phone.rule({ path: "/api/auth/email/confirm", kind: "hold" });
    await phone.evaluate(`void (window.__go = undefined)`);
    await tap("Confirm");
    await until(`typeof window.__go === "function"`, "the code to be on its way");
    assert.equal(await phone.disabled("Confirm"), true, "Confirm is off while the request runs");
    await phone.release();
    await atStep("account");

    // The two other forms, and the reset's own button.
    await tap("Change email");
    await type("Current password", PASSWORD);
    await type("Email", "nope@");
    await tap("Send code");
    await says(BAD_EMAIL);
    await type("Email", "una.two@example.com");
    await phone.signal(false);
    await tap("Send code");
    await says(OFFLINE);
    assert.deepEqual([await phone.value("Email"), await phone.value("Current password")], ["una.two@example.com", PASSWORD]);
    await phone.signal(true);
    await phone.fresh();
    await tap("Forgot your login?");
    await type("Email", "nope@@example.com");
    await tap("Send code");
    await says(BAD_EMAIL);
    await type("Email", "una@example.com");
    await phone.signal(false);
    await tap("Send code");
    await says(OFFLINE);
    assert.equal(await phone.value("Email"), "una@example.com");
    await phone.signal(true);
    await settle(MINUTE_MS + 100);
    await tap("Send code");
    await atStep("reset");
    await type("Code", "12345678");
    await type("New password", NEW_PASSWORD);
    await phone.signal(false);
    await tap("Save password");
    await says(OFFLINE);
    assert.deepEqual([await phone.value("Code"), await phone.value("New password")], ["12345678", NEW_PASSWORD]);
    await phone.signal(true);
  });

  await check("states: a player who leaves while the mail is asked for stays where they went", async () => {
    await phone.fresh();
    await phone.fillSignUp("Lia Left", "lia@example.com");
    await phone.rule({ path: "/api/auth/email/sign-up", kind: "hold" });
    await tap("Make account");
    await until(`typeof window.__go === "function"`, "the request to be on its way");
    await tap("Back");
    await atStep("create");
    await phone.release();
    await mock.mailTo("lia@example.com");
    await settle(500);
    assert.deepEqual([await phone.step(), await phone.record()], ["create", null]);
  });

  await check("states: the reply was lost but the mail went, and the server judges the cooldown", async () => {
    apiBase = slow.base;
    try {
      const email = "lost@example.com";
      await phone.fresh();
      await phone.fillSignUp("Lou Lost", email);
      await phone.rule({ path: "/api/auth/email/sign-up", kind: "lose" });
      await tap("Make account");
      await says(OFFLINE);
      await mock.mailTo(email);
      await tap("Make account");
      await until(
        `/^We may have sent a code already\\. You can ask again in \\d+ seconds\\.$/.test(${SHEET}?.querySelector("[role=alert]")?.textContent)`,
        "the words for a lost reply",
      );
      assert.equal(mailsTo(email), 1, "no second mail");

      await phone.fresh();
      await phone.fillSignUp("Jo Judge", "judge@example.com");
      await tap("Make account");
      await atStep("email-code");
      await phone.later(61_000);
      await tap("Send again");
      await until(
        `/^We may have sent a code already\\. You can ask again in \\d+ seconds\\.$/.test(${SHEET}?.querySelector("[role=alert]")?.textContent)`,
        "the server's wait",
      );
      const label = (await phone.buttons()).find((text) => text.startsWith("Send again"));
      assert.match(label ?? "", /^Send again in \d+ seconds?$/, "the button counts the server's wait down");
      assert.equal(mailsTo("judge@example.com"), 1);
    } finally {
      apiBase = main.base;
    }
  });

  await check("states: cooldown, wrong, used and run-out codes", async () => {
    const email = "cody@example.com";
    await phone.fresh();
    await phone.fillSignUp("Cody Codes", email);
    await tap("Make account");
    await atStep("email-code");
    const waiting = async () => {
      const label = (await phone.buttons()).find((text) => text.startsWith("Send again")) ?? "";
      assert.equal(await phone.disabled(label), true, "Send again is off");
      return Number(/^Send again in (\d+) seconds?$/.exec(label)?.[1] ?? (label === "Send again in 1 minute" ? 60 : assert.fail(label)));
    };
    const first = await waiting();
    await settle(2200);
    const later = await waiting();
    assert.ok(first <= 60 && later < first && later >= first - 4, `it counts down (${first}, then ${later})`);
    const old = await codeTo(email);
    await type("Code", wrong(old));
    await tap("Confirm");
    await says(WRONG_CODE);
    assert.equal(await phone.step(), "email-code");
    await settle(MINUTE_MS);
    await phone.later(61_000);
    await tap("Send again");
    const fresh = await codeTo(email, 2);
    await counting();
    assert.equal(await phone.value("Code"), "", "a new mail empties the code box");
    if (old !== fresh) {
      await type("Code", old);
      await tap("Confirm");
      await says(WRONG_CODE);
    }
    // Used up elsewhere first: the same words, and nothing about the account.
    const ticket = (await phone.record())!.ticket;
    assert.equal((await new Phone(main.base).call("/api/auth/email/confirm", { ticket, code: fresh }, { origin })).status, 200);
    await type("Code", fresh);
    await tap("Confirm");
    await says(WRONG_CODE);

    apiBase = quick.base;
    try {
      await phone.fresh();
      await phone.fillSignUp("Rex Late", "rex@example.com");
      await tap("Make account");
      await atStep("email-code");
      const code = await codeTo("rex@example.com");
      await settle(1700);
      await type("Code", code);
      await tap("Confirm");
      await says(WRONG_CODE);
    } finally {
      apiBase = main.base;
    }
  });

  await check("states: over a limit, wrong current password, a stale Google or passkey session", async () => {
    const email = "limit@example.com";
    const asker = new Phone(main.base);
    const from = { origin, ...ownAddress() };
    for (let n = 0; n < 5; n += 1) {
      if (n) await settle(MINUTE_MS + 50);
      assert.equal((await asker.call("/api/auth/email/forgot", { email }, from)).status, 200, `request ${n + 1}`);
    }
    await settle(MINUTE_MS + 50);
    await phone.fresh();
    await tap("Forgot your login?");
    await type("Email", email);
    await tap("Send code");
    await until(
      `/^Too many tries\\. Try again in \\d minutes\\.$/.test(${SHEET}?.querySelector("[role=alert]")?.textContent)`,
      "the words for a full hour",
    );
    assert.equal(await phone.step(), "forgot");

    await type("Email", "limit.two@example.com");
    await tap("Send code");
    await atStep("reset");
    await type("Code", "12345678");
    await type("New password", NEW_PASSWORD);
    await phone.rule({ path: "/api/auth/email/reset", kind: "answer", status: 429, body: { error: "wait", waitMs: 12 * 60_000 } });
    await tap("Save password");
    await says("Too many tries. Try again in 12 minutes.");
    await tap("Save password");
    await says(WRONG_CODE);

    await player("Cy Current", "cycurrent");
    await phone.fresh();
    await phone.signIn("cycurrent");
    await phone.inApp();
    await phone.openAccount();
    await tap("+ Add an email");
    await type("Current password", "not the password 1");
    await type("Email", "cy@example.com");
    await tap("Send code");
    await says("That current password isn't right. Try again.");
    assert.equal(mailsTo("cy@example.com"), 0);

    // An account with only a passkey: no password box, and an old sign-in is told to sign in again.
    await phone.fresh();
    await phone.signUp("Kay Passkey");
    await phone.openAccount();
    await tap("+ Add an email");
    assert.deepEqual(await phone.labels(), ["Email"]);
    await type("Email", "kay@example.com");
    await phone.rule({ path: "/api/me/email", kind: "answer", status: 403, body: { error: "reauth-needed" } });
    await tap("Send code");
    await says("For your safety, sign out, sign back in, then try again.");
    await tap("Send code");
    await atStep("email-code");
    // Signed out on the server meanwhile: back to Sign in, with the record gone.
    await phone.rule({ path: "/api/me/email/confirm", kind: "answer", status: 401, body: { error: "signed-out" } });
    await type("Code", await codeTo("kay@example.com"));
    await tap("Confirm");
    await atStep("start");
    assert.equal(await phone.record(), null);
  });

  await check("mail-off", async () => {
    apiBase = noMail.base;
    try {
      await player("Mo Off", "mooff", noMail.base);
      await phone.fresh();
      // A record left from when this server sent mail opens nothing.
      await phone.evaluate(
        `localStorage.setItem(${js(EMAIL_CODE_KEY)}, ${js(js({ purpose: "reset", email: "mo@example.com", ticket: "t", sentAt: 0, userId: null }))}.replace('"sentAt":0', '"sentAt":' + Date.now()))`,
      );
      await phone.reload();
      await until(`${SHEET}?.innerText.includes("Sign in with a password")`, "the start screen");
      const privacy = "Privacy: what we keep and why";
      const words = async () =>
        (await phone.sheetText())
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
      const start = ["Sign in", "Sign in with Face ID or fingerprint", "Sign in with a password", CREATE, "Forgot your login?", privacy];
      const same = async (step: string, lines: string[]) => {
        await atStep(step);
        await settle(200);
        assert.deepEqual(await words(), lines, `the ${step} screen, word for word`);
        assert.equal(await phone.evaluate<number>(`${SHEET}.querySelectorAll("input[type=email]").length`), 0, `no Email box on ${step}`);
      };
      await same("start", start);
      const before = (await phone.calls()).length;
      for (const from of ["start", "password"]) {
        if (from === "password") await tap("Sign in with a password");
        await tap("Forgot your login?");
        await same("forgot", ["Forgot your login?", PLACEHOLDER, "Back", privacy]);
        await tap("Back");
        await atStep(from);
      }
      assert.equal((await phone.calls()).length, before, "the placeholder makes no network call");
      await same("password", ["Sign in with a password", "Your @name", "Password", "Sign in", "Forgot your login?", "Back", privacy]);
      await type("Your @name", "mooff");
      await type("Password", "not the password 1");
      await tap("Sign in");
      await says(MAIL_OFF_WRONG);
      await tap("Back");
      await tap(CREATE);
      await same("create", [
        "Create an account",
        NAME_LABEL,
        "Sign in with Face ID or fingerprint",
        "Make a password",
        "I already have an account",
        privacy,
      ]);
      await type(NAME_LABEL, "Mo Off");
      await tap("Make a password");
      await same("make-password", [
        "Make a password",
        USERNAME_LABEL,
        "Password",
        "At least 10 characters. Common passwords are turned down.",
        "Make account",
        "Back",
        privacy,
      ]);
      await tap("Back");
      await tap("I already have an account");
      await phone.signIn("mooff", PASSWORD, "Your @name");
      await phone.inApp();
      await phone.openAccount();
      await atStep("account");
      await settle(500);
      const account = (await words()).filter((line) => !/^(Added |Back(ed|ing) up)/.test(line));
      assert.deepEqual(
        account,
        [
          "Mo Off",
          "✕",
          "@mooff",
          "Ways to sign in",
          "Password",
          "Remove",
          "+ Add another phone",
          "Change password",
          "Sign out",
          "Sign out everywhere",
          "Delete account",
          privacy,
        ],
        "the account screen, word for word",
      );
      const api = await phone.calls();
      assert.ok(!api.some((path) => path.includes("email")), "and no email route is called");
    } finally {
      apiBase = main.base;
    }
  });

  await check("bundle: the email screens are their own script, which only a server that sends mail has the phone fetch", async () => {
    // check:song-import owns the cap on the main script. Read from there, so a new pin there is the pin here.
    const pinned = /const MAIN_BASELINE_KB = ([\d.]+);/.exec(readFileSync(join(root, "scripts/check-song-import.ts"), "utf8"));
    assert.ok(pinned, "check:song-import still names the main script's size at its branch point");
    const cap = Number(pinned[1]) + 15;
    const page = await (await fetch(`${site.origin}/`)).text();
    const entry = /src="[^"]*?(assets\/index-[^"]+\.js)"/.exec(page);
    assert.ok(entry, "the page names its main script");
    const script = Buffer.from(await (await fetch(`${site.origin}/${entry[1]}`)).arrayBuffer());
    const kb = gzipSync(script).length / 1000;
    console.log(`     main script ${kb.toFixed(2)} KB gzipped, cap ${cap.toFixed(2)} KB`);
    assert.ok(kb <= cap, `the main script is ${kb.toFixed(2)} KB, within ${cap.toFixed(2)} KB`);
    const fetched = () => phone.evaluate<boolean>(`performance.getEntriesByType("resource").some((entry) => entry.name.includes("/account-email-"))`);
    apiBase = noMail.base;
    try {
      await phone.fresh();
      await settle(500);
      assert.equal(await fetched(), false, "with mail off the phone never asks for the email screens");
    } finally {
      apiBase = main.base;
    }
    await phone.fresh();
    assert.equal(await fetched(), true, "with mail on it does");
    assert.ok(!script.includes("Use a different email"), "the main script holds no email screen");
  });

  await check("states: the email screens' script cannot load", async () => {
    const blocked = (urls: string[]) => site.send("Network.setBlockedURLs", { urls });
    // The service worker would answer from its copy, which is the good case.
    await site.send("Network.setBypassServiceWorker", { bypass: true });
    await blocked(["*/account-email-*"]);
    try {
      await site.send("Network.setExtraHTTPHeaders", { headers: ownAddress() });
      await site.send("Page.navigate", { url: "about:blank" });
      await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
      await site.send("Network.clearBrowserCookies");
      await site.send("Page.navigate", { url: `${origin}/#/songs` });
      await atStep("start");
      await says(OFFLINE);
      assert.ok((await phone.buttons()).includes("Try again"), "the wall offers Try again");
      await tap("Try again");
      await settle(500);
      await says(OFFLINE);
      // When the site publishes another version, this page's files are gone for good, so it reloads onto that one.
      await phone.rule({ path: "/build.json", kind: "answer", status: 200, body: { id: "another-build" } });
      await phone.evaluate(`void (window.__old = true)`);
      await tap("Try again");
      await until(`!window.__old && !!document.querySelector(".app")`, "the page to reload onto the published version");
      await atStep("start");
      await says(OFFLINE);
      await blocked([]);
      await tap("Try again");
      await tap(CREATE);
      await type(NAME_LABEL, "Lou Later");
      await tap("Sign up with email");
      await atStep("make-password");
      assert.deepEqual(await phone.labels(), ["Email", USERNAME_LABEL, "Password"], "the email sign-up opens once the script loads");
      assert.equal(await phone.alert(), "", "and the error is gone");
    } finally {
      await blocked([]);
      await site.send("Network.setBypassServiceWorker", { bypass: false });
    }
  });

  await check("not-trapped", async () => {
    const backToStart = async (taps: [string, string][]) => {
      for (const [button, to] of taps) {
        await tap(button);
        await atStep(to);
      }
      assert.equal(await phone.record(), null, "nothing waits after going back");
      assert.ok(!(await phone.buttons()).includes("✕"), "this is the wall");
    };
    const signUpBack: [string, string][] = [
      ["Back", "create"],
      ["I already have an account", "start"],
    ];
    await phone.fresh();
    await phone.fillSignUp("Wes Wall", "wes@example.com");
    await backToStart(signUpBack);
    await phone.fillSignUp("Wes Wall", "wes@example.com");
    await tap("Make account");
    await atStep("email-code");
    await tap("Use a different email");
    await atStep("make-password");
    assert.deepEqual(
      [await phone.value("Email"), await phone.value(USERNAME_LABEL)],
      ["wes@example.com", "weswall"],
      "the form is as it was, but for the password",
    );
    await backToStart(signUpBack);
    const forgot = async () => {
      await tap("Forgot your login?");
      await type("Email", "wes.forgot@example.com");
      await tap("Send code");
      await atStep("reset");
    };
    await tap("Forgot your login?");
    await backToStart([["Back", "start"]]);
    await forgot();
    await backToStart([
      ["Back", "forgot"],
      ["Back", "start"],
    ]);
    await tap("Sign in with a password");
    await tap("Forgot your login?");
    await atStep("forgot");
    await backToStart([
      ["Back", "password"],
      ["Back", "start"],
    ]);

    // The same after a reload.
    await phone.fillSignUp("Wes Wall", "wes.two@example.com");
    await tap("Make account");
    await atStep("email-code");
    await phone.reload();
    await atStep("email-code");
    await backToStart([
      ["Use a different email", "create"],
      ["I already have an account", "start"],
    ]);
    await settle(MINUTE_MS);
    await forgot();
    await phone.reload();
    await atStep("reset");
    await backToStart([
      ["Back", "forgot"],
      ["Back", "start"],
    ]);

    // Signed in, both add-an-email screens lead back to the account screen, which closes.
    await player("Wyn In", "wynin");
    await phone.signIn("wynin");
    await phone.inApp();
    await phone.openAccount();
    await tap("+ Add an email");
    await tap("Back");
    await atStep("account");
    await tap("+ Add an email");
    await type("Current password", PASSWORD);
    await type("Email", "wyn@example.com");
    await tap("Send code");
    await atStep("email-code");
    await tap("Use a different email");
    await atStep("add-email");
    await tap("Back");
    await atStep("account");
    await tap("✕");
    await until(`!${SHEET}`, "the sheet to close");

    // A band invite waits through the sign-up, a reload and the code.
    const admin = await player("Terry Bass", "terrybass");
    const made = await admin.call("/api/bands/create", { name: "The Low Tides" });
    const bandId = made.body.bandId as string;
    const invite = await admin.call("/api/codes", { kind: "band", bandId });
    assert.equal(invite.status, 200, js(invite.body));
    await phone.fresh();
    await phone.site.send("Page.navigate", { url: invite.body.link });
    await until(`${SHEET}?.innerText.includes("Sign in to join the band.")`, "the invite line on the wall");
    await phone.fillSignUp("Ivy Invited", "ivy@example.com");
    await tap("Make account");
    await atStep("email-code");
    await phone.reload();
    await atStep("email-code");
    assert.ok((await phone.sheetText()).includes("Sign in to join the band."), "the invite still waits");
    await type("Code", await codeTo("ivy@example.com"));
    await tap("Confirm");
    await until(`document.querySelector(".band-page .bands-notice")?.textContent === "You joined The Low Tides."`, "the band page");
    const band = await admin.call("/api/bands/open", { bandId });
    assert.ok(
      (band.body.members as { name: string }[]).some((member) => member.name === "Ivy Invited"),
      "Ivy is in the band on the server",
    );
    assert.equal(await phone.evaluate<string | null>(`localStorage.getItem("leadSheetsPendingInvite")`), null, "and no invite is left waiting");
  });

  await check("fits", async () => {
    const long = `${"long.address.that.has.to.wrap.inside.the.sheet.x"}@example.com`;
    assert.equal(long.length, 60);
    const drawn = () => phone.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    const problems: string[] = [];
    const seen = new Set<string>();
    let measured = 0;
    /** The step on screen at every width and look. With `error`, the error line must be there too. */
    const measure = async (name: string, error = false) => {
      seen.add(name);
      const colors: Record<string, string[]> = {};
      for (const look of ["day", "stage"]) {
        for (const width of WIDTHS) {
          await site.send("Emulation.setDeviceMetricsOverride", {
            width,
            height: width >= 1024 ? 800 : 844,
            deviceScaleFactor: 2,
            mobile: width < 1024,
          });
          await phone.evaluate(`document.documentElement.dataset.theme = ${js(look)}`);
          await drawn();
          const found = await phone.evaluate<{ problems: string[]; colors: string[] }>(`(() => {
            const sheet = ${SHEET};
            const problems = [];
            const name = (el) => el.tagName + " " + (el.textContent.trim() || el.id).slice(0, 40);
            if (document.documentElement.scrollWidth > innerWidth) problems.push("the page scrolls sideways");
            const box = sheet.getBoundingClientRect();
            if (box.left < 0 || box.right > innerWidth) problems.push("the sheet is past the edge");
            for (const el of sheet.querySelectorAll("*")) {
              const at = el.getBoundingClientRect();
              if (at.width && (at.left < box.left - 0.5 || at.right > box.right + 0.5)) problems.push(name(el) + " spills out");
              const style = getComputedStyle(el);
              if (style.backgroundImage !== "none" || style.backdropFilter !== "none" || style.boxShadow !== "none") problems.push(name(el) + " has a gradient, glass or glow");
            }
            for (const el of sheet.querySelectorAll("button, input, a")) if (el.getBoundingClientRect().height < 44) problems.push(name(el) + " is under 44 px");
            for (const el of sheet.querySelectorAll("input")) if (!el.labels.length) problems.push("a box has no label");
            const alerts = sheet.querySelectorAll("[role=alert]");
            if (alerts.length !== ${error ? 1 : 0}) problems.push(alerts.length + " error lines");
            for (const el of sheet.querySelectorAll("h2, label, [role=alert]")) {
              el.scrollIntoView({ block: "nearest" });
              const at = el.getBoundingClientRect();
              const style = getComputedStyle(el);
              if (!at.width || !at.height || at.top < -0.5 || at.bottom > innerHeight + 0.5 || style.visibility !== "visible" || style.opacity !== "1") problems.push(name(el) + " cannot be seen");
            }
            sheet.scrollIntoView({ block: "end" });
            const own = getComputedStyle(sheet);
            return { problems, colors: [own.color, own.backgroundColor] };
          })()`);
          problems.push(...found.problems.map((problem) => `${name}${error ? " with an error" : ""} at ${width} px, ${look}: ${problem}`));
          colors[look] = found.colors;
          measured += 1;
          if (SHOTS && !error && (width === 390 || width === 1280)) {
            const { data } = await site.send("Page.captureScreenshot", { format: "png" });
            writeFileSync(join(SHOTS, `${name}-${width}-${look}.png`), Buffer.from(data, "base64"));
          }
        }
      }
      if (colors.day[0] === colors.stage[0] || colors.day[1] === colors.stage[1])
        problems.push(`${name}: day and stage have the same colors (${js(colors)})`);
    };
    const offline = async (button: string) => {
      await phone.signal(false);
      await tap(button);
      await says(OFFLINE);
      await phone.signal(true);
    };
    const wraps = async () => {
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await drawn();
      const line = await phone.evaluate<{ text: string; height: number }>(
        `(() => { const el = ${SHEET}.querySelector(".account-address"); return { text: el.textContent, height: el.getBoundingClientRect().height }; })()`,
      );
      assert.ok(line.text.includes(long) && line.height > 30, `the long address wraps (${js(line)})`);
    };

    await phone.fresh();
    await measure("start");
    await offline("Sign in with Face ID or fingerprint");
    await measure("start", true);
    await tap("Sign in with a password");
    await atStep("password");
    await measure("password");
    await type("Email or @name", long);
    await type("Password", PASSWORD);
    await offline("Sign in");
    await measure("password", true);
    await tap("Forgot your login?");
    await atStep("forgot");
    await measure("forgot");
    await offline("Send code");
    await measure("forgot", true);
    await tap("Send code");
    await atStep("reset");
    await wraps();
    await measure("reset");
    await type("Code", "12345678");
    await type("New password", NEW_PASSWORD);
    await tap("Save password");
    await says(WRONG_CODE);
    await measure("reset", true);
    await tap("Back");
    await tap("Back");
    await tap("Back");
    await tap(CREATE);
    await atStep("create");
    await measure("create");
    await type(NAME_LABEL, "Lonnie Long");
    await offline("Sign in with Face ID or fingerprint");
    await measure("create", true);
    await tap("Sign up with email");
    await atStep("make-password");
    await type(USERNAME_LABEL, "lonnielong");
    await type("Email", long);
    await type("Password", PASSWORD);
    await measure("make-password");
    await offline("Make account");
    await measure("make-password", true);
    // The reset above mailed this address too, and measuring can take less than the mail minute.
    await settle(MINUTE_MS);
    await tap("Make account");
    await atStep("email-code");
    await wraps();
    await measure("email-code");
    const code = await codeTo(long);
    await type("Code", wrong(code));
    await tap("Confirm");
    await says(WRONG_CODE);
    await measure("email-code", true);
    // The walk may have outlived the code, so a new one is asked for.
    await settle(MINUTE_MS);
    await phone.later(61_000);
    await tap("Send again");
    const next = await codeTo(long, 2);
    await counting();
    await type("Code", next);
    await tap("Confirm");
    await atStep("account");
    await wraps();
    await measure("account");
    await offline("Sign out");
    await measure("account", true);
    await tap("Change email");
    await atStep("add-email");
    await measure("add-email");
    await type("Current password", PASSWORD);
    await type("Email", long);
    await offline("Send code");
    await measure("add-email", true);
    assert.equal(seen.size, 9, `the nine steps (${[...seen].join(", ")})`);
    // And the account screen of a player with no address yet.
    await player("Nell None", "nellnone");
    await phone.fresh();
    await phone.signIn("nellnone");
    await phone.inApp();
    await phone.openAccount();
    await until(`${SHEET}.innerText.includes("+ Add an email")`, "the offer to add an email");
    await measure("account-no-email");
    assert.deepEqual(problems, [], problems.join("\n"));
    console.log(`     measured ${measured} screens: ${[...seen].join(", ")}`);
  });

  await check("page errors", async () => {
    assert.deepEqual(await phone.errors(), []);
    assert.ok(
      mock.mails.every((sent) => sent.from === mail.MAIL_FROM && sent.headers.authorization === `Bearer ${mail.RESEND_API_KEY}`),
      "every mail was the check's own",
    );
  });
} finally {
  await site.close();
  await second.close();
  for (const { worker } of [main, slow, quick, noMail]) await worker.dispose();
  await mock.close();
}

console.log(
  failures ? `check:email-screens failed (${failures})` : `check:email-screens passed: ${ran} cases, ${mock.mails.length} mails to the mock`,
);
process.exit(failures ? 1 : 0);
