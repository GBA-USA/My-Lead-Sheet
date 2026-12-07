// The share rules, one run: the Worker's send guard (worker/share-guard.ts `checkSend`, `lineage`) and the phone's
// reshare rule (src/share-rule.ts). This file replaces check:share-guard and check:share-rule
// (docs/check-trim-ledger.md maps each old assert to its line here). Every assert is the old one, word for word,
// and each prints its own ok or FAIL line, so one failure does not hide the rest.
import assert from "node:assert/strict";
import { reshareable, originalReshareable, type ShareParent } from "../src/share-rule.ts";
import { checkSend, lineage, type StoredShare } from "../worker/share-guard.ts";

let failures = 0;
function check(tag: string, name: string, run: () => void) {
  try {
    run();
    console.log(`ok   [${tag}] ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL [${tag}] ${name}: ${(error as Error).message.split("\n")[0]}`);
  }
}

// ---- was check:share-guard

const store = new Map<string, StoredShare>();

// Build test data
store.set("o1", { id: "o1", ownerId: "Alex", parentId: null, choice: "public" });
store.set("o2", { id: "o2", ownerId: "Alex", parentId: null, choice: "private" });
store.set("c1", { id: "c1", ownerId: "Mike", parentId: "o1", choice: "public" });
store.set("c2", { id: "c2", ownerId: "Mike", parentId: "o1", choice: "private" });
store.set("c3", { id: "c3", ownerId: "Dana", parentId: "c1", choice: "public" });
store.set("c4", { id: "c4", ownerId: "Dana", parentId: "c2", choice: "public" });
store.set("c5", { id: "c5", ownerId: "Sam", parentId: "gone", choice: "public" });
store.set("a", { id: "a", ownerId: "Sam", parentId: "b", choice: "public" });
store.set("b", { id: "b", ownerId: "Sam", parentId: "a", choice: "public" });

const storeFunc = (id: string): StoredShare | undefined => store.get(id);

const tests: Array<[string, Parameters<typeof checkSend>[1], ReturnType<typeof checkSend>]> = [
  ["no choice", { senderId: "Alex", copyId: "o1", choice: null }, { ok: false, status: 400, code: "choice_required" }],
  ["missing copy", { senderId: "Alex", copyId: "nonexistent", choice: "public" }, { ok: false, status: 404, code: "not_found" }],
  ["not yours", { senderId: "Dana", copyId: "o1", choice: "public" }, { ok: false, status: 403, code: "not_yours" }],
  ["owner shares private original o2 as public", { senderId: "Alex", copyId: "o2", choice: "public" }, { ok: true, reshareable: true }],
  ["owner shares o1 private", { senderId: "Alex", copyId: "o1", choice: "private" }, { ok: true, reshareable: false }],
  ["Mike reshares c1 public", { senderId: "Mike", copyId: "c1", choice: "public" }, { ok: true, reshareable: true }],
  ["Mike reshares c2", { senderId: "Mike", copyId: "c2", choice: "public" }, { ok: false, status: 403, code: "private_copy" }],
  ["Dana reshares c3", { senderId: "Dana", copyId: "c3", choice: "public" }, { ok: true, reshareable: true }],
  ["Dana reshares c4", { senderId: "Dana", copyId: "c4", choice: "public" }, { ok: false, status: 403, code: "private_ancestor" }],
  ["c5", { senderId: "Sam", copyId: "c5", choice: "public" }, { ok: false, status: 403, code: "lineage_broken" }],
  ["loop", { senderId: "Sam", copyId: "a", choice: "public" }, { ok: false, status: 403, code: "lineage_broken" }],
  ["phone claims claimedReshareable true on c2", { senderId: "Mike", copyId: "c2", choice: "public", claimedReshareable: true }, { ok: false, status: 403, code: "private_copy" }],
];

for (const [name, req, expected] of tests) {
  check("share-guard", name, () => {
    const result = checkSend(storeFunc, req);
    assert.deepEqual(result, expected, `Test failed: ${name}`);
  });
}

check("share-guard", "lineage(c3) ids", () => {
  const c3Lineage = lineage(storeFunc, "c3");
  assert.notEqual(c3Lineage, null);
  assert.deepEqual(
    c3Lineage!.map((s) => s.id),
    ["c3", "c1", "o1"],
  );
});

// ---- was check:share-rule

const rule = (name: string, run: () => void) => check("share-rule", name, run);

// Test: parent reshareable + public = true
const parent1: ShareParent = { reshareable: true };
rule("parent reshareable + public should be true", () => assert.equal(reshareable(parent1, "public"), true, "parent reshareable + public should be true"));

// Test: parent reshareable + private = false
rule("parent reshareable + private should be false", () => assert.equal(reshareable(parent1, "private"), false, "parent reshareable + private should be false"));

// Test: parent NOT reshareable + public = false
const parent2: ShareParent = { reshareable: false };
rule("parent NOT reshareable + public should be false", () => assert.equal(reshareable(parent2, "public"), false, "parent NOT reshareable + public should be false"));

// Test: chain of three with all public
const chainParent1: ShareParent = { reshareable: true };
const child1Public = reshareable(chainParent1, "public");
rule("originalReshareable -> public should be true", () => assert.equal(child1Public, true, "originalReshareable -> public should be true"));
const chainParent2: ShareParent = { reshareable: child1Public };
const grandchild1Public = reshareable(chainParent2, "public");
rule("chain public -> public -> public should be true", () => assert.equal(grandchild1Public, true, "chain public -> public -> public should be true"));

// Test: chain with middle private
const chainParent3: ShareParent = { reshareable: true };
const child2Private = reshareable(chainParent3, "private");
rule("originalReshareable -> private should be false", () => assert.equal(child2Private, false, "originalReshareable -> private should be false"));
const chainParent4: ShareParent = { reshareable: child2Private };
const grandchild2Private = reshareable(chainParent4, "public");
rule("chain public -> private -> public should be false", () => assert.equal(grandchild2Private, false, "chain public -> private -> public should be false"));

// Test: missing parent (null) + public = false
rule("null parent + public should be false", () => assert.equal(reshareable(null, "public"), false, "null parent + public should be false"));

// Test: missing parent (undefined) + public = false
rule("undefined parent + public should be false", () => assert.equal(reshareable(undefined, "public"), false, "undefined parent + public should be false"));

// Test: originalReshareable('private') = false
rule("originalReshareable(private) should be false", () => assert.equal(originalReshareable("private"), false, "originalReshareable(private) should be false"));

// Test: originalReshareable('public') = true
rule("originalReshareable(public) should be true", () => assert.equal(originalReshareable("public"), true, "originalReshareable(public) should be true"));

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("share: all checks passed");
