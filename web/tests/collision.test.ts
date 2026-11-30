import { describe, expect, it } from 'vitest';
import { blocked, cityPlan, farmBarn, farmFences, farmSilo, marketStalls, parkTrees } from '../src/city/layout';

describe('walking collision', () => {
  const plan = cityPlan([{ owner: 'g1farm', name: 'F', role: 'farm' }, { owner: 'g1joint', name: 'J', role: 'joint' }], 'g1farm');

  it('market stalls and the Town Farm depot are solid', () => {
    const market = plan.plots.find((p) => p.kind === 'market')!;
    for (const s of marketStalls(market)) expect(blocked(plan, s.x, s.z)).toBe(market);
    expect(blocked(plan, market.x + 7, market.z + 7)).toBe(market);
  });

  it('farm barns and park trees are solid', () => {
    const farm = plan.plots.find((p) => p.kind === 'farm')!;
    const b = farmBarn(farm);
    expect(blocked(plan, b.x, b.z)).toBe(farm);
    const si = farmSilo(farm);
    expect(blocked(plan, si.x, si.z)).toBe(farm);
    for (const f of farmFences(farm)) expect(blocked(plan, f.x, f.z)).toBe(farm);
    const park = plan.plots.find((p) => p.kind === 'park')!;
    for (const t of parkTrees(park)) expect(blocked(plan, t.x, t.z)).toBe(park);
  });

  it('the paths people use stay open: every door, the spawn and the aisles between stalls', () => {
    for (const p of plan.plots) {
      if (p.kind === 'park' || p.kind === 'lot') continue;
      expect(blocked(plan, p.door.x, p.door.z), `door of ${p.kind} ${p.id}`).toBeNull();
    }
    expect(blocked(plan, plan.spawn.x, plan.spawn.z)).toBeNull();
    const market = plan.plots.find((p) => p.kind === 'market')!;
    // Stall columns are 4 apart and the stalls 2.6 wide, so the aisle between them can be walked.
    expect(blocked(plan, market.x - 4, market.z - 5)).toBeNull();
  });

  it('open ground such as the edge of a field stays walkable', () => {
    const farm = plan.plots.find((p) => p.kind === 'farm')!;
    expect(blocked(plan, farm.x - farm.w / 2 + 1, farm.z)).toBeNull();
  });
});
