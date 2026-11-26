import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { generatePlayerKey, addressFromPrivateKey } from '../src/keys/generate';
import { bytesEqual, toBase64, fromBase64 } from '../src/keys/bytes';
import {
  clearDeviceVault,
  loadPrivateKey,
  savePrivateKey,
  tamperDeviceVault,
} from '../src/keys/deviceVault';
import { isValidHandle, handleError } from '../src/keys/handle';
import { passwordError, passwordStrength } from '../src/keys/password';
import { GnoWallet } from '@gnolang/gno-js-client';

describe('key generation and address', () => {
  it('produces a bech32 address matching the private key', async () => {
    const g = await generatePlayerKey();
    expect(g.privateKey.length).toBe(32);
    expect(g.address.startsWith('g1')).toBe(true);
    expect(await addressFromPrivateKey(g.privateKey)).toBe(g.address);
  });

  it('signs a message deterministically for the same key', async () => {
    const key = crypto.getRandomValues(new Uint8Array(32));
    const msg = new TextEncoder().encode('tavern-town-sign-test');
    const w1 = await GnoWallet.fromPrivateKey(key);
    const w2 = await GnoWallet.fromPrivateKey(new Uint8Array(key));
    const sig1 = new Uint8Array(await w1.getSigner().signData(msg));
    const sig2 = new Uint8Array(await w2.getSigner().signData(msg));
    expect(bytesEqual(sig1, sig2)).toBe(true);
    expect(sig1.length).toBeGreaterThan(0);
    expect(await w1.getAddress()).toBe(await w2.getAddress());
  });
});

describe('device vault', () => {
  it('encrypt/decrypt round trip', async () => {
    await clearDeviceVault();
    const key = crypto.getRandomValues(new Uint8Array(32));
    await savePrivateKey(key);
    const back = await loadPrivateKey();
    expect(back).not.toBeNull();
    expect(bytesEqual(back!, key)).toBe(true);
    // Round-trip through base64 as the wire format does.
    expect(toBase64(back!)).toBe(toBase64(key));
    expect(fromBase64(toBase64(key)).length).toBe(32);
  });

  it('refuses tampered ciphertext', async () => {
    await clearDeviceVault();
    const key = crypto.getRandomValues(new Uint8Array(32));
    await savePrivateKey(key);
    await tamperDeviceVault();
    expect(await loadPrivateKey()).toBeNull();
  });
});

describe('handle and password rules', () => {
  it('validates handles', () => {
    expect(isValidHandle('ab')).toBe(false);
    expect(isValidHandle('has-dash')).toBe(false);
    expect(isValidHandle('good_handle')).toBe(true);
    expect(handleError('ab')).toMatch(/3/);
  });

  it('enforces password min length and strength labels', () => {
    expect(passwordError('short')).toBeTruthy();
    expect(passwordError('password12')).toBeNull();
    expect(passwordStrength('short').score).toBe(0);
    expect(passwordStrength('password12').score).toBeGreaterThan(0);
  });
});

describe('removed modules', () => {
  it('does not ship Shamir or recovery modules', () => {
    const keys = join(process.cwd(), 'src', 'keys');
    expect(existsSync(join(keys, 'split.ts'))).toBe(false);
    expect(existsSync(join(keys, 'recovery.ts'))).toBe(false);
  });
});
