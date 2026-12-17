import { copy } from '../copy/strings';
import { config } from '../config';
import { escapeHtml } from './dom';
import { CLINIC_COST_CG, MEAL_COST_CG, SLEEP_BELOW, TOWN_FARM_DAILY_PER_FARM, WELL_LOW, farmGrowth, townFarmUnitCg, wellbeingOf } from '../stage/model';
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

/** Food, rest and care with what you can do about each. Spending is real gold; nothing here changes harvests or scores. */
function wellbeingBlock(t: PanelSnapshot['tavern'], snapshot: PanelSnapshot): string {
  const w = wellbeingOf(t);
  if (!w) return '';
  const bar = (label: string, v: number) =>
    `<div class="need${v < WELL_LOW ? ' low' : ''}"><span>${escapeHtml(label)}</span><progress max="100" value="${v}"></progress><span class="num">${v}</span></div>`;
  const gold = (cg: number) => (cg / 100).toFixed(2);
  return `<div class="group wellbeing">
      <p class="group-title">You</p>
      ${bar('Food', w.food)}${bar('Rest', w.rest)}${bar('Care', w.care)}
      <div class="row">
        <button type="button" class="ghost" data-action="buy-meal" ${dis(snapshot)}>Buy a meal (${gold(MEAL_COST_CG)} gold)</button>
        <button type="button" class="ghost" data-action="see-doctor" ${dis(snapshot)}>See a doctor (${gold(CLINIC_COST_CG)} gold)</button>
      </div>
      <p class="hint">Sleep for free at your home (press G, then E at the bed) when your rest is under ${SLEEP_BELOW}. Food, rest and care fall as game time passes. They never change your harvests, sales or season score, and gold is for play only: income is not promised.</p>
    </div>`;
}

/** What the Town Farm pays today, so you see the price before you sell. */
function townFarmPriceLine(town: PanelSnapshot['town']): string {
  const g = townFarmUnitCg(town, 'grain');
  const h = townFarmUnitCg(town, 'hops');
  if (g === null || h === null) return 'Prices are loading…';
  return `Today it pays ${(g / 100).toFixed(2)} gold for each grain and ${(h / 100).toFixed(2)} for each hops (70% of the market price). It takes up to ${TOWN_FARM_DAILY_PER_FARM} of each per game day from your farm. You do not set this price. To pick your own price, list your crops for other players in Market.`;
}

export function businessPanel(_address: string, snapshot: PanelSnapshot, dripLine: string, offline: string): string {
  const t = snapshot.tavern;
  const has = !!t && !t.error;
  const role = has ? t!.role : '';
  const isFarm = role === 'farm';
  /** Nothing read yet (first paint, or just after login): do not claim the spot is empty. */
  const loading = t === undefined && !snapshot.offline;
  // Never read and the town is unreachable: say so, never claim the spot is empty.
  const unreachable = t === undefined && !!snapshot.offline;
  const ledger = loading
    ? `<div class="empty-lot"><p class="empty-title">Loading your business…</p></div>`
    : unreachable
    ? `<div class="empty-lot"><p class="empty-title">The town cannot be reached right now.</p><p class="hint">Retrying by itself. Your business is safe on chain.</p></div>`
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
  const grow = isFarm ? farmGrowth(t, snapshot.town) : null;
  const growth = grow
    ? `<div class="growth" aria-label="Crop growth">
        <p class="group-title">Your ${grow.crop} field</p>
        <progress max="100" value="${Math.round(grow.pct * 100)}"></progress>
        <p>${Math.round(grow.pct * 100)}% grown. ${
          grow.storeFull
            ? 'Your store is full, so sell some to the Town Farm before you harvest.'
            : grow.ready > 0
              ? `A harvest right now would collect about <strong>${grow.ready}</strong> ${grow.crop}.`
              : 'You just harvested, so a new crop is sprouting.'
        }${grow.pct < 1 && !grow.storeFull ? ` Fully grown in about ${grow.minutesToFull} min.` : ''}</p>
        <ol class="steps">
          <li><strong>Choose</strong> grain or hops below.</li>
          <li><strong>Wait.</strong> The field grows by itself while you play, up to one game day.</li>
          <li><strong>Harvest now</strong> to move the crop into your store.</li>
          <li><strong>Sell</strong> to the Town Farm, or list it for joints in Market.</li>
        </ol>
      </div>`
    : '';
  const farm = isFarm
    ? `${growth}<div class="group">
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
        <p class="group-title">Sell to the Town Farm</p>
        <p class="hint" id="sell-price">${escapeHtml(townFarmPriceLine(snapshot.town))}</p>
        <div class="row">
          ${field('sell-qty', copy.qty, '1', snapshot)}
          <button type="button" data-action="sell-good" data-good="1" ${dis(snapshot)}>${escapeHtml(copy.sellGrain)}</button>
          <button type="button" data-action="sell-good" data-good="2" ${dis(snapshot)}>${escapeHtml(copy.sellHops)}</button>
        </div>
      </div>`
    : '';
  const open = !has && !loading && !unreachable
    ? `<div class="row big">
        <button type="button" data-action="create-pub" ${dis(snapshot)}>${escapeHtml(copy.createPub)}</button>
        <button type="button" class="ghost" data-action="create-farm" ${dis(snapshot)}>${escapeHtml(copy.createFarm)}</button>
      </div>`
    : has
      ? ''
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
    : isFarm
      ? ''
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
    ${has ? wellbeingBlock(t, snapshot) : ''}
    ${run}
    ${farm}
    ${isFarm ? '' : `<div class="row">
      <button type="button" class="ghost" data-action="settle" ${dis(snapshot)}>${escapeHtml(copy.settleNow)}</button>
      <span class="hint">${escapeHtml(copy.settleHint)}</span>
    </div>`}
    ${has ? `<p class="next-step"><strong>Next:</strong> ${escapeHtml(nextStep(t!))}</p><button type="button" class="ghost" data-action="go-mine">${escapeHtml(copy.goMine)}</button>` : loading ? '' : `<p class="next-step"><strong>New here?</strong> Pick a joint (sell drinks) or a farm (grow grain and hops), then open <em>How to play</em>.</p>`}
    <p class="fine" id="drip-status">${escapeHtml(dripLine)}</p>`;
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
    ${snapshot.tavern?.role === 'farm' ? '' : `<p class="hint">Town Farm buys and sales are grain and hops, 1 to 100 units.</p>
    <div class="row">
      ${field('buy-qty', copy.qty, '1', snapshot)}
      <button type="button" data-action="buy-good" data-good="1" ${dis(snapshot)}>${escapeHtml(copy.buyGrain)}</button>
      <button type="button" data-action="buy-good" data-good="2" ${dis(snapshot)}>${escapeHtml(copy.buyHops)}</button>
    </div>`}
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

/** The player's own villagers: the crew members plus any pack villagers found in the town list. */
export function myVillagers(address: string, snapshot: PanelSnapshot): VillagerJson[] {
  const seen = new Map<string, VillagerJson>();
  for (const v of snapshot.villagers ?? []) if (v && !v.error) seen.set(v.id, v);
  for (const v of snapshot.owned?.villagers ?? []) if (v && !v.error && v.owner === address && !seen.has(v.id)) seen.set(v.id, v);
  const m = snapshot.minted;
  if (m && !m.error && !seen.has(m.id)) seen.set(m.id, m);
  return [...seen.values()];
}

export function crewPanel(address: string, snapshot: PanelSnapshot, offline: string): string {
  const crew = (snapshot.crew?.crew ?? []).filter(Boolean);
  const inCrew = new Set(crew);
  const full = crew.length >= 3;
  const mine = myVillagers(address, snapshot);
  const row = (v: VillagerJson) => {
    const id = escapeHtml(v.id);
    const working = inCrew.has(v.id);
    const needs = v.needs ? `thirst ${v.needs.thirst}, fun ${v.needs.fun}, energy ${v.needs.energy}` : '';
    const actions = working
      ? `<button type="button" data-action="buy-round" data-id="${id}" ${dis(snapshot)}>${escapeHtml(copy.buyRound)}</button>
         <button type="button" class="ghost" data-action="day-off" data-id="${id}" ${dis(snapshot)}>${escapeHtml(copy.dayOff)}</button>
         <button type="button" class="ghost" data-action="unassign-villager" data-id="${id}" ${dis(snapshot)}>Take off the counter</button>`
      : `<button type="button" data-action="assign-villager" data-id="${id}" ${full || snapshot.busy ? 'disabled' : ''} ${full ? 'title="All 3 places are taken"' : ''}>Put behind the counter</button>`;
    return `<li class="villager" id="crew-${id}">
      <p><strong>Villager #${id}</strong> ${escapeHtml(v.jobName ?? 'villager')}, ${escapeHtml(v.moodName ?? 'mood unknown')}${working ? ' <span class="tag">working</span>' : ''}</p>
      ${needs ? `<p class="hint">${escapeHtml(needs)}</p>` : ''}
      <div class="row">${actions}</div>
    </li>`;
  };
  const list = mine.length
    ? `<ul class="list villagers">${mine.map(row).join('')}</ul>`
    : `<div class="empty-lot">
        <p class="empty-title">You have no villagers yet.</p>
        <p class="hint">Buy a villager pack in the Shop. Your new villager shows up here with a button to put them to work.</p>
        <div class="row"><button type="button" data-goto="shop">Go to the Shop (5)</button></div>
      </div>`;
  return `
    <h2 class="panel-title">${escapeHtml(copy.crew)}</h2>
    ${offline}
    <p class="hint">Behind the counter: ${crew.length} of 3 places taken.</p>
    ${list}`;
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

const gnot = (ugnot: number | bigint): string => `${(Number(ugnot) / 1_000_000).toFixed(2)} GNOT`;

/** One plain sentence about what to do next, from the player's own business record. */
export function nextStep(t: NonNullable<PanelSnapshot['tavern']>): string {
  if (t.role === 'farm') {
    const grain = t.inv?.[1] ?? 0;
    const hops = t.inv?.[2] ?? 0;
    if (t.dormant) return 'Your farm has been idle. Press Harvest now to bring it back.';
    if (grain + hops === 0) return 'Press Harvest now to collect what your fields grew.';
    return 'Sell spare grain or hops to the Town Farm, or list them for other players in Market. Harvest at least once a game day.';
  }
  if (t.dormant) return 'Your joint has been idle. Press Settle now to open the doors again.';
  if (t.stock <= 0) return 'You are out of ale. Buy grain and hops in Market, then press Brew.';
  return 'Press Settle now to collect sales. Keep ale in the cellar, and try a different drink price.';
}

/** The "How to play" tab: short, role-aware steps for a joint or a farm. */
export function guidePanel(role: string): string {
  const farm = `<div class="group"><p class="group-title">Running a farm</p><ol class="steps">
      <li><strong>Pick a crop</strong> in My business: grow grain or grow hops.</li>
      <li><strong>Harvest</strong> with Harvest now. Fields hold one game day of growth, so harvest at least once a day.</li>
      <li><strong>Sell</strong> spare crops to the Town Farm (70% of the market price), or list them for other players in Market.</li>
      <li>Farms are ranked on how much they <em>produce</em>, not on gold, so regular harvests win the season board.</li>
    </ol></div>`;
  const joint = `<div class="group"><p class="group-title">Running a joint</p><ol class="steps">
      <li><strong>Stock up.</strong> Brewing turns 12 grain and 3 hops into 12 ale. Buy them in Market (the Town Farm sells too, at a higher price).</li>
      <li><strong>Brew</strong> in My business, then <strong>set a drink price</strong>. A low price pulls in more customers; a high price earns more per drink.</li>
      <li><strong>Settle now</strong> to catch up on sales since you last looked. The town works out up to 24 game hours at a time.</li>
      <li><strong>Hire staff</strong> once, and add up to 3 villagers to your crew in Crew. Happy crews serve better.</li>
      <li>Leave a joint idle for 2 game days and it drops out of the town until you act again.</li>
    </ol></div>`;
  const first = role === 'farm' ? farm : role ? joint : joint + farm;
  return `<h2 class="panel-title">${escapeHtml(copy.guide)}</h2>
    <p>Everyone runs <strong>one</strong> business in the same town: a <strong>joint</strong> that sells drinks, or a <strong>farm</strong> that grows what joints need. Customers come from one shared pool, so the best-run places earn the most.</p>
    <div class="group"><p class="group-title">Getting around</p><ol class="steps">
      <li>Walk with <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>, the arrow keys, or by clicking the ground.</li>
      <li>Press <kbd>E</kbd> at a door to go in. Press <kbd>Esc</kbd> to come back out.</li>
      <li>Press <kbd>H</kbd> any time to jump to <strong>your own</strong> business. Your door has a gold sign and the map marks you.</li>
      <li>Press <kbd>M</kbd> for the town map. Click it to walk there.</li>
    </ol></div>
    ${first}
    <div class="group"><p class="group-title">Season and shop</p>
      <p class="hint">The Season tab shows the pot and the top ten joints and farms. Shop items cost ${config.isMainnet ? 'real ' : 'testnet '}GNOT, and most of what is spent goes into the pot. Gold is for play only: it has no cash value and income is not promised.</p>
    </div>`;
}

export function shopPanel(_address: string, snapshot: PanelSnapshot): string {
  const shop = snapshot.town?.shop;
  const price = (item: ShopItem) => shopPriceUgnot(shop, item);
  const bal = snapshot.drip?.balanceUgnot;
  return `
    <h2 class="panel-title">${escapeHtml(copy.shop)}</h2>
    <p class="honesty">${escapeHtml(copy.shopFundingNote)}</p>
    <p class="honesty">${escapeHtml(copy.honesty)}</p>
    <button type="button" id="btn-copy-addr">${escapeHtml(copy.copyAddress)}</button>
    <p class="hint" id="gnot-balance">Your ${config.gnotWord}: ${bal === undefined ? 'checking…' : gnot(bal)}</p>
    ${snapshot.tavern?.role === 'farm' ? '<p class="hint">The shop items are for joints. Farms have nothing to buy here.</p>' : `<div class="row items">
      <button type="button" data-action="buy-item" data-item="neon" ${dis(snapshot)}>${escapeHtml(copy.buyNeon)} (${gnot(price('neon'))})</button>
      <button type="button" data-action="buy-item" data-item="floor" ${dis(snapshot)}>${escapeHtml(copy.buyFloor)} (${gnot(price('floor'))})</button>
      <button type="button" data-action="buy-item" data-item="pack" ${dis(snapshot)}>${escapeHtml(copy.buyPack)} (${gnot(price('pack'))})</button>
    </div>`}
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
  const role = snapshot.tavern && !snapshot.tavern.error ? snapshot.tavern.role : '';
  const joints = boardTable('Top joints', snapshot.top, address, snapshot.names);
  const farms = boardTable('Top farms', snapshot.topFarms, address, snapshot.names, copy.boardEmptyFarms);
  // A farmer sees the farm board and a joint owner the joint board; someone with no business yet sees both.
  return `${seasonSummary(snapshot)}
    ${role === 'farm' ? farms : role ? joints : joints + farms}`;
}
