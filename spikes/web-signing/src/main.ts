// THROWAWAY spike U0 (browser half). Runs the same flow as run.mjs inside a real browser bundle.
import { Buffer } from 'buffer';
(globalThis as any).Buffer = Buffer; // the gno client needs a Buffer global in browsers
import { GnoWallet, GnoJSONRPCProvider } from '@gnolang/gno-js-client';
import { TransactionEndpoint } from '@gnolang/tm2-js-client';
import { split, combine } from 'shamir-secret-sharing';
import { wordlist } from '@scure/bip39/wordlists/english.js';

const out = document.getElementById('out')!;
const log = (s: string) => { out.textContent += '\n' + s; };
const params = new URLSearchParams(location.search);
const RPC = params.get('rpc') ?? 'http://127.0.0.1:26657';
const TOWN = params.get('town') ?? '';
const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

// 33 bytes = 264 bits = exactly 24 words of 11 bits (BIP39 wordlist, no checksum in this spike)
function toWords(b: Uint8Array): string[] {
  let bits = ''; for (const x of b) bits += x.toString(2).padStart(8, '0');
  const w: string[] = []; for (let i = 0; i < bits.length; i += 11) w.push(wordlist[parseInt(bits.slice(i, i + 11), 2)]);
  return w;
}
function fromWords(w: string[]): Uint8Array {
  let bits = ''; for (const x of w) bits += wordlist.indexOf(x).toString(2).padStart(11, '0');
  const b = new Uint8Array(33); for (let i = 0; i < 33; i++) b[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  return b;
}

async function main() {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const addr = await (await GnoWallet.fromPrivateKey(key)).getAddress();
  const [dev, srv, rec] = await split(key, 3, 2);
  log(`generated address ${addr}; share bytes ${dev.length}`);
  const words = toWords(rec);
  log(`recovery share as words: ${words.length} words; round trip ok: ${eq(fromWords(words), rec)}`);
  // device share kept in IndexedDB (encrypted-at-rest is done in U1; here: store and read back)
  const db: IDBDatabase = await new Promise((res, rej) => { const r = indexedDB.open('spike', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  await new Promise<void>((res, rej) => { const t = db.transaction('s', 'readwrite'); t.objectStore('s').put(dev, 'device'); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
  const devBack: Uint8Array = await new Promise((res, rej) => { const q = db.transaction('s').objectStore('s').get('device'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  log(`device share survives IndexedDB round trip: ${eq(devBack, dev)}`);

  // new-device path: server share + recovery words
  const key2 = await combine([srv, fromWords(words)]);
  log(`server+recovery(words) rebuild same key: ${eq(key2, key)}`);
  const key3 = await combine([devBack, srv]);
  log(`device(IndexedDB)+server rebuild same key: ${eq(key3, key)}`);

  const provider = await GnoJSONRPCProvider.create(RPC);
  log(`chain status via browser fetch ok; height ${(await provider.getBlockNumber())}`);
  if (TOWN) {
    log('waiting for the harness to fund ' + addr);
    for (let i = 0; i < 60 && (await provider.getBalance(addr, 'ugnot')) === 0; i++) await new Promise((r) => setTimeout(r, 500));
    log('balance ugnot ' + (await provider.getBalance(addr, 'ugnot')));
    const w = await GnoWallet.fromPrivateKey(key3); w.connect(provider);
    const dep = new Map([['ugnot', 100_000_000_000]]);
    const t0 = performance.now();
    try {
      const r = await w.callMethod(TOWN, 'CreateTavern', ['BrowserPub'], TransactionEndpoint.BROADCAST_TX_COMMIT, undefined, dep, { gas_wanted: 30_000_000n, gas_fee: '30000ugnot' });
      log(`CreateTavern from browser: ok gasUsed ${(r as any).deliver_tx.GasUsed} in ${Math.round(performance.now() - t0)}ms`);
      const s = await w.callMethod(TOWN, 'Settle', [addr], TransactionEndpoint.BROADCAST_TX_COMMIT, undefined, dep, { gas_wanted: 27_000_000n, gas_fee: '27000ugnot' });
      log(`Settle from browser: ok gasUsed ${(s as any).deliver_tx.GasUsed}`);
    } catch (e: any) { log(`browser tx failed: ${String(e.message)} | ${String(e.log ?? '').split('\n').find((l: string) => l.includes('VM panic')) ?? ''}`); }
    log(`Render via browser (first 60): ${JSON.stringify((await provider.getRenderOutput(TOWN, '')).slice(0, 60))}`);
  }
  log('DONE');
}
main().catch((e) => log('FAILED: ' + String(e?.stack ?? e).slice(0, 600)));
