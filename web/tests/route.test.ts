import { describe, expect, it } from 'vitest';
import { blocked, blocksSegment, cityPlan, parkTrees } from '../src/city/layout';
import { walkRoute, walkTarget, type Point } from '../src/city/route';

const plan = cityPlan(
  [
    { owner: 'g1farm', name: 'F', role: 'farm' },
    { owner: 'g1joint', name: 'J', role: 'joint' },
  ],
  'g1farm',
);

/** Step along the route the way the player does, and refuse any point a building occupies. */
function assertClear(from: Point, path: Point[]): Point {
  let x = from.x;
  let z = from.z;
  for (const wp of path) {
    expect(blocksSegment(plan, x, z, wp.x, wp.z), `${x},${z} -> ${wp.x},${wp.z}`).toBe(false);
    const dist = Math.hypot(wp.x - x, wp.z - z);
    const steps = Math.max(1, Math.ceil(dist / 0.35));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const sx = x + (wp.x - x) * t;
      const sz = z + (wp.z - z) * t;
      expect(blocked(plan, sx, sz), `${sx},${sz}`).toBeNull();
    }
    x = wp.x;
    z = wp.z;
  }
  return { x, z };
}

describe('click to walk', () => {
  it('treats a point and a zero-length step the same', () => {
    for (let x = -plan.size / 2 + 1; x < plan.size / 2; x += 4) {
      for (let z = -plan.size / 2 + 1; z < plan.size / 2; z += 4) {
        expect(blocksSegment(plan, x, z, x, z)).toBe(!!blocked(plan, x, z));
      }
    }
  });

  it('keeps a clear road as one straight step', () => {
    const road = plan.roads.find((r) => r.z1 === r.z2 && r.x2 - r.x1 > 40)!;
    const a = { x: road.x1 + 8, z: road.z1 };
    const b = { x: road.x2 - 8, z: road.z1 };
    expect(blocked(plan, a.x, a.z)).toBeNull();
    expect(blocked(plan, b.x, b.z)).toBeNull();
    const path = walkRoute(plan, a, b);
    expect(path).toEqual([b]);
    assertClear(a, path);
  });

  it('goes around a building instead of through it, and turns off the straight line', () => {
    const joint = plan.plots.find((p) => p.kind === 'joint')!;
    const front = { ...joint.door };
    const back = { x: joint.x * 2 - front.x, z: joint.z * 2 - front.z };
    expect(blocked(plan, front.x, front.z)).toBeNull();
    expect(blocked(plan, back.x, back.z)).toBeNull();
    expect(blocksSegment(plan, front.x, front.z, back.x, back.z)).toBe(true);

    const path = walkRoute(plan, front, back);
    expect(path.length).toBeGreaterThan(1);
    const end = assertClear(front, path);
    expect(end.x).toBeCloseTo(back.x, 0);
    expect(end.z).toBeCloseTo(back.z, 0);

    const ax = back.x - front.x;
    const az = back.z - front.z;
    const len = Math.hypot(ax, az);
    let offset = 0;
    for (const p of path) {
      offset = Math.max(offset, Math.abs((p.x - front.x) * az - (p.z - front.z) * ax) / len);
    }
    expect(offset).toBeGreaterThan(2);
  });

  it('walks to the door when the click lands on a building', () => {
    const joint = plan.plots.find((p) => p.kind === 'joint')!;
    const goal = walkTarget(plan, joint.x, joint.z);
    expect(goal).toEqual({ x: joint.door.x, z: joint.door.z });
    const start = { x: joint.x * 2 - joint.door.x, z: joint.z * 2 - joint.door.z };
    const path = walkRoute(plan, start, { x: joint.x, z: joint.z });
    const end = assertClear(start, path);
    expect(end).toEqual(goal);
  });

  it('stops beside a tree instead of inside it', () => {
    const park = plan.plots.find((p) => p.kind === 'park')!;
    const tree = parkTrees(park)[0]!;
    expect(blocked(plan, tree.x, tree.z)).toBe(park);
    const goal = walkTarget(plan, tree.x, tree.z);
    expect(goal).not.toBeNull();
    expect(blocked(plan, goal!.x, goal!.z)).toBeNull();
    expect(Math.hypot(goal!.x - tree.x, goal!.z - tree.z)).toBeLessThan(3);
    const path = walkRoute(plan, park.door, { x: tree.x, z: tree.z });
    const end = assertClear(park.door, path);
    expect(Math.hypot(end.x - goal!.x, end.z - goal!.z)).toBeLessThan(0.6);
  });
});
