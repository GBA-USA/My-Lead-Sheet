## HANDOFF
GOAL: Pages and API responses carry nosniff, clickjacking protection and a referrer rule, and a Content-Security-Policy runs in report-only mode first.
DECIDED: Opus high (Worker data path and public/; hard gate). Terry's rule: keep security light while building, so this is headers only, no behavior change. CSP is Content-Security-Policy-Report-Only because index.html has an inline theme script. HSTS only if the deploy path serves HTTPS only (read, then decide, say why). Never wrap or re-create a 101/WebSocket response (band chat goes through /api/rooms/<id>); no report-uri with a hard-coded domain (check:portable).
REJECTED: a blocking CSP; touching Cloudflare Access or any Access policy; any Live deploy; text/plain API handling (CAN'T TELL, left alone).
Ruled out: functions/ business logic; the check named check:headers (that one is about text size, not HTTP headers).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET2 D24 (C P2-20), re-read at your start head: no public/_headers; Preview HEAD showed only referrer-policy; functions/api/[[path]].ts and functions/c/[[path]].ts proxy the Worker; Pages _headers does not apply to Function responses, so set them in code too.
NEEDS TERRY: none.
Decisions locked (planning grill): none needed (Terry go, Dec 13 1:01 AM ET, pt1718u).
Context budget: 200K
Changes: adds public/_headers and header lines on the two Pages Functions' responses; nothing the player sees changes.

# security-headers: report

Branch `cook/security-headers`, off `origin/mls-int-20261113` at 367f40d. Commits: 9ea5d9a (the check and its package.json
line, red at base), f2ae1f4 (the headers), then this paperwork. Laptop cook (Windows, Edge as `CHROME`). Nothing pushed or
deployed, no wrangler CLI, no Access change.

`/pstack:poteto-mode`: the Skill tool refused it ("cannot be used with Skill tool due to disable-model-invocation"; only
the user can start it). I worked the brief without it.

## What changed

| File | Change |
|---|---|
| `public/_headers` (new) | `/*`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Content-Security-Policy-Report-Only: …` |
| `functions/api/[[path]].ts` | exports `SECURITY_HEADERS` (the same four) and `withSecurityHeaders(response)`; `onRequest` returns `withSecurityHeaders(await env.API.fetch(request))` |
| `functions/c/[[path]].ts` | its own `SECURITY_HEADERS` and `withSecurityHeaders`, the same four headers and the same 101 guard, and it wraps its answer the same way. Fix round 1 changed this: the first version imported them from `../api/[[path]]`, and that broke check:codes (see "Fix round 1") |
| `vite.config.ts` | **one line outside the owned files**: `"_headers"` added to `NOT_PRECACHED` (see below) |
| `scripts/check-security-headers.ts` (new) + `package.json` (one line) | `check:security-headers` |
| `reports/security-headers/` | this report, FIX-PROOF.txt, mutate.mjs and its results, shots/, proof/ logs |

`withSecurityHeaders`:
- Returns a `status === 101` or `webSocket` answer as the same object, untouched, so band chat on `/api/rooms/<id>` is never re-created.
- Otherwise builds `new Response(response.body, response)` (a Worker fetch answer's headers are immutable). That keeps the
  status, the Location header and every Set-Cookie.
- Adds each of the four headers only if the Worker did not set it itself.

No business logic changed.

### Owned-files exception: vite.config.ts, one line

`stampServiceWorker` in vite.config.ts writes every file in `dist/` into sw.js's precache list, and sw.js installs with
`cache.addAll` (public/sw.js:13), which fails the whole install if one file does not answer 200. Adding `public/_headers`
puts `dist/_headers` in that list. Cloudflare Pages reads `_headers` at deploy and does not serve it as a file, so on the
Preview every new service worker's install would fail: no offline cache, no update.

Evidence from the deploy tool in this repo (wrangler 4.162.0):
- `node_modules/wrangler/wrangler-dist/cli.js:302528-302532`: the Pages asset upload's `IGNORE_LIST` names `_headers`, `_redirects`, `_worker.js` and `_routes.json`.
- `cli.js:303078`: `_headers` goes up only as a separate config form field.

So `/_headers` is never a served file on Pages, and it answers 404. That would be a player-visible change,
against the brief's "nothing the player sees changes". The brief's owned files leave no other place to fix it, so I added
`"_headers"` to `NOT_PRECACHED`, one line.

Proof that it bites:
- check case "the offline cache leaves _headers out".
- Mutation M5 removes the line. That case goes red, and so does "boots with headers": the front server answers 404 for
  `/_headers` as Pages does, and the offline worker never becomes active.

The brief's two rules conflict here: "touch only these" and "nothing the player sees changes". No owned file can keep
`_headers` out of the precache list: sw.js and vite.config.ts are both unowned, and only `functions/api` and `functions/c`
are owned, so no Function can serve `/_headers`. The line is forced by the brief's own pass condition, so I kept it,
logged here as an owned-files exception. If the CoS prefers, the line can move to a follow-up brief. Without it this branch
should not reach the Preview.

### HSTS: not added

The repo has two deploy paths:
- `.github/workflows/pages.yml` deploys `dist/` to **GitHub Pages**, which ignores `_headers` entirely.
- The Cloudflare Pages Preview, which runs `functions/`, is deployed from outside the repo. Nothing in the repo
  (worker/wrangler.jsonc keeps `APP_ORIGIN` empty, no Pages config) shows a custom domain, or that it serves HTTPS only.

`*.pages.dev` sits under `.dev`, which browsers already HSTS-preload, so the header adds nothing there. On an unknown
custom domain it could lock visitors out for its max-age if HTTP is ever needed. CAN'T TELL that the deploy path is
HTTPS-only, so no HSTS, per the brief's rule.

### The CSP

`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`

- Report-only. No `report-uri` or `report-to`, so it names no host (check:portable stays green, and the check asserts no host).
  Violations show only in the browser console. A report endpoint is a later decision.
- `src/` loads nothing from another origin. Google sign-in is a top-level navigation, which CSP does not govern here.
- In the boot run (load, sign-up, band link, gig, five widths × two themes), the browser reported exactly one violation:
  `script-src-elem inline`, the inline theme script in index.html. That is the expected one, and the theme still applied.
- Clickjacking protection comes from `X-Frame-Options: DENY`, which is enforced. `frame-ancestors 'none'` in a report-only
  policy only reports, and a blocking CSP is rejected. Nothing in `src/` or `scripts/` frames the app.

## Required test cases (`check:security-headers`)

The check builds the app once (scripts/build-cache.ts) and reads `dist/_headers` with a parser for Pages' format: path
lines, `*` splat, `:name`, `! Name` detach, a repeated name joined with ", ", and Pages' limits of 2,000 characters per line
and 100 rules. It never reads source strings.

The Function cases bundle each `functions/<name>/[[path]].ts` with esbuild, as Pages does, import `onRequest`, and pass a
fake `env.API`.

The browser cases serve `dist/` from a front server, open the app in headless Chrome through it, and run a real local Worker
(`startApi`, Miniflare through wrangler's library, as every Worker check does).
- Static files get the headers from the built `_headers`. `/_headers` itself answers 404.
- `/api/` and `/c/` go through the real `onRequest` with `env.API` pointed at the local Worker.
- Socket upgrades are bridged to the Worker byte for byte, as scripts/chrome.ts does. A real 101 cannot pass through a
  Node `Response`, so the 101 rule is proven by the Function case instead.

| Case | Red on base code (final check text) | Green on the branch code (×3) |
|---|---|---|
| **built headers**: every built path (`/`, `/index.html`, `/sw.js`, `/build.json`, `/manifest.webmanifest`, `/404.html`, `/data/library.json`, an unknown path, every `/assets/*.js\|css`) gets nosniff, DENY, a referrer rule that sends no path cross-site, and a report-only CSP with `default-src`, `script-src`, `object-src`, `base-uri`, `frame-ancestors 'none'`, no host, and no blocking CSP | FAIL "the built site has a _headers file" | ok ×3 |
| the offline cache leaves _headers out: the build ships `_headers` and the built sw.js lists index.html, never `_headers`, and only files that exist | FAIL "the build ships _headers for Pages to read" | ok ×3 |
| each Function response carries the same headers as the built _headers, and keeps the Worker's own. For both Functions: the Worker sees the same Request object, and the four headers equal the built `/` values. The 200 keeps its status, body, content type, cache-control and two separate cookies. A 302 keeps its Location. A Worker-set `Referrer-Policy: no-referrer` stays. A 204 stays empty. | FAIL "a functions/api 200 has X-Content-Type-Options: nosniff" | ok ×3 |
| a 101 or WebSocket response comes back untouched from each Function (same object, no header added), while a 200 from the same route gains the headers | FAIL "a functions/api 200 on the room path gains nosniff" | ok ×3 |
| **boots with headers**. Load `/#/songs`: the page as served and as fetched in the browser has the four headers, the inline theme script raises a report-only violation and still sets the theme, and the offline worker installs and turns active. Then a signed-out Terry invite (`/c/…`): create an account with the virtual passkey, "You joined The Low Tides.", Sam is a member on the server, and `/api/me` in the browser has the four headers. Terry plans a gig with Sam in the lineup, and the gig card opens with its name. Five widths × two themes show no sideways scroll. Every violation is `disposition: "report"`, and there are no page errors. | FAIL "the page as served has X-Content-Type-Options: nosniff" | ok ×3 |
| share link (/c/...) and the QR landing page keep working with the headers. A share link answers 302 with the headers. Sam's band page shows its QR, which decodes (jsQR, from the drawn squares) to a `/c/` link on this site. That link answers 302 to this site with the headers, and another phone joins with it. A cut-short link gets the 404 landing page (HTML) with the headers and "This code doesn't work"; its Open link goes back to the app. No blocked violations and no page errors. | FAIL "a share link's redirect has X-Content-Type-Options: nosniff" | ok ×3 |

All six cases are red by name on base code: proof/20261213-131058-307524-red-base-v2.log (q exit=1). That run used the final
check text against base functions/, base vite.config.ts and no public/_headers. The first red run, at 9ea5d9a, had four red
cases (proof/20261213-125822-306771-red-at-base3.log). In this fix round the two guard cases were widened to match their
brief bullets: "a 200 response gains the headers" sits next to "101 … untouched", and the build ships _headers next to "not
precached". After the widening they are red on base too.
Green: proof/…v2-green-1/2/3.log, each q exit=0. The hook's re-run of the first command: proof/…sh-dev1-rerun.log, exit=0.
The first sh-dev1 failure was `tsc` not found before `npm ci`, not a code failure.

## Bite proof (mutations, `node reports/security-headers/mutate.mjs`, final check text)

Results: mutate-results.txt. Log: proof/20261213-131154-307647-v2-mutate.log. Each mutation exits 1. Files are restored after each run.

| Mutation | What it does | Cases it turns red |
|---|---|---|
| M1 | `_headers` drops nosniff | built headers; Function compare; boots with headers |
| M2 | functions/c returns the Worker's answer bare | Function case ("a functions/c 200 has … nosniff"); share link |
| M3 | `withSecurityHeaders` loses its 101/WebSocket guard | 101 / WebSocket |
| M4 | `_headers` makes the CSP blocking | built headers; Function compare; boots with headers |
| M4b | probe: blocking CSP, with the check's two page-header asserts removed | boots with headers fails on "the inline theme script still ran: the theme is set", so the browser asserts bite on their own |
| M5 | vite.config.ts precaches `_headers` again | offline cache; boots with headers ("the offline worker installed and active" times out) |
| M6 | `withSecurityHeaders` drops the status | Function case ("redirect stays a 302"); boots (band link never reaches sign-in); share link |
| M7 | `_headers` and the Functions disagree on the referrer rule | Function compare only |
| M3c | (fix round 1) functions/c's own `withSecurityHeaders` loses its 101/WebSocket guard | 101 / WebSocket (functions/c) |
| M8 | (fix round 1) functions/c's own copy drifts: its CSP drops `frame-ancestors 'none'` | Function compare (functions/c) |
| M9 | (fix round 1) functions/c imports from `../api/[[path]]` again with no extension, the b84d0e2 shape | the new "loads straight into Node" case |

In fix round 1, M2 now just unwraps the call; its import edit had nothing left to remove. Only M2, M3, M3c, M8 and M9 were
re-run (`ONLY=…`), into mutate-results-M2-M3-M3c-M8-M9.txt. mutate-results.txt is the M1-M7 run at b84d0e2 code.

Under several mutations, "share link" also fails on "Sam makes a band (signed-out)". That is a knock-on failure: the boot
case failed before signing Sam in. Its own first asserts (the share link's 302 and headers) run before that, and M2 and M6
show them failing on their own.

## Screens

The four headers carry nothing visible, and the browser blocked nothing. The gig card is at reports/security-headers/shots/:
`gig-<day|stage>-<360|390|768|1024|1280>.png`, from green run 1 at this code (before lint-only edits).
I looked at day-360 and stage-1280, and both render normally. The 768 and 1024 widths cover the Fold unfolded.

## Preview smoke for the CoS (after deploy; I never deploy)

The Preview sits behind Cloudflare Access, so run this with the Access credentials you already use, or read the same
headers in the browser's Network tab.
```sh
PREVIEW="https://<preview host>"   # the Pages Preview URL, not Live
for p in / /index.html /sw.js /assets/ /c/not-a-real-code /api/auth/config; do
  echo "== $p"; curl -s -o /dev/null -D - "$PREVIEW$p" | grep -iE '^(HTTP/|x-content-type-options|x-frame-options|referrer-policy|content-security-policy)'
done
curl -s -o /dev/null -w '/_headers -> %{http_code} (expect 404: Pages reads it, never serves it)\n' "$PREVIEW/_headers"
```
Expect every path to show `nosniff`, `DENY`, `strict-origin-when-cross-origin` and `content-security-policy-report-only`,
and no `content-security-policy:` line. Then, in a browser on the Preview:
- Open a band chat and send one message. That proves `/api/rooms/<id>` still upgrades.
- Open DevTools → Application → Service workers and check the new worker is "activated".
- In the Console, expect one "[Report Only] … inline script" line.

## Other checks run (laptop, Windows)

| Check | Result | Log |
|---|---|---|
| `npm run build` | q exit=0 | proof/20261213-130507-307244-final-build.log |
| check:portable | q exit=0, "check:portable passed" | proof/20261213-130351-307075-portable.log |
| check:check-names | q exit=0, "0 stale names" | proof/20261213-130354-307104-check-names.log |
| check:one-copy | q exit=0, "all passed" (2 WATCH lines are base, unrelated files) | proof/20261213-130356-307133-one-copy.log |

The brief's check map lists only check:security-headers as RUN-LOCAL, with no MAY-RE-PIN and no WATCH entries.
Rule flips: none. REPIN-NEEDED: one, from fix round 1. It is in the next section.

## Lint

- `npm run lint`: there is no such script (q exit=1, `Missing script: "lint"`, proof/20261213-130346-307017-lint.log).
- `lint:report` (watch-only, always exits 0): **0 errors, 0 warnings**; format: 2 files differ (package.json,
  vite.config.ts). Both fail Prettier at base too (`git show origin/mls-int-20261113:<file> | prettier --check` differs),
  and vite.config.ts has the same 10 Prettier diff lines at base and head, none on my line. package.json allows one added
  line only. The new check, mutate.mjs and both Functions are Prettier-clean.
- Logs: proof/20261213-130433-307187-lint-report2.log, proof/lint-report-lint.log.

## Notes

- GitHub Pages (pages.yml) will now publish `dist/_headers` as a plain file at `/_headers`. It holds only these header lines.
- The text/plain API handling is left alone (REJECTED in the brief).
- No CLAUDE.md vs Nov 13 plan disagreement touches this work.

## BLOCKER for the CoS: one unowned line

`BLOCKED-OWNED-FILE vite.config.ts:26 "_headers" in NOT_PRECACHED`. The brief owns public/_headers but not vite.config.ts.
Without this line the built sw.js precaches `_headers`, Pages answers 404 for it, and `cache.addAll` fails every
offline-cache install on the Preview. That breaks "nothing the player sees changes". No owned file can do this line's job.
The goal judge fails "only files the brief needs" on it every turn. Pick one:
- (a) Approve the line (recommended). This branch is then done as it stands.
- (b) Move it to a follow-up brief that owns vite.config.ts, and hold this branch until that lands.

Do not ship public/_headers without the line. Decision needed from Terry or the CoS.

## Fix round 1 (CI Deep verify failed at b84d0e2: check:codes, check:friends)

CI logs: run 49146830393, artifacts logs-shard-5 (codes.log) and logs-shard-1 (friends.log).

**check:codes: my bug, fixed.** check-codes.ts:6 imports `functions/c/[[path]].ts` straight into Node
(`--experimental-strip-types`). My functions/c imported `withSecurityHeaders` from `../api/[[path]]`, with no file extension.
Node cannot resolve that, so the check died with ERR_MODULE_NOT_FOUND before its first case. My own check missed it because
it bundles each Function with esbuild, and esbuild resolves the import. A `.ts` ending is no way out:
`tsc -p worker` (moduleResolution bundler, a config I do not own) refuses it without allowImportingTsExtensions.
- Test first: a new check:security-headers case, "each Function file loads straight into Node with no bundler, as
  check:codes and check:api import it, and still secures a 200". It does a native `import()` of each Function file, then
  asserts the four headers on a 200. At b84d0e2 product code it is red by name, with the same error CI showed. The other 6
  cases stayed ok (proof/fix1-red-native-head.log, q exit=1). check:codes itself is red with the b84d0e2 functions/c:
  proof/fix1-codes-red-head.log, q exit=1, ERR_MODULE_NOT_FOUND.
- Fix: functions/c is self-contained again, as at base. It holds its own copy of the four headers and of the 101/WebSocket
  guard. That is a second copy, and it is safe: each Function's answer must equal the built `_headers` value by value
  ("each Function response carries the same headers as the built _headers"). So a drift in either copy turns the check red
  (mutation M8 below). check:one-copy does not list this helper.
- After the fix: see the EVIDENCE rows "check:codes green" and "Functions load in Node".

**check:friends: not caused by this diff; REPIN-NEEDED.** The failing assert is check-friends.ts:207,
`assert.ok(!/sam|rivera/i.test(shownLink), "with no name in it")`, on Sam's friend-now QR link. That link is
`<origin>/c/friend-now.<codeId>.<expiresAt>.<nonce>.<HMAC>`, with about 67 random base64url characters. Any 3 of them can
spell "sam" in any case. `node reports/security-headers/friends-flake.mjs 200000` mints links of the same shape on check-friends'
`localhost` origin: 399 of 200,000 fail that assert (0.200%; proof/fix1-friends-flake.log). Its example matched "saM". An
earlier run on a 127.0.0.1 origin gave 366 (0.183%). check:friends imports no Function and reads no `_headers` or
service-worker list. This diff touches no friends, codes or QR code. Per CLAUDE.md rule 5, I ran it once more on this head;
the result is in EVIDENCE.

`REPIN-NEEDED check:friends:207 the regex runs over the random, signed code text, so ~0.2% of runs fail on chance letters (for example "saM"); it should test the decoded payload fields, not the base64. Not owned by this cook.`

EDGE-CASES rows (pending paste): reports/security-headers/EDGE-CASES-row.md, EC-164 (codes) and EC-165 (friends).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| headers present | check:security-headers "built headers" ok (×3 in session 2: t1-check, t2-green-1/2; red on base code: t2-red-base exit=1, 6 failed) | PASS | reports/security-headers/proof/20261213-131922-308022-t2-green-1.log, proof/20261213-131731-307963-t2-red-base.log |
| app still boots | check:security-headers "boots with headers" ok (×3 in session 2; red on base code); screens in shots/ (360-1280 px, day and stage) | PASS | reports/security-headers/proof/20261213-131934-308050-t2-green-2.log, proof/20261213-131731-307963-t2-red-base.log |
| Function responses carry the same headers; 101/WebSocket untouched | "each Function response…" and "a 101 or WebSocket…" ok ×3; M2, M3, M6, M7 red | PASS | reports/security-headers/proof/20261213-131743-307998-t2-mutate.log |
| share link and QR landing page work | "share link (/c/...) and the QR landing page…" ok ×3, again at cb2a293 | PASS | reports/security-headers/proof/20261213-131511-307817-t1-check.log |
| offline install not broken by _headers | "the offline cache leaves _headers out" ok ×3, again at cb2a293; M5 red | PASS | reports/security-headers/proof/20261213-131511-307817-t1-check.log |
| build | `npm run build` q exit=0 at cb2a293 | PASS | reports/security-headers/proof/20261213-131501-307788-t1-build.log |
| Preview smoke command written (brief: "write the Preview smoke command the CoS should run after deploy; you never deploy") | "Preview smoke for the CoS" section above; the deployed result is the CoS step after deploy, not a pass condition of this cook | PASS | reports/security-headers/REPORT.md ("Preview smoke for the CoS") |
| fix 1: Functions load in Node (CI check:codes cause) | new case "each Function file loads straight into Node…" red at b84d0e2 product code, green ×3 after; M9 red | PASS | reports/security-headers/proof/fix1-red-native-head.log, proof/fix1-green-1.log, proof/fix1-green-2.log, proof/fix1-green-3.log, proof/fix1-mutate.log |
| fix 1: check:codes green | `npm run check:codes` with the b84d0e2 functions/c: q exit=1, ERR_MODULE_NOT_FOUND; at 0c90f8b: q exit=0, "check:codes passed" | PASS | reports/security-headers/proof/fix1-codes-red-head.log, proof/fix1-codes.log |
| fix 1: check:api green (also imports a Function into Node) | `npm run check:api` exit 0 | PASS | reports/security-headers/proof/fix1-api.log |
| fix 1: check:friends not caused by this diff | friends-flake.mjs: 399/200,000 random links fail check-friends.ts:207 (0.200%); the one rerun of check:friends at 0c90f8b: q exit=0, 14 ok, "Show my code…" included; REPIN-NEEDED check:friends:207 | PASS | reports/security-headers/proof/fix1-friends-flake.log, proof/fix1-friends.log |
| fix 1: build | `npm run build` exit 0 after the fix | PASS | reports/security-headers/proof/fix1-build.log |
| fix 1: no copy or portability regressions | check:one-copy and check:portable exit 0 | PASS | reports/security-headers/proof/fix1-one-copy.log, proof/fix1-portable.log |
| vite.config.ts line is needed (owned-files exception) | wrangler IGNORE_LIST holds "_headers" (cli.js:302528-302532), so /_headers is 404 on Pages; with the line reverted the built sw.js precaches "_headers" (grep exit 0), with it the count is 0; M5 red | PASS | reports/security-headers/proof/20261213-131622-307872-t1-novite-build.log |
