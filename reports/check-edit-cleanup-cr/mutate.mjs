// Appends one CRLF line of N characters to src/App.tsx, runs check:edit-cleanup, restores the file from memory.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const file = "src/App.tsx";
const original = readFileSync(file);
const results = [];
try {
  for (const n of process.argv.slice(2).map(Number)) {
    const line = "//" + "x".repeat(n - 2);
    if (line.length !== n) throw new Error(`built ${line.length}, want ${n}`);
    writeFileSync(file, Buffer.concat([original, Buffer.from(line + "\r\n")]));
    let out = "";
    try {
      out = execSync(`q -l mut-${n}-crlf -- npm run check:edit-cleanup`, { shell: "bash", encoding: "utf8" });
    } catch (error) {
      out = String(error.stdout ?? "");
    }
    const exit = /exit=(\d+)/.exec(out)?.[1];
    const log = /full log: (\S+)/.exec(out)?.[1];
    const r3 = log ? readFileSync(log, "utf8").split("\n").find((l) => l.includes("R3 App.tsx room"))?.trim() : "no log";
    results.push(`N=${n} CRLF exit=${exit} | ${r3} | ${log}`);
  }
} finally {
  writeFileSync(file, original);
}
console.log(results.join("\n"));
console.log(readFileSync(file).equals(original) ? "src/App.tsx restored byte-identical" : "RESTORE FAILED");
