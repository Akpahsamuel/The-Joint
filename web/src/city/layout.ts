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
  const mine = plots.find((p) => p.owner && p.owner === me);
  const spawn = mine ? { ...mine.door } : { x: market.door.x, z: market.door.z };
  return { size, blocks: BLOCKS, block: BLOCK, road: ROAD, roads, plots, districts, spawn };
}

/** True when (x, z) is inside a building footprint (flat plots such as farms, parks and the market are walkable). */
export function blocked(plan: CityPlan, x: number, z: number, pad = 0.4): Plot | null {
  for (const p of plan.plots) {
    if (p.h <= 0) continue;
    if (Math.abs(x - p.x) < p.w / 2 - 1 + pad && Math.abs(z - p.z) < p.d / 2 - 1 + pad) return p;
  }
  return null;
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
