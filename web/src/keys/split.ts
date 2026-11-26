import { split, combine } from 'shamir-secret-sharing';
import { bytesEqual } from './bytes';

export type KeyShares = {
  device: Uint8Array;
  server: Uint8Array;
  recovery: Uint8Array;
};

/** 2-of-3 Shamir split of a 32-byte private key. Shares are 33 bytes. */
export async function splitKey(secret: Uint8Array): Promise<KeyShares> {
  if (secret.length !== 32) throw new Error('key must be 32 bytes');
  const [device, server, recovery] = await split(secret, 3, 2);
  return { device, server, recovery };
}

export async function combineShares(a: Uint8Array, b: Uint8Array): Promise<Uint8Array> {
  return combine([a, b]);
}

export async function assertPairsRebuild(secret: Uint8Array, shares: KeyShares): Promise<boolean> {
  const pairs: [Uint8Array, Uint8Array][] = [
    [shares.device, shares.server],
    [shares.server, shares.recovery],
    [shares.device, shares.recovery],
  ];
  for (const [x, y] of pairs) {
    const back = await combineShares(x, y);
    if (!bytesEqual(back, secret)) return false;
  }
  return true;
}
