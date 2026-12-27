import { useId, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { FieldCounter } from "./account";
import { EMAIL_CODE_KEY } from "./data-kinds";
import { MIN_PASSWORD_LENGTH } from "./password";
import type { SendCode } from "./sign-in-methods";

/**
 * The email screens of the sign-in sheet (src/account.tsx), shown only on a server that sends mail, and the record that
 * brings a player back to the code screen when the phone reloaded the app while they read their mail.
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
export const SEND_AGAIN_MS = MINUTE_MS;
const CONFIRM_DIGITS = 6;
const RESET_DIGITS = 8;
const MAX_EMAIL = 254;

export const codeStepName = (purpose: CodePurpose) => (purpose === "reset" ? "reset" : "email-code");

/** Keeps the record of a code mailed just now. */
export const keepSentCode = (code: Omit<SentCode, "sentAt">): SentCode => {
  const sent = { ...code, sentAt: Date.now() };
  try {
    localStorage.setItem(EMAIL_CODE_KEY, JSON.stringify(sent));
  } catch {
    // No storage (a private window): the code still works on this screen, and a reload starts over.
  }
  return sent;
};

export const dropSentCode = () => {
  try {
    localStorage.removeItem(EMAIL_CODE_KEY);
  } catch {
    // No storage, so no record either.
  }
};

export const storedSentCode = (): string | null => {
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

export const minutes = (ms: number) => {
  const count = Math.max(1, Math.ceil(ms / MINUTE_MS));
  return `${count} minute${count === 1 ? "" : "s"}`;
};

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

const eachSecond = (tick: () => void) => {
  const timer = setInterval(tick, 1000);
  return () => clearInterval(timer);
};

/** The whole seconds until `at`, in ms, counted down. 0 once it has passed. */
const useTimeLeft = (at: number) => useSyncExternalStore(eachSecond, () => Math.max(0, Math.ceil((at - Date.now()) / 1000)) * 1000);

export function EmailField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <>
      <label className="account-field" htmlFor={id}>
        Email
      </label>
      <input
        id={id}
        className="account-input"
        type="email"
        autoComplete="email"
        autoCapitalize="none"
        maxLength={MAX_EMAIL}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldCounter value={value} max={MAX_EMAIL} />
    </>
  );
}

const submitting = (work: () => void) => (event: FormEvent) => {
  event.preventDefault();
  work();
};

type CodeFormProps = {
  step: CodeStep<unknown>;
  busy: boolean;
  onSubmit: (code: string) => void;
  onAgain: () => void;
  onBack: () => void;
};

/** What was sent where, the code box, and Send again. `children` is the new password's box, and `ready` whether it is filled in. */
function CodeForm({
  step,
  busy,
  onSubmit,
  onAgain,
  onBack,
  digits,
  sentLine,
  submitLabel,
  backLabel,
  ready = true,
  children,
}: CodeFormProps & { digits: number; sentLine: ReactNode; submitLabel: string; backLabel: string; ready?: boolean; children?: ReactNode }) {
  const id = useId();
  const { ticket } = step.sent;
  // Kept with its ticket: a new mail has a new code, so the box starts empty again.
  const [entered, setEntered] = useState({ ticket, code: "" });
  const code = entered.ticket === ticket ? entered.code : "";
  const left = useTimeLeft(step.againAt);
  const typed = code.replace(/\s/g, "");
  return (
    <form className="account-form" onSubmit={submitting(() => onSubmit(typed))}>
      <p className="account-note account-address">{sentLine}</p>
      <label className="account-field" htmlFor={id}>
        Code
      </label>
      <input
        id={id}
        className="account-input account-code"
        inputMode="numeric"
        autoComplete="one-time-code"
        value={code}
        onChange={(event) => setEntered({ ticket, code: event.target.value })}
      />
      {children}
      <button type="submit" className="account-primary" disabled={busy || !ready || typed.length !== digits || /\D/.test(typed)}>
        {submitLabel}
      </button>
      <button type="button" className="account-secondary" disabled={busy || left > 0} onClick={onAgain}>
        {left > 0 ? `Send again in ${waitWords(left)}` : "Send again"}
      </button>
      <button type="button" className="account-link" onClick={onBack}>
        {backLabel}
      </button>
    </form>
  );
}

export function EmailCodeForm(props: CodeFormProps) {
  return (
    <CodeForm
      {...props}
      digits={CONFIRM_DIGITS}
      sentLine={`We sent a ${CONFIRM_DIGITS}-digit code to ${props.step.sent.email}. It works for 15 minutes.`}
      submitLabel="Confirm"
      backLabel="Use a different email"
    />
  );
}

/** `password` is the sheet's New password box. */
export function ResetForm({ password, ready, ...props }: CodeFormProps & { password: ReactNode; ready: boolean }) {
  return (
    <CodeForm
      {...props}
      digits={RESET_DIGITS}
      sentLine={`If ${props.step.sent.email} is on an account, we sent an ${RESET_DIGITS}-digit code.`}
      submitLabel="Save password"
      backLabel="Back"
      ready={ready}
    >
      {password}
      <p className="account-note">At least {MIN_PASSWORD_LENGTH} characters. This signs you out on your other phones.</p>
    </CodeForm>
  );
}

type SendFormProps = { email: string; onEmail: (email: string) => void; busy: boolean; onSubmit: () => void; onBack: () => void };

/** A form that asks for a code: `lead` comes over the Email box, `foot` under the buttons. */
function SendForm({
  email,
  onEmail,
  busy,
  onSubmit,
  onBack,
  lead,
  foot,
  ready = true,
}: SendFormProps & { lead: ReactNode; foot?: ReactNode; ready?: boolean }) {
  return (
    <form className="account-form" noValidate onSubmit={submitting(onSubmit)}>
      {lead}
      <EmailField value={email} onChange={onEmail} />
      <button type="submit" className="account-primary" disabled={busy || !ready || !email.trim()}>
        Send code
      </button>
      {foot}
      <button type="button" className="account-link" onClick={onBack}>
        Back
      </button>
    </form>
  );
}

export function ForgotForm(props: SendFormProps) {
  return (
    <SendForm
      {...props}
      lead={<p className="account-note">Type the email on your account. If it has one, we send a code to set a new password.</p>}
      foot={<p className="account-note">Signed up with Google or Face ID? Sign in that way. An account with no email has no reset.</p>}
    />
  );
}

/** `password` is the sheet's Current password box, for an account that has one. */
export function AddEmailForm({ handle, password, ...props }: SendFormProps & { handle: string; password: ReactNode; ready: boolean }) {
  return (
    <SendForm
      {...props}
      lead={
        <>
          <p className="account-handle">@{handle}</p>
          {password}
        </>
      }
    />
  );
}

/** The account screen's email: the address and Change email, or an offer to add one. */
export function AccountEmail({ email, busy, onChange }: { email: string | null | undefined; busy: boolean; onChange: () => void }) {
  return email ? (
    <div className="account-row">
      <p className="account-note account-address">{email}</p>
      <button type="button" className="account-secondary" disabled={busy} onClick={onChange}>
        Change email
      </button>
    </div>
  ) : (
    <>
      <button type="button" className="account-secondary" disabled={busy} onClick={onChange}>
        + Add an email
      </button>
      <p className="account-note">Add one so you can reset your password.</p>
    </>
  );
}
