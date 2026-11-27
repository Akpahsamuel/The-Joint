import { describe, expect, it } from 'vitest';
import { blocked, cityPlan, districtOf, nearestDoor } from '../src/city/layout';

const biz = [
  { owner: 'g1a', name: 'Amber Arms', role: 'joint' },
  { owner: 'g1b', name: 'Copper Cup', role: 'joint' },
  { owner: 'g1c', name: 'River Plots', role: 'farm' },
  { owner: 'g1me', name: 'My Spot', role: 'joint' },
];

describe('city plan', () => {
  it('is deterministic', () => {
    expect(JSON.stringify(cityPlan(biz, 'g1me'))).toBe(JSON.stringify(cityPlan(biz, 'g1me')));
  });

  it('has a market square in the centre and named neighbourhoods', () => {
    const plan = cityPlan();
    expect(plan.plots.filter((p) => p.kind === 'market')).toHaveLength(1);
    expect(new Set(plan.districts.map((d) => d.name)).size).toBeGreaterThanOrEqual(6);
    expect(districtOf(3, 3)).toBe('Market Square');
    expect(plan.plots.some((p) => p.kind === 'hotel')).toBe(true);
    expect(plan.plots.some((p) => p.kind === 'house')).toBe(true);
  });

  it('places every real business once, joints in busy quarters and farms in the Farm Belt', () => {
    const plan = cityPlan(biz, 'g1me');
    for (const b of biz) {
      const plots = plan.plots.filter((p) => p.owner === b.owner);
      expect(plots).toHaveLength(1);
      expect(plots[0]!.name).toBe(b.name);
      if (b.role === 'farm') expect(plots[0]!.district).toBe('Farm Belt');
      else expect(['Old Town', 'Palm Row', 'Station Quarter']).toContain(plots[0]!.district);
    }
  });

  it('never invents businesses: without chain data there are no named plots', () => {
    expect(cityPlan().plots.some((p) => p.owner || p.name)).toBe(false);
  });

  it('spawns the player at their own door, which is walkable and next to their joint', () => {
    const plan = cityPlan(biz, 'g1me');
    const mine = plan.plots.find((p) => p.owner === 'g1me')!;
    expect(plan.spawn).toEqual(mine.door);
    expect(blocked(plan, plan.spawn.x, plan.spawn.z)).toBeNull();
    expect(nearestDoor(plan, plan.spawn.x, plan.spawn.z)?.owner).toBe('g1me');
  });

  it('blocks walking through a building but not across a farm field', () => {
    const plan = cityPlan(biz, 'g1me');
    const house = plan.plots.find((p) => p.kind === 'house' || p.kind === 'hotel')!;
    expect(blocked(plan, house.x, house.z)).not.toBeNull();
    const farm = plan.plots.find((p) => p.kind === 'farm')!;
    expect(blocked(plan, farm.x, farm.z)).toBeNull();
  });
});
