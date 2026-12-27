import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  AccountEmail,
  AddEmailForm,
  codeStepName,
  codeWaitWords,
  dropSentCode,
  EmailCodeForm,
  EmailField,
  ForgotForm,
  keepSentCode,
  mailWaitWords,
  minutes,
  ResetForm,
  resumedCode,
  SEND_AGAIN_MS,
  storedSentCode,
  type CodePurpose,
  type CodeStep,
} from "./account-email";
import type { BackupResult } from "./backup";
import { ACCOUNT_REQUIRED_KEY, APP_NAME, PRIVACY_HREF, SESSION_ENDED_KEY } from "./data-kinds";
import { normalizeEmail } from "./email";
import { handleFromName, reservedHandle } from "./handle";
import { trapTab, useEscape } from "./hooks";
import { commonPasswords, MIN_PASSWORD_LENGTH, passwordProblem } from "./password";
import { clearPhone } from "./phone-db";
import {
  ApiError,
  SIGN_IN_METHODS,
  addEmail,
  api,
  confirmEmail,
  confirmSignUp,
  createWithPassword,
  enterPreview,
  forgotPassword,
  resetPassword,
  setPassword,
  currentKey,
  signInWithPassword,
  signUpWithEmail,
  typedEmail,
  WrongAddress,
  type Account,
  type Action,
  type AuthConfig,
  type SendCode,
  type SignedIn,
} from "./sign-in-methods";
import { dropPhoneAsk, forgetAccountHere, LIBRARY_KEY, OLD_LIBRARY_KEY, onStorageChange, phoneAskFor, SIGNED_IN_KEY, storageGeneration, waitingOnPhone } from "./storage";
import "./account.css";

type Step =
  | { name: "loading" }
  | { name: "start" }
  | { name: "create" }
  | { name: "forgot"; back: "start" | "password" }
  | { name: "nudge" }
  | { name: "account" }
  | { name: "password" }
  | { name: "make-password" }
  | { name: "set-password" }
  | { name: "add-email" }
  | CodeStep<Step>
  | { name: "sign-out"; path: string }
  | { name: "delete" };

/** The form a mailed code was asked from, for a sheet that opens on the code after a reload. The sign-up's name and password are gone by then, so it starts over at the name. */
const FORM_FOR: Record<CodePurpose, Step> = {
  "sign-up": { name: "create" },
  attach: { name: "add-email" },
  reset: { name: "forgot", back: "start" },
};

const SIGNED_OUT_STEPS: ReadonlySet<Step["name"]> = new Set<Step["name"]>(["start", "create", "forgot", "password", "make-password"]);

/** The word the Worker put in `?google=` when it sent the phone back from Google, or null. */
export const googleReturn = () => new URLSearchParams(window.location.search).get("google");

/** The mark (SIGNED_IN_KEY) of a signed-in account this phone cannot name: older builds kept "1". */
const UNNAMED = "1";

/** Whose data on this phone the app shows: an account id, null signed out, or undefined while signed in to an account the phone cannot name yet. */
export type Owner = string | null | undefined;

const signedInMark = () => {
  try {
    return localStorage.getItem(SIGNED_IN_KEY);
  } catch {
    return null;
  }
};

const forgetEnded = () => {
  try {
    localStorage.removeItem(SESSION_ENDED_KEY);
  } catch {
    // No storage (a private window): nothing is kept.
  }
};

/** Whether this phone's session ended on the server with its account kept: the session-ended key and a mark. A key with no mark is removed. */
const sessionEndedHere = () => {
  try {
    if (localStorage.getItem(SESSION_ENDED_KEY) === null) return false;
  } catch {
    return false;
  }
  if (signedInMark() !== null) return true;
  forgetEnded();
  return false;
};

const writeAnswer = (value: "1" | "0") => {
  try {
    localStorage.setItem(ACCOUNT_REQUIRED_KEY, value);
  } catch {
    // No storage (a private window): nothing is kept.
  }
};

/**
 * Whether this server requires an account, as this phone last heard it (docs/PLAN-signin-guest.md 4.2). A launch that finds
 * no answer writes one first, once, as this file loads: before App's first `loadLibrary`, which writes the built-in songs on
 * every phone. "0" when the phone already holds a library (it was in use before this build), "1" when it holds none (brand
 * new, or no storage at all). Written, never worked out again at a later launch.
 */
let required = (() => {
  let held: string | null = null;
  let inUse = false;
  try {
    held = localStorage.getItem(ACCOUNT_REQUIRED_KEY);
    inUse = localStorage.getItem(LIBRARY_KEY) !== null || localStorage.getItem(OLD_LIBRARY_KEY) !== null;
  } catch {
    // No storage (a private window): nothing is kept.
  }
  if (held === "1" || held === "0") return held === "1";
  writeAnswer(inUse ? "0" : "1");
  return !inUse;
})();
const answerWatchers = new Set<() => void>();
const watchAnswer = (changed: () => void) => {
  answerWatchers.add(changed);
  return () => void answerWatchers.delete(changed);
};
const answerNow = () => required;

/** A reply that carries `accountRequired` writes it. A reply with no field (an older Worker) and no reply leave the answer as it is. */
const keepAnswer = (field: unknown) => {
  if (typeof field !== "boolean") return;
  writeAnswer(field ? "1" : "0");
  if (field === required) return;
  required = field;
  for (const changed of answerWatchers) changed();
};

// Through `window`, and a missing navigator.onLine counts as a signal: App mounts this on every launch, also in hosts
// where only `window` carries listeners and navigator has no onLine (the fake-dom checks, such as check:teach).
const watchSignal = (changed: () => void) => {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};
const hasSignal = () => typeof navigator === "undefined" || navigator.onLine !== false;

/** Whether the phone has a signal (navigator.onLine), followed as it comes and goes. */
export const useOnline = () => useSyncExternalStore(watchSignal, hasSignal, () => true);

/**
 * The signed-in account. A phone that signed in before asks the server on load and the screen waits for that check.
 * A phone with no mark (never signed in, or its storage was cleared while its sign-in cookie lives, as iOS does after
 * 7 days) asks once per launch in the background: one GET /api/me with no body, cut after 5 seconds, never waited on and
 * never retried, so signed-out use sends only that one request. Its answer is used only while the app is still signed out
 * (no account, no mark), so it never replaces a sign-in, a Preview account or a sign-out made meanwhile; an account it
 * finds starts its backup, which brings the songs back. No signal, a slow or cut-off reply, a refusal or a server error
 * change nothing: no mark, no wipe, nothing shown.
 * Signing out (`setAccount(null)`: a tapped Sign out, Delete account, or an answer naming no account) clears the mark
 * and band data leaves with the account (PLAN.md 10). A 401 is not a sign-out: the session ended under the player, so
 * `endSession` keeps the mark, the backup state and the band data, and sets SESSION_ENDED_KEY. While it is set
 * (`ended`) `owner` still names the account, so its songs and changes stay on this phone as its own, backup waits, and
 * App asks for a sign-in once there is a signal. Any account answer ends it; another account than the mark's (or a
 * mark of "1", which names none) clears the band data first and moves the backup to it. A launch with no answer, such as one with no signal or a reply cut off mid-body (which `api`
 * reads as `{}`, with no `account` key), keeps it, and `owner` still names
 * the account from the mark, so its changes on this phone stay its own.
 * That launch asks again when the signal comes back: on the window's `online` event and each time the app comes back
 * to the screen, at most 3 times per launch, one at a time, each cut after 5 seconds, in the background (never
 * `checking`, nothing shown). Coming back to the screen while the phone has no signal sends nothing and spends no try. An account it finds is set as the launch's would have been, so Add a song, Import files and
 * the account button work with no reload; a 401 ends the session as the launch's would. Any other outcome changes nothing. A
 * reply is used only while nothing has decided the account meanwhile and the mark is the one this launch had.
 * `required` is the server's rule as this phone last heard it (a 401's `accountRequired` writes it); `waiting` is true while a
 * phone with no mark and "1" stored waits for its probe's answer or its 5 seconds, so App holds on Checking… instead of
 * showing the app before the wall.
 */
export function useAccount(): {
  account: Account | null;
  setAccount: (account: Account | null) => void;
  checking: boolean;
  owner: Owner;
  ended: boolean;
  endSession: () => void;
  required: boolean;
  waiting: boolean;
} {
  const [account, setAccount] = useState<Account | null>(null);
  const [mark, setMark] = useState(signedInMark);
  const [checking, setChecking] = useState(mark !== null);
  const [ended, setEnded] = useState(sessionEndedHere);
  const isRequired = useSyncExternalStore(watchAnswer, answerNow, answerNow);
  const [waiting, setWaiting] = useState(() => mark === null && required);
  // True once the launch check with a mark ended with no answer, which arms the retries.
  const [unanswered, setUnanswered] = useState(false);
  // Set once anything decides the account this launch, so the background probe's answer can no longer apply.
  const decided = useRef(false);
  // The mark this tab last wrote or followed, so a storage change shows whether another tab moved it.
  const followed = useRef(mark);
  const remember = useCallback((next: Account | null) => {
    decided.current = true;
    followed.current = next?.userId ?? null;
    const kept = sessionEndedHere() ? signedInMark() : null;
    setAccount(next);
    setMark(next?.userId ?? null);
    setEnded(false);
    forgetEnded();
    if (!next) clearPhone().catch(() => {});
    else if (kept !== null && kept !== next.userId) {
      // Another account signs in over the one whose session ended: that one's band data leaves and the backup moves, as after a sign-out.
      clearPhone().catch(() => {});
      import("./backup").then((backup) => backup.backupOn(next.userId)).catch(() => {});
    }
    try {
      if (next) localStorage.setItem(SIGNED_IN_KEY, next.userId);
      else localStorage.removeItem(SIGNED_IN_KEY);
    } catch {
      // No storage (a private window): nothing is kept.
    }
  }, []);
  /** Any 401: the account leaves the screen but its mark, backup state and band data stay. A phone with no mark keeps nothing more. */
  const endSession = useCallback(() => {
    setAccount(null);
    // Already ended: nothing more, so a launch retry can still bring the account back.
    if (sessionEndedHere()) return setEnded(true);
    decided.current = true;
    if (signedInMark() === null) return;
    try {
      localStorage.setItem(SESSION_ENDED_KEY, "1");
    } catch {
      // No storage (a private window): nothing is kept.
    }
    setEnded(true);
  }, []);
  useEffect(() => {
    if (!checking) return;
    api<SignedIn>("/api/me")
      .then(
        (reply) => ("account" in reply ? remember(reply.account) : setUnanswered(true)),
        (error) => (error instanceof ApiError && error.status === 401 ? (keepAnswer(error.accountRequired), endSession()) : setUnanswered(true)),
      )
      .finally(() => setChecking(false));
  }, []);
  useEffect(() => {
    if (!unanswered) return;
    const RETRIES = 3;
    const launchMark = signedInMark();
    let tries = 0;
    let out: AbortController | null = null;
    const stillOpen = () => !decided.current && signedInMark() === launchMark;
    const stop = () => {
      removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
      out?.abort();
    };
    function retry(event: Event) {
      if (event.type === "visibilitychange" && document.visibilityState !== "visible") return;
      if (!stillOpen() || tries >= RETRIES) return stop();
      // With no signal the request is bound to fail, so it would only spend a try the online event needs.
      if (out || !navigator.onLine) return;
      tries += 1;
      const cut = (out = new AbortController());
      // The cut also frees the slot, so a request that never settles cannot hold back the next retry.
      const free = () => {
        if (out === cut) out = null;
        if (tries >= RETRIES) stop();
      };
      const timer = setTimeout(() => {
        cut.abort();
        free();
      }, 5000);
      const live = () => !cut.signal.aborted && stillOpen();
      api<SignedIn>("/api/me", undefined, (input, init) => fetch(input, { ...init, signal: cut.signal }))
        .then(
          (reply) => {
            if (!live() || !("account" in reply)) return;
            stop();
            remember(reply.account);
          },
          (error) => {
            if (!live() || !(error instanceof ApiError && error.status === 401)) return;
            stop();
            endSession();
          },
        )
        .finally(() => {
          clearTimeout(timer);
          free();
        });
    }
    addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return stop;
  }, [unanswered, remember, endSession]);
  useEffect(() => {
    if (signedInMark() !== null) return;
    const cut = new AbortController();
    const timer = setTimeout(() => cut.abort(), 5000);
    const stillSignedOut = () => !cut.signal.aborted && !decided.current && signedInMark() === null;
    api<SignedIn>("/api/me", undefined, (input, init) => fetch(input, { ...init, signal: cut.signal }))
      .then(async (reply) => {
        if (!reply.account?.userId || !stillSignedOut()) return;
        // Turned on as App's sign-in does, so the account's songs come back from its backup.
        const backup = await import("./backup");
        if (!stillSignedOut()) return;
        remember(reply.account);
        backup.backupOn(reply.account.userId);
        backup.syncBackup().catch(() => {});
      })
      .catch((error) => error instanceof ApiError && error.status === 401 && keepAnswer(error.accountRequired))
      .finally(() => {
        clearTimeout(timer);
        setWaiting(false);
      });
  }, [remember]);
  // Another tab signed out or in (src/storage.ts hears its mark): this tab reads the mark as a fresh launch does and asks
  // the server who it is, but writes and deletes nothing, since that tab already did. No mark is the signed-out state.
  useEffect(
    () =>
      onStorageChange(() => {
        const next = signedInMark();
        if (next === followed.current) return;
        decided.current = true;
        followed.current = next;
        setAccount(null);
        setMark(next);
        setEnded(sessionEndedHere());
        if (next === null) return;
        const still = () => signedInMark() === next && followed.current === next;
        api<SignedIn>("/api/me").then(
          (reply) => still() && reply.account?.userId === next && setAccount(reply.account),
          (error) => still() && error instanceof ApiError && error.status === 401 && endSession(),
        );
      }),
    [endSession],
  );
  const owner = account ? account.userId : mark === UNNAMED ? undefined : mark;
  return { account, setAccount: remember, checking, owner, ended: ended && mark !== null, endSession, required: isRequired, waiting };
}

type Entry = "ask" | "asking" | "retry" | "done";

/**
 * On a Preview server open to everyone, a signed-out phone that `wants` an account gets its own with no sign-in screen,
 * once per launch. True while that is under way, so the screen waits instead of showing Sign in.
 */
export function usePreviewEntry(wants: boolean, owner: Owner, checking: boolean, onAccount: (account: Account) => void): boolean {
  const [entry, setEntry] = useState<Entry>("ask");
  const sent = useRef(false);
  const start = wants && owner === null && !checking && entry === "ask";
  useEffect(() => {
    if (!start || sent.current) return;
    sent.current = true;
    setEntry("asking");
    api<AuthConfig>("/api/auth/config")
      .then(async (config) => {
        if (config.previewOpen) onAccount((await enterPreview()).account);
        setEntry("done");
      })
      .catch((error) => setEntry(error instanceof ApiError && error.status > 0 && error.status < 500 ? "done" : "retry"))
      .finally(() => (sent.current = false));
  }, [start]);
  useEffect(() => {
    if (entry !== "retry") return;
    const again = () => setEntry("ask");
    addEventListener("online", again);
    return () => removeEventListener("online", again);
  }, [entry]);
  return start || entry === "asking";
}

const MESSAGES: Record<string, string> = {
  NotAllowedError: `Face ID or fingerprint didn't finish. Try again. If it keeps failing, open ${APP_NAME} in Safari or Chrome.`,
  InvalidStateError: "This phone is already a way into your account.",
  offline: "Can't reach the server. Check your connection and try again.",
  "not-configured": "Sign-in isn't set up on this server yet.",
  "unknown-passkey": "That passkey isn't on an account here. Create an account, or sign in another way you set up.",
  "last-way": "This is your only way to sign in. Add another way first.",
  "challenge-expired": "That took too long. Try again.",
  "signed-out": "You're signed out. Sign in again.",
  "bad-name": "Type the name your bandmates know you by.",
  "wrong-password": "That @name and password don't match. Check both and try again.",
  "handle-taken": "That @name is taken. Pick another.",
  "bad-handle": "Your @name is 3 to 20 letters or numbers.",
  "handle-reserved": "That @name is kept for the app, so nobody can take it. Pick another.",
  "google-taken": "That Google account already signs in to another account here.",
  "google-cancelled": "Google sign-in was cancelled.",
  "wrong-state": "Google sign-in didn't finish. Try again.",
  "google-refused": "Google sign-in didn't finish. Try again.",
  "wrong-origin": `Sign-in only works at ${APP_NAME}'s main address. Open that address and try again.`,
  "bad-confirm": "Type DELETE in capitals to confirm.",
  "wrong-current": "That current password isn't right. Try again.",
  "reauth-needed": "For your safety, sign out, sign back in, then try again.",
  "limit-reached": "Limit reached",
  "bad-email": "That doesn't look like an email address. Check it and try again.",
  "wrong-code": "That code isn't right or has run out. Check it, or send a new one.",
  "wrong-login": "That email or @name and password don't match. Check both and try again.",
};

/** From 80% of a field's maxLength, its count, and "Limit reached" once full. `max` is the field's own maxLength. */
export function FieldCounter({ value, max }: { value: string; max: number }) {
  if (value.length < Math.ceil(max * 0.8)) return null;
  const full = value.length >= max;
  return (
    <p className={full ? "field-counter is-full" : "field-counter"} role="status">
      {value.length}/{max}
      {full ? ` · ${MESSAGES["limit-reached"]}` : ""}
    </p>
  );
}

/** The words of the ask and the row for songs made on this phone with no account (docs/cooks/signin-move-songs.md). */
const MOVE_WORDS = {
  title: "Songs on this phone",
  ask: (what: string) => `Move ${what} from this phone into your account?`,
  stay: "Not now leaves them on this phone. Nothing is deleted.",
  row: (what: string) => `${what} from before your account`,
  move: "Move them",
  notNow: "Not now",
  refused: "This phone couldn't save the move. Your songs are still here. Try again.",
};

const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** "3 songs and 1 setlist": the real counts, a count of zero not named. */
const waitingWords = ({ songs, setlists }: { songs: number; setlists: number }) =>
  [songs ? counted(songs, "song") : "", setlists ? counted(setlists, "setlist") : ""].filter(Boolean).join(" and ");

/** Rejects with `error`, its Worker reason `from` turned into `to`, for a screen where that refusal needs its own words. */
const reworded = (from: string, to: string) => (error: unknown) =>
  Promise.reject(error instanceof ApiError && error.reason === from ? new ApiError(to, error.status, error.waitMs) : error);

/** On Change password, Delete account and Add an email a `wrong-password` refusal is about the current password. */
const aboutCurrent = reworded("wrong-password", "wrong-current");
/** On a server that sends mail, the sign-in box takes an email too. */
const aboutLogin = reworded("wrong-password", "wrong-login");
/** A `wait` on a request for mail, and on a typed code. Any other `wait` is about wrong passwords. */
const aboutMail = reworded("wait", "mail-wait");
const aboutCode = reworded("wait", "code-wait");

/** The @name the make-password box offers: from the name, past a reserved one the way Face ID and Google sign-up go ("Admin" offers admin2). */
const suggestedHandle = (name: string) => {
  const base = handleFromName(name);
  return reservedHandle(base) ? `${base}2` : base;
};

const message = (error: unknown): ReactNode => {
  if (error instanceof WrongAddress) {
    const main = new URL(location.href);
    main.protocol = "https:";
    main.hostname = error.host;
    main.port = "";
    main.search = "";
    return (
      <>
        Open <a href={main.href}>{error.host}</a> to use Face ID or fingerprint.
      </>
    );
  }
  if (error instanceof ApiError && error.reason === "wait") return `Too many wrong tries. Try again in ${minutes(error.waitMs)}.`;
  if (error instanceof ApiError && error.reason === "mail-wait") return mailWaitWords(error.waitMs);
  if (error instanceof ApiError && error.reason === "code-wait") return codeWaitWords(error.waitMs);
  const key = error instanceof ApiError ? (error.status >= 500 && error.reason !== "not-configured" ? "offline" : error.reason) : error instanceof DOMException ? error.name : "";
  const text = MESSAGES[key] ?? "Something went wrong. Try again.";
  return error instanceof ApiError && error.waitMs > 0 ? `${text} Wait ${minutes(error.waitMs)} before the next try.` : text;
};

const BACKUP_PROBLEM = { offline: "can't reach the server", full: "your backup is full", failed: "the backup didn't go through" } as const;

export const backupLine = (backup: BackupResult | null) => {
  if (backup?.ok && backup.at) {
    const when = new Date(backup.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const held = backup.heldBack === 0 ? "" : ` · ${backup.heldBack} ${backup.heldBack === 1 ? "item" : "items"} not backed up`;
    return `Backed up · ${when}${held}`;
  }
  if (backup && !backup.ok) return `Not backed up · ${BACKUP_PROBLEM[backup.problem ?? "failed"]}`;
  return "Backing up this phone…";
};

/** A new account with no password ends on the nudge to add one when this server offers passwords. With no backup codes, a lost phone is otherwise a lost account. */
const afterCreate = (account: Account, config: AuthConfig | null): Step =>
  config?.password && !account.ways.some((way) => way.kind === "password") ? { name: "nudge" } : { name: "account" };

/**
 * How long a signed-out sheet waits for /api/auth/config before it shows its start screen anyway. Shown first, the
 * screen lacked Sign in with a password for a moment; waited on with no bound, a stalled answer left it on Checking….
 * A late answer still adds its ways to the screen.
 */
const CONFIG_WAIT_MS = 3000;

/** The add-a-password nudge's mark for this tab, so a sheet that remounts while the nudge is up shows it again. Cleared on leaving the nudge or closing the sheet. */
const NUDGE_KEY = "mls-nudge-held";
const nudgeHeldFor = (): string | null => {
  try {
    return sessionStorage.getItem(NUDGE_KEY);
  } catch {
    return null;
  }
};
const holdNudge = (userId: string | null) => {
  try {
    if (userId) sessionStorage.setItem(NUDGE_KEY, userId);
    else sessionStorage.removeItem(NUDGE_KEY);
  } catch {
    // No storage (a private window): the nudge simply isn't restored after a remount.
  }
};

const added = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/**
 * `invite` says what signing in will do for a link that is waiting. Once signed in, the sheet closes itself so the link can finish.
 * A refusal that the session ended (401) calls `onEnded`, never `onAccount(null)`: only Sign out, Delete account and an
 * answer naming no account sign out. `locked` is the sheet App opens after the session ended: it has no ✕ (App ignores
 * Escape and the backdrop) and offers Sign out, which needs no signal and signs out as a tapped Sign out does.
 * `locked="wall"` is the same mode for a phone the server walls (docs/PLAN-signin-guest.md 4.1): no ✕, no Sign out and no
 * signed-out words; when the server can't be reached it says so and offers Try again, which asks for the rule again.
 */
export function AccountSheet({
  account,
  backup,
  invite,
  locked = false,
  onAccount,
  onEnded,
  onCreated,
  onClose,
}: {
  account: Account | null;
  backup: BackupResult | null;
  invite?: string;
  locked?: boolean | "wall";
  onAccount: (account: Account | null) => void;
  onEnded: () => void;
  /** Called when this sheet makes a new account (never on a plain sign-in), so App keeps the sheet open for Create's last step. */
  onCreated?: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const nameId = useId();
  const handleId = useId();
  const currentId = useId();
  const secretId = useId();
  const sheetRef = useRef<HTMLElement>(null);
  const [opener] = useState(() => document.activeElement);
  const [chosen, setStep] = useState<Step>(account ? { name: "account" } : { name: "loading" });
  // The account can arrive from outside the sheet (the launch's retry), so a signed-out screen never shows beside one.
  // A code screen belongs to the account that asked for the code, or to no account: it never shows to another one, or after a sign-out in another tab.
  const strayed = "sent" in chosen && chosen.sent.userId !== (account?.userId ?? null);
  const step: Step = strayed || (account && SIGNED_OUT_STEPS.has(chosen.name)) ? { name: account ? "account" : "start" } : chosen;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>("");
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [email, setEmail] = useState("");
  // A typed address is for the account that typed it. When that account leaves or changes, here or in another tab, the address goes too.
  const holder = account?.userId ?? null;
  const [emailFor, setEmailFor] = useState(holder);
  if (emailFor !== holder) {
    setEmailFor(holder);
    setEmail("");
    if (chosen.name === "add-email") setStep(account ? { name: "account" } : { name: "start" });
  }
  const [secret, setSecret] = useState("");
  const [current, setCurrent] = useState("");
  const [config, setConfig] = useState<AuthConfig>({ google: false, password: false });
  // Whether the last GET /api/auth/config got no answer: the wall's can't-reach words and Try again.
  const [unreached, setUnreached] = useState(false);
  const askConfig = () =>
    api<AuthConfig>("/api/auth/config").then(
      (reply) => {
        keepAnswer(reply.accountRequired);
        setUnreached(false);
        return reply;
      },
      (caught) => {
        setUnreached(!(caught instanceof ApiError) || caught.status === 0 || caught.status >= 500);
        return null;
      },
    );
  const [returned] = useState(googleReturn);
  /** Goes up each time the sheet moves on or closes, so a mail reply for a screen the player left opens nothing. */
  const turn = useRef(0);
  /** A sheet looks for a mailed code once, on the first screen it shows. */
  const resumed = useRef(false);
  // The sheet's opening /api/me reply is older than any account or step this sheet sets, so it must not undo one.
  const accountSet = useRef(false);
  const setAccount = (next: Account | null) => {
    accountSet.current = true;
    onAccount(next);
  };

  useEffect(() => {
    if (returned === null) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("google");
    history.replaceState(history.state, "", url);
  }, [returned]);

  useEffect(() => {
    let live = true;
    const configured = askConfig().then((reply) => {
      if (live && reply) setConfig(reply);
      return reply;
    });
    api<SignedIn>("/api/me").then(
      async (reply) => {
        if (!live || accountSet.current) return;
        onAccount(reply.account);
        // A sheet remounted while a new account's nudge was up goes back to the nudge, not to the account screen.
        if (returned === null && nudgeHeldFor() === reply.account?.userId) return setStep((current) => (current.name === "loading" ? { name: "nudge" } : current));
        if (returned === "new") {
          const offered = await configured;
          if (live && !accountSet.current) setStep(afterCreate(reply.account, offered));
          return;
        }
        setStep((current) => (current.name === "loading" ? { name: "account" } : current));
        if (returned !== null && returned !== "in" && returned !== "linked") setError(message(new ApiError(returned)));
      },
      async (caught) => {
        if (!live || accountSet.current) return;
        const signedOut = caught instanceof ApiError && caught.status === 401;
        if (signedOut) keepAnswer(caught.accountRequired);
        if (signedOut) {
          onEnded();
          resumed.current = false;
        }
        await Promise.race([configured, new Promise((done) => setTimeout(done, CONFIG_WAIT_MS))]);
        if (!live || accountSet.current) return;
        setStep((current) =>
          current.name === "loading" || (signedOut && ["account", "sign-out", "add-email"].includes(current.name)) ? { name: "start" } : current,
        );
        if (returned !== null) setError(message(new ApiError(returned)));
      },
    );
    return () => {
      live = false;
    };
  }, [onAccount, onEnded, returned]);

  // The phone reloaded the app while its player read the mail: back to the screen that takes the code, before the first screen
  // is drawn. A record that is not for this phone's account, or too old, goes. An invite finishes from the account screen instead.
  useLayoutEffect(() => {
    if (resumed.current || !config.email || (step.name !== "start" && step.name !== "account") || (invite && account)) return;
    resumed.current = true;
    const sent = resumedCode(storedSentCode(), Date.now(), account?.userId ?? null);
    if (!sent) return dropSentCode();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the record is only known to apply once the server says it sends mail and who is signed in
    setEmail(sent.email);
    setStep({
      name: codeStepName(sent.purpose),
      sent,
      againAt: sent.sentAt + SEND_AGAIN_MS,
      again: sent.purpose === "reset" ? forgotPassword(sent.email) : undefined,
      back: FORM_FOR[sent.purpose],
    });
  }, [config.email, step.name, account, invite]);

  // Songs made on this phone with no account wait until a player taps Move them; the sheet reads them again on every storage change.
  useSyncExternalStore(onStorageChange, storageGeneration, storageGeneration);
  const [, answered] = useState(0);
  const waiting = account ? waitingOnPhone() : { songs: 0, setlists: 0 };
  const waitingWhat = waitingWords(waiting);
  // Asked once, on the account step, after the sign-in that found them; closing the sheet on the ask is Not now.
  const asking = !!account && step.name === "account" && waitingWhat !== "" && phoneAskFor() === account.userId;
  const notNow = () => {
    dropPhoneAsk();
    setError("");
    answered((count) => count + 1);
  };
  const close = () => {
    if (asking) dropPhoneAsk();
    holdNudge(null);
    onClose();
  };
  const moveSongs = async () => {
    setBusy(true);
    setError("");
    try {
      const backup = await import("./backup");
      if (!backup.movePhoneSongs()) return setError(MOVE_WORDS.refused);
      answered((count) => count + 1);
      backup.syncBackup().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  useEscape(close);

  useEffect(() => {
    sheetRef.current?.focus({ preventScroll: true });
    return () => {
      turn.current += 1;
      if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [opener]);

  useEffect(() => {
    if (sheetRef.current && !sheetRef.current.contains(document.activeElement)) {
      sheetRef.current.focus({ preventScroll: true });
    }
  }, [step.name]);

  useEffect(() => {
    if (invite && account && step.name === "account") close();
  }, [invite, account, step.name]);

  const go = (next: Step) => {
    setError("");
    setSecret("");
    setCurrent("");
    turn.current += 1;
    resumed.current = true;
    // The sign-in box may hold an email, which is no @name to offer.
    if (next.name === "make-password")
      setHandle((current) => (current && !(config.email && normalizeEmail(current)) ? current : suggestedHandle(name)));
    if (next.name !== "nudge") holdNudge(null);
    setStep(next);
  };

  /** The last person's address, and the code mailed to it, leave with them. */
  const forgetEmail = () => {
    setEmail("");
    dropSentCode();
  };

  /** Back to Sign in for whoever holds the phone next: the last person's name, @name and email leave with them. */
  const signedOutHere = () => {
    setAccount(null);
    forgetEmail();
    setName("");
    setHandle("");
    go({ name: "start" });
  };

  /** The session ended on the server: back to Sign in with nothing said, while the phone keeps the account's songs and band data. The name, @name and email boxes start empty, as after a sign-out. */
  const endedHere = () => {
    accountSet.current = true;
    onEnded();
    forgetEmail();
    setName("");
    setHandle("");
    go({ name: "start" });
  };

  /** A signed-out refusal ends the session; Sign out and Delete pass `refused` (`signedOutHere`) to sign out and say so, as before. */
  const run = async (work: () => Promise<void>, refused?: () => void) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (caught) {
      const out = caught instanceof ApiError && caught.reason === "signed-out";
      if (out && !refused) return endedHere();
      if (out) refused?.();
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  };

  const signedIn = (reply: SignedIn, created = false) => {
    if (created) onCreated?.();
    dropSentCode();
    setAccount(reply.account);
    const next = created ? afterCreate(reply.account, config) : { name: "account" as const };
    go(next);
    if (next.name === "nudge") holdNudge(reply.account?.userId ?? null);
  };

  /**
   * Asks for a mailed code, then opens the screen that takes it (`back` is the form it came from) and keeps the record a
   * reload comes back to. A player who left meanwhile stays where they are.
   */
  const sendCode = async (purpose: CodePurpose, to: string, prepare: () => SendCode | Promise<SendCode>, back: Step) => {
    const asked = turn.current;
    const send = await prepare();
    if (turn.current !== asked) return;
    const ticket = await send().catch(aboutMail);
    if (turn.current !== asked) return;
    const sent = keepSentCode({ purpose, email: to, ticket, userId: purpose === "attach" && account ? account.userId : null });
    const next: Step = { name: codeStepName(purpose), sent, againAt: sent.sentAt + SEND_AGAIN_MS, again: send, back };
    // Send again stays on its screen, with a new password typed there.
    if (step.name === next.name) setStep(next);
    else go(next);
  };

  /** What every code screen does the same: Send again, and leaving for the form, which ends the wait for the code. */
  const codeScreen = (at: CodeStep<Step>) => {
    const { sent, again } = at;
    const leave = () => {
      setEmail(sent.email);
      dropSentCode();
      go(at.back);
    };
    return {
      step: at,
      busy,
      onBack: leave,
      // After a reload the typed password is gone, so the form asks for it again.
      onAgain: () =>
        again
          ? run(() =>
              sendCode(sent.purpose, sent.email, () => again, at.back).catch((caught) => {
                if (caught instanceof ApiError && caught.reason === "mail-wait")
                  setStep((current) => (current === at ? { ...at, againAt: Date.now() + caught.waitMs } : current));
                throw caught;
              }),
            )
          : leave(),
    };
  };

  const create = (action: Action<[displayName: string]>, displayName: string) =>
    typeof action === "string" ? go({ name: action }) : run(async () => signedIn(await action(displayName), true));

  const signOut = (path: string) =>
    run(async () => {
      await api(path, {});
      signedOutHere();
    }, signedOutHere);

  /** An account with no way to sign back in (a Preview account) is gone once signed out, so Sign out asks first. Any other account signs out at once. */
  const askSignOut = (path: string) => (account && account.ways.length === 0 ? go({ name: "sign-out", path }) : signOut(path));

  /** The account a Delete went out for with no answer back, so the server may have deleted it already. */
  const deleteUnansweredFor = useRef<string | null>(null);

  /**
   * Once the server has deleted the account, its songs, drafts and settings leave this phone too. A refused delete clears
   * nothing. Signed-out after an unanswered Delete means that Delete went through; signed-out with none before it only
   * means the session ended, so the songs stay hidden as after a sign-out.
   */
  const deleteAccount = () =>
    run(async () => {
      let gone = account?.userId ?? null;
      // Worked out before the delete goes out, so a salt request that gets no answer is never taken for an unanswered Delete.
      const proof = hasPassword && account ? { currentKey: await currentKey(account.handle, current) } : {};
      try {
        await api("/api/me/delete", { confirm: "DELETE", ...proof }).catch(aboutCurrent);
      } catch (caught) {
        if (!(caught instanceof ApiError)) throw caught;
        if (caught.status === 0 && account) deleteUnansweredFor.current = account.userId;
        if (caught.reason !== "signed-out" || deleteUnansweredFor.current === null) throw caught;
        gone = deleteUnansweredFor.current;
      }
      if (gone !== null) forgetAccountHere(gone);
      signedOutHere();
    }, signedOutHere);

  const act = <Args extends unknown[]>(action: Action<Args>, ...args: Args) =>
    typeof action === "string" ? go({ name: action }) : run(async () => signedIn(await action(...args)));

  const offered = SIGN_IN_METHODS.filter((method) => method.offered(config));
  const usable = offered.filter((method) => method.works());
  const blocked = offered.filter((method) => !method.works());
  const browserNote = blocked.length ? (
    <p className="account-note" role="note">
      This browser can't use {blocked.map((method) => `${method.wayLabel} sign-in`).join(" or ")}. Open {APP_NAME} in Safari or Chrome.
    </p>
  ) : null;

  const newPasswordOk = async () => {
    // The list is fetched the first time it is needed, so with no signal it is what fails. With mail off the words stay as they were.
    const common = await commonPasswords().catch((caught) => Promise.reject(config.email ? new ApiError("offline") : caught));
    const problem = passwordProblem(secret, common);
    if (problem) setError(problem);
    return !problem;
  };

  const secretField = (label: string, autoComplete: string) => (
    <>
      <label className="account-field" htmlFor={secretId}>
        {label}
      </label>
      <input id={secretId} className="account-input" type="password" autoComplete={autoComplete} value={secret} onChange={(event) => setSecret(event.target.value)} />
    </>
  );

  const hasPassword = !!account?.ways.some((way) => way.kind === "password");
  const currentField = () => (
    <>
      <label className="account-field" htmlFor={currentId}>
        Current password
      </label>
      <input id={currentId} className="account-input" type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />
    </>
  );

  const handleField = (label: string) => (
    <>
      <label className="account-field" htmlFor={handleId}>
        {label}
      </label>
      <input id={handleId} className="account-input" autoCapitalize="none" autoComplete="username" value={handle} onChange={(event) => setHandle(event.target.value)} />
    </>
  );

  const screens: Record<Step["name"], () => { title: string; body: ReactNode }> = {
    loading: () => ({ title: "Sign in", body: <p className="account-note">Checking…</p> }),

    start: () => ({
      title: "Sign in",
      body: (
        <>
          {browserNote}
          {usable.map((method) => (
            <Fragment key={method.kind}>
              <button type="button" className="account-primary" disabled={busy} onClick={() => act(method.signIn)}>
                {method.label}
              </button>
              {method.note ? <p className="account-note">{method.note}</p> : null}
            </Fragment>
          ))}
          <button type="button" className="account-secondary" onClick={() => go({ name: "create" })}>
            New here? Create an account
          </button>
          <button type="button" className="account-link" onClick={() => go({ name: "forgot", back: "start" })}>
            Forgot your login?
          </button>
        </>
      ),
    }),

    create: () => {
      const typed = name.trim();
      return {
        title: "Create an account",
        body: (
          <>
            <label className="account-field" htmlFor={nameId}>
              Your name (what bandmates see)
            </label>
            <input id={nameId} className="account-input" autoComplete="name" maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
            <FieldCounter value={name} max={40} />
            {browserNote}
            {usable.map((method) => (
              <button key={method.kind} type="button" className="account-primary" disabled={busy || !typed} onClick={() => create(method.create, typed)}>
                {method.createLabel(config)}
              </button>
            ))}
            <button type="button" className="account-link" onClick={() => go({ name: "start" })}>
              I already have an account
            </button>
          </>
        ),
      };
    },

    forgot: () => ({
      title: "Forgot your login?",
      body: config.email ? (
        <ForgotForm
          email={email}
          onEmail={setEmail}
          busy={busy}
          onSubmit={() =>
            run(async () => {
              const to = typedEmail(email);
              await sendCode("reset", to, () => forgotPassword(to), step);
            })
          }
          onBack={() => go({ name: step.name === "forgot" ? step.back : "start" })}
        />
      ) : (
        <>
          <p className="account-note">Password and login reset is coming. For now, sign in another way you set up, or create a new account.</p>
          <button type="button" className="account-link" onClick={() => go({ name: step.name === "forgot" ? step.back : "start" })}>
            Back
          </button>
        </>
      ),
    }),

    nudge: () => ({
      title: "Your account is ready",
      body: (
        <>
          <p className="account-note">Add a password too, so you can sign in on a new phone. If this phone is lost, a password is the way back in.</p>
          <button type="button" className="account-primary" onClick={() => go({ name: "set-password" })}>
            Add a password
          </button>
          <button type="button" className="account-link" onClick={() => go({ name: "account" })}>
            Not now
          </button>
        </>
      ),
    }),

    password: () => {
      const submit = (event: FormEvent) => {
        event.preventDefault();
        run(async () =>
          signedIn(await signInWithPassword(handle, secret).catch((refused) => (config.email ? aboutLogin(refused) : Promise.reject(refused)))),
        );
      };
      return {
        title: "Sign in with a password",
        body: (
          <form className="account-form" onSubmit={submit}>
            {handleField(config.email ? "Email or @name" : "Your @name")}
            {secretField("Password", "current-password")}
            <button type="submit" className="account-primary" disabled={busy || !handle.trim() || !secret}>
              Sign in
            </button>
            <button
              type="button"
              className="account-link"
              onClick={() => {
                if (normalizeEmail(handle)) setEmail(handle.trim());
                go({ name: "forgot", back: "password" });
              }}
            >
              Forgot your login?
            </button>
            <button type="button" className="account-link" onClick={() => go({ name: "start" })}>
              Back
            </button>
          </form>
        ),
      };
    },

    "make-password": () => {
      const submit = (event: FormEvent) => {
        event.preventDefault();
        run(async () => {
          if (!config.email) {
            if (await newPasswordOk()) signedIn(await createWithPassword(name.trim(), handle, secret), true);
            return;
          }
          const to = typedEmail(email);
          if (await newPasswordOk()) await sendCode("sign-up", to, () => signUpWithEmail(name.trim(), handle, to, secret), { name: "make-password" });
        });
      };
      return {
        title: config.email ? "Sign up with email" : "Make a password",
        body: (
          <form className="account-form" noValidate onSubmit={submit}>
            {config.email ? <EmailField value={email} onChange={setEmail} /> : null}
            {handleField("Username (your public @name)")}
            {secretField("Password", "new-password")}
            <p className="account-note">At least {MIN_PASSWORD_LENGTH} characters. Common passwords are turned down.</p>
            <button type="submit" className="account-primary" disabled={busy || !handle.trim() || !secret || (!!config.email && !email.trim())}>
              Make account
            </button>
            <button type="button" className="account-link" onClick={() => go({ name: "create" })}>
              Back
            </button>
          </form>
        ),
      };
    },

    "set-password": () => {
      const changing = hasPassword;
      const submit = (event: FormEvent) => {
        event.preventDefault();
        run(async () => {
          if (!(await newPasswordOk())) return;
          const proof = changing && account ? { handle: account.handle, typed: current } : undefined;
          signedIn(await setPassword(secret, proof).catch(aboutCurrent));
        });
      };
      return {
        title: changing ? "Change password" : "Add a password",
        body: (
          <form className="account-form" onSubmit={submit}>
            {account ? <p className="account-handle">@{account.handle}</p> : null}
            {changing ? currentField() : null}
            {secretField("New password", "new-password")}
            <p className="account-note">At least {MIN_PASSWORD_LENGTH} characters. This signs you out on your other phones.</p>
            <button type="submit" className="account-primary" disabled={busy || !secret || (changing && !current)}>
              Save password
            </button>
            <button type="button" className="account-link" onClick={() => go({ name: "account" })}>
              Back
            </button>
          </form>
        ),
      };
    },

    "add-email": () => ({
      title: account?.email ? "Change email" : "Add an email",
      body: (
        <AddEmailForm
          handle={account?.handle ?? ""}
          password={hasPassword ? currentField() : null}
          ready={!hasPassword || !!current}
          email={email}
          onEmail={setEmail}
          busy={busy}
          onSubmit={() =>
            run(async () => {
              const to = typedEmail(email);
              const proof = hasPassword && account ? { handle: account.handle, typed: current } : undefined;
              await sendCode("attach", to, () => addEmail(to, proof), { name: "add-email" }).catch(aboutCurrent);
            })
          }
          onBack={() => go({ name: "account" })}
        />
      ),
    }),

    "email-code": () => {
      if (step.name !== "email-code") return screens.loading();
      const { purpose, ticket } = step.sent;
      const submit = (code: string) =>
        run(async () =>
          signedIn(await (purpose === "attach" ? confirmEmail(ticket, code) : confirmSignUp(ticket, code)).catch(aboutCode), purpose === "sign-up"),
        );
      return { title: "Check your email", body: <EmailCodeForm {...codeScreen(step)} onSubmit={submit} /> };
    },

    reset: () => {
      if (step.name !== "reset") return screens.loading();
      const { ticket } = step.sent;
      const submit = (code: string) =>
        run(async () => {
          if (await newPasswordOk()) signedIn(await resetPassword(ticket, code, secret).catch(aboutCode));
        });
      return {
        title: "Set a new password",
        body: <ResetForm {...codeScreen(step)} onSubmit={submit} password={secretField("New password", "new-password")} ready={!!secret} />,
      };
    },

    account: () => {
      if (!account) return screens.loading();
      if (asking)
        return {
          title: MOVE_WORDS.title,
          body: (
            <>
              <p className="account-note">{MOVE_WORDS.ask(waitingWhat)}</p>
              <p className="account-note">{MOVE_WORDS.stay}</p>
              <button type="button" className="account-primary" disabled={busy} onClick={moveSongs}>
                {MOVE_WORDS.move}
              </button>
              <button type="button" className="account-secondary" disabled={busy} onClick={notNow}>
                {MOVE_WORDS.notNow}
              </button>
            </>
          ),
        };
      const onlyOne = account.ways.length <= 1;
      return {
        title: account.displayName,
        body: (
          <>
            <p className="account-handle">@{account.handle}</p>
            {config.email ? (
              <AccountEmail
                email={account.email}
                busy={busy}
                onChange={() => {
                  setEmail("");
                  go({ name: "add-email" });
                }}
              />
            ) : null}
            <p className="account-note" role="status">
              {backupLine(backup)}
            </p>
            {waitingWhat ? (
              <div className="account-row">
                <p className="account-note">{MOVE_WORDS.row(waitingWhat)}</p>
                <button type="button" className="account-secondary" disabled={busy} onClick={moveSongs}>
                  {MOVE_WORDS.move}
                </button>
              </div>
            ) : null}
            <h3 className="account-section">Ways to sign in</h3>
            <ul className="account-ways">
              {account.ways.map((way) => {
                const method = SIGN_IN_METHODS.find((item) => item.kind === way.kind);
                return (
                  <li key={way.id}>
                    <span>
                      {method?.wayLabel ?? way.kind}
                      {way.detail ? ` (${way.detail})` : null}
                      <small>Added {added(way.createdAt)}</small>
                    </span>
                    <button
                      type="button"
                      className="account-secondary"
                      disabled={busy || onlyOne || !method}
                      title={onlyOne ? "Add another way before you remove this one" : undefined}
                      onClick={() => method && run(async () => setAccount(await method.remove(way.id)))}
                    >
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
            {browserNote}
            {usable.map((method) => {
              const label = method.addLabel(account.ways);
              return label ? (
                <button key={method.kind} type="button" className="account-secondary" disabled={busy} onClick={() => act(method.add)}>
                  {label}
                </button>
              ) : null;
            })}
            <div className="account-row">
              <button type="button" className="account-secondary" disabled={busy} onClick={() => askSignOut("/api/auth/sign-out")}>
                Sign out
              </button>
              <button type="button" className="account-secondary" disabled={busy} onClick={() => askSignOut("/api/auth/sign-out-everywhere")}>
                Sign out everywhere
              </button>
            </div>
            <button type="button" className="account-link" disabled={busy} onClick={() => go({ name: "delete" })}>
              Delete account
            </button>
          </>
        ),
      };
    },

    "sign-out": () => ({
      title: "Sign out?",
      body: (
        <>
          <p className="account-note">You will lose this account. It has no other way to sign back in.</p>
          <div className="account-row">
            <button type="button" className="account-primary" disabled={busy} onClick={() => go({ name: "account" })}>
              Keep
            </button>
            <button type="button" className="account-secondary" disabled={busy} onClick={() => step.name === "sign-out" && signOut(step.path)}>
              Sign out
            </button>
          </div>
        </>
      ),
    }),

    delete: () => ({
      title: "Delete account",
      body: (
        <form
          className="account-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (secret === "DELETE") deleteAccount();
          }}
        >
          <p className="account-note">This deletes your account and every way you sign in. You are signed out on every phone.</p>
          <p className="account-note">Songs and setlists you shared with a band stay with the band.</p>
          <p className="account-note">Your @name is held for 30 days. After that, someone else can take it.</p>
          {hasPassword ? currentField() : null}
          <label className="account-field" htmlFor={secretId}>
            Type DELETE to confirm
          </label>
          <input id={secretId} className="account-input" autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)} />
          <button type="submit" className="account-primary" disabled={busy || secret !== "DELETE" || (hasPassword && !current)}>
            Delete
          </button>
          <button type="button" className="account-link" disabled={busy} onClick={() => go({ name: "account" })}>
            Cancel
          </button>
        </form>
      ),
    }),
  };

  const { title, body } = screens[step.name]();

  return (
    <div className="account-backdrop" onClick={close}>
      <section ref={sheetRef} tabIndex={-1} className="account-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} data-step={step.name} onKeyDown={trapTab} onClick={(event) => event.stopPropagation()}>
        <header className="account-top">
          <h2 id={titleId}>{title}</h2>
          {locked ? null : (
            <button type="button" className="account-close" aria-label="Close" onClick={close}>
              ✕
            </button>
          )}
        </header>
        {invite && !account ? <p className="account-note">{invite}</p> : null}
        {locked === "wall" && unreached ? (
          <>
            <p className="account-error" role="alert">
              {MESSAGES.offline}
            </p>
            <button type="button" className="account-secondary" onClick={() => askConfig().then((reply) => reply && setConfig(reply))}>
              Try again
            </button>
          </>
        ) : null}
        {body}
        {locked === true && !account ? (
          <button type="button" className="account-secondary" disabled={busy} onClick={signedOutHere}>
            Sign out
          </button>
        ) : null}
        {error ? (
          <p className="account-error" role="alert">
            {error}
          </p>
        ) : null}
        {/* A 44 px hit box: the wall's screen keeps every control at 44 px (docs/cooks/signin-wall.md). */}
        <a className="account-privacy" href={PRIVACY_HREF} style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }}>
          Privacy: what we keep and why
        </a>
      </section>
    </div>
  );
}
