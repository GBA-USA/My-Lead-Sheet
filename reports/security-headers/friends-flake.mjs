// Reproduces the CI check:friends FAIL "with no name in it" (scripts/check-friends.ts:207) without this diff.
// A friend-now code is `friend-now.<codeId 12 random bytes>.<expiresAt>.<nonce 6 random bytes>.<HMAC-SHA256>` in base64url
// (worker/codes.ts storeCode and payloadFor, src/code-link.ts signedText). The assert fails whenever those ~67 random
// characters spell "sam" or "rivera" in any case. This mints codes of the same shape and counts how often that happens.
// Run: node reports/security-headers/friends-flake.mjs [count]
import { createHmac, randomBytes } from "node:crypto";

const b64 = (bytes) => Buffer.from(bytes).toString("base64url");
const secret = randomBytes(32);
const count = Number(process.argv[2] ?? 200000);
const origin = "http://localhost:8787"; // check-friends.ts:125 swaps 127.0.0.1 for localhost
let hits = 0;
let example = "";
for (let i = 0; i < count; i++) {
  const text = `friend-now.${b64(randomBytes(12))}.${Date.now() + 600000}.${b64(randomBytes(6))}`;
  const code = `${text}.${b64(createHmac("sha256", secret).update(`code:${text}`).digest())}`;
  const shownLink = `${origin}/c/${code}`;
  if (/sam|rivera/i.test(shownLink)) {
    hits += 1;
    example ||= shownLink;
  }
}
console.log(`codes minted: ${count}`);
console.log(`links the check-friends.ts:207 assert would fail: ${hits} (${((100 * hits) / count).toFixed(3)}% of runs)`);
console.log(`example: ${example}`);
console.log(`matched: ${example.match(/sam|rivera/i)?.[0] ?? "none"}`);
process.exit(hits > 0 ? 0 : 1);
