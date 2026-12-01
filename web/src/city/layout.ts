/**
 * The city plan: a deterministic grid of blocks and roads split into named neighbourhoods.
 * Real businesses from the chain are placed on plots (joints in the busy quarters, farms in the
 * Farm Belt). Everything else (houses, hotels, shops, parks) is set dressing, never game data.
 */

export type PlotKind = 'joint' | 'farm' | 'market' | 'house' | 'hotel' | 'shop' | 'park' | 'lot';

export type Plot = {
  id: number;
  kind: PlotKind;
  district: string;
  /** Centre and size on the ground (x, z). */
  x: number;
  z: number;
  w: number;
  d: number;
  /** Building height for set dressing (0 for flat plots). */
  h: number;
  /** For real businesses: owner address and painted name. */
  owner?: string;
  name?: string;
  /** Point on the pavement in front of the door, where the player stands to go in. */
  door: { x: number; z: number };
  seed: number;
  /** The house that is the player's own home (scenery with a bed; not chain data). */
  home?: boolean;
};

export type Road = { x1: number; z1: number; x2: number; z2: number; w: number };

export type District = { name: string; x: number; z: number; kind: 'busy' | 'homes' | 'farms' | 'centre' };

export type CityPlan = {
  size: number;
  blocks: number;
  block: number;
  road: number;
  roads: Road[];
  plots: Plot[];
  districts: District[];
  spawn: { x: number; z: number };
};

export type BusinessRef = { owner: string; name: string; role: string };

export const BLOCKS = 7;
export const BLOCK = 22;
export const ROAD = 7;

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

/** Neighbourhood for block (bx, bz) in a 7x7 grid. */
export function districtOf(bx: number, bz: number): District['name'] {
  const c = Math.floor(BLOCKS / 2);
  if (bx === c && bz === c) return 'Market Square';
  if (bz >= BLOCKS - 2) return 'Farm Belt';
  if (bx <= 2 && bz <= 2) return 'Old Town';
  if (bx >= 4 && bz <= 2) return 'Palm Row';
  if (bx <= 2) return 'Kola Hill';
  if (bx >= 4) return 'Lagoon Side';
  return 'Station Quarter';
}

const DISTRICT_KIND: Record<string, District['kind']> = {
  'Market Square': 'centre',
  'Farm Belt': 'farms',
  'Old Town': 'busy',
  'Palm Row': 'busy',
  'Station Quarter': 'busy',
  'Kola Hill': 'homes',
  'Lagoon Side': 'homes',
};

export function cityPlan(businesses: BusinessRef[] = [], me?: string): CityPlan {
  const r = rng(20261218);
  const pitch = BLOCK + ROAD;
  const size = BLOCKS * pitch + ROAD;
  const half = size / 2;
  const roads: Road[] = [];
  for (let i = 0; i <= BLOCKS; i++) {
    const p = -half + ROAD / 2 + i * pitch;
    roads.push({ x1: -half, z1: p, x2: half, z2: p, w: ROAD });
    roads.push({ x1: p, z1: -half, x2: p, z2: half, w: ROAD });
  }

  const plots: Plot[] = [];
  const districtsSeen = new Map<string, { x: number; z: number; n: number }>();
  let id = 0;
  for (let bz = 0; bz < BLOCKS; bz++) {
    for (let bx = 0; bx < BLOCKS; bx++) {
      const cx = -half + ROAD + bx * pitch + BLOCK / 2;
      const cz = -half + ROAD + bz * pitch + BLOCK / 2;
      const district = districtOf(bx, bz);
      const dk = DISTRICT_KIND[district]!;
      const acc = districtsSeen.get(district) ?? { x: 0, z: 0, n: 0 };
      districtsSeen.set(district, { x: acc.x + cx, z: acc.z + cz, n: acc.n + 1 });
      if (dk === 'centre') {
        plots.push({ id: id++, kind: 'market', district, x: cx, z: cz, w: BLOCK, d: BLOCK, h: 0, door: { x: cx, z: cz + BLOCK / 2 - 0.5 }, seed: id });
        continue;
      }
      // 2 x 2 plots per block, each faces the nearest road (front = +z or -z edge).
      for (let qz = 0; qz < 2; qz++) {
        for (let qx = 0; qx < 2; qx++) {
          const w = BLOCK / 2 - 1;
          const x = cx + (qx === 0 ? -1 : 1) * (BLOCK / 4);
          const z = cz + (qz === 0 ? -1 : 1) * (BLOCK / 4);
          const frontSign = qz === 0 ? -1 : 1;
          // On the pavement in front of the plot, where townspeople stop too (not out in the traffic lane).
          const door = { x, z: z + frontSign * (w / 2) };
          const roll = r();
          let kind: PlotKind;
          let h = 0;
          if (dk === 'farms') kind = roll < 0.85 ? 'farm' : 'house';
          else if (dk === 'busy') kind = roll < 0.3 ? 'shop' : roll < 0.45 ? 'hotel' : roll < 0.6 ? 'park' : roll < 0.8 ? 'house' : 'lot';
          else kind = roll < 0.7 ? 'house' : roll < 0.8 ? 'shop' : roll < 0.9 ? 'park' : 'hotel';
          if (kind === 'house') h = 3 + Math.floor(r() * 3);
          if (kind === 'shop') h = 3.5;
          if (kind === 'hotel') h = 9 + Math.floor(r() * 8);
          plots.push({ id: id++, kind, district, x, z, w, d: w, h, door, seed: Math.floor(r() * 1e6) });
        }
      }
    }
  }

  // Place the real businesses: joints on 'lot' then 'shop' plots in the busy quarters (centre first),
  // farms on the Farm Belt fields. A business never replaces the market.
  const centreDist = (p: Plot) => Math.hypot(p.x, p.z);
  const jointSlots = plots
    .filter((p) => DISTRICT_KIND[p.district] === 'busy' && (p.kind === 'lot' || p.kind === 'shop' || p.kind === 'house'))
    .sort((a, b) => (a.kind === 'lot' ? 0 : 1) - (b.kind === 'lot' ? 0 : 1) || centreDist(a) - centreDist(b));
  const farmSlots = plots.filter((p) => p.district === 'Farm Belt' && p.kind === 'farm').sort((a, b) => centreDist(a) - centreDist(b));
  // The player's own business goes first so it always gets the best spot.
  const ordered = [...businesses].sort((a, b) => (a.owner === me ? -1 : b.owner === me ? 1 : 0));
  let ji = 0;
  let fi = 0;
  for (const b of ordered) {
    const slot = b.role === 'farm' ? farmSlots[fi++] : jointSlots[ji++];
    if (!slot) continue;
    slot.kind = b.role === 'farm' ? 'farm' : 'joint';
    slot.owner = b.owner;
    slot.name = b.name;
    slot.h = slot.kind === 'joint' ? 4 : 0;
  }
  // Unclaimed lots in busy quarters become small empty plots for sale (no fake businesses).
  const districts: District[] = [...districtsSeen.entries()].map(([name, v]) => ({
    name,
    x: v.x / v.n,
    z: v.z / v.n,
    kind: DISTRICT_KIND[name]!,
  }));
  const market = plots.find((p) => p.kind === 'market')!;
  // Every player gets a home: a house in the quiet residential quarters, chosen from their address so it never moves.
  if (me) {
    const homes = plots.filter((p) => p.kind === 'house' && !p.owner && DISTRICT_KIND[p.district] === 'homes');
    if (homes.length) {
      let h = 2166136261;
      for (let i = 0; i < me.length; i++) h = Math.imul(h ^ me.charCodeAt(i), 16777619) >>> 0;
      const home = homes[h % homes.length]!;
      home.home = true;
      home.name = 'Your home';
    }
  }
  const mine = plots.find((p) => p.owner && p.owner === me);
  const spawn = mine ? { ...mine.door } : { x: market.door.x, z: market.door.z };
  return { size, blocks: BLOCKS, block: BLOCK, road: ROAD, roads, plots, districts, spawn };
}

/** Deterministic 0..1 value per plot and index. The 3D city and the collision code both use it, so trees line up. */
export function plotRand(p: Plot, n: number): number {
  return ((p.seed * 9301 + n * 49297) % 233280) / 233280;
}
const frontOf = (p: Plot): number => (p.door.z > p.z ? 1 : -1);

/** Market stalls: 4 x 3 counters on the square. */
export function marketStalls(p: Plot): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) out.push({ x: p.x - 6 + i * 4, z: p.z - 5 + j * 5 });
  return out;
}
/** Trees around the edge of a park. */
export function parkTrees(p: Plot): { x: number; z: number; k: number }[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2 + plotRand(p, i);
    return { x: p.x + Math.cos(a) * 3.8, z: p.z + Math.sin(a) * 3.8, k: plotRand(p, i + 20) };
  });
}
/** The red barn on a farm. */
export function farmBarn(p: Plot): { x: number; z: number } {
  return { x: p.x + p.w / 2 - 2.2, z: p.z + frontOf(p) * (p.d / 2 - 1.8) };
}
/** The grain silo beside the barn. */
export function farmSilo(p: Plot): { x: number; z: number } {
  return { x: p.x - p.w / 2 + 2.0, z: p.z + frontOf(p) * (p.d / 2 - 2.4) };
}
/** Fence runs around the back and sides of a farm; the front stays open to the street. */
export function farmFences(p: Plot): { x: number; z: number; hx: number; hz: number }[] {
  const f = frontOf(p);
  return [
    { x: p.x, z: p.z - f * (p.d / 2), hx: p.w / 2, hz: 0.12 },
    { x: p.x - p.w / 2, z: p.z - f * (p.d / 4), hx: 0.12, hz: p.d / 4 },
    { x: p.x + p.w / 2, z: p.z - f * (p.d / 4), hx: 0.12, hz: p.d / 4 },
  ];
}
/** The shade tree beside a house. */
export function houseTree(p: Plot): { x: number; z: number; k: number } {
  const bw = p.w - 2;
  return { x: p.x - bw * 0.4, z: p.z + frontOf(p) * bw * 0.35, k: plotRand(p, 1) };
}

type Solid = { x: number; z: number; hx: number; hz: number; plot: Plot };
const solidCache = new WeakMap<CityPlan, Solid[]>();
/** Things you cannot walk through although they are not whole buildings: stalls, depot, barns and trees. */
function solidsOf(plan: CityPlan): Solid[] {
  let list = solidCache.get(plan);
  if (list) return list;
  list = [];
  const add = (plot: Plot, x: number, z: number, hx: number, hz: number) => list!.push({ x, z, hx, hz, plot });
  for (const p of plan.plots) {
    if (p.kind === 'market') {
      for (const st of marketStalls(p)) add(p, st.x, st.z, 1.4, 0.8);
      add(p, p.x + 7, p.z + 7, 3, 2); // Town Farm depot
      add(p, p.x - 6, p.z + 9.6, 2.5, 0.3); // price board
    } else if (p.kind === 'farm') {
      const b = farmBarn(p);
      add(p, b.x, b.z, 1.5, 1.2);
      const si = farmSilo(p);
      add(p, si.x, si.z, 1.0, 1.0);
      for (const f of farmFences(p)) add(p, f.x, f.z, f.hx, f.hz);
    } else if (p.kind === 'park') {
      for (const t of parkTrees(p)) add(p, t.x, t.z, 0.35, 0.35);
    } else if (p.kind === 'house') {
      const t = houseTree(p);
      add(p, t.x, t.z, 0.35, 0.35);
    }
  }
  solidCache.set(plan, list);
  return list;
}

/** True when (x, z) is inside a building, market stall, barn or tree (flat ground such as fields and plazas is walkable). */
export function blocked(plan: CityPlan, x: number, z: number, pad = 0.4): Plot | null {
  for (const p of plan.plots) {
    if (p.h <= 0) continue;
    if (Math.abs(x - p.x) < p.w / 2 - 1 + pad && Math.abs(z - p.z) < p.d / 2 - 1 + pad) return p;
  }
  for (const s of solidsOf(plan)) {
    if (Math.abs(x - s.x) < s.hx + pad && Math.abs(z - s.z) < s.hz + pad) return s.plot;
  }
  return null;
}

type Rect = { x: number; z: number; hx: number; hz: number };
const rectCache = new WeakMap<CityPlan, Rect[]>();

/** The same boxes `blocked` uses, as rectangles, so a whole step can be tested instead of one point. */
function rectsOf(plan: CityPlan): Rect[] {
  let list = rectCache.get(plan);
  if (list) return list;
  const pad = 0.4;
  list = [];
  for (const p of plan.plots) {
    if (p.h <= 0) continue;
    const hx = p.w / 2 - 1 + pad;
    const hz = p.d / 2 - 1 + pad;
    if (hx > 0 && hz > 0) list.push({ x: p.x, z: p.z, hx, hz });
  }
  for (const s of solidsOf(plan)) list.push({ x: s.x, z: s.z, hx: s.hx + pad, hz: s.hz + pad });
  rectCache.set(plan, list);
  return list;
}

/** Boxes the walker cannot cross. Same shapes and padding as `blocked`. */
export function blockerRects(plan: CityPlan): readonly Rect[] {
  return rectsOf(plan);
}

/** True when the straight step from (x0, z0) to (x1, z1) crosses a building, stall, barn or tree. */
export function blocksSegment(plan: CityPlan, x0: number, z0: number, x1: number, z1: number): boolean {
  const dx = x1 - x0;
  const dz = z1 - z0;
  for (const r of rectsOf(plan)) {
    if (segmentHits(x0, z0, dx, dz, r.x - r.hx, r.z - r.hz, r.x + r.hx, r.z + r.hz)) return true;
  }
  return false;
}

/** Liang-Barsky: the segment (x, z) + t (dx, dz), t in [0, 1], against an axis-aligned box. */
function segmentHits(x: number, z: number, dx: number, dz: number, minX: number, minZ: number, maxX: number, maxZ: number): boolean {
  let t0 = 0;
  let t1 = 1;
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, x - minX) && clip(dx, maxX - x) && clip(-dz, z - minZ) && clip(dz, maxZ - z);
}

/** The plot whose door is closest to (x, z) within reach, for "go in" prompts. */
export function nearestDoor(plan: CityPlan, x: number, z: number, reach = 3.2): Plot | null {
  let best: Plot | null = null;
  let bd = reach;
  for (const p of plan.plots) {
    if (p.kind === 'park' || p.kind === 'lot') continue;
    const d = Math.hypot(x - p.door.x, z - p.door.z);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** Names painted on scenery shop and hotel signs; the interiors reuse them so inside matches outside. */
export const SHOP_NAMES = ['Mama Put', 'Phone & Credit', 'Barber', 'Provisions', 'Tailor', 'Pharmacy', 'Bukka'];
export const HOTEL_NAMES = ['Kora', 'Lagoon', 'Palm', 'Sunset', 'Eko', 'Harmattan'];
export const shopName = (seed: number): string => SHOP_NAMES[seed % SHOP_NAMES.length]!;
export const hotelName = (seed: number): string => `Hotel ${HOTEL_NAMES[seed % HOTEL_NAMES.length]!}`;
