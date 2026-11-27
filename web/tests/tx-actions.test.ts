import { describe, expect, it } from 'vitest';
import { TransactionEndpoint } from '@gnolang/tm2-js-client';
import { TxClient } from '../src/chain/tx';
import { TownReads } from '../src/chain/reads';
import { DEFAULT_CALL_GAS, SETTLE_GAS } from '../src/chain/gas';
import {
  LISTINGS_PAGE,
  MSG_NEED_GNOT,
  SHOP_PRICE_UGNOT,
  listingsPath,
  nextListingsOffset,
  prevListingsOffset,
  shopRefusal,
} from '../src/chain/limits';
import { MockAccountClient } from '../src/account/mock';
import { signupWithPassword } from '../src/account/session';
import { clearDeviceVault } from '../src/keys/deviceVault';
import { store } from '../src/state/store';
import { renderPlay } from '../src/ui/play';

const TOWN = 'gno.land/r/joint/town';

type Call = {
  path: string;
  method: string;
  args: string[] | null;
  endpoint: unknown;
  funds?: Map<string, number>;
  fee?: { gas_wanted: bigint; gas_fee: string };
};

function fakeWallet() {
  const calls: Call[] = [];
  return {
    calls,
    wallet: {
      async callMethod(
        path: string,
        method: string,
        args: string[] | null,
        endpoint: unknown,
        funds?: Map<string, number>,
        _maxDeposit?: Map<string, number>,
        fee?: { gas_wanted: bigint; gas_fee: string },
      ) {
        calls.push({ path, method, args, endpoint, funds, fee });
        return { hash: 'abc', height: 1, deliver_tx: { GasUsed: 1 } };
      },
    },
  };
}

async function client(): Promise<{ tx: TxClient; calls: Call[] }> {
  const { wallet, calls } = fakeWallet();
  const tx = new TxClient(wallet as never, TOWN, async () => 0n);
  return { tx, calls };
}

function expectCall(call: Call, method: string, args: string[], funds?: number) {
  expect(call.path).toBe(TOWN);
  expect(call.method).toBe(method);
  expect(call.args).toEqual(args);
  expect(call.endpoint).toBe(TransactionEndpoint.BROADCAST_TX_COMMIT);
  expect(call.fee).toEqual({
    gas_wanted: method === 'Settle' ? SETTLE_GAS : DEFAULT_CALL_GAS,
    gas_fee: method === 'Settle' ? '27000ugnot' : '30000ugnot',
  });
  if (funds === undefined) {
    expect(call.funds).toBeUndefined();
  } else {
    expect(call.funds?.get('ugnot')).toBe(funds);
  }
}

describe('realm actions', () => {
  it('BuyGood', async () => {
    const { tx, calls } = await client();
    await tx.buyGood(1, 5);
    expectCall(calls[0]!, 'BuyGood', ['1', '5']);
  });

  it('SellGood', async () => {
    const { tx, calls } = await client();
    await tx.sellGood(2, 3);
    expectCall(calls[0]!, 'SellGood', ['2', '3']);
  });

  it('SetCrop', async () => {
    const { tx, calls } = await client();
    await tx.setCrop(1);
    expectCall(calls[0]!, 'SetCrop', ['1']);
  });

  it('ListGoods', async () => {
    const { tx, calls } = await client();
    await tx.listGoods(1, 10, 200);
    expectCall(calls[0]!, 'ListGoods', ['1', '10', '200']);
  });

  it('BuyListing', async () => {
    const { tx, calls } = await client();
    await tx.buyListing(4, 2);
    expectCall(calls[0]!, 'BuyListing', ['4', '2']);
  });

  it('CancelListing', async () => {
    const { tx, calls } = await client();
    await tx.cancelListing(4);
    expectCall(calls[0]!, 'CancelListing', ['4']);
  });

  it('AssignVillager', async () => {
    const { tx, calls } = await client();
    await tx.assignVillager('7');
    expectCall(calls[0]!, 'AssignVillager', ['7']);
  });

  it('UnassignVillager', async () => {
    const { tx, calls } = await client();
    await tx.unassignVillager('7');
    expectCall(calls[0]!, 'UnassignVillager', ['7']);
  });

  it('BuyRound', async () => {
    const { tx, calls } = await client();
    await tx.buyRound('7');
    expectCall(calls[0]!, 'BuyRound', ['7']);
  });

  it('DayOff', async () => {
    const { tx, calls } = await client();
    await tx.dayOff('7');
    expectCall(calls[0]!, 'DayOff', ['7']);
  });

  it('BuyItem attaches the exact shop price', async () => {
    const { tx, calls } = await client();
    await tx.buyItem('neon', BigInt(SHOP_PRICE_UGNOT.neon));
    expectCall(calls[0]!, 'BuyItem', ['neon'], SHOP_PRICE_UGNOT.neon);
    await tx.buyItem('floor', BigInt(SHOP_PRICE_UGNOT.floor));
    expectCall(calls[1]!, 'BuyItem', ['floor'], SHOP_PRICE_UGNOT.floor);
    await tx.buyItem('pack', BigInt(SHOP_PRICE_UGNOT.pack));
    expectCall(calls[2]!, 'BuyItem', ['pack'], SHOP_PRICE_UGNOT.pack);
  });

  it('ClaimPrize sends no coins', async () => {
    const { tx, calls } = await client();
    await tx.claimPrize();
    expectCall(calls[0]!, 'ClaimPrize', []);
  });

  it('shop refuses to send when the balance is below the price', () => {
    expect(shopRefusal(1_000_000, SHOP_PRICE_UGNOT.neon)).toBe(MSG_NEED_GNOT);
    expect(shopRefusal(undefined, SHOP_PRICE_UGNOT.pack)).toBe(MSG_NEED_GNOT);
    expect(shopRefusal(SHOP_PRICE_UGNOT.neon, SHOP_PRICE_UGNOT.neon)).toBeNull();
  });

  it('listings pagination paths stay inside 1..50', () => {
    expect(listingsPath(0, 10)).toBe('api/listings/0/10');
    expect(listingsPath(20, 100)).toBe('api/listings/20/50');
    expect(listingsPath(-4, 0)).toBe('api/listings/0/1');
    expect(nextListingsOffset(0, LISTINGS_PAGE, 25)).toBe(10);
    expect(nextListingsOffset(20, LISTINGS_PAGE, 25)).toBe(20);
    expect(prevListingsOffset(10, LISTINGS_PAGE)).toBe(0);
  });

  it('TownReads asks for the listings page', async () => {
    const paths: string[] = [];
    const provider = {
      async getRenderOutput(_pkg: string, path: string) {
        paths.push(path);
        return '{"offset":10,"count":10,"total":25,"listings":[]}';
      },
    };
    const reads = new TownReads(provider as never, TOWN);
    const page = await reads.listings(10, 10);
    expect(paths).toEqual(['api/listings/10/10']);
    expect(page?.total).toBe(25);
    expect(page?.offset).toBe(10);
  });
});

describe('shop panel refuses a poor balance', () => {
  it('does not start a chain wait when GNOT is below the neon price', async () => {
    await clearDeviceVault();
    store.logout();
    document.body.innerHTML = '<div id="root"></div>';
    const client = new MockAccountClient();
    await signupWithPassword(client, { handle: 'poor_pub', password: 'password1234' });
    const root = document.getElementById('root')!;
    renderPlay(root, client, () => undefined);
    await new Promise((r) => setTimeout(r, 30));
    (root.querySelector('[data-tab="shop"]') as HTMLButtonElement).click();
    (root.querySelector('[data-action="buy-item"][data-item="neon"]') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 20));
    const status = root.querySelector('#status')?.textContent ?? '';
    expect(status).toContain('more testnet GNOT');
    expect(status).not.toContain('Waiting for the chain');
  });
});
