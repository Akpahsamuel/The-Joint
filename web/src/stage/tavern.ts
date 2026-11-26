import * as THREE from 'three';
import type { CrewJson, TownJson, VillagerJson } from '../chain/reads';

export type StageData = {
  town: TownJson | null;
  crew: CrewJson | null;
  villagers: (VillagerJson | null)[];
};

/**
 * Original orthographic cutaway tavern (no third-party art).
 * Day/night from game hour; crew dots + need bubbles from JSON reads.
 */
export class TavernStage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private root = new THREE.Group();
  private villagerGroup = new THREE.Group();
  private bubbleGroup = new THREE.Group();
  private sun: THREE.DirectionalLight;
  private ambient: THREE.AmbientLight;
  private raf = 0;
  private disposed = false;

  constructor(private readonly host: HTMLElement) {
    const w = Math.max(host.clientWidth, 320);
    const h = Math.max(host.clientHeight, 180);
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      // jsdom / headless without WebGL — keep a plain placeholder.
      this.disposed = true;
      this.renderer = null as unknown as THREE.WebGLRenderer;
      this.camera = null as unknown as THREE.OrthographicCamera;
      this.sun = null as unknown as THREE.DirectionalLight;
      this.ambient = null as unknown as THREE.AmbientLight;
      host.textContent = 'Town stage (WebGL unavailable)';
      return;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.setClearColor(0x2a1c14, 1);
    host.innerHTML = '';
    host.appendChild(this.renderer.domElement);

    const aspect = w / h;
    const view = 8;
    this.camera = new THREE.OrthographicCamera(
      (-view * aspect) / 2,
      (view * aspect) / 2,
      view / 2,
      -view / 2,
      0.1,
      100,
    );
    this.camera.position.set(6, 5, 8);
    this.camera.lookAt(0, 1, 0);

    this.ambient = new THREE.AmbientLight(0xffe7c8, 0.55);
    this.sun = new THREE.DirectionalLight(0xfff2dd, 0.85);
    this.sun.position.set(4, 8, 2);
    this.scene.add(this.ambient, this.sun, this.root, this.villagerGroup, this.bubbleGroup);
    this.buildRoom();
    this.loop();
  }

  private buildRoom(): void {
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b3f24, roughness: 0.85 });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(10, 0.2, 6), wood);
    floor.position.y = -0.1;
    const back = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 0.2), wood);
    back.position.set(0, 2, -3);
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4, 6), wood);
    left.position.set(-5, 2, 0);
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(6, 0.4, 1.2),
      new THREE.MeshStandardMaterial({ color: 0x8a5530, roughness: 0.7 }),
    );
    bar.position.set(0, 0.5, -1.2);
    const hearth = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 1.6, 0.6),
      new THREE.MeshStandardMaterial({ color: 0x3a2a22, emissive: 0xc45c26, emissiveIntensity: 0.35 }),
    );
    hearth.position.set(-3.2, 0.8, -2.4);
    this.root.add(floor, back, left, bar, hearth);
  }

  update(data: StageData): void {
    if (this.disposed || !this.renderer) return;
    const hour = data.town?.hour ?? 12;
    const night = hour < 6 || hour >= 20;
    this.renderer.setClearColor(night ? 0x12151c : 0x87a0b8, 1);
    this.ambient.intensity = night ? 0.25 : 0.65;
    this.sun.intensity = night ? 0.15 : 0.9;
    this.sun.color.set(night ? 0x8899cc : 0xfff2dd);

    while (this.villagerGroup.children.length) {
      this.villagerGroup.remove(this.villagerGroup.children[0]!);
    }
    while (this.bubbleGroup.children.length) {
      this.bubbleGroup.remove(this.bubbleGroup.children[0]!);
    }

    const ids = (data.crew?.crew ?? []).filter(Boolean);
    ids.forEach((_id, i) => {
      const body = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.25, 0.55, 4, 8),
        new THREE.MeshStandardMaterial({ color: 0xd9cbb8, roughness: 0.6 }),
      );
      const x = -2 + i * 1.6;
      body.position.set(x, 0.7, 0.6);
      this.villagerGroup.add(body);

      const v = data.villagers[i];
      const need = lowestNeed(v);
      if (need) {
        const bubble = makeBubble(need);
        bubble.position.set(x, 1.7, 0.6);
        this.bubbleGroup.add(bubble);
      }
    });
  }

  private loop = (): void => {
    if (this.disposed || !this.renderer) return;
    this.raf = requestAnimationFrame(this.loop);
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    if (!this.renderer) return;
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.host) {
      this.host.removeChild(this.renderer.domElement);
    }
  }
}

function lowestNeed(v: VillagerJson | null | undefined): string | null {
  const n = v?.needs;
  if (!n) return null;
  const entries: [string, number][] = [
    ['thirst', n.thirst],
    ['fun', n.fun],
    ['energy', n.energy],
  ];
  entries.sort((a, b) => a[1]! - b[1]!);
  const [name, val] = entries[0]!;
  if (val > 500) return null;
  return name;
}

function makeBubble(label: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff8f0';
  ctx.strokeStyle = '#6b3f24';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 48, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1c1410';
  ctx.font = '20px serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, 64, 36);
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
  const spr = new THREE.Sprite(mat);
  spr.scale.set(1.4, 0.7, 1);
  return spr;
}
