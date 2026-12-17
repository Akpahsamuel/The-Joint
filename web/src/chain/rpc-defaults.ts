/**
 * Onyx RPCs the app may fall back to, in order. Shared by the app config and by vite.config.ts,
 * which must allow each of them in the Content-Security-Policy connect-src or the browser blocks them.
 * Override with VITE_RPC_FALLBACK_URLS (comma-separated).
 */
export const DEFAULT_RPC_FALLBACK_URLS = [
  'https://rpc.onyx.testnets.gno.land:443',
  'https://gno.rpc.testnet.cumulo.me',
  'https://rpc.apollo-validator.eu/gnoland-onyx',
].join(',');

/** Mainnet (gnoland-1). Only RPCs we have checked for browser access; add more with VITE_RPC_FALLBACK_URLS. */
export const MAINNET_RPC_FALLBACK_URLS = ['https://rpc.gno.land:443'].join(',');

export const MAINNET_CHAIN_ID = 'gnoland-1';

/** Fallback RPCs for a chain. A mainnet app must never fall back to a testnet RPC, or the reverse. */
export function defaultRpcFallbacks(chainId: string): string {
  return chainId === MAINNET_CHAIN_ID ? MAINNET_RPC_FALLBACK_URLS : DEFAULT_RPC_FALLBACK_URLS;
}
