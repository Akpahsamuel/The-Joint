import { GnoWallet } from '@gnolang/gno-js-client';
import { splitKey, type KeyShares } from './split';
import { shareToWords } from './recovery';
import { wipe } from './bytes';

export type GeneratedAccount = {
  address: string;
  shares: KeyShares;
  /** 25 recovery words (24 share + checksum). Shown once. */
  recoveryWords: string[];
  /** In-memory private key; wipe after session start materials are stored. */
  privateKey: Uint8Array;
};

export async function generatePlayerKey(): Promise<GeneratedAccount> {
  const privateKey = crypto.getRandomValues(new Uint8Array(32));
  const wallet = await GnoWallet.fromPrivateKey(privateKey);
  const address = await wallet.getAddress();
  const shares = await splitKey(privateKey);
  const recoveryWords = shareToWords(shares.recovery);
  return { address, shares, recoveryWords, privateKey };
}

export function wipeGenerated(g: GeneratedAccount): void {
  wipe(g.privateKey);
  wipe(g.shares.device);
  wipe(g.shares.server);
  wipe(g.shares.recovery);
}
