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

type Tab = 'business' | 'market' | 'crew' | 'season' | 'shop' | 'settings';

export function renderPlay(
  root: HTMLElement,
  client: AccountClient,
  onLoggedOut: () => void,
): void {
  let tab: Tab = 'business';
  let busy = false;
  let snapshot: {
    drip?: { funded: boolean; balanceUgnot: number };
    town?: unknown;
    tavern?: unknown;
    season?: unknown;
    top?: unknown;
    listings?: unknown;
    crew?: unknown;
  } = {};

  const session = () => store.get().session;

  const setStatus = (msg: string) => {
    store.setStatus(msg);
    const el = root.querySelector('#status');
    if (el) el.textContent = msg;
  };

  const withTx = async (fn: (tx: TxClient) => Promise<unknown>) => {
    const s = session();
    if (!s?.privateKey) {
      setStatus('Not signed in.');
      return;
    }
    if (busy) return;
    busy = true;
    setStatus(copy.pendingTx);
    try {
      const wallet = await walletFromPrivateKey(s.privateKey);
      const tx = new TxClient(wallet, config.townPkg, () => fetchSequence(s.address));
      await fn(tx);
      setStatus('Confirmed.');
      await refresh();
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Action failed');
    } finally {
      busy = false;
    }
  };

  const refresh = async () => {
    const s = session();
    if (!s) return;
    try {
      // PROVISIONAL(19c)
      snapshot.drip = await client.dripStatus(s.address);
    } catch {
      snapshot.drip = undefined;
    }
    try {
      const reads = new TownReads(await createProvider(config.rpcUrl), config.townPkg);
      snapshot.town = await reads.town().catch(() => null);
      snapshot.tavern = await reads.tavern(s.address).catch(() => null);
      snapshot.season = await reads.season().catch(() => null);
      snapshot.top = await reads.top().catch(() => null);
      snapshot.listings = await reads.listings(0, 10).catch(() => null);
      snapshot.crew = await reads.crew(s.address).catch(() => null);
      store.setTownSnapshot(snapshot.town);
    } catch {
      /* offline / undeployed — panels still usable */
    }
    paint();
  };

  const paint = () => {
    const s = session();
    if (!s) {
      onLoggedOut();
      return;
    }
    if (tab === 'settings') {
      renderSettings(root, client, () => {
        tab = 'business';
        paint();
      }, onLoggedOut);
      return;
    }

    root.innerHTML = `
      <main class="shell play">
        <header class="play-head">
          <h1 class="brand small">${escapeHtml(copy.brand)}</h1>
          <p class="handle">@${escapeHtml(s.handle)}</p>
          <nav class="tabs" aria-label="Play">
            ${tabBtn('business', copy.myBusiness)}
            ${tabBtn('market', copy.market)}
            ${tabBtn('crew', copy.crew)}
            ${tabBtn('season', copy.season)}
            ${tabBtn('shop', copy.shop)}
            ${tabBtn('settings', copy.settings)}
          </nav>
        </header>
        <div class="stage-frame" role="img" aria-label="Town stage">Town stage (2D)</div>
        <div class="portrait-hint">Rotate your phone for the town stage.</div>
        <section class="panel" id="panel">${panelHtml(tab, s.address, snapshot)}</section>
        <p class="honesty">${escapeHtml(copy.honesty)}</p>
        <p class="status" id="status" aria-live="polite">${escapeHtml(store.get().status)}</p>
      </main>`;

    root.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tab = (btn as HTMLElement).dataset.tab as Tab;
        paint();
      });
    });

    bindActions(root, withTx, setStatus);
  };

  void refresh();
  paint();
}

function tabBtn(id: Tab, label: string): string {
  return `<button type="button" class="secondary" data-tab="${id}">${escapeHtml(label)}</button>`;
}

function panelHtml(
  tab: Tab,
  address: string,
  snapshot: {
    drip?: { funded: boolean; balanceUgnot: number };
    tavern?: unknown;
    season?: unknown;
    top?: unknown;
    listings?: unknown;
    crew?: unknown;
  },
): string {
  const drip = snapshot.drip
    ? `Drip: ${snapshot.drip.funded ? 'funded' : 'not funded'} · ${snapshot.drip.balanceUgnot} ugnot (server view)`
    : 'Drip status unavailable';
  if (tab === 'business') {
    return `
      <h2>${escapeHtml(copy.myBusiness)}</h2>
      <p class="hint">${escapeHtml(drip)}</p>
      <p class="mono">${escapeHtml(address)}</p>
      <pre class="snapshot">${escapeHtml(JSON.stringify(snapshot.tavern ?? { note: 'No on-chain pub yet (or RPC offline).' }, null, 2))}</pre>
      <div class="row">
        <button type="button" data-action="create-pub">${escapeHtml(copy.createPub)}</button>
        <button type="button" data-action="create-farm">${escapeHtml(copy.createFarm)}</button>
        <button type="button" data-action="set-price">${escapeHtml(copy.setPrice)}</button>
        <button type="button" data-action="hire">${escapeHtml(copy.hire)}</button>
        <button type="button" data-action="brew">${escapeHtml(copy.brew)}</button>
        <button type="button" data-action="settle">${escapeHtml(copy.settleNow)}</button>
      </div>
      <p class="hint">${escapeHtml(copy.settleHint)}</p>`;
  }
  if (tab === 'market') {
    return `
      <h2>${escapeHtml(copy.market)}</h2>
      <pre class="snapshot">${escapeHtml(JSON.stringify(snapshot.listings ?? { note: 'Listings unavailable offline.' }, null, 2))}</pre>`;
  }
  if (tab === 'crew') {
    return `
      <h2>${escapeHtml(copy.crew)}</h2>
      <pre class="snapshot">${escapeHtml(JSON.stringify(snapshot.crew ?? { note: 'Crew unavailable offline.' }, null, 2))}</pre>`;
  }
  if (tab === 'season') {
    return `
      <h2>${escapeHtml(copy.season)}</h2>
      <pre class="snapshot">${escapeHtml(JSON.stringify({ season: snapshot.season, top: snapshot.top }, null, 2))}</pre>`;
  }
  return `
    <h2>${escapeHtml(copy.shop)}</h2>
    <p class="honesty">${escapeHtml(copy.shopFundingNote)}</p>
    <p class="mono">${escapeHtml(address)}</p>`;
}

function bindActions(
  root: HTMLElement,
  withTx: (fn: (tx: TxClient) => Promise<unknown>) => Promise<void>,
  setStatus: (s: string) => void,
): void {
  const s = store.get().session;
  root.querySelector('[data-action="create-pub"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.createTavern(s?.handle ?? 'pub'));
  });
  root.querySelector('[data-action="create-farm"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.createFarm((s?.handle ?? 'farm') + '_farm'));
  });
  root.querySelector('[data-action="set-price"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.setPrice(100));
  });
  root.querySelector('[data-action="hire"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.hire());
  });
  root.querySelector('[data-action="brew"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.brew());
  });
  root.querySelector('[data-action="settle"]')?.addEventListener('click', () => {
    if (!s) return setStatus('Not signed in.');
    void withTx((tx) => tx.settle(s.address));
  });
}
