import * as THREE from 'three';
import { blocked, cityPlan, nearestDoor, type BusinessRef, type CityPlan, type Plot } from './layout';
import type { TownJson } from '../chain/reads';
import { isNight, isDusk } from '../stage/model';

/**
 * The city in 3D: roads, neighbourhoods, the market square, real joints and farms from the chain,
 * set-dressing houses, hotels and shops, moving cars and people, and the player who walks around.
 * Original low-poly art only.
 */

export type CityOptions = {
  /** Player can walk (WASD / arrows / click). Off for the landing fly-over. */
  walk: boolean;
  me?: string;
  onEnter?: (plot: Plot) => void;
  onNear?: (plot: Plot | null) => void;
};

const COL = {
  ground: 0x3b4a2f,
  road: 0x24303b,
  pavement: 0x6a737a,
  mark: 0xe6d28a,
  lamp: 0xffb000,
  red: 0xd62839,
  blue: 0x3a86ff,
  green: 0x2e8b57,
  chalk: 0xf4f0e6,
};
const WALLS = [0xe6dcc6, 0xd7b98e, 0xc98a5b, 0x9fb8a3, 0xe8c36b, 0xb8a9d9, 0xd9a3a3];
const ROOFS = [0x9a3b2f, 0x6e7780, 0x8a5a2b, 0x4f6d7a, 0xa8642f];
const CARS = [COL.red, COL.blue, 0xffb000, 0xf4f0e6, 0x2e8b57, 0x222831, 0x8a5cf6];
const SKIN = [0x5b3a29, 0x7a4b31, 0x9a6440, 0x3f2a1f, 0x6d4430];
const CLOTH = [COL.blue, COL.red, COL.green, 0xffb000, 0xf4f0e6, 0x8a5cf6, 0x1f9d8a];
const DISPLAY = '"Alfa Slab One", Georgia, serif';
const BODY = '"Atkinson Hyperlegible Next", system-ui, sans-serif';

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: number, emissive = 0, ei = 0): THREE.MeshStandardMaterial {
  const key = `${color}-${emissive}-${ei}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, emissive: new THREE.Color(emissive), emissiveIntensity: ei });
    matCache.set(key, m);
  }
  return m;
}
const geoBox = new THREE.BoxGeometry(1, 1, 1);
function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geoBox, m);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  return mesh;
}

function textTexture(text: string, bg: string, fg: string, w = 512, h = 96): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 6;
  g.strokeRect(6, 6, w - 12, h - 12);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = Math.floor(h * 0.6);
  g.font = `${size}px ${DISPLAY}`;
  while (g.measureText(text).width > w - 40 && size > 14) {
    size -= 2;
    g.font = `${size}px ${DISPLAY}`;
  }
  g.fillText(text, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function windowTexture(lit: boolean): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#cfc6b4';
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const on = lit && (x * 7 + y * 3) % 5 !== 0;
      g.fillStyle = on ? '#ffd27a' : '#2b3a48';
      g.fillRect(4 + x * 15, 4 + y * 15, 9, 10);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

type Mover = { obj: THREE.Object3D; path: { x: number; z: number }[]; t: number; speed: number; len: number };

export class CityStage {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 600);
  private hemi = new THREE.HemisphereLight(0xcfe3f5, 0x2a2418, 1);
  private sun = new THREE.DirectionalLight(0xfff1d6, 1.2);
  private world = new THREE.Group();
  private signs = new THREE.Group();
  private lampHeads: THREE.Mesh[] = [];
  private windowMats: THREE.MeshStandardMaterial[] = [];
  private winLit = windowTexture(true);
  private winDark = windowTexture(false);
  private movers: Mover[] = [];
  private walkers: Mover[] = [];
  private player: THREE.Group | null = null;
  private ring: THREE.Mesh | null = null;
  private pos = new THREE.Vector3();
  private target: THREE.Vector3 | null = null;
  private keys = new Set<string>();
  private near: Plot | null = null;
  private plan: CityPlan;
  private town: TownJson | null = null;
  private zoom = 1.15;
  private raf = 0;
  private disposed = false;
  private clock = new THREE.Clock();
  private ro: ResizeObserver | null = null;
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private raycaster = new THREE.Raycaster();
  private ground!: THREE.Mesh;
  private listeners: [EventTarget, string, EventListener][] = [];
  private businesses: BusinessRef[] = [];

  constructor(private readonly host: HTMLElement, private readonly opts: CityOptions) {
    this.plan = cityPlan([], opts.me);
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      this.disposed = true;
      host.dataset.webgl = 'off';
      host.textContent = 'The 3D city needs WebGL, which this browser has turned off.';
      return;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.innerHTML = '';
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    host.tabIndex = 0;
    this.sun.position.set(-60, 120, 40);
    this.scene.add(this.hemi, this.sun, this.world, this.signs);
    this.build();
    this.pos.set(this.plan.spawn.x, 0, this.plan.spawn.z);
    if (opts.walk) this.makePlayer();
    this.bindInput();
    this.resize();
    if (typeof ResizeObserver === 'function') {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(host);
    }
    void document.fonts?.load(`32px ${DISPLAY}`).then(() => this.paintSigns());
    this.loop();
  }

  get cityPlan(): CityPlan {
    return this.plan;
  }

  get playerPos(): { x: number; z: number } {
    return { x: this.pos.x, z: this.pos.z };
  }

  /** Walk to a point (from the map). */
  walkTo(x: number, z: number): void {
    if (!this.opts.walk) return;
    this.target = new THREE.Vector3(x, 0, z);
  }

  /** Real businesses changed: rebuild the plan and the buildings. */
  setBusinesses(list: BusinessRef[]): void {
    const key = list.map((b) => `${b.owner}:${b.name}:${b.role}`).join('|');
    const old = this.businesses.map((b) => `${b.owner}:${b.name}:${b.role}`).join('|');
    if (key === old || this.disposed) return;
    this.businesses = list;
    const hadMine = !!this.plan.plots.find((p) => p.owner === this.opts.me);
    this.plan = cityPlan(list, this.opts.me);
    this.world.clear();
    this.signs.clear();
    this.lampHeads = [];
    this.windowMats = [];
    this.movers = [];
    this.walkers = [];
    this.build();
    if (!hadMine && this.opts.walk && this.plan.plots.find((p) => p.owner === this.opts.me)) {
      this.pos.set(this.plan.spawn.x, 0, this.plan.spawn.z);
    }
    if (this.player) this.world.add(this.player);
    if (this.ring) this.world.add(this.ring);
    this.applyTime();
  }

  setTown(town: TownJson | null): void {
    this.town = town && !town.error ? town : null;
    this.applyTime();
    this.paintMarketBoard();
  }

  private resize(): void {
    if (!this.renderer) return;
    const w = Math.max(this.host.clientWidth, 320);
    const h = Math.max(this.host.clientHeight, 200);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- building the city
  private build(): void {
    this.pendingSigns = [];
    const w = this.world;
    const P = this.plan;
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(P.size + 80, P.size + 80), mat(COL.ground));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.02;
    w.add(this.ground);
    for (const r of P.roads) {
      const horiz = r.z1 === r.z2;
      const len = horiz ? r.x2 - r.x1 : r.z2 - r.z1;
      const cx = (r.x1 + r.x2) / 2;
      const cz = (r.z1 + r.z2) / 2;
      w.add(box(horiz ? len : r.w + 2.4, 0.06, horiz ? r.w + 2.4 : len, mat(COL.pavement), cx, 0.01, cz));
      w.add(box(horiz ? len : r.w, 0.08, horiz ? r.w : len, mat(COL.road), cx, 0.03, cz));
      for (let s = -len / 2 + 2; s < len / 2; s += 5) {
        w.add(box(horiz ? 2.2 : 0.18, 0.02, horiz ? 0.18 : 2.2, mat(COL.mark), horiz ? cx + s : cx, 0.08, horiz ? cz : cz + s));
      }
    }
    // Street lamps at crossings.
    for (const a of P.roads.filter((r) => r.z1 === r.z2)) {
      for (const b of P.roads.filter((r) => r.x1 === r.x2)) {
        const x = b.x1 + 4.6;
        const z = a.z1 + 4.6;
        w.add(box(0.2, 4.5, 0.2, mat(0x2b2f33), x, 2.25, z));
        const head = box(0.7, 0.25, 0.7, mat(0x332a14, COL.lamp, 0), x, 4.55, z);
        this.lampHeads.push(head);
        w.add(head);
      }
    }
    for (const p of P.plots) this.buildPlot(p);
    this.buildTraffic();
    this.paintSigns();
    this.paintMarketBoard();
  }

  private buildPlot(p: Plot): void {
    const w = this.world;
    const r = (n: number) => ((p.seed * 9301 + n * 49297) % 233280) / 233280;
    const wall = WALLS[p.seed % WALLS.length]!;
    const roof = ROOFS[p.seed % ROOFS.length]!;
    const front = p.door.z > p.z ? 1 : -1;
    const bw = p.w - 2;
    switch (p.kind) {
      case 'house': {
        w.add(box(bw * 0.7, p.h, bw * 0.6, mat(wall), p.x, p.h / 2, p.z));
        const cone = new THREE.Mesh(new THREE.ConeGeometry(bw * 0.55, 2.2, 4), mat(roof));
        cone.rotation.y = Math.PI / 4;
        cone.position.set(p.x, p.h + 1.1, p.z);
        w.add(cone);
        w.add(box(1.1, 2, 0.1, mat(0x4a3424), p.x, 1, p.z + front * bw * 0.3));
        this.addWindows(p.x, p.h, p.z + front * (bw * 0.3 + 0.05), bw * 0.6, front);
        this.addTree(p.x - bw * 0.4, p.z + front * bw * 0.35, r(1));
        break;
      }
      case 'hotel': {
        w.add(box(bw, p.h, bw * 0.8, mat(wall), p.x, p.h / 2, p.z));
        this.addWindows(p.x, p.h, p.z + front * (bw * 0.4 + 0.05), bw * 0.9, front, true);
        w.add(box(bw + 0.4, 0.3, bw * 0.8 + 0.4, mat(roof), p.x, p.h + 0.15, p.z));
        this.addSign(`Hotel ${['Kora', 'Lagoon', 'Palm', 'Sunset', 'Eko', 'Harmattan'][p.seed % 6]}`, p.x, p.h - 0.8, p.z + front * (bw * 0.4 + 0.3), front, bw * 0.8, '#14212E', '#FFB000');
        break;
      }
      case 'shop': {
        w.add(box(bw, p.h, bw * 0.7, mat(wall), p.x, p.h / 2, p.z));
        const awn = box(bw, 0.15, 1.6, mat([COL.red, COL.blue, COL.green, 0xffb000][p.seed % 4]!), p.x, 2.6, p.z + front * (bw * 0.35 + 0.8));
        awn.rotation.x = front * 0.25;
        w.add(awn);
        this.addSign(['Mama Put', 'Phone & Credit', 'Barber', 'Provisions', 'Tailor', 'Pharmacy', 'Bukka'][p.seed % 7]!, p.x, p.h - 0.55, p.z + front * (bw * 0.35 + 0.08), front, bw * 0.8, '#F4F0E6', '#14212E');
        break;
      }
      case 'park': {
        w.add(box(p.w, 0.08, p.d, mat(0x4f7a3a), p.x, 0.04, p.z));
        for (let i = 0; i < 6; i++) this.addTree(p.x + (r(i) - 0.5) * (p.w - 2), p.z + (r(i + 10) - 0.5) * (p.d - 2), r(i + 20));
        break;
      }
      case 'lot': {
        w.add(box(p.w, 0.05, p.d, mat(0x7a6a52), p.x, 0.03, p.z));
        this.addSign('Plot for a new joint', p.x, 1.4, p.z + front * (p.d / 2 - 0.5), front, 5, '#F4F0E6', '#14212E');
        break;
      }
      case 'farm': {
        const crop = p.owner ? (r(3) > 0.5 ? 0xc9a43a : 0x6a9a3a) : 0x7f8a45;
        w.add(box(p.w, 0.1, p.d, mat(0x5a4632), p.x, 0.05, p.z));
        for (let i = 0; i < 7; i++) w.add(box(p.w - 1.5, 0.35, 0.6, mat(crop), p.x, 0.25, p.z - p.d / 2 + 1.2 + i * ((p.d - 2.4) / 6)));
        w.add(box(3, 2.6, 2.4, mat(0x9a3b2f), p.x + p.w / 2 - 2.2, 1.3, p.z + front * (p.d / 2 - 1.8)));
        if (p.name) this.addSign(`${p.name} farm`, p.x, 3.2, p.z + front * (p.d / 2 - 0.4), front, 6, '#2E8B57', '#F4F0E6');
        break;
      }
      case 'joint': {
        const mine = p.owner && p.owner === this.opts.me;
        w.add(box(bw, 3.4, bw * 0.7, mat(0xe6dcc6), p.x, 1.7, p.z));
        w.add(box(bw + 0.02, 1.2, bw * 0.7 + 0.02, mat(0x236b45), p.x, 0.6, p.z));
        w.add(box(bw + 1, 0.15, bw * 0.7 + 2.2, mat(0x9aa4ad), p.x, 3.55, p.z + front * 0.6));
        // Chairs and tables out front.
        for (let i = 0; i < 3; i++) {
          const tx = p.x - bw / 3 + i * (bw / 3);
          const tz = p.z + front * (bw * 0.35 + 1.6);
          w.add(box(0.9, 0.08, 0.9, mat(i % 2 ? COL.red : COL.blue), tx, 0.8, tz));
          w.add(box(0.1, 0.8, 0.1, mat(0xdddddd), tx, 0.4, tz));
        }
        // String lights.
        for (let i = 0; i <= 8; i++) {
          const bx = p.x - bw / 2 + (i * bw) / 8;
          const b = box(0.16, 0.16, 0.16, mat(0x3a3020, [COL.red, COL.lamp, COL.green][i % 3]!, 0), bx, 3.25 - Math.sin((i / 8) * Math.PI) * 0.4, p.z + front * (bw * 0.35 + 1.5));
          this.lampHeads.push(b);
          w.add(b);
        }
        this.addSign(p.name ?? 'Joint', p.x, 4.15, p.z + front * (bw * 0.35 + 1.0), front, bw * 0.95, mine ? '#FFB000' : '#D62839', mine ? '#14212E' : '#F4F0E6');
        if (mine) {
          const flag = box(0.15, 7, 0.15, mat(0x222222), p.x + bw / 2, 3.5, p.z + front * (bw * 0.35 + 1.4));
          w.add(flag);
          w.add(box(1.4, 0.8, 0.05, mat(COL.lamp, COL.lamp, 0.6), p.x + bw / 2 + 0.75, 6.5, p.z + front * (bw * 0.35 + 1.4)));
        }
        break;
      }
      case 'market': {
        w.add(box(p.w, 0.1, p.d, mat(0x8a7d68), p.x, 0.05, p.z));
        const tarp = [COL.red, COL.blue, 0xffb000, COL.green];
        for (let i = 0; i < 4; i++) {
          for (let j = 0; j < 3; j++) {
            const sx = p.x - 6 + i * 4;
            const sz = p.z - 5 + j * 5;
            w.add(box(2.6, 1, 1.4, mat(0x6b3f24), sx, 0.5, sz));
            const t = box(3.2, 0.12, 2.2, mat(tarp[(i + j) % 4]!), sx, 2.4, sz);
            t.rotation.z = 0.12;
            w.add(t);
            for (const ox of [-1.4, 1.4]) w.add(box(0.1, 2.4, 0.1, mat(0x444444), sx + ox, 1.2, sz));
          }
        }
        // Town Farm depot and the price board.
        w.add(box(6, 4, 4, mat(0x9fb8a3), p.x + 7, 2, p.z + 7));
        this.addSign('Town Farm', p.x + 7, 4.6, p.z + 9.1, 1, 5.6, '#2E8B57', '#F4F0E6');
        const board = box(5, 3, 0.2, mat(0xffffff), p.x - 6, 2.6, p.z + 9.6);
        board.userData.marketBoard = true;
        w.add(board);
        w.add(box(0.2, 1.2, 0.2, mat(0x4a3424), p.x - 8, 0.6, p.z + 9.6));
        w.add(box(0.2, 1.2, 0.2, mat(0x4a3424), p.x - 4, 0.6, p.z + 9.6));
        break;
      }
    }
  }

  private addWindows(x: number, h: number, z: number, width: number, front: number, tall = false): void {
    const m = new THREE.MeshStandardMaterial({ map: this.winDark, roughness: 0.6, emissive: new THREE.Color(0xffc870), emissiveMap: this.winLit, emissiveIntensity: 0 });
    const rows = tall ? Math.max(1, Math.floor((h - 1) / 2.2)) : 1;
    m.map!.repeat.set(Math.max(1, Math.round(width / 3)), rows);
    this.windowMats.push(m);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.92, tall ? h - 1.4 : h * 0.45), m);
    plane.position.set(x, tall ? h / 2 + 0.4 : h * 0.62, z + front * 0.02);
    if (front < 0) plane.rotation.y = Math.PI;
    this.world.add(plane);
  }

  private addTree(x: number, z: number, k: number): void {
    const trunk = box(0.3, 1.6, 0.3, mat(0x5a3d26), x, 0.8, z);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1 + k * 0.6, 0), mat(k > 0.5 ? 0x2f6b3a : 0x3f7d2f));
    crown.position.set(x, 2.3 + k * 0.4, z);
    this.world.add(trunk, crown);
  }

  private pendingSigns: { text: string; x: number; y: number; z: number; front: number; w: number; bg: string; fg: string }[] = [];
  private addSign(text: string, x: number, y: number, z: number, front: number, w: number, bg: string, fg: string): void {
    this.pendingSigns.push({ text, x, y, z, front, w, bg, fg });
  }

  private paintSigns(): void {
    this.signs.children.forEach((c) => ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).map?.dispose());
    this.signs.clear();
    for (const s of this.pendingSigns) {
      const tex = textTexture(s.text, s.bg, s.fg);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.w * 0.19), new THREE.MeshBasicMaterial({ map: tex }));
      m.position.set(s.x, s.y, s.z + s.front * 0.05);
      if (s.front < 0) m.rotation.y = Math.PI;
      this.signs.add(m);
    }
  }

  private paintMarketBoard(): void {
    const board = this.world.children.find((c) => c.userData.marketBoard) as THREE.Mesh | undefined;
    if (!board) return;
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 300;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#1f2b24';
    g.fillRect(0, 0, 512, 300);
    g.strokeStyle = '#6b3f24';
    g.lineWidth = 14;
    g.strokeRect(0, 0, 512, 300);
    g.fillStyle = '#F4F0E6';
    g.font = `42px ${DISPLAY}`;
    g.fillText('Market today', 30, 62);
    g.font = `32px ${BODY}`;
    const rows = this.town?.market ?? [];
    if (!rows.length) g.fillText('prices not loaded', 30, 130);
    rows.slice(0, 4).forEach((m, i) => {
      g.textAlign = 'left';
      g.fillText(m.name, 30, 120 + i * 44);
      g.textAlign = 'right';
      g.fillText(`${(m.price / 100).toFixed(2)} gold`, 482, 120 + i * 44);
    });
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const old = board.material as THREE.MeshBasicMaterial;
    board.material = new THREE.MeshBasicMaterial({ map: tex });
    if (old.map) {
      old.map.dispose();
      old.dispose();
    }
  }

  // ---------------------------------------------------------------- traffic and people
  private buildTraffic(): void {
    const P = this.plan;
    const half = P.size / 2;
    const pitch = P.block + P.road;
    const loops: { x: number; z: number }[][] = [];
    // Rectangular circuits around groups of blocks.
    for (let i = 0; i < 6; i++) {
      const a = 1 + (i % 3);
      const b = 1 + ((i * 2) % 5);
      const x1 = -half + P.road / 2 + (a - 1) * pitch;
      const x2 = -half + P.road / 2 + Math.min(P.blocks, a + 2) * pitch;
      const z1 = -half + P.road / 2 + (b - 1) * pitch;
      const z2 = -half + P.road / 2 + Math.min(P.blocks, b + 2) * pitch;
      const lane = i % 2 ? 1.6 : -1.6;
      loops.push([
        { x: x1 + lane, z: z1 + lane },
        { x: x2 - lane, z: z1 + lane },
        { x: x2 - lane, z: z2 - lane },
        { x: x1 + lane, z: z2 - lane },
      ]);
    }
    loops.forEach((path, i) => {
      for (let k = 0; k < 2; k++) {
        const car = this.makeCar(CARS[(i * 2 + k) % CARS.length]!);
        this.world.add(car);
        this.movers.push({ obj: car, path, t: k * 0.5 + i * 0.13, speed: 7 + (i % 3) * 2, len: perimeter(path) });
      }
    });
    // People on the pavements around a few blocks.
    for (let i = 0; i < 18; i++) {
      const bx = i % P.blocks;
      const bz = Math.floor((i * 3) / 2) % P.blocks;
      const x1 = -half + P.road + bx * pitch - 1.4;
      const z1 = -half + P.road + bz * pitch - 1.4;
      const x2 = x1 + P.block + 2.8;
      const z2 = z1 + P.block + 2.8;
      const path = i % 2 ? [{ x: x1, z: z1 }, { x: x2, z: z1 }, { x: x2, z: z2 }, { x: x1, z: z2 }] : [{ x: x1, z: z2 }, { x: x2, z: z2 }, { x: x2, z: z1 }, { x: x1, z: z1 }];
      const person = this.makePerson(i);
      this.world.add(person);
      this.walkers.push({ obj: person, path, t: (i * 0.37) % 1, speed: 1.3 + (i % 4) * 0.2, len: perimeter(path) });
    }
  }

  private makeCar(color: number): THREE.Group {
    const g = new THREE.Group();
    g.add(box(3.6, 0.8, 1.7, mat(color), 0, 0.7, 0));
    g.add(box(2, 0.7, 1.5, mat(0x1b2733), -0.2, 1.4, 0));
    for (const [x, z] of [[-1.2, -0.85], [1.2, -0.85], [-1.2, 0.85], [1.2, 0.85]] as const) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.3, 10), mat(0x111111));
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(x, 0.35, z);
      g.add(wheel);
    }
    const lights = box(0.1, 0.25, 1.3, mat(0x333333, 0xfff2c0, 0), 1.82, 0.8, 0);
    this.lampHeads.push(lights);
    g.add(lights);
    return g;
  }

  private makePerson(seed: number, scale = 1): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3 * scale, 0.8 * scale, 3, 8), mat(CLOTH[seed % CLOTH.length]!));
    body.position.y = 1.15 * scale;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26 * scale, 10, 8), mat(SKIN[seed % SKIN.length]!));
    head.position.y = 1.95 * scale;
    const legs = box(0.45 * scale, 0.7 * scale, 0.26 * scale, mat(0x2b2f33), 0, 0.35 * scale, 0);
    g.add(body, head, legs);
    return g;
  }

  private makePlayer(): void {
    const g = this.makePerson(3, 1.15);
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.25, 12), mat(COL.lamp, COL.lamp, 0.4));
    hat.position.y = 2.45;
    g.add(hat);
    // "You" marker that stays visible even behind buildings.
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    const c2 = cv.getContext('2d')!;
    c2.fillStyle = '#FFB000';
    c2.strokeStyle = '#14212E';
    c2.lineWidth = 8;
    c2.beginPath();
    c2.moveTo(64, 120);
    c2.lineTo(20, 40);
    c2.arc(64, 44, 44, Math.PI, 0);
    c2.closePath();
    c2.fill();
    c2.stroke();
    c2.fillStyle = '#14212E';
    c2.font = `bold 34px ${BODY}`;
    c2.textAlign = 'center';
    c2.fillText('You', 64, 56);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const pin = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    pin.scale.set(1.8, 1.8, 1);
    pin.position.y = 4;
    pin.renderOrder = 10;
    g.add(pin);
    this.player = g;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.2, 32), new THREE.MeshBasicMaterial({ color: COL.lamp, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2;
    this.world.add(g, this.ring);
  }

  // ---------------------------------------------------------------- input
  private on(t: EventTarget, type: string, fn: EventListener): void {
    t.addEventListener(type, fn);
    this.listeners.push([t, type, fn]);
  }

  private bindInput(): void {
    const typing = () => {
      const a = document.activeElement;
      return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
    };
    this.on(window, 'keydown', (e) => {
      const k = (e as KeyboardEvent).key.toLowerCase();
      if (typing()) return;
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        this.keys.add(k);
        this.target = null;
        if (k.startsWith('arrow')) e.preventDefault();
      }
      if (k === 'e' && this.near && this.opts.walk) this.opts.onEnter?.(this.near);
    });
    this.on(window, 'keyup', (e) => this.keys.delete((e as KeyboardEvent).key.toLowerCase()));
    this.on(window, 'blur', () => this.keys.clear());
    this.on(this.host, 'wheel', (e) => {
      const we = e as WheelEvent;
      we.preventDefault();
      this.zoom = Math.min(2.2, Math.max(0.55, this.zoom * (we.deltaY > 0 ? 1.1 : 0.9)));
    });
    this.on(this.host, 'pointerdown', (e) => {
      if (!this.opts.walk || !this.renderer) return;
      const pe = e as PointerEvent;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((pe.clientX - rect.left) / rect.width) * 2 - 1, -((pe.clientY - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(ndc, this.camera);
      const hit = this.raycaster.intersectObject(this.ground)[0];
      if (hit) this.target = new THREE.Vector3(hit.point.x, 0, hit.point.z);
      this.host.focus();
    });
  }

  enterNearest(): void {
    if (this.near) this.opts.onEnter?.(this.near);
  }

  // ---------------------------------------------------------------- time of day
  private applyTime(): void {
    const hour = this.town ? ((this.town.hour % 24) + 24) % 24 : 21;
    const night = isNight(hour);
    const dusk = isDusk(hour);
    const sky = !this.town ? 0x0b121a : night ? 0x0e1a26 : dusk ? 0x4a3a5a : 0x8fb8d6;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(sky, 90, 260);
    this.hemi.intensity = night ? 0.95 : dusk ? 0.95 : 1.15;
    this.hemi.color.set(night ? 0x8aa0c8 : 0xcfe3f5);
    this.sun.intensity = night ? 0.55 : dusk ? 0.8 : 1.3;
    this.sun.color.set(night ? 0x9fb4ff : dusk ? 0xffb37a : 0xfff1d6);
    const glow = night || dusk ? 1.8 : 0;
    this.lampHeads.forEach((h) => ((h.material as THREE.MeshStandardMaterial).emissiveIntensity = glow));
    this.windowMats.forEach((m) => (m.emissiveIntensity = night ? 1.1 : dusk ? 0.4 : 0));
  }

  // ---------------------------------------------------------------- loop
  private loop = (): void => {
    if (this.disposed || !this.renderer) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    const motion = this.reduced ? 0 : 1;
    for (const m of this.movers) advance(m, dt * motion, true);
    for (const m of this.walkers) {
      advance(m, dt * motion, false);
      m.obj.position.y = Math.abs(Math.sin(t * 7 + m.t * 40)) * 0.08 * motion;
    }

    if (this.opts.walk && this.player) {
      const speed = 9;
      const dir = new THREE.Vector3();
      const k = this.keys;
      if (k.has('w') || k.has('arrowup')) dir.z -= 1;
      if (k.has('s') || k.has('arrowdown')) dir.z += 1;
      if (k.has('a') || k.has('arrowleft')) dir.x -= 1;
      if (k.has('d') || k.has('arrowright')) dir.x += 1;
      if (dir.lengthSq() === 0 && this.target) {
        dir.set(this.target.x - this.pos.x, 0, this.target.z - this.pos.z);
        if (dir.length() < 0.4) {
          this.target = null;
          dir.set(0, 0, 0);
        }
      }
      if (dir.lengthSq() > 0) {
        dir.normalize().multiplyScalar(speed * dt);
        const half = this.plan.size / 2 + 20;
        const nx = Math.max(-half, Math.min(half, this.pos.x + dir.x));
        const nz = Math.max(-half, Math.min(half, this.pos.z + dir.z));
        if (!blocked(this.plan, nx, this.pos.z)) this.pos.x = nx;
        if (!blocked(this.plan, this.pos.x, nz)) this.pos.z = nz;
        this.player.rotation.y = Math.atan2(dir.x, dir.z);
        this.player.position.y = Math.abs(Math.sin(t * 10)) * 0.12 * motion;
      } else {
        this.player.position.y = 0;
      }
      this.player.position.x = this.pos.x;
      this.player.position.z = this.pos.z;
      this.ring!.position.set(this.pos.x, 0.12, this.pos.z);
      (this.ring!.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(t * 4) * 0.25 * motion;
      const near = nearestDoor(this.plan, this.pos.x, this.pos.z);
      if (near !== this.near) {
        this.near = near;
        this.opts.onNear?.(near);
      }
      const z = this.zoom;
      const want = new THREE.Vector3(this.pos.x + 9 * z, 34 * z, this.pos.z + 24 * z);
      this.camera.position.lerp(want, 1 - Math.pow(0.001, dt));
      this.camera.lookAt(this.pos.x, 1.5, this.pos.z);
    } else {
      // Landing fly-over: a slow circle around the market square.
      const a = t * 0.05 * (motion || 0.0001) + 0.6;
      const r = 95 * this.zoom;
      this.camera.position.set(Math.cos(a) * r, 62 * this.zoom, Math.sin(a) * r);
      this.camera.lookAt(0, 0, 0);
    }
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn);
    if (!this.renderer) return;
    this.signs.children.forEach((c) => ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).map?.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.host) this.host.removeChild(this.renderer.domElement);
  }
}

function perimeter(path: { x: number; z: number }[]): number {
  let L = 0;
  for (let i = 0; i < path.length; i++) {
    const a = path[i]!;
    const b = path[(i + 1) % path.length]!;
    L += Math.hypot(b.x - a.x, b.z - a.z);
  }
  return L;
}

function advance(m: Mover, dt: number, car: boolean): void {
  m.t = (m.t + (dt * m.speed) / m.len) % 1;
  let d = m.t * m.len;
  for (let i = 0; i < m.path.length; i++) {
    const a = m.path[i]!;
    const b = m.path[(i + 1) % m.path.length]!;
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    if (d <= seg) {
      const k = d / seg;
      m.obj.position.x = a.x + (b.x - a.x) * k;
      m.obj.position.z = a.z + (b.z - a.z) * k;
      const ang = Math.atan2(b.x - a.x, b.z - a.z);
      m.obj.rotation.y = car ? ang - Math.PI / 2 : ang;
      return;
    }
    d -= seg;
  }
}
