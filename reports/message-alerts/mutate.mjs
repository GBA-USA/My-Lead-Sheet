import {readFileSync,writeFileSync} from "node:fs";
const [root,...ids]=process.argv.slice(2);
const M={
 timer:["src/chat.tsx",`timer = setInterval(refresh, INBOX_EVERY_MS)`,`timer = undefined`],
 clear:["src/chat.tsx",`(c.roomId === roomId ? update(c) : c)`,`(c.roomId === roomId ? update(c) : { ...c, lastReadSeq: c.lastSeq })`],
};
for(const id of ids){const[f,a,b]=M[id];const p=root+"/"+f;let s=readFileSync(p,"utf8").replaceAll("\r\n","\n");if(s.split(a).length!==2)throw new Error("anchor "+id);writeFileSync(p,s.replace(a,()=>b));console.log("mutated",id,p);}
