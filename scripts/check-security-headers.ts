import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import type { Duplex } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import { startApi, type Phone } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, readQr, settle } from "./app-page.ts";
import { builtSite } from "./build-cache.ts";
import { openSite } from "./chrome.ts";

/**
 * Security headers (VET2 D24): every page and API answer carries nosniff, X-Frame-Options DENY, a referrer rule and a
 * report-only Content-Security-Policy. The static half is the built site's _headers, read the way Cloudflare Pages reads it;
 * the Function half is onRequest imported from functions/api and functions/c with a fake env.API. The browser cases serve the
 * built folder from a front server that applies that _headers file and sends /api/ and /c/ through the real onRequest to a
 * local Worker, then boot the app in headless Chrome (`CHROME` names the browser). SECURITY_HEADERS_SHOTS names a folder for
 * screenshots. Paths come from fileURLToPath and path.join so the script runs on Windows and Linux.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const SHOTS = process.env.SECURITY_HEADERS_SHOTS;
const NAMES = ["x-content-type-options", "x-frame-options", "referrer-policy", "content-security-policy-report-only"];
/** Referrer rules that never send a path to another site. */
const REFERRER_RULES = new Set(["no-referrer", "same-origin", "strict-origin", "strict-origin-when-cross-origin"]);
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---- _headers, read the way Pages reads it ----

type Rule = { path: string; pattern: RegExp; headers: [string, string][]; detach: string[] };

/** Pages' _headers format: an unindented line is a path (`*` splat, `:name` placeholder), indented `Name: value` lines below it, `! Name` detaches. */
function parseHeaders(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    assert.ok(raw.length <= 2000, `_headers line ${index + 1} is ${raw.length} characters, over Pages' 2000`);
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      assert.ok(line.startsWith("/"), `_headers line ${index + 1} is a path on this site (read ${js(line)})`);
      const pattern = line
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/:[A-Za-z]\w*/g, "[^/]+");
      rules.push({ path: line, pattern: new RegExp(`^${pattern}$`), headers: [], detach: [] });
      continue;
    }
    const rule = rules.at(-1);
    assert.ok(rule, `_headers line ${index + 1} sits under a path`);
    if (line.startsWith("!")) {
      rule.detach.push(line.slice(1).trim().toLowerCase());
      continue;
    }
    const colon = line.indexOf(":");
    assert.ok(colon > 0, `_headers line ${index + 1} is Name: value (read ${js(line)})`);
    rule.headers.push([line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()]);
  }
  assert.ok(rules.length <= 100, `_headers has ${rules.length} rules, over Pages' 100`);
  return rules;
}

/** The headers Pages adds to a static file at `path`: every matching rule, a repeated name joined with ", ", detached names dropped. */
function headersFor(rules: Rule[], path: string): Map<string, string> {
  const found = new Map<string, string>();
  const detached = new Set<string>();
  for (const rule of rules.filter((each) => each.pattern.test(path))) {
    for (const [name, value] of rule.headers) found.set(name, found.has(name) ? `${found.get(name)}, ${value}` : value);
    for (const name of rule.detach) detached.add(name);
  }
  for (const name of detached) found.delete(name);
  return found;
}

/** The four rules, on any answer: `get` reads one header by its lower-case name. */
function assertSecured(get: (name: string) => string | null, what: string) {
  assert.equal(get("x-content-type-options"), "nosniff", `${what} has X-Content-Type-Options: nosniff`);
  const frame = get("x-frame-options");
  const blocking = get("content-security-policy");
  assert.ok(
    frame?.toUpperCase() === "DENY" || /frame-ancestors 'none'/.test(blocking ?? ""),
    `${what} refuses framing (X-Frame-Options read ${js(frame)})`,
  );
  const referrer = get("referrer-policy");
  assert.ok(REFERRER_RULES.has(referrer ?? ""), `${what} has a referrer rule that sends no path to other sites (read ${js(referrer)})`);
  const policy = get("content-security-policy-report-only");
  assert.ok(policy, `${what} has a Content-Security-Policy-Report-Only`);
  const directives = new Map(
    policy
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter((words) => words[0])
      .map((words) => [words[0], words.slice(1)]),
  );
  for (const name of ["default-src", "script-src", "object-src", "base-uri", "frame-ancestors"])
    assert.ok(directives.has(name), `${what}'s report-only CSP sets ${name} (read ${js(policy)})`);
  assert.deepEqual(directives.get("frame-ancestors"), ["'none'"], `${what}'s report-only CSP says frame-ancestors 'none'`);
  assert.ok(!/[a-z0-9-]+\.[a-z]{2,}|:\/\//i.test(policy), `${what}'s report-only CSP names no host or report address (read ${js(policy)})`);
  assert.equal(blocking, null, `${what} has no blocking Content-Security-Policy (report-only first)`);
}

// ---- the built site ----

const built = await builtSite(root, "check-security-headers");
const dist = built.dir;
const rulesFile = join(dist, "_headers");
const rules = (): Rule[] => {
  assert.ok(existsSync(rulesFile), "the built site has a _headers file (public/_headers)");
  return parseHeaders(readFileSync(rulesFile, "utf8"));
};
const staticHeaders = () => headersFor(rules(), "/");

await check("built headers: the built site's _headers gives every page nosniff, DENY, a referrer rule and the report-only CSP", async () => {
  const assets = readdirSync(join(dist, "assets")).filter((name) => /\.(js|css)$/.test(name));
  assert.ok(assets.length > 0, "the build has assets");
  const paths = [
    "/",
    "/index.html",
    "/sw.js",
    "/build.json",
    "/manifest.webmanifest",
    "/404.html",
    "/data/library.json",
    "/no/such/page",
    ...assets.map((name) => `/assets/${name}`),
  ];
  const parsed = rules();
  for (const path of paths) assertSecured((name) => headersFor(parsed, path).get(name) ?? null, `the static file ${path}`);
});

await check("the offline cache leaves _headers out: the build ships _headers and the built sw.js does not precache it", async () => {
  // wrangler's Pages upload never sends _headers as a file (IGNORE_LIST in wrangler-dist/cli.js), so /_headers answers 404 on Pages.
  assert.ok(existsSync(rulesFile), "the build ships _headers for Pages to read");
  const stamped = /const BUILD = (\{.*\});/.exec(readFileSync(join(dist, "sw.js"), "utf8"));
  assert.ok(stamped, "the built sw.js has its stamped BUILD line");
  const { files } = JSON.parse(stamped[1]) as { files: string[] };
  assert.ok(files.includes("index.html"), `the worker precaches index.html (${js(files)})`);
  assert.ok(
    !files.includes("_headers"),
    `the worker does not precache _headers, which Pages reads and never serves, so cache.addAll would fail the install (${js(files)})`,
  );
  for (const file of files) assert.ok(existsSync(join(dist, file)), `every precached file is in the build (${file})`);
});

// ---- the two Pages Functions ----

type OnRequest = (context: { request: Request; env: { API: { fetch: (request: Request) => Promise<Response> } } }) => Promise<Response> | Response;
const FUNCTIONS = ["api", "c"] as const;
const bundles = mkdtempSync(join(tmpdir(), "check-security-headers-"));
/** functions/<name>/[[path]].ts bundled by esbuild, as Pages bundles a Function (its imports carry no .ts extension), then imported. */
const loadFunction = async (name: (typeof FUNCTIONS)[number]) => {
  const out = join(bundles, `${name}.mjs`);
  await build({
    entryPoints: [join(root, "functions", name, "[[path]].ts")],
    bundle: true,
    format: "esm",
    platform: "neutral",
    outfile: out,
    logLevel: "silent",
  });
  return ((await import(`${pathToFileURL(out).href}?at=${Date.now()}`)) as { onRequest: OnRequest }).onRequest;
};
/** Calls the Function the way Pages does, with the Worker binding answering `reply`; gives back its answer and the requests the Worker saw. */
const callFunction = async (onRequest: OnRequest, request: Request, reply: () => Response) => {
  const seen: Request[] = [];
  const answer = await onRequest({ request, env: { API: { fetch: async (forwarded) => (seen.push(forwarded), reply()) } } });
  return { answer, seen };
};

await check("each Function response carries the same headers as the built _headers, and keeps the Worker's own", async () => {
  for (const name of FUNCTIONS) {
    const onRequest = await loadFunction(name);
    const request = new Request(`https://app.test/${name}/thing?x=1`, { headers: { origin: "https://app.test" } });
    const { answer, seen } = await callFunction(onRequest, request, () => {
      const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
      headers.append("set-cookie", "a=1; Path=/; HttpOnly");
      headers.append("set-cookie", "b=2; Path=/; HttpOnly");
      return new Response(js({ ok: true }), { status: 200, headers });
    });
    assert.equal(seen.length, 1, `functions/${name} calls the Worker once`);
    assert.equal(seen[0], request, `functions/${name} hands the Worker the request as it came`);
    assertSecured((header) => answer.headers.get(header), `a functions/${name} 200`);
    const expected = staticHeaders();
    for (const header of NAMES)
      assert.equal(answer.headers.get(header), expected.get(header) ?? null, `functions/${name} sends ${header} as the built _headers does`);
    assert.equal(answer.status, 200, `functions/${name} keeps the status`);
    assert.equal(await answer.text(), js({ ok: true }), `functions/${name} keeps the body`);
    assert.equal(answer.headers.get("content-type"), "application/json", `functions/${name} keeps the content type`);
    assert.equal(answer.headers.get("cache-control"), "no-store", `functions/${name} keeps cache-control`);
    assert.deepEqual(answer.headers.getSetCookie(), ["a=1; Path=/; HttpOnly", "b=2; Path=/; HttpOnly"], `functions/${name} keeps both cookies apart`);

    const moved = await callFunction(
      onRequest,
      request,
      () => new Response(null, { status: 302, headers: { location: "https://app.test/?open=band&code=x" } }),
    );
    assert.equal(moved.answer.status, 302, `a functions/${name} redirect stays a 302`);
    assert.equal(moved.answer.headers.get("location"), "https://app.test/?open=band&code=x", `and keeps its Location`);
    assertSecured((header) => moved.answer.headers.get(header), `a functions/${name} 302`);

    const own = await callFunction(
      onRequest,
      request,
      () => new Response("x", { status: 404, headers: { "referrer-policy": "no-referrer", "content-type": "text/html" } }),
    );
    assert.equal(own.answer.status, 404, `a functions/${name} 404 stays a 404`);
    assert.equal(own.answer.headers.get("referrer-policy"), "no-referrer", `a referrer rule the Worker set itself stays`);
    assert.equal(own.answer.headers.get("x-content-type-options"), "nosniff", `and the rest are added`);

    const empty = await callFunction(onRequest, request, () => new Response(null, { status: 204 }));
    assert.deepEqual([empty.answer.status, empty.answer.body], [204, null], `a functions/${name} 204 stays empty`);
  }
});

await check("a 101 or WebSocket response comes back untouched from each Function (same object), while a 200 from it gains the headers", async () => {
  for (const name of FUNCTIONS) {
    const onRequest = await loadFunction(name);
    const request = new Request(`https://app.test/api/rooms/r1`, { headers: { upgrade: "websocket" } });
    // The same route's plain answer is secured, so the untouched answers below are the guard at work, not a Function that adds nothing.
    const plain = await callFunction(onRequest, request, () => new Response("{}", { status: 200 }));
    assert.equal(plain.answer.headers.get("x-content-type-options"), "nosniff", `a functions/${name} 200 on the room path gains nosniff`);
    // Node's Response refuses status 101, so the switch answer is a Response whose status reads 101, as workerd's does.
    const switched = Object.defineProperty(new Response(null), "status", { value: 101 });
    const socketed = Object.assign(new Response(null, { status: 200 }), { webSocket: { accept() {} } });
    for (const [what, reply] of [
      ["status 101", switched],
      ["a webSocket", socketed],
    ] as const) {
      const { answer } = await callFunction(onRequest, request, () => reply);
      assert.equal(answer, reply, `functions/${name} returns the ${what} answer as the same object`);
      assert.equal(answer.headers.get("x-content-type-options"), null, `functions/${name} adds nothing to the ${what} answer`);
    }
  }
});

await check("each Function file loads straight into Node with no bundler, as check:codes and check:api import it, and still secures a 200", async () => {
  for (const name of FUNCTIONS) {
    const file = pathToFileURL(join(root, "functions", name, "[[path]].ts")).href;
    let onRequest: OnRequest;
    try {
      onRequest = ((await import(file)) as { onRequest: OnRequest }).onRequest;
    } catch (error) {
      throw new Error(`functions/${name} does not load in Node: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
    }
    const { answer } = await callFunction(onRequest, new Request(`https://app.test/${name}/x`), () => new Response("{}", { status: 200 }));
    assertSecured((header) => answer.headers.get(header), `a natively imported functions/${name} 200`);
  }
});

// ---- the app in headless Chrome, served with the headers ----

const seed = JSON.parse(readFileSync(join(root, "data", "library.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
const chart = (index: number, title: string): SongContent => {
  const song: Partial<SongContent & { id: number }> = { ...seed.songs[index], title };
  delete song.id;
  return song as SongContent;
};
type Reply = { status: number; body: Record<string, unknown> };
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};

let apiBase = "";
const functions = { api: await loadFunction("api"), c: await loadFunction("c") };
/** One answer the front server sent, as it went on the wire. */
const served: { path: string; status: number; headers: Record<string, string> }[] = [];

/** A /api/ or /c/ request goes through the real onRequest, with env.API forwarding to the local Worker. */
async function throughFunction(onRequest: OnRequest, request: IncomingMessage, response: ServerResponse, origin: string) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const method = request.method ?? "GET";
  const headers = new Headers();
  for (let i = 0; i < request.rawHeaders.length; i += 2)
    if (request.rawHeaders[i].toLowerCase() !== "host") headers.append(request.rawHeaders[i], request.rawHeaders[i + 1]);
  const url = new URL(request.url ?? "/", origin);
  const body = chunks.length && method !== "GET" && method !== "HEAD" ? Buffer.concat(chunks) : undefined;
  const incoming = new Request(url, { method, headers, body });
  const API = {
    fetch: (forwarded: Request) =>
      fetch(new URL(url.pathname + url.search, apiBase), { method: forwarded.method, headers: forwarded.headers, body, redirect: "manual" }),
  };
  const answer = await onRequest({ request: incoming, env: { API } });
  const out: Record<string, string | string[]> = {};
  answer.headers.forEach((value, name) => {
    if (!["set-cookie", "content-length", "content-encoding", "transfer-encoding", "connection"].includes(name)) out[name] = value;
  });
  const cookies = answer.headers.getSetCookie();
  if (cookies.length) out["set-cookie"] = cookies;
  served.push({ path: url.pathname, status: answer.status, headers: Object.fromEntries(answer.headers) });
  response.writeHead(answer.status, out);
  response.end(Buffer.from(await answer.arrayBuffer()));
}

/** Static files as Pages serves them: the built folder, with the built _headers applied; _headers itself is never served. */
function staticFile(path: string, response: ServerResponse) {
  const file = join(dist, path === "/" ? "index.html" : decodeURIComponent(path));
  // With no _headers in the build the server still serves, with no headers; the cases say what is missing.
  const headers = Object.fromEntries(existsSync(rulesFile) ? headersFor(rules(), path) : []);
  if (path !== "/_headers" && existsSync(file) && !file.endsWith(".partial")) {
    try {
      const body = readFileSync(file);
      served.push({ path, status: 200, headers });
      response.writeHead(200, { ...headers, "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      return response.end(body);
    } catch {
      // a folder: fall through to 404
    }
  }
  served.push({ path, status: 404, headers });
  response.writeHead(404, headers);
  response.end();
}

/** A socket upgrade goes on to the Worker as the bytes the browser sent (as scripts/chrome.ts bridges it), so the room socket is real. */
function bridge(request: IncomingMessage, socket: Duplex, head: Buffer) {
  const target = new URL(apiBase);
  const upstream = connect(Number(target.port), target.hostname, () => {
    const lines = [`${request.method} ${request.url} HTTP/1.1`];
    for (let i = 0; i < request.rawHeaders.length; i += 2)
      lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i].toLowerCase() === "host" ? target.host : request.rawHeaders[i + 1]}`);
    upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
}

let origin = "";
const front = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const handler = path.startsWith("/api/") ? functions.api : path.startsWith("/c/") ? functions.c : null;
  if (!handler) return staticFile(path, response);
  throughFunction(handler, request, response, origin).catch((error: Error) => {
    console.log(`     (front: ${path} failed: ${error.message})`);
    response.writeHead(502);
    response.end();
  });
});
front.on("upgrade", (request, socket, head) => (request.url?.startsWith("/api/") ? bridge(request, socket, head) : socket.destroy()));
await new Promise<void>((resolve) => front.listen(0, "127.0.0.1", resolve));
const address = front.address();
origin = `http://localhost:${typeof address === "object" && address ? address.port : 0}`;

const site = await openSite(root, "check-security-headers").catch((error: Error) => {
  console.log(`FAIL the browser checks could start: ${error.message.split("\n")[0]}`);
  failed += 1;
  return null;
});
const api = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = api.base;

try {
  if (site) {
    const app = await appPage(site);
    await site.send("Page.addScriptToEvaluateOnNewDocument", {
      // __csp is every CSP violation the page saw, with whether it was only reported or enforced.
      source: `window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => __csp.push({ directive: e.effectiveDirective, blocked: e.blockedURI, disposition: e.disposition, line: e.lineNumber }), true);`,
    });
    const waitFor = async (expression: string, what: string, ms = 15000) => {
      for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
      throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.href").catch(() => "?")}`);
    };
    const signInSheet = `document.querySelector(".account-sheet[data-step]")`;
    const atStep = (step: string) => waitFor(`${signInSheet}?.dataset.step === ${js(step)}`, `the ${step} screen`);
    /** The headers of a same-origin answer, read in the page the way the browser received them. */
    const pageHeaders = (path: string) =>
      site.evaluate<Record<string, string>>(
        `fetch(${js(path)}, { cache: "no-store", redirect: "manual" }).then((r) => Object.fromEntries(r.headers))`,
      );
    const inPage = (path: string, body?: object) =>
      site.evaluate<Reply>(
        `fetch(${js(path)}, ${body ? `{ method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }` : "{}"}).then(async (r) => ({ status: r.status, body: await r.json() }))`,
      );
    const violations = () => site.evaluate<{ directive: string; blocked: string; disposition: string; line: number }[]>("window.__csp");
    const reportOnly = async (what: string) => {
      const seen = await violations();
      assert.deepEqual(
        seen.filter((each) => each.disposition !== "report"),
        [],
        `${what}: every CSP violation is only reported (${js(seen)})`,
      );
      return seen;
    };
    const membersOf = async (who: Phone, bandId: string) =>
      (ok(await who.call("/api/bands/open", { bandId }), "the band").members as { name: string }[]).map((m) => m.name);

    const terry = await passwordPlayer(api.base, origin, "Terry Bass", "terrybass");
    const bandId = ok(await terry.call("/api/bands/create", { name: "The Low Tides" }), "Terry makes The Low Tides").bandId as string;
    const songId = ok(
      await terry.call("/api/bands/library/share-song", { bandId, song: chart(0, "Low Tide Opener"), choice: "public", localId: null }),
      "Terry shares a song",
    ).songId as string;
    const setlistId = ok(
      await terry.call("/api/bands/library/share-setlist", {
        bandId,
        name: "Harbor set",
        songIds: [songId],
        tags: [],
        choice: "public",
        localId: null,
      }),
      "Terry shares the Harbor set",
    ).setlistId as string;
    const invite = ok(await terry.call("/api/codes", { kind: "band", bandId }), "Terry's invite") as { code: string; link: string };
    assert.equal(invite.link, `${origin}/c/${invite.code}`, "the invite is a /c/ link on the served site");

    await check("boots with headers: the app loads, signs in and opens a gig while the report-only CSP blocks nothing", async () => {
      await site.send("Page.navigate", { url: `${origin}/#/songs` });
      // Re-pin (signin-wall-on): a new phone boots to the sign-in wall (accounts required), not the library; the headers are read the same.
      await waitFor(`${signInSheet}?.dataset.step === "start" && !${signInSheet}.querySelector(".account-close") && !document.querySelector(".shell-header")`, "the sign-in wall on boot");
      const home = served.find((each) => each.path === "/");
      assert.ok(home, "the page came from the front server");
      assertSecured((name) => home.headers[name] ?? null, "the page as served");
      const page = await pageHeaders("/");
      assertSecured((name) => page[name] ?? null, "the page as the browser received it");
      await waitFor(
        `window.__csp.some((each) => each.directive === "script-src-elem" && each.blocked === "inline")`,
        "the inline theme script's report-only violation",
      );
      assert.equal(
        await site.evaluate<string>("document.documentElement.dataset.theme"),
        "stage",
        "the inline theme script still ran: the theme is set",
      );
      await reportOnly("on boot");
      await waitFor(`navigator.serviceWorker.getRegistration().then((r) => !!r?.active)`, "the offline worker installed and active", 20000);

      await site.send("Page.navigate", { url: invite.link });
      await atStep("start");
      await app.click("New here? Create an account", signInSheet);
      await app.type("Your name (what bandmates see)", "Sam Rivera");
      await app.click("Sign in with Face ID or fingerprint", signInSheet);
      // Re-pin (signin-wall-on): the invite opened on the wall, whose sheet closes itself after Create; the nudge shows only on an open sheet.
      await waitFor(`!${signInSheet} || ${signInSheet}.dataset.step === "nudge"`, "the nudge or the sheet closed after Create");
      if (await site.evaluate<boolean>(`${signInSheet}?.dataset.step === "nudge"`)) await app.click("Not now", signInSheet);
      await waitFor(`document.querySelector(".band-page .bands-notice")?.textContent === "You joined The Low Tides."`, "You joined The Low Tides.");
      assert.ok((await membersOf(terry, bandId)).includes("Sam Rivera"), "Sam signed in and joined on the server");
      const sam = ok(await inPage("/api/me"), "Sam's account").account as { userId: string };
      const apiAnswer = await pageHeaders("/api/me");
      assertSecured((name) => apiAnswer[name] ?? null, "an /api/ answer as the browser received it");

      const planned = ok(
        await terry.call("/api/bands/gig/plan", {
          bandId,
          setlistId,
          name: "Friday at the Elks",
          date: new Date().toLocaleDateString("en-CA"),
          lineup: [terry.userId, sam.userId],
          leader: terry.userId,
        }),
        "Terry plans Friday at the Elks",
      );
      const gig = (planned.gig as { gigId: string }).gigId;
      await site.send("Page.navigate", { url: `${origin}/?gig=1#/gig/${bandId}/${gig}` });
      await waitFor(
        `!!document.querySelector(${js(`.gig-view[data-gig="${gig}"]`)}) && document.querySelector(".gig-view h2")?.textContent === "Friday at the Elks"`,
        "the gig card",
      );

      const widths = [360, 390, 768, 1024, 1280];
      if (SHOTS) mkdirSync(SHOTS, { recursive: true });
      for (const theme of ["day", "stage"]) {
        for (const width of widths) {
          await site.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 820 });
          await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await settle(300);
          const wide = await site.evaluate<number>("document.documentElement.scrollWidth");
          assert.ok(wide <= width, `the gig at ${width} px in ${theme} has no sideways scroll (${wide})`);
          if (SHOTS)
            writeFileSync(
              join(SHOTS, `gig-${theme}-${width}.png`),
              Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"),
            );
        }
      }
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      const seen = await reportOnly("through sign-in and the gig");
      assert.deepEqual(await app.errors(), [], "no page errors");
      console.log(`     CSP reports seen: ${js([...new Set(seen.map((each) => `${each.directive} ${each.blocked}`))])}`);
    });

    await check("share link (/c/...) and the QR landing page keep working with the headers", async () => {
      const shared = await fetch(invite.link, { redirect: "manual" });
      assert.equal(shared.status, 302, "a whole share link still goes on to the app");
      assertSecured((name) => shared.headers.get(name), "a share link's redirect");
      const trio = ok(await inPage("/api/bands/create", { name: "Sam's Trio" }), "Sam makes a band").bandId as string;
      await site.send("Page.navigate", { url: `${origin}/?qr=1#/band/${trio}` });
      await waitFor(`!!document.querySelector(${js(`.band-page[data-band="${trio}"] .band-tabs`)})`, "Sam's band page");
      await app.click("Show as QR", `document.querySelector(".band-page")`);
      await waitFor(`!!document.querySelector(".band-page .codes-qr svg")`, "the QR code");
      const scanned = readQr(await site.evaluate<string>(`document.querySelector(".codes-qr").innerHTML`));
      assert.ok(scanned.startsWith(`${origin}/c/`), `the QR holds a /c/ link on the served site (${scanned})`);

      const landed = await fetch(scanned, { redirect: "manual" });
      assert.equal(landed.status, 302, "the scanned link still goes on to the app");
      assert.ok(landed.headers.get("location")?.startsWith(`${origin}/`), `to this site (${landed.headers.get("location")})`);
      assertSecured((name) => landed.headers.get(name), "the scanned link's redirect");
      const mike = await passwordPlayer(api.base, origin, "Mike Keys", "mikekeys");
      ok(await mike.call("/api/bands/join", { code: scanned.slice(`${origin}/c/`.length) }), "another phone joins with the scanned code");
      assert.ok((await membersOf(mike, trio)).includes("Mike Keys"), "Mike is in Sam's Trio");

      const cut = `${origin}/c/${invite.code.slice(0, -6)}`;
      const refused = await fetch(cut, { redirect: "manual" });
      assert.equal(refused.status, 404, "a link cut short keeps its 404");
      assert.match(refused.headers.get("content-type") ?? "", /^text\/html/, "and gets a page");
      assertSecured((name) => refused.headers.get(name), "the /c/ landing page");
      await site.send("Page.navigate", { url: cut });
      await waitFor(`document.body.textContent.includes("This code doesn't work")`, "the landing page's headline");
      await waitFor(`[...document.querySelectorAll("a")].some((a) => /^Open /.test(a.textContent.trim()))`, "Open the app on the landing page");
      await site.evaluate(`[...document.querySelectorAll("a")].find((a) => /^Open /.test(a.textContent.trim())).click()`);
      await app.library();
      await reportOnly("on the share link and landing page");
      assert.deepEqual(await app.errors(), [], "no page errors");
    });
  }
} finally {
  await site?.close();
  await api.worker.dispose();
  front.close();
  await built.release();
  rmSync(bundles, { recursive: true, force: true });
}

if (failed) {
  console.log(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("all security header checks passed");
