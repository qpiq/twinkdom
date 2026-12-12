/**
 * Morning: 2.5D Tokyo gay-district alley map under an OrthographicCamera.
 * Clickable lot buildings (owned = neon-lit bar with pride awning + flag, vacant = shuttered
 * "FOR LEASE"), rainbow crosswalks, chochin lantern strings, string lights, skyline filler.
 */
import * as THREE from 'three';
import { BAR_TIERS, DISTRICT_SLOTS, type BarTierId, type DistrictSlot } from '../sim/district';
import type { GameState } from '../sim/state';
import { asphaltTexture, facadeTexture, glowTexture, lanternTexture, leaseSignTexture, neonSignTexture, PRIDE } from './textures';

const LOT_SIZE: Record<BarTierId, [number, number, number]> = {
  tiny: [2.2, 1.7, 2.0],
  corner: [3.6, 2.4, 2.6],
  flagship: [5.0, 3.8, 3.2],
};
const NEON = ['#ff5ec8', '#5ef0ff', '#ffe45e', '#b48cff', '#7dff9a', '#ff9a5e'];
const CAM_DIR = new THREE.Vector3(1, 1.5, 1).normalize();

interface Lot {
  slot: DistrictSlot;
  group: THREE.Group;
  body: THREE.Mesh;
  frontMat: THREE.MeshStandardMaterial;
  sideMat: THREE.MeshStandardMaterial;
  sign: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  sideSign: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  awning: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  flag: THREE.Group;
  pool: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  signKey: string;
  owned: boolean | null;
  hover: number;
}

export class DistrictScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  private readonly lots = new Map<string, Lot>();
  private readonly pickables: THREE.Object3D[] = [];
  private readonly lanterns: THREE.Object3D[] = [];
  private readonly marker: THREE.Group;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly target = new THREE.Vector3(-0.5, 0, -1.8);
  private readonly desiredTarget = new THREE.Vector3(-0.5, 0, -1.8);
  private desiredZoom = 1;
  private readonly viewSize = 18.5;
  private viewH = 18.5;
  private time = 0;
  private selected: string | null = null;
  hovered: string | null = null;
  private readonly tmp = new THREE.Vector3();

  constructor() {
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 300);
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog(0x3a2454, 60, 110);

    this.scene.add(new THREE.HemisphereLight(0xfff0f8, 0x6a5a8a, 2.0));
    const sun = new THREE.DirectionalLight(0xfff2e0, 2.8);
    sun.position.set(14, 22, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -20;
    sc.right = 20;
    sc.top = 20;
    sc.bottom = -20;
    sc.near = 1;
    sc.far = 60;
    sun.shadow.bias = -0.0006;
    this.scene.add(sun);

    this.buildGround();
    this.buildSkyline();
    this.buildLanterns();
    for (const slot of DISTRICT_SLOTS) this.buildLot(slot);

    this.marker = new THREE.Group();
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.35),
      new THREE.MeshStandardMaterial({ color: 0xff7ad0, emissive: 0xff3fb0, emissiveIntensity: 1.6, roughness: 0.2, metalness: 0.3 }),
    );
    gem.scale.y = 1.5;
    this.marker.add(gem);
    this.marker.visible = false;
    this.scene.add(this.marker);
    this.placeCamera();
  }

  // ------------------------------------------------------------------ build

  private buildGround(): void {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 44), new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.85 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = -2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Sidewalk slabs under each row of lots
    const walk = new THREE.MeshStandardMaterial({ color: 0xd6c8e0, roughness: 0.9 });
    for (const [z, d, w] of [[3, 2.8, 16], [-1.5, 3.4, 15], [-6, 4.0, 13], [-10.5, 3, 28]] as const) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), walk);
      slab.position.set(0, 0.06, z);
      slab.receiveShadow = true;
      this.scene.add(slab);
    }

    // Rainbow crosswalks over the alley and the avenue
    const stripeGeo = new THREE.PlaneGeometry(0.34, 1.7);
    const addCrosswalk = (cx: number, cz: number) => {
      PRIDE.forEach((c, i) => {
        const m = new THREE.Mesh(stripeGeo, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.35, roughness: 0.6 }));
        m.rotation.x = -Math.PI / 2;
        m.position.set(cx - 1.1 + i * 0.44, 0.02, cz);
        m.receiveShadow = true;
        this.scene.add(m);
      });
    };
    addCrosswalk(0, 0.9);
    addCrosswalk(0, -3.6);
    addCrosswalk(-8.6, 0.9);

    // Center line dashes on the avenue
    const dash = new THREE.MeshBasicMaterial({ color: 0xfff1b0 });
    for (let x = -12; x <= 12; x += 1.6) {
      if (Math.abs(x) < 1.6) continue;
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.08), dash);
      d.rotation.x = -Math.PI / 2;
      d.position.set(x, 0.015, -3.6);
      this.scene.add(d);
    }

    // Vending machines (glowing) + potted plants for street life
    const vmColors = [0xff5050, 0x50a0ff, 0xffffff];
    [[-8.2, 4.4], [8.4, -0.2], [-1.2, -7.9], [8.6, 4.4]].forEach(([x, z], i) => {
      const vm = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.9, 0.4),
        new THREE.MeshStandardMaterial({ color: vmColors[i % 3], emissive: vmColors[i % 3], emissiveIntensity: 0.5, roughness: 0.4 }),
      );
      vm.position.set(x, 0.57, z);
      vm.castShadow = true;
      this.scene.add(vm);
    });
    const potMat = new THREE.MeshStandardMaterial({ color: 0x8a5a3a });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x4fb06a, roughness: 0.8 });
    for (const [x, z] of [[-4.6, 4.3], [1.4, 4.3], [-2.4, -0.1], [2.6, -0.1], [-6.6, -4.2], [6.6, -4.2]] as const) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.25, 10), potMat);
      pot.position.set(x, 0.24, z);
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), leafMat);
      leaf.position.set(x, 0.55, z);
      leaf.castShadow = true;
      this.scene.add(pot, leaf);
    }
  }

  private buildSkyline(): void {
    let seed = 300;
    const addBlock = (x: number, z: number, w: number, d: number, h: number) => {
      seed += 7;
      const lit = facadeTexture(seed, ['#b49ad8', '#a8b4e0', '#d8a8c8', '#9ac0d8'][seed % 4], true, true);
      lit.repeat.set(Math.max(1, Math.round(w / 3)), Math.max(1, Math.round(h / 3)));
      lit.wrapS = lit.wrapT = THREE.RepeatWrapping;
      const side = new THREE.MeshStandardMaterial({ map: lit, roughness: 0.8, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0.25 });
      const plain = new THREE.MeshStandardMaterial({ color: 0x9a8ab8, roughness: 0.9 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [side, plain, plain, plain, side, plain]);
      m.position.set(x, h / 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      // Rooftop billboard
      if (h > 4 && seed % 3 === 0) {
        const color = NEON[seed % NEON.length];
        const words = ['PRIDE', 'KARAOKE', '虹', 'DANCE', 'LOVE', 'カフェ'];
        const board = new THREE.Mesh(
          new THREE.PlaneGeometry(w * 0.8, 0.9),
          neonMaterial(neonSignTexture(words[seed % words.length], color)),
        );
        board.position.set(x, h + 0.6, z + d / 2 - 0.2);
        this.scene.add(board);
      }
    };
    // Filler only behind the district (camera looks from +x/+z), so nothing blocks the lots.
    for (let i = 0; i < 10; i++) addBlock(-15 + i * 3.3, -11.5, 3, 3, 4 + ((i * 37) % 5) * 1.1);
    for (let i = 0; i < 5; i++) addBlock(-13, -7.5 + i * 3.2, 3, 3, 3 + ((i * 53) % 4));
  }

  private buildLanterns(): void {
    const ropeMat = new THREE.LineBasicMaterial({ color: 0x2a1a2a });
    const bulbGeo = new THREE.SphereGeometry(0.06, 6, 4);
    const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.7, 1.0), toneMapped: false });
    const kanji = ['虹', '酒', '祭', '愛'];
    const glow = glowTexture();
    // Strings across the alley (between the tiny row and the corner row)
    for (const x of [-7.2, -3.6, 3.6, 7.2]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        pts.push(new THREE.Vector3(x + (t - 0.5) * 0.4, 2.3 - Math.sin(t * Math.PI) * 0.45, 2.0 - t * 2.1));
      }
      this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ropeMat));
      for (let i = 2; i < 16; i += 3) {
        const b = new THREE.Mesh(bulbGeo, bulbMat);
        b.position.copy(pts[i]).y -= 0.05;
        this.scene.add(b);
      }
      // Chochin lantern hanging at the middle
      const lantern = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 16, 12),
        new THREE.MeshStandardMaterial({ map: lanternTexture(kanji[(x * 7 + 50) % 4 | 0]), emissive: 0xff3020, emissiveIntensity: 0.9, roughness: 0.6 }),
      );
      body.scale.y = 1.35;
      const capMat = new THREE.MeshStandardMaterial({ color: 0x1a1010 });
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 12), capMat);
      cap.position.y = 0.39;
      const cap2 = cap.clone();
      cap2.position.y = -0.39;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xff6040, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.setScalar(1.6);
      lantern.add(body, cap, cap2, halo);
      lantern.position.copy(pts[8]).y -= 0.45;
      this.lanterns.push(lantern);
      this.scene.add(lantern);
    }
    // Utility poles with sagging wires along the avenue
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x6a6070 });
    const wireMat = new THREE.LineBasicMaterial({ color: 0x1a1420 });
    const poles = [-9.5, -1.8, 6.5].map((x) => new THREE.Vector3(x, 0, -4.4));
    for (const p of poles) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 4.6, 8), poleMat);
      pole.position.set(p.x, 2.3, p.z);
      pole.castShadow = true;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.06), poleMat);
      bar.position.set(p.x, 4.2, p.z);
      this.scene.add(pole, bar);
    }
    for (let i = 0; i < poles.length - 1; i++) {
      for (const off of [-0.4, 0, 0.4]) {
        const a = poles[i];
        const b = poles[i + 1];
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= 12; k++) {
          const t = k / 12;
          pts.push(new THREE.Vector3(a.x + (b.x - a.x) * t, 4.2 - Math.sin(t * Math.PI) * 0.5, a.z + off * 0.3));
        }
        this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
      }
    }
  }

  private buildLot(slot: DistrictSlot): void {
    const [w, h, d] = LOT_SIZE[slot.tier];
    const group = new THREE.Group();
    group.position.set(slot.x, 0.12, slot.z);
    const seed = DISTRICT_SLOTS.indexOf(slot) * 13 + 5;
    const frontMat = new THREE.MeshStandardMaterial({ roughness: 0.75, emissive: 0xffffff, emissiveIntensity: 0 });
    const sideMat = new THREE.MeshStandardMaterial({ roughness: 0.8, emissive: 0xffffff, emissiveIntensity: 0 });
    const roofMat = new THREE.MeshStandardMaterial({ color: [0xb8a8d0, 0xd0b0c8, 0xa8b8d8][slot.x > 0 ? 0 : slot.z > 0 ? 1 : 2], roughness: 0.9 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x9a8ab0, roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [sideMat, backMat, roofMat, backMat, frontMat, backMat]);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    body.userData.slotId = slot.id;
    group.add(body);
    this.pickables.push(body);

    // Roof clutter: AC units + water tank
    const acMat = new THREE.MeshStandardMaterial({ color: 0xd8d4e0, roughness: 0.6 });
    for (let i = 0; i < (slot.tier === 'tiny' ? 1 : 2); i++) {
      const ac = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.4), acMat);
      ac.position.set(-w / 2 + 0.5 + i * 0.8, h + 0.15, -d / 4);
      ac.castShadow = true;
      group.add(ac);
    }
    if (slot.tier !== 'tiny') {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.6, 12), new THREE.MeshStandardMaterial({ color: 0x9ab0c8 }));
      tank.position.set(w / 2 - 0.6, h + 0.3, -d / 4);
      tank.castShadow = true;
      group.add(tank);
    }

    // Awning over the door
    const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.08, 0.6), new THREE.MeshStandardMaterial({ color: 0x8a8a9a, roughness: 0.6 }));
    awning.position.set(0, Math.min(1.05, h * 0.42), d / 2 + 0.28);
    awning.rotation.x = 0.25;
    awning.castShadow = true;
    group.add(awning);

    // Main sign above the awning on the front face
    const signH = slot.tier === 'flagship' ? 0.95 : 0.62;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, signH), neonMaterial(null));
    sign.position.set(0, Math.min(h - signH / 2 - 0.1, awning.position.y + 0.25 + signH / 2), d / 2 + 0.02);
    sign.userData.slotId = slot.id;
    group.add(sign);
    this.pickables.push(sign);

    // Vertical sign on the +x side
    const sideSign = new THREE.Mesh(new THREE.PlaneGeometry(0.42, Math.min(h * 0.8, 2.4)), neonMaterial(null));
    sideSign.rotation.y = Math.PI / 2;
    sideSign.position.set(w / 2 + 0.03, h * 0.55, d / 2 - 0.4);
    group.add(sideSign);

    // Rainbow flag on the roof edge
    const flag = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.2, 6), new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.6, roughness: 0.3 }));
    pole.position.y = 0.6;
    flag.add(pole);
    PRIDE.forEach((c, i) => {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.075), new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide, emissive: c, emissiveIntensity: 0.25 }));
      stripe.position.set(0.36, 1.15 - i * 0.075, 0);
      flag.add(stripe);
    });
    flag.position.set(-w / 2 + 0.2, h, d / 2 - 0.2);
    group.add(flag);

    // Fake light pool on the sidewalk in front of the door
    const pool = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 1.2, 1.6),
      new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xff7ac8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.02, d / 2 + 0.7);
    group.add(pool);

    this.scene.add(group);
    this.lots.set(slot.id, { slot, group, body, frontMat, sideMat, sign, sideSign, awning, flag, pool, signKey: '', owned: null, hover: 0 });
    void seed;
  }

  // ------------------------------------------------------------------ state

  sync(state: GameState, selected: string | null): void {
    this.selected = selected;
    for (const lot of this.lots.values()) {
      const bar = state.bars[lot.slot.id];
      const owned = Boolean(bar);
      const idx = DISTRICT_SLOTS.indexOf(lot.slot);
      if (owned !== lot.owned) {
        lot.owned = owned;
        const seed = idx * 13 + 5;
        const front = facadeTexture(seed, owned ? '#ff9ad2' : '#b8b0c8', owned, !owned);
        const side = facadeTexture(seed + 1, owned ? '#f08ac4' : '#a8a0bc', owned, true);
        for (const [mat, t] of [[lot.frontMat, front], [lot.sideMat, side]] as const) {
          mat.map?.dispose();
          mat.map = t;
          mat.emissiveMap = t;
          mat.emissiveIntensity = owned ? 0.25 : 0.0;
          mat.needsUpdate = true;
        }
        lot.awning.material.color.set(owned ? NEON[idx % NEON.length] : 0x7a7a8a);
        lot.flag.visible = owned;
        lot.pool.material.opacity = owned ? 0.45 : 0;
        lot.pool.material.color.set(NEON[idx % NEON.length]);
      }
      const tier = BAR_TIERS[lot.slot.tier];
      const key = owned ? `o:${bar.name}` : `v:${tier.purchasePrice}`;
      if (key !== lot.signKey) {
        lot.signKey = key;
        const color = NEON[idx % NEON.length];
        const main = owned ? neonSignTexture(bar.name, color, tier.name) : leaseSignTexture(`¥${tier.purchasePrice.toLocaleString()}`);
        setNeonMap(lot.sign.material, main, owned ? 1.5 : 1.0);
        lot.sign.scale.setScalar(owned ? 1 : 0.8);
        setNeonMap(lot.sideSign.material, verticalSignTexture(owned ? 'BAR' : '空', owned ? color : '#8a84a0'), owned ? 1.8 : 0.7);
      }
    }
  }

  // ------------------------------------------------------------------ input

  pick(clientX: number, clientY: number, rect: DOMRect): string | null {
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.pickables, false)[0];
    return (hit?.object.userData.slotId as string | undefined) ?? null;
  }

  /** Drag-pan in screen pixels. */
  pan(dxPx: number, dyPx: number, heightPx: number): void {
    const unitsPerPx = this.viewH / this.camera.zoom / heightPx;
    // Screen right/up projected onto the ground plane.
    const right = new THREE.Vector3(1, 0, -1).normalize();
    const up = new THREE.Vector3(-1, 0, -1).normalize();
    this.desiredTarget.addScaledVector(right, -dxPx * unitsPerPx).addScaledVector(up, dyPx * unitsPerPx * 1.4);
    this.desiredTarget.x = THREE.MathUtils.clamp(this.desiredTarget.x, -9, 9);
    this.desiredTarget.z = THREE.MathUtils.clamp(this.desiredTarget.z, -9, 5);
  }

  zoomBy(factor: number): void {
    this.desiredZoom = THREE.MathUtils.clamp(this.desiredZoom * factor, 0.8, 2.4);
  }

  focus(slotId: string): void {
    const slot = DISTRICT_SLOTS.find((s) => s.id === slotId);
    if (!slot) return;
    this.desiredTarget.lerp(this.tmp.set(slot.x, 0, slot.z), 0.35);
  }

  /** Screen position (CSS px) of a point above a lot, for HTML labels. */
  project(slotId: string, width: number, height: number): { x: number; y: number } | null {
    const lot = this.lots.get(slotId);
    if (!lot) return null;
    const [, h] = LOT_SIZE[lot.slot.tier];
    this.tmp.set(lot.slot.x, h + 0.9, lot.slot.z).project(this.camera);
    return { x: ((this.tmp.x + 1) / 2) * width, y: ((1 - this.tmp.y) / 2) * height };
  }

  pixelsPerUnit(heightPx: number): number {
    return (heightPx / this.viewH) * this.camera.zoom;
  }

  // ------------------------------------------------------------------ frame

  private placeCamera(): void {
    this.camera.position.copy(this.target).addScaledVector(CAM_DIR, 50);
    this.camera.lookAt(this.target);
  }

  update(dt: number): void {
    this.time += dt;
    const k = 1 - Math.exp(-dt * 6);
    this.target.lerp(this.desiredTarget, k);
    this.camera.zoom += (this.desiredZoom - this.camera.zoom) * k;
    this.camera.updateProjectionMatrix();
    this.placeCamera();

    for (const lot of this.lots.values()) {
      const targetHover = this.hovered === lot.slot.id || this.selected === lot.slot.id ? 1 : 0;
      lot.hover += (targetHover - lot.hover) * k;
      const base = lot.owned ? 0.25 : 0.0;
      lot.frontMat.emissiveIntensity = base + lot.hover * 0.35;
      lot.sideMat.emissiveIntensity = base + lot.hover * 0.25;
      if (lot.flag.visible) {
        lot.flag.children.forEach((c, i) => {
          if (i === 0) return;
          c.rotation.y = Math.sin(this.time * 4 + i * 0.5 + lot.slot.x) * 0.35;
        });
      }
      // Neon flicker on owned signs
      if (lot.owned) {
        const f = 1.45 + Math.sin(this.time * 2.3 + lot.slot.x * 3) * 0.12 + (Math.sin(this.time * 37 + lot.slot.z * 11) > 0.985 ? -0.8 : 0);
        lot.sign.material.color.setScalar(f);
      }
    }
    for (let i = 0; i < this.lanterns.length; i++) this.lanterns[i].rotation.z = Math.sin(this.time * 1.4 + i) * 0.08;

    if (this.selected) {
      const lot = this.lots.get(this.selected);
      if (lot) {
        const [, h] = LOT_SIZE[lot.slot.tier];
        this.marker.visible = true;
        this.marker.position.set(lot.slot.x, h + 1.0 + Math.sin(this.time * 3) * 0.15, lot.slot.z);
        this.marker.rotation.y += dt * 2;
      }
    } else this.marker.visible = false;
  }

  resize(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    let halfH = this.viewSize / 2;
    let halfW = halfH * aspect;
    if (halfW < 8.5) {
      halfW = 8.5;
      halfH = halfW / aspect;
    }
    this.viewH = halfH * 2;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }
}

// ------------------------------------------------------------------ helpers

function neonMaterial(map: THREE.Texture | null): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false, color: new THREE.Color(1.8, 1.8, 1.8) });
}

function setNeonMap(mat: THREE.MeshBasicMaterial, map: THREE.Texture, intensity: number): void {
  mat.map?.dispose();
  mat.map = map;
  mat.color.setScalar(intensity);
  mat.needsUpdate = true;
}

function verticalSignTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 384;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#140a1e';
    ctx.beginPath();
    ctx.roundRect(4, 4, 88, 376, 16);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = '800 64px "Segoe UI", "Hiragino Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chars = [...text];
    chars.forEach((ch, i) => ctx.fillText(ch, 48, 192 + (i - (chars.length - 1) / 2) * 92));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function skyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#ffb8d8');
    g.addColorStop(0.5, '#c9a8ff');
    g.addColorStop(1, '#7a5ab8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
