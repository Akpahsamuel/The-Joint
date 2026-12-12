import { TransactionEndpoint } from '@gnolang/tm2-js-client';
import type { GnoWallet } from '@gnolang/gno-js-client';
import { DEFAULT_CALL_GAS, SETTLE_GAS, feeForGasWanted } from './gas';
import { realmPanicMessage } from './errors';
import { SequenceManager } from './sequence';
import { config } from '../config';
import type { ShopItem } from './limits';

export type TxResult = {
  /** The realm function that ran, e.g. Settle. Shown to the player as proof the action went on chain. */
  method: string;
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

  /**
   * All player actions in this client are crossing functions on the town realm
   * (BuyGood, SellGood, SetCrop, listings, crew, BuyItem, ClaimPrize).
   * The villagers realm is called by the town realm, not by the browser.
   * fundsUgnot is the exact ugnot attached (shop only).
   */
  async call(
    method: string,
    args: string[],
    gasWanted: bigint = DEFAULT_CALL_GAS,
    fundsUgnot?: bigint,
  ): Promise<TxResult> {
    return this.sequences.run(async () => {
      try {
        const fee = feeForGasWanted(gasWanted);
        const maxDeposit = new Map([['ugnot', Number(config.maxDepositUgnot)]]);
        const funds =
          fundsUgnot === undefined ? undefined : new Map([['ugnot', Number(fundsUgnot)]]);
        const res = (await this.wallet.callMethod(
          this.townPkg,
          method,
          args,
          TransactionEndpoint.BROADCAST_TX_COMMIT,
          funds,
          maxDeposit,
          fee,
        )) as unknown as {
          hash?: string;
          height?: string | number;
          deliver_tx?: { GasUsed?: string | number };
        };
        return {
          method,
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

  buyMeal(): Promise<TxResult> {
    return this.call('BuyMeal', []);
  }

  seeDoctor(): Promise<TxResult> {
    return this.call('SeeDoctor', []);
  }

  sleep(): Promise<TxResult> {
    return this.call('Sleep', []);
  }

  brew(): Promise<TxResult> {
    return this.call('Brew', []);
  }

  buyGood(good: number, qty: number): Promise<TxResult> {
    return this.call('BuyGood', [String(good), String(qty)]);
  }

  sellGood(good: number, qty: number): Promise<TxResult> {
    return this.call('SellGood', [String(good), String(qty)]);
  }

  setCrop(crop: number): Promise<TxResult> {
    return this.call('SetCrop', [String(crop)]);
  }

  listGoods(good: number, qty: number, priceCg: number): Promise<TxResult> {
    return this.call('ListGoods', [String(good), String(qty), String(priceCg)]);
  }

  buyListing(id: number, qty: number): Promise<TxResult> {
    return this.call('BuyListing', [String(id), String(qty)]);
  }

  cancelListing(id: number): Promise<TxResult> {
    return this.call('CancelListing', [String(id)]);
  }

  assignVillager(id: string): Promise<TxResult> {
    return this.call('AssignVillager', [id]);
  }

  unassignVillager(id: string): Promise<TxResult> {
    return this.call('UnassignVillager', [id]);
  }

  buyRound(id: string): Promise<TxResult> {
    return this.call('BuyRound', [id]);
  }

  dayOff(id: string): Promise<TxResult> {
    return this.call('DayOff', [id]);
  }

  /** Attaches exactly priceUgnot. The realm rejects any other amount. */
  buyItem(item: ShopItem, priceUgnot: bigint): Promise<TxResult> {
    return this.call('BuyItem', [item], DEFAULT_CALL_GAS, priceUgnot);
  }

  claimPrize(): Promise<TxResult> {
    return this.call('ClaimPrize', []);
  }
}
