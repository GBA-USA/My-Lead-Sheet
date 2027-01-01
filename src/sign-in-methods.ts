import { normalizeHandle } from "./handle";
import { fromBase64Url, newSalt, passwordKey, toBase64Url } from "./password";

export type WayKind = "passkey" | "google" | "password";

export interface Way {
  kind: WayKind;
  id: string;
  /** The connected address, for Google. */
  detail?: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface Account {
  userId: string;
  handle: string;
  displayName: string;
  /** The confirmed address, or null. An older Worker leaves it out. */
  email?: string | null;
  ways: Way[];
}

export interface SignedIn {
  account: Account;
}

/**
 * A refusal from the API (`{error}` with its status), or `offline` when the request never got an answer. `waitMs` comes with password waits.
 * `accountRequired` comes with the `401` of `GET /api/me` from a Worker that has the setting; undefined from an older one.
 */
export class ApiError extends Error {
  constructor(
    readonly reason: string,
    readonly status = 0,
    readonly waitMs = 0,
    readonly accountRequired?: boolean,
  ) {
    super(reason);
  }
}

export async function api<T>(path: string, body?: object, send: (input: string, init: RequestInit) => Promise<Response> = fetch): Promise<T> {
  let response: Response;
  try {
    response = await send(path, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      headers: body === undefined ? { "X-Song-Shape": "chordpro" } : { "content-type": "application/json", "X-Song-Shape": "chordpro" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (caught) {
    throw caught instanceof ApiError ? caught : new ApiError("offline");
  }
  const reply = (await response.json().catch(() => ({}))) as { error?: string; waitMs?: number; accountRequired?: unknown };
  if (!response.ok) throw new ApiError(reply.error ?? "offline", response.status, reply.waitMs, typeof reply.accountRequired === "boolean" ? reply.accountRequired : undefined);
  return reply as T;
}

/**
 * What this server offers, from `GET /api/auth/config`. Google stays hidden until the Worker has a Google client, and passwords until it has a pepper.
 * `email` says whether it sends mail: email sign-up, reset and the account's address show only when it is true, and an older Worker leaves it out.
 * `previewOpen` is only there on a Preview server that gives each signed-out phone its own account with no sign-in.
 * `accountRequired` says whether the server walls a phone with no account; an older Worker leaves it out.
 */
export interface AuthConfig {
  google: boolean;
  password: boolean;
  email?: boolean;
  accountRequired?: boolean;
  previewOpen?: true;
}

export const enterPreview = () => api<SignedIn>("/api/preview-enter", {});

/** A sheet screen a way opens when it needs typing first, instead of finishing in one tap. */
export type FormStep = "password" | "make-password" | "set-password";

export type Action<Args extends unknown[]> = ((...args: Args) => Promise<SignedIn>) | FormStep;

/** What the server asks for before a way to sign in is added or removed: the `currentKey` of an account with a password, else nothing (it checks how recent the sign-in is). */
export type Proof = { currentKey?: string };

/**
 * One way to sign in. The sign-in and create screens show a button per entry, and Ways to sign in
 * lists the account's ways by `kind`.
 */
export interface SignInMethod {
  kind: WayKind;
  label: string;
  /** The create screen's button, where it differs from `label`. */
  createLabel?: string;
  wayLabel: string;
  /** Shown under this way's button on the sign-in screen. */
  note?: string;
  offered(config: AuthConfig): boolean;
  /** False in browsers that can't do this way, such as in-app browsers. */
  works(): boolean;
  signIn: Action<[]>;
  create: Action<[displayName: string]>;
  /** The account screen's button for this way, or null when there is nothing to add. */
  addLabel(ways: Way[]): string | null;
  add: Action<[proof: Proof]>;
  remove(id: string, proof: Proof): Promise<Account>;
}

/** The server's creation options: the same fields, with base64url text where WebAuthn wants bytes. */
type CreationJson = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & {
  challenge: string;
  user: { id: string; name: string; displayName: string };
  excludeCredentials: { type: "public-key"; id: string }[];
};

const creationOptions = (options: CreationJson): PublicKeyCredentialCreationOptions => ({
  ...options,
  challenge: fromBase64Url(options.challenge),
  user: { ...options.user, id: fromBase64Url(options.user.id) },
  excludeCredentials: options.excludeCredentials.map((item) => ({ ...item, id: fromBase64Url(item.id) })),
});

/** The page is not on `host`, the passkey's site, or a subdomain of it. WebAuthn refuses passkeys anywhere else. */
export class WrongAddress extends Error {
  constructor(readonly host: string) {
    super("wrong-address");
  }
}

async function askPhone<T>(rpId = location.hostname, ask: () => Promise<T>): Promise<T> {
  const here = location.hostname;
  if (here !== rpId && !here.endsWith(`.${rpId}`)) throw new WrongAddress(rpId);
  try {
    return await ask();
  } catch (error) {
    throw error instanceof DOMException && error.name === "SecurityError" ? new WrongAddress(rpId) : error;
  }
}

async function makePasskey(path: string, body: object) {
  const { options } = await api<{ options: CreationJson }>(`${path}/options`, body);
  const credential = (await askPhone(options.rp.id, () => navigator.credentials.create({ publicKey: creationOptions(options) }))) as PublicKeyCredential;
  const response = credential.response as AuthenticatorAttestationResponse;
  return api<SignedIn>(`${path}/finish`, { id: credential.id, clientDataJSON: toBase64Url(response.clientDataJSON), attestationObject: toBase64Url(response.attestationObject) });
}

const passkey: SignInMethod = {
  kind: "passkey",
  label: "Sign in with Face ID or fingerprint",
  wayLabel: "Face ID or fingerprint",
  offered: () => true,
  works: () => typeof PublicKeyCredential === "function" && !!navigator.credentials,
  create: (displayName) => makePasskey("/api/auth/passkey/create", { name: displayName }),
  async signIn() {
    const { options } = await api<{ options: Omit<PublicKeyCredentialRequestOptions, "challenge"> & { challenge: string } }>("/api/auth/passkey/sign-in/options", {});
    const credential = (await askPhone(options.rpId, () => navigator.credentials.get({ publicKey: { ...options, challenge: fromBase64Url(options.challenge) } }))) as PublicKeyCredential;
    const response = credential.response as AuthenticatorAssertionResponse;
    return api<SignedIn>("/api/auth/passkey/sign-in/finish", {
      id: credential.id,
      clientDataJSON: toBase64Url(response.clientDataJSON),
      authenticatorData: toBase64Url(response.authenticatorData),
      signature: toBase64Url(response.signature),
      ...(response.userHandle ? { userHandle: toBase64Url(response.userHandle) } : {}),
    });
  },
  addLabel: () => "+ Add another phone",
  add: (proof) => makePasskey("/api/auth/passkey/add", proof),
  remove: async (id, proof) => (await api<SignedIn>("/api/me/remove-passkey", { id, ...proof })).account,
};

/** Google refuses sign-in inside apps' built-in browsers (its "disallowed_useragent" error), so those are sent to Safari or Chrome. */
const IN_APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|Twitter|LinkedInApp|; wv\)/;

/** Goes to Google. The Worker sends the phone back to the app with `?google=` and the outcome, so this never resolves. */
async function goToGoogle(body: { intent: "sign-in" | "link"; name?: string } & Proof): Promise<SignedIn> {
  const { url } = await api<{ url: string }>("/api/auth/google/start", body);
  location.assign(url);
  return new Promise(() => {});
}

const google: SignInMethod = {
  kind: "google",
  label: "Continue with Google",
  wayLabel: "Google",
  note: "New here? This makes a new account. Already have one? Sign in another way, then connect Google in Settings.",
  offered: (config) => config.google,
  works: () => !IN_APP_BROWSER.test(navigator.userAgent),
  signIn: () => goToGoogle({ intent: "sign-in" }),
  create: (name) => goToGoogle({ intent: "sign-in", name }),
  addLabel: (ways) => (ways.some((way) => way.kind === "google") ? null : "+ Connect Google"),
  add: (proof) => goToGoogle({ intent: "link", ...proof }),
  remove: async (id, proof) => (await api<SignedIn>("/api/me/remove-google", { id, ...proof })).account,
};

const password: SignInMethod = {
  kind: "password",
  label: "Sign in with a password",
  createLabel: "Make a password",
  wayLabel: "Password",
  offered: (config) => config.password,
  works: () => !!globalThis.crypto?.subtle,
  signIn: "password",
  create: "make-password",
  addLabel: (ways) => (ways.some((way) => way.kind === "password") ? "Change password" : "+ Add a password"),
  add: "set-password",
  remove: async (id, proof) => (await api<SignedIn>("/api/me/remove-password", { id, ...proof })).account,
};

export const SIGN_IN_METHODS: readonly SignInMethod[] = [passkey, google, password];

export async function signInWithPassword(handle: string, typed: string): Promise<SignedIn> {
  const { salt } = await api<{ salt: string }>("/api/auth/password/salt", { handle: normalizeHandle(handle) });
  return api<SignedIn>("/api/auth/password/sign-in", { handle: normalizeHandle(handle), key: await passwordKey(typed, salt) });
}

export async function createWithPassword(name: string, handle: string, typed: string): Promise<SignedIn> {
  const salt = newSalt();
  return api<SignedIn>("/api/auth/password/create", { name, handle: normalizeHandle(handle), salt, key: await passwordKey(typed, salt) });
}

/**
 * The phone's key for the account's current password, made with the salt the stored password uses (the same
 * `POST /api/auth/password/salt` answer sign-in reads). The server checks it before a password change, a change to the ways to sign in, or account delete.
 */
export async function currentKey(handle: string, typed: string): Promise<string> {
  const { salt } = await api<{ salt: string }>("/api/auth/password/salt", { handle: normalizeHandle(handle) });
  return passwordKey(typed, salt);
}

/** Sets or changes the password. Changing one needs the current password (`current`); every other phone is signed out. */
export async function setPassword(typed: string, current?: { handle: string; typed: string }): Promise<SignedIn> {
  const salt = newSalt();
  const proof = current ? { currentKey: await currentKey(current.handle, current.typed) } : {};
  return api<SignedIn>("/api/me/password", { salt, key: await passwordKey(typed, salt), ...proof });
}
