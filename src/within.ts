import { ApiError, api } from "./sign-in-methods";

/** How long a screen waits on a read before it shows the offline words and a way on. `api()` itself never gives up. */
export const READ_TIMEOUT_MS = 15_000;

/** `work`, or a `timed-out` ApiError once `ms` pass with no answer. The request itself may still land. */
export function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new ApiError("timed-out")), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * `fetch` for a read: a `timed-out` ApiError once `READ_TIMEOUT_MS` pass with no headers, or after them with no body
 * bytes, so a big body on a slow link still lands and a silent server does not hold the screen.
 */
async function quietFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const stop = new AbortController();
  const quiet = <T>(work: Promise<T>) => within(work, READ_TIMEOUT_MS).catch((error: unknown) => {
    stop.abort();
    throw error;
  });
  const response = await quiet(fetch(input, { ...init, signal: stop.signal }));
  if (!response.body) return response;
  const reader = response.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (let part = await quiet(reader.read()); !part.done; part = await quiet(reader.read())) chunks.push(part.value);
  const reply = new Response(new Blob(chunks), { status: response.status, statusText: response.statusText, headers: response.headers });
  return Object.defineProperty(reply, "url", { value: response.url });
}

/** `api()` for a screen's read, ending in a `timed-out` ApiError when the server goes quiet (see `quietFetch`). */
export const read = <T>(path: string, body?: object) => api<T>(path, body, quietFetch);
