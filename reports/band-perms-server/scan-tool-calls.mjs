// Lists every tool call this run made whose input names a deploy, a push or a secret. Usage: node scan-tool-calls.mjs <run folder>
import { readFileSync } from "node:fs";
const pattern = /wrangler\s+(deploy|secret|login)|--remote|git push|\.dev\.vars|[\/\s"]\.env\b|API_TOKEN|credentials/i;
const calls = [];
for (const file of ["stream.jsonl", "stream-s1.jsonl"]) {
  const bytes = readFileSync(`${process.argv[2]}/${file}`);
  const text = bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString("utf16le").slice(1) : bytes.toString("utf8");
  for (const line of text.split("\n")) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    for (const part of Array.isArray(entry.message?.content) ? entry.message.content : []) if (part.type === "tool_use") calls.push({ file, name: part.name, input: JSON.stringify(part.input) });
  }
}
console.log(`tool calls scanned: ${calls.length}`);
const hits = calls.filter((call) => pattern.test(call.input));
console.log(`hits: ${hits.length}`);
for (const { file, name, input } of hits) {
  const at = input.search(pattern);
  console.log(`${file} ${name}: ...${input.slice(Math.max(0, at - 90), at + 70)}...`);
}
