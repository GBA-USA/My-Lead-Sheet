// Usage: node apply.mjs <worktree> <mutant-id>. Applies one mutant by exact string replace; exits 2 if a target is not found exactly once.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = "worker/room-gig.ts";
const U = "src/gig-view.tsx";
const MUTANTS = {
  W1: [[W, '(admin || (row.status !== "planned" && (', "(admin || (("]],
  W2: [[W, "if (row.status !== \"ended\") band.sql.exec(`UPDATE gigs SET status = 'ended'", "band.sql.exec(`UPDATE gigs SET status = 'ended'"]],
  W2b: [
    [
      W,
      "if (row.status !== \"ended\") band.sql.exec(`UPDATE gigs SET status = 'ended'",
      'if (row.status === "ended") throw refused("not-found"); band.sql.exec(`UPDATE gigs SET status = \'ended\'',
    ],
  ],
  W3: [[W, '(admin || (row.status !== "planned" && (', "(admin || (false && ("]],
  W4: [[W, 'const admin = me.role === "admin";', 'const admin = me.role === "admin" && row.status !== "planned";']],
  W5: [[W, "const GIG_ID = /^gig_[A-Za-z0-9_-]{22}$/;", "const GIG_ID = /^gig_[A-Za-z0-9_-]{22,}$/;"]],
  U1: [[U, '((gig.leader === me || gig.backup === me) && status === "live")', "(gig.leader === me || gig.backup === me)"]],
  U2: [[U, 'opened?.gig.status ?? pack?.gig.status ?? "planned"', 'opened?.gig.status ?? "planned"']],
  U3: [[U, "if (asking && !mayEnd) setAsking(false);", ""]],
  U4: [
    [U, "if (me && online) api<BandView>", "if (me) api<BandView>"],
    [U, "}, [me, bandId, online]);", "}, [me, bandId]);"],
  ],
  U5: [[U, "[me, bandId, gigId, pack, shut],", "[me, bandId, gigId, pack === null, shut],"]],
  U6a: [[U, `"bad-request": "This gig isn't there any more.",`, ""]],
  U6b: [[U, `"not-found": "This gig isn't there any more.",`, `"not-found": "That gig isn't in the band any more.",`]],
  U7: [[U, '<p className="account-note">{GETTING_READY}</p>', '<p className="account-note">{NOT_ON_PHONE}</p>']],
  U8: [[U, "{opened?.guest || PASS_OVER.has(problem) ? null : (", "{false ? null : ("]],
  U9: [[U, "const titleId = useId();", 'const titleId = useId();\n  useEffect(() => { Promise.reject(new Error("mutant U9")); }, []);']],
};

const [root, id] = process.argv.slice(2);
const steps = MUTANTS[id];
if (!steps) {
  console.error(`no mutant ${id}`);
  process.exit(2);
}
for (const [file, from, to] of steps) {
  const path = join(root, file);
  const text = readFileSync(path, "utf8");
  const count = text.split(from).length - 1;
  if (count !== 1) {
    console.error(`${id}: ${file} has ${count} copies of the target`);
    process.exit(2);
  }
  writeFileSync(
    path,
    text.replace(from, () => to),
  );
  console.log(`${id}: applied to ${file}`);
}
