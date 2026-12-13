/**
 * RPC fallback: one provider object that sends each call to the RPC that last worked and,
 * when a call fails at the network level (bad gateway, dropped connection, timeout), repeats
 * it on the next RPC in the list. Game and chain rule errors are never repeated elsewhere.
 *
 * Repeating a broadcast on another node is safe: the signed tx carries the account sequence,
 * so the chain applies it at most once.
 */

const TRANSPORT_PATTERNS = [
  /Bad status on response: (5\d\d|429)\b/i,
  /Failed to fetch/i,
  /NetworkError/i,
  /Load failed/i,
  /fetch failed/i,
  /timed out after/i,
  /ECONN(RESET|REFUSED|ABORTED)/i,
  /ETIMEDOUT/i,
  /socket hang up/i,
];

/** True when the error means the RPC could not answer, not that the chain said no. */
export function isTransportError(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err);
  return TRANSPORT_PATTERNS.some((re) => re.test(msg));
}

/** Primary first, then the comma-separated fallbacks, without blanks or repeats. */
export function rpcUrlList(primary: string, fallbacks: string | undefined): string[] {
  const out: string[] = [];
  for (const raw of [primary, ...(fallbacks ?? '').split(',')]) {
    const u = raw.trim();
    if (u && !out.includes(u)) out.push(u);
  }
  return out;
}

/**
 * Builds a provider over `urls`. Connects to the first RPC that answers; fails only when none does.
 * `create` opens a provider for one URL.
 */
export async function fallbackProvider<P extends object>(
  urls: string[],
  create: (url: string) => Promise<P>,
): Promise<P> {
  if (urls.length === 0) throw new Error('no RPC address configured');
  const opened = new Map<number, Promise<P>>();
  const ready = new Map<number, P>();
  let active = 0;

  const open = (i: number): Promise<P> => {
    let p = opened.get(i);
    if (!p) {
      p = create(urls[i]!);
      opened.set(i, p);
      p.then((v) => ready.set(i, v), () => undefined);
      // A failed connect must not stick: a later call tries that RPC again.
      p.catch(() => {
        if (opened.get(i) === p) opened.delete(i);
      });
    }
    return p;
  };

  /** Runs `use` against each RPC in turn, starting with the one that last worked. */
  const withFallback = async <T>(use: (p: P) => Promise<T>): Promise<T> => {
    let lastErr: unknown;
    for (let n = 0; n < urls.length; n++) {
      const i = (active + n) % urls.length;
      let provider: P;
      try {
        provider = await open(i);
      } catch (err) {
        if (!isTransportError(err)) throw err;
        lastErr = err;
        continue;
      }
      try {
        const out = await use(provider);
        active = i;
        return out;
      } catch (err) {
        if (!isTransportError(err)) throw err;
        lastErr = err;
      }
    }
    throw lastErr;
  };

  const first = await withFallback(async (p) => p);

  return new Proxy(first, {
    get(_target, prop) {
      // Never look like a promise, or `await provider` would call into the RPC.
      if (prop === 'then') return undefined;
      // Plain properties come from the provider in use.
      const current = (ready.get(active) ?? first) as Record<PropertyKey, unknown>;
      if (typeof current[prop] !== 'function') return current[prop];
      return (...args: unknown[]) =>
        withFallback((p) => {
          const fn = (p as Record<PropertyKey, unknown>)[prop] as (...a: unknown[]) => Promise<unknown>;
          return Promise.resolve(fn.apply(p, args));
        });
    },
  }) as P;
}
