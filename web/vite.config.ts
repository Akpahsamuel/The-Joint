/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import path from 'node:path';
import { defaultRpcFallbacks } from './src/chain/rpc-defaults';

// Endpoints come from the shell or from .env files (loadEnv), the same sources the app code sees.
let RPC = process.env.VITE_RPC_URL ?? 'https://rpc.onyx.testnets.gno.land:443';
let ACCOUNT = process.env.VITE_ACCOUNT_URL ?? 'http://127.0.0.1:8080';
// Fallback RPCs must be allowed in connect-src too, or the browser blocks the switch.
let RPC_FALLBACKS = defaultRpcFallbacks(process.env.VITE_CHAIN_ID ?? 'onyx-1');

// One Content-Security-Policy, built from the configured endpoints, used both as the dev-server header and
// as the <meta> tag in index.html (%JOINT_CSP%). frame-ancestors only works as a real HTTP header, so the
// meta copy leaves it out; set it on the static host.
const LOCAL_DEV = 'http://127.0.0.1:26657 http://127.0.0.1:26881 http://127.0.0.1:18080 http://localhost:18080';
function csp(includeLocal: boolean, header: boolean): string {
  const fallbacks = RPC_FALLBACKS.split(',').map((u) => u.trim()).filter((u) => u && u !== RPC);
  const connect = ["'self'", RPC, ...new Set(fallbacks), ACCOUNT, 'https://accounts.google.com', includeLocal ? LOCAL_DEV : '']
    .filter(Boolean)
    .join(' ');
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect}`,
    "worker-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    header ? "frame-ancestors 'none'" : '',
  ]
    .filter(Boolean)
    .join('; ');
}

export default defineConfig(({ command, mode }) => {
  const fileEnv = loadEnv(mode, __dirname, 'VITE_');
  RPC = process.env.VITE_RPC_URL ?? fileEnv.VITE_RPC_URL ?? RPC;
  ACCOUNT = process.env.VITE_ACCOUNT_URL ?? fileEnv.VITE_ACCOUNT_URL ?? ACCOUNT;
  const chainId = process.env.VITE_CHAIN_ID ?? fileEnv.VITE_CHAIN_ID ?? 'onyx-1';
  RPC_FALLBACKS = process.env.VITE_RPC_FALLBACK_URLS || fileEnv.VITE_RPC_FALLBACK_URLS || defaultRpcFallbacks(chainId);
  return {
  plugins: [
    {
      name: 'joint-csp',
      transformIndexHtml(html: string) {
        return html.replace('%JOINT_CSP%', csp(command === 'serve', false));
      },
    },
  ],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  define: {
    global: 'globalThis',
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  server: {
    headers: { 'Content-Security-Policy': csp(true, true) },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
};
});
