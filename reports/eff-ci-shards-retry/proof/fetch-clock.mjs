// Reproduction aid for the check:codes red at cd88b2c (Deep verify run 47905032643, shard 7).
// Preload only: it wraps globalThis.fetch and prints one line per request the check makes, so the
// time between minting the in-person code (check-codes.ts:43) and landing it again (:124) is visible.
// It does not change any request or answer. Run:
//   NODE_OPTIONS="--import file:///C:/Users/order/cooks/mute-chrome-spawn.mjs --import file:///<this file>" npm run check:codes
// then: node reports/eff-ci-shards-retry/proof/codes-window.mjs <log>
const real = globalThis.fetch;
const t0 = Date.now();
globalThis.fetch = async function (input, init) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  let kind = "";
  try {
    const body = init?.body ?? null;
    if (typeof body === "string") kind = JSON.parse(body).kind ?? "";
  } catch {}
  const sent = Date.now();
  const response = await real.call(this, input, init);
  const path = new URL(url).pathname;
  process.stderr.write(`FETCH ${sent} +${sent - t0} ${init?.method ?? "GET"} ${path.length > 60 ? path.slice(0, 60) + "..." : path} ${kind} -> ${response.status} (${Date.now() - sent} ms)\n`);
  return response;
};
