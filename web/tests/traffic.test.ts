import { describe, expect, it } from 'vitest';
import { cityPlan } from '../src/city/layout';
import { BOX, CAR_LEN, CAR_WIDTH, PERIOD, STOP, TownSim, WALK, axisOf, lightGroup, lightState, signalized, walkSignal, type Axis, type Car } from '../src/city/traffic';

const other = (a: Axis): Axis => (a === 'ew' ? 'ns' : 'ew');

describe('signals', () => {
  it('never shows green both ways, and people walk only across red traffic', () => {
    for (let t = 0; t < PERIOD * 2; t += 0.1) {
      for (const g of [0, 1]) {
        expect(lightState(t, g, 'ew') === 'green' && lightState(t, g, 'ns') === 'green').toBe(false);
        for (const road of ['ew', 'ns'] as Axis[]) {
          if (walkSignal(t, g, road)) {
            expect(lightState(t, g, road)).toBe('red');
            expect(lightState(t, g, other(road))).toBe('green');
          }
        }
      }
    }
  });
});

/** Oriented-rectangle overlap (separating axis test). */
function overlap(a: { x: number; z: number; hx: number; hz: number; l: number; w: number }, b: typeof a): boolean {
  const axes = [
    [a.hx, a.hz],
    [-a.hz, a.hx],
    [b.hx, b.hz],
    [-b.hz, b.hx],
  ];
  const corners = (r: typeof a) => {
    const out: [number, number][] = [];
    for (const sl of [-1, 1]) for (const sw of [-1, 1]) out.push([r.x + r.hx * (r.l / 2) * sl - r.hz * (r.w / 2) * sw, r.z + r.hz * (r.l / 2) * sl + r.hx * (r.w / 2) * sw]);
    return out;
  };
  const ca = corners(a);
  const cb = corners(b);
  for (const [ax, az] of axes) {
    const pa = ca.map(([x, z]) => x * ax! + z * az!);
    const pb = cb.map(([x, z]) => x * ax! + z * az!);
    if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
  }
  return true;
}

function run(hour: number, seconds: number, seed = 3) {
  const plan = cityPlan([]);
  const sim = new TownSim(plan, { cars: 20, peds: 60, seed });
  sim.hour = hour;
  const dt = 1 / 30;
  const g = sim.grid;
  const travelled = new Map<number, number>();
  const last = new Map<number, { x: number; z: number }>();
  const lineState = new Map<number, number>();
  let carHits = 0;
  let pedHits = 0;
  let redRuns = 0;
  let offPavement = 0;
  let stoppedAtRed = 0;
  let maxInside = 0;
  let sat = 0;
  let browsed = 0;
  const box = (c: Car, l = CAR_LEN - 0.4, w = CAR_WIDTH - 0.2) => ({ x: c.x, z: c.z, hx: c.hx, hz: c.hz, l, w });
  for (let step = 0; step < seconds / dt; step++) {
    sim.step(dt);
    for (const c of sim.cars) {
      const p = last.get(c.id);
      if (p) travelled.set(c.id, (travelled.get(c.id) ?? 0) + Math.hypot(c.x - p.x, c.z - p.z));
      last.set(c.id, { x: c.x, z: c.z });
      // Stop-line crossing on red: the front bumper passes the stop line of a signalised junction.
      if (!c.turning) {
        const bi = c.ai + [1, 0, -1, 0][c.d]!;
        const bj = c.aj + [0, 1, 0, -1][c.d]!;
        const front = c.s + CAR_LEN / 2;
        const line = c.len - (STOP - BOX);
        const before = lineState.get(c.id) ?? -1;
        if (signalized(g, bi, bj) && before >= 0 && before < line && front >= line && lightState(sim.t, lightGroup(bi, bj), axisOf(c.d)) === 'red') redRuns++;
        lineState.set(c.id, front);
        if (c.speed < 0.05 && signalized(g, bi, bj) && lightState(sim.t, lightGroup(bi, bj), axisOf(c.d)) === 'red') stoppedAtRed++;
      } else lineState.set(c.id, -1);
    }
    for (let i = 0; i < sim.cars.length; i++) {
      for (let j = i + 1; j < sim.cars.length; j++) if (overlap(box(sim.cars[i]!), box(sim.cars[j]!))) carHits++;
      for (const p of sim.peds) {
        if (!p.visible) continue;
        if (overlap(box(sim.cars[i]!, CAR_LEN - 0.4, CAR_WIDTH - 0.2), { x: p.x, z: p.z, hx: 1, hz: 0, l: 0.4, w: 0.4 })) pedHits++;
      }
    }
    let inside = 0;
    for (const p of sim.peds) {
      if (!p.visible) inside++;
      if (p.mode === 'sit') sat++;
      if (p.mode === 'browse') browsed++;
      if (!p.visible || p.mode === 'sit' || p.mode === 'browse') continue;
      // On a road (inside the carriageway) but not on a crossing next to a junction?
      const nearLine = (v: number) => g.lines.reduce((m, l) => Math.min(m, Math.abs(v - l)), Infinity);
      const onRoadX = nearLine(p.x) < BOX - 0.05;
      const onRoadZ = nearLine(p.z) < BOX - 0.05;
      if ((onRoadX && nearLine(p.z) > WALK + 0.6) || (onRoadZ && nearLine(p.x) > WALK + 0.6)) offPavement++;
    }
    maxInside = Math.max(maxInside, inside);
  }
  return { sim, travelled, carHits, pedHits, redRuns, offPavement, stoppedAtRed, maxInside, sat, browsed };
}

describe('town traffic', () => {
  const day = run(13, 180);

  it('cars never overlap each other or a person', () => {
    expect(day.carHits).toBe(0);
    expect(day.pedHits).toBe(0);
  });

  it('cars stop at red lights and never cross a stop line on red', () => {
    expect(day.stoppedAtRed).toBeGreaterThan(0);
    expect(day.redRuns).toBe(0);
  });

  it('traffic keeps moving (no gridlock)', () => {
    for (const c of day.sim.cars) expect(day.travelled.get(c.id) ?? 0).toBeGreaterThan(150);
  });

  it('people stay on pavements except on zebra crossings', () => {
    expect(day.offPavement).toBe(0);
  });

  it('people go about their day: into buildings, to the park and the market', () => {
    expect(day.maxInside).toBeGreaterThan(5);
    expect(day.sat + day.browsed).toBeGreaterThan(0);
  });

  it('the small hours are quiet: most people are indoors', () => {
    const night = run(2, 150);
    expect(night.maxInside).toBeGreaterThan(night.sim.peds.length * 0.5);
  });

  it.each([1, 9, 21, 40])('stays safe with seed %i (day and evening)', (seed) => {
    for (const hour of [10, 21]) {
      const r = run(hour, 90, seed);
      expect([r.carHits, r.pedHits, r.redRuns, r.offPavement]).toEqual([0, 0, 0, 0]);
    }
  });
});
