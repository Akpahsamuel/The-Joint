import { wordlist } from '@scure/bip39/wordlists/english.js';

/**
 * Encode a 33-byte Shamir share as 24 BIP39 words + a 25th checksum word.
 * The spike used 24 words with no checksum; U1 adds the check word.
 */
export function shareToWords(share: Uint8Array): string[] {
  if (share.length !== 33) throw new Error('recovery share must be 33 bytes');
  let bits = '';
  for (const x of share) bits += x.toString(2).padStart(8, '0');
  const words: string[] = [];
  for (let i = 0; i < 264; i += 11) {
    words.push(wordlist[parseInt(bits.slice(i, i + 11), 2)]!);
  }
  words.push(checksumWord(words));
  return words;
}

export function wordsToShare(words: string[]): Uint8Array {
  if (words.length !== 25) throw new Error('need 25 recovery words');
  const body = words.slice(0, 24);
  const check = words[24]!;
  if (checksumWord(body) !== check) throw new Error('recovery checksum mismatch');
  for (const w of body) {
    if (wordlist.indexOf(w) < 0) throw new Error('unknown recovery word');
  }
  let bits = '';
  for (const w of body) bits += wordlist.indexOf(w).toString(2).padStart(11, '0');
  const out = new Uint8Array(33);
  for (let i = 0; i < 33; i++) out[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  return out;
}

function checksumWord(words24: string[]): string {
  // Simple checksum: XOR of word indices, mapped into the wordlist.
  let x = 0;
  for (const w of words24) {
    const i = wordlist.indexOf(w);
    if (i < 0) throw new Error('unknown recovery word');
    x ^= i;
  }
  return wordlist[x % wordlist.length]!;
}
