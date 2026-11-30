import * as THREE from 'three';

/**
 * The people of the town, in the tall "Amara" form from the character design: realistic
 * proportions, toon shading, jointed arms and legs (shoulder, elbow, hip, knee), and an outfit,
 * hair style and skin tone that vary per person. Original procedural art only.
 *
 * Units: one figure is about 1.85 units tall at scale 1, facing +z.
 */

export type HairStyle = 'locs' | 'puff' | 'crop' | 'bun' | 'wrap' | 'cap';
export type BottomStyle = 'trousers' | 'skirt' | 'shorts' | 'kaftan';

export type Look = {
  skin: number;
  hair: number;
  hairStyle: HairStyle;
  top: number;
  jacket: number | null;
  bottom: number;
  bottomStyle: BottomStyle;
  shoe: number;
  /** Head wrap or cap colour. */
  accent: number;
  /** Overall height factor (about 0.92 to 1.06). */
  height: number;
  /** Shoulder and waist width factor. */
  build: number;
};

export type Mode = 'walk' | 'idle' | 'sit' | 'chat' | 'wave' | 'serve' | 'browse';

const SKINS = [0x5b3a29, 0x7a4b31, 0x9b6240, 0x3f2a1f, 0x6d4430, 0xb07a52, 0x8a5636, 0x4d3022];
const HAIRS = [0x1a0f08, 0x2a1608, 0x3b2414, 0x120c0a, 0x4a2a14];
const TOPS = [0xf59e0b, 0x3a86ff, 0xd62839, 0x2e8b57, 0xf4f0e6, 0x8a5cf6, 0x1f9d8a, 0xe8c36b, 0xffffff];
const JACKETS = [0x14b8a6, 0x22313f, 0x6b3f22, 0x9a3b2f, 0x3a4a6b];
const BOTTOMS = [0xfbf7ee, 0x22313f, 0x3a4a6b, 0x6b5a45, 0x1b2733, 0x8a7d68];
const ACCENTS = [0xd62839, 0xf59e0b, 0x2e8b57, 0x8a5cf6, 0x3a86ff, 0xf4f0e6];
const SHOES = [0x6b3f22, 0x1b1b1b, 0x4a3424, 0xf4f0e6];
const STYLES: HairStyle[] = ['locs', 'puff', 'crop', 'bun', 'wrap', 'cap', 'crop', 'locs'];
const BOTTOM_STYLES: BottomStyle[] = ['trousers', 'trousers', 'skirt', 'shorts', 'kaftan', 'trousers'];

function hash(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length) % list.length]!;

/** A deterministic look for a townsperson. */
export function lookFor(seed: number): Look {
  const r = hash(seed + 11);
  const hairStyle = pick(r, STYLES);
  const bottomStyle = pick(r, BOTTOM_STYLES);
  return {
    skin: pick(r, SKINS),
    hair: pick(r, HAIRS),
    hairStyle,
    top: pick(r, TOPS),
    jacket: r() < 0.4 ? pick(r, JACKETS) : null,
    bottom: bottomStyle === 'kaftan' ? pick(r, TOPS) : pick(r, BOTTOMS),
    bottomStyle,
    shoe: pick(r, SHOES),
    accent: pick(r, ACCENTS),
    height: 0.92 + r() * 0.14,
    build: 0.92 + r() * 0.2,
  };
}

/** The player: the Amara outfit from the character design (teal jacket, amber top, cream trousers, boots, locs). */
export const PLAYER_LOOK: Look = {
  skin: 0x9b6240,
  hair: 0x2a1608,
  hairStyle: 'locs',
  top: 0xf59e0b,
  jacket: 0x14b8a6,
  bottom: 0xfbf7ee,
  bottomStyle: 'trousers',
  shoe: 0x6b3f22,
  accent: 0xf59e0b,
  height: 1.04,
  build: 1,
};

// ------------------------------------------------------------------ shared resources
// Geometries and materials are shared by every figure in every scene and never disposed by a
// scene's own teardown (userData.shared marks them).

const grad = (() => {
  const t = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

const mats = new Map<string, THREE.Material>();
function toon(color: number, double = false): THREE.Material {
  const key = `${color}-${double}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color, gradientMap: grad, side: double ? THREE.DoubleSide : THREE.FrontSide });
    m.userData.shared = true;
    mats.set(key, m);
  }
  return m;
}
const INK = (() => {
  const m = new THREE.MeshBasicMaterial({ color: 0x0c0914, side: THREE.BackSide });
  m.userData.shared = true;
  return m;
})();
const EYE = (() => {
  const m = new THREE.MeshBasicMaterial({ color: 0x140c08 });
  m.userData.shared = true;
  return m;
})();

function shared<T extends THREE.BufferGeometry>(g: T): T {
  g.userData.shared = true;
  return g;
}

const G = {
  pelvis: shared(new THREE.CylinderGeometry(0.15, 0.165, 0.24, 16)),
  torso: shared(new THREE.CylinderGeometry(0.16, 0.135, 0.36, 16)),
  jacket: shared(new THREE.CylinderGeometry(0.178, 0.168, 0.3, 16, 1, true, 0.55, Math.PI * 2 - 1.1)),
  shoulder: shared(new THREE.SphereGeometry(0.062, 10, 8)),
  neck: shared(new THREE.CylinderGeometry(0.042, 0.05, 0.12, 10)),
  head: shared(new THREE.SphereGeometry(0.115, 18, 14)),
  eye: shared(new THREE.SphereGeometry(0.016, 6, 5)),
  hairCap: shared(new THREE.SphereGeometry(0.126, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.54)),
  hairBall: shared(new THREE.SphereGeometry(0.1, 12, 10)),
  loc: shared(new THREE.SphereGeometry(0.04, 8, 6)),
  locHang: shared(new THREE.CapsuleGeometry(0.02, 0.2, 3, 6)),
  puff: shared(new THREE.SphereGeometry(0.16, 14, 10)),
  wrap: shared(new THREE.TorusGeometry(0.11, 0.05, 8, 18)),
  capCrown: shared(new THREE.CylinderGeometry(0.122, 0.128, 0.08, 14)),
  capBrim: shared(new THREE.BoxGeometry(0.2, 0.015, 0.14)),
  upperArm: shared(new THREE.CapsuleGeometry(0.05, 0.22, 4, 8)),
  forearm: shared(new THREE.CapsuleGeometry(0.043, 0.2, 4, 8)),
  hand: shared(new THREE.SphereGeometry(0.048, 8, 6)),
  thigh: shared(new THREE.CylinderGeometry(0.1, 0.088, 0.4, 12)),
  shin: shared(new THREE.CylinderGeometry(0.085, 0.068, 0.36, 12)),
  shoe: shared(new THREE.SphereGeometry(0.1, 10, 8)),
  skirt: shared(new THREE.CylinderGeometry(0.16, 0.27, 0.46, 16, 1, true)),
  kaftan: shared(new THREE.CylinderGeometry(0.17, 0.25, 0.78, 16, 1, true)),
};

type Limb = { top: THREE.Group; mid: THREE.Group };

export class Figure {
  readonly root = new THREE.Group();
  private hips = new THREE.Group();
  private headPivot = new THREE.Group();
  private armL!: Limb;
  private armR!: Limb;
  private legL!: Limb;
  private legR!: Limb;
  private readonly phase: number;
  private readonly look: Look;

  constructor(look: Look, opts: { scale?: number; outline?: boolean; seed?: number } = {}) {
    this.look = look;
    this.phase = ((opts.seed ?? 0) * 1.618) % (Math.PI * 2);
    const outline = !!opts.outline;
    const part = (geo: THREE.BufferGeometry, color: number, parent: THREE.Object3D, pos: [number, number, number], o: { scale?: [number, number, number]; rot?: [number, number, number]; double?: boolean; ink?: number } = {}) => {
      const m = new THREE.Mesh(geo, toon(color, o.double));
      m.position.set(...pos);
      if (o.scale) m.scale.set(...o.scale);
      if (o.rot) m.rotation.set(...o.rot);
      if (outline && !o.double) {
        const ink = new THREE.Mesh(geo, INK);
        ink.scale.setScalar(o.ink ?? 1.07);
        m.add(ink);
      }
      parent.add(m);
      return m;
    };
    const L = look;
    const sleeve = L.jacket ?? L.top;
    const lowerBody = L.bottomStyle === 'kaftan' ? L.bottom : L.bottom;
    this.root.add(this.hips);
    this.hips.position.y = 0.86;

    // Torso
    part(G.pelvis, lowerBody, this.hips, [0, 0.02, 0], { scale: [L.build, 1, 1] });
    part(G.torso, L.top, this.hips, [0, 0.3, 0], { scale: [L.build, 1, 0.95] });
    if (L.jacket !== null) part(G.jacket, L.jacket, this.hips, [0, 0.34, 0], { scale: [L.build, 1, 1], double: true });
    if (L.bottomStyle === 'skirt') part(G.skirt, L.bottom, this.hips, [0, -0.2, 0], { scale: [L.build, 1, 1], double: true });
    if (L.bottomStyle === 'kaftan') part(G.kaftan, L.bottom, this.hips, [0, -0.36, 0], { scale: [L.build, 1, 1], double: true });
    for (const s of [-1, 1]) part(G.shoulder, sleeve, this.hips, [s * 0.18 * L.build, 0.46, 0], { ink: 1.1 });
    part(G.neck, L.skin, this.hips, [0, 0.56, 0], { ink: 1.08 });

    // Head
    this.headPivot.position.set(0, 0.74, 0);
    this.headPivot.scale.setScalar(1.3);
    this.hips.add(this.headPivot);
    part(G.head, L.skin, this.headPivot, [0, 0, 0], { scale: [0.94, 1.1, 1], ink: 1.05 });
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(G.eye, EYE);
      e.position.set(s * 0.04, 0.012, 0.104);
      e.scale.set(1, 1.3, 0.6);
      this.headPivot.add(e);
    }
    this.buildHair(part);

    // Arms
    const arm = (s: number): Limb => {
      const top = new THREE.Group();
      top.position.set(s * 0.18 * L.build, 0.46, 0);
      part(G.upperArm, sleeve, top, [0, -0.15, 0], { ink: 1.08 });
      const mid = new THREE.Group();
      mid.position.set(0, -0.31, 0);
      top.add(mid);
      part(G.forearm, L.jacket !== null ? L.jacket : L.skin, mid, [0, -0.13, 0], { ink: 1.08 });
      part(G.hand, L.skin, mid, [0, -0.27, 0], { scale: [0.9, 1.15, 0.8], ink: 1.1 });
      this.hips.add(top);
      return { top, mid };
    };
    this.armL = arm(1);
    this.armR = arm(-1);

    // Legs
    const showShin = L.bottomStyle === 'trousers' || L.bottomStyle === 'kaftan';
    const leg = (s: number): Limb => {
      const top = new THREE.Group();
      top.position.set(s * 0.08 * L.build, 0, 0);
      part(G.thigh, L.bottomStyle === 'skirt' ? L.skin : L.bottom, top, [0, -0.2, 0], { ink: 1.05 });
      const mid = new THREE.Group();
      mid.position.set(0, -0.4, 0);
      top.add(mid);
      part(G.shin, showShin ? L.bottom : L.skin, mid, [0, -0.18, 0], { ink: 1.05 });
      part(G.shoe, L.shoe, mid, [0, -0.4, 0.05], { scale: [0.95, 0.62, 1.7], ink: 1.1 });
      this.hips.add(top);
      return { top, mid };
    };
    this.legL = leg(1);
    this.legR = leg(-1);

    this.root.scale.setScalar((opts.scale ?? 1) * L.height);
  }

  private buildHair(part: (geo: THREE.BufferGeometry, color: number, parent: THREE.Object3D, pos: [number, number, number], o?: { scale?: [number, number, number]; rot?: [number, number, number]; ink?: number }) => THREE.Mesh): void {
    const L = this.look;
    const H = this.headPivot;
    switch (L.hairStyle) {
      case 'locs': {
        part(G.hairCap, L.hair, H, [0, 0.006, -0.005], { rot: [-0.72, 0, 0], ink: 1.04 });
        part(G.hairBall, L.hair, H, [0, 0.15, -0.05], { scale: [1.12, 0.95, 1], ink: 1.06 });
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          part(G.loc, i % 3 === 0 ? 0xc9a43a : L.hair, H, [Math.cos(a) * 0.112, 0.14 + (i % 3) * 0.03 - 0.02, Math.sin(a) * 0.1 - 0.05], { ink: 1.1 });
        }
        for (const x of [-0.09, -0.03, 0.03, 0.09]) part(G.locHang, L.hair, H, [x, -0.06, -0.1], { rot: [0.25, 0, 0], ink: 1.1 });
        break;
      }
      case 'puff':
        part(G.hairCap, L.hair, H, [0, 0.006, -0.005], { rot: [-0.5, 0, 0], ink: 1.04 });
        part(G.puff, L.hair, H, [0, 0.15, -0.07], { ink: 1.05 });
        break;
      case 'crop':
        part(G.hairCap, L.hair, H, [0, 0.01, -0.004], { rot: [-0.45, 0, 0], ink: 1.03 });
        break;
      case 'bun':
        part(G.hairCap, L.hair, H, [0, 0.006, -0.005], { rot: [-0.6, 0, 0], ink: 1.04 });
        part(G.hairBall, L.hair, H, [0, 0.16, -0.06], { scale: [0.6, 0.55, 0.6], ink: 1.08 });
        break;
      case 'wrap':
        part(G.hairCap, L.accent, H, [0, 0.01, -0.005], { rot: [-0.55, 0, 0], ink: 1.04 });
        part(G.wrap, L.accent, H, [0, 0.11, -0.02], { rot: [Math.PI / 2 - 0.35, 0, 0], ink: 1.06 });
        part(G.hairBall, L.accent, H, [0, 0.2, -0.04], { scale: [0.9, 0.6, 0.7], ink: 1.06 });
        break;
      case 'cap':
        part(G.hairCap, L.hair, H, [0, 0.0, -0.004], { rot: [-0.45, 0, 0], ink: 1.03 });
        part(G.capCrown, L.accent, H, [0, 0.105, 0], { ink: 1.06 });
        part(G.capBrim, L.accent, H, [0, 0.075, 0.12], { rot: [0.12, 0, 0], ink: 1.08 });
        break;
    }
  }

  /** Height of the bottom of the pelvis above the feet when sitting, at this figure's scale. */
  seatHeight(): number {
    return 0.4 * this.root.scale.y;
  }

  /** Pose the figure for time t (seconds). `speed` scales the walk cycle. */
  animate(t: number, mode: Mode, speed = 1): void {
    const ph = this.phase;
    const { hips, headPivot: head, armL, armR, legL, legR } = this;
    hips.rotation.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    hips.position.y = 0.86;
    for (const l of [legL, legR]) {
      l.top.rotation.set(0, 0, 0);
      l.mid.rotation.set(0, 0, 0);
    }
    armL.top.rotation.set(0, 0, 0.1);
    armR.top.rotation.set(0, 0, -0.1);
    armL.mid.rotation.set(-0.15, 0, 0);
    armR.mid.rotation.set(-0.15, 0, 0);

    if (mode === 'walk') {
      const f = t * 5.2 * speed + ph;
      const s = Math.sin(f);
      legL.top.rotation.x = -s * 0.5;
      legR.top.rotation.x = s * 0.5;
      legL.mid.rotation.x = Math.max(0, Math.sin(f + 1.2)) * 0.75;
      legR.mid.rotation.x = Math.max(0, -Math.sin(f + 1.2)) * 0.75;
      armL.top.rotation.x = s * 0.42;
      armR.top.rotation.x = -s * 0.42;
      armL.mid.rotation.x = -0.3 - Math.max(0, s) * 0.3;
      armR.mid.rotation.x = -0.3 - Math.max(0, -s) * 0.3;
      hips.position.y = 0.85 + Math.abs(Math.cos(f)) * 0.025;
      hips.rotation.y = s * 0.06;
      hips.rotation.z = s * 0.02;
      head.rotation.y = -s * 0.05;
      return;
    }
    if (mode === 'sit') {
      hips.position.y = 0.5;
      legL.top.rotation.x = legR.top.rotation.x = -1.45;
      legL.mid.rotation.x = legR.mid.rotation.x = 1.4;
      armL.top.rotation.x = armR.top.rotation.x = -0.35;
      armL.mid.rotation.x = armR.mid.rotation.x = -0.9;
      head.rotation.y = Math.sin(t * 0.35 + ph) * 0.4;
      head.rotation.x = Math.sin(t * 0.5 + ph) * 0.05;
      hips.position.y += Math.sin(t * 1.8 + ph) * 0.004;
      return;
    }
    // Standing modes breathe and look around.
    hips.position.y = 0.86 + Math.sin(t * 2 + ph) * 0.004;
    hips.rotation.z = Math.sin(t * 0.7 + ph) * 0.012;
    head.rotation.y = Math.sin(t * 0.3 + ph) * 0.35;
    if (mode === 'idle') {
      // Visible idle: weight shifts from foot to foot, arms swing loosely, and the head glances about.
      const sh = Math.sin(t * 1.3 + ph);
      hips.position.y = 0.86 + Math.abs(sh) * -0.012 + Math.sin(t * 2.4 + ph) * 0.006;
      hips.rotation.z = sh * 0.05;
      hips.rotation.y = Math.sin(t * 0.9 + ph) * 0.1;
      legL.top.rotation.z = Math.max(0, sh) * 0.05;
      legR.top.rotation.z = Math.min(0, sh) * 0.05;
      armL.top.rotation.x = Math.sin(t * 1.3 + ph + 1) * 0.16;
      armR.top.rotation.x = -Math.sin(t * 1.3 + ph + 1) * 0.16;
      armL.mid.rotation.x = -0.2 - Math.max(0, Math.sin(t * 0.8 + ph)) * 0.15;
      armR.mid.rotation.x = -0.2 - Math.max(0, -Math.sin(t * 0.8 + ph)) * 0.15;
      head.rotation.y = Math.sin(t * 0.7 + ph) * 0.5;
      head.rotation.x = Math.sin(t * 0.45 + ph) * 0.06;
    }
    if (mode === 'chat') {
      armR.top.rotation.x = -0.45 + Math.sin(t * 2.6 + ph) * 0.25;
      armR.mid.rotation.x = -1.1 + Math.sin(t * 3.1 + ph) * 0.2;
      head.rotation.x = Math.max(0, Math.sin(t * 2.2 + ph)) * 0.12;
      head.rotation.y = Math.sin(t * 0.5 + ph) * 0.15;
    } else if (mode === 'wave') {
      armR.top.rotation.set(0, 0, -2.6);
      armR.mid.rotation.set(0, 0, -0.3 + Math.sin(t * 8) * 0.5);
    } else if (mode === 'serve') {
      armL.top.rotation.x = armR.top.rotation.x = -0.5 + Math.sin(t * 1.5 + ph) * 0.1;
      armL.mid.rotation.x = armR.mid.rotation.x = -1.0;
      hips.rotation.x = 0.05;
    } else if (mode === 'browse') {
      armL.top.rotation.x = -0.25;
      armL.mid.rotation.x = -1.2;
      head.rotation.x = 0.18;
      head.rotation.y = Math.sin(t * 0.6 + ph) * 0.45;
    }
  }
}
