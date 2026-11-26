// THROWAWAY: makes one local-chain test key. Prints the address only.
import { GnoWallet } from '@gnolang/gno-js-client';
import { writeFileSync } from 'node:fs';
const key = crypto.getRandomValues(new Uint8Array(32));
const w = await GnoWallet.fromPrivateKey(key);
writeFileSync(process.argv[2], Buffer.from(key).toString('hex'), { mode: 0o600 });
console.log(await w.getAddress());
