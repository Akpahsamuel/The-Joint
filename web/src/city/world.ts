import * as THREE from 'three';
import { blocked, blocksSegment, cityPlan, farmBarn, farmFences, farmSilo, hotelName, houseTree, marketStalls, nearestDoor, parkTrees, shopName, type BusinessRef, type CityPlan, type Plot } from './layout';
import type { TownJson } from '../chain/reads';
import { isNight, isDusk } from '../stage/model';
import { Figure, PLAYER_LOOK, lookFor } from './figure';
import { walkRoute } from './route';
import { BOX, CAR_LEN, CAR_WIDTH, STOP, WALK, TownSim, axisOf, gridOf, lightGroup, lightState, signalized, type Axis, type Light } from './traffic';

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
const STALL_TYPES = ['grain', 'hops', 'ale', 'mead', 'yams', 'fruit', 'peppers', 'cloth', 'grain', 'hops', 'ale', 'fruit'];
const CARS = [COL.red, COL.blue, 0xffb000, 0xf4f0e6, 0x2e8b57, 0x222831, 0x8a5cf6];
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

const DX = [1, 0, -1, 0];
const DZ = [0, 1, 0, -1];
const LIGHT_COLORS: Record<Light, [number, number]> = {
  red: [0xff3b30, 0x3a1210],
  amber: [0xffb000, 0x3a2a08],
  green: [0x34d399, 0x0f2a1e],
};
const LIGHT_ORDER: Light[] = ['red', 'amber', 'green'];

/** Build one InstancedMesh from a list of transforms. */
function instanced(geo: THREE.BufferGeometry, m: THREE.Material, items: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry?: number }[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, m, Math.max(1, items.length));
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const mtx = new THREE.Matrix4();
  items.forEach((it, i) => {
    e.set(0, it.ry ?? 0, 0);
    q.setFromEuler(e);
    mtx.compose(new THREE.Vector3(it.x, it.y, it.z), q, new THREE.Vector3(it.sx, it.sy, it.sz));
    mesh.setMatrixAt(i, mtx);
  });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

type CarView = { obj: THREE.Group; brake: THREE.Mesh };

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
  private sim: TownSim | null = null;
  private carViews: CarView[] = [];
  private pedViews: Figure[] = [];
  private extras: { fig: Figure; mode: 'idle' | 'chat' | 'serve' | 'browse' }[] = [];
  /** Lens materials by signal group, axis and colour, switched each frame. */
  private lensMats = new Map<string, THREE.MeshBasicMaterial>();
  private brakeOn = new THREE.MeshBasicMaterial({ color: 0xff2a1f });
  private brakeOff = new THREE.MeshBasicMaterial({ color: 0x5a1410 });
  private playerFig: Figure | null = null;
  private pin: THREE.Sprite | null = null;
  /** Buildings currently made see-through because they hide the player, with their real material. */
  private ghosted = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private ghostMats = new Map<THREE.Material, THREE.Material>();
  private moving = false;
  private player: THREE.Group | null = null;
  private ring: THREE.Mesh | null = null;
  private pos = new THREE.Vector3();
  /** Waypoints for a map or ground click. Empty while the player steers with the keys. */
  private path: { x: number; z: number }[] = [];
  /** The clicked point, kept so a blocked step can look for another way through. */
  private goal: { x: number; z: number } | null = null;
  private stuck = 0;
  private repaths = 0;
  private keys = new Set<string>();
  private inputOn = true;
  private yaw = 0;
  private yawTarget = 0;
  private turning = 0;
  private pitch = 1;
  private near: Plot | null = null;
  private plan: CityPlan;
  private town: TownJson | null = null;
  private zoom = 0.8;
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
    if (!opts.walk) this.zoom = 1.15;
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

  /** Walk to a point (from the map or a click on the ground), turning along the streets to get there. */
  walkTo(x: number, z: number): void {
    if (!this.opts.walk) return;
    this.setRoute(x, z);
  }

  private setRoute(x: number, z: number): void {
    this.goal = { x, z };
    this.path = walkRoute(this.plan, { x: this.pos.x, z: this.pos.z }, this.goal);
    this.stuck = 0;
    this.repaths = 0;
  }

  private clearRoute(): void {
    this.path = [];
    this.goal = null;
    this.stuck = 0;
    this.repaths = 0;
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
    this.ghosted.clear();
    this.build();
    if (!hadMine && this.opts.walk && this.plan.plots.find((p) => p.owner === this.opts.me)) {
      this.pos.set(this.plan.spawn.x, 0, this.plan.spawn.z);
    }
    if (this.player) this.world.add(this.player);
    if (this.ring) this.world.add(this.ring);
    this.clearRoute();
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
    const grid = gridOf(P);
    const nearJunction = (v: number) => grid.lines.some((l) => Math.abs(v - l) < STOP + 0.6);
    const marks: Parameters<typeof instanced>[2] = [];
    for (const r of P.roads) {
      const horiz = r.z1 === r.z2;
      const len = horiz ? r.x2 - r.x1 : r.z2 - r.z1;
      const cx = (r.x1 + r.x2) / 2;
      const cz = (r.z1 + r.z2) / 2;
      w.add(box(horiz ? len : r.w + 2.4, 0.06, horiz ? r.w + 2.4 : len, mat(COL.pavement), cx, 0.01, cz));
      w.add(box(horiz ? len : r.w, 0.08, horiz ? r.w : len, mat(COL.road), cx, 0.03, cz));
      for (let s = -len / 2 + 2; s < len / 2; s += 5) {
        const x = horiz ? cx + s : cx;
        const z = horiz ? cz : cz + s;
        if (nearJunction(horiz ? x : z)) continue;
        marks.push({ x, y: 0.08, z, sx: horiz ? 2.2 : 0.18, sy: 0.02, sz: horiz ? 0.18 : 2.2 });
      }
    }
    w.add(instanced(geoBox, mat(COL.mark), marks));
    this.buildCrossings(grid);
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

  /** Zebra crossings on every junction arm, stop lines and signal heads on the four-way junctions. */
  private buildCrossings(grid: ReturnType<typeof gridOf>): void {
    const w = this.world;
    const zebra: Parameters<typeof instanced>[2] = [];
    const stops: Parameters<typeof instanced>[2] = [];
    const poles: Parameters<typeof instanced>[2] = [];
    const heads: Parameters<typeof instanced>[2] = [];
    const lenses = new Map<string, Parameters<typeof instanced>[2]>();
    for (let i = 0; i < grid.n; i++) {
      for (let j = 0; j < grid.n; j++) {
        const bx = grid.lines[i]!;
        const bz = grid.lines[j]!;
        for (let d = 0; d < 4; d++) {
          const ni = i + DX[d]!;
          const nj = j + DZ[d]!;
          if (ni < 0 || nj < 0 || ni >= grid.n || nj >= grid.n) continue;
          // Stripes run along the traffic, laid across the road at WALK from the junction centre.
          for (let k = -3; k <= 3; k++) {
            const lat = k * 0.95;
            zebra.push({ x: bx + DX[d]! * WALK + DZ[d]! * lat, y: 0.085, z: bz + DZ[d]! * WALK + DX[d]! * lat, sx: DX[d] ? 1.5 : 0.5, sy: 0.02, sz: DX[d] ? 0.5 : 1.5 });
          }
        }
        if (!signalized(grid, i, j)) continue;
        const group = lightGroup(i, j);
        for (let d = 0; d < 4; d++) {
          // Approach: cars travelling in direction d arrive from the opposite side.
          const rx = -DZ[d]!;
          const rz = DX[d]!;
          const sx = bx - DX[d]! * STOP;
          const sz = bz - DZ[d]! * STOP;
          stops.push({ x: sx + rx * (BOX / 2), y: 0.085, z: sz + rz * (BOX / 2), sx: DX[d] ? 0.35 : BOX - 0.2, sy: 0.02, sz: DX[d] ? BOX - 0.2 : 0.35 });
          const px = bx - DX[d]! * (STOP + 0.5) + rx * (BOX + 0.9);
          const pz = bz - DZ[d]! * (STOP + 0.5) + rz * (BOX + 0.9);
          const ry = Math.atan2(-DX[d]!, -DZ[d]!);
          poles.push({ x: px, y: 1.6, z: pz, sx: 0.14, sy: 3.2, sz: 0.14 });
          heads.push({ x: px, y: 3.3, z: pz, sx: 0.42, sy: 1.15, sz: 0.34, ry });
          LIGHT_ORDER.forEach((col, k) => {
            const key = `${group}-${axisOf(d)}-${col}`;
            const list = lenses.get(key) ?? [];
            list.push({ x: px - DX[d]! * 0.18, y: 3.68 - k * 0.37, z: pz - DZ[d]! * 0.18, sx: 0.26, sy: 0.26, sz: 0.26, ry });
            lenses.set(key, list);
          });
        }
      }
    }
    w.add(instanced(geoBox, mat(0xeeeeee), zebra));
    w.add(instanced(geoBox, mat(0xeeeeee), stops));
    w.add(instanced(geoBox, mat(0x2b2f33), poles));
    w.add(instanced(geoBox, mat(0x1b1f24), heads));
    const lensGeo = new THREE.SphereGeometry(0.5, 10, 8);
    this.lensMats.clear();
    for (const [key, list] of lenses) {
      const m = new THREE.MeshBasicMaterial({ color: 0x222222 });
      this.lensMats.set(key, m);
      w.add(instanced(lensGeo, m, list));
    }
  }

  /** Switch the signal lenses for the current time. */
  private updateSignals(t: number): void {
    for (const group of [0, 1]) {
      for (const axis of ['ew', 'ns'] as Axis[]) {
        const st = lightState(t, group, axis);
        for (const col of LIGHT_ORDER) {
          const m = this.lensMats.get(`${group}-${axis}-${col}`);
          if (m) m.color.setHex(LIGHT_COLORS[col][st === col ? 0 : 1]);
        }
      }
    }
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
        // Five different designs, picked from the plot's seed, each with its own colours, door and garden.
        const v = p.seed % 5;
        const doorColor = [0x4a3424, 0x2e5d8a, 0x8a2f2f, 0x2f6b3a, 0xe8c36b][(p.seed >> 3) % 5]!;
        const trim = [0xf4f0e6, 0x2b3138, 0xd8c9a6][(p.seed >> 5) % 3]!;
        let bodyW = bw * 0.7;
        let bodyD = bw * 0.6;
        let top = p.h;
        if (v === 0) {
          // Cottage with a hipped roof.
          w.add(box(bodyW, p.h, bodyD, mat(wall), p.x, p.h / 2, p.z));
          const cone = new THREE.Mesh(new THREE.ConeGeometry(bw * 0.55, 2.2, 4), mat(roof));
          cone.rotation.y = Math.PI / 4;
          cone.position.set(p.x, p.h + 1.1, p.z);
          w.add(cone);
        } else if (v === 1) {
          // Gable house: the pointed end faces the street.
          bodyW = bw * 0.62;
          w.add(box(bodyW, p.h, bodyD, mat(wall), p.x, p.h / 2, p.z));
          this.gableRoof(p.x, p.h, p.z, bodyW + 0.5, bodyD + 0.6, 1.9, roof);
          w.add(box(bodyW + 0.5, 0.12, 0.12, mat(trim), p.x, p.h + 0.02, p.z + front * (bodyD / 2 + 0.3)));
        } else if (v === 2) {
          // Two storeys with a flat roof, a balcony and a low wall.
          top = p.h + 2.4;
          bodyD = bw * 0.55;
          w.add(box(bodyW, top, bodyD, mat(wall), p.x, top / 2, p.z));
          w.add(box(bodyW + 0.4, 0.3, bodyD + 0.4, mat(roof), p.x, top + 0.15, p.z));
          w.add(box(bodyW + 0.4, 0.5, 0.15, mat(trim), p.x, top + 0.5, p.z + front * (bodyD / 2 + 0.2)));
          w.add(box(bodyW * 0.8, 0.12, 1.1, mat(trim), p.x, p.h + 0.9, p.z + front * (bodyD / 2 + 0.55)));
          w.add(box(bodyW * 0.8, 0.5, 0.08, mat(0x2b3138), p.x, p.h + 1.2, p.z + front * (bodyD / 2 + 1.05)));
        } else if (v === 3) {
          // L-shape: the main house and a lower wing, each with its own roof.
          w.add(box(bodyW, p.h, bodyD, mat(wall), p.x, p.h / 2, p.z));
          this.gableRoof(p.x, p.h, p.z, bodyW + 0.4, bodyD + 0.4, 1.6, roof);
          const wx = p.x + bodyW / 2 + 0.8;
          w.add(box(1.6, p.h - 1, bodyD * 0.9, mat(wall), wx, (p.h - 1) / 2, p.z - front * 0.5));
          this.gableRoof(wx, p.h - 1, p.z - front * 0.5, 2.0, bodyD * 0.9 + 0.4, 1.2, roof);
        } else {
          // Long bungalow with a porch on posts and a chimney.
          bodyW = bw * 0.8;
          bodyD = bw * 0.5;
          const bh = Math.max(2.8, p.h - 0.7);
          w.add(box(bodyW, bh, bodyD, mat(wall), p.x, bh / 2, p.z));
          this.gableRoof(p.x, bh, p.z, bodyW + 0.6, bodyD + 0.8, 1.3, roof, true);
          const pz = p.z + front * (bodyD / 2 + 0.9);
          w.add(box(3.0, 0.12, 1.8, mat(trim), p.x, 2.55, pz));
          for (const ox of [-1.4, 1.4]) w.add(box(0.14, 2.5, 0.14, mat(trim), p.x + ox, 1.25, pz + front * 0.7));
          top = bh;
        }
        if (p.seed % 2 === 0) w.add(box(0.7, 2.2, 0.7, mat(0x8a5a4a), p.x - bodyW * 0.32, top + 1.4, p.z - front * 0.5)); // chimney
        const dz = p.z + front * (bodyD / 2 + 0.03);
        w.add(box(1.1, 2, 0.1, mat(p.home ? 0x2e8b57 : doorColor), p.x, 1, dz));
        w.add(box(1.5, 0.12, 0.14, mat(trim), p.x, 2.12, dz));
        this.addWindows(p.x, top, dz + front * 0.02, bodyW * 0.95, front);
        // A little front garden: a mailbox and, on some plots, a low hedge or fence.
        w.add(box(0.12, 0.8, 0.12, mat(0x5a3d26), p.x - 1.6, 0.4, p.z + front * (bw * 0.5 - 0.2)));
        w.add(box(0.4, 0.28, 0.3, mat([COL.red, COL.blue, COL.green][p.seed % 3]!), p.x - 1.6, 0.9, p.z + front * (bw * 0.5 - 0.2)));
        if (p.seed % 3 === 0) w.add(box(bodyW + 1.2, 0.5, 0.35, mat(0x3f7d2f), p.x, 0.25, p.z + front * (bw * 0.5 - 0.5)));
        const ht = houseTree(p);
        this.addTree(ht.x, ht.z, ht.k);
        if (p.home) {
          // Yours: a porch light and a sign.
          w.add(box(0.3, 0.3, 0.3, mat(0xffd27a, 0xffb000, 1.4), p.x + 0.9, 2.5, dz + front * 0.2));
          this.addSign('Your home', p.x, top + 0.2, p.z + front * (bodyD / 2 + 1.0), front, 3.6, '#2E8B57', '#F4F0E6');
        }
        break;
      }
      case 'hotel': {
        w.add(box(bw, p.h, bw * 0.8, mat(wall), p.x, p.h / 2, p.z));
        this.addWindows(p.x, p.h, p.z + front * (bw * 0.4 + 0.05), bw * 0.9, front, true);
        w.add(box(bw + 0.4, 0.3, bw * 0.8 + 0.4, mat(roof), p.x, p.h + 0.15, p.z));
        this.addSign(hotelName(p.seed), p.x, p.h - 0.8, p.z + front * (bw * 0.4 + 0.3), front, bw * 0.8, '#14212E', '#FFB000');
        break;
      }
      case 'shop': {
        w.add(box(bw, p.h, bw * 0.7, mat(wall), p.x, p.h / 2, p.z));
        const awn = box(bw, 0.15, 1.6, mat([COL.red, COL.blue, COL.green, 0xffb000][p.seed % 4]!), p.x, 2.6, p.z + front * (bw * 0.35 + 0.8));
        awn.rotation.x = front * 0.25;
        w.add(awn);
        this.addSign(shopName(p.seed), p.x, p.h - 0.55, p.z + front * (bw * 0.35 + 0.08), front, bw * 0.8, '#F4F0E6', '#14212E');
        break;
      }
      case 'park': {
        w.add(box(p.w, 0.08, p.d, mat(0x4f7a3a), p.x, 0.04, p.z));
        // Trees around the edge; the middle is kept clear for the benches and a path.
        for (const t of parkTrees(p)) this.addTree(t.x, t.z, t.k);
        w.add(box(1.2, 0.04, p.d / 2, mat(0xb9a27c), p.x, 0.09, p.z + front * (p.d / 4)));
        break;
      }
      case 'lot': {
        w.add(box(p.w, 0.05, p.d, mat(0x7a6a52), p.x, 0.03, p.z));
        this.addSign('Plot for a new joint', p.x, 1.4, p.z + front * (p.d / 2 - 0.5), front, 5, '#F4F0E6', '#14212E');
        break;
      }
      case 'farm': {
        const owned = !!p.owner;
        const gold = owned ? r(3) > 0.5 : false;
        const cropColor = gold ? 0xd9b84a : owned ? 0x4f9a3a : 0x8a9a55;
        const plantH = owned ? 0.75 : 0.35;
        // Grass all over, a tilled field at the back, a dirt path from the door.
        w.add(box(p.w, 0.06, p.d, mat(0x5f8a3c), p.x, 0.03, p.z));
        w.add(box(p.w - 1.6, 0.1, 5.0, mat(0x4a3424), p.x, 0.07, p.z - front * 2.4));
        w.add(box(1.2, 0.08, p.d / 2 + 0.4, mat(0xb9a27c), p.x, 0.07, p.z + front * (p.d / 4 - 0.4)));
        // Crop rows: a ridge of soil with a plant every 0.55 along it.
        const ridges: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
        const plants: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];
        for (let i = 0; i < 5; i++) {
          const rz = p.z - front * (4.4 - i * 1.0);
          ridges.push({ x: p.x, y: 0.2, z: rz, sx: p.w - 2.2, sy: 0.2, sz: 0.5 });
          for (let n = 0; n < 14; n++) {
            const px = p.x - (p.w - 3) / 2 + n * ((p.w - 3) / 13);
            const k = r(n + i * 14 + 5);
            plants.push({ x: px, y: 0.3 + (plantH * (0.7 + k * 0.5)) / 2, z: rz, sx: gold ? 0.18 : 0.3, sy: plantH * (0.7 + k * 0.5), sz: gold ? 0.18 : 0.3, ry: k * 3 });
          }
        }
        w.add(instanced(geoBox, mat(0x3a2818), ridges));
        w.add(instanced(geoBox, mat(cropColor), plants));
        if (gold) {
          // Grain heads on top of the stalks.
          w.add(instanced(geoBox, mat(0xf0d36a), plants.map((q) => ({ ...q, y: q.y + q.sy / 2 + 0.05, sy: 0.18, sx: 0.26, sz: 0.26 }))));
        }
        // Barn with a pitched roof and a white door, and a grain silo.
        const barn = farmBarn(p);
        w.add(box(3, 2.4, 2.4, mat(0x9a3b2f), barn.x, 1.2, barn.z));
        const sh = new THREE.Shape();
        sh.moveTo(-1.75, 0);
        sh.lineTo(1.75, 0);
        sh.lineTo(0, 1.5);
        sh.closePath();
        const roofGeo = new THREE.ExtrudeGeometry(sh, { depth: 2.7, bevelEnabled: false });
        roofGeo.translate(0, 0, -1.35);
        const roofMesh = new THREE.Mesh(roofGeo, mat(0x5a3d26));
        roofMesh.position.set(barn.x, 2.4, barn.z);
        w.add(roofMesh);
        w.add(box(1.0, 1.6, 0.1, mat(0xf4f0e6), barn.x, 0.8, barn.z + front * 1.22));
        w.add(box(1.1, 0.12, 0.12, mat(0x9a3b2f), barn.x, 0.8, barn.z + front * 1.27));
        const silo = farmSilo(p);
        w.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 3.8, 14), mat(0xcfd4d8)).translateX(silo.x).translateY(1.9).translateZ(silo.z));
        w.add(new THREE.Mesh(new THREE.SphereGeometry(0.92, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x8a949c)).translateX(silo.x).translateY(3.8).translateZ(silo.z));
        // Hay bales, a scarecrow and a fence round the back and sides.
        for (let i = 0; i < 2; i++) {
          const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.9, 12), mat(0xd8b45a));
          bale.rotation.z = Math.PI / 2;
          bale.position.set(p.x - 1.6 - i * 1.0, 0.45, p.z + front * 3.7);
          w.add(bale);
        }
        w.add(box(0.1, 1.5, 0.1, mat(0x5a3d26), p.x + 1.8, 0.8, p.z - front * 1.4));
        w.add(box(1.0, 0.1, 0.1, mat(0x5a3d26), p.x + 1.8, 1.25, p.z - front * 1.4));
        w.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), mat(0xe8c98a)).translateX(p.x + 1.8).translateY(1.7).translateZ(p.z - front * 1.4));
        w.add(box(0.5, 0.1, 0.5, mat(0x6b4426), p.x + 1.8, 1.92, p.z - front * 1.4));
        const posts: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
        const rails: { x: number; y: number; z: number; sx: number; sy: number; sz: number }[] = [];
        for (const f of farmFences(p)) {
          rails.push({ x: f.x, y: 0.7, z: f.z, sx: f.hx * 2, sy: 0.1, sz: f.hz * 2 });
          const alongX = f.hx > f.hz;
          const n = Math.round((alongX ? f.hx : f.hz) * 2 / 1.4);
          for (let k = 0; k <= n; k++) {
            const t = -1 + (2 * k) / n;
            posts.push({ x: alongX ? f.x + t * f.hx : f.x, y: 0.5, z: alongX ? f.z : f.z + t * f.hz, sx: 0.16, sy: 1.0, sz: 0.16 });
          }
        }
        w.add(instanced(geoBox, mat(0x8a5a33), posts));
        w.add(instanced(geoBox, mat(0xb98b52), rails));
        if (p.name) {
          this.addSign(`${p.name} farm`, p.x, 3.2, p.z + front * (p.d / 2 - 0.4), front, 6, '#2E8B57', '#F4F0E6');
          w.add(box(0.15, 3.2, 0.15, mat(0x5a3d26), p.x - 3.0, 1.6, p.z + front * (p.d / 2 - 0.5)));
          w.add(box(0.15, 3.2, 0.15, mat(0x5a3d26), p.x + 3.0, 1.6, p.z + front * (p.d / 2 - 0.5)));
        }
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
        marketStalls(p).forEach(({ x: sx, z: sz }, n) => {
          const i = Math.floor(n / 3);
          const j = n % 3;
          w.add(box(2.6, 1, 1.4, mat(0x6b3f24), sx, 0.5, sz));
          const t = box(3.2, 0.12, 2.2, mat(tarp[(i + j) % 4]!), sx, 2.4, sz);
          t.rotation.z = 0.12;
          w.add(t);
          for (const ox of [-1.4, 1.4]) w.add(box(0.1, 2.4, 0.1, mat(0x444444), sx + ox, 1.2, sz));
          this.stockStall(STALL_TYPES[n % STALL_TYPES.length]!, sx, sz, n);
        });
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

  /** Goods on a market stall counter, so no stall is ever empty. The first four are the game's own goods. */
  private stockStall(type: string, sx: number, sz: number, n: number): void {
    const w = this.world;
    const top = 1.05;
    const sphere = (r: number, c: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mat(c));
      m.position.set(x, y, z);
      w.add(m);
    };
    const barrel = (c: number, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.6, 12), mat(c));
      m.position.set(x, top + 0.3, z);
      w.add(m);
      w.add(box(0.66, 0.06, 0.66, mat(0x2b2f33), x, top + 0.32, z));
    };
    const label = { grain: 'Grain', hops: 'Hops', ale: 'Ale', mead: 'Mead', yams: 'Yams', fruit: 'Fruit', peppers: 'Peppers', cloth: 'Cloth' }[type]!;
    this.addSign(label, sx, 1.95, sz + 0.72, 1, 1.9, '#F4F0E6', '#14212E');
    switch (type) {
      case 'grain':
        for (let i = 0; i < 3; i++) w.add(box(0.62, 0.5, 0.45, mat(0xd8c28a), sx - 0.8 + i * 0.8, top + 0.25, sz));
        w.add(box(0.62, 0.45, 0.45, mat(0xcdb67a), sx - 0.4, top + 0.72, sz));
        break;
      case 'hops':
        for (let i = 0; i < 5; i++) w.add(box(0.26, 0.5 + (i % 2) * 0.15, 0.26, mat(i % 2 ? 0x6a9a3a : 0x7fae45), sx - 1 + i * 0.5, top + 0.3, sz));
        break;
      case 'ale':
        barrel(0x8a5a2b, sx - 0.7, sz);
        barrel(0x7a4c22, sx, sz);
        for (let i = 0; i < 3; i++) w.add(box(0.14, 0.4, 0.14, mat(0xe8a317), sx + 0.6 + i * 0.22, top + 0.2, sz));
        break;
      case 'mead':
        for (let i = 0; i < 4; i++) {
          const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.4, 10), mat(i % 2 ? 0xf0c040 : 0xe0a830));
          jar.position.set(sx - 0.9 + i * 0.6, top + 0.2, sz);
          w.add(jar);
        }
        break;
      case 'yams':
        for (let i = 0; i < 6; i++) {
          const y = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.55, 7), mat(0x8a5a3a));
          y.rotation.z = Math.PI / 2 + (i % 3) * 0.2;
          y.position.set(sx - 0.7 + (i % 3) * 0.7, top + 0.12 + Math.floor(i / 3) * 0.2, sz + (i % 2) * 0.15);
          w.add(y);
        }
        break;
      case 'fruit':
        for (let i = 0; i < 2; i++) {
          w.add(box(0.9, 0.25, 0.7, mat(0xb98b52), sx - 0.6 + i * 1.2, top + 0.12, sz));
          for (let k = 0; k < 4; k++) sphere(0.15, [0xd62839, 0xf59e0b, 0xe8c36b, 0x6a9a3a][(k + i + n) % 4]!, sx - 0.85 + i * 1.2 + (k % 2) * 0.3, top + 0.35, sz - 0.15 + Math.floor(k / 2) * 0.3);
        }
        break;
      case 'peppers':
        for (let i = 0; i < 3; i++) {
          w.add(box(0.7, 0.2, 0.55, mat(0xc9a06a), sx - 0.8 + i * 0.8, top + 0.1, sz));
          for (let k = 0; k < 4; k++) sphere(0.1, [0xd62839, 0x2e8b57, 0xf59e0b][(k + i) % 3]!, sx - 0.95 + i * 0.8 + (k % 2) * 0.3, top + 0.28, sz - 0.12 + Math.floor(k / 2) * 0.25);
        }
        break;
      default:
        // Cloth: folded bolts in bright colours.
        for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) w.add(box(0.7, 0.14, 0.45, mat([0xd62839, 0x3a86ff, 0xf59e0b, 0x2e8b57, 0x8a5cf6][(i + k * 2 + n) % 5]!), sx - 0.9 + i * 0.6, top + 0.08 + k * 0.16, sz));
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

  /** A pitched roof whose ridge runs front to back, sitting on a wall top at height y. */
  private gableRoof(x: number, y: number, z: number, width: number, depth: number, rise: number, color: number, _long = false): void {
    const sh = new THREE.Shape();
    sh.moveTo(-width / 2, 0);
    sh.lineTo(width / 2, 0);
    sh.lineTo(0, rise);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false });
    g.translate(0, 0, -depth / 2);
    const m = new THREE.Mesh(g, mat(color));
    m.position.set(x, y, z);
    this.world.add(m);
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
    const prevT = this.sim?.t ?? 0;
    const prevHour = this.sim?.hour ?? 21;
    this.sim = new TownSim(P, { cars: 20, peds: 60 });
    this.sim.t = prevT;
    this.sim.hour = prevHour;
    this.carViews = this.sim.cars.map((_c, i) => {
      const view = this.makeCar(CARS[(i * 3 + 1) % CARS.length]!);
      this.world.add(view.obj);
      return view;
    });
    this.pedViews = this.sim.peds.map((p) => {
      const fig = new Figure(lookFor(p.id + 1), { seed: p.id });
      this.world.add(fig.root);
      return fig;
    });
    // Park benches where people sit.
    for (const b of this.sim.benches) {
      const g = new THREE.Group();
      g.add(box(1.7, 0.1, 0.55, mat(0x8a5a2b), 0, 0.5, 0));
      g.add(box(1.7, 0.5, 0.08, mat(0x8a5a2b), 0, 0.8, -0.27));
      for (const x of [-0.7, 0.7]) g.add(box(0.1, 0.5, 0.45, mat(0x2b2f33), x, 0.25, 0));
      g.position.set(b.x, 0, b.z);
      g.rotation.y = Math.atan2(b.face.x, b.face.z);
      this.world.add(g);
    }
    // Market life: stall keepers behind their stalls and neighbours chatting by the price board.
    this.extras = [];
    const market = P.plots.find((p) => p.kind === 'market');
    if (market) {
      let seed = 900;
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 3; j++) {
          const fig = new Figure(lookFor(seed++), { seed });
          fig.root.position.set(market.x - 6 + i * 4, 0, market.z - 5 + j * 5 - 1.1);
          this.world.add(fig.root);
          this.extras.push({ fig, mode: 'serve' });
          // A shopper at most stalls, looking over the goods or haggling with the keeper.
          if ((i * 3 + j) % 3 !== 2) {
            const cust = new Figure(lookFor(seed++), { seed });
            cust.root.position.set(market.x - 6 + i * 4 + ((i + j) % 2 ? 0.6 : -0.6), 0, market.z - 5 + j * 5 + 1.35);
            cust.root.rotation.y = Math.PI;
            this.world.add(cust.root);
            this.extras.push({ fig: cust, mode: (i + j) % 2 ? 'chat' : 'browse' });
          }
        }
      }
      for (const [dx, dz, face] of [[1.2, 7.6, -1], [2.4, 7.6, 1], [-1.5, 3, -1], [-0.3, 3, 1]] as const) {
        const fig = new Figure(lookFor(seed++), { seed });
        fig.root.position.set(market.x + dx, 0, market.z + dz);
        fig.root.rotation.y = face * (Math.PI / 2);
        this.world.add(fig.root);
        this.extras.push({ fig, mode: 'chat' });
      }
    }
  }

  private makeCar(color: number): CarView {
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
    const brake = new THREE.Mesh(geoBox, this.brakeOff);
    brake.scale.set(0.08, 0.22, 1.3);
    brake.position.set(-1.82, 0.8, 0);
    g.add(brake);
    return { obj: g, brake };
  }

  private makePlayer(): void {
    const fig = new Figure(PLAYER_LOOK, { outline: true, seed: 3 });
    this.playerFig = fig;
    const g = fig.root;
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
    pin.userData.pin = true;
    this.pin = pin;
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
      if (typing() || !this.inputOn) return;
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        this.keys.add(k);
        this.clearRoute();
        if (k.startsWith('arrow')) e.preventDefault();
      }
      if (k === 'e' && this.near && this.opts.walk) this.opts.onEnter?.(this.near);
    });
    this.on(window, 'keyup', (e) => this.keys.delete((e as KeyboardEvent).key.toLowerCase()));
    this.on(window, 'blur', () => this.keys.clear());
    this.on(this.host, 'wheel', (e) => {
      const we = e as WheelEvent;
      we.preventDefault();
      this.zoom = Math.min(2.2, Math.max(0.35, this.zoom * (we.deltaY > 0 ? 1.1 : 0.9)));
    });
    // Drag to look round: sideways spins the whole town, up and down tilts it. A short click still walks.
    let down: { x: number; y: number; id: number } | null = null;
    let dragged = false;
    this.on(this.host, 'pointerdown', (e) => {
      if (!this.renderer || !this.inputOn) return;
      const pe = e as PointerEvent;
      down = { x: pe.clientX, y: pe.clientY, id: pe.pointerId };
      dragged = pe.button !== 0; // right and middle buttons only ever look round
      this.host.focus();
      try {
        this.host.setPointerCapture(pe.pointerId);
      } catch {
        /* not every environment supports capture */
      }
    });
    this.on(this.host, 'pointermove', (e) => {
      const pe = e as PointerEvent;
      if (!down || pe.pointerId !== down.id) return;
      const dx = pe.clientX - down.x;
      const dy = pe.clientY - down.y;
      if (!dragged && Math.hypot(dx, dy) < 6) return;
      dragged = true;
      this.yawTarget -= dx * 0.008;
      this.pitch = Math.min(1.7, Math.max(0.4, this.pitch + dy * 0.004));
      down.x = pe.clientX;
      down.y = pe.clientY;
    });
    const release = (e: Event) => {
      const pe = e as PointerEvent;
      if (!down || pe.pointerId !== down.id) return;
      const wasClick = !dragged && pe.type === 'pointerup';
      down = null;
      if (!wasClick || !this.opts.walk || !this.renderer) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((pe.clientX - rect.left) / rect.width) * 2 - 1, -((pe.clientY - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(ndc, this.camera);
      const hit = this.raycaster.intersectObject(this.ground)[0];
      if (hit) this.setRoute(hit.point.x, hit.point.z);
    };
    this.on(this.host, 'pointerup', release);
    this.on(this.host, 'pointercancel', release);
    this.on(this.host, 'contextmenu', (e) => e.preventDefault());
  }

  /** Put the player at the door of their own business. False when they do not have one on the map. */
  goToMine(): boolean {
    const mine = this.plan.plots.find((p) => p.owner && p.owner === this.opts.me);
    if (!mine || !this.opts.walk) return false;
    this.pos.set(mine.door.x, 0, mine.door.z);
    this.clearRoute();
    return true;
  }

  /** Keep turning the view while a key or button is held: -1 left, 1 right, 0 stop. A full circle takes about three seconds. */
  setTurning(dir: -1 | 0 | 1): void {
    this.turning = dir;
  }

  /** Turn the camera a quarter-eighth of a circle (45 degrees) so you can see round buildings. */
  rotate(dir: -1 | 1): void {
    this.yawTarget += (dir * Math.PI) / 4;
  }

  /** Put the player at the door of their own home. False when the town has no home plot for them. */
  goToHome(): boolean {
    const home = this.plan.plots.find((p) => p.home);
    if (!home || !this.opts.walk) return false;
    this.pos.set(home.door.x, 0, home.door.z);
    this.clearRoute();
    return true;
  }

  /** Turn walking and the E key off while the player is inside a building, so only one character moves. */
  setInputEnabled(on: boolean): void {
    this.inputOn = on;
    if (!on) {
      this.keys.clear();
      this.clearRoute();
    }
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

  /** Make any building between the camera and the player see-through, and restore the rest. */
  private updateOcclusion(): void {
    const head = new THREE.Vector3(this.pos.x, 1.2, this.pos.z);
    const from = this.camera.position;
    const dir = head.clone().sub(from);
    const dist = dir.length();
    this.raycaster.set(from, dir.normalize());
    this.raycaster.far = dist - 0.5;
    const hits = new Set<THREE.Mesh>();
    for (const h of this.raycaster.intersectObjects(this.world.children, false)) {
      const m = h.object as THREE.Mesh;
      if (!(m as THREE.Mesh).isMesh || m === this.ground || (m as unknown as THREE.InstancedMesh).isInstancedMesh) continue;
      hits.add(m);
    }
    this.raycaster.far = Infinity;
    for (const [m, orig] of this.ghosted) {
      if (!hits.has(m)) {
        m.material = orig;
        this.ghosted.delete(m);
      }
    }
    for (const m of hits) {
      if (this.ghosted.has(m)) continue;
      const orig = m.material as THREE.Material;
      let ghost = this.ghostMats.get(orig);
      if (!ghost) {
        ghost = orig.clone();
        ghost.transparent = true;
        ghost.opacity = 0.22;
        ghost.depthWrite = false;
        this.ghostMats.set(orig, ghost);
      }
      this.ghosted.set(m, orig);
      m.material = ghost;
    }
  }

  /**
   * True when stepping to (x, z) would put the player into a car. A car that has already driven onto the
   * player never traps them: only a move from clear ground into a car is refused.
   */
  private hitsCar(x: number, z: number): boolean {
    const cars = this.sim?.cars;
    if (!cars) return false;
    const inside = (c: { x: number; z: number; hx: number; hz: number }, px: number, pz: number): boolean => {
      const dx = px - c.x;
      const dz = pz - c.z;
      const along = dx * c.hx + dz * c.hz;
      const side = -dx * c.hz + dz * c.hx;
      return Math.abs(along) < CAR_LEN / 2 + 0.35 && Math.abs(side) < CAR_WIDTH / 2 + 0.35;
    };
    for (const c of cars) {
      if (inside(c, x, z) && !inside(c, this.pos.x, this.pos.z)) return true;
    }
    return false;
  }

  /** Move the cars and people, then copy their state to the 3D objects. */
  private stepStreet(dt: number, t: number): void {
    const sim = this.sim;
    if (!sim) return;
    if (this.town) sim.hour = ((this.town.hour % 24) + 24) % 24;
    sim.step(dt, this.opts.walk && this.player ? { x: this.pos.x, z: this.pos.z } : null);
    this.updateSignals(sim.t);
    sim.cars.forEach((c, i) => {
      const v = this.carViews[i];
      if (!v) return;
      v.obj.position.set(c.x, 0, c.z);
      v.obj.rotation.y = Math.atan2(c.hx, c.hz) - Math.PI / 2;
      v.brake.material = c.braking ? this.brakeOn : this.brakeOff;
    });
    sim.peds.forEach((p, i) => {
      const fig = this.pedViews[i];
      if (!fig) return;
      fig.root.visible = p.visible;
      if (!p.visible) return;
      fig.root.position.set(p.x, 0, p.z);
      fig.root.rotation.y = Math.atan2(p.hx, p.hz);
      if (p.mode === 'sit') fig.root.position.y = 0.55 - fig.seatHeight();
      fig.animate(t, p.mode === 'walk' ? 'walk' : p.mode === 'sit' ? 'sit' : p.mode === 'browse' ? 'browse' : 'idle', p.speed / 1.4);
    });
    for (const e of this.extras) e.fig.animate(t, e.mode);
  }

  // ---------------------------------------------------------------- loop
  private loop = (): void => {
    if (this.disposed || !this.renderer) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    const motion = this.reduced ? 0 : 1;
    this.stepStreet(dt * motion, t * motion);

    if (this.opts.walk && this.player) {
      const speed = 9;
      const dir = new THREE.Vector3();
      const k = this.keys;
      let keyed = false;
      if (k.has('w') || k.has('arrowup')) dir.z -= 1;
      if (k.has('s') || k.has('arrowdown')) dir.z += 1;
      if (k.has('a') || k.has('arrowleft')) dir.x -= 1;
      if (k.has('d') || k.has('arrowright')) dir.x += 1;
      if (dir.lengthSq() > 0) {
        keyed = true;
        this.clearRoute();
        // Keys are relative to the screen, so they follow the camera as it turns.
        const c = Math.cos(this.yaw);
        const sn = Math.sin(this.yaw);
        dir.set(dir.x * c + dir.z * sn, 0, -dir.x * sn + dir.z * c);
      } else if (this.path.length) {
        // Follow the next corner, and skip any the player has already reached.
        for (let n = 0; n < 4 && this.path.length; n++) {
          const wp = this.path[0]!;
          dir.set(wp.x - this.pos.x, 0, wp.z - this.pos.z);
          if (dir.length() >= 0.45) break;
          this.path.shift();
          dir.set(0, 0, 0);
        }
        if (!this.path.length) this.goal = null;
      }
      if (dir.lengthSq() > 0) {
        const dist = dir.length();
        let pace = speed;
        if (keyed) {
          this.player.rotation.y = Math.atan2(dir.x, dir.z);
        } else {
          // Turn to face the street ahead before walking hard into the new direction.
          const want = Math.atan2(dir.x, dir.z);
          const delta = Math.atan2(Math.sin(want - this.player.rotation.y), Math.cos(want - this.player.rotation.y));
          const maxTurn = 10 * dt;
          this.player.rotation.y += Math.max(-maxTurn, Math.min(maxTurn, delta));
          if (Math.abs(delta) > 0.7) pace = speed * 0.35;
        }
        const step = Math.min(pace * dt, dist);
        dir.multiplyScalar(step / dist);
        const half = this.plan.size / 2 + 20;
        const nx = Math.max(-half, Math.min(half, this.pos.x + dir.x));
        const nz = Math.max(-half, Math.min(half, this.pos.z + dir.z));
        const ox = this.pos.x;
        const oz = this.pos.z;
        // A cleared route is a straight step. Take it whole so a corner is not clipped by sliding one axis at a time.
        const direct = !keyed && !blocksSegment(this.plan, ox, oz, nx, nz) && !this.hitsCar(nx, nz);
        const wallX = !direct && !!blocked(this.plan, nx, this.pos.z);
        const wallZ = !direct && !!blocked(this.plan, this.pos.x, nz);
        if (direct) {
          this.pos.x = nx;
          this.pos.z = nz;
        } else {
          if (!wallX && !this.hitsCar(nx, this.pos.z)) this.pos.x = nx;
          if (!wallZ && !this.hitsCar(this.pos.x, nz)) this.pos.z = nz;
        }
        const moved = this.pos.x !== ox || this.pos.z !== oz;
        this.moving = moved;
        // A building in the way means the route is stale. Look again, then stop rather than grind into it.
        if (!keyed && this.path.length && !moved && wallX && wallZ) {
          this.stuck += dt;
          if (this.stuck > 0.6) {
            this.stuck = 0;
            if (this.goal && this.repaths < 2) {
              this.repaths++;
              this.path = walkRoute(this.plan, { x: this.pos.x, z: this.pos.z }, this.goal);
            } else this.clearRoute();
          }
        } else if (moved) this.stuck = 0;
      } else {
        this.moving = false;
      }
      // Standing still: fidget, and give a friendly wave for 2 seconds in every 10.
      const waving = !this.moving && !this.reduced && t % 10 > 8;
      this.playerFig?.animate(t * motion, this.moving ? 'walk' : waving ? 'wave' : 'idle', 1.7);
      if (this.pin) {
        // Keep the "You" pin a steady size on screen as the camera zooms.
        const k = Math.min(1.6, Math.max(0.45, this.zoom * 1.3));
        this.pin.scale.set(1.8 * k, 1.8 * k, 1);
        this.pin.position.y = 2.3 + 1.4 * k;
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
      this.yawTarget += this.turning * 2.2 * dt;
      this.yaw += (this.yawTarget - this.yaw) * Math.min(1, dt * 9);
      const oc = Math.cos(this.yaw);
      const os = Math.sin(this.yaw);
      const want = new THREE.Vector3(this.pos.x + (9 * oc + 24 * os) * z, 34 * z * this.pitch, this.pos.z + (-9 * os + 24 * oc) * z);
      this.camera.position.lerp(want, 1 - Math.pow(0.001, dt));
      this.camera.lookAt(this.pos.x, 1.5, this.pos.z);
      this.updateOcclusion();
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
