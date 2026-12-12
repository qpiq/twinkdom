/**
 * Celebration VFX: pooled star-glint particles (4-point sparkles, not round dots),
 * rainbow arcs on Fever, floating ¥ popups, and gloomy puffs on failed orders.
 * Pre-allocated, zero per-frame allocation; effect time is accumulated dt.
 */
import * as THREE from 'three';
import { drawPopupText, PRIDE } from './textures';

const MAX = 900;
const RAINBOW = PRIDE.map((c) => new THREE.Color(c));
const GOLD = [new THREE.Color('#fff1a8'), new THREE.Color('#ffc94a'), new THREE.Color('#ffffff')];
const PINK = [new THREE.Color('#ff7ac8'), new THREE.Color('#ffc2e6'), new THREE.Color('#ffffff')];
const GLOOM = [new THREE.Color('#8fa0c8'), new THREE.Color('#b8c4e0'), new THREE.Color('#6a7290')];
export type Palette = 'rainbow' | 'gold' | 'pink' | 'gloom';
const PALETTES: Record<Palette, THREE.Color[]> = { rainbow: RAINBOW, gold: GOLD, pink: PINK, gloom: GLOOM };

const vert = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aSpin;
attribute vec3 aColor;
uniform float uScale;
varying vec3 vColor;
varying float vAlpha;
varying float vSpin;
void main() {
  vColor = aColor;
  vAlpha = aAlpha;
  vSpin = aSpin;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale;
}`;

const frag = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying float vSpin;
uniform float uHdr;
void main() {
  if (vAlpha <= 0.001) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float c = cos(vSpin), s = sin(vSpin);
  p = mat2(c, -s, s, c) * p;
  float r = length(p);
  float core = exp(-r * r * 14.0);
  float rayX = max(0.0, 1.0 - abs(p.y) * 9.0) * max(0.0, 1.0 - abs(p.x));
  float rayY = max(0.0, 1.0 - abs(p.x) * 9.0) * max(0.0, 1.0 - abs(p.y));
  float glow = exp(-r * r * 3.0) * 0.25;
  float a = clamp(core + (rayX + rayY) * 0.9 + glow, 0.0, 1.0) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * (1.0 + core * uHdr), a);
}`;

interface Popup {
  sprite: THREE.Sprite;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  life: number;
  vy: number;
}

interface Arc {
  group: THREE.Group;
  mats: THREE.MeshBasicMaterial[];
  life: number;
  duration: number;
}

export class Vfx {
  readonly root = new THREE.Group();
  private readonly geom = new THREE.BufferGeometry();
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly col = new Float32Array(MAX * 3);
  private readonly size = new Float32Array(MAX);
  private readonly baseSize = new Float32Array(MAX);
  private readonly alpha = new Float32Array(MAX);
  private readonly spin = new Float32Array(MAX);
  private readonly spinV = new Float32Array(MAX);
  private readonly life = new Float32Array(MAX);
  private readonly maxLife = new Float32Array(MAX);
  private readonly gravity = new Float32Array(MAX);
  private cursor = 0;
  private readonly material: THREE.ShaderMaterial;
  private readonly popups: Popup[] = [];
  private popupCursor = 0;
  private readonly arcs: Arc[] = [];
  private feverBounds: THREE.Box2 | null = null;
  private feverZ = 0;
  private feverAcc = 0;
  private seed = 1;
  reducedMotion = false;

  constructor() {
    const g = this.geom;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSpin', new THREE.BufferAttribute(this.spin, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { uScale: { value: 40 }, uHdr: { value: 0.7 } },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(g, this.material);
    points.frustumCulled = false;
    points.renderOrder = 20;
    this.root.add(points);

    for (let i = 0; i < 14; i++) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 96;
      const ctx = c.getContext('2d');
      if (!ctx) continue;
      const texture = new THREE.CanvasTexture(c);
      texture.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false }));
      sprite.visible = false;
      sprite.renderOrder = 30;
      this.root.add(sprite);
      this.popups.push({ sprite, ctx, texture, life: 0, vy: 0 });
    }

    for (let i = 0; i < 2; i++) {
      const group = new THREE.Group();
      const mats: THREE.MeshBasicMaterial[] = [];
      RAINBOW.forEach((color, band) => {
        const mat = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.95), transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(new THREE.RingGeometry(1.5 - band * 0.12, 1.62 - band * 0.12, 48, 1, 0, Math.PI), mat);
        mesh.renderOrder = 15;
        group.add(mesh);
        mats.push(mat);
      });
      group.visible = false;
      this.root.add(group);
      this.arcs.push({ group, mats, life: 0, duration: 1.6 });
    }
  }

  private rand(): number {
    // Cheap deterministic LCG for VFX only (never touches gameplay RNG).
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** World-units -> pixels scale for point sizes (ortho camera). */
  setPixelScale(pixelsPerUnit: number): void {
    this.material.uniforms.uScale.value = pixelsPerUnit;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color, size: number, life: number, gravity: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = color.r;
    this.col[i * 3 + 1] = color.g;
    this.col[i * 3 + 2] = color.b;
    this.baseSize[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.gravity[i] = gravity;
    this.spin[i] = this.rand() * Math.PI;
    this.spinV[i] = (this.rand() - 0.5) * 6;
  }

  /** Radial sparkle burst with an upward bias (celebration). */
  burst(at: THREE.Vector3, palette: Palette = 'rainbow', count = 40, speed = 3, size = 0.28): void {
    const colors = PALETTES[palette];
    const n = this.reducedMotion ? Math.ceil(count / 3) : count;
    for (let k = 0; k < n; k++) {
      const a = this.rand() * Math.PI * 2;
      const sp = speed * (0.35 + this.rand() * 0.9);
      const up = palette === 'gloom' ? -0.4 : 1.2;
      this.emit(
        at.x, at.y, at.z,
        Math.cos(a) * sp, Math.sin(a) * sp * 0.8 + up * speed * 0.5, 0,
        colors[k % colors.length], size * (0.6 + this.rand() * 0.8), 0.7 + this.rand() * 0.6,
        palette === 'gloom' ? -1.5 : -4.5,
      );
    }
  }

  /** Sparkles orbiting upward in a spiral around a point (Fever start / milestone). */
  fountain(at: THREE.Vector3, count = 60): void {
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 6;
      this.emit(at.x + Math.cos(a) * 0.4, at.y, at.z, Math.cos(a) * 1.4, 3 + this.rand() * 3, 0, RAINBOW[k % 6], 0.3 + this.rand() * 0.3, 1.2 + this.rand() * 0.6, -3);
    }
  }

  yen(at: THREE.Vector3, text: string, color = '#ffd84a', scale = 1): void {
    const p = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % this.popups.length;
    if (!p) return;
    drawPopupText(p.ctx, text, color, 256, 96);
    p.texture.needsUpdate = true;
    p.sprite.position.copy(at);
    p.sprite.scale.set(2.2 * scale, 0.82 * scale, 1);
    p.sprite.visible = true;
    p.life = 1.1;
    p.vy = 1.6;
    (p.sprite.material as THREE.SpriteMaterial).opacity = 1;
  }

  rainbowArc(at: THREE.Vector3, scale = 2): void {
    const arc = this.arcs.find((a) => a.life <= 0) ?? this.arcs[0];
    arc.group.position.copy(at);
    arc.group.scale.setScalar(scale * 0.3);
    arc.group.userData.target = scale;
    arc.group.visible = true;
    arc.life = arc.duration;
  }

  /** Continuous rainbow sparkles drifting up along the frame edges while Fever is active. */
  setFever(bounds: THREE.Box2 | null, z = 0): void {
    this.feverBounds = bounds;
    this.feverZ = z;
  }

  update(dt: number): void {
    if (this.feverBounds) {
      this.feverAcc += dt * (this.reducedMotion ? 15 : 60);
      const b = this.feverBounds;
      while (this.feverAcc >= 1) {
        this.feverAcc -= 1;
        const side = this.rand();
        const x = side < 0.5 ? (side < 0.25 ? b.min.x : b.max.x) : b.min.x + this.rand() * (b.max.x - b.min.x);
        const y = side < 0.5 ? b.min.y + this.rand() * (b.max.y - b.min.y) : b.min.y;
        this.emit(x, y, this.feverZ, (this.rand() - 0.5) * 0.6, 1 + this.rand() * 1.5, 0, RAINBOW[Math.floor(this.rand() * 6)], 0.25 + this.rand() * 0.25, 1.4, 0);
      }
    }

    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i * 3 + 1] += this.gravity[i] * dt;
      const drag = 1 - Math.min(1, dt * 1.8);
      this.vel[i * 3] *= drag;
      this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.spin[i] += this.spinV[i] * dt;
      // Pop in fast, twinkle, fade out
      const twinkle = 0.75 + 0.25 * Math.sin(this.life[i] * 30 + i);
      this.alpha[i] = Math.min(1, (1 - t) * 8) * t * 1.4 * twinkle;
      this.size[i] = this.baseSize[i] * (0.5 + t * 0.7);
    }
    const a = this.geom.attributes;
    a.position.needsUpdate = true;
    a.aColor.needsUpdate = true;
    a.aSize.needsUpdate = true;
    a.aAlpha.needsUpdate = true;
    a.aSpin.needsUpdate = true;

    for (const p of this.popups) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.sprite.position.y += p.vy * dt;
      p.vy *= 1 - Math.min(1, dt * 2.5);
      const m = p.sprite.material as THREE.SpriteMaterial;
      m.opacity = Math.min(1, p.life * 3);
      if (p.life <= 0) p.sprite.visible = false;
    }

    for (const arc of this.arcs) {
      if (arc.life <= 0) continue;
      arc.life -= dt;
      const t = 1 - arc.life / arc.duration;
      const target = arc.group.userData.target as number;
      const grow = 1 - Math.pow(1 - Math.min(1, t * 2.5), 3);
      arc.group.scale.setScalar(target * (0.3 + 0.7 * grow));
      const op = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      for (const m of arc.mats) m.opacity = Math.max(0, op) * 0.55;
      if (arc.life <= 0) arc.group.visible = false;
    }
  }

  dispose(): void {
    this.geom.dispose();
    this.material.dispose();
    for (const p of this.popups) {
      p.texture.dispose();
      (p.sprite.material as THREE.SpriteMaterial).dispose();
    }
  }
}
