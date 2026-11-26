import { fromBase64, toBase64 } from './bytes';

const DB_NAME = 'tavern-town';
const STORE = 'device';
const KEY_ID = 'deviceShare';

async function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function deriveAesKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 210_000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export type EncryptedShareBlob = {
  v: 1;
  salt: string;
  iv: string;
  ciphertext: string;
};

/** Encrypt the device share under a password-derived key and store in IndexedDB. */
export async function saveDeviceShare(password: string, share: Uint8Array): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(password, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, share));
  const blob: EncryptedShareBlob = {
    v: 1,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(ct),
  };
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(blob, KEY_ID);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadDeviceShare(password: string): Promise<Uint8Array | null> {
  const db = await openDb();
  const blob = await new Promise<EncryptedShareBlob | undefined>((resolve, reject) => {
    const q = db.transaction(STORE).objectStore(STORE).get(KEY_ID);
    q.onsuccess = () => resolve(q.result as EncryptedShareBlob | undefined);
    q.onerror = () => reject(q.error);
  });
  db.close();
  if (!blob || blob.v !== 1) return null;
  const key = await deriveAesKey(password, fromBase64(blob.salt));
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(blob.iv) },
      key,
      fromBase64(blob.ciphertext),
    );
    return new Uint8Array(pt);
  } catch {
    return null;
  }
}

export async function clearDeviceShare(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(KEY_ID);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
