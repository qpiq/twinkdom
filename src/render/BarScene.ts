/**
 * Night: bar interior stage from the bartender's point of view (OrthographicCamera).
 * Customers sit behind the counter facing camera as manga portrait sprites; staff mingle at the ends.
 * Neon name sign, rainbow neon arc, pendant lamps, booths, alley window, LED counter strip.
 */
import * as THREE from 'three';
import { BAR_TIERS } from '../sim/district';
import type { BarState, Customer, GameState } from '../sim/state';
import type { StaffMember } from '../sim/staff';
import { portraitCanvas, portraitKey, type PortraitSpec } from './portraits';
import { glowTexture, lanternTexture, neonSignTexture, PRIDE, wallpaperTexture, woodTexture } from './textures';

const VIEW = 8.4;
const SPRITE_W = 2.3;
const SPRITE_H = SPRITE_W * (320 / 256);
const COUNTER_TOP = 1.25;

interface Seat {
  pos: THREE.Vector3;
  scale: number;
}

interface Actor {
  id: string;
  sprite: THREE.Sprite;
  seat: number;
  state: 'enter' | 'idle' | 'happy' | 'sad' | 'gone';
  t: number;
  low: boolean;
}

const WALL_HUES = ['#5a2a6a', '#3a2a6a', '#6a2a4a', '#2a3a6a'];

export class BarScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  private seats: Seat[] = [];
  private readonly actors = new Map<string, Actor>();
  private readonly seatOwner = new Map<number, string>();
  private readonly spritePool: THREE.Sprite[] = [];
  private readonly textures = new Map<string, THREE.CanvasTexture>();
  private readonly staffSprites: THREE.Sprite[] = [];
  private readonly sign: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly wallMat: THREE.MeshStandardMaterial;
  private readonly arcMats: THREE.MeshBasicMaterial[] = [];
  private readonly lampGlows: THREE.Sprite[] = [];
  private readonly lampLights: THREE.PointLight[] = [];
  private readonly selectGlow: THREE.Sprite;
  private readonly ledMat: THREE.MeshBasicMaterial;
  private barKey = '';
  private viewH = VIEW;
  private time = 0;
  private fever = false;
  selectedId: string | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly tmp = new THREE.Vector3();

  constructor() {
    this.camera = new THREE.OrthographicCamera(-8, 8, VIEW / 2, -VIEW / 2, 0.1, 100);
    this.camera.position.set(0, 3.4, 14);
    this.camera.lookAt(0, 2.75, 0);
    this.scene.background = new THREE.Color(0x120a1e);

    this.scene.add(new THREE.HemisphereLight(0xffc8e8, 0x201030, 0.9));
    const key = new THREE.DirectionalLight(0xffe0c8, 1.2);
    key.position.set(-3, 8, 10);
    this.scene.add(key);

    // Back wall + floor
    this.wallMat = new THREE.MeshStandardMaterial({ map: wallpaperTexture(WALL_HUES[0]), roughness: 0.9 });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(36, 10), this.wallMat);
    wall.position.set(0, 4, -4);
    // Plain upper wall + crown molding so tall (portrait) views never show the void.
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(36, 14), new THREE.MeshStandardMaterial({ color: 0x3a1a4a, roughness: 0.9 }));
    upper.position.set(0, 15.98, -4.01);
    const molding = new THREE.Mesh(new THREE.BoxGeometry(36, 0.18, 0.2), new THREE.MeshStandardMaterial({ color: 0xc89a3a, metalness: 0.6, roughness: 0.35 }));
    molding.position.set(0, 9, -3.9);
    this.scene.add(upper, molding);
    this.scene.add(wall);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 12), new THREE.MeshStandardMaterial({ color: 0x2a1626, roughness: 0.4, metalness: 0.2 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 0);
    this.scene.add(floor);

    // Alley window with lantern glow
    const win = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.8), new THREE.MeshBasicMaterial({ map: windowTexture() }));
    win.position.set(-5.6, 4.1, -3.95);
    this.scene.add(win);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.0, 0.08), new THREE.MeshStandardMaterial({ color: 0x1a0e14 }));
    frame.position.set(-5.6, 4.1, -4.0);
    this.scene.add(frame);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), new THREE.MeshStandardMaterial({ map: lanternTexture('虹'), emissive: 0xff3020, emissiveIntensity: 1.1 }));
    lantern.scale.y = 1.35;
    lantern.position.set(5.8, 4.3, -3.5);
    this.scene.add(lantern);

    // Neon name sign + rainbow neon arc
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.6), new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, color: new THREE.Color(1.12, 1.12, 1.12) }));
    this.sign.position.set(0, 4.85, -3.9);
    this.scene.add(this.sign);
    PRIDE.forEach((c, i) => {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.2), toneMapped: false });
      const r = 3.6 - i * 0.14;
      const arc = new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 6, 64, Math.PI), mat);
      arc.position.set(0, 4.3, -3.92);
      this.scene.add(arc);
      this.arcMats.push(mat);
    });

    // Booths along the back wall
    const boothMat = new THREE.MeshStandardMaterial({ color: 0x7a1838, roughness: 0.55 });
    const tableMat = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.4 });
    for (const x of [-6, 6]) {
      const back = new THREE.Mesh(new THREE.BoxGeometry(3, 1.6, 0.4), boothMat);
      back.position.set(x, 0.8, -3.6);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(3, 0.5, 1), boothMat);
      seat.position.set(x, 0.25, -3.1);
      const table = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 20), tableMat);
      table.position.set(x, 1.0, -2.4);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 8), tableMat);
      leg.position.set(x, 0.5, -2.4);
      this.scene.add(back, seat, table, leg);
    }

    // Shelf with bottles behind the second row
    const shelfMat = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.5 });
    const glow = glowTexture();
    for (const y of [2.6, 3.4]) {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.08, 0.4), shelfMat);
      shelf.position.set(0, y, -3.7);
      this.scene.add(shelf);
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 0.04), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 0.7, 1.2), toneMapped: false }));
      strip.position.set(0, y - 0.06, -3.48);
      this.scene.add(strip);
      const bottleGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.5, 8);
      const neckGeo = new THREE.CylinderGeometry(0.03, 0.05, 0.2, 6);
      for (let i = 0; i < 14; i++) {
        const hue = (i * 47 + y * 100) % 360;
        const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue / 360, 0.6, 0.45), roughness: 0.15, metalness: 0.1, emissive: new THREE.Color().setHSL(hue / 360, 0.8, 0.3), emissiveIntensity: 0.35 });
        const b = new THREE.Mesh(bottleGeo, mat);
        b.position.set(-3 + i * 0.46, y + 0.29, -3.7);
        const n = new THREE.Mesh(neckGeo, mat);
        n.position.set(b.position.x, y + 0.64, -3.7);
        this.scene.add(b, n);
      }
    }

    // Pendant lamps
    for (const x of [-4.5, -1.5, 1.5, 4.5]) {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 2, 4), new THREE.MeshBasicMaterial({ color: 0x0a0a0a }));
      cord.position.set(x, 7.2, -1);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.35, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xc89a3a, metalness: 0.7, roughness: 0.3, side: THREE.DoubleSide }));
      shade.position.set(x, 6.1, -1);
      const bulb = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffc890, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      bulb.position.set(x, 5.85, -0.95);
      bulb.scale.setScalar(1.3);
      const light = new THREE.PointLight(0xffb878, 6, 7, 1.6);
      light.position.set(x, 5.6, -0.5);
      this.scene.add(cord, shade, bulb, light);
      this.lampGlows.push(bulb);
      this.lampLights.push(light);
    }

    // Counter (foreground) with wood top and LED rainbow strip
    const counter = new THREE.Mesh(new THREE.BoxGeometry(20, COUNTER_TOP, 1.2), new THREE.MeshStandardMaterial({ color: 0x24121e, roughness: 0.5 }));
    counter.position.set(0, COUNTER_TOP / 2, 2.0);
    counter.renderOrder = 5;
    this.scene.add(counter);
    const top = new THREE.Mesh(new THREE.BoxGeometry(20.2, 0.12, 1.5), new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.25, metalness: 0.1 }));
    top.position.set(0, COUNTER_TOP + 0.06, 2.0);
    this.scene.add(top);
    const led = new THREE.Mesh(new THREE.PlaneGeometry(20, 0.09), new THREE.MeshBasicMaterial({ map: rainbowStripTexture(), toneMapped: false, color: new THREE.Color(1.3, 1.3, 1.3) }));
    led.position.set(0, COUNTER_TOP - 0.08, 2.61);
    this.ledMat = led.material as THREE.MeshBasicMaterial;
    this.scene.add(led);
    // Glassware on the counter
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0.6, transparent: true, opacity: 0.6 });
    for (const x of [-7.4, -6.9, 6.9, 7.4]) {
      const g = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.3, 12), glassMat);
      g.position.set(x, COUNTER_TOP + 0.27, 2.0);
      this.scene.add(g);
    }

    this.selectGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xff7ad0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.selectGlow.scale.set(2.6, 3, 1);
    this.scene.add(this.selectGlow);
  }

  // ------------------------------------------------------------------ layout

  private layoutSeats(count: number): void {
    const row1 = Math.min(count, 7);
    const row2 = count - row1;
    this.seats = [];
    const spacing1 = Math.min(2.45, 12.6 / Math.max(1, row1));
    const s1 = row1 > 5 ? 0.88 : 1;
    for (let i = 0; i < row1; i++) {
      this.seats.push({ pos: new THREE.Vector3((i - (row1 - 1) / 2) * spacing1, COUNTER_TOP + SPRITE_H * 0.3 * s1, 0.4), scale: s1 });
    }
    // Back row stands in the lounge, offset half a seat so faces peek between the front row.
    const spacing2 = Math.min(spacing1, 12.6 / Math.max(1, row2));
    for (let i = 0; i < row2; i++) {
      this.seats.push({ pos: new THREE.Vector3((i - (row2 - 1) / 2) * spacing2 + spacing1 / 2, COUNTER_TOP + 2.45, -1.4), scale: 0.6 });
    }
    // Fill seats center-out within each row so small crowds gather in the middle.
    const byRow = (a: Seat, b: Seat) => (a.scale === b.scale ? Math.abs(a.pos.x) - Math.abs(b.pos.x) : b.scale - a.scale);
    this.seats.sort(byRow);
  }

  private texture(spec: PortraitSpec): THREE.CanvasTexture {
    const key = portraitKey(spec);
    let t = this.textures.get(key);
    if (!t) {
      t = new THREE.CanvasTexture(portraitCanvas(spec));
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      if (this.textures.size > 120) {
        const [oldKey, old] = this.textures.entries().next().value as [string, THREE.CanvasTexture];
        old.dispose();
        this.textures.delete(oldKey);
      }
      this.textures.set(key, t);
    }
    return t;
  }

  private takeSprite(): THREE.Sprite {
    const s = this.spritePool.pop() ?? new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, alphaTest: 0.02 }));
    s.visible = true;
    s.material.color.setRGB(1, 1, 1);
    s.material.opacity = 1;
    this.scene.add(s);
    return s;
  }

  private releaseSprite(s: THREE.Sprite): void {
    s.visible = false;
    this.scene.remove(s);
    this.spritePool.push(s);
  }

  // ------------------------------------------------------------------ state

  /** Rebuild signage/layout when the active bar changes; reconcile customers every frame. */
  sync(state: GameState): void {
    const barId = state.activeBarId;
    const bar = barId ? state.bars[barId] : undefined;
    if (!bar) return;
    const staff = bar.staffIds.map((id) => state.roster[id]).filter((s): s is StaffMember => Boolean(s));
    const key = `${bar.id}|${bar.name}|${staff.map((s) => s.id).join(',')}`;
    if (key !== this.barKey) {
      this.barKey = key;
      this.rebuildBar(bar, staff);
    }
    const night = state.night;
    const present = new Set<string>();
    if (night) {
      for (const c of night.customers) {
        if (c.barId !== bar.id) continue;
        present.add(c.id);
        if (!this.actors.has(c.id)) this.addCustomer(c);
        const a = this.actors.get(c.id);
        if (a) a.low = c.patience / c.maxPatience < 0.3;
      }
    }
    for (const a of this.actors.values()) {
      if (!present.has(a.id) && (a.state === 'enter' || a.state === 'idle')) this.leave(a.id, 'sad');
    }
  }

  private rebuildBar(bar: BarState, staff: StaffMember[]): void {
    for (const a of this.actors.values()) this.releaseSprite(a.sprite);
    this.actors.clear();
    this.seatOwner.clear();
    this.layoutSeats(BAR_TIERS[bar.tier].seats);
    this.sign.material.map?.dispose();
    this.sign.material.map = neonSignTexture(bar.name, ['#ff5ec8', '#5ef0ff', '#ffe45e', '#b48cff'][bar.id.length % 4], BAR_TIERS[bar.tier].name, 640, 200);
    this.sign.material.needsUpdate = true;
    const hueIndex = Number(bar.id.replace(/\D/g, '')) % WALL_HUES.length;
    this.wallMat.map?.dispose();
    this.wallMat.map = wallpaperTexture(WALL_HUES[hueIndex]);
    this.wallMat.needsUpdate = true;

    for (const s of this.staffSprites) this.releaseSprite(s);
    this.staffSprites.length = 0;
    staff.forEach((st, i) => {
      const s = this.takeSprite();
      s.material.map = this.texture({ kind: 'staff', level: st.level, look: st.look, seed: hashId(st.id), face: st.face });
      s.material.needsUpdate = true;
      // Right side first: the left edge is covered by the bar tabs.
      const side = i === 1 ? -1 : 1;
      const slot = i === 2 ? 1 : 0;
      s.position.set(side * (6.55 - slot * 0.9), COUNTER_TOP + 0.75 + slot * 0.25, 0.9 - slot * 0.9);
      s.scale.set(SPRITE_W * 0.85, SPRITE_H * 0.85, 1);
      s.renderOrder = 4;
      this.staffSprites.push(s);
    });
  }

  private addCustomer(c: Customer): void {
    let seat = -1;
    for (let i = 0; i < this.seats.length; i++) {
      if (!this.seatOwner.has(i)) {
        seat = i;
        break;
      }
    }
    if (seat < 0) return;
    this.seatOwner.set(seat, c.id);
    const s = this.takeSprite();
    s.material.map = this.texture({ kind: 'customer', archetype: c.archetypeId, seed: c.lookSeed });
    s.material.needsUpdate = true;
    s.renderOrder = seat < 7 ? 3 : 1;
    this.actors.set(c.id, { id: c.id, sprite: s, seat, state: 'enter', t: 0, low: false });
  }

  leave(customerId: string, mood: 'happy' | 'sad'): void {
    const a = this.actors.get(customerId);
    if (!a || a.state === 'happy' || a.state === 'sad') return;
    a.state = mood;
    a.t = 0;
    if (mood === 'sad') a.sprite.material.color.setRGB(0.6, 0.66, 0.9);
  }

  setFever(on: boolean): void {
    this.fever = on;
  }

  // ------------------------------------------------------------------ queries

  headPosition(customerId: string, out: THREE.Vector3): THREE.Vector3 | null {
    const a = this.actors.get(customerId);
    if (!a) return null;
    const seat = this.seats[a.seat];
    return out.copy(seat.pos).setY(seat.pos.y + SPRITE_H * 0.42 * seat.scale);
  }

  /** Top-centre edge of a seated guest's portrait frame (where the order bubble sits). */
  frameTop(customerId: string, out: THREE.Vector3): THREE.Vector3 | null {
    const a = this.actors.get(customerId);
    if (!a) return null;
    const seat = this.seats[a.seat];
    return out.copy(seat.pos).setY(seat.pos.y + SPRITE_H * 0.5 * seat.scale);
  }

  /** Screen point (CSS px) just above a guest's portrait frame, for the order bubble. */
  project(customerId: string, width: number, height: number): { x: number; y: number; scale: number } | null {
    const a = this.actors.get(customerId);
    if (!a || a.state === 'gone') return null;
    if (!this.frameTop(customerId, this.tmp)) return null;
    this.tmp.project(this.camera);
    return { x: ((this.tmp.x + 1) / 2) * width, y: ((1 - this.tmp.y) / 2) * height, scale: this.seats[a.seat].scale };
  }

  pick(clientX: number, clientY: number, rect: DOMRect): string | null {
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    let best: { id: string; order: number } | null = null;
    for (const a of this.actors.values()) {
      if (a.state !== 'idle' && a.state !== 'enter') continue;
      const hit = this.raycaster.intersectObject(a.sprite, false)[0];
      if (hit && (!best || a.sprite.renderOrder > best.order)) best = { id: a.id, order: a.sprite.renderOrder };
    }
    return best?.id ?? null;
  }

  pixelsPerUnit(heightPx: number): number {
    return heightPx / this.viewH;
  }

  frameBounds(out: THREE.Box2): THREE.Box2 {
    out.min.set(this.camera.left + 0.3, -0.2);
    out.max.set(this.camera.right - 0.3, VIEW);
    return out;
  }

  // ------------------------------------------------------------------ frame

  update(dt: number): void {
    this.time += dt;
    for (const a of this.actors.values()) {
      const seat = this.seats[a.seat];
      a.t += dt;
      const s = a.sprite;
      const w = SPRITE_W * seat.scale;
      const h = SPRITE_H * seat.scale;
      let y = seat.pos.y + Math.sin(this.time * 2.2 + a.seat) * 0.03;
      let x = seat.pos.x;
      let k = 1;
      switch (a.state) {
        case 'enter': {
          const t = Math.min(1, a.t / 0.35);
          k = 0.6 + 0.4 * easeOutBack(t);
          s.material.opacity = t;
          if (t >= 1) a.state = 'idle';
          break;
        }
        case 'idle':
          if (a.low) x += Math.sin(this.time * 40) * 0.025;
          break;
        case 'happy': {
          const t = a.t / 0.6;
          y += Math.sin(Math.min(1, t) * Math.PI) * 0.5 + t * 0.3;
          s.material.opacity = 1 - Math.max(0, t - 0.4) / 0.6;
          if (t >= 1) a.state = 'gone';
          break;
        }
        case 'sad': {
          const t = a.t / 0.7;
          y -= t * 0.6;
          x += Math.sin(t * 20) * 0.05 * (1 - t);
          s.material.opacity = 1 - t;
          if (t >= 1) a.state = 'gone';
          break;
        }
        case 'gone':
          break;
      }
      if (a.state === 'gone') {
        this.releaseSprite(s);
        this.actors.delete(a.id);
        if (this.seatOwner.get(a.seat) === a.id) this.seatOwner.delete(a.seat);
        continue;
      }
      s.position.set(x, y, seat.pos.z);
      s.scale.set(w * k, h * k, 1);
    }

    // Selection halo
    const sel = this.selectedId ? this.actors.get(this.selectedId) : undefined;
    const glowMat = this.selectGlow.material;
    if (sel && (sel.state === 'idle' || sel.state === 'enter')) {
      const seat = this.seats[sel.seat];
      this.selectGlow.position.set(seat.pos.x, seat.pos.y, seat.pos.z - 0.05);
      this.selectGlow.scale.set(2.8 * seat.scale, 3.4 * seat.scale, 1);
      glowMat.opacity = 0.75 + Math.sin(this.time * 6) * 0.2;
    } else glowMat.opacity = 0;

    // Fever: cycle lamp colors and pump the neon
    const pump = this.fever ? 1.5 + Math.sin(this.time * 10) * 0.3 : 1.2;
    this.arcMats.forEach((m, i) => m.color.set(PRIDE[i]).multiplyScalar(pump));
    this.ledMat.map!.offset.x = this.fever ? (this.time * 0.5) % 1 : (this.time * 0.05) % 1;
    this.lampGlows.forEach((g, i) => {
      if (this.fever) g.material.color.setHSL(((this.time * 0.4 + i * 0.25) % 1), 0.9, 0.65);
      else g.material.color.set(0xffc890);
    });
    this.lampLights.forEach((l, i) => {
      if (this.fever) l.color.setHSL(((this.time * 0.4 + i * 0.25) % 1), 0.9, 0.6);
      else l.color.set(0xffb878);
    });
  }

  resize(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    // Portrait screens: keep the whole counter in view by fixing a minimum width,
    // and lift the stage so it sits above the bottom tray.
    let halfH = VIEW / 2;
    let halfW = halfH * aspect;
    if (halfW < 6.6) {
      halfW = 6.6;
      halfH = halfW / aspect;
    }
    this.viewH = halfH * 2;
    // Negative shift looks higher, pushing the counter down toward the tray on tall screens.
    const shift = -(halfH - VIEW / 2) * 0.13;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.position.set(0, 3.4 - shift, 14);
    this.camera.lookAt(0, 2.75 - shift, 0);
    this.camera.updateProjectionMatrix();
  }
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rainbowStripTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 4;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    PRIDE.forEach((col, i) => g.addColorStop(i / PRIDE.length, col));
    g.addColorStop(1, PRIDE[0]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.x = 3;
  return t;
}

function windowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 144);
    g.addColorStop(0, '#1a1040');
    g.addColorStop(1, '#5a2a6a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 144);
    const colors = ['#ff5ec8', '#5ef0ff', '#ffe45e', '#ff9a5e'];
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = colors[i % 4];
      ctx.globalAlpha = 0.6;
      ctx.fillRect(10 + i * 28, 40 + ((i * 37) % 50), 16, 30 + ((i * 13) % 30));
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = '#ff4030';
      ctx.beginPath();
      ctx.ellipse(30 + i * 50, 20, 8, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#120a14';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 144);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
