import { GnoWallet } from '@gnolang/gno-js-client';
import { wipe } from './bytes';

export type GeneratedAccount = {
  address: string;
  /** In-memory private key (32 bytes). Wipe after vault/server hand-off. */
  privateKey: Uint8Array;
};

export async function generatePlayerKey(): Promise<GeneratedAccount> {
  const privateKey = crypto.getRandomValues(new Uint8Array(32));
  const wallet = await GnoWallet.fromPrivateKey(privateKey);
  const address = await wallet.getAddress();
  return { address, privateKey };
}

export async function addressFromPrivateKey(privateKey: Uint8Array): Promise<string> {
  const wallet = await GnoWallet.fromPrivateKey(privateKey);
  return wallet.getAddress();
}

export function wipeGenerated(g: GeneratedAccount): void {
  wipe(g.privateKey);
}
