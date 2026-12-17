import subprocess, os, sys
sys.path.insert(0, 'reports/signin-wall')
from importlib import import_module
M = import_module('bite-mutations').M
ROOT=os.getcwd()
env={k:v for k,v in os.environ.items() if k.lower() not in ('https_proxy','http_proxy','no_proxy')}
out=open(ROOT+'/reports/signin-wall/logs/bite-proof.log','w')
only = sys.argv[1:] 
for name, path, old, new, cases in M:
    if only and not any(name.startswith(o) for o in only): continue
    edits = old if isinstance(old, list) else [(old, new)]
    p=os.path.join(ROOT,path); s=open(p).read(); orig=s
    okapply=True
    for o,n in edits:
        n=n.replace('\\n','\n')
        if s.count(o)!=1: okapply=False; break
        s=s.replace(o,n)
    if not okapply:
        out.write(f"== {name}\nMUTATION DID NOT APPLY\n"); out.flush(); continue
    open(p,'w').write(s)
    try:
        out.write(f"== {name} ({path}; cases: {cases})\n"); out.flush()
        for case in [cases]:
            r=subprocess.run(['node','--experimental-strip-types','scripts/check-signin-wall.ts'],cwd=ROOT,env={**env,'SIGNIN_WALL_CASE':case},capture_output=True,text=True,timeout=1200)
            lines=[l[:400] for l in r.stdout.splitlines() if l.startswith(('ok ','FAIL','\n')) or 'cases ok' in l]
            out.write('\n'.join(lines)+f"\nexit {r.returncode}\n"); out.flush()
    finally:
        open(p,'w').write(orig)
out.write("BITE DONE\n"); out.close()
