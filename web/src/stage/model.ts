import type { CrewJson, TavernJson, TownJson, VillagerJson } from '../chain/reads';
import { shownPotUgnot } from '../chain/pot';

export type StageData = {
  town: TownJson | null;
  tavern?: TavernJson | null;
  crew: CrewJson | null;
  villagers: (VillagerJson | null)[];
};

export type CrewFigure = { id: string; mood: string; bubble: string | null };

/** Everything the 3D street draws, derived only from real chain reads. */
export type SceneModel = {
  hour: number;
  night: boolean;
  dusk: boolean;
  /** Text painted on the signboard. */
  sign: string;
  /** True when this player has a joint (or, without a player, when the town has any joint). */
  open: boolean;
  dormant: boolean;
  seats: number;
  /** Customers drawn on the chairs: drinks sold today / 3, capped by the seats (0 when unknown). */
  customers: number;
  /** Chalkboard lines: "ale 600" etc. Empty when the market is unknown. */
  prices: { name: string; price: number }[];
  /** 0..1 fill of the tip jar: the season pot on a log scale (0 when empty). */
  potFill: number;
  potGnot: number;
  /** Event banner text, or null on a normal day. */
  event: string | null;
  crew: CrewFigure[];
  neon: boolean;
  /** People walking past: grows with the number of businesses in the town (0 without data). */
  walkers: number;
  /** True when no town data could be read: the scene shows an empty, unlit street. */
  noData: boolean;
};

const DRINKS_PER_CUSTOMER = 3;

export function isNight(hour: number): boolean {
  return hour >= 19 || hour < 6;
}

export function isDusk(hour: number): boolean {
  return (hour >= 17 && hour < 19) || (hour >= 6 && hour < 7);
}

/** Lowest need below the threshold becomes the bubble text, else null. */
export function needBubble(v: VillagerJson | null | undefined): string | null {
  const n = v?.needs;
  if (!n) return null;
  const entries: [string, number][] = [
    ['thirsty', n.thirst],
    ['bored', n.fun],
    ['tired', n.energy],
  ];
  entries.sort((a, b) => a[1] - b[1]);
  const [name, val] = entries[0]!;
  return val <= 400 ? name : null;
}

export function sceneModel(d: StageData): SceneModel {
  const town = d.town && !d.town.error ? d.town : null;
  const tav = d.tavern && !d.tavern.error ? d.tavern : null;
  const hour = town ? ((town.hour % 24) + 24) % 24 : 21;
  const isJoint = !!tav && tav.role !== 'farm';
  const seats = isJoint ? Math.max(0, tav!.seats ?? 0) : 6;
  let customers = 0;
  if (isJoint && tav!.priceCg > 0 && tav!.profitTodayCg > 0) {
    customers = Math.min(seats, Math.floor(tav!.profitTodayCg / tav!.priceCg / DRINKS_PER_CUSTOMER));
  } else if (!tav && town) {
    customers = Math.min(seats, town.pubs);
  }
  const dormant = isJoint && !!tav!.dormant;
  if (dormant) customers = 0;
  const potUgnot = shownPotUgnot(town?.potUgnot, town?.season);
  const potGnot = potUgnot / 1_000_000;
  const potFill = potUgnot <= 0 ? 0 : Math.min(1, Math.log10(1 + potGnot) / 3);
  const eventName = town?.event && town.event.kind !== 0 ? town.event.name : null;
  const crew: CrewFigure[] = (d.crew?.crew ?? [])
    .map((id, i) => ({ id, v: d.villagers[i] ?? null }))
    .filter((c) => !!c.id)
    .map((c) => ({ id: c.id, mood: c.v?.moodName ?? 'calm', bubble: needBubble(c.v) }));
  let sign = 'The Joint';
  if (tav) sign = tav.role === 'farm' ? `${tav.name} farm` : tav.name;
  return {
    hour,
    night: isNight(hour),
    dusk: isDusk(hour),
    sign,
    open: isJoint ? !dormant : !tav && !!town && town.pubs > 0,
    dormant,
    seats,
    customers,
    prices: (town?.market ?? []).map((m) => ({ name: m.name, price: m.price })),
    potFill,
    potGnot,
    event: eventName,
    crew,
    neon: !!tav?.hasNeon,
    walkers: town ? Math.min(5, 1 + Math.floor((town.pubs + town.farms) / 2)) : 0,
    noData: !town,
  };
}

const GRAIN_PER_PLOT_HOUR = 3;
const HOPS_PER_PLOT_HOUR = 2;
const FARM_MAX_HOURS = 24;

export type FarmGrowth = {
  crop: 'grain' | 'hops';
  plots: number;
  /** Game hours the fields have grown since the last harvest (0..24). */
  hours: number;
  /** 0..1: how grown the crop is (24 hours is fully grown). */
  pct: number;
  /** About how much a harvest would collect right now (before the yield bonus, limited by room in the store). */
  ready: number;
  storeFull: boolean;
  /** Real minutes until the fields are fully grown (0 when they are). */
  minutesToFull: number;
};

/** What the fields look like right now, from the farm record and the town clock. Same formula as the realm's harvest. */
export function farmGrowth(t: TavernJson | null | undefined, town: TownJson | null | undefined): FarmGrowth | null {
  if (!t || t.error || t.role !== 'farm') return null;
  const plots = Math.max(1, Math.min(50, t.plots ?? 1));
  const crop = t.crop === 1 ? 'hops' : 'grain';
  const hours = town && typeof t.lastHour === 'number' ? Math.max(0, Math.min(FARM_MAX_HOURS, town.hour - t.lastHour)) : 0;
  const rate = crop === 'hops' ? HOPS_PER_PLOT_HOUR : GRAIN_PER_PLOT_HOUR;
  const cap = t.storageCap ?? 120;
  const have = t.inv?.[crop === 'hops' ? 2 : 1] ?? 0;
  const room = Math.max(0, cap - have);
  const gross = plots * rate * hours;
  const secPerHour = town?.secondsPerGameHour ?? 60;
  return {
    crop,
    plots,
    hours,
    pct: hours / FARM_MAX_HOURS,
    ready: Math.min(gross, room),
    storeFull: room === 0,
    minutesToFull: Math.ceil(((FARM_MAX_HOURS - hours) * secPerHour) / 60),
  };
}

/** The Town Farm pays this share of the market price (basis points), and takes at most this many units per farm per game day. */
export const TOWN_FARM_BUY_BPS = 7000;
export const TOWN_FARM_DAILY_PER_FARM = 60;

/** What the Town Farm pays for one unit, in centigold, from today's market price. Null until the town is read. */
export function townFarmUnitCg(town: TownJson | null | undefined, crop: 'grain' | 'hops'): number | null {
  const m = town && !town.error ? town.market?.find((g) => g.id === (crop === 'hops' ? 2 : 1)) : undefined;
  return m ? Math.max(1, Math.floor((m.price * TOWN_FARM_BUY_BPS) / 10000)) : null;
}

/** What the Town Farm stand sells in one press: the crop being grown first, else the other, at most one day's allowance (60). */
export function sellPick(t: TavernJson | null | undefined): { good: 1 | 2; qty: number; name: 'grain' | 'hops' } | null {
  if (!t || t.error || t.role !== 'farm') return null;
  const grain = t.inv?.[1] ?? 0;
  const hops = t.inv?.[2] ?? 0;
  const order: ('grain' | 'hops')[] = t.crop === 1 ? ['hops', 'grain'] : ['grain', 'hops'];
  for (const name of order) {
    const have = name === 'hops' ? hops : grain;
    if (have > 0) return { good: name === 'hops' ? 2 : 1, qty: Math.min(have, TOWN_FARM_DAILY_PER_FARM), name };
  }
  return null;
}

/**
 * Personal wellbeing: food, rest and care (0..100). The realm decays them with game time and charges gold for
 * meals and the clinic. These numbers mirror realm/p/joint/townmath/wellbeing.gno (the realm tests pin the originals).
 * Nothing in harvests, sales or season scores reads them.
 */
export const WELL_LOW = 35;
export const MEAL_COST_CG = 300;
export const MEAL_GAIN = 45;
export const CLINIC_COST_CG = 900;
export const CLINIC_GAIN = 60;
export const SLEEP_BELOW = 70;

export type Wellbeing = { food: number; rest: number; care: number };

export function wellbeingOf(t: TavernJson | null | undefined): Wellbeing | null {
  if (!t || t.error || typeof t.food !== 'number' || typeof t.rest !== 'number' || typeof t.care !== 'number') return null;
  return { food: t.food, rest: t.rest, care: t.care };
}

export type WellPrompt = { need: 'food' | 'rest' | 'care'; text: string };

/** What to tell the player when a need is low, and what to do about it. Empty when they are fine. */
export function wellPrompts(w: Wellbeing | null): WellPrompt[] {
  if (!w) return [];
  const gold = (cg: number) => (cg / 100).toFixed(2);
  const out: WellPrompt[] = [];
  if (w.food < WELL_LOW) out.push({ need: 'food', text: `You are hungry. A meal costs ${gold(MEAL_COST_CG)} gold.` });
  if (w.rest < WELL_LOW) out.push({ need: 'rest', text: 'You are tired. Go home and sleep (press G to walk there).' });
  if (w.care < WELL_LOW) out.push({ need: 'care', text: `You are not feeling well. A doctor visit costs ${gold(CLINIC_COST_CG)} gold.` });
  return out;
}
