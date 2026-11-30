import { describe, expect, it } from 'vitest';
import { cityPlan } from '../src/city/layout';
import { sellPick } from '../src/stage/model';
import type { TavernJson } from '../src/chain/reads';

const farm = (over: Partial<TavernJson>): TavernJson => ({ owner: 'g1x', role: 'farm', name: 'f', goldCg: 0, priceCg: 0, seats: 0, stock: 0, inv: [0, 0, 0, 0], crew: [], profitTodayCg: 0, ...over });

describe('a home for every player', () => {
  it('is one house in a residential quarter and does not move when businesses load', () => {
    const before = cityPlan([], 'g1player');
    const after = cityPlan([{ owner: 'g1player', name: 'P', role: 'joint' }, { owner: 'g1other', name: 'O', role: 'farm' }], 'g1player');
    const homes = before.plots.filter((p) => p.home);
    expect(homes).toHaveLength(1);
    expect(['Kola Hill', 'Lagoon Side']).toContain(homes[0]!.district);
    expect(homes[0]!.kind).toBe('house');
    expect(after.plots.find((p) => p.home)?.id).toBe(homes[0]!.id);
  });

  it('is not given out when nobody is signed in', () => {
    expect(cityPlan([]).plots.some((p) => p.home)).toBe(false);
  });
});

describe('what the Town Farm stand sells', () => {
  it('sells the crop being grown first, at most the 60 a farm may sell per game day', () => {
    expect(sellPick(farm({ crop: 0, inv: [0, 120, 30, 0] }))).toEqual({ good: 1, qty: 60, name: 'grain' });
    expect(sellPick(farm({ crop: 1, inv: [0, 120, 30, 0] }))).toEqual({ good: 2, qty: 30, name: 'hops' });
  });
  it('falls back to the other crop, and to nothing when the store is empty', () => {
    expect(sellPick(farm({ crop: 0, inv: [0, 0, 12, 0] }))).toEqual({ good: 2, qty: 12, name: 'hops' });
    expect(sellPick(farm({}))).toBeNull();
    expect(sellPick(null)).toBeNull();
  });
});

describe('the Town Farm price is shown before you sell', () => {
  it('is 70% of the market price per unit, never below 1', async () => {
    const { townFarmUnitCg } = await import('../src/stage/model');
    const town = { market: [{ id: 1, name: 'grain', base: 300, price: 320, supply: 10 }, { id: 2, name: 'hops', base: 1, price: 1, supply: 5 }] } as never;
    expect(townFarmUnitCg(town, 'grain')).toBe(224);
    expect(townFarmUnitCg(town, 'hops')).toBe(1);
    expect(townFarmUnitCg(null, 'grain')).toBeNull();
  });
});
