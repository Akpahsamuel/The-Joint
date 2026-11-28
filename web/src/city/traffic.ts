/**
 * Street life for the city: cars that keep to their lane, turn at junctions, stop at red lights and
 * stop for anything in front of them; and townspeople who walk the pavements, cross only at zebra
 * crossings when their signal allows, and go about their day (home, shops, the market, the park,
 * a joint in the evening).
 *
 * Pure logic with no rendering, so it can be tested headlessly. Set dressing only: none of this is
 * game data.
 */
import type { CityPlan, Plot } from './layout';

export type Vec = { x: number; z: number };
export type Axis = 'ew' | 'ns';
export type Light = 'green' | 'amber' | 'red';

/** Lane centre offset from the road centre line (right-hand traffic). */
export const LANE = 1.6;
/** Half the road width: the junction box is |dx| and |dz| < BOX around the node. */
export const BOX = 3.5;
/** Pedestrian walking line, measured from the road centre line. */
export const WALK = 4.0;
/** Car stop line, measured from the junction centre (just before the zebra crossing). */
export const STOP = 5.4;
export const CAR_LEN = 3.8;
export const CAR_WIDTH = 1.7;
/** Signal cycle in seconds: east-west green 0-7, amber 7-9, north-south green 9-16, amber 16-18. */
export const PERIOD = 18;

const DX = [1, 0, -1, 0];
const DZ = [0, 1, 0, -1];
export const axisOf = (d: number): Axis => (d % 2 === 0 ? 'ew' : 'ns');
const rightOf = (d: number): Vec => ({ x: -DZ[d]!, z: DX[d]! });
/** 0 straight, 1 right, 3 left, 2 U-turn. */
export const turnOf = (from: number, to: number): number => (to - from + 4) % 4;

export function lightGroup(i: number, j: number): number {
  return (i + j) % 2;
}
function phase(t: number, group: number): number {
  return (((t + (group * PERIOD) / 2) % PERIOD) + PERIOD) % PERIOD;
}
/** Seconds of amber left for `axis` (0 when not amber). */
export function amberLeft(t: number, group: number, axis: Axis): number {
  const p = phase(t, group);
  if (axis === 'ew') return p >= 7 && p < 9 ? 9 - p : 0;
  return p >= 16 ? PERIOD - p : 0;
}
export function lightState(t: number, group: number, axis: Axis): Light {
  const p = phase(t, group);
  if (axis === 'ew') return p < 7 ? 'green' : p < 9 ? 'amber' : 'red';
  return p >= 9 && p < 16 ? 'green' : p >= 16 ? 'amber' : 'red';
}
/**
 * May a pedestrian start crossing a road that carries `roadAxis` traffic? Only while that traffic
 * is red and the other way has at least 3 seconds of green left.
 */
export function walkSignal(t: number, group: number, roadAxis: Axis): boolean {
  const p = phase(t, group);
  return roadAxis === 'ns' ? p < 4 : p >= 9 && p < 13;
}

export type Grid = { lines: number[]; n: number; pitch: number };
export function gridOf(plan: CityPlan): Grid {
  const half = plan.size / 2;
  const pitch = plan.block + plan.road;
  const lines = Array.from({ length: plan.blocks + 1 }, (_, i) => -half + plan.road / 2 + i * pitch);
  return { lines, n: lines.length, pitch };
}
const inGrid = (g: Grid, i: number, j: number) => i >= 0 && j >= 0 && i < g.n && j < g.n;
/** Four-way junctions get signals; T-junctions and corners on the edge of town do not. */
export function signalized(g: Grid, i: number, j: number): boolean {
  return i > 0 && j > 0 && i < g.n - 1 && j < g.n - 1;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ cars

export type Car = {
  id: number;
  x: number;
  z: number;
  /** Unit heading. */
  hx: number;
  hz: number;
  speed: number;
  max: number;
  braking: boolean;
  /** Straight piece runs from node (ai, aj) along direction d; `next` is the direction taken at the far node. */
  ai: number;
  aj: number;
  d: number;
  next: number;
  turning: boolean;
  s: number;
  len: number;
  p0: Vec;
  p1: Vec;
  p2: Vec;
  permit: boolean;
  stuck: number;
  rand: () => number;
};

// ------------------------------------------------------------------ pedestrians

export type Waypoint = Vec & { cross?: { i: number; j: number; axis: Axis } };
export type PedMode = 'walk' | 'wait' | 'inside' | 'sit' | 'browse';
type Activity = { kind: 'enter' | 'sit' | 'browse'; time: number; face: Vec; back: Waypoint[]; edge: [number, number]; returning?: boolean };

export type Ped = {
  id: number;
  x: number;
  z: number;
  hx: number;
  hz: number;
  speed: number;
  mode: PedMode;
  visible: boolean;
  timer: number;
  route: Waypoint[];
  crossing: boolean;
  activity: Activity | null;
  /** The pavement edge (two corner ids) the person is on when they set out. */
  edge: [number, number];
  rand: () => number;
};

export type Bench = Vec & { face: Vec };
type Door = Vec & { a: number; b: number; face: Vec };
type Edge = { to: number; len: number; cross?: { i: number; j: number; axis: Axis } };

export class TownSim {
  readonly grid: Grid;
  readonly cars: Car[] = [];
  readonly peds: Ped[] = [];
  readonly benches: Bench[] = [];
  /** Seconds of simulated time (drives the signals). */
  t = 0;
  /** In-game hour (0-23): changes what people do. */
  hour = 12;
  private occupied = new Map<string, Set<Car>>();
  private adj: Edge[][] = [];
  private corners: Vec[] = [];
  private byKind = new Map<string, Plot[]>();
  private straightLen: number;
  private rand: () => number;

  constructor(
    readonly plan: CityPlan,
    opts: { cars?: number; peds?: number; seed?: number } = {},
  ) {
    this.grid = gridOf(plan);
    this.straightLen = this.grid.pitch - 2 * BOX;
    this.rand = rng(opts.seed ?? 7);
    this.buildPavements();
    for (const p of plan.plots) {
      const list = this.byKind.get(p.kind) ?? [];
      list.push(p);
      this.byKind.set(p.kind, list);
    }
    for (const p of this.byKind.get('park') ?? []) {
      for (const s of [-1, 1]) this.benches.push({ x: p.x + s * 2.4, z: p.z, face: { x: 0, z: p.door.z > p.z ? 1 : -1 } });
    }
    this.spawnCars(opts.cars ?? 18);
    this.spawnPeds(opts.peds ?? 44);
  }

  // -------------------------------------------------------------- pavements and crossings
  cornerId(i: number, j: number, c: number): number {
    return (i * this.grid.n + j) * 4 + c;
  }
  cornerPos(id: number): Vec {
    return this.corners[id]!;
  }

  private buildPavements(): void {
    const g = this.grid;
    const total = g.n * g.n * 4;
    this.adj = Array.from({ length: total }, () => []);
    for (let i = 0; i < g.n; i++) {
      for (let j = 0; j < g.n; j++) {
        for (let c = 0; c < 4; c++) {
          this.corners[this.cornerId(i, j, c)] = { x: g.lines[i]! + (c & 1 ? WALK : -WALK), z: g.lines[j]! + (c & 2 ? WALK : -WALK) };
        }
      }
    }
    const link = (a: number, b: number, cross?: Edge['cross']) => {
      const len = Math.hypot(this.corners[a]!.x - this.corners[b]!.x, this.corners[a]!.z - this.corners[b]!.z);
      this.adj[a]!.push({ to: b, len, cross });
      this.adj[b]!.push({ to: a, len, cross });
    };
    for (let i = 0; i < g.n; i++) {
      for (let j = 0; j < g.n; j++) {
        const id = (c: number) => this.cornerId(i, j, c);
        if (i + 1 < g.n) {
          link(id(1), this.cornerId(i + 1, j, 0));
          link(id(3), this.cornerId(i + 1, j, 2));
        }
        if (j + 1 < g.n) {
          link(id(2), this.cornerId(i, j + 1, 0));
          link(id(3), this.cornerId(i, j + 1, 1));
        }
        // Zebra crossings over each arm of the junction that has a road.
        link(id(0), id(1), j > 0 ? { i, j, axis: 'ns' } : undefined);
        link(id(2), id(3), j < g.n - 1 ? { i, j, axis: 'ns' } : undefined);
        link(id(0), id(2), i > 0 ? { i, j, axis: 'ew' } : undefined);
        link(id(1), id(3), i < g.n - 1 ? { i, j, axis: 'ew' } : undefined);
      }
    }
  }

  /** Where a person stands to go into a plot: on the pavement in front of it. */
  doorOf(p: Plot): Door {
    const g = this.grid;
    const bx = Math.max(0, Math.min(g.n - 2, Math.floor((p.x - g.lines[0]!) / g.pitch)));
    const bz = Math.max(0, Math.min(g.n - 2, Math.floor((p.z - g.lines[0]!) / g.pitch)));
    const north = p.door.z < p.z;
    const x = Math.max(g.lines[bx]! + WALK + 0.5, Math.min(g.lines[bx + 1]! - WALK - 0.5, p.x));
    if (north) return { x, z: g.lines[bz]! + WALK, a: this.cornerId(bx, bz, 3), b: this.cornerId(bx + 1, bz, 2), face: { x: 0, z: 1 } };
    return { x, z: g.lines[bz + 1]! - WALK, a: this.cornerId(bx, bz + 1, 1), b: this.cornerId(bx + 1, bz + 1, 0), face: { x: 0, z: -1 } };
  }

  /** Shortest walk over pavements and crossings from a point on edge `from` to a door. */
  route(from: Vec, edge: [number, number], to: Door): Waypoint[] {
    const same = (edge[0] === to.a && edge[1] === to.b) || (edge[0] === to.b && edge[1] === to.a);
    if (same) return [{ x: to.x, z: to.z }];
    const n = this.adj.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const via: (Edge | null)[] = new Array(n).fill(null);
    const done = new Uint8Array(n);
    for (const c of edge) dist[c] = Math.hypot(from.x - this.corners[c]!.x, from.z - this.corners[c]!.z);
    for (;;) {
      let u = -1;
      let best = Infinity;
      for (let k = 0; k < n; k++) if (!done[k] && dist[k]! < best) ((best = dist[k]!), (u = k));
      if (u < 0) break;
      done[u] = 1;
      if (u === to.a || u === to.b) {
        if (done[to.a] && done[to.b]) break;
      }
      for (const e of this.adj[u]!) {
        // Crossings cost a little extra so people do not zig-zag across roads.
        const w = dist[u]! + e.len + (e.cross ? 6 : 0);
        if (w < dist[e.to]!) {
          dist[e.to] = w;
          prev[e.to] = u;
          via[e.to] = e;
        }
      }
    }
    const endA = dist[to.a]! + Math.hypot(to.x - this.corners[to.a]!.x, to.z - this.corners[to.a]!.z);
    const endB = dist[to.b]! + Math.hypot(to.x - this.corners[to.b]!.x, to.z - this.corners[to.b]!.z);
    let c = endA <= endB ? to.a : to.b;
    const path: Waypoint[] = [{ x: to.x, z: to.z }];
    while (c >= 0) {
      const e = via[c];
      path.unshift({ ...this.corners[c]!, ...(e?.cross ? { cross: e.cross } : {}) });
      c = prev[c]!;
    }
    return path;
  }

  // -------------------------------------------------------------- spawning
  private spawnCars(count: number): void {
    const g = this.grid;
    const used = new Set<string>();
    let id = 0;
    for (let tries = 0; this.cars.length < count && tries < count * 20; tries++) {
      const i = Math.floor(this.rand() * g.n);
      const j = Math.floor(this.rand() * g.n);
      const d = Math.floor(this.rand() * 4);
      if (!inGrid(g, i + DX[d]!, j + DZ[d]!)) continue;
      const key = `${i},${j},${d}`;
      if (used.has(key)) continue;
      used.add(key);
      const rand = rng(1000 + id * 7919);
      const car: Car = {
        id: id++,
        x: 0,
        z: 0,
        hx: DX[d]!,
        hz: DZ[d]!,
        speed: 0,
        max: 6.5 + rand() * 2.5,
        braking: false,
        ai: i,
        aj: j,
        d,
        next: d,
        turning: false,
        s: 1 + rand() * (this.straightLen - 10),
        len: this.straightLen,
        p0: { x: 0, z: 0 },
        p1: { x: 0, z: 0 },
        p2: { x: 0, z: 0 },
        permit: false,
        stuck: 0,
        rand,
      };
      car.next = this.chooseNext(car.ai + DX[d]!, car.aj + DZ[d]!, d, rand);
      this.placeCar(car);
      this.cars.push(car);
    }
  }

  private chooseNext(i: number, j: number, d: number, rand: () => number): number {
    const opts: number[] = [];
    for (let k = 0; k < 4; k++) {
      if (k === (d + 2) % 4) continue;
      if (!inGrid(this.grid, i + DX[k]!, j + DZ[k]!)) continue;
      opts.push(k, ...(k === d ? [k, k] : []));
    }
    if (!opts.length) return (d + 2) % 4;
    return opts[Math.floor(rand() * opts.length) % opts.length]!;
  }

  private spawnPeds(count: number): void {
    const homes = [...(this.byKind.get('house') ?? []), ...(this.byKind.get('shop') ?? []), ...(this.byKind.get('hotel') ?? [])];
    if (!homes.length) return;
    for (let id = 0; id < count; id++) {
      const rand = rng(5000 + id * 104729);
      const start = this.doorOf(homes[Math.floor(rand() * homes.length) % homes.length]!);
      const ped: Ped = {
        id,
        x: start.x,
        z: start.z,
        hx: 0,
        hz: 1,
        speed: 1.25 + rand() * 0.45,
        mode: 'inside',
        visible: false,
        timer: rand() * 4,
        route: [],
        crossing: false,
        activity: null,
        edge: [start.a, start.b],
        rand,
      };
      // Half the town is already out walking when the scene opens.
      if (id % 2 === 0) this.planTrip(ped);
      this.peds.push(ped);
    }
  }

  // -------------------------------------------------------------- daily life
  private pickPlace(ped: Ped): { plot: Plot; kind: Activity['kind']; time: number } | null {
    const h = this.hour;
    const late = h < 5;
    const night = h >= 19 || h < 6;
    const r = ped.rand;
    const table: [string, number][] = late
      ? [['house', 0.82], ['joint', 0.13], ['hotel', 0.05]]
      : night
        ? [['joint', 0.4], ['house', 0.2], ['hotel', 0.1], ['market', 0.1], ['park', 0.1], ['shop', 0.1]]
        : [['market', 0.3], ['shop', 0.25], ['park', 0.15], ['house', 0.15], ['joint', 0.1], ['farm', 0.05]];
    let roll = r();
    for (const [kind, w] of table) {
      roll -= w;
      if (roll > 0) continue;
      let list = this.byKind.get(kind) ?? [];
      if (!list.length) list = this.byKind.get('shop') ?? [];
      if (!list.length) return null;
      // Errands are mostly local: the nearest of a few candidates.
      let plot = list[Math.floor(r() * list.length) % list.length]!;
      for (let k = 0; k < 3; k++) {
        const alt = list[Math.floor(r() * list.length) % list.length]!;
        if (Math.hypot(alt.x - ped.x, alt.z - ped.z) < Math.hypot(plot.x - ped.x, plot.z - ped.z)) plot = alt;
      }
      const span = (a: number, b: number) => a + r() * (b - a);
      if (plot.kind === 'park') return { plot, kind: 'sit', time: span(10, 24) };
      if (plot.kind === 'market' || plot.kind === 'farm') return { plot, kind: 'browse', time: span(6, 14) };
      const time = plot.kind === 'house' ? (late ? span(60, 140) : span(12, 35)) : plot.kind === 'joint' ? span(20, 45) : span(6, 16);
      return { plot, kind: 'enter', time };
    }
    return null;
  }

  private planTrip(ped: Ped): void {
    const place = this.pickPlace(ped);
    if (!place) {
      ped.mode = 'inside';
      ped.timer = 5;
      return;
    }
    const door = this.doorOf(place.plot);
    const route = this.route({ x: ped.x, z: ped.z }, ped.edge, door);
    const back: Waypoint[] = [];
    if (place.kind === 'sit') {
      const free = this.benches.filter((b) => Math.abs(b.x - place.plot.x) < 6 && Math.abs(b.z - place.plot.z) < 6);
      const bench = free[Math.floor(ped.rand() * free.length) % Math.max(1, free.length)];
      if (bench) {
        route.push({ x: bench.x, z: bench.z + bench.face.z * 0.6 });
        back.push({ x: door.x, z: door.z });
      }
    } else if (place.kind === 'browse') {
      const p = place.plot;
      const spot = p.kind === 'market'
        ? { x: p.x - 6 + Math.floor(ped.rand() * 4) * 4, z: p.z - 5 + Math.floor(ped.rand() * 3) * 5 + 1.3 }
        : { x: door.x, z: door.z + door.face.z * 1.2 };
      route.push(spot);
      back.push({ x: door.x, z: door.z });
    }
    ped.route = route;
    ped.activity = {
      kind: place.kind,
      time: place.time,
      face: place.kind === 'enter' ? door.face : place.kind === 'sit' ? { x: 0, z: -door.face.z } : { x: 0, z: -1 },
      back,
      edge: [door.a, door.b],
    };
    ped.mode = 'walk';
    ped.visible = true;
  }

  // -------------------------------------------------------------- stepping
  step(dt: number, player?: Vec | null): void {
    if (dt <= 0) return;
    this.t += dt;
    for (const c of this.cars) this.stepCar(c, dt, player ?? null);
    for (const p of this.peds) this.stepPed(p, dt);
  }

  private stepPed(p: Ped, dt: number): void {
    if (p.mode === 'inside' || p.mode === 'sit' || p.mode === 'browse') {
      p.timer -= dt;
      if (p.timer > 0) return;
      const a = p.activity;
      p.visible = true;
      if (a && a.back.length) {
        p.route = a.back;
        a.back = [];
        a.returning = true;
        p.mode = 'walk';
        return;
      }
      if (a) p.edge = a.edge;
      p.activity = null;
      this.planTrip(p);
      return;
    }
    const wp = p.route[0];
    if (!wp) {
      const a = p.activity;
      if (!a || a.returning) {
        if (a) p.edge = a.edge;
        p.activity = null;
        this.planTrip(p);
        return;
      }
      p.hx = a.face.x;
      p.hz = a.face.z;
      p.timer = a.time;
      if (a.kind === 'enter') {
        p.mode = 'inside';
        p.visible = false;
      } else {
        p.mode = a.kind;
        if (a.kind === 'sit') {
          // Sit on the bench itself, facing away from it.
          p.z -= a.face.z * 0.6;
        }
      }
      return;
    }
    if (wp.cross && !p.crossing) {
      const { i, j, axis } = wp.cross;
      const ok = signalized(this.grid, i, j) ? walkSignal(this.t, lightGroup(i, j), axis) : !this.carNear(wp, p, 11);
      if (!ok) {
        p.mode = 'wait';
        const dx = wp.x - p.x;
        const dz = wp.z - p.z;
        const L = Math.hypot(dx, dz) || 1;
        p.hx = dx / L;
        p.hz = dz / L;
        return;
      }
      p.crossing = true;
    }
    p.mode = 'walk';
    const dx = wp.x - p.x;
    const dz = wp.z - p.z;
    const L = Math.hypot(dx, dz);
    const stepLen = p.speed * dt;
    if (L <= stepLen) {
      p.x = wp.x;
      p.z = wp.z;
      p.route.shift();
      p.crossing = false;
      return;
    }
    p.hx = dx / L;
    p.hz = dz / L;
    p.x += p.hx * stepLen;
    p.z += p.hz * stepLen;
  }

  /** Is a car close to the crossing that runs from the person to `to` (unsignalised junctions)? */
  private carNear(to: Vec, p: Ped, radius: number): boolean {
    const mx = (to.x + p.x) / 2;
    const mz = (to.z + p.z) / 2;
    return this.cars.some((c) => Math.hypot(c.x - mx, c.z - mz) < radius);
  }

  private node(i: number, j: number): Vec {
    return { x: this.grid.lines[i]!, z: this.grid.lines[j]! };
  }

  private placeCar(c: Car): void {
    if (!c.turning) {
      const a = this.node(c.ai, c.aj);
      const r = rightOf(c.d);
      c.hx = DX[c.d]!;
      c.hz = DZ[c.d]!;
      c.x = a.x + c.hx * (BOX + c.s) + r.x * LANE;
      c.z = a.z + c.hz * (BOX + c.s) + r.z * LANE;
      return;
    }
    const u = Math.min(1, c.s / c.len);
    const { p0, p1, p2 } = c;
    const k = 1 - u;
    c.x = k * k * p0.x + 2 * k * u * p1.x + u * u * p2.x;
    c.z = k * k * p0.z + 2 * k * u * p1.z + u * u * p2.z;
    const tx = 2 * k * (p1.x - p0.x) + 2 * u * (p2.x - p1.x);
    const tz = 2 * k * (p1.z - p0.z) + 2 * u * (p2.z - p1.z);
    const L = Math.hypot(tx, tz) || 1;
    c.hx = tx / L;
    c.hz = tz / L;
  }

  private exitPoint(bi: number, bj: number, d2: number): Vec {
    const b = this.node(bi, bj);
    const r = rightOf(d2);
    return { x: b.x + DX[d2]! * BOX + r.x * LANE, z: b.z + DZ[d2]! * BOX + r.z * LANE };
  }

  /** Free distance ahead of the car's front bumper (cars, people, the player). */
  private gapAhead(c: Car, player: Vec | null): number {
    let gap = 30;
    const rx = -c.hz;
    const rz = c.hx;
    const front = CAR_LEN / 2;
    const look = (x: number, z: number, halfWidth: number, depth: number) => {
      const dx = x - c.x;
      const dz = z - c.z;
      const along = dx * c.hx + dz * c.hz;
      if (along <= 0 || along > 24) return;
      if (Math.abs(dx * rx + dz * rz) > halfWidth) return;
      gap = Math.min(gap, along - front - depth);
    };
    const ignoreCars = c.stuck > 8;
    if (!ignoreCars) for (const o of this.cars) if (o !== c) look(o.x, o.z, 1.55, CAR_LEN / 2);
    for (const p of this.peds) if (p.visible) look(p.x, p.z, 1.35, 0.5);
    if (player) look(player.x, player.z, 1.35, 0.5);
    return gap;
  }

  private canEnter(c: Car, lineGap: number): boolean {
    const bi = c.ai + DX[c.d]!;
    const bj = c.aj + DZ[c.d]!;
    if (signalized(this.grid, bi, bj)) {
      const st = lightState(this.t, lightGroup(bi, bj), axisOf(c.d));
      if (st === 'red') return false;
      // On amber, go only if the car is too close to stop and will clear the line before red.
      if (st === 'amber' && (lineGap > 2.5 || lineGap / Math.max(c.speed, 0.1) > amberLeft(this.t, lightGroup(bi, bj), axisOf(c.d)) - 0.1)) return false;
    }
    // Yield to people: not while the crossing on the exit road shows "walk" or has anyone on it.
    if (signalized(this.grid, bi, bj) && walkSignal(this.t, lightGroup(bi, bj), axisOf(c.next))) return false;
    if (this.crossingBusy(bi, bj, c.next)) return false;
    const mine = turnOf(c.d, c.next);
    for (const o of this.occupied.get(`${bi},${bj}`) ?? []) {
      if (o.d === c.d) continue;
      const opposite = o.d === (c.d + 2) % 4;
      if (opposite && turnOf(o.d, o.next) !== 3 && mine !== 3) continue;
      return false;
    }
    // Do not block the box: the exit lane must have room.
    const exit = this.exitPoint(bi, bj, c.next);
    for (const o of this.cars) {
      if (o === c || o.hx * DX[c.next]! + o.hz * DZ[c.next]! < 0.7) continue;
      if (Math.hypot(o.x - exit.x, o.z - exit.z) < CAR_LEN + 1.2) return false;
    }
    return true;
  }

  /** Is anyone on the zebra crossing of the arm leaving node (i, j) in direction d? */
  private crossingBusy(i: number, j: number, d: number): boolean {
    const b = this.node(i, j);
    for (const p of this.peds) {
      if (!p.visible) continue;
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      const along = dx * DX[d]! + dz * DZ[d]!;
      const lat = Math.abs(-dx * DZ[d]! + dz * DX[d]!);
      if (along > BOX - 1 && along < WALK + 1.4 && lat < WALK + 0.4) return true;
    }
    return false;
  }

  private stepCar(c: Car, dt: number, player: Vec | null): void {
    let gap = this.gapAhead(c, player);
    if (!c.turning) {
      const lineGap = c.len - (STOP - BOX) - (c.s + CAR_LEN / 2);
      if (!c.permit && lineGap < 12) {
        if (this.canEnter(c, lineGap)) {
          c.permit = true;
          const key = `${c.ai + DX[c.d]!},${c.aj + DZ[c.d]!}`;
          const set = this.occupied.get(key) ?? new Set<Car>();
          set.add(c);
          this.occupied.set(key, set);
        }
      }
      if (!c.permit) gap = Math.min(gap, lineGap);
    }
    const want = gap <= 0.5 ? 0 : Math.min(c.max, Math.sqrt(2 * 6 * (gap - 0.5)));
    c.speed = want < c.speed ? want : Math.min(want, c.speed + 3.5 * dt);
    c.braking = want < c.max * 0.7;
    c.stuck = c.speed < 0.05 && c.permit ? c.stuck + dt : 0;
    c.s += c.speed * dt;

    if (!c.turning && c.s >= c.len) {
      // Into the junction.
      const bi = c.ai + DX[c.d]!;
      const bj = c.aj + DZ[c.d]!;
      const b = this.node(bi, bj);
      const r1 = rightOf(c.d);
      const r2 = rightOf(c.next);
      c.p0 = { x: b.x - DX[c.d]! * BOX + r1.x * LANE, z: b.z - DZ[c.d]! * BOX + r1.z * LANE };
      c.p2 = this.exitPoint(bi, bj, c.next);
      c.p1 = c.next === c.d ? { x: (c.p0.x + c.p2.x) / 2, z: (c.p0.z + c.p2.z) / 2 } : { x: b.x + (r1.x + r2.x) * LANE, z: b.z + (r1.z + r2.z) * LANE };
      c.s -= c.len;
      c.len = bezierLength(c.p0, c.p1, c.p2);
      c.turning = true;
    }
    if (c.turning && c.s >= c.len) {
      const bi = c.ai + DX[c.d]!;
      const bj = c.aj + DZ[c.d]!;
      this.occupied.get(`${bi},${bj}`)?.delete(c);
      c.s -= c.len;
      c.ai = bi;
      c.aj = bj;
      c.d = c.next;
      c.len = this.straightLen;
      c.turning = false;
      c.permit = false;
      c.next = this.chooseNext(c.ai + DX[c.d]!, c.aj + DZ[c.d]!, c.d, c.rand);
    }
    this.placeCar(c);
  }
}

function bezierLength(a: Vec, b: Vec, c: Vec): number {
  let L = 0;
  let px = a.x;
  let pz = a.z;
  for (let i = 1; i <= 12; i++) {
    const u = i / 12;
    const k = 1 - u;
    const x = k * k * a.x + 2 * k * u * b.x + u * u * c.x;
    const z = k * k * a.z + 2 * k * u * b.z + u * u * c.z;
    L += Math.hypot(x - px, z - pz);
    px = x;
    pz = z;
  }
  return L;
}
