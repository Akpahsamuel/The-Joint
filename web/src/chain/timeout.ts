/** How long one chain read may take before the app treats the town as unreachable. */
export const READ_TIMEOUT_MS = 10_000;

/** Rejects if `p` has not settled within `ms`. The underlying request is not cancelled. */
export function withTimeout<T>(p: Promise<T>, ms: number, what = 'request'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${Math.round(ms / 1000)}s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Wait before the next automatic retry: 5s, 10s, 20s, then every 30s. */
export function retryDelayMs(attempt: number): number {
  return Math.min(30_000, 5_000 * 2 ** Math.max(0, attempt));
}
