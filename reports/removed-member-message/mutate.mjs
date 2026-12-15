// Bite proof for check:removed-member-code: one source mutation at a time, run the check, restore the file from memory.
// Run from the worktree root: node reports/removed-member-message/mutate.mjs [mutant-id regex]
// Each mutant names the cases that must go red. Output: one line per mutant, KILLED or SURVIVED.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const MUTANTS = [
  { id: "M1", file: "worker/room-members.ts", from: `code.madeAt <= me.changed_at) throw refused("code-removed")`, to: `code.madeAt <= me.changed_at) throw refused("code-stopped")`, red: ["removed old link", "new link rejoins"] },
  { id: "M2", file: "worker/refused.ts", from: `"code-removed": 410,`, to: `"code-removed": 403,`, red: ["removed old link"] },
  { id: "M3", file: "src/code-link.ts", from: `"code-removed": "You were removed from this band. Ask an admin for a new link.",`, to: `"code-removed": "This code was stopped. Ask for a fresh one.",`, red: ["removed old link"] },
  { id: "M4", file: "worker/codes.ts", from: `(kind === "band" ? BAND_HEADLINE[reason] : undefined)`, to: `(kind === "gig" ? BAND_HEADLINE[reason] : undefined)`, red: ["reset headline"] },
  { id: "M5", file: "src/band-page.tsx", from: `onClick={() => setConfirming("reset-link")}`, to: `onClick={() => run(async () => { await api("/api/bands/reset-link", { bandId }); invite.retry(); setInviteRound((round) => round + 1); setNotice("Link reset. Old codes and links don't work any more."); })}`, red: ["reset asks", "reset ask screens"] },
  { id: "M6", file: "src/band-page.tsx", from: `                  backToReset.current = true;\n                  setConfirming(null);`, to: `                  setConfirming(null);`, red: ["reset asks"] },
  // Fix pass 1: M8 is the self-verify judge's mutant (no focus on Cancel when the ask opens); M9 drops the Yes path's focus return.
  { id: "M8", file: "src/band-page.tsx", from: `if (confirming === "reset-link") cancelResetRef.current?.focus(`, to: `if (false) cancelResetRef.current?.focus(`, red: ["reset asks"] },
  { id: "M9", file: "src/band-page.tsx", from: `                  backToReset.current = true;\n                  void run(`, to: `                  void run(`, red: ["reset asks"] },
  // Fix pass 2: a Yes, reset that fails. Run with RMC_ONLY='^reset asks' to skip the cases these cannot touch.
  { id: "M10", file: "src/band-page.tsx", from: `      await work();\n    } catch (caught) {\n      failed(caught);\n    } finally {\n      setBusy(false);\n      setConfirming(null);`, to: `      await work();\n      setConfirming(null);\n    } catch (caught) {\n      failed(caught);\n    } finally {\n      setBusy(false);`, red: ["reset asks: Yes with no signal"] },
  { id: "M11", file: "src/band-page.tsx", from: `      await work();\n    } catch (caught) {\n      failed(caught);\n    } finally {\n      setBusy(false);\n`, to: `      await work();\n      setBusy(false);\n    } catch (caught) {\n      failed(caught);\n    } finally {\n`, red: ["reset asks: Yes with no signal"] },
  { id: "M12", file: "src/band-page.tsx", from: `                  backToReset.current = true;\n                  void run(async () => {\n                    await api("/api/bands/reset-link", { bandId });`, to: `                  void run(async () => {\n                    await api("/api/bands/reset-link", { bandId });\n                    backToReset.current = true;`, red: ["reset asks: Yes with no signal"] },
  { id: "M13", file: "src/band-page.tsx", from: `                  void run(async () => {\n                    await api("/api/bands/reset-link"`, to: `                  void run(async () => {\n                    setNotice("Link reset. Old codes and links don't work any more.");\n                    await api("/api/bands/reset-link"`, red: ["reset asks: Yes with no signal", "reset asks: Yes after Sam stops being an admin"] },
  { id: "M14", file: "src/band-page.tsx", from: `    if (caught instanceof ApiError && OUT_OF_DATE.has(caught.reason)) reread().catch(() => {});\n`, to: ``, red: ["reset asks: Yes after Sam stops being an admin"] },
  { id: "M7", file: "src/band-page.tsx", from: `                  setConfirming(null);\n                }}\n              >\n                Cancel`, to: `                  void api("/api/bands/reset-link", { bandId });\n                  setConfirming(null);\n                }}\n              >\n                Cancel`, red: ["reset asks"] },
];

const pick = process.argv[2] ? new RegExp(process.argv[2]) : null;
const results = [];
for (const m of MUTANTS) {
  if (pick && !pick.test(m.id)) continue;
  const original = readFileSync(m.file, "utf8");
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const from = m.from.replaceAll("\n", eol);
  const to = m.to.replaceAll("\n", eol);
  const hits = original.split(from).length - 1;
  if (hits !== 1) {
    results.push(`${m.id} NOT-APPLIED (${hits} matches in ${m.file})`);
    continue;
  }
  writeFileSync(m.file, original.replace(from, to));
  let out = "";
  try {
    out = execFileSync("npm", ["run", "check:removed-member-code"], { encoding: "utf8", shell: true, stdio: ["ignore", "pipe", "pipe"], timeout: 900000 });
  } catch (error) {
    out = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  } finally {
    writeFileSync(m.file, original);
  }
  const fails = out.split(/\r?\n/).filter((line) => line.startsWith("FAIL "));
  const redNames = m.red.filter((name) => fails.some((line) => line.startsWith(`FAIL ${name}`)));
  const verdict = redNames.length === m.red.length ? "KILLED" : "SURVIVED";
  results.push(`${m.id} ${verdict} ${m.file}: expected red ${JSON.stringify(m.red)}; FAIL lines:\n  ${fails.join("\n  ") || "(none)"}`);
  console.log(results.at(-1));
}
console.log("---");
for (const line of results) console.log(line.split("\n")[0]);
