"""Breaks one line of the fix in a scratch tree: python mutate.py M1-always-end <tree>. REPORT.md lists the case that catches each."""
import sys,subprocess,os,shutil
name,root=sys.argv[1],sys.argv[2]
G='src/gig-live.tsx';W='worker/room-gig.ts'
M={
 'M1-always-end':(G,'if (joined?.session.view().state?.leader === me) {','if (joined) {'),
 'M2-same-gig-ends':(G,'''      if (joined?.gig.gigId === gig.gigId) return onOpen?.(gig);
      const turn''','''      const turn'''),
 'M3-no-turn':(G,'if (taking.current !== turn) return;',''),
 'M4-no-left':(G,'''        setLeft((ids) => [...ids, gig.gigId]);
        const failed''','''        const failed'''),
 'M5-leave-on-failure':(G,'joinedGig.current === gigId) return setJoining','false) return setJoining'),
 'M6-403-is-failure':(G,'![403, 404].includes(failed.status) && ',''),
 'M7-state-not-ended':(W,'const idle = gigRelay.end(sql, row.gig_id);','const idle = (gigRelay.copy(sql, row.gig_id), null) as { state: unknown } | null;'),
 'M8-never-idle':(W,'if (position(live, now as BandMs).ended) {','if (live.status === "ended") {'),
}
f,a,b=M[name]
p=os.path.join(root,f); s=open(p,encoding='utf-8',newline='').read(); s=s.replace('\r\n','\n')
assert s.count(a)==1,(name,s.count(a)); open(p,'w',encoding='utf-8',newline='').write(s.replace(a,b))
