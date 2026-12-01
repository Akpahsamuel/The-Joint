/**
 * Walk routes for a map click or a ground click. The player follows the streets and the
 * gaps between buildings instead of cutting a straight line through them.
 */
import { blocked, blockerRects, blocksSegment, type CityPlan } from './layout';

export type Point = { x: number; z: number };

const CELL = 1;

type Grid = { origin: number; n: number; walk: Uint8Array };
const grids = new WeakMap<CityPlan, Grid>();

function gridFor(plan: CityPlan): Grid {
  const cached = grids.get(plan);
  if (cached) return cached;
  const origin = -plan.size / 2;
  const n = Math.ceil(plan.size / CELL);
  const walk = new Uint8Array(n * n);
  walk.fill(1);
  // Paint from the same boxes `blocked` uses, so a free cell is a place the player can stand.
  for (const r of blockerRects(plan)) stamp(walk, n, origin, r.x, r.z, r.hx, r.hz);
  const grid = { origin, n, walk };
  grids.set(plan, grid);
  return grid;
}

/** Mark cells whose centre sits inside the box. A centre on the edge stays walkable, matching `blocked`. */
function stamp(walk: Uint8Array, n: number, origin: number, cx: number, cz: number, hx: number, hz: number): void {
  if (hx <= 0 || hz <= 0) return;
  const i0 = Math.max(0, Math.floor((cx - hx - origin) / CELL));
  const i1 = Math.min(n - 1, Math.floor((cx + hx - origin) / CELL));
  const j0 = Math.max(0, Math.floor((cz - hz - origin) / CELL));
  const j1 = Math.min(n - 1, Math.floor((cz + hz - origin) / CELL));
  for (let j = j0; j <= j1; j++) {
    const z = origin + (j + 0.5) * CELL;
    if (Math.abs(z - cz) >= hz) continue;
    for (let i = i0; i <= i1; i++) {
      const x = origin + (i + 0.5) * CELL;
      if (Math.abs(x - cx) < hx) walk[j * n + i] = 0;
    }
  }
}

function center(g: Grid, i: number, j: number): Point {
  return { x: g.origin + (i + 0.5) * CELL, z: g.origin + (j + 0.5) * CELL };
}

function cellAt(g: Grid, x: number, z: number): { i: number; j: number } | null {
  const i = Math.floor((x - g.origin) / CELL);
  const j = Math.floor((z - g.origin) / CELL);
  if (i < 0 || j < 0 || i >= g.n || j >= g.n) return null;
  return { i, j };
}

/** Where a click should actually end: the point itself, a building's door, or the nearest free ground. */
export function walkTarget(plan: CityPlan, x: number, z: number): Point | null {
  if (!blocked(plan, x, z)) return { x, z };
  for (const p of plan.plots) {
    if (p.h <= 0) continue;
    if (Math.abs(x - p.x) < p.w / 2 - 1 + 0.4 && Math.abs(z - p.z) < p.d / 2 - 1 + 0.4) {
      if (!blocked(plan, p.door.x, p.door.z)) return { x: p.door.x, z: p.door.z };
      break;
    }
  }
  const g = gridFor(plan);
  const here = cellAt(g, x, z) ?? { i: Math.floor(g.n / 2), j: Math.floor(g.n / 2) };
  let best: Point | null = null;
  let bestD = Infinity;
  for (let r = 1; r <= 16; r++) {
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = here.i + di;
        const j = here.j + dj;
        if (i < 0 || j < 0 || i >= g.n || j >= g.n || !g.walk[j * g.n + i]) continue;
        const p = center(g, i, j);
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    }
    if (best && bestD <= (r + 1) * (r + 1)) break;
  }
  return best;
}

type HeapNode = { i: number; f: number };

function heapPush(h: HeapNode[], node: HeapNode): void {
  h.push(node);
  let i = h.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (h[parent]!.f <= h[i]!.f) break;
    const tmp = h[parent]!;
    h[parent] = h[i]!;
    h[i] = tmp;
    i = parent;
  }
}

function heapPop(h: HeapNode[]): HeapNode | undefined {
  const top = h[0];
  const last = h.pop();
  if (!top || !last || !h.length) return top;
  h[0] = last;
  let i = 0;
  for (;;) {
    const l = i * 2 + 1;
    const r = l + 1;
    let smallest = i;
    if (l < h.length && h[l]!.f < h[smallest]!.f) smallest = l;
    if (r < h.length && h[r]!.f < h[smallest]!.f) smallest = r;
    if (smallest === i) break;
    const tmp = h[smallest]!;
    h[smallest] = h[i]!;
    h[i] = tmp;
    i = smallest;
  }
  return top;
}

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Shortest walk on free cells from the start cell to the goal cell. Omits the start. */
function astar(g: Grid, si: number, sj: number, gi: number, gj: number): Point[] | null {
  const n = g.n;
  const start = sj * n + si;
  const goal = gj * n + gi;
  if (!g.walk[start] || !g.walk[goal]) return null;
  if (start === goal) return [];
  const gscore = new Float32Array(n * n);
  gscore.fill(Infinity);
  gscore[start] = 0;
  const prev = new Int32Array(n * n);
  prev.fill(-1);
  const closed = new Uint8Array(n * n);
  const heap: HeapNode[] = [];
  heapPush(heap, { i: start, f: Math.abs(si - gi) + Math.abs(sj - gj) });
  while (heap.length) {
    const cur = heapPop(heap);
    if (!cur || closed[cur.i]) continue;
    closed[cur.i] = 1;
    if (cur.i === goal) {
      const pts: Point[] = [];
      let c = goal;
      while (c !== start) {
        const i = c % n;
        const j = (c - i) / n;
        pts.push(center(g, i, j));
        c = prev[c]!;
        if (c < 0) return null;
      }
      pts.reverse();
      return pts;
    }
    const i = cur.i % n;
    const j = (cur.i - i) / n;
    const base = gscore[cur.i]!;
    for (const [di, dj] of DIRS) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
      const nid = nj * n + ni;
      if (!g.walk[nid] || closed[nid]) continue;
      const ng = base + 1;
      if (ng >= gscore[nid]!) continue;
      gscore[nid] = ng;
      prev[nid] = cur.i;
      heapPush(heap, { i: nid, f: ng + Math.abs(ni - gi) + Math.abs(nj - gj) });
    }
  }
  return null;
}

/** Nearest free cell the player can see, searching outward a few metres. */
function approachCell(plan: CityPlan, g: Grid, point: Point): { i: number; j: number } | null {
  const here = cellAt(g, point.x, point.z);
  if (!here) return null;
  let best: { i: number; j: number } | null = null;
  let bestD = Infinity;
  for (let r = 0; r <= 8; r++) {
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) {
        if (r > 0 && Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = here.i + di;
        const j = here.j + dj;
        if (i < 0 || j < 0 || i >= g.n || j >= g.n || !g.walk[j * g.n + i]) continue;
        const c = center(g, i, j);
        if (blocksSegment(plan, point.x, point.z, c.x, c.z)) continue;
        const d = (c.x - point.x) ** 2 + (c.z - point.z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = { i, j };
        }
      }
    }
    if (best && bestD <= (r + 1) * (r + 1)) break;
  }
  return best;
}

/** Drop the grid's corners wherever a straight line stays in the open. */
function pull(plan: CityPlan, from: Point, pts: Point[]): Point[] {
  const out: Point[] = [];
  let ax = from.x;
  let az = from.z;
  let i = 0;
  while (i < pts.length) {
    let best = -1;
    for (let j = i; j < pts.length; j++) {
      if (blocksSegment(plan, ax, az, pts[j]!.x, pts[j]!.z)) break;
      best = j;
    }
    if (best < 0) {
      let j = i + 1;
      while (j < pts.length && blocksSegment(plan, ax, az, pts[j]!.x, pts[j]!.z)) j++;
      if (j >= pts.length) break;
      i = j;
      continue;
    }
    out.push(pts[best]!);
    ax = pts[best]!.x;
    az = pts[best]!.z;
    i = best + 1;
  }
  return out;
}

/**
 * Waypoints from `from` (not included) to a walkable point at or near `to`.
 * Empty when there is nowhere to go, or no way through.
 */
export function walkRoute(plan: CityPlan, from: Point, to: Point): Point[] {
  const goal = walkTarget(plan, to.x, to.z);
  if (!goal) return [];
  if (Math.hypot(goal.x - from.x, goal.z - from.z) < 0.45) return [];
  if (!blocksSegment(plan, from.x, from.z, goal.x, goal.z)) return [goal];
  const g = gridFor(plan);
  const start = approachCell(plan, g, from);
  const end = approachCell(plan, g, goal);
  if (!start || !end) return [];
  let cells = astar(g, start.i, start.j, end.i, end.j);
  if (!cells) return [];
  const startPt = center(g, start.i, start.j);
  if (!cells.length) {
    if (blocksSegment(plan, from.x, from.z, startPt.x, startPt.z) || blocksSegment(plan, startPt.x, startPt.z, goal.x, goal.z)) return [];
    cells = [startPt];
  } else if (Math.hypot(cells[0]!.x - startPt.x, cells[0]!.z - startPt.z) > 0.1) {
    // The search starts one cell off the player. Keep that cell so the first step stays in sight.
    cells.unshift(startPt);
  }
  const last = cells[cells.length - 1]!;
  if (Math.hypot(last.x - goal.x, last.z - goal.z) > 0.3 && !blocksSegment(plan, last.x, last.z, goal.x, goal.z)) {
    cells.push(goal);
  }
  return pull(plan, from, cells);
}
