// THROWAWAY spike U0 (node half): 2-of-3 key split, rebuild, sign, broadcast on a LOCAL gnodev chain.
// Prints addresses, gas and results only. Never prints key material or shares.
import { GnoWallet, GnoJSONRPCProvider } from '@gnolang/gno-js-client';
import { split, combine } from 'shamir-secret-sharing';
import { readFileSync } from 'node:fs';

const RPC = process.env.RPC ?? 'http://127.0.0.1:26657';
const NS = process.env.NS;
const TOWN = `gno.land/r/${NS}/jointv1`;
const keyHex = readFileSync(process.env.KEYFILE, 'utf8').trim();
const key = Uint8Array.from(Buffer.from(keyHex, 'hex'));
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const addrOf = async (k) => (await GnoWallet.fromPrivateKey(k)).getAddress();

// ---- 1. split and rebuild checks
const shares = await split(key, 3, 2);
const [dev, srv, rec] = shares;
console.log('share bytes:', shares.map((s) => s.length).join(','), '(key', key.length, ')');
const want = await addrOf(key);
for (const [name, pair] of [['device+server', [dev, srv]], ['server+recovery', [srv, rec]], ['device+recovery', [dev, rec]]]) {
  const back = await combine(pair);
  console.log(name, 'rebuilds same key:', eq(back, key), 'same address:', (await addrOf(back)) === want);
}
for (const [name, s] of [['device', dev], ['server', srv], ['recovery', rec]]) {
  let r;
  try { r = await combine([s]); } catch (e) { r = `throws: ${e.message}`; }
  console.log('single share', name, typeof r === 'string' ? r : `combine gave a ${r.length}-byte value, equals key: ${eq(r, key)}`);
}
const wrong = (await split(crypto.getRandomValues(new Uint8Array(32)), 3, 2))[1];
const mixed = await combine([dev, wrong]);
console.log('device + share of another key -> same key:', eq(mixed, key), 'same address:', (await addrOf(mixed)) === want);

// ---- 2. sign and broadcast with the rebuilt key (device+server)
const rebuilt = await combine([dev, srv]);
const provider = await GnoJSONRPCProvider.create(RPC);
const wallet = await GnoWallet.fromPrivateKey(rebuilt);
wallet.connect(provider);
const addr = await wallet.getAddress();
console.log('address', addr, 'balance ugnot', await provider.getBalance(addr, 'ugnot'));

const fee = (gas) => ({ gas_wanted: BigInt(gas), gas_fee: `${Math.ceil(gas / 1000)}ugnot` });
const maxDep = new Map([['ugnot', 100_000_000_000]]);
async function call(method, args, gas) {
  const t0 = Date.now();
  const res = await wallet.callMethod(TOWN, method, args, 'broadcast_tx_commit', undefined, maxDep, fee(gas));
  const d = res.deliver_tx ?? res;
  console.log(`${method}(${args.join(',')}) code=${d.ResponseBase?.Error ? 'ERR' : 'ok'} gasUsed=${d.gas_used} wanted=${d.gas_wanted} ${Date.now() - t0}ms`);
  return res;
}
try { await call('CreateTavern', ['SpikePub'], 30_000_000); } catch (e) { console.log('CreateTavern failed:', String(e.message ?? e).slice(0, 300)); }
try { await call('Hire', [], 30_000_000); } catch (e) { console.log('Hire failed:', String(e.message ?? e).slice(0, 300)); }
try { await call('Settle', [addr], 27_000_000); } catch (e) { console.log('Settle failed:', String(e.message ?? e).slice(0, 300)); }

// ---- 3. a realm panic message as seen by the client
try { await call('SetPrice', ['-5'], 30_000_000); } catch (e) { console.log('expected failure message:', String(e.message ?? e).slice(0, 300)); }

// ---- 4. reads
const render = await provider.getRenderOutput(TOWN, '');
console.log('Render("") first 200 chars:', JSON.stringify(render.slice(0, 200)));
const ev = await provider.evaluateExpression(TOWN, `GetTavern("${addr}")`);
console.log('GetTavern qeval raw:', JSON.stringify(ev).slice(0, 400));
console.log('CurrentGameHour qeval:', JSON.stringify(await provider.evaluateExpression(TOWN, 'CurrentGameHour()')));
console.log('GoodPriceCg(0) qeval:', JSON.stringify(await provider.evaluateExpression(TOWN, 'GoodPriceCg(0)')));
console.log('Top() qeval:', JSON.stringify(await provider.evaluateExpression(TOWN, 'Top()')).slice(0, 300));
