#!/usr/bin/env node
/** Write a throwaway funder mnemonic + address. Never prints the mnemonic. */
import { writeFileSync } from 'node:fs';
import { generateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { GnoWallet } from '@gnolang/gno-js-client';

const outMnemonic = process.argv[2];
const outAddr = process.argv[3];
if (!outMnemonic || !outAddr) {
  console.error('usage: gen-funder.mjs <mnemonic-file> <addr-file>');
  process.exit(2);
}
const m = generateMnemonic(wordlist, 128);
const w = await GnoWallet.fromMnemonic(m);
writeFileSync(outMnemonic, m.trim() + '\n', { mode: 0o600 });
writeFileSync(outAddr, (await w.getAddress()) + '\n', { mode: 0o600 });
console.log('funder address written');
