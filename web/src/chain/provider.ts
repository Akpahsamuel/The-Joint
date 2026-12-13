import { Buffer } from 'buffer';
import { GnoJSONRPCProvider, GnoWallet } from '@gnolang/gno-js-client';
import { config } from '../config';
import { fallbackProvider, rpcUrlList } from './fallback';
import { READ_TIMEOUT_MS, withTimeout } from './timeout';

/** Ensure Buffer exists before any gno client use (U0 finding). */
export function ensureBuffer(): void {
  const g = globalThis as { Buffer?: typeof Buffer };
  if (!g.Buffer) g.Buffer = Buffer;
}

// Opening a provider sends a /status request to the node first, so reuse one per URL
// instead of paying that round trip on every read and every action.
const providers = new Map<string, Promise<GnoJSONRPCProvider>>();

/** One provider for `rpcUrl` that moves to the configured fallback RPCs when it cannot be reached. */
export async function createProvider(rpcUrl: string): Promise<GnoJSONRPCProvider> {
  ensureBuffer();
  let p = providers.get(rpcUrl);
  if (!p) {
    const urls = rpcUrlList(rpcUrl, config.rpcFallbackUrls);
    p = fallbackProvider(urls, (url) =>
      withTimeout(GnoJSONRPCProvider.create(url), READ_TIMEOUT_MS, 'connecting to the chain'),
    );
    providers.set(rpcUrl, p);
    // A failed connect must not stick: the next call tries again.
    p.catch(() => {
      if (providers.get(rpcUrl) === p) providers.delete(rpcUrl);
    });
  }
  return p;
}

export async function walletFromKey(privateKey: Uint8Array, provider: GnoJSONRPCProvider): Promise<GnoWallet> {
  ensureBuffer();
  const w = await GnoWallet.fromPrivateKey(privateKey);
  w.connect(provider);
  return w;
}

export async function accountSequence(provider: GnoJSONRPCProvider, address: string): Promise<bigint> {
  // getAccountNumberAndSequence or evaluate — gno-js-client exposes getAccountSequence in some versions.
  // Fall back to height-safe path via provider helpers when available.
  const anyP = provider as unknown as {
    getAccountSequence?: (addr: string) => Promise<number | bigint>;
    getAccountNumberAndSequence?: (addr: string) => Promise<{ sequence: number | bigint }>;
  };
  if (typeof anyP.getAccountSequence === 'function') {
    return BigInt(await anyP.getAccountSequence(address));
  }
  if (typeof anyP.getAccountNumberAndSequence === 'function') {
    const r = await anyP.getAccountNumberAndSequence(address);
    return BigInt(r.sequence);
  }
  // Unknown account starts at 0.
  return 0n;
}
