import { readFileSync } from "node:fs";
for (const l of readFileSync(process.argv[2], "utf8").split("\n")) { if (/P5/.test(l)) console.log(l.slice(0, 120)); if (l.startsWith("KEYLOG ")) for (const x of JSON.parse(l.slice(7))) if (/SET|late|NEW|TEST|RELEASED|401|api\/me|sign-/.test(x)) console.log("   ", x.slice(0, 260)); }
