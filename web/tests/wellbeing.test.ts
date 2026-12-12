import { describe, expect, it } from 'vitest';
import { CLINIC_COST_CG, MEAL_COST_CG, wellPrompts, wellbeingOf } from '../src/stage/model';
import { businessPanel } from '../src/ui/panels';
import type { TavernJson } from '../src/chain/reads';

const farm = (over: Partial<TavernJson>): TavernJson => ({ owner: 'g1x', role: 'farm', name: 'f', goldCg: 24000, priceCg: 0, seats: 0, stock: 0, inv: [0, 6, 0, 0], crew: [], profitTodayCg: 0, food: 100, rest: 100, care: 100, ...over });

describe('wellbeing prompts', () => {
  it('says nothing when everything is fine', () => {
    expect(wellPrompts(wellbeingOf(farm({})))).toEqual([]);
  });
  it('names each low need and what it costs, in gold', () => {
    const p = wellPrompts(wellbeingOf(farm({ food: 20, rest: 10, care: 30 })));
    expect(p.map((q) => q.need)).toEqual(['food', 'rest', 'care']);
    expect(p[0]!.text).toContain((MEAL_COST_CG / 100).toFixed(2));
    expect(p[2]!.text).toContain((CLINIC_COST_CG / 100).toFixed(2));
    expect(p[1]!.text).toContain('sleep');
  });
  it('is quiet for an old record the realm has no numbers for', () => {
    expect(wellbeingOf(farm({ food: undefined }))).toBeNull();
    expect(wellPrompts(null)).toEqual([]);
  });
});

describe('wellbeing in the dashboard', () => {
  const snap = (t: TavernJson) => ({ tavern: t, town: undefined, busy: false }) as never;
  it('shows the bars and the real prices, and says it does not change scores', () => {
    const html = businessPanel('g1x', snap(farm({ food: 20 })), '', '');
    expect(html).toContain('data-action="buy-meal"');
    expect(html).toContain('data-action="see-doctor"');
    expect(html).toContain('3.00 gold');
    expect(html).toContain('never change your harvests, sales or season score');
    expect(html).toContain('class="need low"');
  });
});
