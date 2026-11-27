import { describe, expect, it } from 'vitest';
import { needBubble, sceneModel } from '../src/stage/model';
import type { TavernJson, TownJson } from '../src/chain/reads';

const town = (over: Partial<TownJson> = {}): TownJson => ({
  hour: 21,
  day: 2,
  secondsPerGameHour: 10,
  pubs: 4,
  farms: 2,
  event: { kind: 0, name: 'none', boostBps: 10000, taxBps: 0 },
  market: [
    { id: 0, name: 'ale', base: 600, price: 650, supply: 900 },
    { id: 1, name: 'grain', base: 200, price: 210, supply: 1400 },
  ],
  season: { number: 1, state: 'active', endsAt: 0, potUgnot: 0, pubPotUgnot: 0, farmPotUgnot: 0, frozen: false, pubPotBps: 6000 },
  potUgnot: 0,
  shop: { neon: 2_000_000, floor: 5_000_000, pack: 3_000_000 },
  ...over,
});

const joint = (over: Partial<TavernJson> = {}): TavernJson => ({
  owner: 'g1me',
  role: 'joint',
  name: 'Amber Arms',
  goldCg: 24000,
  priceCg: 600,
  seats: 5,
  stock: 18,
  inv: [],
  crew: [],
  profitTodayCg: 0,
  ...over,
});

describe('sceneModel maps real reads to the street', () => {
  it('lights the street at night and uses the joint name on the sign', () => {
    const m = sceneModel({ town: town(), tavern: joint(), crew: null, villagers: [] });
    expect(m.night).toBe(true);
    expect(m.sign).toBe('Amber Arms');
    expect(m.open).toBe(true);
    expect(m.prices.map((p) => p.price)).toEqual([650, 210]);
  });

  it('daytime is not night', () => {
    expect(sceneModel({ town: town({ hour: 13 }), tavern: joint(), crew: null, villagers: [] }).night).toBe(false);
  });

  it('seats customers from drinks sold today, capped by the seats', () => {
    const some = sceneModel({ town: town(), tavern: joint({ profitTodayCg: 600 * 6 }), crew: null, villagers: [] });
    expect(some.customers).toBe(2);
    const many = sceneModel({ town: town(), tavern: joint({ profitTodayCg: 600 * 300 }), crew: null, villagers: [] });
    expect(many.customers).toBe(5);
  });

  it('a dormant joint goes dark and empty', () => {
    const m = sceneModel({ town: town(), tavern: joint({ dormant: true, profitTodayCg: 600 * 30 }), crew: null, villagers: [] });
    expect(m.open).toBe(false);
    expect(m.customers).toBe(0);
  });

  it('shows the event banner only on event days', () => {
    expect(sceneModel({ town: town(), crew: null, villagers: [] }).event).toBeNull();
    const ev = sceneModel({ town: town({ event: { kind: 2, name: 'festival', boostBps: 13000, taxBps: 0 } }), crew: null, villagers: [] });
    expect(ev.event).toBe('festival');
  });

  it('fills the tip jar from the season pot and leaves it empty at zero', () => {
    expect(sceneModel({ town: town(), crew: null, villagers: [] }).potFill).toBe(0);
    const full = sceneModel({
      town: town({ season: { number: 1, state: 'active', endsAt: 0, potUgnot: 50_000_000, pubPotUgnot: 0, farmPotUgnot: 0, frozen: false, pubPotBps: 6000 } }),
      crew: null,
      villagers: [],
    });
    expect(full.potFill).toBeGreaterThan(0.4);
    expect(full.potFill).toBeLessThanOrEqual(1);
  });

  it('street life grows with the town and is empty without data', () => {
    expect(sceneModel({ town: town({ pubs: 0, farms: 0 }), crew: null, villagers: [] }).walkers).toBe(1);
    expect(sceneModel({ town: town({ pubs: 40, farms: 40 }), crew: null, villagers: [] }).walkers).toBe(5);
    expect(sceneModel({ town: null, crew: null, villagers: [] }).walkers).toBe(0);
  });

  it('marks missing town data instead of inventing numbers', () => {
    const m = sceneModel({ town: null, crew: null, villagers: [] });
    expect(m.noData).toBe(true);
    expect(m.prices).toEqual([]);
    expect(m.customers).toBe(0);
  });

  it('turns the lowest low need into a bubble', () => {
    expect(needBubble({ id: '1', owner: 'g1', needs: { thirst: 100, fun: 800, energy: 900 } })).toBe('thirsty');
    expect(needBubble({ id: '1', owner: 'g1', needs: { thirst: 900, fun: 800, energy: 700 } })).toBeNull();
    const m = sceneModel({
      town: town(),
      tavern: joint(),
      crew: { owner: 'g1me', crew: ['7', '', ''] },
      villagers: [{ id: '7', owner: 'g1me', moodName: 'tired', needs: { thirst: 700, fun: 600, energy: 200 } }],
    });
    expect(m.crew).toEqual([{ id: '7', mood: 'tired', bubble: 'tired' }]);
  });
});
