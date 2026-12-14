// Bite proof: each mutation breaks one part of the fix, runs check:account-signout-handles, and records which cases go red.
// Run from the worktree root: node reports/account-signout-handles/mutate.mjs [M1 M2 ...]. Restores every file with git checkout.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";

const MUTATIONS = {
  M1: { file: "src/account.tsx", from: "account && account.ways.length === 0 ? go(", to: "false ? go(", red: "no way back asks" },
  M2: { file: "src/account.tsx", from: "account && account.ways.length === 0 ? go(", to: "account ? go(", red: "one tap" },
  M3: { file: "src/account.tsx", from: '    setHandle("");\n    go({ name: "start" });', to: '    go({ name: "start" });', red: "prefill" },
  M4: {
    file: "worker/directory-account.ts",
    from: '  if (reservedHandle(handle)) throw new Refused("handle-reserved");\n',
    to: "",
    red: "reserved: raw register",
  },
  M5: {
    file: "worker/directory-account.ts",
    from: "!taken.has(handle) && !reservedHandle(handle)",
    to: "!taken.has(handle)",
    red: "reserved: Face ID",
  },
  M6: {
    file: "src/handle.ts",
    from: "RESERVED_HANDLES.includes(normalizeHandle(value))",
    to: "RESERVED_HANDLES.includes(String(value))",
    red: "reserved: a seeded 500-name loop",
  },
  M7: {
    file: "worker/directory-account.ts",
    from: "/^[a-z0-9]{3,20}$/.test(handle)",
    to: "/^[a-z0-9]{1,40}$/.test(handle)",
    red: "reserved: an ordinary name",
  },
  M8: {
    file: "src/handle.ts",
    from: '(typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : "")',
    to: 'String(value).trim().replace(/^@/, "").toLowerCase()',
    red: "reserved: an ordinary name",
  },
  // Fix pass 1: the player's words, the make-password suggestion, and the Delete account and Sign out everywhere call sites.
  M9: {
    file: "src/account.tsx",
    from: '  "handle-reserved": "That @name is kept for the app, so nobody can take it. Pick another.",\n',
    to: "",
    red: "reserved: in the app",
  },
  M10: { file: "src/account.tsx", from: "reservedHandle(base) ? `${base}2` : base", to: "base", red: "reserved: in the app" },
  M11: {
    file: "src/account.tsx",
    from: '      await api("/api/me/delete", { confirm: "DELETE" });\n      signedOutHere();',
    to: '      await api("/api/me/delete", { confirm: "DELETE" });\n      setAccount(null);\n      go({ name: "start" });',
    red: "prefill: after Delete account",
  },
  M12: {
    file: "src/account.tsx",
    from: 'onClick={() => askSignOut("/api/auth/sign-out-everywhere")}',
    to: 'onClick={() => go({ name: "sign-out", path: "/api/auth/sign-out-everywhere" })}',
    red: "one tap",
  },
  // Fix pass 4: the two failure paths the laptop verify found untested (mutations A and B in its findings).
  M13: {
    file: "src/account.tsx",
    from: "      await api(path, {});\n      signedOutHere();",
    to: "      signedOutHere();\n      await api(path, {});",
    red: "no way back asks: answered with the server unreachable",
  },
  M14: {
    file: "src/account.tsx",
    from: 'caught.reason === "signed-out") signedOutHere();',
    to: 'caught.reason === "signed-out") { setAccount(null); setStep({ name: "start" }); }',
    red: "prefill: a signed-out refusal",
  },
};

const out = process.env.MUTATE_OUT ?? "reports/account-signout-handles/mutate-results.txt";
const pick = process.argv.slice(2);
for (const [id, m] of Object.entries(MUTATIONS)) {
  if (pick.length && !pick.includes(id)) continue;
  const raw = readFileSync(m.file, "utf8");
  const crlf = raw.includes("\r\n");
  const text = raw.replace(/\r\n/g, "\n");
  const count = text.split(m.from).length - 1;
  if (count !== 1) throw new Error(`${id}: expected one match in ${m.file}, found ${count}`);
  const mutated = text.replace(m.from, m.to);
  writeFileSync(m.file, crlf ? mutated.replace(/\n/g, "\r\n") : mutated);
  try {
    const run = spawnSync("npm", ["run", "check:account-signout-handles"], { encoding: "utf8", shell: true });
    const lines = `${run.stdout}${run.stderr}`
      .split(/\r?\n/)
      .filter((line) => line.startsWith("ok ") || line.startsWith("FAIL"))
      .map((line) => line.slice(0, 160));
    const bit = lines.some((line) => line.startsWith(`FAIL ${m.red}`));
    const report = [
      `${id} ${m.file}: ${JSON.stringify(m.from)} -> ${JSON.stringify(m.to)}`,
      `exit=${run.status} expected red: "${m.red}" -> ${bit ? "BITES" : "SURVIVED"}`,
      ...lines.map((l) => `  ${l}`),
      "",
    ].join("\n");
    appendFileSync(out, report + "\n");
    console.log(`${id} exit=${run.status} ${bit ? "BITES" : "SURVIVED"} (${m.red})`);
  } finally {
    execFileSync("git", ["checkout", "--", m.file]);
  }
}
