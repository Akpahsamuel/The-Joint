import * as THREE from 'three';
import { Figure, PLAYER_LOOK, lookFor, type Mode } from '../city/figure';
import { hotelName, shopName } from '../city/layout';
import type { TavernJson } from '../chain/reads';
import { farmGrowth, isDusk, isNight, sceneModel, sellPick, townFarmUnitCg, type StageData } from './model';

/**
 * Cutaway interiors for the scenery buildings: neighbourhood shops, homes and hotel lobbies.
 * Original low-poly art. These rooms are set dressing, not chain data, and the caption says so.
 * Every shop type (eatery, phone stall, barber, provisions, tailor, pharmacy) has its own furniture.
 */

/** 'joint' and 'farm' are real, chain-driven scenes (a bar room, a field with a barn) (your own joint, or one you visit); the rest are scenery. */
export type RoomKind = 'shop' | 'house' | 'hotel' | 'joint' | 'farm';
export type RoomOpts = {
  kind: RoomKind;
  seed: number;
  district: string;
  /** The player's own home: a house with a bed to sleep in. */
  home?: boolean;
  /** True in the player's own farm or joint: the work stations are live. Visitors can only walk about. */
  actions?: boolean;
  /** The player pressed E at a work station (harvest, seeds, sell, brew). */
  onStation?: (id: string) => void;
  /** What E would do right here, or null when nothing is in reach. */
  onPrompt?: (text: string | null) => void;
  /** The player pressed E at the door. */
  onLeave?: () => void;
};

type Rect = { x0: number; x1: number; z0: number; z1: number };
type Bobber = { fig: Figure; mode: Mode };
type Talker = { b: Bobber; lift: number; standing: boolean; bubble: THREE.Mesh };
type Pair = { talkers: Talker[]; lines: string[]; period: number; offset: number };
type Shopper = {
  b: Bobber;
  path: { x: number; z: number }[];
  buy: number;
  seg: number;
  px: number;
  pz: number;
  phase: 0 | 1;
  tBuy: number;
  wait: number;
  item: THREE.Mesh;
  keeper: { x: number; z: number };
  said: number;
  lines: [string, string];
  once: boolean;
};
type Station = { id: string; x: number; z: number; reach: number; label: string; marker: THREE.Object3D | null };

type Mat = THREE.MeshStandardMaterial;
const mat = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): Mat =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.04, flatShading: true, ...extra });
const glowMat = (color: number, k = 1.4): Mat => mat(0x101820, { emissive: new THREE.Color(color), emissiveIntensity: k });

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return mesh;
}
function cyl(rt: number, rb: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 14): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  mesh.position.set(x, y, z);
  return mesh;
}
function ball(r: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), m);
  mesh.position.set(x, y, z);
  return mesh;
}
function labelTexture(text: string, bg: string, fg: string, w = 768, h = 140): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 6;
  g.strokeRect(10, 10, w - 20, h - 20);
  g.fillStyle = fg;
  g.font = '64px "Alfa Slab One", Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4, w - 60);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const WOOD = 0x8a5a33;
const WOOD_LIGHT = 0xc08a55;
const WALLS = [0xe8d9b5, 0xd9e4d3, 0xe7c9c0, 0xc9d8e6, 0xf0e2a8];
const GOODS = [0xd62839, 0xf59e0b, 0x2e8b57, 0x3a86ff, 0xf4f0e6, 0x8a5cf6, 0xe8c36b];

/** Small talk. Each script is a conversation, alternating between the people in a pair. Nothing here is a game fact or an income promise. */
const TALK = {
  shop: [
    ['Morning! Anything fresh today?', 'All of it came in an hour ago.', 'Two of those, please.', 'Good choice. Pay on your way out.', 'I will tell my people you have stock.', 'Ha, tell them to come early!'],
    ['Did you see the market board?', 'Grain moved again this morning.', 'The Town Farm pays less, though.', 'Then sell to the joints.', 'Fair. I will walk over now.', 'Mind the cars on the road!'],
    ['How is the joint doing?', 'Quiet until the evening crowd.', 'They say the season pot is up.', 'Only for the best-run places.', 'Come and try our new ale.', 'Ha, I might just do that.'],
  ],
  hotel: [
    ['Welcome! Are you checking in?', 'Yes, just for one night.', 'Room twelve, third floor.', 'Is breakfast included?', 'Of course, from seven.', 'Wonderful, thank you.'],
    ['I heard a new joint opened.', 'Which one? Near the station?', 'Yes. Good music, cold drinks.', 'I should go tonight.', 'Take the evening bus.', 'Maybe I will.'],
  ],
  house: [
    ['Turn the sound up a little.', 'It is the same match again.', 'Dinner in ten minutes.', 'Then I am staying right here.', 'Did you call your sister?', 'Tomorrow. She is busy.'],
    ['Look who is on the news.', 'That is the mayor of the market!', 'He talks a lot.', 'He also fixes the roads.', 'True. Pass the groundnuts.', 'Here. Do not finish them.'],
  ],
  table: [
    ['Did you try the new brew?', 'Too strong for me!', 'The season pot keeps growing.', 'Who is top of the board?', 'One more round?', 'Go on then.'],
    ['This place is lively tonight.', 'The crew is working hard.', 'Tip the barmaid well.', 'I always do.', 'Same time tomorrow?', 'If the road is clear.'],
  ],
  crew: ['What can I get you?', 'Fresh ale, just poured.', 'Mind the step, please.', 'Thanks for coming in!'],
  farmer: ['Good soil this year.', 'Mind the seedlings!', 'Harvest soon?', 'Joints need grain and hops.', 'Fine weather today.'],
};

/** Short caption shown over the interior: what this place is, and that it is scenery. */
export function roomCaption(o: RoomOpts): { title: string; blurb: string } {
  if (o.kind === 'shop') {
    const name = shopName(o.seed);
    return { title: name, blurb: `A neighbourhood shop in ${o.district}. Scenery for now: only joints, farms and the market are on chain.` };
  }
  if (o.kind === 'hotel') {
    return { title: hotelName(o.seed), blurb: `A hotel lobby in ${o.district}. Scenery for now: hotels are not part of the on-chain game.` };
  }
  if (o.home) return { title: 'Your home', blurb: 'Your place in town. Go to the bed and press E to sleep. It is only a rest: game time keeps running and nothing on chain changes.' };
  return { title: 'Somebody’s home', blurb: `A home in ${o.district}. Scenery for now: villagers you hire come from homes like this.` };
}

export class RoomStage {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private bobbers: { fig: Figure; mode: Mode }[] = [];
  private raf = 0;
  private disposed = false;
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private ro: ResizeObserver | null = null;
  private clock = new THREE.Clock();
  private wall: number;
  private dyn = new THREE.Group();
  private dynBobbers: { fig: Figure; mode: Mode }[] = [];
  private lamp!: THREE.PointLight;
  private jarFill: THREE.Mesh | null = null;
  private farmer: { fig: Figure; fromX: number; toX: number; z: number } | null = null;
  private sway: THREE.Object3D[] = [];
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private rnd: () => number;
  private pl: { fig: Figure; x: number; z: number; moving: boolean } | null = null;
  private keys = new Set<string>();
  private target: { x: number; z: number } | null = null;
  private solids: Rect[] = [];
  private bounds: Rect = { x0: -5, x1: 5.2, z0: -3.7, z1: 3.8 };
  private stations: Station[] = [];
  private lastPrompt: string | null | undefined = undefined;
  private lastFrame = performance.now();
  private t0 = performance.now();
  private offInput: (() => void)[] = [];
  private camBase = new THREE.Vector3(8.2, 6.4, 11.7);
  private camLook = new THREE.Vector3(0, 1.0, -0.2);
  private yaw = 0;
  private yawT = 0;
  private turning = 0;
  private pitch = 1;
  private wallBack: THREE.Mesh | null = null;
  private wallLeft: THREE.Mesh | null = null;
  private pairs: Pair[] = [];
  private dynPairs: Pair[] = [];
  private bubbleTex = new Map<string, THREE.CanvasTexture>();
  private sleep: { t: number } | null = null;
  private sleepBase = { hemi: 0.85, sun: 0.7, lamp: 20 };
  private note: { text: string; until: number } | null = null;
  private zzz: THREE.Mesh | null = null;
  private busyBubble: THREE.Mesh | null = null;
  private busyText: string | null = null;
  private shoppers: Shopper[] = [];
  private says: { mesh: THREE.Mesh; until: number }[] = [];
  private youRing: THREE.Mesh | null = null;
  private raycaster = new THREE.Raycaster();
  private floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(private readonly host: HTMLElement, private readonly o: RoomOpts) {
    this.wall = WALLS[o.seed % WALLS.length]!;
    let s = (o.seed * 2654435761) >>> 0 || 1;
    this.rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      this.disposed = true;
      host.dataset.webgl = 'off';
      host.textContent = 'The 3D rooms need WebGL, which this browser has turned off.';
      return;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.innerHTML = '';
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-hidden', 'true');

    this.scene.background = new THREE.Color(0x0e151c);
    this.hemi = new THREE.HemisphereLight(0xfff1d6, 0x2a1d12, 0.85);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffe2b0, 0.7);
    this.sun.position.set(6, 10, 8);
    this.scene.add(this.sun);
    this.lamp = new THREE.PointLight(0xffc56b, 24, 22, 1.3);
    this.lamp.position.set(0, 3.3, 0.5);
    this.scene.add(this.lamp, this.dyn);

    this.applyCamera(1);

    if (o.kind !== 'farm') this.buildShell();
    if (o.kind === 'farm') this.buildFarmStatic();
    else if (o.kind === 'shop') this.buildShop();
    else if (o.kind === 'house') this.buildHouse();
    else if (o.kind === 'hotel') this.buildHotel();
    else this.buildJointStatic();
    this.setupPlay();
    this.resize();
    if (typeof ResizeObserver === 'function') {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(host);
    }
    this.loop();
  }

  private resize(): void {
    if (!this.renderer) return;
    const w = Math.max(this.host.clientWidth, 320);
    const h = Math.max(this.host.clientHeight, 180);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    const aspect = w / h;
    const view = this.o.kind === 'farm' ? 15 : 11.5;
    this.camera.left = (-view * aspect) / 2;
    this.camera.right = (view * aspect) / 2;
    this.camera.top = view / 2;
    this.camera.bottom = -view / 2;
    this.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ shared pieces
  private add<T extends THREE.Object3D>(o: T): T {
    this.scene.add(o);
    return o;
  }

  private person(seed: number, x: number, z: number, o: { mode?: Mode; rot?: number; seatY?: number } = {}): Bobber {
    const fig = new Figure(lookFor(this.o.seed * 7 + seed), { scale: 0.86, outline: true, seed });
    const g = fig.root;
    g.position.set(x, o.seatY !== undefined ? o.seatY - 0.02 - fig.seatHeight() : 0.1, z);
    g.rotation.y = o.rot ?? 0;
    this.add(g);
    const b: Bobber = { fig, mode: o.mode ?? (o.seatY !== undefined ? 'sit' : 'idle') };
    this.bobbers.push(b);
    return b;
  }

  private dynPerson(seed: number, x: number, z: number, o: { mode: Mode; rot: number; seatY?: number }): Bobber {
    const fig = new Figure(lookFor(seed), { scale: 0.86, outline: true, seed });
    const g = fig.root;
    g.position.set(x, o.seatY !== undefined ? o.seatY - 0.02 - fig.seatHeight() : 0.1, z);
    g.rotation.y = o.rot;
    this.dyn.add(g);
    const b: Bobber = { fig, mode: o.mode };
    this.dynBobbers.push(b);
    return b;
  }

  /** Floor, back wall, left wall and a ceiling light strip. */
  private buildShell(): void {
    const floorColor = this.o.kind === 'hotel' ? 0xd8d2c4 : this.o.kind === 'house' ? 0xa8764a : 0x9a8a72;
    this.add(box(11, 0.2, 8, mat(floorColor), 0, -0.1, 0));
    if (this.o.kind === 'hotel') {
      for (let i = -5; i < 5; i++) for (let j = -4; j < 4; j++) {
        if ((i + j) % 2 === 0) this.add(box(1, 0.02, 1, mat(0x2b3138), i + 0.5, 0.01, j + 0.5));
      }
    }
    this.wallBack = this.add(box(11, 3.8, 0.2, mat(this.wall), 0, 1.9, -4.1));
    this.wallLeft = this.add(box(0.2, 3.8, 8, mat(this.wall), -5.6, 1.9, 0));
    this.add(box(11, 0.14, 0.24, mat(0x5a3d26), 0, 0.07, -3.98));
    this.add(box(0.24, 0.14, 8, mat(0x5a3d26), -5.48, 0.07, 0));
    // Door mat at the front, where you walked in.
    this.add(box(1.6, 0.03, 0.9, mat(0x3a2a22), 3.6, 0.02, 3.4));
  }

  private sign(text: string, bg: string, fg: string, x: number, y: number, w = 4.2): void {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * (140 / 768)), new THREE.MeshBasicMaterial({ map: labelTexture(text, bg, fg) }));
    m.position.set(x, y, -3.96);
    this.add(m);
  }

  private counter(x: number, z: number, w: number, top = WOOD_LIGHT): void {
    this.add(box(w, 1.0, 0.8, mat(WOOD), x, 0.5, z));
    this.add(box(w + 0.2, 0.1, 1.0, mat(top), x, 1.05, z));
  }

  /** Wall shelving with rows of coloured goods. */
  private shelves(x: number, z: number, w: number, rows: number, alongX = true): void {
    for (let r = 0; r < rows; r++) {
      const y = 0.8 + r * 0.8;
      this.add(alongX ? box(w, 0.07, 0.5, mat(WOOD), x, y, z) : box(0.5, 0.07, w, mat(WOOD), x, y, z));
      const n = Math.floor(w / 0.45);
      for (let i = 0; i < n; i++) {
        const off = -w / 2 + 0.3 + i * 0.45;
        const h = 0.25 + this.rnd() * 0.2;
        const c = GOODS[Math.floor(this.rnd() * GOODS.length)]!;
        this.add(alongX ? box(0.3, h, 0.3, mat(c), x + off, y + 0.04 + h / 2, z) : box(0.3, h, 0.3, mat(c), x, y + 0.04 + h / 2, z + off));
      }
    }
    this.add(alongX ? box(w, rows * 0.8 + 0.4, 0.06, mat(0x6b4426), x, (rows * 0.8 + 0.4) / 2 + 0.4, z - 0.27) : box(0.06, rows * 0.8 + 0.4, w, mat(0x6b4426), x - 0.27, (rows * 0.8 + 0.4) / 2 + 0.4, z));
  }

  private table(x: number, z: number, color = 0xd62839): void {
    this.add(cyl(0.55, 0.55, 0.06, mat(color), x, 0.85, z, 18));
    this.add(cyl(0.06, 0.06, 0.8, mat(0xdddddd), x, 0.45, z));
  }
  private stool(x: number, z: number, color = 0x3a86ff): void {
    this.add(cyl(0.26, 0.26, 0.06, mat(color), x, 0.55, z));
    this.add(cyl(0.05, 0.05, 0.5, mat(0xdddddd), x, 0.28, z));
  }
  private plant(x: number, z: number, s = 1): void {
    this.add(cyl(0.3 * s, 0.22 * s, 0.5 * s, mat(0xb5543a), x, 0.25 * s, z));
    for (let i = 0; i < 5; i++) {
      this.add(ball(0.3 * s, mat(0x2e8b57), x + (this.rnd() - 0.5) * 0.4 * s, 0.75 * s + this.rnd() * 0.5 * s, z + (this.rnd() - 0.5) * 0.4 * s));
    }
  }
  private sofa(x: number, z: number, rotY: number, color: number, w = 2.4): void {
    const g = new THREE.Group();
    g.add(box(w, 0.45, 0.95, mat(color), 0, 0.3, 0));
    g.add(box(w, 0.6, 0.25, mat(color), 0, 0.75, -0.4));
    g.add(box(0.25, 0.4, 0.95, mat(color), -w / 2 + 0.12, 0.6, 0));
    g.add(box(0.25, 0.4, 0.95, mat(color), w / 2 - 0.12, 0.6, 0));
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.add(g);
  }
  private rug(x: number, z: number, w: number, d: number, color: number): void {
    this.add(box(w, 0.03, d, mat(color), x, 0.02, z));
    this.add(box(w - 0.4, 0.035, d - 0.4, mat(0xf4f0e6), x, 0.025, z));
  }

  // ------------------------------------------------------------------ shops
  private buildShop(): void {
    const kind = this.o.seed % 7;
    const name = shopName(this.o.seed);
    this.add(box(0.1, 1.6, 2.4, new THREE.MeshStandardMaterial({ color: 0x9fd0e8, transparent: true, opacity: 0.35 }), -5.45, 1.8, 1.6));
    switch (kind) {
      case 0:
      case 6: {
        // Eatery: pots on the counter, tables and stools, a menu board.
        this.sign(name, '#2e8b57', '#f4f0e6', 0, 3.0);
        this.counter(0, -2.6, 6.5);
        for (const x of [-1.8, -0.6, 0.6, 1.8]) {
          this.add(cyl(0.34, 0.3, 0.42, mat(0x2b2b2b, { metalness: 0.5 }), x, 1.31, -2.6));
          this.add(cyl(0.36, 0.36, 0.05, mat(0x888888), x, 1.55, -2.6));
        }
        this.add(box(2.4, 1.1, 0.06, new THREE.MeshStandardMaterial({ color: 0x1d2a22 }), -3.6, 2.2, -3.9));
        this.add(box(2.1, 0.9, 0.02, mat(0xf4f0e6, { emissive: new THREE.Color(0x333333) }), -3.6, 2.2, -3.85));
        [[-2.4, 0.4], [0.2, 1.2], [2.6, 0.2]].forEach(([x, z], i) => {
          this.table(x!, z!, i % 2 ? 0x3a86ff : 0xd62839);
          this.stool(x! - 0.8, z!);
          this.stool(x! + 0.8, z!);
          const da = this.person(10 + i, x! - 0.8, z!, { seatY: 0.58, rot: Math.PI / 2 });
          const db = this.person(20 + i, x! + 0.8, z!, { seatY: 0.58, rot: -Math.PI / 2 });
          // A meal on every table.
          for (const ox of [-0.3, 0.3]) {
            this.add(cyl(0.2, 0.2, 0.04, mat(0xf4f0e6), x! + ox, 0.91, z!));
            this.add(ball(0.12, mat(ox < 0 ? 0xe8a317 : 0xc4572a), x! + ox, 1.0, z!));
          }
          const meal = ['This pepper soup is hot!', 'Add more bread, it helps.', 'Is the rice done yet?', 'They cook it fresh here.', 'Pass the pepper, please.', 'You will regret that!'];
          this.chat([{ b: da, lift: 1.8, standing: false }, { b: db, lift: 1.8, standing: false }], [...meal.slice(i * 2), ...meal.slice(0, i * 2)], this.pairs, this.scene, i * 1.9 + 0.4);
        });
        this.person(1, 0.4, -3.3, { mode: 'serve' });
        break;
      }
      case 1: {
        // Phone and credit stall: a wall of handsets, airtime cards, a glass counter.
        this.sign(name, '#14212E', '#ffb000', 0, 3.0);
        this.counter(1.2, -2.4, 5);
        for (let i = 0; i < 12; i++) {
          const x = -4.6 + (i % 6) * 0.7;
          const y = 1.0 + Math.floor(i / 6) * 0.8;
          this.add(box(0.4, 0.7, 0.06, mat(0x15181c), x, y + 0.5, -3.9));
          this.add(box(0.34, 0.6, 0.02, glowMat([0x3a86ff, 0x2e8b57, 0xffb000][i % 3]!, 1.0), x, y + 0.5, -3.86));
        }
        this.add(box(4.6, 0.7, 0.7, new THREE.MeshStandardMaterial({ color: 0xbfe3f0, transparent: true, opacity: 0.4 }), 1.2, 1.5, -2.4));
        this.person(2, 1.8, -3.2, { mode: 'serve' });
        this.person(3, -1.0, 0.2, { mode: 'browse', rot: Math.PI });
        break;
      }
      case 2: {
        // Barber: two chairs facing a long mirror, a bench for waiting.
        this.sign(name, '#d62839', '#f4f0e6', 0, 3.0);
        this.add(box(6, 1.7, 0.06, glowMat(0xdff3ff, 0.55), 0, 1.9, -3.95));
        this.add(box(6.2, 0.9, 0.5, mat(WOOD), 0, 0.45, -3.7));
        for (const [x, seed, who] of [[-1.4, 4, true], [1.4, 5, false]] as const) {
          this.add(cyl(0.45, 0.55, 0.12, mat(0x2b2b2b), x, 0.08, -2.3));
          this.add(cyl(0.1, 0.1, 0.4, mat(0xaaaaaa), x, 0.3, -2.3));
          this.add(box(0.95, 0.2, 0.9, mat(0xd62839), x, 0.6, -2.3));
          this.add(box(0.95, 0.9, 0.2, mat(0xd62839), x, 1.1, -2.75));
          this.add(box(0.8, 0.15, 0.35, mat(0xaaaaaa), x, 0.35, -1.7));
          if (who) this.person(seed, x, -2.3, { seatY: 0.7, rot: 0 });
          else this.person(seed + 1, x, -1.0, { mode: 'serve', rot: Math.PI });
        }
        this.person(8, 1.4, -3.0, { mode: 'serve' });
        this.add(box(0.2, 0.5, 2.6, mat(0x3a86ff), -5.2, 0.45, 1.4));
        this.person(9, -5.0, 0.9, { seatY: 0.7, rot: Math.PI / 2 });
        this.add(cyl(0.08, 0.08, 1.0, mat(0xf4f0e6), 4.6, 1.3, -3.4));
        for (let i = 0; i < 6; i++) this.add(box(0.2, 0.18, 0.2, mat(i % 2 ? 0xd62839 : 0x3a86ff), 4.6, 0.85 + i * 0.18, -3.4));
        break;
      }
      case 3: {
        // Provisions: shelves floor to ceiling, crates and sacks, a till counter.
        this.sign(name, '#f59e0b', '#14212E', 0, 3.2);
        this.shelves(-1.5, -3.5, 6.6, 3);
        this.shelves(-5.2, 0, 5.8, 3, false);
        for (let i = 0; i < 4; i++) this.add(box(0.8, 0.6, 0.8, mat(0xb98b52), 3.4 + (i % 2) * 0.9, 0.3 + Math.floor(i / 2) * 0.6, -3.1));
        for (let i = 0; i < 3; i++) {
          this.add(cyl(0.38, 0.45, 0.9, mat(0xd8c9a6), -1.8 + i * 0.9, 0.45, 2.7));
        }
        this.counter(2.6, -1.6, 3.2);
        this.add(box(0.5, 0.35, 0.4, mat(0x222222), 3.2, 1.3, -1.6));
        this.person(2, 2.6, -2.5, { mode: 'serve' });
        this.person(4, -0.2, -1.4, { mode: 'browse', rot: -Math.PI / 2 + 0.3 });
        break;
      }
      case 4: {
        // Tailor: cloth rolls, a cutting table, a sewing machine, a mannequin.
        this.sign(name, '#3a4a6b', '#f4f0e6', 0, 3.0);
        for (let i = 0; i < 8; i++) {
          const c = GOODS[i % GOODS.length]!;
          this.add(cyl(0.2, 0.2, 0.6, mat(c), -4.4 + i * 0.62, 1.1 + (i % 2) * 0.8, -3.55));
        }
        this.add(box(6, 0.07, 0.6, mat(WOOD), -1.2, 0.7, -3.55));
        this.add(box(6, 0.07, 0.6, mat(WOOD), -1.2, 1.5, -3.55));
        this.add(box(3.6, 0.12, 1.4, mat(WOOD_LIGHT), 0.2, 0.95, 0.4));
        this.add(box(0.2, 0.9, 1.2, mat(WOOD), -1.4, 0.45, 0.4));
        this.add(box(0.2, 0.9, 1.2, mat(WOOD), 1.8, 0.45, 0.4));
        this.add(box(2.0, 0.03, 1.0, mat(0xe8c36b), 0.2, 1.03, 0.4));
        this.add(box(0.8, 0.5, 0.6, mat(0x15181c), -3.2, 1.0, -1.9));
        this.add(box(0.9, 0.7, 0.7, mat(WOOD), -3.2, 0.35, -1.9));
        this.person(6, -3.2, -1.2, { seatY: 0.55, rot: Math.PI });
        this.stool(-3.2, -1.2, 0x6b3f22);
        this.add(cyl(0.06, 0.06, 1.2, mat(0x666666), 3.6, 0.6, -1.4));
        this.add(cyl(0.34, 0.2, 0.9, mat(0xe8c36b), 3.6, 1.5, -1.4));
        this.add(ball(0.17, mat(0xe8d9b5), 3.6, 2.12, -1.4));
        this.person(7, 0.4, 1.4, { mode: 'browse', rot: Math.PI });
        break;
      }
      default: {
        // Pharmacy: white shelving, a green cross, a glass counter.
        this.sign(name, '#2e8b57', '#ffffff', 0, 3.2);
        this.add(box(0.2, 1.2, 0.2, glowMat(0x34d17a, 1.6), -4.4, 2.8, -3.9));
        this.add(box(1.2, 0.2, 0.2, glowMat(0x34d17a, 1.6), -4.4, 2.8, -3.9));
        this.shelves(0.4, -3.5, 7.4, 3);
        this.counter(0.6, -2.0, 5.4, 0xf4f0e6);
        this.add(box(5.0, 0.6, 0.7, new THREE.MeshStandardMaterial({ color: 0xbfe3f0, transparent: true, opacity: 0.4 }), 0.6, 1.4, -2.0));
        this.add(box(1.6, 0.5, 1.0, mat(0xffffff), -4.6, 0.25, 0.8));
        this.add(box(1.4, 0.08, 1.0, mat(0x2e8b57), -4.6, 0.55, 0.8));
        this.person(2, 1.2, -2.9, { mode: 'serve' });
        this.person(3, -1.2, -0.7, { mode: 'browse', rot: Math.PI });
        this.person(5, -4.6, 0.8, { seatY: 0.6, rot: Math.PI / 2 });
        break;
      }
    }
  }

  // ------------------------------------------------------------------ homes
  private buildHouse(): void {
    const s = this.o.seed;
    const sofaColor = [0x3a86ff, 0xd62839, 0x2e8b57, 0x8a5cf6, 0xe8a317][s % 5]!;
    this.rug(0.6, 0.4, 5, 3.2, [0x8a5cf6, 0xd62839, 0x1f9d8a][s % 3]!);
    // Television on a low cabinet, facing the sofa.
    this.add(box(2.6, 0.6, 0.6, mat(WOOD), 0.8, 0.3, -3.4));
    this.add(box(1.9, 1.1, 0.1, mat(0x15181c), 0.8, 1.2, -3.5));
    this.add(box(1.7, 0.9, 0.02, glowMat(0x7fb7ff, 0.9), 0.8, 1.2, -3.44));
    this.sofa(0.8, 1.6, Math.PI, sofaColor, 2.8);
    this.add(box(1.3, 0.1, 0.7, mat(WOOD_LIGHT), 0.8, 0.5, 0.35));
    for (const x of [0.4, 1.0]) this.add(cyl(0.12, 0.09, 0.2, mat(0xf4f0e6), x, 0.65, 0.35));
    if (!this.o.home) {
      const a = this.person(1, 0.2, 1.65, { seatY: 0.52, rot: Math.PI });
      if (s % 2 === 0) {
        const b = this.person(2, 1.5, 1.65, { seatY: 0.52, rot: Math.PI });
        this.chat([{ b: a, lift: 1.75, standing: false }, { b, lift: 1.75, standing: false }], TALK.house[s % TALK.house.length]!, this.pairs, this.scene, s * 1.3);
      }
    }
    // Bed in the back corner.
    this.add(box(2.2, 0.4, 1.5, mat(WOOD), -3.9, 0.3, -3.1));
    this.add(box(2.1, 0.22, 1.4, mat([0xf4f0e6, 0xcfe3f5, 0xf0d6c8][s % 3]!), -3.9, 0.6, -3.1));
    this.add(box(2.1, 0.12, 0.8, mat([0xd62839, 0x3a86ff, 0x2e8b57][s % 3]!), -3.9, 0.74, -2.8));
    this.add(box(0.3, 0.9, 1.5, mat(WOOD), -5.0, 0.7, -3.1));
    this.add(box(0.5, 0.5, 0.5, mat(WOOD), -2.5, 0.25, -3.6));
    this.add(cyl(0.16, 0.22, 0.3, glowMat(0xffd27a, 0.9), -2.5, 0.65, -3.6));
    // Kitchen along the left wall: counter, hob, fridge.
    this.add(box(0.8, 0.95, 3.0, mat(0xe9e4d8), -5.1, 0.48, 0.4));
    this.add(box(0.9, 0.06, 3.1, mat(0x3a3f45), -5.1, 0.98, 0.4));
    this.add(cyl(0.2, 0.2, 0.05, mat(0x222222), -5.1, 1.03, 0.0));
    this.add(cyl(0.2, 0.2, 0.05, mat(0x222222), -5.1, 1.03, 0.9));
    this.add(box(0.9, 2.0, 0.9, mat(0xdadfe3, { metalness: 0.3 }), -5.0, 1.0, 2.5));
    this.add(box(0.05, 0.7, 0.05, mat(0x777777), -4.52, 1.3, 2.2));
    this.plant(4.0, -3.2, 1.2);
    this.plant(-2.6, 3.0, 0.8);
    // Each home is furnished a little differently, so no two feel the same.
    if (s % 2 === 1) this.shelves(-1.4, -3.5, 1.4, 3);
    if (s % 3 === 1) {
      this.table(3.4, 0.2, [0xd62839, 0x3a86ff, 0x2e8b57][s % 3]!);
      this.stool(2.6, 0.2, 0xe8a317);
      this.stool(4.2, 0.2, 0xe8a317);
    } else if (s % 3 === 2) {
      this.add(box(0.7, 2.0, 1.4, mat(WOOD_LIGHT), 5.0, 1.0, -1.2));
      this.add(box(0.05, 1.6, 0.05, mat(0x333333), 4.62, 1.1, -1.2));
    } else {
      this.add(box(1.4, 0.04, 2.2, mat([0xc9a06a, 0x8a5cf6, 0x1f9d8a][(s >> 2) % 3]!), 4.0, 0.03, 1.3));
      this.add(box(0.5, 0.9, 0.5, mat(0x5a3d26), 4.4, 0.45, 2.7));
    }
    if (this.o.home) this.rug(-3.4, -0.9, 2.6, 1.6, 0x2e8b57);
    // A framed picture and a window with night sky.
    this.add(box(1.2, 0.9, 0.05, mat(0xf4f0e6), 3.6, 2.4, -3.95));
    this.add(box(1.0, 0.7, 0.02, mat([0x2e8b57, 0x3a86ff, 0xf59e0b][s % 3]!), 3.6, 2.4, -3.92));
  }

  // ------------------------------------------------------------------ hotel lobby
  private buildHotel(): void {
    const s = this.o.seed;
    this.sign(hotelName(s), '#14212E', '#ffb000', 0, 3.1, 4.8);
    // Reception desk with a key board behind it.
    this.add(box(5.4, 1.1, 0.9, mat(0x5a3d26), -0.4, 0.55, -2.4));
    this.add(box(5.6, 0.1, 1.1, mat(0xd8c9a6), -0.4, 1.15, -2.4));
    this.add(box(3.6, 1.2, 0.08, mat(0x3a2a22), -0.4, 2.0, -3.9));
    for (let i = 0; i < 12; i++) {
      this.add(box(0.12, 0.2, 0.05, mat(0xffb000, { emissive: new THREE.Color(0x553300), emissiveIntensity: 0.6 }), -1.7 + (i % 6) * 0.5, 1.6 + Math.floor(i / 6) * 0.6, -3.82));
    }
    this.add(box(0.3, 0.2, 0.3, mat(0xffb000), 1.4, 1.3, -2.4));
    this.person(1, -0.4, -3.1, { mode: 'serve' });
    // Lift on the left wall.
    this.add(box(0.1, 2.6, 2.2, mat(0xb9c1c8, { metalness: 0.5 }), -5.45, 1.3, 0.2));
    this.add(box(0.06, 2.4, 0.04, mat(0x333a40), -5.38, 1.3, 0.2));
    this.add(box(0.08, 0.2, 0.5, glowMat(0xffb000, 1.6), -5.4, 2.8, 0.2));
    // Seating area: two sofas around a low table on a rug.
    this.rug(2.4, 0.8, 4.0, 3.0, 0x8a2b34);
    this.sofa(2.4, 2.1, Math.PI, 0x14212e, 2.6);
    this.sofa(0.6, 0.6, Math.PI / 2, 0x22313f, 2.0);
    this.add(box(1.6, 0.1, 0.9, mat(0x1b1b1b), 2.6, 0.5, 0.7));
    this.add(cyl(0.12, 0.09, 0.2, mat(0xffb000), 2.6, 0.65, 0.7));
    this.person(3, 2.0, 2.15, { seatY: 0.52, rot: Math.PI });
    this.person(4, 0.5, 0.6, { seatY: 0.52, rot: Math.PI / 2 });
    // Luggage trolley and bellhop.
    this.add(box(1.2, 0.08, 0.7, mat(0xb08d3f, { metalness: 0.5 }), 4.2, 0.35, -1.2));
    this.add(box(0.06, 1.2, 0.7, mat(0xb08d3f, { metalness: 0.5 }), 3.6, 0.95, -1.2));
    this.add(box(0.7, 0.5, 0.45, mat(0x8a2b34), 4.2, 0.65, -1.2));
    this.add(box(0.6, 0.4, 0.4, mat(0x3a4a6b), 4.3, 1.1, -1.2));
    for (const x of [3.7, 4.7]) for (const z of [-1.5, -0.9]) this.add(cyl(0.1, 0.1, 0.06, mat(0x111111), x, 0.1, z));
    this.person(6, 4.6, -0.2, { mode: 'wave', rot: Math.PI + 0.4 });
    this.plant(-4.4, -3.2, 1.3);
    this.plant(4.8, -3.4, 1.3);
    this.plant(-4.6, 3.0, 1.0);
  }

  // ------------------------------------------------------------------ the joint (chain data)
  private buildJointStatic(): void {
    // Bar counter along the back with a bottle shelf behind it; tip jar on the counter.
    this.counter(-0.6, -2.2, 7.4, 0xc9a06a);
    this.add(box(7.6, 0.07, 0.5, mat(WOOD), -0.6, 1.5, -3.8));
    this.add(box(7.6, 0.07, 0.5, mat(WOOD), -0.6, 2.2, -3.8));
    for (let i = 0; i < 16; i++) {
      const x = -4.1 + i * 0.47;
      const c = [0x2e8b57, 0x8a5a33, 0xf4f0e6, 0xd62839, 0xe8a317][i % 5]!;
      this.add(cyl(0.09, 0.11, 0.42, mat(c), x, 1.75, -3.8, 10));
      this.add(cyl(0.09, 0.11, 0.42, mat(c), x + 0.1, 2.45, -3.8, 10));
    }
    for (const x of [-3.9, -2.3, -0.7, 0.9]) {
      this.add(cyl(0.26, 0.26, 0.06, mat(0x3a86ff), x, 0.55, -1.3));
      this.add(cyl(0.05, 0.05, 0.5, mat(0xdddddd), x, 0.28, -1.3));
    }
    this.add(cyl(0.2, 0.2, 0.5, new THREE.MeshStandardMaterial({ color: 0xcfe3f0, transparent: true, opacity: 0.35 }), 2.5, 1.35, -2.2));
    this.jarFill = cyl(0.17, 0.17, 0.46, mat(0xffb000, { emissive: new THREE.Color(0x442800), emissiveIntensity: 0.6 }), 2.5, 1.14, -2.2);
    this.add(this.jarFill);
    // String lights across the room.
    for (let i = 0; i <= 10; i++) {
      this.add(box(0.14, 0.14, 0.14, glowMat([0xd62839, 0xffb000, 0x2e8b57][i % 3]!, 1.8), -5 + i, 3.35 - Math.sin((i / 10) * Math.PI) * 0.35, 1.2));
    }
    this.add(box(11, 0.03, 0.03, mat(0x222222), 0, 3.5, 1.2));
  }

  // ------------------------------------------------------------------ the farm (chain data)
  private buildFarmStatic(): void {
    this.lamp.intensity = 0;
    this.camBase.set(9, 8.5, 13);
    this.camLook.set(0, 0.5, 0);
    this.add(box(18, 0.3, 13, mat(0x5f8a3c), 0, -0.15, 0)); // grass
    this.add(box(12, 0.12, 8.6, mat(0x4a3424), 0, 0.02, 0.6)); // tilled soil
    // Fence around the field.
    for (let i = -6; i <= 6; i += 1.5) {
      if (i !== 0) this.add(box(0.12, 0.8, 0.12, mat(0x8a5a33), i, 0.4, 5.2));
      this.add(box(0.12, 0.8, 0.12, mat(0x8a5a33), i, 0.4, -4.1));
    }
    // The front fence has a gate in the middle, so you can walk into the field.
    this.add(box(5.3, 0.1, 0.08, mat(0xb98b52), -3.55, 0.6, 5.2));
    this.add(box(5.3, 0.1, 0.08, mat(0xb98b52), 3.55, 0.6, 5.2));
    this.add(box(0.14, 1.0, 0.14, mat(0x5a3d26), -0.9, 0.5, 5.2));
    this.add(box(0.14, 1.0, 0.14, mat(0x5a3d26), 0.9, 0.5, 5.2));
    this.add(box(12.2, 0.1, 0.08, mat(0xb98b52), 0, 0.6, -4.1));
    // Seeds sign over the barn door.
    const seedSign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.5), new THREE.MeshBasicMaterial({ map: labelTexture('Seeds', '#2e8b57', '#f4f0e6', 512, 150) }));
    seedSign.position.set(-6.2, 2.3, -3.56);
    this.add(seedSign);
    // The Town Farm stand where crops are sold.
    this.add(box(1.8, 0.9, 1.1, mat(WOOD), 7.2, 0.45, -1.2));
    this.add(box(2.0, 0.08, 1.3, mat(0xb98b52), 7.2, 0.94, -1.2));
    for (let i = 0; i < 3; i++) this.add(box(0.5, 0.4, 0.4, mat([0xe8c36b, 0xd8b45a, 0x6b8f3a][i]!), 6.7 + i * 0.5, 1.18, -1.2));
    this.add(box(0.1, 1.3, 0.1, mat(0x5a3d26), 6.25, 1.6, -0.6));
    this.add(box(0.1, 1.3, 0.1, mat(0x5a3d26), 8.15, 1.6, -0.6));
    this.add(box(2.3, 0.08, 1.5, mat(0xd62839), 7.2, 2.3, -1.1));
    const standSign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45), new THREE.MeshBasicMaterial({ map: labelTexture('Town Farm', '#14212E', '#F4F0E6', 512, 128) }));
    standSign.position.set(7.2, 2.0, -0.33);
    this.add(standSign);
    // Barn at the back left.
    this.add(box(4.4, 2.8, 3.2, mat(0x9a3b2f), -6.2, 1.4, -5.2));
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 2.9, 1.6, 4), mat(0x5a3d26));
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.15, 1, 0.8);
    roof.position.set(-6.2, 3.55, -5.2);
    this.add(roof);
    this.add(box(1.3, 1.9, 0.1, mat(0xf4f0e6), -6.2, 0.95, -3.58));
    this.add(box(0.1, 1.9, 0.1, mat(0xf4f0e6), -6.85, 0.95, -3.55));
    this.add(box(0.1, 1.9, 0.1, mat(0xf4f0e6), -5.55, 0.95, -3.55));
    // Trees at the edges.
    for (const [x, z] of [[7.4, -4.6], [-8.4, -1.4], [-8.0, 3.2]] as const) {
      this.add(box(0.35, 1.6, 0.35, mat(0x5a3d26), x, 0.8, z));
      this.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 0), mat(0x2f6b3a))).position.set(x, 2.5, z);
    }
    this.add(this.dyn);
  }

  private updateFarm(data: StageData): void {
    const t = data.tavern && !data.tavern.error ? data.tavern : null;
    const town = data.town && !data.town.error ? data.town : null;
    const hour = town ? ((town.hour % 24) + 24) % 24 : 12;
    const night = isNight(hour);
    const dusk = isDusk(hour);
    this.scene.background = new THREE.Color(night ? 0x0e1a26 : dusk ? 0x4a3a5a : 0x8fc4e8);
    this.hemi.intensity = night ? 0.85 : dusk ? 0.85 : 1.0;
    this.hemi.color.set(night ? 0x5a6f8a : 0xe9f3ff);
    this.sun.intensity = night ? 0.75 : 1.1;
    this.sun.color.set(night ? 0x9fb4ff : dusk ? 0xffb27a : 0xfff1d6);
    for (const c of [...this.dyn.children]) {
      this.dyn.remove(c);
      c.traverse((n) => {
        const mesh = n as THREE.Mesh;
        if (!mesh.geometry?.userData?.shared) mesh.geometry?.dispose?.();
        const ms = mesh.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(ms) ? ms : ms ? [ms] : []).filter((mm) => !mm.userData?.shared).forEach((mm) => {
          (mm as Mat).map?.dispose();
          mm.dispose();
        });
      });
    }
    this.dynBobbers = [];
    this.dynPairs = [];
    this.sway = [];
    this.farmer = null;
    const grow = farmGrowth(t, town);
    this.farmLabels(t, grow, town);

    if (!grow) return;

    // Crop rows: two per plot (up to 10), plants sized by how grown the fields are.
    const rows = Math.max(2, Math.min(10, grow.plots * 2));
    const p = grow.pct;
    const rowGap = 8.0 / Math.max(rows, 4);
    const grainCol = p > 0.7 ? 0xd9b445 : p > 0.35 ? 0x9bb53a : 0x5fa03a;
    for (let r = 0; r < rows; r++) {
      const z = -3.2 + r * rowGap + (rows < 4 ? 1.2 : 0);
      this.dyn.add(box(10.8, 0.12, 0.35, mat(0x3a281a), 0, 0.1, z)); // furrow
      for (let i = 0; i < 14; i++) {
        const x = -5.0 + i * 0.77;
        const plant = new THREE.Group();
        if (grow.crop === 'grain') {
          const h = 0.1 + 1.1 * p;
          plant.add(cyl(0.03, 0.04, h, mat(0x7da83a), 0, 0.12 + h / 2, 0, 6));
          if (p > 0.3) plant.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.16 + 0.3 * p, 3, 6), mat(grainCol))).position.set(0, 0.12 + h + 0.05, 0);
          if (p > 0.15) plant.add(box(0.28 * Math.min(1, p * 2), 0.02, 0.05, mat(0x7da83a), 0.08, 0.12 + h * 0.5, 0));
        } else {
          plant.add(cyl(0.035, 0.035, 1.8, mat(0x8a5a33), 0, 0.9, 0, 6));
          const vine = 0.15 + 1.6 * p;
          plant.add(cyl(0.12, 0.2, vine, mat(0x3f9a3a), 0, 0.12 + vine / 2, 0, 7));
          if (p > 0.6) for (let k = 0; k < 3; k++) plant.add(ball(0.09, mat(0xb8d25a), 0.16, 0.5 + k * 0.4, (k - 1) * 0.08));
        }
        plant.position.set(x + (r % 2) * 0.2, 0, z);
        this.dyn.add(plant);
        this.sway.push(plant);
      }
    }
    // Sacks outside the barn: one per 10 units in store (up to 6 each).
    const grain = Math.min(6, Math.floor((t!.inv?.[1] ?? 0) / 10));
    const hops = Math.min(6, Math.floor((t!.inv?.[2] ?? 0) / 10));
    for (let i = 0; i < grain; i++) this.dyn.add(cyl(0.3, 0.36, 0.7, mat(0xd8c9a6), -4.2 + (i % 3) * 0.75, 0.35 + Math.floor(i / 3) * 0.7, -3.3, 8));
    for (let i = 0; i < hops; i++) this.dyn.add(cyl(0.3, 0.36, 0.7, mat(0x7aa84a), -8.2 + (i % 3) * 0.75, 0.35 + Math.floor(i / 3) * 0.7, -3.3, 8));
    // A signboard that says what is happening.
    const line1 = `${grow.crop === 'hops' ? 'Hops' : 'Grain'} · ${Math.round(p * 100)}% grown`;
    const line2 = grow.storeFull ? 'Store is full: sell some' : grow.ready > 0 ? `About ${grow.ready} ready to harvest` : 'Just harvested: new crop is sprouting';
    const cv = document.createElement('canvas');
    cv.width = 640;
    cv.height = 200;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#14212E';
    g.fillRect(0, 0, 640, 200);
    g.strokeStyle = '#2E8B57';
    g.lineWidth = 8;
    g.strokeRect(6, 6, 628, 188);
    g.fillStyle = '#FFB000';
    g.font = '54px "Alfa Slab One", Georgia, serif';
    g.textAlign = 'center';
    g.fillText(line1, 320, 84, 600);
    g.fillStyle = '#F4F0E6';
    g.font = '36px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    g.fillText(line2, 320, 140, 600);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.44), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(4.6, 1.9, 5.3);
    this.dyn.add(sign);
    this.dyn.add(box(0.12, 1.6, 0.12, mat(0x5a3d26), 2.5, 0.8, 5.25), box(0.12, 1.6, 0.12, mat(0x5a3d26), 6.7, 0.8, 5.25));
    // A farm hand works at the front of the rows.
    const fig = new Figure(lookFor(901), { scale: 0.86, outline: true, seed: 5 });
    fig.root.position.set(-3.4, 0.1, 4.3);
    this.dyn.add(fig.root);
    this.farmer = { fig, fromX: -3.4, toX: -3.4, z: 4.3 };
    this.chat([{ b: { fig, mode: 'walk' }, lift: 2.1, standing: false }], TALK.farmer, this.dynPairs, this.dyn, 0.5);
  }

  /** Redraw everything that comes from the chain: sign, prices, seats, customers, crew, neon, event, tip jar. */
  update(data: StageData): void {
    if (this.disposed || !this.renderer) return;
    if (this.o.kind === 'farm') return this.updateFarm(data);
    if (this.o.kind !== 'joint') return;
    const m = sceneModel(data);
    for (const c of [...this.dyn.children]) {
      this.dyn.remove(c);
      c.traverse((n) => {
        const mesh = n as THREE.Mesh;
        if (!mesh.geometry?.userData?.shared) mesh.geometry?.dispose?.();
        const ms = mesh.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(ms) ? ms : ms ? [ms] : []).filter((mm) => !mm.userData?.shared).forEach((mm) => {
          (mm as Mat).map?.dispose();
          mm.dispose();
        });
      });
    }
    this.dynBobbers = [];
    this.dynPairs = [];
    this.lamp.intensity = m.dormant ? 5 : m.noData ? 10 : m.night ? 26 : 20;
    this.scene.background = new THREE.Color(m.dormant || m.noData ? 0x0a1016 : 0x0e151c);

    const plane = (w: number, h: number, tex: THREE.Texture, x: number, y: number, z: number, ry = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      this.dyn.add(mesh);
      return mesh;
    };
    plane(5.2, 0.9, labelTexture(m.noData ? 'The Joint' : m.sign, m.dormant ? '#5b1a21' : '#D62839', '#F4F0E6', 1024, 180), -0.6, 3.05, -3.96);

    // Chalkboard with today's market prices.
    const board = document.createElement('canvas');
    board.width = 512;
    board.height = 336;
    const g = board.getContext('2d')!;
    g.fillStyle = '#1f2b24';
    g.fillRect(0, 0, 512, 336);
    g.strokeStyle = '#6b3f24';
    g.lineWidth = 14;
    g.strokeRect(0, 0, 512, 336);
    g.fillStyle = '#F4F0E6';
    g.font = '44px "Alfa Slab One", Georgia, serif';
    g.fillText('Today', 36, 70);
    g.font = '34px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    if (!m.prices.length) g.fillText('prices not loaded', 36, 140);
    m.prices.slice(0, 4).forEach((p, i) => {
      g.textAlign = 'left';
      g.fillText(p.name, 36, 130 + i * 50);
      g.textAlign = 'right';
      g.fillText(`${p.price}`, 476, 130 + i * 50);
    });
    const boardTex = new THREE.CanvasTexture(board);
    boardTex.colorSpace = THREE.SRGBColorSpace;
    plane(2.4, 1.57, boardTex, 4.3, 2.0, -3.95);

    if (m.event) plane(5.6, 0.7, labelTexture(`Today: ${m.event}`, '#FFB000', '#14212E', 1024, 128), 0, 2.95, 1.1);
    if (m.neon) {
      const neon = plane(2.6, 0.9, labelTexture('OPEN', '#0a0f14', m.dormant ? '#5b3a3a' : '#ff5fa8', 512, 180), -5.45, 2.4, 0.4, Math.PI / 2);
      neon.position.z = -0.6;
    }

    // Tables and chairs for the seats, with customers on the first ones.
    const seats = Math.min(8, m.seats);
    const guests: Bobber[] = [];
    for (let i = 0; i < seats; i++) {
      const pair = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const tx = -3.6 + pair * 2.4;
      const cx = tx + side * 0.8;
      if (i % 2 === 0) {
        const t = cyl(0.55, 0.55, 0.06, mat(pair % 2 ? 0x3a86ff : 0xd62839), tx, 0.85, 1.6, 18);
        const leg = cyl(0.06, 0.06, 0.8, mat(0xdddddd), tx, 0.45, 1.6);
        this.dyn.add(t, leg);
      }
      this.dyn.add(box(0.5, 0.06, 0.5, mat(pair % 2 ? 0xd62839 : 0x3a86ff), cx, 0.52, 1.6));
      this.dyn.add(box(0.06, 0.5, 0.5, mat(pair % 2 ? 0xd62839 : 0x3a86ff), cx + side * 0.25, 0.8, 1.6));
      if (i < m.customers) guests[i] = this.dynPerson(40 + i * 3, cx, 1.6, { mode: 'sit', rot: side < 0 ? Math.PI / 2 : -Math.PI / 2, seatY: 0.58 });
    }
    // Two people at each table talk to each other.
    for (let i = 0; i + 1 < guests.length; i += 2) {
      const a = guests[i];
      const b = guests[i + 1];
      if (a && b) this.chat([{ b: a, lift: 1.75, standing: false }, { b, lift: 1.75, standing: false }], TALK.table[(i / 2) % TALK.table.length]!, this.dynPairs, this.dyn, i * 1.7);
    }
    // Somebody always serves: with no crew hired, the owner stands behind the bar.
    if (!m.crew.length && !m.dormant && !m.noData) {
      const ob = this.dynPerson(79, -0.6, -3.0, { mode: 'serve', rot: 0 });
      this.chat([{ b: ob, lift: 2.1, standing: false }], TALK.crew, this.dynPairs, this.dyn, 0.8);
    }
    // Crew behind the counter, with a thought bubble when a need is low.
    m.crew.slice(0, 3).forEach((c, i) => {
      const x = -2.4 + i * 1.7;
      const cb = this.dynPerson(80 + i * 5, x, -3.0, { mode: 'serve', rot: 0 });
      if (i === 0) this.chat([{ b: cb, lift: 2.1, standing: false }], TALK.crew, this.dynPairs, this.dyn, 1.2);
      if (c.bubble) plane(1.1, 0.5, labelTexture(c.bubble, '#F4F0E6', '#14212E', 256, 112), x, 2.9, -2.6);
    });
    if (this.jarFill) {
      const fill = Math.max(0.04, m.potFill);
      this.jarFill.scale.y = fill;
      this.jarFill.position.y = 1.12 + 0.23 * fill;
    }
    this.scanSolids();
  }


  // ------------------------------------------------------------------ the player: walking, work stations
  private setupPlay(): void {
    const farm = this.o.kind === 'farm';
    const live = !!this.o.actions;
    const addStation = (id: string, x: number, z: number, reach: number, label: string, marker: boolean) => {
      let m: THREE.Object3D | null = null;
      if (marker) {
        m = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.65, 0.9, 32), new THREE.MeshBasicMaterial({ color: 0xffb000, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.07;
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 4), new THREE.MeshBasicMaterial({ color: 0xffb000 }));
        arrow.rotation.x = Math.PI;
        arrow.position.y = 2.1;
        m.add(ring, arrow);
        m.position.set(x, 0, z);
        this.scene.add(m);
      }
      this.stations.push({ id, x, z, reach, label, marker: m });
    };
    let start: { x: number; z: number };
    if (farm) {
      this.bounds = { x0: -8.6, x1: 8.6, z0: -5.9, z1: 6.2 };
      const tree = (x: number, z: number): Rect => ({ x0: x - 0.45, x1: x + 0.45, z0: z - 0.45, z1: z + 0.45 });
      this.solids = [
        { x0: -8.4, x1: -4.0, z0: -6.8, z1: -3.6 }, // barn
        tree(7.4, -4.6), tree(-8.4, -1.4), tree(-8.0, 3.2),
        { x0: 2.3, x1: 6.9, z0: 5.1, z1: 5.5 }, // signboard
        { x0: 6.3, x1: 8.1, z0: -1.8, z1: -0.6 }, // Town Farm stand
        { x0: -6.2, x1: -0.9, z0: 5.1, z1: 5.3 }, { x0: 0.9, x1: 6.2, z0: 5.1, z1: 5.3 }, // front fence, gate between
        { x0: -6.2, x1: 6.2, z0: -4.2, z1: -4.0 }, // back fence
      ];
      start = { x: 0, z: 4.9 };
      // The Town Farm stand has someone serving. A buyer walks up only after you really sell (see showSale).
      this.person(70, 7.2, -2.4, { mode: 'serve' });
      if (live) {
        addStation('harvest', 0, 3.3, 1.8, 'Harvest the field (E)', true);
        addStation('seeds', -6.2, -2.6, 1.3, 'Change seeds (E)', true);
        addStation('sell', 7.2, 0.3, 1.4, 'Sell to the Town Farm (E)', true);
      }
    } else {
      this.scanSolids();
      start = { x: 2.4, z: 2.5 };
      addStation('leave', 3.6, 3.45, 1.3, 'Back to the street (E)', false);
      if (live && this.o.kind === 'joint') addStation('brew', 2.0, -1.0, 1.4, 'Brew a batch of ale (E)', true);
      const shopKind = this.o.seed % 7;
      if (live && this.o.kind === 'shop' && (shopKind === 0 || shopKind === 6)) addStation('meal', 0.2, -1.4, 1.3, 'Buy a meal: 3.00 gold (E)', true);
      if (live && this.o.kind === 'shop' && shopKind === 5) addStation('doctor', 0.4, -1.1, 1.3, 'See the pharmacist: 9.00 gold (E)', true);
      if (this.o.home) {
        addStation('sleep', -3.9, -1.8, 1.4, 'Go to sleep in your bed (E)', true);
        const z = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.5), new THREE.MeshBasicMaterial({ map: this.bubbleFor('Zzz…'), transparent: true, depthTest: false }));
        z.renderOrder = 6;
        z.visible = false;
        this.zzz = z;
        this.scene.add(z);
      } else if (this.o.kind === 'shop' || this.o.kind === 'hotel') {
        // Two people talking in the middle of the room.
        const set = this.o.kind === 'hotel' ? TALK.hotel : TALK.shop;
        const a = this.freeNear({ x: 0.2, z: 1.0 });
        const b2 = this.freeNear({ x: 1.8, z: 1.0 });
        const ba = this.person(61, a.x, a.z, { rot: Math.atan2(b2.x - a.x, b2.z - a.z) });
        const bb = this.person(62, b2.x, b2.z, { rot: Math.atan2(a.x - b2.x, a.z - b2.z) });
        for (const q of [a, b2]) this.solids.push({ x0: q.x - 0.25, x1: q.x + 0.25, z0: q.z - 0.25, z1: q.z + 0.25 });
        this.chat([{ b: ba, lift: 2.0, standing: true }, { b: bb, lift: 2.0, standing: true }], set[this.o.seed % set.length]!, this.pairs, this.scene, this.o.seed * 0.9);
        // Customers come in, buy something at the counter, and leave with it. Shops with no counter (barber, tailor) already have clients in the chairs.
        const kind = this.o.kind === 'hotel' ? 'hotel' : [0, 6].includes(this.o.seed % 7) ? 'eatery' : (['', 'phone', '', 'provisions', '', 'pharmacy'][this.o.seed % 7] ?? '');
        const SHOP: Record<string, { spots: [number, number][]; keeper: [number, number]; lines: [string, string][] }> = {
          eatery: { spots: [[-1.2, -1.7], [1.6, -1.7]], keeper: [0.4, -3.3], lines: [['One plate of jollof, please.', 'Coming right up. Enjoy!'], ['Two puff-puff to go.', 'Hot from the pan. Thank you!']] },
          phone: { spots: [[0.2, -1.5], [2.4, -1.5]], keeper: [1.8, -3.2], lines: [['Airtime for my phone, please.', 'Done. It will arrive now.'], ['Do you have a charger?', 'Right here. Thank you!']] },
          provisions: { spots: [[3.4, -0.7], [1.6, -0.7]], keeper: [2.6, -2.5], lines: [['A bag of rice and some oil.', 'Here you go. Anything else?'], ['Sugar and two tins of milk.', 'That is everything. Thank you!']] },
          pharmacy: { spots: [[0.0, -1.1], [1.8, -1.1]], keeper: [1.2, -2.9], lines: [['Something for a headache, please.', 'Take two with water. Get well!'], ['A box of plasters.', 'Here. Stay safe out there.']] },
          hotel: { spots: [[-0.4, -1.5], [1.0, -1.5]], keeper: [-0.4, -3.1], lines: [['A room for tonight, please.', 'Room twelve. Welcome!'], ['I am checking out. Thank you!', 'Safe journey. Come again!']] },
        };
        const cfg = SHOP[kind];
        if (cfg) cfg.spots.forEach((sp, i) => this.addShopper(70 + i, { x: 3.6, z: 3.2 }, { x: sp[0], z: sp[1] }, { x: cfg.keeper[0], z: cfg.keeper[1] }, cfg.lines[i % cfg.lines.length]!, i * 5.5, [[[3.2, 0.4]], [[4.4, 0.0]], [[-0.4, 1.0]], [[1.2, 2.4]], [[4.6, 2.4], [4.4, 0.0]], [[4.6, 2.4], [4.6, -0.5], [2.0, -0.6]]], i));
      }
    }
    start = this.freeNear(start);
    const fig = new Figure(PLAYER_LOOK, { scale: 0.86, outline: true, seed: 3 });
    fig.root.position.set(start.x, 0.1, start.z);
    fig.root.rotation.y = farm ? Math.PI : -0.4;
    this.scene.add(fig.root);
    // An amber ring under your feet, so you can tell yourself from the other people.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.5, 24), new THREE.MeshBasicMaterial({ color: 0xffb000, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.09;
    this.youRing = ring;
    this.scene.add(ring);
    const busy = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.72), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false }));
    busy.renderOrder = 7;
    busy.visible = false;
    this.busyBubble = busy;
    this.scene.add(busy);
    this.pl = { fig, x: start.x, z: start.z, moving: false };
    this.bindPlayInput();
  }

  private inputOn = true;
  /** Off while a screen is open over the room: keys and clicks must not walk the player or use a station. */
  setInputEnabled(on: boolean): void {
    this.inputOn = on;
    if (!on) {
      this.keys.clear();
      this.target = null;
    }
  }

  private typing(): boolean {
    const a = document.activeElement;
    return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT');
  }

  private bindPlayInput(): void {
    const MOVE = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
    const down = (e: KeyboardEvent) => {
      if (!this.inputOn || this.typing() || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (this.sleep) {
        if (MOVE.includes(k) || k === 'e') this.sleep.t = Math.max(this.sleep.t, 5.5);
        return;
      }
      if (MOVE.includes(k)) {
        this.keys.add(k);
        this.target = null;
        if (k.startsWith('arrow')) e.preventDefault();
      } else if (k === 'e') this.useStation();
    };
    const up = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
    const blur = () => this.keys.clear();
    let drag: { x: number; y: number; id: number } | null = null;
    let dragged = false;
    const pdown = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      dragged = e.button !== 0;
      try {
        this.host.setPointerCapture(e.pointerId);
      } catch {
        /* capture is optional */
      }
    };
    const pmove = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!dragged && Math.hypot(dx, dy) < 6) return;
      dragged = true;
      this.yawT -= dx * 0.008;
      this.pitch = Math.min(1.8, Math.max(0.35, this.pitch + dy * 0.004));
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const pup = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const wasClick = !dragged && e.type === 'pointerup';
      drag = null;
      if (wasClick) click(e);
    };
    const noMenu = (e: Event) => e.preventDefault();
    const click = (e: PointerEvent) => {
      if (!this.renderer || !this.inputOn) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(ndc, this.camera);
      const hit = this.raycaster.ray.intersectPlane(this.floor, new THREE.Vector3());
      if (!hit) return;
      this.target = {
        x: Math.max(this.bounds.x0, Math.min(this.bounds.x1, hit.x)),
        z: Math.max(this.bounds.z0, Math.min(this.bounds.z1, hit.z)),
      };
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    this.host.addEventListener('pointerdown', pdown);
    this.host.addEventListener('pointermove', pmove);
    this.host.addEventListener('pointerup', pup);
    this.host.addEventListener('pointercancel', pup);
    this.host.addEventListener('contextmenu', noMenu);
    this.offInput = [
      () => window.removeEventListener('keydown', down),
      () => window.removeEventListener('keyup', up),
      () => window.removeEventListener('blur', blur),
      () => this.host.removeEventListener('pointerdown', pdown),
      () => this.host.removeEventListener('pointermove', pmove),
      () => this.host.removeEventListener('pointerup', pup),
      () => this.host.removeEventListener('pointercancel', pup),
      () => this.host.removeEventListener('contextmenu', noMenu),
    ];
  }

  /** True when a person of radius 0.3 standing at (x, z) would be inside furniture or a wall. */
  private hits(x: number, z: number): boolean {
    const r = 0.3;
    for (const s of this.solids) if (x > s.x0 - r && x < s.x1 + r && z > s.z0 - r && z < s.z1 + r) return true;
    return false;
  }

  /** The nearest spot to (x, z) with nothing in the way. */
  private freeNear(p: { x: number; z: number }): { x: number; z: number } {
    if (!this.hits(p.x, p.z)) return p;
    for (let r = 0.4; r < 6; r += 0.4) {
      for (let a = 0; a < 16; a++) {
        const x = Math.max(this.bounds.x0, Math.min(this.bounds.x1, p.x + Math.cos((a / 16) * Math.PI * 2) * r));
        const z = Math.max(this.bounds.z0, Math.min(this.bounds.z1, p.z + Math.sin((a / 16) * Math.PI * 2) * r));
        if (!this.hits(x, z)) return { x, z };
      }
    }
    return p;
  }

  /** Work out what you cannot walk through from the furniture itself: anything knee-to-head high with a floor footprint. */
  private scanSolids(): void {
    this.scene.updateMatrixWorld(true);
    const figs = new Set<THREE.Object3D>([...this.bobbers, ...this.dynBobbers].map((b) => b.fig.root));
    if (this.pl) figs.add(this.pl.fig.root);
    if (this.farmer) figs.add(this.farmer.fig.root);
    const out: Rect[] = [];
    const b = new THREE.Box3();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (let a: THREE.Object3D | null = m; a; a = a.parent) if (figs.has(a)) return;
      const ms = m.material as THREE.Material;
      if (ms.transparent && ms.opacity < 0.7) return; // glass
      if (ms instanceof THREE.MeshBasicMaterial) return; // flat signs and screens
      b.setFromObject(m);
      const w = b.max.x - b.min.x;
      const d = b.max.z - b.min.z;
      const h = b.max.y - b.min.y;
      if (h < 0.3 || b.min.y > 0.8 || b.max.y < 0.35 || b.max.y > 3.5 || w >= 10 || d >= 7.5) return;
      out.push({ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z });
    });
    this.solids = out;
  }

  private nearStation(): Station | null {
    const p = this.pl;
    if (!p) return null;
    let best: Station | null = null;
    let bd = 1;
    for (const s of this.stations) {
      const k = Math.hypot(p.x - s.x, p.z - s.z) / s.reach;
      if (k <= bd) {
        bd = k;
        best = s;
      }
    }
    return best;
  }

  private useStation(): void {
    const s = this.nearStation();
    if (!s) return;
    if (s.id === 'leave') this.o.onLeave?.();
    else if (s.id === 'sleep') {
      // In the game the Sleep action goes to the realm first and the nap plays when it succeeds; a bare scene just plays it.
      if (this.o.onStation) this.o.onStation('sleep');
      else this.startSleep();
    }
    else this.o.onStation?.(s.id);
  }

  /** The farm stations say what they would do right now, from the chain record. */
  private farmLabels(t: TavernJson | null, grow: ReturnType<typeof farmGrowth>, town: StageData['town']): void {
    const set = (id: string, label: string) => {
      const s = this.stations.find((x) => x.id === id);
      if (s) s.label = label;
    };
    if (!t || !grow) return;
    set(
      'harvest',
      grow.storeFull
        ? 'Your store is full. Sell some first, then harvest (E)'
        : grow.ready > 0
          ? `Harvest the field: about ${grow.ready} ${grow.crop} (E)`
          : 'Still sprouting. Harvest anyway (E)',
    );
    set('seeds', `You are growing ${grow.crop}. Switch to ${grow.crop === 'hops' ? 'grain' : 'hops'} seeds (E)`);
    const pick = sellPick(t);
    const unit = pick ? townFarmUnitCg(town, pick.name) : null;
    set(
      'sell',
      pick
        ? unit === null
          ? `Sell ${pick.qty} ${pick.name} to the Town Farm (E)`
          : `Sell ${pick.qty} ${pick.name}: ${(unit / 100).toFixed(2)} gold each, ${((unit * pick.qty) / 100).toFixed(2)} gold in all (E)`
        : 'Nothing in store to sell yet. Harvest first (E)',
    );
  }

  // ------------------------------------------------------------------ camera, talk, sleep
  /** Keep turning while a key or button is held: -1 left, 1 right, 0 stop. */
  setTurning(dir: -1 | 0 | 1): void {
    this.turning = dir;
  }

  /** Turn the view 45 degrees so you can see round things. */
  rotate(dir: -1 | 1): void {
    this.yawT += (dir * Math.PI) / 4;
  }

  private applyCamera(dt: number): void {
    this.yawT += this.turning * 2.2 * dt;
    this.yaw += (this.yawT - this.yaw) * Math.min(1, dt * 9);
    const c = Math.cos(this.yaw);
    const sn = Math.sin(this.yaw);
    const b = this.camBase;
    const l = this.camLook;
    this.camera.position.set(l.x + b.x * c + b.z * sn, l.y + b.y * this.pitch, l.z - b.x * sn + b.z * c);
    this.camera.lookAt(l);
    // A wall between you and the room goes see-through, so turning the view never hides the inside.
    const cp = this.camera.position;
    const fade = (m: THREE.Mesh | null, solid: boolean) => {
      if (!m) return;
      const mm = m.material as THREE.MeshStandardMaterial;
      const want = solid ? 1 : 0.1;
      mm.transparent = true;
      mm.opacity += (want - mm.opacity) * Math.min(1, dt * 8);
      mm.depthWrite = mm.opacity > 0.9;
    };
    fade(this.wallBack, cp.z > -1);
    fade(this.wallLeft, cp.x > -1.5);
  }

  /** A buyer walks to the Town Farm stand after a real sale. Called only when a sell has gone through, so what you see matches the chain. */
  showSale(qty: number, crop: 'grain' | 'hops'): void {
    if (this.disposed || this.o.kind !== 'farm') return;
    this.addShopper(90 + (qty % 7), { x: 0, z: 5.9 }, { x: 6.6, z: 0.9 }, { x: 7.2, z: -2.4 }, [`${qty} ${crop} for the Town Farm, please.`, 'Weighed and paid. Thank you!'], 0.2, [[[0, 4.5], [4.8, 3.2]]], qty, true);
  }

  /** Show what the player is doing right now ("Harvesting the field…") over their head, or clear it. */
  setBusy(text: string | null): void {
    this.busyText = text;
    if (this.busyBubble) {
      const mm = this.busyBubble.material as THREE.MeshBasicMaterial;
      mm.map = text ? this.bubbleFor(text) : null;
      mm.needsUpdate = true;
    }
  }

  private bubbleFor(text: string): THREE.CanvasTexture {
    let tex = this.bubbleTex.get(text);
    if (tex) return tex;
    const w = 640;
    const h = 150;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#F4F0E6';
    g.strokeStyle = '#14212E';
    g.lineWidth = 8;
    const r = 30;
    g.beginPath();
    g.moveTo(r + 4, 4);
    g.arcTo(w - 4, 4, w - 4, h - 4, r);
    g.arcTo(w - 4, h - 4, 4, h - 4, r);
    g.arcTo(4, h - 4, 4, 4, r);
    g.arcTo(4, 4, w - 4, 4, r);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#14212E';
    g.font = '44px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2, w - 56);
    tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.bubbleTex.set(text, tex);
    return tex;
  }

  /** People talk: each pair takes turns, the speaker gets a speech bubble and the talking pose. */
  private chat(talkers: { b: Bobber; lift: number; standing: boolean }[], lines: string[], into: Pair[], parent: THREE.Object3D, offset = 0): void {
    const ts: Talker[] = talkers.map((t) => {
      const bubble = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.63), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false }));
      bubble.renderOrder = 6;
      bubble.visible = false;
      parent.add(bubble);
      return { ...t, bubble };
    });
    into.push({ talkers: ts, lines, period: 3.6, offset });
  }

  private stepChat(t: number): void {
    for (const pr of [...this.pairs, ...this.dynPairs]) {
      const clock = t + pr.offset;
      const k = Math.floor(clock / pr.period);
      const idx = ((k % pr.lines.length) + pr.lines.length) % pr.lines.length;
      const speaker = idx % pr.talkers.length;
      const talking = clock - k * pr.period < pr.period - 0.5;
      pr.talkers.forEach((tk, i) => {
        const on = talking && i === speaker;
        tk.bubble.visible = on;
        if (on) {
          const mm = tk.bubble.material as THREE.MeshBasicMaterial;
          const tex = this.bubbleFor(pr.lines[idx]!);
          if (mm.map !== tex) {
            mm.map = tex;
            mm.needsUpdate = true;
          }
          const r = tk.b.fig.root.position;
          tk.bubble.position.set(r.x, r.y + tk.lift, r.z);
          tk.bubble.quaternion.copy(this.camera.quaternion);
        }
        if (tk.standing) tk.b.mode = on ? 'chat' : 'idle';
      });
    }
  }

  /** Play the sleep scene (lights down, Zzz, wake up). The game calls this after the realm has accepted a Sleep. */
  sleepNow(): void {
    this.startSleep();
  }

  private startSleep(): void {
    const p = this.pl;
    if (!p || this.sleep) return;
    this.sleep = { t: 0 };
    this.target = null;
    this.keys.clear();
    this.sleepBase = { hemi: this.hemi.intensity, sun: this.sun.intensity, lamp: this.lamp.intensity };
    p.moving = false;
    p.fig.root.position.set(-2.95, 0.98, -3.05);
    p.fig.root.rotation.set(0, 0, Math.PI / 2);
    this.note = null;
  }

  /** Lights dim, Zzz floats up, then you wake, stretch and stand by the bed. Returns true while asleep. */
  private stepSleep(dt: number, t: number): boolean {
    const sl = this.sleep;
    const p = this.pl;
    if (!sl || !p) return false;
    sl.t += dt;
    const d = sl.t < 1.5 ? sl.t / 1.5 : sl.t < 5.5 ? 1 : Math.max(0, 1 - (sl.t - 5.5) / 1.2);
    const k = 1 - 0.88 * d;
    const b = this.sleepBase;
    this.hemi.intensity = b.hemi * k;
    this.sun.intensity = b.sun * k;
    this.lamp.intensity = b.lamp * k;
    (this.scene.background as THREE.Color).setHex(d > 0.5 ? 0x05080c : 0x0e151c);
    p.fig.animate(t, 'idle', 1);
    p.fig.root.position.set(-2.95, 0.98 + Math.sin(t * 1.6) * 0.01, -3.05);
    if (this.zzz) {
      this.zzz.visible = sl.t > 1.2 && sl.t < 5.6;
      const rise = (sl.t * 0.5) % 1;
      this.zzz.position.set(-4.3 + rise * 0.4, 1.7 + rise * 0.8, -3.0);
      this.zzz.quaternion.copy(this.camera.quaternion);
      (this.zzz.material as THREE.MeshBasicMaterial).opacity = 1 - rise;
    }
    if (sl.t >= 6.7) {
      this.sleep = null;
      this.hemi.intensity = b.hemi;
      this.sun.intensity = b.sun;
      this.lamp.intensity = b.lamp;
      (this.scene.background as THREE.Color).setHex(0x0e151c);
      p.x = -3.9;
      p.z = -1.7;
      p.fig.root.rotation.set(0, 0, 0);
      if (this.zzz) this.zzz.visible = false;
      this.note = { text: 'Good morning! You woke up rested.', until: t + 4 };
    }
    return true;
  }

  // ------------------------------------------------------------------ customers buying things
  /** Show a speech bubble at a spot for a few seconds. */
  private say(text: string, x: number, y: number, z: number, secs: number, t: number): void {
    let e = this.says.find((q) => t > q.until);
    if (!e) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.63), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false }));
      mesh.renderOrder = 6;
      this.scene.add(mesh);
      e = { mesh, until: 0 };
      this.says.push(e);
    }
    e.until = t + secs;
    const mm = e.mesh.material as THREE.MeshBasicMaterial;
    mm.map = this.bubbleFor(text);
    mm.needsUpdate = true;
    e.mesh.position.set(x, y, z);
    e.mesh.visible = true;
  }

  private segmentClear(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
    for (let i = 0; i <= n; i++) if (this.hits(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    return true;
  }

  /** A customer who walks in, buys something at the counter, talks to the shopkeeper, and leaves carrying it. */
  private addShopper(seed: number, door: { x: number; z: number }, spot: { x: number; z: number }, keeper: { x: number; z: number }, lines: [string, string], delay: number, routes: [number, number][][], n: number, once = false): void {
    const buy = this.freeNear(spot);
    let path: { x: number; z: number }[] | null = null;
    let buyAt = 2;
    for (const route of routes) {
      const via = route.map((m) => ({ x: m[0], z: m[1] }));
      const trial = [door, ...via, buy, ...[...via].reverse(), door];
      if (trial.slice(1).every((q, i) => this.segmentClear(trial[i]!, q))) {
        path = trial;
        buyAt = via.length + 1;
        break;
      }
    }
    if (!path) return;
    const b = this.person(seed, door.x, door.z, { mode: 'walk' });
    const item = box(0.26, 0.26, 0.26, mat([0xd62839, 0x2e8b57, 0x3a86ff, 0xe8a317][n % 4]!), 0.28, 0.95, 0.22);
    item.visible = false;
    b.fig.root.add(item);
    b.fig.root.visible = false;
    this.shoppers.push({ b, path, buy: buyAt, seg: 0, px: door.x, pz: door.z, phase: 0, tBuy: 0, wait: delay, item, keeper, said: 0, lines, once });
  }

  private stepShoppers(dt: number, t: number): void {
    for (const s of this.shoppers) {
      const root = s.b.fig.root;
      if (s.wait > 0) {
        s.wait -= dt;
        root.visible = false;
        if (s.wait <= 0) {
          s.seg = 0;
          s.px = s.path[0]!.x;
          s.pz = s.path[0]!.z;
          s.item.visible = false;
          s.phase = 0;
          root.visible = true;
        }
        continue;
      }
      if (s.phase === 1) {
        // At the counter: ask, get served, pay, take the goods.
        s.tBuy += dt;
        s.b.mode = 'chat';
        root.rotation.y = Math.atan2(s.keeper.x - s.px, s.keeper.z - s.pz);
        if (s.said === 0 && s.tBuy > 0.3) {
          s.said = 1;
          this.say(s.lines[0], s.px, 2.2, s.pz, 2.2, t);
        } else if (s.said === 1 && s.tBuy > 2.6) {
          s.said = 2;
          this.say(s.lines[1], s.keeper.x, 2.3, s.keeper.z, 2.2, t);
        } else if (s.said === 2 && s.tBuy > 4.2) {
          s.said = 3;
          s.item.visible = true;
        } else if (s.tBuy > 5.2) {
          s.phase = 0;
          s.said = 0;
          s.seg++;
        }
        root.position.set(s.px, 0.1, s.pz);
        continue;
      }
      const next = s.path[s.seg + 1];
      if (!next && s.once) {
        // A one-off buyer (a real sale) is done: take the figure out of the scene.
        root.visible = false;
        this.scene.remove(root);
        this.bobbers = this.bobbers.filter((q) => q !== s.b);
        this.shoppers = this.shoppers.filter((q) => q !== s);
        continue;
      }
      if (!next) {
        s.wait = 9 + (s.px % 1) * 6; // gone for a while, then someone comes in again
        root.visible = false;
        continue;
      }
      const dx = next.x - s.px;
      const dz = next.z - s.pz;
      const d = Math.hypot(dx, dz);
      const step = 1.3 * dt;
      s.b.mode = 'walk';
      if (d <= step) {
        s.px = next.x;
        s.pz = next.z;
        s.seg++;
        if (s.seg === s.buy) {
          s.phase = 1;
          s.tBuy = 0;
          s.said = 0;
        }
      } else {
        s.px += (dx / d) * step;
        s.pz += (dz / d) * step;
        root.rotation.y = Math.atan2(dx, dz);
      }
      root.position.set(s.px, 0.1, s.pz);
    }
    for (const e of this.says) {
      if (t > e.until) e.mesh.visible = false;
      else e.mesh.quaternion.copy(this.camera.quaternion);
    }
  }

  private stepPlayer(dt: number, t: number): void {
    const p = this.pl;
    if (!p) return;
    if (this.stepSleep(dt, t)) {
      this.o.onPrompt?.((this.lastPrompt = 'Zzz… press E to wake up') as string);
      return;
    }
    let dx = 0;
    let dz = 0;
    if (!this.typing()) {
      const k = this.keys;
      if (k.has('w') || k.has('arrowup')) dz -= 1;
      if (k.has('s') || k.has('arrowdown')) dz += 1;
      if (k.has('a') || k.has('arrowleft')) dx -= 1;
      if (k.has('d') || k.has('arrowright')) dx += 1;
    }
    if (dx !== 0 || dz !== 0) {
      // Keys are relative to the screen, so they follow the camera as it turns.
      const c = Math.cos(this.yaw);
      const sn = Math.sin(this.yaw);
      [dx, dz] = [dx * c + dz * sn, -dx * sn + dz * c];
    }
    if (dx === 0 && dz === 0 && this.target) {
      dx = this.target.x - p.x;
      dz = this.target.z - p.z;
      if (Math.hypot(dx, dz) < 0.15) {
        this.target = null;
        dx = dz = 0;
      }
    }
    p.moving = false;
    if (dx !== 0 || dz !== 0) {
      const len = Math.hypot(dx, dz);
      const step = Math.min(4.6 * dt, len);
      const mx = (dx / len) * step;
      const mz = (dz / len) * step;
      const nx = Math.max(this.bounds.x0, Math.min(this.bounds.x1, p.x + mx));
      const nz = Math.max(this.bounds.z0, Math.min(this.bounds.z1, p.z + mz));
      let moved = false;
      if (!this.hits(nx, p.z)) {
        p.x = nx;
        moved = moved || Math.abs(mx) > 1e-6;
      }
      if (!this.hits(p.x, nz)) {
        p.z = nz;
        moved = moved || Math.abs(mz) > 1e-6;
      }
      if (!moved) this.target = null; // walked into something, so stop
      p.fig.root.rotation.y = Math.atan2(dx, dz);
      p.moving = moved;
    }
    p.fig.root.position.set(p.x, 0.1, p.z);
    const waving = !p.moving && !this.reduced && t % 10 > 8;
    const working = !!this.busyText && !p.moving;
    p.fig.animate(t, p.moving ? 'walk' : working ? 'serve' : waving ? 'wave' : 'idle', 1.5);
    if (this.youRing) this.youRing.position.set(p.x, 0.09, p.z);
    if (this.busyBubble) {
      this.busyBubble.visible = !!this.busyText;
      if (this.busyText) {
        this.busyBubble.position.set(p.x, 2.5 + Math.sin(t * 5) * 0.05, p.z);
        this.busyBubble.quaternion.copy(this.camera.quaternion);
      }
    }
    // Work stations pulse, and the prompt follows whichever one is in reach.
    for (const s of this.stations) {
      if (!s.marker) continue;
      const near = this.nearStation() === s;
      const k = this.reduced ? 1 : 1 + Math.sin(t * 4) * 0.06;
      s.marker.scale.set(k * (near ? 1.15 : 1), 1, k * (near ? 1.15 : 1));
      s.marker.children[1]!.position.y = 2.1 + (this.reduced ? 0 : Math.sin(t * 3) * 0.12);
    }
    if (this.note && t > this.note.until) this.note = null;
    const label = this.note?.text ?? this.nearStation()?.label ?? null;
    if (label !== this.lastPrompt) {
      this.lastPrompt = label;
      this.o.onPrompt?.(label);
    }
  }

  // ------------------------------------------------------------------ loop
  private loop = (): void => {
    if (this.disposed || !this.renderer) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.applyCamera(dt);
    this.stepPlayer(dt, (now - this.t0) / 1000);
    if (this.farmer) {
      const t = this.reduced ? 0 : this.clock.getElapsedTime();
      // The farm hand works in one spot at the front of the rows, bent over the plants, instead of pacing the field.
      const f = this.farmer;
      f.fig.root.position.set(f.fromX, 0.1, f.z);
      f.fig.root.rotation.y = Math.PI;
      f.fig.animate(t, 'browse', 1);
      this.sway.forEach((pl, i) => (pl.rotation.z = Math.sin(t * 1.4 + i * 0.5) * 0.05));
    }
    if (!this.reduced) {
      const t = this.clock.getElapsedTime();
      this.bobbers.forEach((b) => b.fig.animate(t, b.mode));
      this.dynBobbers.forEach((b) => b.fig.animate(t, b.mode));
    } else {
      this.bobbers.forEach((b) => b.fig.animate(0, b.mode));
      this.dynBobbers.forEach((b) => b.fig.animate(0, b.mode));
    }
    this.stepChat((now - this.t0) / 1000);
    this.stepShoppers(dt, (now - this.t0) / 1000);
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.offInput.forEach((f) => f());
    this.offInput = [];
    this.ro?.disconnect();
    if (!this.renderer) return;
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      // Figure geometry and materials are shared with the city; leave them alone.
      if (!mesh.geometry?.userData?.shared) mesh.geometry?.dispose?.();
      const ms = mesh.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(ms) ? ms : ms ? [ms] : []).filter((mm) => !mm.userData?.shared).forEach((mm) => {
        (mm as Mat).map?.dispose();
        mm.dispose();
      });
    });
    this.bubbleTex.forEach((tx) => tx.dispose());
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.host) this.host.removeChild(this.renderer.domElement);
  }
}
