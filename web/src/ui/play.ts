import { copy } from '../copy/strings';
import { escapeHtml } from './dom';
import { store } from '../state/store';
import type { AccountClient } from '../account/types';
import { renderSettings } from './settings';
import { fetchSequence, walletFromPrivateKey } from '../chain/wallet';
import { TxClient } from '../chain/tx';
import { TownReads } from '../chain/reads';
import { createProvider } from '../chain/provider';
import { config } from '../config';
import { realmPanicMessage } from '../chain/errors';
import type { TavernStage } from '../stage/tavern';
import {
  CROP_GRAIN,
  CROP_HOPS,
  LISTINGS_PAGE,
  MAX_BUY_QTY,
  MAX_LISTING_PRICE_CG,
  MAX_LISTING_QTY,
  nextListingsOffset,
  parseIntInRange,
  prevListingsOffset,
  shopPriceUgnot,
  shopRefusal,
  validateCrop,
  validateGrainOrHops,
  validateListingPrice,
  validateListingQty,
  validateTownQty,
  type ShopItem,
} from '../chain/limits';
import { businessPanel, crewPanel, marketPanel, seasonPanel, shopPanel, type PanelSnapshot } from './panels';

type Tab = 'business' | 'market' | 'crew' | 'season' | 'shop' | 'settings';

type Snapshot = PanelSnapshot;

export function renderPlay(
  root: HTMLElement,
  client: AccountClient,
  onLoggedOut: () => void,
): void {
  let tab: Tab = 'business';
  let busy = false;
  let listingsOffset = 0;
  let snapshot: Snapshot = {};
  let stage: TavernStage | null = null;
  let stageLoading = false;

  const session = () => store.get().session;

  const setStatus = (msg: string, kind: 'ok' | 'err' | 'pending' | '' = '') => {
    store.setStatus(msg);
    const el = root.querySelector('#status') as HTMLElement | null;
    if (el) {
      el.textContent = msg;
      el.dataset.kind = kind;
    }
  };

  const withTx = async (fn: (tx: TxClient) => Promise<unknown>) => {
    const s = session();
    if (!s?.privateKey) {
      setStatus(copy.notSignedIn, 'err');
      return;
    }
    if (busy) return;
    busy = true;
    snapshot.busy = true;
    setPendingButtons(true);
    setStatus(copy.pendingTx, 'pending');
    let ok = false;
    try {
      const wallet = await walletFromPrivateKey(s.privateKey);
      const tx = new TxClient(wallet, config.townPkg, () => fetchSequence(s.address));
      await fn(tx);
      ok = true;
      setStatus(copy.txOk, 'ok');
    } catch (err) {
      setStatus(realmPanicMessage(err) || copy.txFail, 'err');
    } finally {
      busy = false;
      snapshot.busy = false;
    }
    if (ok) await refresh();
    else setPendingButtons(false);
  };

  const setPendingButtons = (on: boolean) => {
    root.querySelectorAll('button[data-action]').forEach((btn) => {
      (btn as HTMLButtonElement).disabled = on;
    });
  };

  const refresh = async () => {
    const s = session();
    if (!s) return;
    try {
      snapshot.drip = await client.dripStatus(s.address);
    } catch {
      snapshot.drip = undefined;
    }
    try {
      const reads = new TownReads(await createProvider(config.rpcUrl), config.townPkg);
      snapshot.town = await reads.town();
      snapshot.tavern = await reads.tavern(s.address);
      snapshot.season = await reads.season();
      snapshot.top = await reads.top();
      snapshot.topFarms = await reads.topFarms();
      snapshot.listingsOffset = listingsOffset;
      snapshot.listings = await reads.listings(listingsOffset, LISTINGS_PAGE);
      snapshot.crew = await reads.crew(s.address);
      const ids = (snapshot.crew?.crew ?? []).filter(Boolean).slice(0, 3);
      snapshot.villagers = await Promise.all(ids.map((id) => reads.villager(id)));
      const head = await reads.villagers(0, 1);
      const total = head?.total ?? 0;
      const start = Math.max(0, total - 50);
      snapshot.owned = total > 0 ? await reads.villagers(start, 50) : head;
      snapshot.offline = !snapshot.town;
      store.setTownSnapshot(snapshot.town);
      stage?.update(stageData());
    } catch {
      snapshot.offline = true;
    }
    // A logout during this read must not paint the play shell back over the landing page.
    if (session()?.address !== s.address) return;
    paint();
  };

  const clockLine = (): string => {
    const t = snapshot.town;
    if (!t || t.error) return 'Town offline';
    const hh = String(((t.hour % 24) + 24) % 24).padStart(2, '0');
    return `Day ${t.day + 1}, ${hh}:00`;
  };

  const goldLine = (): string => {
    const t = snapshot.tavern;
    if (!t || t.error) return '';
    return `${(t.goldCg / 100).toFixed(2)} gold`;
  };

  let mounted = false;
  const mount = () => {
    const s = session();
    if (!s) return;
    root.innerHTML = `
      <main class="room">
        <div class="scene" id="stage" role="img" aria-label="Your joint on the street at night"></div>
        <header class="topbar">
          <h1 class="brand-sign">${escapeHtml(copy.brand)}</h1>
          <p class="clock" id="clock"></p>
          <p class="purse" id="purse"></p>
        </header>
        <aside class="counter" aria-label="Your joint">
          <p class="who">@${escapeHtml(s.handle)}</p>
          <nav class="plates" aria-label="Play">
            ${tabBtn('business', copy.myBusiness)}
            ${tabBtn('market', copy.market)}
            ${tabBtn('crew', copy.crew)}
            ${tabBtn('season', copy.season)}
            ${tabBtn('shop', copy.shop)}
            ${tabBtn('settings', copy.settings)}
          </nav>
          <section class="panel" id="panel"></section>
          <p class="status" id="status" data-kind="" aria-live="polite">${escapeHtml(store.get().status)}</p>
          <p class="honesty">${escapeHtml(copy.honesty)}</p>
        </aside>
        <div class="portrait-hint">Turn your phone sideways to see the street.</div>
      </main>`;
    root.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tab = (btn as HTMLElement).dataset.tab as Tab;
        paint();
      });
    });
    const stageEl = root.querySelector('#stage') as HTMLElement;
    if (!stageLoading) {
      stageLoading = true;
      void import('../stage/tavern').then(({ TavernStage }) => {
        stageLoading = false;
        if (!root.contains(stageEl)) return;
        stage?.dispose();
        stage = new TavernStage(stageEl);
        stage.update(stageData());
      });
    }
    mounted = true;
  };

  const stageData = () => ({
    town: snapshot.town ?? null,
    tavern: snapshot.tavern ?? null,
    crew: snapshot.crew ?? null,
    villagers: snapshot.villagers ?? [],
  });

  const paint = () => {
    const s = session();
    if (!s) return;
    if (!mounted || !root.querySelector('#panel')) {
      mounted = false;
      mount();
    }
    (root.querySelector('#clock') as HTMLElement).textContent = clockLine();
    (root.querySelector('#purse') as HTMLElement).textContent = goldLine();
    root.querySelectorAll('[data-tab]').forEach((btn) => {
      const on = (btn as HTMLElement).dataset.tab === tab;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-current', on ? 'page' : 'false');
    });
    const panel = root.querySelector('#panel') as HTMLElement;
    if (tab === 'settings') {
      renderSettings(panel, client, () => {
        tab = 'business';
        paint();
      }, () => {
        stage?.dispose();
        stage = null;
        onLoggedOut();
      });
      return;
    }
    panel.innerHTML = panelHtml(tab, s.address, snapshot);

    panel.querySelector('#btn-copy-addr')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(s.address);
        setStatus(copy.addressCopied, 'ok');
      } catch {
        setStatus(s.address, 'ok');
      }
    });

    bindActions(panel, withTx, setStatus, snapshot, {
      offset: () => listingsOffset,
      set: (n) => {
        listingsOffset = n;
      },
      reload: () => {
        void refresh();
      },
    }, () => paint());
  };

  void refresh();
  paint();
}

function tabBtn(id: Tab, label: string): string {
  return `<button type="button" class="plate" data-tab="${id}">${escapeHtml(label)}</button>`;
}

function panelHtml(tab: Tab, address: string, snapshot: Snapshot): string {
  const dripLine = snapshot.drip
    ? snapshot.drip.funded
      ? `${copy.dripFunded} (${snapshot.drip.balanceUgnot} ugnot on server view)`
      : copy.dripPending
    : 'Drip status unavailable';
  const offline = snapshot.offline ? `<p class="hint">${escapeHtml(copy.offlineChain)}</p>` : '';
  if (tab === 'business') return businessPanel(address, snapshot, dripLine, offline);
  if (tab === 'market') return marketPanel(snapshot, offline);
  if (tab === 'crew') return crewPanel(snapshot, offline);
  if (tab === 'season') return seasonPanel(address, snapshot, offline);
  return shopPanel(address, snapshot);
}

function inputValue(root: HTMLElement, name: string): string {
  const el = root.querySelector(`input[name="${name}"]`) as HTMLInputElement | null;
  return el?.value ?? '';
}

function bindActions(
  root: HTMLElement,
  withTx: (fn: (tx: TxClient) => Promise<unknown>) => Promise<void>,
  setStatus: (s: string, kind?: 'ok' | 'err' | 'pending' | '') => void,
  snapshot: Snapshot,
  listings: { offset: () => number; set: (n: number) => void; reload: () => void },
  repaint: () => void,
): void {
  const s = store.get().session;
  const refuse = (msg: string | null): boolean => {
    if (!msg) return false;
    setStatus(msg, 'err');
    return true;
  };
  const on = (action: string, fn: (btn: HTMLElement) => void) => {
    root.querySelectorAll(`[data-action="${action}"]`).forEach((btn) => {
      btn.addEventListener('click', () => fn(btn as HTMLElement));
    });
  };

  on('create-pub', () => {
    void withTx((tx) => tx.createTavern(s?.handle ?? 'joint'));
  });
  on('create-farm', () => {
    const farmName = `${s?.handle ?? 'farm'}_farm`.slice(0, 24);
    void withTx((tx) => tx.createFarm(farmName));
  });
  on('set-price', () => {
    void withTx((tx) => tx.setPrice(600));
  });
  on('hire', () => {
    void withTx((tx) => tx.hire());
  });
  on('brew', () => {
    void withTx((tx) => tx.brew());
  });
  on('settle', () => {
    if (!s) return setStatus(copy.notSignedIn, 'err');
    void withTx((tx) => tx.settle(s.address));
  });
  on('buy-good', (btn) => {
    const good = Number(btn.dataset.good);
    const qty = parseIntInRange(inputValue(root, 'buy-qty'), 1, MAX_BUY_QTY);
    if (refuse(validateGrainOrHops(good) ?? (qty === null ? 'town: quantity must be 1 to 100' : validateTownQty(qty)))) return;
    void withTx((tx) => tx.buyGood(good, qty!));
  });
  on('sell-good', (btn) => {
    const good = Number(btn.dataset.good);
    const qty = parseIntInRange(inputValue(root, 'sell-qty'), 1, MAX_BUY_QTY);
    if (refuse(validateGrainOrHops(good) ?? (qty === null ? 'town: quantity must be 1 to 100' : validateTownQty(qty)))) return;
    void withTx((tx) => tx.sellGood(good, qty!));
  });
  on('set-crop', (btn) => {
    const crop = Number(btn.dataset.crop);
    if (refuse(validateCrop(crop))) return;
    if (crop !== CROP_GRAIN && crop !== CROP_HOPS) return;
    void withTx((tx) => tx.setCrop(crop));
  });
  on('list-goods', (btn) => {
    const good = Number(btn.dataset.good);
    const qty = parseIntInRange(inputValue(root, 'list-qty'), 1, MAX_LISTING_QTY);
    const price = parseIntInRange(inputValue(root, 'list-price'), 1, MAX_LISTING_PRICE_CG);
    if (refuse(validateGrainOrHops(good))) return;
    if (refuse(qty === null ? 'town: listing quantity must be 1 to 200' : validateListingQty(qty))) return;
    if (refuse(price === null ? 'town: listing price must be 50 to 2000 centigold' : validateListingPrice(price))) return;
    void withTx((tx) => tx.listGoods(good, qty!, price!));
  });
  on('buy-listing', () => {
    const id = parseIntInRange(inputValue(root, 'listing-id'), 1, Number.MAX_SAFE_INTEGER);
    const qty = parseIntInRange(inputValue(root, 'listing-qty'), 1, MAX_LISTING_QTY);
    if (id === null) return setStatus('town: quantity must be 1 to what the listing has left', 'err');
    if (refuse(qty === null ? 'town: listing quantity must be 1 to 200' : validateListingQty(qty))) return;
    void withTx((tx) => tx.buyListing(id, qty!));
  });
  on('cancel-listing', () => {
    const id = parseIntInRange(inputValue(root, 'listing-id'), 1, Number.MAX_SAFE_INTEGER);
    if (id === null) return setStatus('town: not your listing', 'err');
    void withTx((tx) => tx.cancelListing(id));
  });
  on('listings-prev', () => {
    listings.set(prevListingsOffset(listings.offset(), LISTINGS_PAGE));
    listings.reload();
  });
  on('listings-next', () => {
    const total = snapshot.listings?.total ?? 0;
    listings.set(nextListingsOffset(listings.offset(), LISTINGS_PAGE, total));
    listings.reload();
  });
  const villagerId = () => inputValue(root, 'villager-id').trim();
  on('assign-villager', () => {
    const id = villagerId();
    if (!id) return setStatus('town: not your villager', 'err');
    void withTx((tx) => tx.assignVillager(id));
  });
  on('unassign-villager', () => {
    const id = villagerId();
    if (!id) return setStatus('town: not in the crew', 'err');
    void withTx((tx) => tx.unassignVillager(id));
  });
  on('buy-round', () => {
    const id = villagerId();
    if (!id) return setStatus('town: not in the crew', 'err');
    void withTx((tx) => tx.buyRound(id));
  });
  on('day-off', () => {
    const id = villagerId();
    if (!id) return setStatus('town: not in the crew', 'err');
    void withTx((tx) => tx.dayOff(id));
  });
  on('buy-item', (btn) => {
    const item = btn.dataset.item as ShopItem | undefined;
    if (item !== 'neon' && item !== 'floor' && item !== 'pack') return;
    const price = shopPriceUgnot(snapshot.town?.shop, item);
    if (refuse(shopRefusal(snapshot.drip?.balanceUgnot, price))) return;
    void withTx(async (tx) => {
      await tx.buyItem(item, BigInt(price));
    }).then(async () => {
      if (item !== 'pack' || !s) return;
      try {
        const reads = new TownReads(await createProvider(config.rpcUrl), config.townPkg);
        const head = await reads.villagers(0, 1);
        const total = head?.total ?? 0;
        const page = total > 0 ? await reads.villagers(Math.max(0, total - 50), 50) : null;
        const mine = (page?.villagers ?? [])
          .filter((v) => v.owner === s.address && !v.error)
          .sort((a, b) => Number(a.id) - Number(b.id));
        const newest = mine.at(-1);
        if (!newest) return;
        snapshot.minted = (await reads.villager(newest.id)) ?? newest;
        repaint();
      } catch {
        /* minted line stays empty; the tx itself already succeeded */
      }
    });
  });
  on('claim-prize', () => {
    const frozen = !!snapshot.season && (snapshot.season.frozen || snapshot.season.state === 'frozen');
    if (!frozen) return setStatus('town: season not frozen', 'err');
    void withTx((tx) => tx.claimPrize());
  });
}
