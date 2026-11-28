import { copy } from '../copy/strings';
import { escapeHtml } from './dom';
import type { CrewJson, ListingsJson, SeasonJson, TavernJson, TopJson, TownJson, VillagerJson, VillagersPageJson } from '../chain/reads';
import { prizeUgnot, shopPriceUgnot, type ShopItem } from '../chain/limits';
import { shownPotUgnot } from '../chain/pot';

export type PanelSnapshot = {
  drip?: { funded: boolean; balanceUgnot: number };
  town?: TownJson | null;
  tavern?: TavernJson | null;
  season?: SeasonJson | null;
  top?: TopJson | null;
  topFarms?: TopJson | null;
  listings?: ListingsJson | null;
  listingsOffset?: number;
  crew?: CrewJson | null;
  villagers?: (VillagerJson | null)[];
  owned?: VillagersPageJson | null;
  minted?: VillagerJson | null;
  /** Business names by owner address, for the leaderboards. */
  names?: Record<string, string>;
  offline?: boolean;
  busy?: boolean;
};

function dis(snapshot: PanelSnapshot): string {
  return snapshot.busy ? 'disabled' : '';
}

function field(name: string, label: string, value: string, snapshot: PanelSnapshot): string {
  return `<label>${escapeHtml(label)}<input name="${name}" value="${escapeHtml(value)}" inputmode="numeric" autocomplete="off" ${dis(snapshot)} /></label>`;
}

export function businessPanel(address: string, snapshot: PanelSnapshot, dripLine: string, offline: string): string {
  const t = snapshot.tavern;
  const has = !!t && !t.error;
  const role = has ? t!.role : '';
  const isFarm = role === 'farm';
  /** Nothing read yet (first paint, or just after login): do not claim the spot is empty. */
  const loading = t === undefined && !snapshot.offline;
  const ledger = loading
    ? `<div class="empty-lot"><p class="empty-title">Reading your business from the chain…</p></div>`
    : has
    ? `<div class="ledger">
        <p class="ledger-name">${escapeHtml(t!.name)}<span>${isFarm ? 'farm' : 'joint'}${t!.dormant ? ', closed for now' : ''}</span></p>
        <dl>
          <div><dt>Gold</dt><dd>${(t!.goldCg / 100).toFixed(2)}</dd></div>
          <div><dt>Made today</dt><dd>${(t!.profitTodayCg / 100).toFixed(2)}</dd></div>
          ${isFarm
            ? `<div><dt>Growing</dt><dd>${t!.crop === 1 ? 'hops' : 'grain'}</dd></div>
               <div><dt>Grain in store</dt><dd>${t!.inv?.[1] ?? 0}</dd></div>
               <div><dt>Hops in store</dt><dd>${t!.inv?.[2] ?? 0}</dd></div>`
            : `<div><dt>Drink price</dt><dd>${(t!.priceCg / 100).toFixed(2)}</dd></div>
               <div><dt>Ale in the cellar</dt><dd>${t!.stock}</dd></div>
               <div><dt>Seats</dt><dd>${t!.seats}</dd></div>`}
        </dl>
      </div>`
    : `<div class="empty-lot">
        <p class="empty-title">Your spot on the street is empty.</p>
        <p class="hint">${escapeHtml(t?.error && !/no business|not found/i.test(t.error) ? t.error : 'Open a joint to sell drinks, or start a farm to grow grain and hops for the joints.')}</p>
      </div>`;
  const farm = isFarm
    ? `<div class="group">
        <p class="group-title">Crop</p>
        <div class="row">
          <button type="button" class="ghost" data-action="set-crop" data-crop="0" ${dis(snapshot)}>${escapeHtml(copy.setCropGrain)}</button>
          <button type="button" class="ghost" data-action="set-crop" data-crop="1" ${dis(snapshot)}>${escapeHtml(copy.setCropHops)}</button>
        </div>
        <p class="group-title">Harvest</p>
        <div class="row">
          <button type="button" data-action="settle" ${dis(snapshot)}>${escapeHtml(copy.harvestNow)}</button>
        </div>
        <p class="hint">${escapeHtml(copy.harvestHint)}</p>
        <p class="group-title">Sell to the Town Farm (70% of market)</p>
        <div class="row">
          ${field('sell-qty', copy.qty, '1', snapshot)}
          <button type="button" data-action="sell-good" data-good="1" ${dis(snapshot)}>${escapeHtml(copy.sellGrain)}</button>
          <button type="button" data-action="sell-good" data-good="2" ${dis(snapshot)}>${escapeHtml(copy.sellHops)}</button>
        </div>
      </div>`
    : '';
  const open = !has && !loading
    ? `<div class="row big">
        <button type="button" data-action="create-pub" ${dis(snapshot)}>${escapeHtml(copy.createPub)}</button>
        <button type="button" class="ghost" data-action="create-farm" ${dis(snapshot)}>${escapeHtml(copy.createFarm)}</button>
      </div>`
    : `<div class="row hidden-actions">
        <button type="button" data-action="create-pub" ${dis(snapshot)}>${escapeHtml(copy.createPub)}</button>
        <button type="button" data-action="create-farm" ${dis(snapshot)}>${escapeHtml(copy.createFarm)}</button>
      </div>`;
  const run = has && !isFarm
    ? `<div class="group">
        <p class="group-title">Run the joint</p>
        <div class="row">
          <button type="button" data-action="brew" ${dis(snapshot)}>${escapeHtml(copy.brew)}</button>
          <button type="button" class="ghost" data-action="set-price" ${dis(snapshot)}>${escapeHtml(copy.setPrice)}</button>
          <button type="button" class="ghost" data-action="hire" ${dis(snapshot)}>${escapeHtml(copy.hire)}</button>
        </div>
      </div>`
    : `<div class="row hidden-actions">
        <button type="button" data-action="set-price" ${dis(snapshot)}>${escapeHtml(copy.setPrice)}</button>
        <button type="button" data-action="hire" ${dis(snapshot)}>${escapeHtml(copy.hire)}</button>
        <button type="button" data-action="brew" ${dis(snapshot)}>${escapeHtml(copy.brew)}</button>
      </div>`;
  return `
    <h2 class="panel-title">${escapeHtml(copy.myBusiness)}</h2>
    ${offline}
    ${ledger}
    ${open}
    ${run}
    ${farm}
    ${isFarm ? '' : `<div class="row">
      <button type="button" class="ghost" data-action="settle" ${dis(snapshot)}>${escapeHtml(copy.settleNow)}</button>
      <span class="hint">${escapeHtml(copy.settleHint)}</span>
    </div>`}
    <p class="fine" id="drip-status">${escapeHtml(dripLine)}</p>
    <p class="fine mono">${escapeHtml(address)}</p>`;
}

export function marketPanel(snapshot: PanelSnapshot, offline: string): string {
  const goods = snapshot.town?.market ?? [];
  const rows = goods
    .map(
      (g) =>
        `<tr><th scope="row">${escapeHtml(g.name)}</th><td>${(g.price / 100).toFixed(2)}</td><td>${g.supply}</td></tr>`,
    )
    .join('');
  const listings = snapshot.listings?.listings ?? [];
  const listHtml = listings
    .map(
      (l) =>
        `<li>id ${l.id}: ${escapeHtml(l.goodName)} × ${l.qty} at ${l.priceCg} cg (${escapeHtml(l.seller)})</li>`,
    )
    .join('');
  const off = snapshot.listingsOffset ?? 0;
  const total = snapshot.listings?.total ?? 0;
  return `
    <h2 class="panel-title">${escapeHtml(copy.market)}</h2>
    ${offline}
    <table class="chalk" id="market-board">
      <thead><tr><th scope="col">Good</th><th scope="col">Price (gold)</th><th scope="col">In town</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="3">Prices not loaded yet.</td></tr>'}</tbody>
    </table>
    <p class="hint">Town Farm buys and sales are grain and hops, 1 to 100 units.</p>
    <div class="row">
      ${field('buy-qty', copy.qty, '1', snapshot)}
      <button type="button" data-action="buy-good" data-good="1" ${dis(snapshot)}>${escapeHtml(copy.buyGrain)}</button>
      <button type="button" data-action="buy-good" data-good="2" ${dis(snapshot)}>${escapeHtml(copy.buyHops)}</button>
    </div>
    <h3 class="group-title">From other players</h3>
    <p class="hint" id="listings-page">Showing ${off}–${off + (snapshot.listings?.listings.length ?? 0)} of ${total}</p>
    <ul class="list">${listHtml || '<li>Nobody is selling right now.</li>'}</ul>
    <div class="row">
      <button type="button" data-action="listings-prev" ${dis(snapshot)}>${escapeHtml(copy.listingsPrev)}</button>
      <button type="button" data-action="listings-next" ${dis(snapshot)}>${escapeHtml(copy.listingsNext)}</button>
    </div>
    <div class="row">
      ${field('list-qty', copy.qty, '1', snapshot)}
      ${field('list-price', copy.priceCg, '200', snapshot)}
      <button type="button" data-action="list-goods" data-good="1" ${dis(snapshot)}>${escapeHtml(copy.listGoods)} (grain)</button>
      <button type="button" data-action="list-goods" data-good="2" ${dis(snapshot)}>${escapeHtml(copy.listGoods)} (hops)</button>
    </div>
    <div class="row">
      ${field('listing-id', copy.listingId, '', snapshot)}
      ${field('listing-qty', copy.qty, '1', snapshot)}
      <button type="button" data-action="buy-listing" ${dis(snapshot)}>${escapeHtml(copy.buyListing)}</button>
      <button type="button" data-action="cancel-listing" ${dis(snapshot)}>${escapeHtml(copy.cancelListing)}</button>
    </div>`;
}

export function crewPanel(snapshot: PanelSnapshot, offline: string): string {
  const crew = snapshot.crew?.crew ?? [];
  const details = (snapshot.villagers ?? [])
    .map((v) => {
      if (!v || v.error) return '';
      const needs = v.needs
        ? `thirst ${v.needs.thirst}, fun ${v.needs.fun}, energy ${v.needs.energy}`
        : 'needs unavailable';
      return `<li class="villager" id="crew-${escapeHtml(v.id)}"><strong>#${escapeHtml(v.id)}</strong> ${escapeHtml(v.jobName ?? 'villager')}, ${escapeHtml(v.moodName ?? 'mood unknown')}<span class="hint">${escapeHtml(needs)}</span></li>`;
    })
    .join('');
  const minted = snapshot.minted && !snapshot.minted.error
    ? `<p id="minted-villager">Minted villager ${escapeHtml(snapshot.minted.id)} (${escapeHtml(snapshot.minted.moodName ?? 'mood updating')}).</p>`
    : '<p id="minted-villager" class="hint">No pack villager yet.</p>';
  return `
    <h2 class="panel-title">${escapeHtml(copy.crew)}</h2>
    ${offline}
    ${minted}
    <p class="hint">Behind the counter: ${crew.filter(Boolean).length} of 3 places taken.</p>
    <ul class="list">${details || '<li>No crew yet. Buy a villager pack in the shop, then assign them here.</li>'}</ul>
    <div class="row">
      ${field('villager-id', copy.villagerId, snapshot.minted?.id ?? '', snapshot)}
      <button type="button" data-action="assign-villager" ${dis(snapshot)}>${escapeHtml(copy.assignVillager)}</button>
      <button type="button" data-action="unassign-villager" ${dis(snapshot)}>${escapeHtml(copy.unassignVillager)}</button>
      <button type="button" data-action="buy-round" ${dis(snapshot)}>${escapeHtml(copy.buyRound)}</button>
      <button type="button" data-action="day-off" ${dis(snapshot)}>${escapeHtml(copy.dayOff)}</button>
    </div>`;
}

export function seasonPanel(address: string, snapshot: PanelSnapshot, offline: string): string {
  const season = snapshot.season;
  const frozen = !!season && (season.frozen || season.state === 'frozen');
  const role = snapshot.tavern?.role === 'farm' ? 'farm' : 'joint';
  const board = role === 'farm' ? snapshot.topFarms : snapshot.top;
  const hit = board?.entries?.find((e) => e.owner === address);
  const pot = role === 'farm' ? season?.farmPotUgnot ?? 0 : season?.pubPotUgnot ?? 0;
  const amount = hit ? prizeUgnot(pot, hit.rank) : 0;
  const claim = frozen
    ? `<p class="hint" id="prize-amount">${hit ? `Your rank ${hit.rank} prize is ${amount} ugnot.` : 'Season is frozen. Claim pays your rank share if you are on the board.'}</p>
       <button type="button" data-action="claim-prize" ${dis(snapshot)}>${escapeHtml(copy.claimPrize)}</button>`
    : `<p class="hint">Prize claims open after the season is frozen.</p>`;
  return `
    <h2 class="panel-title">${escapeHtml(copy.season)}</h2>
    ${offline}
    ${leaderboardsHtml(snapshot, address)}
    ${claim}`;
}

export function shopPanel(address: string, snapshot: PanelSnapshot): string {
  const shop = snapshot.town?.shop;
  const price = (item: ShopItem) => shopPriceUgnot(shop, item);
  const bal = snapshot.drip?.balanceUgnot;
  return `
    <h2 class="panel-title">${escapeHtml(copy.shop)}</h2>
    <p class="honesty">${escapeHtml(copy.shopFundingNote)}</p>
    <p class="honesty">${escapeHtml(copy.honesty)}</p>
    <p class="mono" id="shop-addr">${escapeHtml(address)}</p>
    <button type="button" id="btn-copy-addr">${escapeHtml(copy.copyAddress)}</button>
    <p class="hint" id="gnot-balance">Balance: ${bal === undefined ? 'unknown' : bal} ugnot</p>
    <div class="row items">
      <button type="button" data-action="buy-item" data-item="neon" ${dis(snapshot)}>${escapeHtml(copy.buyNeon)} (${price('neon')} ugnot)</button>
      <button type="button" data-action="buy-item" data-item="floor" ${dis(snapshot)}>${escapeHtml(copy.buyFloor)} (${price('floor')} ugnot)</button>
      <button type="button" data-action="buy-item" data-item="pack" ${dis(snapshot)}>${escapeHtml(copy.buyPack)} (${price('pack')} ugnot)</button>
    </div>
    ${snapshot.minted && !snapshot.minted.error ? `<p id="minted-villager">Minted villager ${escapeHtml(snapshot.minted.id)} (${escapeHtml(snapshot.minted.moodName ?? 'mood updating')}).</p>` : ''}`;
}

function short(addr: string): string {
  return addr.length > 14 ? `${addr.slice(0, 7)}…${addr.slice(-4)}` : addr;
}

function seasonSummary(snapshot: PanelSnapshot): string {
  const se = snapshot.season;
  if (!se || se.error) return '<p class="hint">Season not loaded yet.</p>';
  const state = se.frozen || se.state === 'frozen' ? 'Final scores are in.' : se.state === 'active' ? 'Season running.' : 'No season running.';
  return `<div class="ledger"><dl>
      <div><dt>Season</dt><dd>${se.number}</dd></div>
      <div><dt>Pot (GNOT)</dt><dd>${(shownPotUgnot(snapshot.town?.error ? undefined : snapshot.town?.potUgnot, se) / 1_000_000).toFixed(2)}</dd></div>
    </dl><p class="hint">${escapeHtml(state)}</p></div>`;
}

function boardTable(title: string, board: PanelSnapshot['top'], address: string, names: Record<string, string> = {}, empty: string = copy.boardEmpty): string {
  const label = (owner: string) => {
    const name = names[owner];
    if (owner === address) return name ? `You (${name})` : 'You';
    return name ?? short(owner);
  };
  const rows = (board?.entries ?? [])
    .slice(0, 10)
    .map((e) => `<tr class="${e.owner === address ? 'me' : ''}"><td>${e.rank}</td><td title="${escapeHtml(e.owner)}">${escapeHtml(label(e.owner))}</td><td>${e.score}</td></tr>`)
    .join('');
  return `<h3 class="group-title">${escapeHtml(title)}</h3>
    <table class="chalk board"><thead><tr><th scope="col">Rank</th><th scope="col">Business</th><th scope="col">Score</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="3">${escapeHtml(empty)}</td></tr>`}</tbody></table>`;
}

/** Season pot and both leaderboards, for players and for visitors (address '' when not signed in). */
export function leaderboardsHtml(snapshot: PanelSnapshot, address: string): string {
  return `${seasonSummary(snapshot)}
    ${boardTable('Top joints', snapshot.top, address, snapshot.names)}
    ${boardTable('Top farms', snapshot.topFarms, address, snapshot.names, copy.boardEmptyFarms)}`;
}
