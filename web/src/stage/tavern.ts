import * as THREE from 'three';
import { sceneModel, type SceneModel, type StageData } from './model';

export type { StageData } from './model';

/**
 * The street at night, in 3D (original low-poly art, no third-party assets).
 * A cutaway joint with a zinc roof, a painted signboard, a counter with crew behind it,
 * plastic chairs on the pavement, string lights, a sodium street lamp and a suya grill.
 * Everything that changes is driven by real chain reads through sceneModel().
 */

const C = {
  zinc: 0x14212e,
  lamp: 0xffb000,
  chalk: 0xf4f0e6,
  green: 0x2e8b57,
  red: 0xd62839,
  blue: 0x3a86ff,
};

const SKIN = [0x5b3a29, 0x7a4b31, 0x9a6440, 0x3f2a1f, 0x6d4430];
const CLOTH = [C.blue, C.red, C.green, 0xffb000, 0xf4f0e6, 0x8a5cf6, 0x1f9d8a];

type Mat = THREE.MeshStandardMaterial;
const mat = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): Mat =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, flatShading: true, ...extra });

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return mesh;
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  draw(g);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.25, 'rgba(255,220,150,0.6)');
    r.addColorStop(1, 'rgba(255,180,0,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

function smokeTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 30);
    r.addColorStop(0, 'rgba(230,230,235,0.55)');
    r.addColorStop(1, 'rgba(230,230,235,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
}

const DISPLAY = '"Alfa Slab One", Georgia, serif';
const BODY = '"Atkinson Hyperlegible Next", system-ui, sans-serif';

export class TavernStage {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private hemi = new THREE.HemisphereLight(0x9fb7d0, 0x1a1410, 0.6);
  private moon = new THREE.DirectionalLight(0xbfd0ff, 0.6);
  private barLight = new THREE.PointLight(0xffc56b, 0, 14, 1.6);
  private stringLight = new THREE.PointLight(0xffb000, 0, 12, 1.6);
  private streetLight = new THREE.PointLight(0xffa62b, 0, 16, 1.4);
  private dynamic = new THREE.Group();
  private bulbs: THREE.Mesh[] = [];
  private glows: THREE.Sprite[] = [];
  private smoke: THREE.Sprite[] = [];
  private bobbers: { obj: THREE.Object3D; base: number; phase: number; pop?: number }[] = [];
  private walkers = new THREE.Group();
  private walkerData: { obj: THREE.Object3D; speed: number; z: number; offset: number }[] = [];
  private introAt = -1;
  private prevCustomers = -1;
  private windows: THREE.Mesh[] = [];
  private signMesh!: THREE.Mesh;
  private boardMesh!: THREE.Mesh;
  private jarFill!: THREE.Mesh;
  private grillTop!: THREE.Mesh;
  private lampHead!: THREE.Mesh;
  private glowTex = glowTexture();
  private smokeTex = smokeTexture();
  private model: SceneModel | null = null;
  private raf = 0;
  private disposed = false;
  private reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private ro: ResizeObserver | null = null;
  private clock = new THREE.Clock();

  constructor(private readonly host: HTMLElement) {
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      this.disposed = true;
      host.dataset.webgl = 'off';
      host.textContent = 'The 3D street needs WebGL, which this browser has turned off.';
      return;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.innerHTML = '';
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-hidden', 'true');

    this.camera.position.set(5.5, 4.4, 14);
    this.camera.lookAt(0.3, 1.5, -0.6);
    this.moon.position.set(-6, 10, 6);
    this.scene.add(this.hemi, this.moon, this.barLight, this.stringLight, this.streetLight, this.dynamic, this.walkers);
    this.barLight.position.set(0, 2.6, -1);
    this.stringLight.position.set(0, 2.8, 2.2);
    this.streetLight.position.set(6.9, 4.2, 3.4);

    this.buildStreet();
    this.buildJoint();
    this.resize();
    if (typeof ResizeObserver === 'function') {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(host);
    }
    void document.fonts?.load(`48px ${DISPLAY}`).then(() => {
      if (this.model) this.paintTextures(this.model);
    });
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
    const view = 9.6;
    this.camera.left = (-view * aspect) / 2;
    this.camera.right = (view * aspect) / 2;
    this.camera.top = view / 2;
    this.camera.bottom = -view / 2;
    this.camera.updateProjectionMatrix();
  }

  private buildStreet(): void {
    const s = this.scene;
    s.add(box(40, 0.1, 30, mat(0x1b2733), 0, -0.1, 0));
    s.add(box(24, 0.25, 3.2, mat(0x46525c), 0, 0.02, 2.4));
    s.add(box(24, 0.3, 0.2, mat(0x8b939a), 0, 0.05, 4.05));
    // Road markings
    for (let i = -10; i <= 10; i += 3) s.add(box(1.4, 0.02, 0.15, mat(0xd8c88f), i, -0.04, 6.4));
    // Neighbouring buildings with windows that light at night.
    const blocks: [number, number, number, number][] = [
      [-9.5, 6, 5.5, -3],
      [9.5, 7, 5, -3.5],
      [-15, 8, 5, -6],
      [15, 5, 5, -5],
    ];
    blocks.forEach(([x, h, w, z], bi) => {
      s.add(box(w, h, 4, mat(bi % 2 ? 0x2a3846 : 0x243240), x, h / 2, z));
      s.add(box(w + 0.3, 0.2, 4.3, mat(0x6e7780), x, h + 0.1, z));
      for (let r = 0; r < Math.floor(h / 1.6); r++) {
        for (let c = 0; c < 3; c++) {
          const win = box(0.7, 0.8, 0.05, mat(0x0f1820, { emissive: new THREE.Color(0xffc870), emissiveIntensity: 0 }),
            x - w / 2 + 1 + c * ((w - 2) / 2), 1.2 + r * 1.6, z + 2.03);
          win.userData.lit = (bi * 7 + r * 3 + c * 5) % 4 !== 0;
          this.windows.push(win);
          s.add(win);
        }
      }
    });
    // Street lamp.
    const pole = mat(0x2b2f33, { metalness: 0.5, roughness: 0.5 });
    s.add(box(0.15, 4.4, 0.15, pole, 7.6, 2.2, 3.6));
    s.add(box(0.9, 0.1, 0.1, pole, 7.2, 4.4, 3.6));
    this.lampHead = box(0.5, 0.18, 0.35, mat(0x332a14, { emissive: new THREE.Color(C.lamp), emissiveIntensity: 0 }), 6.8, 4.3, 3.6);
    s.add(this.lampHead);
    this.addGlow(6.8, 4.15, 3.6, 3.2);
    // Suya grill with smoke.
    s.add(box(1.4, 0.8, 0.7, mat(0x3a3a3a, { metalness: 0.4 }), -5.6, 0.55, 2.3));
    this.grillTop = box(1.3, 0.08, 0.6, mat(0x2a1208, { emissive: new THREE.Color(0xff5a1f), emissiveIntensity: 0.9 }), -5.6, 0.98, 2.3);
    s.add(this.grillTop);
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smokeTex, transparent: true, depthWrite: false, opacity: 0.6 }));
      sp.userData.phase = i / 6;
      sp.position.set(-5.6, 1.2, 2.3);
      this.smoke.push(sp);
      s.add(sp);
    }
  }

  private addGlow(x: number, y: number, z: number, size: number): THREE.Sprite {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: 0xffc04d, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0,
    }));
    sp.position.set(x, y, z);
    sp.scale.setScalar(size);
    this.glows.push(sp);
    this.scene.add(sp);
    return sp;
  }

  private buildJoint(): void {
    const s = this.scene;
    const plaster = mat(0xe6dcc6);
    const band = mat(0x236b45);
    // Back and side walls (front is cut away so the camera sees inside).
    s.add(box(8.4, 1.2, 0.25, band, 0, 0.6, -3));
    s.add(box(8.4, 2.0, 0.25, plaster, 0, 2.2, -3));
    for (const x of [-4.1, 4.1]) {
      s.add(box(0.25, 1.2, 4.2, band, x, 0.6, -1));
      s.add(box(0.25, 2.0, 4.2, plaster, x, 2.2, -1));
    }
    s.add(box(8.4, 0.12, 4.4, mat(0x5a4632), 0, 0.06, -1));
    // Zinc roof with corrugations.
    const zinc = mat(0x9aa4ad, { metalness: 0.6, roughness: 0.4 });
    const roof = box(9.4, 0.08, 5.2, zinc, 0, 3.55, -1.4);
    roof.rotation.x = -0.16;
    s.add(roof);
    for (let x = -4.5; x <= 4.5; x += 0.45) {
      const rib = box(0.06, 0.08, 5.2, mat(0x7d8790, { metalness: 0.6 }), x, 3.62, -1.4);
      rib.rotation.x = -0.16;
      s.add(rib);
    }
    // Front posts.
    for (const x of [-4.1, 4.1]) s.add(box(0.25, 3.3, 0.25, mat(0x4a3424), x, 1.65, 1.1));
    // Signboard (texture painted later).
    this.signMesh = box(6.4, 0.9, 0.12, mat(0xffffff), 0, 4.1, 1.5);
    s.add(this.signMesh);
    // Counter, shelves, bottles.
    s.add(box(5.6, 1.1, 0.8, mat(0x6b3f24), 0, 0.6, -1.3));
    s.add(box(5.8, 0.1, 0.95, mat(0x3a2416), 0, 1.2, -1.3));
    s.add(box(4.6, 0.08, 0.4, mat(0x4a3424), 1.2, 1.7, -2.75));
    s.add(box(4.6, 0.08, 0.4, mat(0x4a3424), 1.2, 2.4, -2.75));
    const bottleCols = [0x1f6b3a, 0x7a4a12, 0x2a5a2f, 0x8a6a1a];
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 9; i++) {
        const b = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.1, 0.45, 6),
          mat(bottleCols[(i + row) % 4]!, { roughness: 0.3, emissive: new THREE.Color(bottleCols[(i + row) % 4]!), emissiveIntensity: 0.15 }),
        );
        b.position.set(-0.75 + i * 0.47, 1.97 + row * 0.7, -2.75);
        s.add(b);
      }
    }
    // Chalkboard on the left inner wall (prices painted later).
    this.boardMesh = box(2.0, 1.35, 0.06, mat(0xffffff), -2.6, 2.15, -2.84);
    s.add(this.boardMesh);
    // Tip jar on the counter: glass plus a gold fill scaled by the season pot.
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.7, 12),
      new THREE.MeshStandardMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.25, roughness: 0.05 }));
    glass.position.set(2.3, 1.6, -1.2);
    s.add(glass);
    this.jarFill = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.66, 12),
      mat(0xd4a017, { metalness: 0.7, roughness: 0.3, emissive: new THREE.Color(0x6b4b00), emissiveIntensity: 0.4 }));
    this.jarFill.position.set(2.3, 1.27, -1.2);
    s.add(this.jarFill);
    // Bulb above the counter.
    s.add(box(0.05, 0.6, 0.05, mat(0x222222), 0, 2.9, -1));
    this.addGlow(0, 2.55, -1, 2.4);
    // String lights along the front, sagging between the posts.
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const x = -4.1 + t * 8.2;
      const y = 3.15 - Math.sin(t * Math.PI) * 0.55;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6),
        mat(0x3a3020, { emissive: new THREE.Color(i % 3 === 0 ? C.red : i % 3 === 1 ? C.lamp : C.green), emissiveIntensity: 0 }));
      bulb.position.set(x, y, 1.35);
      this.bulbs.push(bulb);
      s.add(bulb);
    }
    // Plastic chairs and tables on the pavement (static furniture; seats drawn from the model).
  }

  update(data: StageData): void {
    if (this.disposed || !this.renderer) return;
    const m = sceneModel(data);
    this.model = m;
    this.applyLighting(m);
    this.paintTextures(m);
    this.rebuildPeople(m);
    this.rebuildWalkers(m.walkers);
    if (this.introAt < 0) this.introAt = this.reduced ? -2 : this.clock.getElapsedTime();
    const fill = Math.max(0.02, m.potFill);
    this.jarFill.scale.y = fill;
    this.jarFill.position.y = 0.94 + 0.33 * fill;
  }

  private applyLighting(m: SceneModel): void {
    const sky = m.noData ? 0x0b121a : m.night ? 0x0e1a26 : m.dusk ? 0x3a3150 : 0x8fb8d6;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(sky, 22, 46);
    this.hemi.intensity = m.night ? 0.35 : m.dusk ? 0.55 : 1.0;
    this.hemi.color.set(m.night ? 0x5a6f8a : 0xcfe3f5);
    this.moon.intensity = m.night ? 0.35 : 1.1;
    this.moon.color.set(m.night ? 0x9fb4ff : 0xfff1d6);
    const lit = (m.night || m.dusk) && m.open;
    this.barLight.intensity = m.open ? (m.night ? 14 : 6) : 0;
    this.stringLight.intensity = lit ? 10 : 0;
    this.streetLight.intensity = m.night || m.dusk ? 22 : 0;
    (this.lampHead.material as Mat).emissiveIntensity = m.night || m.dusk ? 2.2 : 0;
    this.bulbs.forEach((b) => ((b.material as Mat).emissiveIntensity = lit ? 2.4 : 0));
    this.glows.forEach((g, i) => {
      const on = i === 0 ? m.night || m.dusk : lit || (i === 1 && m.open && m.night);
      (g.material as THREE.SpriteMaterial).opacity = on ? 0.55 : 0;
    });
    this.windows.forEach((w) => ((w.material as Mat).emissiveIntensity = m.night && w.userData.lit ? 0.9 : 0));
    (this.grillTop.material as Mat).emissiveIntensity = m.open ? 1.2 : 0.1;
    this.smoke.forEach((sp) => (sp.visible = m.open && !m.noData));
  }

  private paintTextures(m: SceneModel): void {
    const signMat = this.signMesh.material as Mat;
    signMat.map?.dispose();
    signMat.map = canvasTexture(1024, 160, (g) => {
      g.fillStyle = m.open || m.noData ? '#D62839' : '#5b1a21';
      g.fillRect(0, 0, 1024, 160);
      g.strokeStyle = '#F4F0E6';
      g.lineWidth = 8;
      g.strokeRect(10, 10, 1004, 140);
      g.fillStyle = m.neon && m.night ? '#FFB000' : '#F4F0E6';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const text = m.dormant ? `${m.sign} (closed)` : m.sign;
      let size = 92;
      g.font = `${size}px ${DISPLAY}`;
      while (g.measureText(text).width > 940 && size > 40) {
        size -= 4;
        g.font = `${size}px ${DISPLAY}`;
      }
      g.fillText(text, 512, 86);
    });
    signMat.emissive = new THREE.Color(m.neon && m.night ? 0x332200 : 0x000000);
    signMat.needsUpdate = true;

    const boardMat = this.boardMesh.material as Mat;
    boardMat.map?.dispose();
    boardMat.map = canvasTexture(512, 336, (g) => {
      g.fillStyle = '#1f2b24';
      g.fillRect(0, 0, 512, 336);
      g.strokeStyle = '#6b3f24';
      g.lineWidth = 14;
      g.strokeRect(0, 0, 512, 336);
      g.fillStyle = '#F4F0E6';
      g.font = `44px ${DISPLAY}`;
      g.fillText('Today', 36, 70);
      g.font = `34px ${BODY}`;
      const rows = m.prices.length ? m.prices : [];
      if (!rows.length) g.fillText('prices not loaded', 36, 140);
      rows.slice(0, 4).forEach((p, i) => {
        g.fillText(p.name, 36, 130 + i * 50);
        g.textAlign = 'right';
        g.fillText(`${p.price}`, 476, 130 + i * 50);
        g.textAlign = 'left';
      });
    });
    boardMat.needsUpdate = true;

    for (const c of [...this.dynamic.children]) {
      if (c.userData.banner) this.dynamic.remove(c);
    }
    if (m.event) {
      const tex = canvasTexture(1024, 128, (g) => {
        g.fillStyle = '#FFB000';
        g.fillRect(0, 0, 1024, 128);
        g.fillStyle = '#14212E';
        g.font = `64px ${DISPLAY}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(`Today: ${m.event}`, 512, 68);
      });
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 0.7), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      banner.position.set(0, 2.95, 1.5);
      banner.userData.banner = true;
      this.dynamic.add(banner);
    }
  }

  private rebuildPeople(m: SceneModel): void {
    for (const c of [...this.dynamic.children]) {
      if (!c.userData.banner) this.dynamic.remove(c);
    }
    this.bobbers = [];
    // Chairs and tables: up to 8 seats on the pavement, in pairs around small tables.
    const seats = Math.min(8, m.seats);
    for (let i = 0; i < seats; i++) {
      const pair = Math.floor(i / 2);
      const side = i % 2 === 0 ? -1 : 1;
      const tx = -3.2 + pair * 2.2;
      const cx = tx + side * 0.6;
      const chairColor = pair % 2 === 0 ? C.blue : C.red;
      if (i % 2 === 0) {
        this.dynamic.add(box(0.9, 0.06, 0.9, mat(pair % 2 === 0 ? C.red : C.blue), tx, 0.85, 2.4));
        this.dynamic.add(box(0.08, 0.7, 0.08, mat(0xdddddd), tx, 0.5, 2.4));
      }
      this.dynamic.add(box(0.5, 0.06, 0.5, mat(chairColor), cx, 0.55, 2.4));
      this.dynamic.add(box(0.06, 0.5, 0.5, mat(chairColor), cx + side * 0.25, 0.83, 2.4));
      if (i < m.customers) this.addPerson(cx, 0.6, 2.4, i, true, this.prevCustomers >= 0 && i >= this.prevCustomers);
    }
    this.prevCustomers = m.customers;
    // Crew behind the counter.
    m.crew.slice(0, 3).forEach((c, i) => {
      const x = -1.6 + i * 1.6;
      this.addPerson(x, 0.15, -2.1, i + 20, false);
      if (c.bubble) {
        const tex = canvasTexture(256, 112, (g) => {
          g.fillStyle = '#F4F0E6';
          g.beginPath();
          g.roundRect(8, 8, 240, 74, 18);
          g.fill();
          g.beginPath();
          g.moveTo(110, 80);
          g.lineTo(128, 106);
          g.lineTo(146, 80);
          g.fill();
          g.fillStyle = '#14212E';
          g.font = `40px ${BODY}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(c.bubble!, 128, 46);
        });
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
        sp.scale.set(1.3, 0.57, 1);
        sp.position.set(x, 2.55, -2.1);
        this.dynamic.add(sp);
      }
    });
  }

  private rebuildWalkers(n: number): void {
    if (this.walkerData.length === n) return;
    this.walkers.clear();
    this.walkerData = [];
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      const cloth = CLOTH[(i * 3 + 1) % CLOTH.length]!;
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.55, 3, 8), mat(cloth));
      body.position.y = 0.85;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), mat(SKIN[(i + 2) % SKIN.length]!));
      head.position.y = 1.45;
      const legs = box(0.3, 0.5, 0.18, mat(0x2b2f33), 0, 0.3, 0);
      g.add(body, head, legs);
      const dir = i % 2 === 0 ? 1 : -1;
      const z = dir > 0 ? 3.1 : 3.6;
      g.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      this.walkers.add(g);
      this.walkerData.push({ obj: g, speed: dir * (0.8 + (i % 3) * 0.25), z, offset: i * 7.3 });
    }
  }

  private addPerson(x: number, y: number, z: number, seed: number, seated: boolean, pop = false): void {
    const g = new THREE.Group();
    const cloth = CLOTH[seed % CLOTH.length]!;
    const skin = SKIN[seed % SKIN.length]!;
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, seated ? 0.35 : 0.6, 3, 8), mat(cloth));
    body.position.y = seated ? 0.45 : 0.75;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 10, 8), mat(skin));
    head.position.y = seated ? 0.95 : 1.42;
    g.add(body, head);
    if (!seated) {
      const legs = box(0.32, 0.5, 0.2, mat(0x2b2f33), 0, 0.25, 0);
      g.add(legs);
    }
    g.position.set(x, y, z);
    g.rotation.y = seated ? (seed % 2 ? -0.6 : 0.6) : 0;
    this.dynamic.add(g);
    if (pop && !this.reduced) g.scale.setScalar(0.01);
    this.bobbers.push({ obj: g, base: y, phase: seed * 0.9, pop: pop && !this.reduced ? this.clock.getElapsedTime() : undefined });
  }

  private loop = (): void => {
    if (this.disposed || !this.renderer) return;
    this.raf = requestAnimationFrame(this.loop);
    const t = this.clock.getElapsedTime();
    this.walkerData.forEach((w, i) => {
      const span = 30;
      const x = ((((this.reduced ? 0 : t) * w.speed + w.offset) % span) + span) % span - span / 2;
      w.obj.position.set(x, Math.abs(Math.sin(t * 6 + i)) * (this.reduced ? 0 : 0.05), w.z);
    });
    if (!this.reduced) {
      this.bobbers.forEach((b) => {
        b.obj.position.y = b.base + Math.sin(t * 1.6 + b.phase) * 0.025;
        if (b.pop !== undefined) {
          const k = Math.min(1, (t - b.pop) / 0.6);
          b.obj.scale.setScalar(Math.max(0.01, 1 - Math.pow(1 - k, 3)));
          if (k >= 1) b.pop = undefined;
        }
      });
      this.smoke.forEach((sp) => {
        const p = (t * 0.25 + (sp.userData.phase as number)) % 1;
        sp.position.set(-5.6 + Math.sin(p * 6 + t) * 0.25, 1.2 + p * 3, 2.3 - p * 0.6);
        sp.scale.setScalar(0.6 + p * 1.6);
        (sp.material as THREE.SpriteMaterial).opacity = 0.55 * (1 - p);
      });
      if (this.model && (this.model.night || this.model.dusk) && this.model.open) {
        // One orchestrated moment on load: the string lights come on bulb by bulb, then shimmer.
        const since = this.introAt >= 0 ? t - this.introAt : 99;
        this.bulbs.forEach((b, i) => {
          const on = since > 0.4 + i * 0.07;
          (b.material as Mat).emissiveIntensity = on ? 2.1 + Math.sin(t * 3 + i * 1.7) * 0.35 : 0;
        });
        const sm = this.signMesh.material as Mat;
        sm.emissiveIntensity = Math.min(1, since / 1.2);
      }
    }
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    if (!this.renderer) return;
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const ms = mesh.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(ms) ? ms : ms ? [ms] : []).forEach((mm) => {
        (mm as Mat).map?.dispose();
        mm.dispose();
      });
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.host) this.host.removeChild(this.renderer.domElement);
  }
}
