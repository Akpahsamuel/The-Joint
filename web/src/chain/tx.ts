import { TransactionEndpoint } from '@gnolang/tm2-js-client';
import type { GnoWallet } from '@gnolang/gno-js-client';
import { DEFAULT_CALL_GAS, SETTLE_GAS, feeForGasWanted } from './gas';
import { realmPanicMessage } from './errors';
import { SequenceManager } from './sequence';
import { config } from '../config';

export type TxResult = {
  hash: string;
  gasUsed: number;
  height: number;
};

export class TxClient {
  readonly sequences: SequenceManager;

  constructor(
    private readonly wallet: GnoWallet,
    private readonly townPkg: string,
    fetchSequence: () => Promise<bigint>,
  ) {
    this.sequences = new SequenceManager(fetchSequence);
  }

  async call(method: string, args: string[], gasWanted: bigint = DEFAULT_CALL_GAS): Promise<TxResult> {
    return this.sequences.run(async () => {
      try {
        const fee = feeForGasWanted(gasWanted);
        const maxDeposit = new Map([['ugnot', Number(config.maxDepositUgnot)]]);
        const res = (await this.wallet.callMethod(
          this.townPkg,
          method,
          args,
          TransactionEndpoint.BROADCAST_TX_COMMIT,
          undefined,
          maxDeposit,
          fee,
        )) as unknown as {
          hash?: string;
          height?: string | number;
          deliver_tx?: { GasUsed?: string | number };
        };
        return {
          hash: String(res.hash ?? ''),
          gasUsed: Number(res.deliver_tx?.GasUsed ?? 0),
          height: Number(res.height ?? 0),
        };
      } catch (err) {
        throw new Error(realmPanicMessage(err));
      }
    });
  }

  settle(owner: string): Promise<TxResult> {
    return this.call('Settle', [owner], SETTLE_GAS);
  }

  createTavern(name: string): Promise<TxResult> {
    return this.call('CreateTavern', [name]);
  }

  createFarm(name: string): Promise<TxResult> {
    return this.call('CreateFarm', [name]);
  }

  setPrice(priceCg: number): Promise<TxResult> {
    return this.call('SetPrice', [String(priceCg)]);
  }

  hire(): Promise<TxResult> {
    return this.call('Hire', []);
  }

  brew(): Promise<TxResult> {
    return this.call('Brew', []);
  }
}
