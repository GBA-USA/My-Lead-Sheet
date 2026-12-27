import { useEffect, useRef, useState, useSyncExternalStore, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from "react";
import { dropSentCode, Field, minutes, reworded, type Shown, type Step } from "./account";
import { EMAIL_CODE_KEY } from "./data-kinds";
import { normalizeEmail } from "./email";
import { normalizeHandle } from "./handle";
import { MIN_PASSWORD_LENGTH, newSalt, passwordKey } from "./password";
import { api, ApiError, currentKey, signInWithPassword, type Account, type SignedIn } from "./sign-in-methods";

/**
 * The email screens of the sign-in sheet (src/account.tsx), shown only on a server that sends mail, and the record that
 * brings a player back to the code screen when the phone reloaded the app while they read their mail. The sheet loads
 * this file as its own script once the server's config says `email` (`withMail` there), so nothing else may import it.
 */

export type CodePurpose = "sign-up" | "attach" | "reset";

/** A code that was mailed and not typed yet. No secret: the ticket opens nothing without the code in the mail. */
export interface SentCode {
  purpose: CodePurpose;
  email: string;
  ticket: string;
  sentAt: number;
  /** The account an `attach` code is for. Null for the other two, which are for a signed-out phone. */
  userId: string | null;
}

/** The screen that takes a code. `again` is the request that sent it, kept in memory only, so a reloaded page has none. */
export interface CodeStep<Back> {
  name: "email-code" | "reset";
  /** The account the code is for, as in its record. */
  userId: string | null;
  sent: SentCode;
  /** When Send again may be tapped. The server's own wait is the judge. */
  againAt: number;
  again?: SendCode;
  back: Back;
}

const MINUTE_MS = 60_000;
/** How long a code works (worker/auth-email.ts CODE_MINUTES). */
const CODE_LIFE_MS = 15 * MINUTE_MS;
/** The server mails one address once a minute. */
const SEND_AGAIN_MS = MINUTE_MS;
const CONFIRM_DIGITS = 6;
const RESET_DIGITS = 8;
const MAX_EMAIL = 254;

export const codeStepName = (purpose: CodePurpose) => (purpose === "reset" ? "reset" : "email-code");

/** Keeps the record of a code mailed just now. */
const keepSentCode = (code: Omit<SentCode, "sentAt">): SentCode => {
  const sent = { ...code, sentAt: Date.now() };
  try {
    localStorage.setItem(EMAIL_CODE_KEY, JSON.stringify(sent));
  } catch {
    // No storage (a private window): the code still works on this screen, and a reload starts over.
  }
  return sent;
};

const storedSentCode = (): string | null => {
  try {
    return localStorage.getItem(EMAIL_CODE_KEY);
  } catch {
    return null;
  }
};

/**
 * The mailed code a sheet opens on, from the stored record, or null. It must be under 15 minutes old. A sign-up or reset
 * code is for a signed-out phone (`userId` null), an `attach` code for the one account that asked.
 */
export function resumedCode(stored: string | null, now: number, userId: string | null): SentCode | null {
  let sent: Partial<SentCode> | null;
  try {
    sent = JSON.parse(stored ?? "null") as Partial<SentCode> | null;
  } catch {
    return null;
  }
  if (typeof sent?.email !== "string" || typeof sent.ticket !== "string" || typeof sent.sentAt !== "number") return null;
  const { purpose, email, ticket, sentAt } = sent;
  if (now < sentAt || now - sentAt >= CODE_LIFE_MS) return null;
  if (purpose === "attach") return userId !== null && sent.userId === userId ? { purpose, email, ticket, sentAt, userId } : null;
  return (purpose === "sign-up" || purpose === "reset") && userId === null ? { purpose, email, ticket, sentAt, userId } : null;
}

/** A wait on mail or on a code: seconds under a minute, minutes from there. */
export const waitWords = (ms: number) => {
  if (ms >= MINUTE_MS) return minutes(ms);
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  return `${seconds} second${seconds === 1 ? "" : "s"}`;
};

/**
 * The words for a refused request for mail. A wait under a minute is the one between two mails to an address, which also
 * follows a mail whose reply never came back; any longer one is a limit.
 */
export const mailWaitWords = (ms: number) =>
  ms < MINUTE_MS ? `We may have sent a code already. You can ask again in ${waitWords(ms)}.` : codeWaitWords(ms);
export const codeWaitWords = (ms: number) => `Too many tries. Try again in ${waitWords(ms)}.`;

/** What a refusal says when it is about mail, a mailed code or an email address. Undefined for every other. */
export const mailWords = (error: unknown): string | undefined => {
  if (!(error instanceof ApiError)) return undefined;
  if (error.reason === "mail-wait") return mailWaitWords(error.waitMs);
  if (error.reason === "code-wait") return codeWaitWords(error.waitMs);
  return MAIL_MESSAGES[error.reason];
};
const MAIL_MESSAGES: Record<string, string | undefined> = {
  "bad-email": "That doesn't look like an email address. Check it and try again.",
  "wrong-code": "That code isn't right or has run out. Check it, or send a new one.",
  "wrong-login": "That email or @name and password don't match. Check both and try again.",
};

/** The sign-in box takes an email too. */
const aboutLogin = reworded("wrong-password", "wrong-login");
/** On Add an email it is about the current password. */
const aboutCurrent = reworded("wrong-password", "wrong-current");
/** A `wait` on a request for mail, and on a typed code. Any other `wait` is about wrong passwords. */
const aboutMail = reworded("wait", "mail-wait");
const aboutCode = reworded("wait", "code-wait");

/** The sign-up form's title, and the button that opens it in place of Make a password. */
export const SIGN_UP = "Sign up with email";

const isEmail = (typed: string) => normalizeEmail(typed) !== "";

/** The address as the server keeps it, or its own `bad-email` refusal before anything is sent. */
function typedEmail(typed: string): string {
  const email = normalizeEmail(typed);
  if (!email) throw new ApiError("bad-email", 400);
  return email;
}

/**
 * Asks for one mailed code and gives back its ticket, which the code works with. Send again calls it again: the same
 * request, so a password is turned into its key once. It lives in memory only.
 */
type SendCode = () => Promise<string>;

const codeFrom =
  (path: string, body: object): SendCode =>
  async () => {
    const { ticket } = await api<{ ticket?: string }>(path, body);
    // A reply cut off on the way reads as {}: with no ticket the mailed code opens nothing, as when no reply came.
    if (!ticket) throw new ApiError("offline");
    return ticket;
  };

async function signUpWithEmail(name: string, handle: string, email: string, typed: string): Promise<SendCode> {
  const salt = newSalt();
  return codeFrom("/api/auth/email/sign-up", { name, handle: normalizeHandle(handle), email, salt, key: await passwordKey(typed, salt) });
}

/** Makes the account a sign-up asked for, and signs in. */
const confirmSignUp = (ticket: string, code: string) => api<SignedIn>("/api/auth/email/confirm", { ticket, code });

const forgotPassword = (email: string): SendCode => codeFrom("/api/auth/email/forgot", { email });

/** Sets a new password with a mailed code and signs in here. Every other phone is signed out. */
async function resetPassword(ticket: string, code: string, typed: string): Promise<SignedIn> {
  const salt = newSalt();
  return api<SignedIn>("/api/auth/email/reset", { ticket, code, salt, key: await passwordKey(typed, salt) });
}

/** Adds or changes the account's email. An account with a password needs it (`current`); any other needs a recent sign-in. */
async function addEmail(email: string, current?: { handle: string; typed: string }): Promise<SendCode> {
  return codeFrom("/api/me/email", { email, ...(current ? { currentKey: await currentKey(current.handle, current.typed) } : {}) });
}

const confirmEmail = (ticket: string, code: string) => api<SignedIn>("/api/me/email/confirm", { ticket, code });

const eachSecond = (tick: () => void) => {
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
};

/** The whole seconds until `at`, in ms, counted down. 0 once it has passed. */
const useTimeLeft = (at: number) => useSyncExternalStore(eachSecond, () => Math.max(0, Math.ceil((at - Date.now()) / 1000)) * 1000);

/** What the sheet lends its email screens: what is typed and shown, and the ways it moves on. */
interface Sheet {
  account: Account | null;
  invite: string | undefined;
  step: Step;
  busy: boolean;
  name: string;
  handle: string;
  setHandle: (handle: string) => void;
  mail: MailState | null;
  setMail: (mail: MailState) => void;
  run: (work: () => Promise<void>) => Promise<void>;
  go: (next: Step) => void;
  setStep: Dispatch<SetStateAction<Step>>;
  signedIn: (reply: SignedIn, created?: boolean) => void;
  /** Whether a new password is good enough. The sheet says why when it is not. */
  newPasswordOk: (typed: string) => Promise<boolean>;
}
type Lent = { sheet: Sheet };

/** The typed address, kept while the sheet goes from form to form, and whose it is: an account's, or a signed-out phone's (null). */
export interface MailState {
  email: string;
  userId: string | null;
}

const holderOf = ({ account }: Sheet) => account?.userId ?? null;
const emailIn = ({ mail }: Sheet) => mail?.email ?? "";
const keepEmail = (sheet: Sheet, email: string) => sheet.setMail({ email, userId: holderOf(sheet) });
const passwordOf = ({ account }: Sheet) => !!account?.ways.some((way) => way.kind === "password");

/** The list of common passwords is fetched the first time it is needed, so with no signal it is what fails. */
const newPasswordOk = (sheet: Sheet, typed: string) => sheet.newPasswordOk(typed).catch(() => Promise.reject(new ApiError("offline")));

const codeStep = (sent: SentCode, back: Step, again?: SendCode): Step & CodeStep<Step> => ({
  name: codeStepName(sent.purpose),
  userId: sent.userId,
  sent,
  againAt: sent.sentAt + SEND_AGAIN_MS,
  again,
  back,
});

/**
 * Asks for a mailed code, then opens the screen that takes it (`back` is the form it came from) and keeps the record a
 * reload comes back to. A player who left the form meanwhile stays where they are.
 */
function useSendCode(sheet: Sheet) {
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  return async (purpose: CodePurpose, email: string, prepare: () => SendCode | Promise<SendCode>, back: Step) => {
    const send = await prepare();
    if (!here.current) return;
    const ticket = await send().catch(aboutMail);
    if (!here.current) return;
    const next = codeStep(keepSentCode({ purpose, email, ticket, userId: holderOf(sheet) }), back, send);
    // Send again stays on its screen, with a new password typed there.
    if (sheet.step.name === next.name) sheet.setStep(next);
    else sheet.go(next);
  };
}

const submitting = (work: () => void) => (event: FormEvent) => {
  event.preventDefault();
  work();
};

const EmailField = ({ sheet }: Lent) => (
  <Field
    label="Email"
    type="email"
    autoComplete="email"
    autoCapitalize="none"
    maxLength={MAX_EMAIL}
    value={emailIn(sheet)}
    onChange={(text) => keepEmail(sheet, text)}
  />
);

const PasswordField = (box: { label: string; autoComplete: string; value: string; onChange: (typed: string) => void }) => (
  <Field type="password" {...box} />
);

const LinkButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" className="account-link" onClick={onClick}>
    {children}
  </button>
);

const SubmitButton = ({ disabled, children }: { disabled: boolean; children: ReactNode }) => (
  <button type="submit" className="account-primary" disabled={disabled}>
    {children}
  </button>
);

/** The sign-in box, which takes an email or an @name. */
function SignInForm({ sheet }: Lent) {
  const { busy, handle, setHandle, run, go, signedIn } = sheet;
  const [secret, setSecret] = useState("");
  const forgot = () => {
    if (isEmail(handle)) keepEmail(sheet, handle.trim());
    go({ name: "forgot", back: "password" });
  };
  return (
    <form className="account-form" onSubmit={submitting(() => run(async () => signedIn(await signInWithPassword(handle, secret).catch(aboutLogin))))}>
      <Field label="Email or @name" autoCapitalize="none" autoComplete="username" value={handle} onChange={setHandle} />
      <PasswordField label="Password" autoComplete="current-password" value={secret} onChange={setSecret} />
      <SubmitButton disabled={busy || !handle.trim() || !secret}>Sign in</SubmitButton>
      <LinkButton onClick={forgot}>Forgot your login?</LinkButton>
      <LinkButton onClick={() => go({ name: "start" })}>Back</LinkButton>
    </form>
  );
}

function SignUpForm({ sheet }: Lent) {
  const { busy, name, handle, setHandle, run, go } = sheet;
  const email = emailIn(sheet);
  const [secret, setSecret] = useState("");
  const sendCode = useSendCode(sheet);
  const submit = async () => {
    const to = typedEmail(email);
    if (await newPasswordOk(sheet, secret))
      await sendCode("sign-up", to, () => signUpWithEmail(name.trim(), handle, to, secret), { name: "make-password" });
  };
  return (
    <form className="account-form" noValidate onSubmit={submitting(() => run(submit))}>
      <EmailField sheet={sheet} />
      <Field label="Username (your public @name)" autoCapitalize="none" autoComplete="username" value={handle} onChange={setHandle} />
      <PasswordField label="Password" autoComplete="new-password" value={secret} onChange={setSecret} />
      <p className="account-note">At least {MIN_PASSWORD_LENGTH} characters. Common passwords are turned down.</p>
      <SubmitButton disabled={busy || !handle.trim() || !secret || !email.trim()}>Make account</SubmitButton>
      <LinkButton onClick={() => go({ name: "create" })}>Back</LinkButton>
    </form>
  );
}

function ForgotForm({ sheet, back }: Lent & { back: "start" | "password" }) {
  const { busy, run, go } = sheet;
  const email = emailIn(sheet);
  const sendCode = useSendCode(sheet);
  const submit = async () => {
    const to = typedEmail(email);
    await sendCode("reset", to, () => forgotPassword(to), { name: "forgot", back });
  };
  return (
    <form className="account-form" noValidate onSubmit={submitting(() => run(submit))}>
      <p className="account-note">Type the email on your account. If it has one, we send a code to set a new password.</p>
      <EmailField sheet={sheet} />
      <SubmitButton disabled={busy || !email.trim()}>Send code</SubmitButton>
      <p className="account-note">Signed up with Google or Face ID? Sign in that way. An account with no email has no reset.</p>
      <LinkButton onClick={() => go({ name: back })}>Back</LinkButton>
    </form>
  );
}

function AddEmailForm({ sheet }: Lent) {
  const { account, busy, run, go } = sheet;
  const email = emailIn(sheet);
  const [current, setCurrent] = useState("");
  const sendCode = useSendCode(sheet);
  const asksPassword = passwordOf(sheet);
  const submit = async () => {
    const to = typedEmail(email);
    const proof = asksPassword && account ? { handle: account.handle, typed: current } : undefined;
    await sendCode("attach", to, () => addEmail(to, proof), addEmailStep(sheet)).catch(aboutCurrent);
  };
  return (
    <form className="account-form" noValidate onSubmit={submitting(() => run(submit))}>
      <p className="account-handle">@{account?.handle}</p>
      {asksPassword ? <PasswordField label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} /> : null}
      <EmailField sheet={sheet} />
      <SubmitButton disabled={busy || (asksPassword && !current) || !email.trim()}>Send code</SubmitButton>
      <LinkButton onClick={() => go({ name: "account" })}>Back</LinkButton>
    </form>
  );
}
const addEmailStep = (sheet: Sheet): Step => ({ name: "add-email", userId: holderOf(sheet) });

/** What was sent where, the code box, and Send again. `children` is the new password's box, and `ready` whether it is filled in. */
function CodeForm({
  sheet,
  at,
  digits,
  sentLine,
  submitLabel,
  backLabel,
  ready = true,
  onSubmit,
  children,
}: Lent & {
  at: CodeStep<Step>;
  digits: number;
  sentLine: ReactNode;
  submitLabel: string;
  backLabel: string;
  ready?: boolean;
  onSubmit: (code: string) => Promise<void>;
  children?: ReactNode;
}) {
  const { busy, run, go, setStep } = sheet;
  const { sent, again } = at;
  const { ticket } = sent;
  const sendCode = useSendCode(sheet);
  // Kept with its ticket: a new mail has a new code, so the box starts empty again.
  const [entered, setEntered] = useState({ ticket, code: "" });
  const code = entered.ticket === ticket ? entered.code : "";
  const left = useTimeLeft(at.againAt);
  const typed = code.replace(/\s/g, "");
  /** Back to the form, which ends the wait for the code. */
  const leave = () => {
    keepEmail(sheet, sent.email);
    dropSentCode();
    go(at.back);
  };
  // After a reload the typed password is gone, so the form asks for it again.
  const sendAgain = () =>
    again
      ? run(() =>
          sendCode(sent.purpose, sent.email, () => again, at.back).catch((caught) => {
            if (caught instanceof ApiError && caught.reason === "mail-wait")
              setStep((now) => (now === at ? { ...at, againAt: Date.now() + caught.waitMs } : now));
            throw caught;
          }),
        )
      : leave();
  return (
    <form className="account-form" onSubmit={submitting(() => run(() => onSubmit(typed)))}>
      <p className="account-note account-address">{sentLine}</p>
      <Field
        label="Code"
        className="account-input account-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={code}
        onChange={(text) => setEntered({ ticket, code: text })}
      />
      {children}
      <SubmitButton disabled={busy || !ready || typed.length !== digits || /\D/.test(typed)}>{submitLabel}</SubmitButton>
      <button type="button" className="account-secondary" disabled={busy || left > 0} onClick={sendAgain}>
        {left > 0 ? `Send again in ${waitWords(left)}` : "Send again"}
      </button>
      <LinkButton onClick={leave}>{backLabel}</LinkButton>
    </form>
  );
}

function EmailCodeForm({ sheet, at }: Lent & { at: CodeStep<Step> }) {
  const { purpose, ticket, email } = at.sent;
  const confirm = purpose === "attach" ? confirmEmail : confirmSignUp;
  return (
    <CodeForm
      sheet={sheet}
      at={at}
      digits={CONFIRM_DIGITS}
      sentLine={`We sent a ${CONFIRM_DIGITS}-digit code to ${email}. It works for 15 minutes.`}
      submitLabel="Confirm"
      backLabel="Use a different email"
      onSubmit={async (code) => sheet.signedIn(await confirm(ticket, code).catch(aboutCode), purpose === "sign-up")}
    />
  );
}

function ResetForm({ sheet, at }: Lent & { at: CodeStep<Step> }) {
  const [secret, setSecret] = useState("");
  return (
    <CodeForm
      sheet={sheet}
      at={at}
      digits={RESET_DIGITS}
      sentLine={`If ${at.sent.email} is on an account, we sent an ${RESET_DIGITS}-digit code.`}
      submitLabel="Save password"
      backLabel="Back"
      ready={!!secret}
      onSubmit={async (code) => {
        if (await newPasswordOk(sheet, secret)) sheet.signedIn(await resetPassword(at.sent.ticket, code, secret).catch(aboutCode));
      }}
    >
      <PasswordField label="New password" autoComplete="new-password" value={secret} onChange={setSecret} />
      <p className="account-note">At least {MIN_PASSWORD_LENGTH} characters. This signs you out on your other phones.</p>
    </CodeForm>
  );
}

/** The account screen's email: the address and Change email, or an offer to add one. */
function AddressRow({ sheet }: Lent) {
  const { account, busy, go } = sheet;
  const change = () => {
    keepEmail(sheet, "");
    go(addEmailStep(sheet));
  };
  return account?.email ? (
    <div className="account-row">
      <p className="account-note account-address">{account.email}</p>
      <button type="button" className="account-secondary" disabled={busy} onClick={change}>
        Change email
      </button>
    </div>
  ) : (
    <>
      <button type="button" className="account-secondary" disabled={busy} onClick={change}>
        + Add an email
      </button>
      <p className="account-note">Add one so you can reset your password.</p>
    </>
  );
}

/** The form a mailed code was asked from, for a sheet that opens on the code after a reload. The sign-up's name and password are gone by then, so it starts over at the name. */
const formFor = ({ purpose, userId }: SentCode): Step =>
  purpose === "reset" ? { name: "forgot", back: "start" } : purpose === "attach" ? { name: "add-email", userId } : { name: "create" };

/** The code screen a reload comes back to, or null. A record that is not for this phone's account, or too old, goes. */
function resumedStep(userId: string | null): Step | null {
  const sent = resumedCode(storedSentCode(), Date.now(), userId);
  if (sent) return codeStep(sent, formFor(sent), sent.purpose === "reset" ? forgotPassword(sent.email) : undefined);
  dropSentCode();
  return null;
}

/** The screen a server that sends mail shows for the sheet's step, or undefined where the sheet's own screen stands. */
function emailScreen(sheet: Sheet): Shown | undefined {
  const { step, account } = sheet;
  if (step.name === "password") return { title: "Sign in with a password", body: <SignInForm sheet={sheet} /> };
  if (step.name === "make-password") return { title: SIGN_UP, body: <SignUpForm sheet={sheet} /> };
  if (step.name === "forgot") return { title: "Forgot your login?", body: <ForgotForm sheet={sheet} back={step.back} /> };
  if (step.name === "add-email") return { title: account?.email ? "Change email" : "Add an email", body: <AddEmailForm sheet={sheet} /> };
  if (step.name === "email-code") return { title: "Check your email", body: <EmailCodeForm sheet={sheet} at={step} /> };
  if (step.name === "reset") return { title: "Set a new password", body: <ResetForm sheet={sheet} at={step} /> };
  return undefined;
}

/**
 * Sets the sheet up for whoever holds it, on the first screen they see, before it is drawn. A typed address goes when the
 * account that typed it leaves or changes, here or in another tab. A phone that reloaded the app while its player read
 * the mail goes back to the screen that takes the code. An invite finishes from the account screen instead.
 */
function setUp(sheet: Sheet) {
  const { account, invite, step, mail, setStep } = sheet;
  if (step.name === "loading" || (invite && account) || mail?.userId === holderOf(sheet)) return;
  keepEmail(sheet, "");
  const waits = step.name === "start" || step.name === "account" ? resumedStep(holderOf(sheet)) : null;
  if (waits) setStep(waits);
}

/** What a server that sends mail adds to the sheet: its screen for this step, and the account screen's address. Called as the sheet renders. */
export function emailParts(sheet: Sheet): { screen?: Shown; addressRow: ReactNode } {
  setUp(sheet);
  // An email left in the sign-in box is no @name to offer at sign-up.
  if (sheet.step.name === "create" && isEmail(sheet.handle)) sheet.setHandle("");
  return { screen: emailScreen(sheet), addressRow: <AddressRow sheet={sheet} /> };
}
