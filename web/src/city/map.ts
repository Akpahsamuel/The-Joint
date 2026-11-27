import type { CityPlan, PlotKind } from './layout';

const FILL: Record<PlotKind, string> = {
  joint: '#D62839',
  farm: '#6a9a3a',
  market: '#FFB000',
  house: '#c9b48f',
  hotel: '#8a7fb8',
  shop: '#3A86FF',
  park: '#3f6b33',
  lot: '#6b5d48',
};

export const MAP_LEGEND: [PlotKind, string][] = [
  ['joint', 'Joints'],
  ['farm', 'Farms'],
  ['market', 'Market square'],
  ['shop', 'Shops'],
  ['hotel', 'Hotels'],
  ['house', 'Homes'],
  ['park', 'Parks'],
  ['lot', 'Free plots'],
];

export type MapView = { scale: number; ox: number; oy: number };

/** Draw the city plan to a 2D canvas. Returns the transform so clicks can be mapped back to the ground. */
export function drawMap(
  cv: HTMLCanvasElement,
  plan: CityPlan,
  you: { x: number; z: number } | null,
  opts: { labels: boolean; me?: string },
): MapView {
  const g = cv.getContext('2d')!;
  const W = cv.width;
  const H = cv.height;
  const scale = Math.min(W, H) / (plan.size + 10);
  const ox = W / 2;
  const oy = H / 2;
  const X = (x: number) => ox + x * scale;
  const Y = (z: number) => oy + z * scale;
  g.fillStyle = '#2f3b27';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#24303b';
  for (const r of plan.roads) {
    if (r.z1 === r.z2) g.fillRect(X(r.x1), Y(r.z1) - (r.w * scale) / 2, (r.x2 - r.x1) * scale, r.w * scale);
    else g.fillRect(X(r.x1) - (r.w * scale) / 2, Y(r.z1), r.w * scale, (r.z2 - r.z1) * scale);
  }
  for (const p of plan.plots) {
    g.fillStyle = FILL[p.kind];
    g.fillRect(X(p.x - p.w / 2), Y(p.z - p.d / 2), p.w * scale, p.d * scale);
    if (p.owner && p.owner === opts.me) {
      g.strokeStyle = '#FFB000';
      g.lineWidth = 3;
      g.strokeRect(X(p.x - p.w / 2) - 2, Y(p.z - p.d / 2) - 2, p.w * scale + 4, p.d * scale + 4);
    }
  }
  if (opts.labels) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `${Math.max(12, Math.round(scale * 4.2))}px "Alfa Slab One", Georgia, serif`;
    for (const d of plan.districts) {
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(20,33,46,0.85)';
      g.strokeText(d.name, X(d.x), Y(d.z));
      g.fillStyle = '#F4F0E6';
      g.fillText(d.name, X(d.x), Y(d.z));
    }
    g.font = `${Math.max(10, Math.round(scale * 2.6))}px "Atkinson Hyperlegible Next", system-ui, sans-serif`;
    for (const p of plan.plots) {
      if (!p.name) continue;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(20,33,46,0.9)';
      g.strokeText(p.name, X(p.x), Y(p.z));
      g.fillStyle = p.owner === opts.me ? '#FFB000' : '#F4F0E6';
      g.fillText(p.name, X(p.x), Y(p.z));
    }
  }
  if (you) {
    g.fillStyle = '#FFB000';
    g.strokeStyle = '#14212E';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(X(you.x), Y(you.z), Math.max(4, scale * 2.2), 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  return { scale, ox, oy };
}

export function mapToGround(v: MapView, px: number, py: number): { x: number; z: number } {
  return { x: (px - v.ox) / v.scale, z: (py - v.oy) / v.scale };
}
