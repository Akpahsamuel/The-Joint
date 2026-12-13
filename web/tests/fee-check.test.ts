import { describe, expect, it } from 'vitest';
import { ACTION_FEE_UGNOT, feeRefusal } from '../src/chain/gas';

describe('fee check before sending an action', () => {
  it('an action costs at most 0.03 GNOT in fee', () => {
    expect(ACTION_FEE_UGNOT).toBe(30_000);
  });

  it('refuses a wallet that cannot pay the fee, with both amounts', () => {
    expect(feeRefusal(25_100)).toBe(
      'Not enough testnet GNOT for the network fee: this needs about 0.030 GNOT and your account has 0.025 GNOT.',
    );
  });

  it('lets a wallet with enough through', () => {
    expect(feeRefusal(30_000)).toBeNull();
    expect(feeRefusal(2_025_100)).toBeNull();
  });

  it('counts GNOT the action itself sends on top of the fee', () => {
    expect(feeRefusal(1_000_000, 1_000_000)).toMatch(/needs about 1\.030 GNOT/);
  });

  it('does not block when the balance is unknown', () => {
    expect(feeRefusal(undefined)).toBeNull();
    expect(feeRefusal(Number.NaN)).toBeNull();
  });
});

describe('top-up failure text', () => {
  it('explains each server answer in plain words', async () => {
    const { topupFailText } = await import('../src/chain/gas');
    expect(topupFailText('top-up limit for today reached')).toMatch(/limit for today is used up/);
    expect(topupFailText('drip paused: funder below floor')).toMatch(/paused right now/);
    expect(topupFailText('daily drip cap reached')).toMatch(/paused right now/);
    expect(topupFailText('top-up timed out after 60s')).toMatch(/did not go through/);
  });
});
