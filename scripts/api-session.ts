import { unstable_startWorker } from "wrangler";

export const TEST_ORIGIN = "https://app.test";
export const TEST_RP_ID = "app.test";
export const TEST_SECRET = "check-only-session-secret-0123456789abcdef";

type Json = Record<string, any>;

/** The Worker's test vars. `ACCOUNT_REQUIRED` is "1" by default, as in the test and production configs; a check passes `ACCOUNT_REQUIRED: ""` for a Worker with the setting off, and `SETLIST_GUESTS` works the same way. `extra` wins. */
export function apiVars(extra: Record<string, string> = {}): Record<string, string> {
  return { APP_ORIGIN: TEST_ORIGIN, RP_ID: TEST_RP_ID, RP_NAME: "Check", SESSION_SECRET: TEST_SECRET, ACCOUNT_REQUIRED: "1", SETLIST_GUESTS: "1", ...extra };
}

/** Starts the mls-rooms Worker under Miniflare with test vars (accounts required unless `extra` says `ACCOUNT_REQUIRED: ""`), and no saved state unless `persist` names a folder for it. */
export async function startApi(extra: Record<string, string> = {}, persist: string | false = false) {
  const vars = apiVars(extra);
  const worker = await unstable_startWorker({
    config: "worker/wrangler.jsonc",
    bindings: Object.fromEntries(Object.entries(vars).map(([name, value]) => [name, { type: "plain_text", value }])),
    dev: { server: { port: 0 }, inspector: false, persist, watch: false, logLevel: "error" },
  } as Parameters<typeof unstable_startWorker>[0]);
  await worker.ready;
  return { worker, base: String(await worker.url) };
}

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const unb64 = (text: string) => new Uint8Array(Buffer.from(text, "base64url"));
const utf8 = (text: string) => new TextEncoder().encode(text);
const sha256 = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

type CborValue = number | string | Uint8Array | Map<number | string, CborValue>;

function cbor(value: CborValue): Uint8Array {
  const head = (major: number, length: number) => {
    if (length < 24) return [(major << 5) | length];
    if (length < 256) return [(major << 5) | 24, length];
    return [(major << 5) | 25, length >> 8, length & 255];
  };
  if (typeof value === "number") return Uint8Array.from(value >= 0 ? head(0, value) : head(1, -1 - value));
  if (typeof value === "string") return Uint8Array.from([...head(3, utf8(value).length), ...utf8(value)]);
  if (value instanceof Uint8Array) return Uint8Array.from([...head(2, value.length), ...value]);
  const parts = [...value].flatMap(([key, item]) => [cbor(key), cbor(item)]);
  return Uint8Array.from([...head(5, value.size), ...parts.flatMap((part) => [...part])]);
}

/** WebCrypto signs ECDSA as 64-byte r||s. WebAuthn carries it as ASN.1 DER. */
function rawToDer(raw: Uint8Array): Uint8Array {
  const integer = (bytes: Uint8Array) => {
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
    const trimmed = bytes.slice(start);
    const body = trimmed[0] & 0x80 ? [0, ...trimmed] : [...trimmed];
    return [0x02, body.length, ...body];
  };
  const sequence = [...integer(raw.slice(0, 32)), ...integer(raw.slice(32))];
  return Uint8Array.from([0x30, sequence.length, ...sequence]);
}

const UP = 0x01;
const UV = 0x04;
const AT = 0x40;

export interface Tamper {
  origin?: string;
  rpId?: string;
  type?: string;
  flags?: number;
  challenge?: string;
  counter?: number;
  badSignature?: boolean;
}

/** A software passkey store: real P-256 keys, real attestation and assertion bytes, like a phone's authenticator. */
export class SoftAuthenticator {
  private readonly keys = new Map<string, { pair: CryptoKeyPair; userHandle: string; counter: number }>();
  private readonly origin = TEST_ORIGIN;
  private readonly rpId = TEST_RP_ID;

  private clientData(type: string, challenge: string, tamper: Tamper) {
    return utf8(JSON.stringify({ type: tamper.type ?? type, challenge: tamper.challenge ?? challenge, origin: tamper.origin ?? this.origin, crossOrigin: false }));
  }

  private async authData(flags: number, counter: number, tamper: Tamper, attested?: Uint8Array) {
    const counterBytes = [counter >>> 24, (counter >>> 16) & 255, (counter >>> 8) & 255, counter & 255];
    return Uint8Array.from([...(await sha256(utf8(tamper.rpId ?? this.rpId))), tamper.flags ?? flags, ...counterBytes, ...(attested ?? [])]);
  }

  async create(options: Json, tamper: Tamper = {}) {
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const id = crypto.getRandomValues(new Uint8Array(32));
    const cose = cbor(new Map<number, CborValue>([[1, 2], [3, -7], [-1, 1], [-2, unb64(jwk.x!)], [-3, unb64(jwk.y!)]]));
    const attested = Uint8Array.from([...new Uint8Array(16), id.length >> 8, id.length & 255, ...id, ...cose]);
    const authData = await this.authData(UP | UV | AT, tamper.counter ?? 0, tamper, attested);
    const attestationObject = cbor(new Map<string, CborValue>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
    this.keys.set(b64(id), { pair, userHandle: options.user.id, counter: tamper.counter ?? 0 });
    return { id: b64(id), clientDataJSON: b64(this.clientData("webauthn.create", options.challenge, tamper)), attestationObject: b64(attestationObject) };
  }

  /** Signs a sign-in challenge with the newest passkey, or the one named by `id`. */
  async get(options: Json, tamper: Tamper = {}, id = [...this.keys.keys()].at(-1)!) {
    const key = this.keys.get(id)!;
    if (tamper.counter !== undefined) key.counter = tamper.counter;
    const authenticatorData = await this.authData(UP | UV, key.counter, tamper);
    const clientDataJSON = this.clientData("webauthn.get", options.challenge, tamper);
    const signed = Uint8Array.from([...authenticatorData, ...(await sha256(clientDataJSON))]);
    if (tamper.badSignature) signed[0] ^= 1;
    const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.pair.privateKey, signed));
    return { id, clientDataJSON: b64(clientDataJSON), authenticatorData: b64(authenticatorData), signature: b64(rawToDer(raw)), userHandle: key.userHandle };
  }

  get ids() {
    return [...this.keys.keys()];
  }
}

/** One phone's browser: keeps the session cookie the API sets and sends the app's Origin. */
export class Phone {
  cookie = "";
  lastSetCookie: string | null = null;
  readonly base: string;
  readonly authenticator: SoftAuthenticator;

  constructor(base: string, authenticator = new SoftAuthenticator()) {
    this.base = base;
    this.authenticator = authenticator;
  }

  async call(path: string, body?: Json, headers: Record<string, string> = {}) {
    const response = await fetch(new URL(path, this.base), {
      method: body === undefined ? "GET" : "POST",
      headers: { ...(body === undefined ? {} : { "content-type": "application/json", origin: TEST_ORIGIN }), ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.lastSetCookie = response.headers.get("set-cookie");
    const pair = this.lastSetCookie?.split(";")[0];
    if (pair) this.cookie = pair.endsWith("=") ? "" : pair;
    return { status: response.status, body: (await response.json()) as Json };
  }

  async createAccount(name: string, tamper: Tamper = {}) {
    const { body } = await this.call("/api/auth/passkey/create/options", { name });
    return this.call("/api/auth/passkey/create/finish", await this.authenticator.create(body.options, tamper));
  }

  async signIn(tamper: Tamper = {}) {
    const { body } = await this.call("/api/auth/passkey/sign-in/options", {});
    return this.call("/api/auth/passkey/sign-in/finish", await this.authenticator.get(body.options, tamper));
  }

  socketUrl(room: string) {
    return new URL(`/api/rooms/${room}`, this.base).href.replace(/^http/, "ws");
  }
}

export type Reply = Awaited<ReturnType<Phone["call"]>>;

/** The reply's body, or an error that names `what` and shows the refusal. */
export function ok(reply: Reply, what: string): Json {
  if (reply.status !== 200) throw new Error(`${what} (${reply.status} ${JSON.stringify(reply.body)})`);
  return reply.body;
}

/** A random id in the shape the phone makes one: `gig_` or `pass_` and 16 random bytes. */
export const newId = (kind: "gig" | "pass") => `${kind}_${b64(crypto.getRandomValues(new Uint8Array(16)))}`;

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** A dead socket is given up on after this long. Nothing waits it out when the Worker answers. */
const SOCKET_WAIT_MS = 10_000;

/** One phone's socket in a room, keeping every message it hears and how it closed. */
export class Sock {
  readonly heard: Json[] = [];
  closed: { code: number; reason: string } | null = null;
  readonly ws: WebSocket;
  private pings = 0;

  constructor(phone: Phone, room: string) {
    this.ws = new WebSocket(phone.socketUrl(room), { headers: { origin: TEST_ORIGIN, cookie: phone.cookie } } as unknown as string[]);
    this.ws.addEventListener("message", (event) => {
      if (event.data !== "beat") this.heard.push(JSON.parse(String(event.data)) as Json);
    });
    this.ws.addEventListener("close", (event) => (this.closed = { code: event.code, reason: event.reason }));
  }

  send(message: object | string) {
    this.ws.send(typeof message === "string" ? message : JSON.stringify(message));
  }

  async hear(match: (message: Json) => boolean, what: string, from = 0): Promise<Json> {
    for (const end = Date.now() + SOCKET_WAIT_MS; Date.now() < end; await pause(5)) {
      const found = this.heard.slice(from).find(match);
      if (found) return found;
      if (this.closed) break;
    }
    throw new Error(`never heard ${what} (heard ${JSON.stringify(this.heard.slice(from).map((message) => message.kind))}, closed ${JSON.stringify(this.closed)})`);
  }

  /** How the Room closed this socket. The local proxy waits for the phone's half of a close, so this answers it. */
  async closing(what: string): Promise<{ code: number; reason: string }> {
    for (const end = Date.now() + SOCKET_WAIT_MS; Date.now() < end; await pause(5)) {
      if (this.closed) return this.closed;
      if (this.ws.readyState >= WebSocket.CLOSING) this.ws.close();
    }
    throw new Error(`${what}: the socket is still open`);
  }

  /** Returns once the Room has handled everything sent before this, and everything it sent here first has arrived: the Room answers a clock ping in turn. */
  async caughtUp(): Promise<void> {
    const n = (this.pings += 1);
    this.send({ kind: "time", n, t0: 0 });
    await this.hear((message) => message.kind === "time" && message.n === n, "its clock ping answered");
  }

  /** Joins the gig the way the phone does, then asks for the room's copy of its state. */
  async join(gigId: string): Promise<this> {
    await this.hear((message) => message.kind === "hello", "the hello");
    this.send({ kind: "join-gig", gigId });
    await this.hear((message) => message.kind === "gig" && message.gigId === gigId, "the join answered");
    this.send({ kind: "gig-state", gigId });
    await this.hear((message) => message.kind === "gig-state", "the room's copy");
    return this;
  }

  /** The gig's state this phone last heard. */
  get state(): Json {
    return this.heard.filter((message) => message.kind === "gig-state" && message.state).at(-1)?.state;
  }
}

export type Player = Phone & { name: string; userId: string };

/** A new account with a passkey, on a phone of its own. */
export async function playerOn(base: string, name: string): Promise<Player> {
  const phone = new Phone(base);
  const made = ok(await phone.createAccount(name), `${name} signs up`);
  return Object.assign(phone, { name, userId: made.account.userId as string });
}

/** The chart of one of the band's songs, as Ada shares it. */
export const chartOf = (title: string) => ({ chordpro: `{title: ${title}}\n{artist: The Late Shift}\n{key: G}\n{tempo: 100}\n{start_of_verse}\n[G]Play ${title}\n{end_of_verse}` });

const SONGS = ["Porch Light", "Cold Brew", "Harbor Bell"];

/** A band on the Worker at `base`: Ada its admin, Mo and Kit plain members, three charts, and the calls a Live session takes. */
export async function bandOn(base: string) {
  const ada = await playerOn(base, "Ada Lowe");
  const mo = await playerOn(base, "Mo Diaz");
  const kit = await playerOn(base, "Kit Lark");
  const bandId = ok(await ada.call("/api/bands/create", { name: "The Late Shift" }), "Ada makes the band").bandId as string;
  const invite = ok(await ada.call("/api/codes", { kind: "band", bandId }), "Ada's invite").code as string;
  const enter = async (who: Player) => ok(await who.call("/api/bands/join", { code: invite }), `${who.name} joins the band`);
  for (const who of [mo, kit]) await enter(who);
  const songIds: string[] = [];
  for (const title of SONGS) {
    songIds.push(ok(await ada.call("/api/bands/library/share-song", { bandId, song: chartOf(title), choice: "public", localId: null }, { "X-Song-Shape": "chordpro" }), `Ada shares ${title}`).songId);
  }
  const newSet = async (name: string) =>
    ok(await ada.call("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null }), `Ada shares ${name}`).setlistId as string;
  const gigCall = (who: Phone, what: string, gigId: string, more: Json = {}) => who.call(`/api/bands/gig/${what}`, { bandId, gigId, ...more });
  const goLive = async (who: Player, setlistId: string, lineup: Player[] = [who]) =>
    ok(
      await who.call("/api/bands/gig/go-live", { bandId, gigId: newId("gig"), setlistId, date: new Date().toISOString().slice(0, 10), lineup: lineup.map((one) => one.userId) }),
      `${who.name} goes live`,
    ).gig.gigId as string;
  /** The code on `who`'s Show code screen for a setlist. */
  const setCode = async (who: Player, setlistId: string) => ok(await who.call("/api/codes", { kind: "band-setlist", bandId, setlistId }), `${who.name}'s setlist code`).code as string;
  return { ada, mo, kit, bandId, songIds, enter, newSet, gigCall, goLive, setCode };
}

export type Band = Awaited<ReturnType<typeof bandOn>>;
