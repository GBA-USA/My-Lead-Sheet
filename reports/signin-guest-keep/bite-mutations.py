import subprocess, sys, os, re
W=sys.argv[1]
U=["env","-u","HTTPS_PROXY","-u","https_proxy","-u","GLOBAL_AGENT_HTTPS_PROXY","-u","npm_config_https_proxy","-u","YARN_HTTPS_PROXY","-u","DOCKER_HTTPS_PROXY"]
M=[
 ("day8-drop-live-test","worker/room-guest.ts",'const live = passesHeld(band.sql, guestId, now).filter((pass) => pass.state === "live");','const live = passesHeld(band.sql, guestId, now);'),
 ("day3-end-restarts","worker/room-guest.ts","`UPDATE guest_passes SET claimed_by = ? WHERE pass_id = ? AND claimed_by = ?`, accountId,","`UPDATE guest_passes SET claimed_by = ?, claimed_at = claimed_at + 1 WHERE pass_id = ? AND claimed_by = ?`, accountId,"),
 ("day3-no-index-move","worker/room-guest.ts","for (const { bandId, gigIds } of kept) for (const gigId of gigIds) c.sql.exec","for (const { bandId, gigIds } of kept) for (const gigId of gigIds.slice(0, 0)) c.sql.exec"),
 ("member-guard-dropped","worker/room-guest.ts","if (!shutOut(band.sql, accountId)) return { moved: 0, gigIds: [] };",""),
 ("proof-guest-cookie-not-required","worker/room-guest.ts",'if (c.guest === null) throw new Refused("bad-request");\n    const guestId = c.guest.guestId;','const guestId = c.guest?.guestId ?? "";'),
 ("proof-session-not-required","worker/room-guest.ts","const accountId = signedIn(c).user_id;\n    if (c.guest","const accountId = callerOrNobody(c)?.id ?? \"\";\n    if (c.guest"),
 ("twice-second-call-refused","worker/room-guest.ts","if (currentGuest(c.sql, c.guest) === null) return { body: { moved: 0 }, cookies: [CLEARED_GUEST_COOKIE] };",'if (currentGuest(c.sql, c.guest) === null) throw new Refused("bad-request");'),
 ("lost-answer-no-retry","src/guest-phone.ts","if (!(error instanceof ApiError) || error.status !== 0) return false;","return false;"),
 ("lost-answer-key-kept","src/guest-phone.ts","        localStorage.removeItem(GUEST_KEY);\n","        void GUEST_KEY;\n"),
 ("lost-answer-uncapped","src/guest-phone.ts","const KEEP_TRIES = 3;","const KEEP_TRIES = 5;"),
 ("phone-not-wired","src/guest-phone.ts","    if (!active && (held?.passes.length ?? 0) > 0) keepGuestPasses().catch(() => {});\n",""),
]
only=sys.argv[2:] 
for name,f,a,b in M:
  if only and name not in only: continue
  p=os.path.join(W,f); s=open(p).read()
  assert s.count(a)==1,(name)
  open(p,"w").write(s.replace(a,b))
  r=subprocess.run(U+["npm","run","check:guest-keep"],cwd=W,capture_output=True,text=True,timeout=600)
  open(p,"w").write(s)
  out=r.stdout+r.stderr
  fails=[l[5:].split(":")[0] for l in out.splitlines() if l.startswith("FAIL ")]
  short=[x.split(" ")[0]+(" "+x.split(" ")[1] if x.split(" ")[0] in("inside","after","not","seeded","lost") else "") for x in fails]
  print(f"{name}\texit={r.returncode}\tred: {'; '.join(fails) if fails else ('tsc/other' if r.returncode else 'NONE')}",flush=True)
