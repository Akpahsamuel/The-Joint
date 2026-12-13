import type { GnoJSONRPCProvider } from '@gnolang/gno-js-client';
import { listingsPath } from './limits';
import { READ_TIMEOUT_MS, withTimeout } from './timeout';

/** Typed shapes from docs/api/render-json.md (subset used by the UI). */
export type TownJson = {
  hour: number;
  day: number;
  secondsPerGameHour: number;
  pubs: number;
  farms: number;
  event: { kind: number; name: string; boostBps: number; taxBps: number };
  market: { id: number; name: string; base: number; price: number; supply: number }[];
  townFarm?: { day: number; sold: number; bought: number };
  season: SeasonJson;
  potUgnot: number;
  shop: { neon: number; floor: number; pack: number };
  error?: string;
};

export type SeasonJson = {
  number: number;
  state: string;
  endsAt: number;
  potUgnot: number;
  pubPotUgnot: number;
  farmPotUgnot: number;
  frozen: boolean;
  pubPotBps: number;
  error?: string;
};

export type TavernJson = {
  owner: string;
  role: string;
  name: string;
  goldCg: number;
  priceCg: number;
  seats: number;
  stock: number;
  inv: number[];
  crop?: number;
  plots?: number;
  storageCap?: number;
  /** Game hour of the last harvest or settle; growth since then is capped at 24 hours. */
  lastHour?: number;
  /** The owner's wellbeing, 0..100 (read from the realm, which decays it with game time). */
  food?: number;
  rest?: number;
  care?: number;
  hasNeon?: boolean;
  dormant?: boolean;
  hasBarmaid?: boolean;
  rep?: number;
  hasFloor?: boolean;
  tfBought?: number;
  tfSold?: number;
  townFarmSellBps?: number;
  crew: string[];
  profitTodayCg: number;
  note?: string;
  error?: string;
};

export type CrewJson = { owner: string; crew: string[]; error?: string };
export type ListingsJson = {
  offset: number;
  count: number;
  total: number;
  listings: { id: number; seller: string; good: number; goodName: string; qty: number; priceCg: number }[];
  error?: string;
};
export type TopJson = { entries: { rank: number; owner: string; score: number }[]; error?: string };
export type VillagerJson = {
  id: string;
  owner: string;
  jobName?: string;
  mood?: number;
  moodName?: string;
  loyalty?: number;
  needs?: { thirst: number; fun: number; energy: number };
  hour?: number;
  error?: string;
};

export type VillagersPageJson = {
  offset: number;
  count: number;
  total: number;
  villagers: VillagerJson[];
  error?: string;
};

/**
 * Read layer: only Render JSON routes (`api/...`). Offline / missing package
 * returns null; JSON `error` fields are preserved on the object.
 */
export class TownReads {
  constructor(
    private readonly provider: GnoJSONRPCProvider,
    private readonly townPkg: string,
  ) {}

  async renderJson<T extends { error?: string } = { error?: string }>(path: string): Promise<T | null> {
    try {
      const raw = await withTimeout(this.provider.getRenderOutput(this.townPkg, path), READ_TIMEOUT_MS, 'reading the town');
      const text = extractJson(raw);
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }

  town() {
    return this.renderJson<TownJson>('api/town');
  }

  tavern(address: string) {
    return this.renderJson<TavernJson>(`api/tavern/${address}`);
  }

  season() {
    return this.renderJson<SeasonJson>('api/season');
  }

  top() {
    return this.renderJson<TopJson>('api/top');
  }

  topFarms() {
    return this.renderJson<TopJson>('api/topfarms');
  }

  listings(offset: number, count: number) {
    return this.renderJson<ListingsJson>(listingsPath(offset, count));
  }

  villager(id: string) {
    return this.renderJson<VillagerJson>(`api/villager/${id}`);
  }

  villagers(offset: number, count: number) {
    return this.renderJson<VillagersPageJson>(`api/villagers/${offset}/${count}`);
  }

  crew(address: string) {
    return this.renderJson<CrewJson>(`api/crew/${address}`);
  }

  /** Owner addresses of stored businesses (page of up to 50) via the realm's BusinessOwners read. */
  async businessOwners(offset = 0, count = 50): Promise<string[]> {
    try {
      const raw = await this.provider.evaluateExpression(this.townPkg, `BusinessOwners(${offset}, ${count})`);
      return Array.from(new Set(String(raw).match(/g1[02-9ac-hj-np-z]{38}/g) ?? []));
    } catch {
      return [];
    }
  }

  /** Every business we can show in the city (capped), with its public record. */
  async businesses(limit = 40): Promise<TavernJson[]> {
    const owners = (await this.businessOwners(0, Math.min(50, limit))).slice(0, limit);
    const rows = await Promise.all(owners.map((o) => this.tavern(o)));
    return rows.filter((r): r is TavernJson => !!r && !r.error);
  }
}

function extractJson(raw: string): string {
  const s = String(raw).trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) return s.slice(start, end + 1);
  return s;
}
