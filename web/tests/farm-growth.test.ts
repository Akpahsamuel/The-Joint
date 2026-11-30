import { describe, expect, it } from 'vitest';
import { farmGrowth } from '../src/stage/model';
import type { TavernJson, TownJson } from '../src/chain/reads';

const town = (hour: number): TownJson => ({ hour, day: 0, secondsPerGameHour: 60, pubs: 0, farms: 1, event: { kind: 0, name: '', boostBps: 0, taxBps: 0 }, market: [], season: {} as TownJson['season'], potUgnot: 0, shop: { neon: 0, floor: 0, pack: 0 } });
const farm = (o: Partial<TavernJson> = {}): TavernJson => ({ owner: 'g1', role: 'farm', name: 'F', goldCg: 0, priceCg: 0, seats: 0, stock: 0, inv: [0, 6, 0, 0], crop: 0, plots: 1, lastHour: 100, crew: [], profitTodayCg: 0, ...o });

describe('farm growth', () => {
  it('uses the realm harvest rates: 3 grain or 2 hops per plot per hour', () => {
    expect(farmGrowth(farm(), town(110))?.ready).toBe(30);
    expect(farmGrowth(farm({ crop: 1, plots: 2 }), town(110))?.ready).toBe(40);
  });
  it('caps growth at one game day and reports it as fully grown', () => {
    const g = farmGrowth(farm(), town(500))!;
    expect(g.hours).toBe(24);
    expect(g.pct).toBe(1);
    expect(g.minutesToFull).toBe(0);
  });
  it('is limited by room in the store, and says when it is full', () => {
    const g = farmGrowth(farm({ inv: [0, 118, 0, 0], plots: 5 }), town(110))!;
    expect(g.ready).toBe(2);
    expect(farmGrowth(farm({ inv: [0, 120, 0, 0] }), town(110))!.storeFull).toBe(true);
  });
  it('right after a harvest nothing is ready and the full wait is shown', () => {
    const g = farmGrowth(farm(), town(100))!;
    expect(g.ready).toBe(0);
    expect(g.minutesToFull).toBe(24);
  });
  it('is null for joints and for missing data', () => {
    expect(farmGrowth(farm({ role: 'joint' }), town(110))).toBeNull();
    expect(farmGrowth(null, town(110))).toBeNull();
  });
});
