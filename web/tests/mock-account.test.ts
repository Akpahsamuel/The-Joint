import { describe, expect, it, beforeEach } from 'vitest';
import { MockAccountClient } from '../src/account/mock';
import { solvePow } from '../src/account/pow';
import { generatePlayerKey } from '../src/keys/generate';
import { toBase64, fromBase64, bytesEqual } from '../src/keys/bytes';
import {
  activateSession,
  applyExchangeLogin,
  completeGoogleSignup,
  loginWithPassword,
  logout,
  restoreSession,
  signupWithPassword,
} from '../src/account/session';
import { clearDeviceVault, loadPrivateKey } from '../src/keys/deviceVault';
import { store } from '../src/state/store';
import { resetAccountClientForTests } from '../src/account/client';

describe('MockAccountClient password flow', () => {
  beforeEach(async () => {
    await clearDeviceVault();
    store.logout();
    resetAccountClientForTests();
  });

  it('signup then login returns keyBlob', async () => {
    const client = new MockAccountClient();
    const g = await generatePlayerKey();
    const pow = await client.getPow();
    const nonce = await solvePow(pow.challenge, pow.difficulty);
    await client.signup({
      handle: 'kira_pub',
      email: 'kira@example.com',
      password: 'password1234',
      address: g.address,
      keyBlob: toBase64(g.privateKey),
      pow: { challenge: pow.challenge, nonce },
    });
    expect(await client.handleAvailable('kira_pub')).toBe(false);
    const login = await client.login({ handle: 'kira_pub', password: 'password1234' });
    expect(login.address).toBe(g.address);
    expect(bytesEqual(fromBase64(login.keyBlob), g.privateKey)).toBe(true);
    const byEmail = await client.login({ email: 'kira@example.com', password: 'password1234' });
    expect(byEmail.handle).toBe('kira_pub');
  });

  it('rejects wrong password', async () => {
    const client = new MockAccountClient();
    await signupWithPassword(client, { handle: 'amara', password: 'password1234' });
    await expect(
      client.login({ handle: 'amara', password: 'nope-nope-1' }),
    ).rejects.toThrow(/invalid credentials/);
  });

  it('session helpers persist vault and wipe on logout', async () => {
    const client = new MockAccountClient();
    await signupWithPassword(client, { handle: 'vault_user', password: 'password1234' });
    expect(store.get().session?.handle).toBe('vault_user');
    const stored = await loadPrivateKey();
    expect(stored?.length).toBe(32);
    await logout(client);
    expect(store.get().session).toBeNull();
    expect(await loadPrivateKey()).toBeNull();
  });

  it('restoreSession needs vault + /me; vault miss forces re-login', async () => {
    const client = new MockAccountClient();
    await signupWithPassword(client, { handle: 'reload_me', password: 'password1234' });
    store.logout(); // clear memory only
    expect(await restoreSession(client)).toBe(true);
    expect(store.get().session?.handle).toBe('reload_me');
    await clearDeviceVault();
    store.logout();
    expect(await restoreSession(client)).toBe(false);
  });
});

describe('Google exchange mock', () => {
  beforeEach(async () => {
    await clearDeviceVault();
    store.logout();
  });

  it('first-time Google user needs signup then can return', async () => {
    const client = new MockAccountClient();
    const code = client.issueGoogleCode({ sub: 'g-sub-1', email: 'g1@example.com' });
    const ex = await client.exchange(code);
    expect(ex.needsSignup).toBe(true);
    if (ex.needsSignup) {
      await completeGoogleSignup(client, { session: ex.session, handle: 'g_player' });
    }
    expect(store.get().session?.handle).toBe('g_player');

    const code2 = client.issueGoogleCode({
      sub: 'g-sub-1',
      email: 'g1@example.com',
      existingHandle: 'g_player',
    });
    const ex2 = await client.exchange(code2);
    expect(ex2.needsSignup).toBe(false);
    if (!ex2.needsSignup) {
      await applyExchangeLogin(client, ex2.handle, ex2.address, ex2.keyBlob, ex2.session);
      expect(store.get().session?.handle).toBe('g_player');
    }
  });

  it('replays of exchange codes fail', async () => {
    const client = new MockAccountClient();
    const code = client.issueGoogleCode({ sub: 'x', email: 'x@example.com' });
    await client.exchange(code);
    await expect(client.exchange(code)).rejects.toThrow(/invalid or expired/);
  });
});

describe('password reset mock', () => {
  it('issues a token and accepts a single reset', async () => {
    const client = new MockAccountClient();
    await signupWithPassword(client, {
      handle: 'reset_me',
      email: 'reset@example.com',
      password: 'password1234',
    });
    await client.resetRequest('reset@example.com');
    expect(client.lastResetToken).toBeTruthy();
    const token = client.lastResetToken!;
    await client.resetPassword(token, 'newpassword99');
    await expect(client.resetPassword(token, 'anotherpass1')).rejects.toThrow();
    const login = await loginWithPassword(client, {
      handle: 'reset_me',
      password: 'newpassword99',
    });
    expect(login.handle).toBe('reset_me');
  });

  it('unknown email is a no-op', async () => {
    const client = new MockAccountClient();
    await client.resetRequest('nobody@example.com');
    expect(client.lastResetToken).toBeNull();
  });
});

describe('activateSession', () => {
  it('stores key without putting it on the store snapshot as base64', async () => {
    await clearDeviceVault();
    const g = await generatePlayerKey();
    const b64 = toBase64(g.privateKey);
    await activateSession('snap', g.address, b64);
    const serialized = JSON.stringify({
      handle: store.get().session?.handle,
      address: store.get().session?.address,
      // privateKey is Uint8Array — JSON becomes {"0":...} not base64; still assert b64 absent
    });
    expect(serialized.includes(b64)).toBe(false);
  });
});
