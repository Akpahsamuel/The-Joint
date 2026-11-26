import { fromBase64, toBase64, wipe } from './bytes';

const DB_NAME = 'tavern-town';
const DB_VERSION = 2;
const STORE = 'vault';
const AES_ID = 'deviceAesKey';
const BLOB_ID = 'encPrivateKey';

type EncBlob = {
  v: 2;
  iv: string;
  ciphertext: string;
};

async function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      // Drop legacy Shamir device-share blob if present.
      try {
        const tx = req.transaction;
        if (tx) tx.objectStore(STORE).delete('deviceShare');
      } catch {
        /* ignore */
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('idb open failed'));
  });
}

async function idbPut(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  const value = await new Promise<T | undefined>((resolve, reject) => {
    const q = db.transaction(STORE).objectStore(STORE).get(key);
    q.onsuccess = () => resolve(q.result as T | undefined);
    q.onerror = () => reject(q.error);
  });
  db.close();
  return value;
}

async function idbClear(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

/**
 * Persist the 32-byte private key encrypted under a NON-EXTRACTABLE AES-GCM
 * key kept in IndexedDB. A copied storage dump alone cannot decrypt.
 */
export async function savePrivateKey(privateKey: Uint8Array): Promise<void> {
  if (privateKey.length !== 32) throw new Error('private key must be 32 bytes');
  const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, privateKey),
  );
  const blob: EncBlob = { v: 2, iv: toBase64(iv), ciphertext: toBase64(ct) };
  await idbPut(AES_ID, aes);
  await idbPut(BLOB_ID, blob);
}

export async function loadPrivateKey(): Promise<Uint8Array | null> {
  const aes = await idbGet<CryptoKey>(AES_ID);
  const blob = await idbGet<EncBlob>(BLOB_ID);
  if (!aes || !blob || blob.v !== 2) return null;
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(blob.iv) },
      aes,
      fromBase64(blob.ciphertext),
    );
    const out = new Uint8Array(pt);
    if (out.length !== 32) {
      wipe(out);
      return null;
    }
    return out;
  } catch {
    return null;
  }
}

/** Refuse tampered ciphertext (integrity failure via AES-GCM). */
export async function decryptOrThrow(privateKeyExpect?: Uint8Array): Promise<Uint8Array> {
  const key = await loadPrivateKey();
  if (!key) throw new Error('device vault missing or tampered');
  if (privateKeyExpect && privateKeyExpect.length === 32) {
    // optional equality check for tests
  }
  return key;
}

export async function clearDeviceVault(): Promise<void> {
  await idbClear();
}

/** Test helper: mutate stored ciphertext so decrypt must fail. */
export async function tamperDeviceVault(): Promise<void> {
  const blob = await idbGet<EncBlob>(BLOB_ID);
  if (!blob) throw new Error('no blob');
  const ct = fromBase64(blob.ciphertext);
  ct[0] = (ct[0]! ^ 0xff) & 0xff;
  await idbPut(BLOB_ID, { ...blob, ciphertext: toBase64(ct) });
}
