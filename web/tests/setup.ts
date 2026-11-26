import { webcrypto } from 'node:crypto';
import { TextEncoder, TextDecoder } from 'node:util';
import { Buffer } from 'buffer';

// Vitest/jsdom: ensure Web Crypto + TextEncoder + Buffer for gno client.
const g = globalThis as typeof globalThis & {
  crypto: Crypto;
  TextEncoder: typeof TextEncoder;
  TextDecoder: typeof TextDecoder;
  Buffer: typeof Buffer;
};
if (!g.crypto?.subtle) g.crypto = webcrypto as unknown as Crypto;
if (!g.TextEncoder) g.TextEncoder = TextEncoder;
if (!g.TextDecoder) g.TextDecoder = TextDecoder;
g.Buffer = Buffer;
