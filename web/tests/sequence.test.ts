import { describe, expect, it } from 'vitest';
import { SequenceManager, isSequenceMismatch } from '../src/chain/sequence';
import { feeForGasWanted, SETTLE_GAS } from '../src/chain/gas';
import { realmPanicMessage } from '../src/chain/errors';

describe('SequenceManager', () => {
  it('serializes calls and increments sequence', async () => {
    let seq = 7n;
    const sm = new SequenceManager(async () => seq);
    const seen: bigint[] = [];
    await sm.run(async (s) => {
      seen.push(s);
      return 'a';
    });
    await sm.run(async (s) => {
      seen.push(s);
      return 'b';
    });
    expect(seen).toEqual([7n, 8n]);
  });

  it('retries once on sequence mismatch', async () => {
    let fetches = 0;
    let live = 3n;
    const sm = new SequenceManager(async () => {
      fetches++;
      return live;
    });
    let attempts = 0;
    const result = await sm.run(async (s) => {
      attempts++;
      if (attempts === 1) {
        live = 10n;
        throw new Error('sequence mismatch: expected 10');
      }
      return s;
    });
    expect(result).toBe(10n);
    expect(fetches).toBe(2);
    expect(attempts).toBe(2);
  });

  it('detects sequence mismatch messages', () => {
    expect(isSequenceMismatch(new Error('sequence mismatch'))).toBe(true);
    expect(isSequenceMismatch(new Error('boom'))).toBe(false);
  });
});

describe('gas and errors', () => {
  it('fees are 1 ugnot per 1000 gas', () => {
    expect(feeForGasWanted(SETTLE_GAS)).toEqual({
      gas_wanted: 27_000_000n,
      gas_fee: '27000ugnot',
    });
  });

  it('strips VM panic text', () => {
    expect(
      realmPanicMessage({
        message: 'TM2Error',
        log: 'VM panic: town: price must be 200 to 1200 centigold',
      }),
    ).toBe('town: price must be 200 to 1200 centigold');
  });
});
