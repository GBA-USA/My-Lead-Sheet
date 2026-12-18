import sys, subprocess, os, re
ROOT='<scratchpad>/bite'
S='<scratchpad>'
M = {
 'M1-skip-phone-marking': [('src/backup.ts', '  else markPhone();\n', '')],
 'M2-move-keeps-phone-marks': [('src/backup.ts', 'if (leftBy[key]?.[0] === PHONE_HOLDER) delete leftBy[key];', 'if (leftBy[key]?.[0] === "never") delete leftBy[key];')],
 'M3-sync-carries-phone-held': [('src/backup.ts', 'for (const key of leftByOthers(local, account).keys()) local.delete(key);', 'for (const [key, holder] of leftByOthers(local, account)) if (holder !== PHONE_HOLDER) local.delete(key);')],
 'M4-phone-mark-ignores-edits': [('src/storage.ts', 'entry[0] !== account && entry[1] === valuePrint(value)) others.set', 'entry[0] !== account && (entry[1] === valuePrint(value) || entry[0] === "phone")) others.set')],
 'M5-ask-with-nothing-waiting': [('src/backup.ts', 'askPhone(waiting.songs + waiting.setlists > 0 ? account : null);', 'askPhone(account);')],
 'M6-move-onto-account-ids': [('src/backup.ts', 'const to = free(key) ? id : newId(SONG_ROW);', 'const to = id;')],
 'M7-signout-takes-phone-marks': [('src/backup.ts', 'for (const [key, value] of all) next[key] = others.has(key) ? leftBy[key]', 'for (const [key, value] of all) next[key] = others.has(key) && others.get(key) !== PHONE_HOLDER ? leftBy[key]')],
 'M8-delete-takes-phone-songs': [('src/storage.ts', '(owners.has(key) ? owners.get(key) === account : signedIn)', '(owners.has(key) ? owners.get(key) === account || owners.get(key) === PHONE_HOLDER : signedIn)')],
 'M9-mark-on-same-account-back': [('src/backup.ts', '  const state = readState();\n  if (state?.account === account) return;\n  takeInOldLibrary();', '  const state = readState();\n  if (!state || state.account === account) markPhone();\n  if (state?.account === account) return;\n  takeInOldLibrary();')],
 'M10-refused-write-says-moved': [('src/backup.ts', '      } catch {}\n    }\n    return false;\n  }\n  dropPhoneAsk();', '      } catch {}\n    }\n  }\n  dropPhoneAsk();')],
 'M11-buttons-under-44': [('src/account.css', '.account-primary,\n.account-secondary {\n  min-height: 44px;', '.account-primary,\n.account-secondary {\n  min-height: 30px;')],
 'M12-ask-never-shown': [('src/account.tsx', 'waitingWhat !== "" && phoneAskFor() === account.userId', 'waitingWhat !== "" && phoneAskFor() === "never"')],
}
name = sys.argv[1]
phones = sys.argv[2] if len(sys.argv) > 2 else '500'
saved = {}
try:
  for f, a, b in M[name]:
    p = os.path.join(ROOT, f)
    s = saved.get(p) or open(p).read()
    saved.setdefault(p, s)
    cur = open(p).read()
    assert cur.count(a) == 1, (name, f, cur.count(a))
    open(p, 'w').write(cur.replace(a, b))
  env = {k: v for k, v in os.environ.items() if 'proxy' not in k.lower()}
  env['MOVE_SONGS_PHONES'] = phones
  log = f'{S}/logs/bite.{name}.log'
  with open(log, 'w') as out:
    rc = subprocess.call(['flock', '/tmp/mls-auth-checks.lock', 'npm', 'run', 'check:move-songs'], cwd=ROOT, env=env, stdout=out, stderr=subprocess.STDOUT)
  fails = [l[5:l.find(':', 5)] for l in open(log) if l.startswith('FAIL')]
  print(f'{name} exit={rc} FAIL={len(fails)}')
  for x in fails: print('   red:', x[:110])
finally:
  for p, s in saved.items(): open(p, 'w').write(s)
