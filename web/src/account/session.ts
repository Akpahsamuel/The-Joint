import type { AccountClient, LoginResponse } from './types';
import { solvePow } from './pow';
import { generatePlayerKey, wipeGenerated } from '../keys/generate';
import { fromBase64, toBase64, wipe } from '../keys/bytes';
import { clearDeviceVault, loadPrivateKey, savePrivateKey } from '../keys/deviceVault';
import { isValidHandle, normalizeHandle } from '../keys/handle';
import { passwordError } from '../keys/password';
import { store } from '../state/store';

export async function activateSession(
  handle: string,
  address: string,
  keyBlobB64: string,
): Promise<void> {
  const privateKey = fromBase64(keyBlobB64);
  if (privateKey.length !== 32) {
    wipe(privateKey);
    throw new Error('bad key material');
  }
  await savePrivateKey(privateKey);
  store.setSession({ handle, address, privateKey });
}

export async function restoreSession(client: AccountClient): Promise<boolean> {
  try {
    const me = await client.me();
    let key = await loadPrivateKey();
    if (!key) {
      // PROVISIONAL(19c)
      const { keyBlob } = await client.sessionKey();
      key = fromBase64(keyBlob);
      if (key.length !== 32) {
        wipe(key);
        return false;
      }
      await savePrivateKey(key);
    }
    store.setSession({ handle: me.handle, address: me.address, privateKey: key });
    return true;
  } catch {
    return false;
  }
}

export async function signupWithPassword(
  client: AccountClient,
  opts: { handle: string; email?: string; password: string },
): Promise<void> {
  const handle = normalizeHandle(opts.handle);
  if (!isValidHandle(handle)) throw new Error('bad handle');
  const pwErr = passwordError(opts.password);
  if (pwErr) throw new Error(pwErr);
  const g = await generatePlayerKey();
  try {
    const pow = await client.getPow();
    const nonce = await solvePow(pow.challenge, pow.difficulty);
    // PROVISIONAL(19c)
    await client.signup({
      handle,
      email: opts.email?.trim() || undefined,
      password: opts.password,
      address: g.address,
      keyBlob: toBase64(g.privateKey),
      pow: { challenge: pow.challenge, nonce },
    });
    await activateSession(handle, g.address, toBase64(g.privateKey));
  } finally {
    wipeGenerated(g);
  }
}

export async function loginWithPassword(
  client: AccountClient,
  opts: { handle?: string; email?: string; password: string },
): Promise<LoginResponse> {
  // PROVISIONAL(19c)
  const res = await client.login(opts);
  await activateSession(res.handle, res.address, res.keyBlob);
  return res;
}

export async function completeGoogleSignup(
  client: AccountClient,
  opts: { session: string; handle: string },
): Promise<void> {
  const handle = normalizeHandle(opts.handle);
  if (!isValidHandle(handle)) throw new Error('bad handle');
  const g = await generatePlayerKey();
  try {
    const pow = await client.getPow();
    const nonce = await solvePow(pow.challenge, pow.difficulty);
    // PROVISIONAL(19c)
    const res = await client.signupGoogle({
      session: opts.session,
      handle,
      address: g.address,
      keyBlob: toBase64(g.privateKey),
      pow: { challenge: pow.challenge, nonce },
    });
    await activateSession(res.handle, res.address, toBase64(g.privateKey));
  } finally {
    wipeGenerated(g);
  }
}

export async function applyExchangeLogin(
  handle: string,
  address: string,
  keyBlob: string,
): Promise<void> {
  await activateSession(handle, address, keyBlob);
}

export async function logout(client: AccountClient): Promise<void> {
  try {
    // PROVISIONAL(19c)
    await client.logout();
  } catch {
    /* still wipe local */
  }
  await clearDeviceVault();
  store.logout();
}
