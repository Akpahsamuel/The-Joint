import { copy } from '../copy/strings';
import { escapeHtml } from './dom';
import { store } from '../state/store';
import type { AccountClient } from '../account/types';
import { renderSettings } from './settings';
import { fetchSequence, walletFromPrivateKey } from '../chain/wallet';
import { TxClient } from '../chain/tx';
import { TownReads } from '../chain/reads';
import { createProvider } from '../chain/provider';
import { feeRefusal, topupFailText, TOPUP_TIMEOUT_MS } from '../chain/gas';
import { READ_TIMEOUT_MS, retryDelayMs, withTimeout } from '../chain/timeout';
import { config } from '../config';
import { realmPanicMessage } from '../chain/errors';
import type { RoomStage } from '../stage/room';
import { CLINIC_COST_CG, MEAL_COST_CG, SLEEP_BELOW, sellPick, wellPrompts, wellbeingOf } from '../stage/model';
import type { CityStage } from '../city/world';
import type { Plot } from '../city/layout';
import { drawMap, mapToGround, MAP_LEGEND, type MapView } from '../city/map';
import type { TavernJson } from '../chain/reads';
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
import { businessPanel, crewPanel, guidePanel, marketPanel, seasonPanel, shopPanel, type PanelSnapshot } from './panels';
import { try3d } from './no3d';

type Tab = 'business' | 'market' | 'crew' | 'season' | 'shop' | 'guide' | 'settings';

/** The game's screens, in menu order. Each opens over the street from the menu bar or its number key. */
const SCREENS: { tab: Tab; key: string; label: string }[] = [
  { tab: 'business', key: '1', label: copy.myBusiness },
  { tab: 'market', key: '2', label: copy.market },
  { tab: 'crew', key: '3', label: copy.crew },
  { tab: 'season', key: '4', label: copy.season },
  { tab: 'shop', key: '5', label: copy.shop },
  { tab: 'guide', key: '6', label: copy.guide },
  { tab: 'settings', key: '7', label: copy.settings },
];

type Snapshot = PanelSnapshot;

export function renderPlay(
  root: HTMLElement,
  client: AccountClient,
  onLoggedOut: () => void,
): void {
  let tab: Tab = 'business';
  /** True while one of the screens is open over the street. The street and rooms ignore movement keys then. */
  let screenOpen = false;
  /** The first read of a new player opens My business once, so the first thing they see is how to start. */
  let autoOpened = false;
  let busy = false;
  let listingsOffset = 0;
  let snapshot: Snapshot = {};
  let room: RoomStage | null = null;
  let city: CityStage | null = null;
  let cityLoading = false;
  let visit: { plot: Plot; record?: TavernJson | null } | null = null;
  /** True while the inside view shows someone else's joint (read from the chain), not the player's own. */
  let insideVisit = false;
  /** Bumped whenever the inside view opens or closes, so a slow dynamic import cannot open a stale scene. */
  let insideToken = 0;
  let mapView: MapView | null = null;
  let timers: ReturnType<typeof setInterval>[] = [];
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryAttempt = 0;
  const keyHandler = (e: KeyboardEvent) => {
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT')) {
      if (e.key === 'Escape' && screenOpen) {
        (a as HTMLElement).blur();
        closeScreen();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (screenOpen) closeScreen();
      else {
        closeMap();
        leaveInside();
      }
      return;
    }
    const slot = SCREENS.find((sc) => sc.key === e.key);
    if (slot) {
      toggleScreen(slot.tab);
      return;
    }
    if (screenOpen) return;
    const k = e.key.toLowerCase();
    if (k === 'm') toggleMap();
    if (k === 'h') goMine();
    if (k === 'g') goHome();
    if (k === 'q') holdTurn(-1);
    if (k === 'r') holdTurn(1);
  };
  const keyUpHandler = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (k === 'q' || k === 'r') holdTurn(0);
  };
  window.addEventListener('keydown', keyHandler);
  window.addEventListener('keyup', keyUpHandler);
  window.addEventListener('blur', () => holdTurn(0));
  const teardown = () => {
    window.removeEventListener('keydown', keyHandler);
    window.removeEventListener('keyup', keyUpHandler);
    timers.forEach(clearInterval);
    timers = [];
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    city?.dispose();
    city = null;
    room?.dispose();
    room = null;
  };

  const session = () => store.get().session;

  const setStatus = (msg: string, kind: 'ok' | 'err' | 'pending' | '' = '', sub = '') => {
    store.setStatus(sub ? `${msg} ${sub}` : msg);
    const el = root.querySelector('#status') as HTMLElement | null;
    if (el) {
      el.textContent = sub ? `${msg} ${sub}` : msg;
      el.dataset.kind = kind;
    }
    showToast(msg, kind, sub);
  };

  /** The on-chain proof of an action: which realm function ran, in which block, and its transaction hash. */
  const receiptOf = (r: { method?: string; hash?: string; height?: number } | undefined): { line: string; full: string } | null => {
    if (!r?.method) return null;
    const h = r.hash ?? '';
    const short = h ? `${h.slice(0, 8)}…${h.slice(-4)}` : 'no hash returned';
    return { line: `On chain: ${r.method}() · block ${r.height || '?'} · tx ${short}`, full: h };
  };
  const showChainChip = (r: { line: string; full: string } | null) => {
    const chip = root.querySelector('#chain-chip') as HTMLElement | null;
    if (!chip || !r) return;
    chip.textContent = `⛓ ${r.line.replace('On chain: ', '')}`;
    chip.title = r.full ? `Transaction hash: ${r.full}` : '';
    chip.hidden = false;
  };

  /** The big message in the middle of the game, where you are looking: what is happening, then what changed. */
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  const showToast = (msg: string, kind: 'ok' | 'err' | 'pending' | '', sub = '') => {
    const toast = root.querySelector('#toast') as HTMLElement | null;
    if (!toast) return;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = null;
    if (!msg) {
      toast.hidden = true;
      return;
    }
    const icon = kind === 'ok' ? '✓' : kind === 'err' ? '!' : kind === 'pending' ? '' : '·';
    toast.dataset.kind = kind;
    toast.innerHTML = `<span class="toast-icon${kind === 'pending' ? ' spin' : ''}" aria-hidden="true">${icon}</span><span class="toast-body"><span class="toast-text"></span><span class="toast-sub"></span></span>`;
    (toast.querySelector('.toast-text') as HTMLElement).textContent = msg;
    (toast.querySelector('.toast-sub') as HTMLElement).textContent = sub;
    toast.hidden = false;
    if (kind !== 'pending') toastTimer = setTimeout(() => (toast.hidden = true), kind === 'err' ? 7000 : sub ? 8000 : 4500);
  };

  const withTx = async (fn: (tx: TxClient) => Promise<unknown>, key = queuedAction) => {
    const desc = ACTIONS[key];
    const before = snapshot.tavern ? { ...snapshot.tavern, inv: [...(snapshot.tavern.inv ?? [])] } : undefined;
    const s = session();
    if (!s?.privateKey) {
      setStatus(copy.notSignedIn, 'err');
      return;
    }
    if (busy) return;
    // Check the wallet can pay the network fee first. On this testnet a wallet that cannot is
    // topped up by the server, then the action goes ahead; only if that fails does the player see why.
    busy = true;
    try {
      if (feeRefusal(snapshot.drip?.balanceUgnot)) {
        try {
          snapshot.drip = await withTimeout(client.dripStatus(s.address), READ_TIMEOUT_MS, 'balance');
        } catch {
          /* keep the cached balance */
        }
      }
      if (feeRefusal(snapshot.drip?.balanceUgnot)) {
        setStatus(`Your account is low on ${config.gnotWord}. Sending you some for free…`, 'pending', config.isMainnet ? 'A small amount of real GNOT, sent once per top-up.' : 'Testnet only: test GNOT has no value.');
        try {
          const r = await withTimeout(client.topUp(), TOPUP_TIMEOUT_MS, 'top-up');
          snapshot.drip = { funded: true, balanceUgnot: r.balanceUgnot };
        } catch (err) {
          const why = err instanceof Error ? err.message : '';
          setStatus(`${feeRefusal(snapshot.drip?.balanceUgnot)} ${topupFailText(why)}`, 'err');
          return;
        }
      }
      const noFee = feeRefusal(snapshot.drip?.balanceUgnot);
      if (noFee) {
        setStatus(noFee, 'err');
        return;
      }
    } finally {
      busy = false;
    }
    if (busy) return;
    busy = true;
    snapshot.busy = true;
    setPendingButtons(true);
    setStatus(desc?.doing ?? copy.pendingTx, 'pending', 'Sending it to the chain…');
    room?.setBusy(desc?.busy ?? null);
    let ok = false;
    let receipt: { line: string; full: string } | null = null;
    try {
      const wallet = await walletFromPrivateKey(s.privateKey);
      const tx = new TxClient(wallet, config.townPkg, () => fetchSequence(s.address));
      receipt = receiptOf((await fn(tx)) as { method?: string; hash?: string; height?: number } | undefined);
      ok = true;
    } catch (err) {
      setStatus(realmPanicMessage(err) || copy.txFail, 'err');
    } finally {
      busy = false;
      snapshot.busy = false;
      room?.setBusy(null);
    }
    if (ok) {
      // Say what actually changed once the new numbers are in, not just "done".
      setStatus('Saved on chain. Updating your numbers…', 'pending', receipt?.line ?? '');
      showChainChip(receipt);
      if (key === 'sell-good') {
        // Only a finished sale brings a buyer to the stand: the amount comes from what actually left your store.
        await refresh();
        const after = snapshot.tavern ?? undefined;
        const gs = grainOf(before) - grainOf(after);
        const hs = hopsOf(before) - hopsOf(after);
        if (gs > 0 || hs > 0) room?.showSale(gs > 0 ? gs : hs, gs > 0 ? 'grain' : 'hops');
      } else await refresh();
      setStatus(desc?.done ? desc.done(before, snapshot.tavern ?? undefined) : copy.txOk, 'ok', receipt?.line ?? '');
    } else setPendingButtons(false);
  };

  const setPendingButtons = (on: boolean) => {
    root.querySelectorAll('button[data-action]').forEach((btn) => {
      (btn as HTMLButtonElement).disabled = on;
    });
  };

  const refresh = async () => {
    const s = session();
    if (!s) return;
    // The starter-funds status goes through our server, which asks the chain: never let it hold up the town reads.
    const dripP = withTimeout(client.dripStatus(s.address), READ_TIMEOUT_MS, 'starter funds status').catch(() => snapshot.drip);
    try {
      const reads = new TownReads(await createProvider(config.rpcUrl), config.townPkg);
      // The reads do not depend on each other, so send them together instead of one by one.
      const off = listingsOffset;
      const bizP = reads.businesses(40);
      bizP.catch(() => undefined);
      const [town, tavern, season, top, topFarms, listings, crew, head] = await Promise.all([
        reads.town(),
        reads.tavern(s.address),
        reads.season(),
        reads.top(),
        reads.topFarms(),
        reads.listings(off, LISTINGS_PAGE),
        reads.crew(s.address),
        reads.villagers(0, 1),
      ]);
      // A read that failed or timed out comes back as null: keep the last good numbers
      // instead of painting an empty town, and let the retry below try again.
      if (!town || tavern === null) throw new Error('town unreachable');
      snapshot.town = town;
      snapshot.tavern = tavern;
      snapshot.season = season;
      snapshot.top = top;
      snapshot.topFarms = topFarms;
      snapshot.listingsOffset = off;
      snapshot.listings = listings;
      snapshot.crew = crew;
      const ids = (crew?.crew ?? []).filter(Boolean).slice(0, 3);
      const total = head?.total ?? 0;
      // No "villagers of this owner" read exists yet, so scan the newest 200 in town and filter by owner.
      const starts: number[] = [];
      for (let st = Math.max(0, total - 50); st >= 0 && starts.length < 4; st -= 50) starts.push(st);
      if (total > 0 && !starts.includes(0) && starts.length < 4) starts.push(0);
      const [villagers, pages] = await Promise.all([
        Promise.all(ids.map((id) => reads.villager(id))),
        total > 0 ? Promise.all(starts.map((st) => reads.villagers(st, 50))) : Promise.resolve([head]),
      ]);
      const owned = pages[0]
        ? { ...pages[0], villagers: pages.flatMap((pg) => pg?.villagers ?? []) }
        : head;
      snapshot.villagers = villagers;
      snapshot.owned = owned;
      snapshot.offline = false;
      store.setTownSnapshot(snapshot.town);
      room?.update(stageData());
      city?.setTown(snapshot.town ?? null);
      try {
        const list = await bizP;
        const own = snapshot.tavern && !snapshot.tavern.error ? snapshot.tavern : null;
        if (own && !list.some((b) => b.owner === own.owner)) list.unshift(own);
        snapshot.names = Object.fromEntries(list.map((b) => [b.owner, b.name]));
        city?.setBusinesses(list.map((b) => ({ owner: b.owner, name: b.name, role: b.role })));
      } catch {
        /* the city keeps its last known businesses */
      }
    } catch {
      snapshot.offline = true;
    }
    snapshot.drip = await dripP;
    // A logout during this read must not paint the play shell back over the landing page.
    if (session()?.address !== s.address) return;
    // Unreachable: try again by itself, waiting longer each time (5s, 10s, 20s, then every 30s).
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    if (snapshot.offline) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void refresh();
      }, retryDelayMs(retryAttempt++));
    } else retryAttempt = 0;
    if (!autoOpened && !snapshot.offline) {
      autoOpened = true;
      if (!(snapshot.tavern && !snapshot.tavern.error)) {
        openScreen('business');
        return;
      }
    }
    paint();
  };

  const clockLine = (): string => {
    const t = snapshot.town;
    if (t === undefined && !snapshot.offline) return 'Reading the town…';
    if (snapshot.offline) return 'Town offline, retrying…';
    if (!t || t.error) return 'Town offline';
    const hh = String(((t.hour % 24) + 24) % 24).padStart(2, '0');
    return `Day ${t.day + 1}, ${hh}:00`;
  };

  const goldLine = (): string => {
    const t = snapshot.tavern;
    if (!t || t.error) return '';
    return `${(t.goldCg / 100).toFixed(2)} gold`;
  };

  const KIND_LABEL: Record<string, string> = {
    joint: 'joint', farm: 'farm', market: 'Market square', house: 'home', hotel: 'hotel', shop: 'shop',
  };
  const showPrompt = (p: Plot | null) => {
    const box = root.querySelector('#door-prompt') as HTMLElement | null;
    const text = root.querySelector('#door-text') as HTMLElement | null;
    if (!box || !text) return;
    if (!p) {
      box.hidden = true;
      return;
    }
    const mine = p.owner && p.owner === session()?.address;
    text.textContent = p.home
      ? 'Your home: go in to rest'
      : mine
      ? `Your ${p.kind === 'farm' ? 'farm' : 'joint'}: ${p.name ?? ''}`
      : p.name
        ? `Visit ${p.name} (${KIND_LABEL[p.kind]})`
        : `A ${KIND_LABEL[p.kind] ?? 'building'} in ${p.district}`;
    box.hidden = false;
  };
  /** The line at the bottom of an interior: what E does where you stand, or how to move. */
  const showInsidePrompt = (text: string | null) => {
    const el = root.querySelector('#inside-prompt') as HTMLElement | null;
    if (!el) return;
    el.textContent = text ?? 'Walk with W A S D or the arrow keys, or click the floor. Drag to look all the way round. Esc goes back to the street.';
    el.dataset.live = text ? '1' : '';
  };
  /** E at a work station in your own farm or joint runs the same action as its button, so you play it by walking. */
  const onStation = (id: string) => {
    const s = session();
    if (!s) return;
    const t = snapshot.tavern && !snapshot.tavern.error ? snapshot.tavern : null;
    if (id === 'harvest') void withTx((tx) => tx.settle(s.address), 'settle');
    else if (id === 'seeds') void withTx((tx) => tx.setCrop(t?.crop === 1 ? CROP_GRAIN : CROP_HOPS), 'set-crop');
    else if (id === 'sell') {
      const pick = sellPick(t);
      if (!pick) return setStatus('Nothing in your store to sell yet. Harvest first.', 'err');
      void withTx((tx) => tx.sellGood(pick.good, pick.qty), 'sell-good');
    } else if (id === 'brew') void withTx((tx) => tx.brew(), 'brew');
    else if (id === 'meal') {
      const w = wellbeingOf(t);
      if (!t) return setStatus('Open a joint or a farm first. Your meals are tracked with your business.', 'err');
      if (!w) return setStatus(NEEDS_NOT_LIVE, 'err');
      if (w.food > 55) return setStatus('You are not hungry yet. A meal helps once your food is 55 or lower.', 'err');
      void withTx((tx) => tx.buyMeal(), 'buy-meal');
    } else if (id === 'doctor') {
      const w = wellbeingOf(t);
      if (!t) return setStatus('Open a joint or a farm first. Your care is tracked with your business.', 'err');
      if (!w) return setStatus(NEEDS_NOT_LIVE, 'err');
      if (w.care > 40) return setStatus('You are healthy. A doctor visit helps once your care is 40 or lower.', 'err');
      void withTx((tx) => tx.seeDoctor(), 'see-doctor');
    } else if (id === 'sleep') {
      if (!t) return setStatus('Open a joint or a farm first. Your rest is tracked with your business.', 'err');
      const w = wellbeingOf(t);
      if (!w) return setStatus(NEEDS_NOT_LIVE, 'err');
      if (w.rest >= SLEEP_BELOW) return setStatus(`You are not tired yet. You can sleep once your rest is under ${SLEEP_BELOW}.`, 'err');
      void withTx((tx) => tx.sleep(), 'sleep').then(() => {
        if ((snapshot.tavern?.rest ?? 0) >= 100) room?.sleepNow();
      });
    }
  };
  const interiorOpts = (kind: 'joint' | 'farm', own: boolean) => ({
    actions: own,
    onStation,
    onPrompt: showInsidePrompt,
    onLeave: () => leaveInside(),
    kind,
    seed: 0,
    district: '',
  });
  const leaveInside = () => {
    const el = root.querySelector('#inside') as HTMLElement | null;
    if (el) el.hidden = true;
    insideVisit = false;
    insideToken++;
    room?.dispose();
    room = null;
    city?.setInputEnabled(!screenOpen);
    showInsidePrompt(null);
    const cap = root.querySelector('#inside-caption') as HTMLElement | null;
    if (cap) cap.hidden = true;
    (root.querySelector('#stage') as HTMLElement | null)?.focus();
  };
  const goInside = (kind: 'joint' | 'farm' = 'joint') => {
    const el = root.querySelector('#inside') as HTMLElement | null;
    const host = root.querySelector('#inside-stage') as HTMLElement | null;
    if (!el || !host) return;
    el.hidden = false;
    city?.setInputEnabled(false);
    showInsidePrompt(null);
    const own = !insideVisit;
    const token = ++insideToken;
    void import('../stage/room').then(({ RoomStage }) => {
      if (token !== insideToken) return;
      room?.dispose();
      room = try3d(host, () => new RoomStage(host, interiorOpts(kind, own)));
      room?.update(stageData());
    });
  };
  /** Walk into a scenery shop, home or hotel: a cutaway room with a caption saying it is scenery. */
  const goInsideRoom = (p: Plot) => {
    const el = root.querySelector('#inside') as HTMLElement | null;
    const host = root.querySelector('#inside-stage') as HTMLElement | null;
    if (!el || !host || (p.kind !== 'shop' && p.kind !== 'house' && p.kind !== 'hotel')) return;
    el.hidden = false;
    city?.setInputEnabled(false);
    showInsidePrompt(null);
    const token = ++insideToken;
    const kind = p.kind;
    void import('../stage/room').then(({ RoomStage, roomCaption }) => {
      if (token !== insideToken) return;
      room?.dispose();
      const opts = { kind, seed: p.seed, district: p.district, home: !!p.home, actions: !!p.home || p.kind === 'shop', onStation, onPrompt: showInsidePrompt, onLeave: () => leaveInside() };
      room = try3d(host, () => new RoomStage(host, opts));
      const cap = root.querySelector('#inside-caption') as HTMLElement | null;
      if (cap) {
        const c = roomCaption(opts);
        cap.innerHTML = `<strong>${escapeHtml(c.title)}</strong><span>${escapeHtml(c.blurb)}</span>`;
        cap.hidden = false;
      }
    });
  };
  /** Movement keys go to the street, or to the room you are in, unless a screen is open over them. */
  const setPlayInput = (on: boolean) => {
    city?.setInputEnabled(on && !room);
    room?.setInputEnabled(on);
  };
  const farmerNow = () => !!snapshot.tavern && !snapshot.tavern.error && snapshot.tavern.role === 'farm';
  const openScreen = (t: Tab) => {
    if (t === 'crew' && farmerNow()) t = 'business';
    tab = t;
    screenOpen = true;
    closeMap();
    setPlayInput(false);
    paint();
    (root.querySelector('#screen') as HTMLElement | null)?.focus();
  };
  const closeScreen = () => {
    if (!screenOpen) return;
    screenOpen = false;
    setPlayInput(true);
    paint();
    ((root.querySelector('#inside') as HTMLElement | null)?.hidden === false ? null : (root.querySelector('#stage') as HTMLElement | null))?.focus();
  };
  const toggleScreen = (t: Tab) => {
    if (screenOpen && tab === t) closeScreen();
    else openScreen(t);
  };
  /** Jump to the player's own door, so they never end up at someone else's farm or joint by mistake. */
  const goMine = () => {
    closeMap();
    if (city?.goToMine()) setStatus(copy.walkingMine, 'ok');
    else setStatus(copy.noBusinessYet, 'err');
  };
  const goHome = () => {
    if (room) return; // you are already indoors
    closeMap();
    if (city?.goToHome()) setStatus('Walking to your home. Press E at its green door to go in and rest.', 'ok');
    else setStatus('Your home is still being found. Try again in a moment.', 'err');
  };
  /** Turn the camera so you can see round buildings: the street view or the room you are in. */
  const holdTurn = (dir: -1 | 0 | 1) => {
    if (room) room.setTurning(dir);
    city?.setTurning(room ? 0 : dir);
    if (dir === 0) {
      room?.setTurning(0);
      city?.setTurning(0);
    }
  };
  const toggleMap = () => {
    const el = root.querySelector('#bigmap') as HTMLElement | null;
    if (!el) return;
    el.hidden = !el.hidden;
    if (!el.hidden && city) {
      const cv = root.querySelector('#bigmap-canvas') as HTMLCanvasElement;
      mapView = drawMap(cv, city.cityPlan, city.playerPos, { labels: true, me: session()?.address });
    }
  };
  const closeMap = () => {
    const el = root.querySelector('#bigmap') as HTMLElement | null;
    if (el) el.hidden = true;
  };
  /** Someone else's joint or farm: a card in the corner of the room with their books, not a screen over it. */
  const showVisitCaption = () => {
    const cap = root.querySelector('#inside-caption') as HTMLElement | null;
    if (!cap || !visit) return;
    const html = visitCaptionHtml(visit, session()?.address ?? '');
    if (!html) return;
    cap.innerHTML = html;
    cap.hidden = false;
  };
  const enter = (p: Plot) => {
    const me = session()?.address;
    if (p.home) {
      goInsideRoom(p);
      return;
    }
    if (p.owner && p.owner === me) {
      // Your own door: walk in and work at the stations. The numbers live on the My business screen.
      if (p.kind === 'joint' || p.kind === 'farm') goInside(p.kind);
      else openScreen('business');
      return;
    }
    if (p.kind === 'market') {
      openScreen('market');
      return;
    }
    visit = { plot: p };
    if (p.kind === 'shop' || p.kind === 'house' || p.kind === 'hotel') goInsideRoom(p);
    // Walk into someone else's joint: same interior, drawn from their record once it is read.
    if ((p.kind === 'joint' || p.kind === 'farm') && p.owner) {
      insideVisit = true;
      goInside(p.kind);
      showVisitCaption();
    }
    if (p.owner) {
      void (async () => {
        try {
          const reads = new TownReads(await createProvider(config.rpcUrl), config.townPkg);
          const rec = await reads.tavern(p.owner!);
          if (visit && visit.plot === p) {
            visit.record = rec;
            if (insideVisit) {
              room?.update(stageData());
              showVisitCaption();
            }
          }
        } catch {
          /* visit card stays without live numbers */
        }
      })();
    }
  };

  let mounted = false;
  const mount = () => {
    const s = session();
    if (!s) return;
    root.innerHTML = `
      <main class="room play">
        <div class="scene" id="scene">
          <div class="city" id="stage" role="application" aria-label="The city. Walk with W A S D or the arrow keys, or click the ground. Press E at a door to go in, M for the map."></div>
          <div class="hud">
            <div class="door-prompt" id="door-prompt" hidden><span id="door-text"></span><button type="button" id="btn-enter">Go in (E)</button></div>
            <div class="mini"><canvas id="minimap" width="200" height="200" aria-hidden="true"></canvas><button type="button" class="ghost" id="btn-map">Map (M)</button><button type="button" class="ghost" id="btn-mine">My business (H)</button><button type="button" class="ghost" id="btn-home">My home (G)</button></div>
            <div class="needs-chip" id="needs-chip" hidden role="status"></div>
            <p class="chain-chip" id="chain-chip" hidden role="status" aria-label="Last on-chain call"></p>
            <p class="walk-hint">Walk with W A S D or a click. E at a door goes in. 1 to 7 open the screens. Drag, or Q and R, to look round.</p>
            <p class="hud-honesty">${escapeHtml(copy.honesty)}</p>
          </div>
          <div class="bigmap" id="bigmap" hidden>
            <div class="bigmap-card">
              <div class="bigmap-head"><h2>Town map</h2><button type="button" class="ghost" id="btn-map-close">Close (Esc)</button></div>
              <canvas id="bigmap-canvas" width="900" height="900"></canvas>
              <p class="hint">Click anywhere on the map to walk there.</p>
              <ul class="legend">${MAP_LEGEND.map(([k, label]) => `<li><span class="sw sw-${k}"></span>${escapeHtml(label)}</li>`).join('')}</ul>
            </div>
          </div>
          <p class="toast" id="toast" data-kind="" hidden role="status" aria-live="polite"></p>
          <div class="turn" role="group" aria-label="Turn the view"><button type="button" class="ghost" id="btn-turn-l" aria-label="Turn the view left (Q)">⟲ Q</button><button type="button" class="ghost" id="btn-turn-r" aria-label="Turn the view right (R)">R ⟳</button></div>
          <div class="inside" id="inside" hidden>
            <div class="inside-stage" id="inside-stage"></div>
            <p class="inside-caption" id="inside-caption" hidden></p>
            <p class="inside-prompt" id="inside-prompt" aria-live="polite">Walk with W A S D or the arrow keys, or click the floor. Drag to look all the way round. Esc goes back to the street.</p>
            <button type="button" id="btn-leave">Back to the street (Esc)</button>
          </div>
        </div>
        <header class="topbar">
          <h1 class="brand-sign">${escapeHtml(copy.brand)}</h1>
          <p class="clock" id="clock"></p>
          <p class="purse" id="purse"></p>
        </header>
        <nav class="menu" aria-label="Screens">
          ${SCREENS.map((sc) => tabBtn(sc.tab, sc.label, sc.key)).join('')}
        </nav>
        <div class="screen-wrap" id="screen-wrap" hidden>
          <div class="screen-back" id="screen-back"></div>
          <aside class="screen" id="screen" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="screen-title">
            <header class="screen-head">
              <h2 id="screen-title"></h2>
              <p class="who">@${escapeHtml(s.handle)}</p>
              <button type="button" class="ghost" id="btn-screen-close">Close (Esc)</button>
            </header>
            <section class="panel" id="panel"></section>
            <p class="status" id="status" data-kind="" aria-live="polite">${escapeHtml(store.get().status)}</p>
            <p class="honesty">${escapeHtml(copy.honesty)}</p>
          </aside>
        </div>
        <div class="portrait-hint">Turn your phone sideways to see the street.</div>
      </main>`;
    root.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => openScreen((btn as HTMLElement).dataset.tab as Tab));
    });
    root.querySelector('#btn-screen-close')!.addEventListener('click', () => closeScreen());
    root.querySelector('#screen-back')!.addEventListener('click', () => closeScreen());
    const stageEl = root.querySelector('#stage') as HTMLElement;
    if (!cityLoading) {
      cityLoading = true;
      void import('../city/world').then(({ CityStage }) => {
        cityLoading = false;
        if (!root.contains(stageEl)) return;
        city?.dispose();
        city = try3d(
          stageEl,
          () =>
            new CityStage(stageEl, {
              walk: true,
              me: s.address,
              onNear: (p) => showPrompt(p),
              onEnter: (p) => enter(p),
            }),
        );
        if (!city) return;
        city.setTown(snapshot.town ?? null);
        stageEl.focus();
      });
    }
    root.querySelector('#btn-enter')!.addEventListener('click', () => city?.enterNearest());
    root.querySelector('#btn-map')!.addEventListener('click', () => toggleMap());
    root.querySelector('#btn-mine')!.addEventListener('click', () => goMine());
    root.querySelector('#btn-home')!.addEventListener('click', () => goHome());
    // Hold a turn button to keep spinning the view all the way round.
    for (const [id, dir] of [['#btn-turn-l', -1], ['#btn-turn-r', 1]] as const) {
      const b = root.querySelector(id)!;
      b.addEventListener('pointerdown', () => holdTurn(dir));
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => holdTurn(0));
    }
    root.querySelector('#btn-map-close')!.addEventListener('click', () => closeMap());
    root.querySelector('#btn-leave')!.addEventListener('click', () => leaveInside());
    const big = root.querySelector('#bigmap-canvas') as HTMLCanvasElement;
    big.addEventListener('click', (ev) => {
      if (!city || !mapView) return;
      const r = big.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / r.width) * big.width;
      const py = ((ev.clientY - r.top) / r.height) * big.height;
      const g = mapToGround(mapView, px, py);
      city.walkTo(g.x, g.z);
      closeMap();
    });
    const mini = root.querySelector('#minimap') as HTMLCanvasElement;
    timers.push(setInterval(() => {
      if (city && root.contains(mini)) drawMap(mini, city.cityPlan, city.playerPos, { labels: false, me: s.address });
    }, 300));
    mounted = true;
  };

  const stageData = () =>
    insideVisit
      ? {
          town: snapshot.town ?? null,
          tavern: visit?.record ?? null,
          crew: visit?.record ? { owner: visit.record.owner, crew: visit.record.crew ?? [] } : null,
          villagers: [],
        }
      : {
          town: snapshot.town ?? null,
          tavern: snapshot.tavern ?? null,
          crew: snapshot.crew ?? null,
          villagers: snapshot.villagers ?? [],
        };

  const paint = () => {
    const s = session();
    if (!s) return;
    if (!mounted || !root.querySelector('#panel')) {
      mounted = false;
      mount();
    }
    (root.querySelector('#clock') as HTMLElement).textContent = clockLine();
    (root.querySelector('#purse') as HTMLElement).textContent = goldLine();
    // A farmer's dashboard has no crew or bar tools: that tab is for joints only.
    const isFarmer = snapshot.tavern && !snapshot.tavern.error && snapshot.tavern.role === 'farm';
    if (isFarmer && tab === 'crew') tab = 'business';
    // Prompt when food, rest or care runs low, with the quick fix.
    const chip = root.querySelector('#needs-chip') as HTMLElement | null;
    if (chip) {
      const prompts = wellPrompts(wellbeingOf(snapshot.tavern && !snapshot.tavern.error ? snapshot.tavern : null));
      chip.hidden = prompts.length === 0;
      chip.innerHTML = prompts
        .map((q) => `<p><span>${escapeHtml(q.text)}</span>${q.need === 'food' ? '<button type="button" data-chip="meal">Buy a meal</button>' : q.need === 'care' ? '<button type="button" data-chip="doctor">See a doctor</button>' : '<button type="button" data-chip="home">Go home</button>'}</p>`)
        .join('');
      chip.querySelectorAll('[data-chip]').forEach((b) =>
        b.addEventListener('click', () => {
          const k = (b as HTMLElement).dataset.chip;
          if (k === 'meal') onStation('meal');
          else if (k === 'doctor') onStation('doctor');
          else goHome();
        }),
      );
    }
    root.querySelectorAll('[data-tab="crew"]').forEach((b) => ((b as HTMLElement).hidden = !!isFarmer));
    root.querySelectorAll('[data-tab]').forEach((btn) => {
      const on = screenOpen && (btn as HTMLElement).dataset.tab === tab;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-current', on ? 'page' : 'false');
    });
    const wrap = root.querySelector('#screen-wrap') as HTMLElement | null;
    if (wrap) wrap.hidden = !screenOpen;
    // Closed screens are not drawn: the street stays clear and nothing re-renders behind it.
    if (!screenOpen) return;
    (root.querySelector('#screen-title') as HTMLElement).textContent = SCREENS.find((sc) => sc.tab === tab)?.label ?? '';
    const panel = root.querySelector('#panel') as HTMLElement;
    if (tab === 'settings') {
      renderSettings(panel, client, () => {
        tab = 'business';
        paint();
      }, () => {
        teardown();
        onLoggedOut();
      });
      return;
    }
    panel.innerHTML = panelHtml(tab, s.address, snapshot);
    panel.querySelector('[data-action="go-mine"]')?.addEventListener('click', () => {
      closeScreen();
      goMine();
    });

    panel.querySelector('#btn-copy-addr')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(s.address);
        setStatus(copy.addressCopied, 'ok');
      } catch {
        setStatus('Could not copy. Allow clipboard access and try again.', 'err');
      }
    });

    panel.querySelectorAll('[data-goto]').forEach((b) =>
      b.addEventListener('click', () => openScreen((b as HTMLElement).dataset.goto as Tab)),
    );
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

function tabBtn(id: Tab, label: string, key: string): string {
  return `<button type="button" class="plate" data-tab="${id}" aria-keyshortcuts="${key}">${escapeHtml(label)}<kbd>${key}</kbd></button>`;
}

function panelHtml(tab: Tab, address: string, snapshot: Snapshot): string {
  const dripLine = snapshot.drip
    ? snapshot.drip.funded
      ? copy.dripFunded
      : copy.dripPending
    : '';
  const offline = snapshot.offline ? `<p class="hint">${escapeHtml(copy.offlineChain)}</p>` : '';
  if (tab === 'business') return businessPanel(address, snapshot, dripLine, offline);
  if (tab === 'market') return marketPanel(snapshot, offline);
  if (tab === 'crew') return crewPanel(address, snapshot, offline);
  if (tab === 'season') return seasonPanel(address, snapshot, offline);
  if (tab === 'guide') return guidePanel(snapshot.tavern && !snapshot.tavern.error ? snapshot.tavern.role : '');
  return shopPanel(address, snapshot);
}

function inputValue(root: HTMLElement, name: string): string {
  const el = root.querySelector(`input[name="${name}"]`) as HTMLInputElement | null;
  return el?.value ?? '';
}

let queuedAction = '';
/** The live realm may be an older version without wellbeing: say so instead of sending a call that would fail. */
const NEEDS_NOT_LIVE = 'Meals, sleep and the doctor open when the town is upgraded. The version running now does not have them yet.';
type TavernView = import('../chain/reads').TavernJson;
type ActionText = { doing: string; busy?: string; done?: (before: TavernView | undefined, after: TavernView | undefined) => string };
const grainOf = (t?: TavernView) => t?.inv?.[1] ?? 0;
const hopsOf = (t?: TavernView) => t?.inv?.[2] ?? 0;
/** What each action says while it runs and what it reports when it is done, from the numbers that changed. */
const ACTIONS: Record<string, ActionText> = {
  settle: {
    doing: 'Harvesting your field…',
    busy: 'Harvesting…',
    done: (b, a) => {
      const g = grainOf(a) - grainOf(b);
      const h = hopsOf(a) - hopsOf(b);
      if (g > 0 || h > 0) return `Harvested ${g > 0 ? `${g} grain` : ''}${g > 0 && h > 0 ? ' and ' : ''}${h > 0 ? `${h} hops` : ''}. It is in your store now.`;
      return 'Nothing was ready yet. Give the field more time, then harvest again.';
    },
  },
  'set-crop': {
    doing: 'Switching your seeds…',
    busy: 'Sowing new seeds…',
    done: (_b, a) => `Now growing ${a?.crop === 1 ? 'hops' : 'grain'}. Your next harvest will be ${a?.crop === 1 ? 'hops' : 'grain'}.`,
  },
  'sell-good': {
    doing: 'Selling to the Town Farm…',
    busy: 'Selling…',
    done: (b, a) => {
      const g = grainOf(b) - grainOf(a);
      const h = hopsOf(b) - hopsOf(a);
      const gold = ((a?.goldCg ?? 0) - (b?.goldCg ?? 0)) / 100;
      if (g <= 0 && h <= 0) return 'Sold.';
      return `Sold ${g > 0 ? `${g} grain` : `${h} hops`} and got ${gold.toFixed(2)} gold.`;
    },
  },
  brew: {
    doing: 'Brewing a batch of ale…',
    busy: 'Brewing…',
    done: (_b, a) => `Brewed a batch. You now have ${a?.stock ?? 0} ale ready to serve.`,
  },
  'buy-good': { doing: 'Buying at the market…', busy: 'Buying…', done: () => 'Bought. It is in your store.' },
  'buy-meal': {
    doing: 'Buying a meal…',
    busy: 'Eating…',
    done: (_b, a) => `You ate a meal for ${(MEAL_COST_CG / 100).toFixed(2)} gold. Food is now ${a?.food ?? '?'}.`,
  },
  'see-doctor': {
    doing: 'Seeing the doctor…',
    busy: 'At the clinic…',
    done: (_b, a) => `The doctor saw you for ${(CLINIC_COST_CG / 100).toFixed(2)} gold. Care is now ${a?.care ?? '?'}.`,
  },
  sleep: { doing: 'Going to sleep…', done: () => 'You slept well. Your rest is full again.' },
  hire: { doing: 'Hiring a barmaid…', busy: 'Hiring…', done: () => 'Hired. Your crew just grew.' },
  'create-farm': { doing: 'Building your farm…', done: () => 'Your farm is open. Walk to its door and press E to go in.' },
  'create-pub': { doing: 'Opening your joint…', done: () => 'Your joint is open. Walk to its door and press E to go in.' },
};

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
      btn.addEventListener('click', () => {
        queuedAction = action; // lets withTx say what this button is doing
        try {
          fn(btn as HTMLElement);
        } finally {
          queuedAction = '';
        }
      });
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
  on('buy-meal', () => {
    const w = wellbeingOf(snapshot.tavern);
    if (w && w.food > 55) return setStatus('You are not hungry yet. A meal helps once your food is 55 or lower.', 'err');
    void withTx((tx) => tx.buyMeal());
  });
  on('see-doctor', () => {
    const w = wellbeingOf(snapshot.tavern);
    if (w && w.care > 40) return setStatus('You are healthy. A doctor visit helps once your care is 40 or lower.', 'err');
    void withTx((tx) => tx.seeDoctor());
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
  // Each villager row carries its own id: nobody has to look one up or type it.
  const villagerId = (btn: HTMLElement) => (btn.dataset.id ?? '').trim();
  on('assign-villager', (btn) => {
    const id = villagerId(btn);
    if (!id) return setStatus('town: not your villager', 'err');
    void withTx((tx) => tx.assignVillager(id));
  });
  on('unassign-villager', (btn) => {
    const id = villagerId(btn);
    if (!id) return setStatus('town: not in the crew', 'err');
    void withTx((tx) => tx.unassignVillager(id));
  });
  on('buy-round', (btn) => {
    const id = villagerId(btn);
    if (!id) return setStatus('town: not in the crew', 'err');
    void withTx((tx) => tx.buyRound(id));
  });
  on('day-off', (btn) => {
    const id = villagerId(btn);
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

/** The card in the corner of someone else's joint or farm: their books once read. Empty for scenery. */
function visitCaptionHtml(v: { plot: Plot; record?: TavernJson | null } | null, me: string): string {
  const p = v?.plot;
  if (!v || !p || !p.owner) return '';
  const r = v.record;
  const what = p.kind === 'farm' ? 'farm' : 'joint';
  const owner = p.owner === me ? 'You' : `${p.owner.slice(0, 8)}…${p.owner.slice(-4)}`;
  if (!r || r.error) return `<strong>Visiting a ${what}</strong><span>Reading their books from the chain…</span>`;
  const facts = what === 'joint'
    ? `Drink price ${(r.priceCg / 100).toFixed(2)}, seats ${r.seats}`
    : `Growing ${r.crop === 1 ? 'hops' : 'grain'}, ${r.stock} in store`;
  return `<strong>${escapeHtml(r.name)}</strong><span>${what} in ${escapeHtml(p.district)}${r.dormant ? ', closed for now' : ''}. ${facts}. Made today ${(r.profitTodayCg / 100).toFixed(2)}.</span><span>Owner: ${escapeHtml(owner)}. Esc goes back to the street.</span>`;
}
