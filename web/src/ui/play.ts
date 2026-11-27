import { copy } from '../copy/strings';
import { escapeHtml } from './dom';
import { store } from '../state/store';
import type { AccountClient } from '../account/types';
import { renderSettings } from './settings';
import { fetchSequence, walletFromPrivateKey } from '../chain/wallet';
import { TxClient } from '../chain/tx';
import type { CrewJson, ListingsJson, SeasonJson, TavernJson, TopJson, TownJson } from '../chain/reads';
import { TownReads } from '../chain/reads';
import { createProvider } from '../chain/provider';
import { config } from '../config';
import { realmPanicMessage } from '../chain/errors';
import type { TavernStage } from '../stage/tavern';
import type { VillagerJson } from '../chain/reads';

type Tab = 'business' | 'market' | 'crew' | 'season' | 'shop' | 'settings';

type Snapshot = {
  drip?: { funded: boolean; balanceUgnot: number };
  town?: TownJson | null;
  tavern?: TavernJson | null;
  season?: SeasonJson | null;
  top?: TopJson | null;
  listings?: ListingsJson | null;
  crew?: CrewJson | null;
  villagers?: (VillagerJson | null)[];
  offline?: boolean;
};

export function renderPlay(
  root: HTMLElement,
  client: AccountClient,
  onLoggedOut: () => void,
): void {
  let tab: Tab = 'business';
  let busy = false;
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
    setStatus(copy.pendingTx, 'pending');
    try {
      const wallet = await walletFromPrivateKey(s.privateKey);
      const tx = new TxClient(wallet, config.townPkg, () => fetchSequence(s.address));
      await fn(tx);
      setStatus(copy.txOk, 'ok');
      await refresh();
    } catch (err) {
      setStatus(realmPanicMessage(err) || copy.txFail, 'err');
    } finally {
      busy = false;
    }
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
      snapshot.listings = await reads.listings(0, 10);
      snapshot.crew = await reads.crew(s.address);
      const ids = (snapshot.crew?.crew ?? []).filter(Boolean).slice(0, 3);
      snapshot.villagers = await Promise.all(ids.map((id) => reads.villager(id)));
      snapshot.offline = !snapshot.town;
      store.setTownSnapshot(snapshot.town);
      stage?.update({
        town: snapshot.town,
        crew: snapshot.crew,
        villagers: snapshot.villagers ?? [],
      });
    } catch {
      snapshot.offline = true;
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
      stage?.dispose();
      stage = null;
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
        <div class="stage-frame" id="stage" role="img" aria-label="Town stage"></div>
        <div class="portrait-hint">Rotate your phone for the town stage.</div>
        <section class="panel" id="panel">${panelHtml(tab, s.address, snapshot)}</section>
        <p class="honesty">${escapeHtml(copy.honesty)}</p>
        <p class="status" id="status" data-kind="" aria-live="polite">${escapeHtml(store.get().status)}</p>
      </main>`;

    const stageEl = root.querySelector('#stage') as HTMLElement;
    const data = {
      town: snapshot.town ?? null,
      crew: snapshot.crew ?? null,
      villagers: snapshot.villagers ?? [],
    };
    if (stage) {
      stage.dispose();
      stage = null;
    }
    if (!stageLoading) {
      stageLoading = true;
      void import('../stage/tavern').then(({ TavernStage }) => {
        stageLoading = false;
        if (!root.contains(stageEl)) return;
        stage = new TavernStage(stageEl);
        stage.update(data);
      });
    }

    root.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tab = (btn as HTMLElement).dataset.tab as Tab;
        paint();
      });
    });

    root.querySelector('#btn-copy-addr')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(s.address);
        setStatus(copy.addressCopied, 'ok');
      } catch {
        setStatus(s.address, 'ok');
      }
    });

    bindActions(root, withTx, setStatus);
  };

  void refresh();
  paint();
}

function tabBtn(id: Tab, label: string): string {
  return `<button type="button" class="secondary" data-tab="${id}">${escapeHtml(label)}</button>`;
}

function panelHtml(tab: Tab, address: string, snapshot: Snapshot): string {
  const dripLine = snapshot.drip
    ? snapshot.drip.funded
      ? `${copy.dripFunded} (${snapshot.drip.balanceUgnot} ugnot on server view)`
      : copy.dripPending
    : 'Drip status unavailable';
  const offline = snapshot.offline ? `<p class="hint">${escapeHtml(copy.offlineChain)}</p>` : '';

  if (tab === 'business') {
    const t = snapshot.tavern;
    const body =
      t && !t.error
        ? `<dl class="stats">
            <div><dt>Name</dt><dd>${escapeHtml(t.name)}</dd></div>
            <div><dt>Role</dt><dd>${escapeHtml(t.role)}</dd></div>
            <div><dt>Gold</dt><dd>${t.goldCg} cg</dd></div>
            <div><dt>Price</dt><dd>${t.priceCg} cg</dd></div>
            <div><dt>Stock</dt><dd>${t.stock}</dd></div>
            <div><dt>Today</dt><dd>${t.profitTodayCg} cg</dd></div>
          </dl>
          <p class="hint">${escapeHtml(t.note ?? '')}</p>`
        : `<p class="hint">${escapeHtml(t?.error ?? 'No joint on chain yet — open one below.')}</p>`;
    return `
      <h2>${escapeHtml(copy.myBusiness)}</h2>
      ${offline}
      <p class="hint" id="drip-status">${escapeHtml(dripLine)}</p>
      <p class="mono">${escapeHtml(address)}</p>
      ${body}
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
      ${offline}
      <pre class="snapshot">${escapeHtml(JSON.stringify(snapshot.listings ?? snapshot.town?.market ?? { note: copy.offlineChain }, null, 2))}</pre>`;
  }
  if (tab === 'crew') {
    return `
      <h2>${escapeHtml(copy.crew)}</h2>
      ${offline}
      <pre class="snapshot">${escapeHtml(JSON.stringify(snapshot.crew ?? { note: copy.offlineChain }, null, 2))}</pre>`;
  }
  if (tab === 'season') {
    return `
      <h2>${escapeHtml(copy.season)}</h2>
      ${offline}
      <pre class="snapshot">${escapeHtml(JSON.stringify({ season: snapshot.season, top: snapshot.top }, null, 2))}</pre>`;
  }
  return `
    <h2>${escapeHtml(copy.shop)}</h2>
    <p class="honesty">${escapeHtml(copy.shopFundingNote)}</p>
    <p class="honesty">${escapeHtml(copy.honesty)}</p>
    <p class="mono" id="shop-addr">${escapeHtml(address)}</p>
    <button type="button" id="btn-copy-addr">${escapeHtml(copy.copyAddress)}</button>
    <pre class="snapshot">${escapeHtml(JSON.stringify(snapshot.town?.shop ?? { neon: 2_000_000, floor: 5_000_000, pack: 3_000_000 }, null, 2))}</pre>`;
}

function bindActions(
  root: HTMLElement,
  withTx: (fn: (tx: TxClient) => Promise<unknown>) => Promise<void>,
  setStatus: (s: string, kind?: 'ok' | 'err' | 'pending' | '') => void,
): void {
  const s = store.get().session;
  root.querySelector('[data-action="create-pub"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.createTavern(s?.handle ?? 'pub'));
  });
  root.querySelector('[data-action="create-farm"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.createFarm((s?.handle ?? 'farm') + '_farm'));
  });
  root.querySelector('[data-action="set-price"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.setPrice(600));
  });
  root.querySelector('[data-action="hire"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.hire());
  });
  root.querySelector('[data-action="brew"]')?.addEventListener('click', () => {
    void withTx((tx) => tx.brew());
  });
  root.querySelector('[data-action="settle"]')?.addEventListener('click', () => {
    if (!s) return setStatus(copy.notSignedIn, 'err');
    void withTx((tx) => tx.settle(s.address));
  });
}
