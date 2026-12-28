// Times POST /api/bands/gig/list for a band with 30 planned gigs, this tree against a checkout of the base.
// node reports/live-session-server/list-time.mjs <base tree>
// The trees take turns in blocks of 50 reads, base first, then this tree first, so drift falls on both.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const GIGS = 30;
const READS = 50;
const ROUNDS = 6;
const LIMIT = 1.25;
const median = (times) => {
  const sorted = [...times].sort((a, b) => a - b);
  return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;
};

async function serve() {
  const { Phone, startApi } = await import(pathToFileURL(join(process.cwd(), "scripts/api-session.ts")).href);
  const { worker, base } = await startApi();
  const ada = new Phone(base);
  const call = async (path, body, headers) => {
    const reply = await ada.call(path, body, headers);
    assert.equal(reply.status, 200, `${path} ${JSON.stringify(reply.body)}`);
    return reply.body;
  };
  assert.equal((await ada.createAccount("Ada Lowe")).status, 200);
  const { bandId } = await call("/api/bands/create", { name: "The Late Shift" });
  const song = { chordpro: "{title: Porch Light}\n{key: G}\n[G]Play it" };
  const { songId } = await call("/api/bands/library/share-song", { bandId, song, choice: "public", localId: null }, { "X-Song-Shape": "chordpro" });
  const { setlistId } = await call("/api/bands/library/share-setlist", { bandId, name: "Friday", songIds: [songId], tags: [], choice: "public", localId: null });
  const date = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  for (let i = 0; i < GIGS; i += 1) {
    const gigId = `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
    await call("/api/bands/gig/plan", { bandId, gigId, setlistId, name: `Night ${i}`, date });
  }
  process.on("message", async (message) => {
    if (message === "stop") {
      await worker.dispose();
      process.exit(0);
    }
    const times = [];
    for (let i = 0; i < READS; i += 1) {
      const from = performance.now();
      const list = await call("/api/bands/gig/list", { bandId });
      times.push(performance.now() - from);
      assert.equal(list.gigs.length, GIGS, "every read lists all 30 gigs");
    }
    process.send(times);
  });
  process.send("ready");
}

async function compare(baseTree) {
  const start = async (cwd) => {
    const child = fork(fileURLToPath(import.meta.url), ["serve"], { cwd, execArgv: ["--experimental-strip-types"] });
    const next = () =>
      new Promise((done, fail) => {
        child.once("message", done);
        child.once("exit", (code) => fail(new Error(`${cwd} stopped, exit ${code}`)));
      });
    assert.equal(await next(), "ready");
    return { child, read: () => (child.send("read"), next()) };
  };
  const [base, here] = await Promise.all([start(resolve(baseTree)), start(resolve(import.meta.dirname, "../.."))]);
  await base.read();
  await here.read();
  const blocks = { base: [], here: [] };
  for (let round = 0; round < ROUNDS; round += 1) {
    const order = round % 2 ? ["here", "base"] : ["base", "here"];
    for (const name of order) blocks[name].push(await (name === "base" ? base : here).read());
  }
  for (const { child } of [base, here]) child.send("stop");
  for (const [name, runs] of Object.entries(blocks)) console.log(`${name}: medians of ${READS} reads, ms: ${runs.map((run) => median(run).toFixed(2)).join(", ")}; all ${ROUNDS * READS}: ${median(runs.flat()).toFixed(2)}`);
  const ratio = median(blocks.here.flat()) / median(blocks.base.flat());
  console.log(`${ratio <= LIMIT ? "ok  " : "FAIL"} this tree / base = ${ratio.toFixed(3)}, limit ${LIMIT}`);
  process.exitCode = ratio <= LIMIT ? 0 : 1;
}

await (process.argv[2] === "serve" ? serve() : compare(process.argv[2]));
