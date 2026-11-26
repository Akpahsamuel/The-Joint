import { GnoWallet } from '@gnolang/gno-js-client';
import { accountSequence, createProvider, walletFromKey } from './provider';
import { config } from '../config';

export async function walletFromPrivateKey(privateKey: Uint8Array): Promise<GnoWallet> {
  const provider = await createProvider(config.rpcUrl);
  return walletFromKey(privateKey, provider);
}

export async function fetchSequence(address: string): Promise<bigint> {
  const provider = await createProvider(config.rpcUrl);
  return accountSequence(provider, address);
}
