import { build } from "esbuild";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

const TRIES = 1000;
const WARM_UP = 200;
/**
 * The tries run in batches, the cases taking turns, and each case keeps its quietest batch. Process CPU is counted for
 * the whole process, so other work on the machine (another check, a browser) only ever adds to it: one mean over all
 * the tries swung from 0.8 to 2.6 ms for the same code. A handler that really costs more pays it in every batch.
 */
const BATCHES = 5;
const BATCH_TRIES = TRIES / BATCHES;

async function loadDirectory() {
  const result = await build({
    stdin: { contents: `export { ACCOUNT_ROUTES, createAccountTables } from "./worker/directory-account.ts"; export { handleDirectoryRequest } from "./worker/directory-http.ts";`, resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "silent",
  });
  const dir = mkdtempSync(join(tmpdir(), "sign-in-cpu-"));
  const file = join(dir, "directory.mjs");
  writeFileSync(file, result.outputFiles[0].text);
  try {
    return await import(pathToFileURL(file).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Durable Object storage over an in-memory node:sqlite database, with only what the account routes use. Like the
 * Durable Object's own `sql.exec`, a query text is prepared once and reused, so parsing SQL is not counted as the handler's.
 */
function memoryStorage() {
  const db = new DatabaseSync(":memory:");
  const prepared = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
  return {
    sql: {
      exec(query: string, ...bindings: unknown[]) {
        let statement = prepared.get(query);
        if (!statement) prepared.set(query, (statement = db.prepare(query)));
        const returnsRows = statement.columns().length > 0;
        const rows = returnsRows ? (statement.all(...(bindings as never[])) as Record<string, unknown>[]) : [];
        const rowsWritten = returnsRows ? (/^\s*select/i.test(query) ? 0 : rows.length) : Number(statement.run(...(bindings as never[])).changes);
        return { toArray: () => rows, one: () => rows[0], rowsWritten };
      },
    },
    transactionSync<T>(fn: () => T): T {
      db.exec("SAVEPOINT t");
      try {
        const result = fn();
        db.exec("RELEASE t");
        return result;
      } catch (error) {
        db.exec("ROLLBACK TO t");
        db.exec("RELEASE t");
        throw error;
      }
    },
    setAlarm: async () => {},
  };
}

/**
 * Process CPU per password sign-in through the real Directory handler in V8, without workerd's hops.
 * It counts every thread and building each Request, so it is an upper bound on the handler's own CPU.
 */
export async function signInCpuMs(pepper: string): Promise<Record<string, number>> {
  const directory = await loadDirectory();
  const storage = memoryStorage();
  directory.createAccountTables(storage.sql);
  const env = { APP_ORIGIN: "https://app.example.test", SESSION_SECRET: "cpu-only-session-secret-0123456789abcdef", PASSWORD_PEPPER: pepper };
  const salt = Buffer.alloc(16, 5).toString("base64url");
  const key = Buffer.alloc(32, 6).toString("base64url");
  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    directory.handleDirectoryRequest(
      new Request(`https://app.example.test${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }),
      storage,
      env,
      directory.ACCOUNT_ROUTES,
    ) as Promise<Response>;

  if ((await post("/api/auth/password/create", { name: "Cpu", handle: "cpucheck", salt, key })).status !== 200) throw new Error("sign-in-cpu: making the account failed");
  for (let n = 0; n < WARM_UP; n += 1) await post("/api/auth/password/sign-in", { handle: "cpucheck", key });

  return cpuPerTryMs([
    ["right password", () => post("/api/auth/password/sign-in", { handle: "cpucheck", key }), 200],
    ["right password with an address", () => post("/api/auth/password/sign-in", { handle: "cpucheck", key }, { "cf-connecting-ip": "198.51.100.7" }), 200],
    ["unknown @name, records misses", (n) => post("/api/auth/password/sign-in", { handle: `nobody${n}`, key }, { "cf-connecting-ip": `203.0.113.${n % 250}` }), 401],
  ]);
}

export type CpuCase = [label: string, attempt: (n: number) => Promise<{ status: number }>, status: number];

/** Process CPU per try of each case over `TRIES` tries, try `n` of a case getting `n`. */
export async function cpuPerTryMs(cases: CpuCase[]): Promise<Record<string, number>> {
  const perTry: Record<string, number> = {};
  for (let batch = 0; batch < BATCHES; batch += 1) {
    for (const [label, attempt, status] of cases) {
      const start = process.cpuUsage();
      for (let n = batch * BATCH_TRIES; n < (batch + 1) * BATCH_TRIES; n += 1) {
        const reply = await attempt(n);
        if (reply.status !== status) throw new Error(`sign-in-cpu: ${label} answered ${reply.status}, not ${status}`);
      }
      const used = process.cpuUsage(start);
      perTry[label] = Math.min(perTry[label] ?? Infinity, (used.user + used.system) / 1000 / BATCH_TRIES);
    }
  }
  return perTry;
}
