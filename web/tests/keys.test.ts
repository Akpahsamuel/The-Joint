import { describe, expect, it } from 'vitest';
import { splitKey, combineShares, assertPairsRebuild } from '../src/keys/split';
import { shareToWords, wordsToShare } from '../src/keys/recovery';
import { bytesEqual } from '../src/keys/bytes';
import { generatePlayerKey } from '../src/keys/generate';

describe('2-of-3 key split', () => {
  it('rebuilds from each pair and rejects a single share', async () => {
    const secret = crypto.getRandomValues(new Uint8Array(32));
    const shares = await splitKey(secret);
    expect(shares.device.length).toBe(33);
    expect(await assertPairsRebuild(secret, shares)).toBe(true);

    // A lone share must not be accepted by combine (library requires >= 2).
    await expect(
      import('shamir-secret-sharing').then((m) => m.combine([shares.device])),
    ).rejects.toThrow(/at least 2/);
    // Duplicate shares are refused.
    await expect(combineShares(shares.device, shares.device)).rejects.toThrow(/unique/);
  });

  it('wrong share pair does not rebuild the original key', async () => {
    const a = crypto.getRandomValues(new Uint8Array(32));
    const b = crypto.getRandomValues(new Uint8Array(32));
    const sa = await splitKey(a);
    const sb = await splitKey(b);
    const mixed = await combineShares(sa.device, sb.server);
    expect(bytesEqual(mixed, a)).toBe(false);
    expect(bytesEqual(mixed, b)).toBe(false);
  });

  it('generatePlayerKey produces a bech32 address and matching pairs', async () => {
    const g = await generatePlayerKey();
    expect(g.address.startsWith('g1')).toBe(true);
    expect(g.recoveryWords).toHaveLength(25);
    expect(await assertPairsRebuild(g.privateKey, g.shares)).toBe(true);
  });
});

describe('recovery words', () => {
  it('round-trips 33-byte share with checksum word', async () => {
    const secret = crypto.getRandomValues(new Uint8Array(32));
    const { recovery } = await splitKey(secret);
    const words = shareToWords(recovery);
    expect(words).toHaveLength(25);
    const back = wordsToShare(words);
    expect(bytesEqual(back, recovery)).toBe(true);
  });

  it('rejects a tampered checksum', async () => {
    const secret = crypto.getRandomValues(new Uint8Array(32));
    const { recovery } = await splitKey(secret);
    const words = shareToWords(recovery);
    words[24] = words[0] === words[24] ? 'abandon' : words[0]!;
    expect(() => wordsToShare(words)).toThrow(/checksum/);
  });
});
