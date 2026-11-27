import { copy } from '../copy/strings';
import { escapeHtml } from './dom';
import type { CrewJson, ListingsJson, SeasonJson, TavernJson, TopJson, TownJson, VillagerJson, VillagersPageJson } from '../chain/reads';
import { prizeUgnot, shopPriceUgnot, type ShopItem } from '../chain/limits';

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
  const role = t && !t.error ? t.role : '';
  const body =
    t && !t.error
      ? `<dl class="stats">
          <div><dt>Name</dt><dd>${escapeHtml(t.name)}</dd></div>
          <div><dt>Role</dt><dd>${escapeHtml(t.role)}</dd></div>
          <div><dt>Gold</dt><dd>${t.goldCg} cg</dd></div>
          <div><dt>Price</dt><dd>${t.priceCg} cg</dd></div>
          <div><dt>Stock</dt><dd>${t.stock}</dd></div>
          <div><dt>Crop</dt><dd>${t.crop === 1 ? 'hops' : 'grain'}</dd></div>
          <div><dt>Town Farm bps</dt><dd>${t.townFarmSellBps ?? '—'}</dd></div>
          <div><dt>Today</dt><dd>${t.profitTodayCg} cg</dd></div>
        </dl>
        <p class="hint">${escapeHtml(t.note ?? '')}</p>
        <p class="hint">Town Farm sell price for this business is ${t.townFarmSellBps ?? 13000} bps of the market price (what a joint pays). Farms sell grain and hops to the Town Farm at 70% of market.</p>`
      : `<p class="hint">${escapeHtml(t?.error ?? 'No joint on chain yet — open one below.')}</p>`;
  const farm =
    role === 'farm'
      ? `<div class="row">
          <button type="button" data-action="set-crop" data-crop="0" ${dis(snapshot)}>${escapeHtml(copy.setCropGrain)}</button>
          <button type="button" data-action="set-crop" data-crop="1" ${dis(snapshot)}>${escapeHtml(copy.setCropHops)}</button>
        </div>
        <div class="row">
          ${field('sell-qty', copy.qty, '1', snapshot)}
          <button type="button" data-action="sell-good" data-good="1" ${dis(snapshot)}>${escapeHtml(copy.sellGrain)}</button>
          <button type="button" data-action="sell-good" data-good="2" ${dis(snapshot)}>${escapeHtml(copy.sellHops)}</button>
        </div>`
      : '';
  return `
    <h2>${escapeHtml(copy.myBusiness)}</h2>
    ${offline}
    <p class="hint" id="drip-status">${escapeHtml(dripLine)}</p>
    <p class="mono">${escapeHtml(address)}</p>
    ${body}
    ${farm}
    <div class="row">
      <button type="button" data-action="create-pub" ${dis(snapshot)}>${escapeHtml(copy.createPub)}</button>
      <button type="button" data-action="create-farm" ${dis(snapshot)}>${escapeHtml(copy.createFarm)}</button>
      <button type="button" data-action="set-price" ${dis(snapshot)}>${escapeHtml(copy.setPrice)}</button>
      <button type="button" data-action="hire" ${dis(snapshot)}>${escapeHtml(copy.hire)}</button>
      <button type="button" data-action="brew" ${dis(snapshot)}>${escapeHtml(copy.brew)}</button>
      <button type="button" data-action="settle" ${dis(snapshot)}>${escapeHtml(copy.settleNow)}</button>
    </div>
    <p class="hint">${escapeHtml(copy.settleHint)}</p>`;
}

export function marketPanel(snapshot: PanelSnapshot, offline: string): string {
  const goods = snapshot.town?.market ?? [];
  const rows = goods
    .map(
      (g) =>
        `<li>${escapeHtml(g.name)}: ${g.price} cg, supply ${g.supply}</li>`,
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
    <h2>${escapeHtml(copy.market)}</h2>
    ${offline}
    <ul class="market-board" id="market-board">${rows || '<li>Market prices unavailable.</li>'}</ul>
    <p class="hint">Town Farm buys and sales are grain and hops, 1 to 100 units.</p>
    <div class="row">
      ${field('buy-qty', copy.qty, '1', snapshot)}
      <button type="button" data-action="buy-good" data-good="1" ${dis(snapshot)}>${escapeHtml(copy.buyGrain)}</button>
      <button type="button" data-action="buy-good" data-good="2" ${dis(snapshot)}>${escapeHtml(copy.buyHops)}</button>
    </div>
    <h3>Player listings</h3>
    <p class="hint" id="listings-page">Showing ${off}–${off + (snapshot.listings?.listings.length ?? 0)} of ${total}</p>
    <ul>${listHtml || '<li>No open listings on this page.</li>'}</ul>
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
      return `<li id="crew-${escapeHtml(v.id)}">${escapeHtml(v.id)}: ${escapeHtml(v.moodName ?? 'mood unknown')} (${escapeHtml(needs)})</li>`;
    })
    .join('');
  const minted = snapshot.minted && !snapshot.minted.error
    ? `<p id="minted-villager">Minted villager ${escapeHtml(snapshot.minted.id)} (${escapeHtml(snapshot.minted.moodName ?? 'mood updating')}).</p>`
    : '<p id="minted-villager" class="hint">No pack villager yet.</p>';
  return `
    <h2>${escapeHtml(copy.crew)}</h2>
    ${offline}
    ${minted}
    <p class="hint">Crew slots: ${crew.map((id) => (id ? escapeHtml(id) : 'empty')).join(', ') || 'empty'}</p>
    <ul>${details || '<li>No crew needs loaded.</li>'}</ul>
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
    <h2>${escapeHtml(copy.season)}</h2>
    ${offline}
    <pre class="snapshot">${escapeHtml(JSON.stringify({ season: snapshot.season, top: snapshot.top, topFarms: snapshot.topFarms }, null, 2))}</pre>
    ${claim}`;
}

export function shopPanel(address: string, snapshot: PanelSnapshot): string {
  const shop = snapshot.town?.shop;
  const price = (item: ShopItem) => shopPriceUgnot(shop, item);
  const bal = snapshot.drip?.balanceUgnot;
  return `
    <h2>${escapeHtml(copy.shop)}</h2>
    <p class="honesty">${escapeHtml(copy.shopFundingNote)}</p>
    <p class="honesty">${escapeHtml(copy.honesty)}</p>
    <p class="mono" id="shop-addr">${escapeHtml(address)}</p>
    <button type="button" id="btn-copy-addr">${escapeHtml(copy.copyAddress)}</button>
    <p class="hint" id="gnot-balance">Balance: ${bal === undefined ? 'unknown' : bal} ugnot</p>
    <div class="row">
      <button type="button" data-action="buy-item" data-item="neon" ${dis(snapshot)}>${escapeHtml(copy.buyNeon)} (${price('neon')} ugnot)</button>
      <button type="button" data-action="buy-item" data-item="floor" ${dis(snapshot)}>${escapeHtml(copy.buyFloor)} (${price('floor')} ugnot)</button>
      <button type="button" data-action="buy-item" data-item="pack" ${dis(snapshot)}>${escapeHtml(copy.buyPack)} (${price('pack')} ugnot)</button>
    </div>
    ${snapshot.minted && !snapshot.minted.error ? `<p id="minted-villager">Minted villager ${escapeHtml(snapshot.minted.id)} (${escapeHtml(snapshot.minted.moodName ?? 'mood updating')}).</p>` : ''}`;
}
