/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config';
import path from 'node:path';

const RPC = process.env.VITE_RPC_URL ?? 'https://rpc.onyx.testnets.gno.land:443';
const ACCOUNT = process.env.VITE_ACCOUNT_URL ?? 'http://127.0.0.1:8080';

export default defineConfig({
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
    headers: {
      'Content-Security-Policy': [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data:",
        "font-src 'self'",
        `connect-src 'self' ${RPC} ${ACCOUNT} https://accounts.google.com http://127.0.0.1:26657 http://127.0.0.1:26881 http://127.0.0.1:18080`,
        "worker-src 'self'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; '),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
