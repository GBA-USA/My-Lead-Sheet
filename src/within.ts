import { ApiError } from "./sign-in-methods";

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
