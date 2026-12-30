// Usage: node make-p5-probe.mjs <worktree>  -> writes scripts/zz-p5-probe.ts (P2, P4, P5 only; logs who writes the backup key)
import { readFileSync, writeFileSync } from "node:fs";
const w = process.argv[2];
let s = readFileSync(`${w}/scripts/check-settings-panel.ts`, "utf8").replaceAll("\r\n", "\n");
const swap = (a, b) => { if (s.split(a).length !== 2) throw new Error("anchor: " + a.slice(0, 60)); s = s.replace(a, () => b); };
swap(`    return realSet.call(this, key, value);`, `    if (this === window.localStorage && /BackupV2|SessionEnded|SignedIn/.test(key)) __note("SET " + key + "=" + String(value).slice(0, 60) + " via " + new Error().stack.split("\\\\n").slice(2, 7).map((l) => l.trim().replace(/https?:\\\\/\\\\/[^/]+/, "")).join(" < "));
    return realSet.call(this, key, value);`);
swap(`  window.__failSet = false;`, `  window.__failSet = false;
  const doc = Math.random().toString(36).slice(2, 6);
  window.__note = (line) => { window.name += Math.round(performance.timeOrigin + performance.now()) % 1000000 + " doc:" + doc + " " + line + "\\\\n"; };
  __note("NEW DOCUMENT");`);
swap(`    return realFetch(input, init);`, `    const url = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
    if (!url.startsWith("/api/")) return realFetch(input, init);
    __note("SEND " + url);
    const late = ${process.env.HOLD === "1"} && url === "/api/chat";
    const first = late ? (async () => { for (const end = Date.now() + 400; !window.__out && Date.now() < end; ) await new Promise((r) => setTimeout(r, 1)); __note("SENT late " + url); })() : null;
    return (first ? first.then(() => realFetch(input, init)) : realFetch(input, init)).then(async (reply) => {
      if (url === "/api/auth/sign-out") window.__out = true;
      __note("REPLY " + url + " " + reply.status);
      if (${process.env.HOLD === "1"} && url === "/api/chat" && reply.status === 401) {
        for (const end = Date.now() + 4000; localStorage.getItem("leadSheetsSignedIn") === null || !window.__cleared; ) { if (Date.now() > end) break; await new Promise((r) => setTimeout(r, 2)); }
        __note("RELEASED held 401 " + url);
      }
      return reply;
    });`);
swap(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem("leadSheetsTextScale", "1"); 0`, `localStorage.clear(); window.__cleared = true; sessionStorage.clear(); __note("TEST cleared storage"); localStorage.setItem("leadSheetsTextScale", "1"); 0`);
const at = s.indexOf(`  await check("P5 same stored value"`), end = s.indexOf(`  await check("P6 `);
const p5 = s.slice(at, end);
const one = `  await go(SONG, onSong(), "the song"); await evaluate("window.name = ''");\n${p5}  console.log("KEYLOG " + JSON.stringify((await evaluate<string>("window.name")).split("\\n")));\n`;
s = s.slice(0, at) + `for (let round = 0; round < ${process.env.ROUNDS ?? 1}; round += 1) {\n${one}}\nthrow new Error("probe stop");\n` + s.slice(end);
writeFileSync(`${w}/scripts/zz-p5-${process.env.HOLD === "1" ? "held" : "natural"}.ts`, s);
