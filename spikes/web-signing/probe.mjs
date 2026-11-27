// THROWAWAY: shape of results and errors (local chain)
import { GnoWallet, GnoJSONRPCProvider } from '@gnolang/gno-js-client';
import { readFileSync } from 'node:fs';
const TOWN = `gno.land/r/${process.env.NS}/jointv1`;
const key = Uint8Array.from(Buffer.from(readFileSync(process.env.KEYFILE, 'utf8').trim(), 'hex'));
const provider = await GnoJSONRPCProvider.create('http://127.0.0.1:26657');
const w = await GnoWallet.fromPrivateKey(key); w.connect(provider);
const fee = { gas_wanted: 30_000_000n, gas_fee: '30000ugnot' };
const dep = new Map([['ugnot', 100_000_000_000]]);
const res = await w.callMethod(TOWN, 'Settle', [await w.getAddress()], 'broadcast_tx_commit', undefined, dep, fee);
console.log('result keys:', Object.keys(res), JSON.stringify(res, (k, v) => typeof v === 'bigint' ? v.toString() : v).slice(0, 700));
try { await w.callMethod(TOWN, 'SetPrice', ['-5'], 'broadcast_tx_commit', undefined, dep, fee); } catch (e) {
  console.log('err class:', e.constructor.name, 'keys:', Object.keys(e), 'msg:', e.message, 'log:', String(e.log ?? e.cause ?? '').slice(0, 400));
}
try { await w.callMethod(TOWN, 'SetPrice', ['-5'], 'broadcast_tx_sync', undefined, dep, fee); } catch (e) { console.log('sync err:', e.message); }
