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
