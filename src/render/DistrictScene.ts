/**
 * Morning: 2.5D Tokyo gay-district alley map under an OrthographicCamera.
 * Clickable lot buildings (owned = neon-lit bar with pride awning + flag, vacant = shuttered
 * "FOR LEASE"), rainbow crosswalks, chochin lantern strings, string lights, skyline filler.
 * Always shown at night: starry sky, moonlight, neon trims, street lamps, pedestrians and cars.
 */
import * as THREE from 'three';
import { BAR_TIERS, DISTRICT_SLOTS, type BarTierId, type DistrictSlot } from '../sim/district';
import type { GameState } from '../sim/state';
import { StreetLife, type CrowdSpec } from './StreetLife';
import { asphaltTexture, facadeTexture, glowTexture, lanternTexture, leaseSignTexture, neonSignTexture, PRIDE } from './textures';

const LOT_SIZE: Record<BarTierId, [number, number, number]> = {
  floor: [2.6, 1.15, 2.6],
  tiny: [2.2, 1.7, 2.0],
  corner: [3.6, 2.4, 2.6],
  flagship: [5.0, 3.8, 3.2],
};
/** Tall multi-tenant buildings: a ground-floor lobby, then one bar per storey (2F, 3F, ...). Front faces +x. */
const TOWER = { w: 2.6, d: 2.6, lobbyH: 1.3, floorH: 1.15 };
/** Height of the bottom of a storey (2F sits right on the lobby). */
function floorBaseY(floor: number): number {
  return TOWER.lobbyH + (floor - 2) * TOWER.floorH;
}
/** Tenant-sign colours down the vertical sign column, like real Ni-chōme buildings. */
const TENANT_BG = ['#ff4d8a', '#ffd23f', '#3fa8ff', '#ff8a3f', '#9a5cff', '#3fd08a', '#ff5ec8', '#ffffff'];
const NEON = ['#ff5ec8', '#5ef0ff', '#ffe45e', '#b48cff', '#7dff9a', '#ff9a5e'];
const CAM_DIR = new THREE.Vector3(1, 1.5, 1).normalize();
/** Facade window glow at night: owned bars blaze, vacant lots keep a few dim upstairs lights. */
const LIT_OWNED = 0.55;
const LIT_VACANT = 0.14;
/** Outline halo on lots the player can afford: [padding, opacity] per shell, inner crisp, outer soft. */
const HALO_SHELLS: readonly (readonly [number, number])[] = [[0.05, 0.85], [0.14, 0.28], [0.26, 0.1]];
const HALO_COLOR = new THREE.Color(1.0, 0.85, 0.3).multiplyScalar(1.7);
/** Crowd cap outside one door, per lot tier (towers share one lobby crowd). */
const CROWD_CAP: Record<BarTierId, number> = { floor: 12, tiny: 8, corner: 12, flagship: 16 };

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
  /** Neon tube trim around the front face; lit only when owned. */
  trim: THREE.MeshBasicMaterial;
  signKey: string;
  owned: boolean | null;
  hover: number;
  /** Glowing outline shown while the lot is vacant and affordable. */
  halo: THREE.Group;
  haloMats: THREE.MeshBasicMaterial[];
  haloLevel: number;
  buyable: boolean;
}

export class DistrictScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  private readonly lots = new Map<string, Lot>();
  private readonly pickables: THREE.Object3D[] = [];
  private readonly lanterns: THREE.Object3D[] = [];
  private readonly neonStrips: THREE.MeshBasicMaterial[] = [];
  readonly street = new StreetLife();
  private crowdKey = '';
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
    this.scene.fog = new THREE.Fog(0x120a24, 60, 110);

    // Night: cool moonlight + dim sky fill; the warmth comes from neon, lamps and lanterns.
    this.scene.add(new THREE.HemisphereLight(0x6a6ac8, 0x1a0e2a, 1.1));
    const sun = new THREE.DirectionalLight(0x9fb0ff, 0.9);
    sun.position.set(-10, 22, 12);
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
    this.buildStreetLights();
    this.buildTowers();
    for (const slot of DISTRICT_SLOTS) {
      if (slot.tier === 'floor') this.buildFloorLot(slot);
      else this.buildLot(slot);
    }
    this.scene.add(this.street.root);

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
    const walk = new THREE.MeshStandardMaterial({ color: 0xa496bc, roughness: 0.9 });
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
      const side = new THREE.MeshStandardMaterial({ map: lit, color: 0x8a80a8, roughness: 0.8, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0.6 });
      const plain = new THREE.MeshStandardMaterial({ color: 0x3a3050, roughness: 0.9 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [side, plain, plain, plain, side, plain]);
      m.position.set(x, h / 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      // Neon tube along the roofline + a vertical strip down the corner facing the camera.
      const color = NEON[(seed >> 1) % NEON.length];
      const tube = this.neonTube(color, 1.6);
      const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, 0.06), tube);
      top.position.set(x, h - 0.05, z + d / 2 + 0.03);
      const topSide = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, d), tube);
      topSide.position.set(x + w / 2 + 0.03, h - 0.05, z);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.07, h * 0.7, 0.07), this.neonTube(NEON[(seed + 3) % NEON.length], 1.8));
      strip.position.set(x + w / 2 + 0.04, h * 0.55, z + d / 2 + 0.04);
      this.scene.add(top, topSide, strip);
      // Rooftop billboard
      if (h > 3.5 && seed % 2 === 0) {
        const bColor = NEON[seed % NEON.length];
        const words = ['PRIDE', 'KARAOKE', '虹', 'DANCE', 'LOVE', 'カフェ'];
        const board = new THREE.Mesh(
          new THREE.PlaneGeometry(w * 0.8, 0.9),
          neonMaterial(neonSignTexture(words[seed % words.length], bColor)),
        );
        board.position.set(x, h + 0.6, z + d / 2 - 0.2);
        this.scene.add(board);
      }
    };
    // Filler only behind the district (camera looks from +x/+z), so nothing blocks the lots.
    for (let i = 0; i < 10; i++) addBlock(-15 + i * 3.3, -11.5, 3, 3, 4 + ((i * 37) % 5) * 1.1);
    // Skip the block at the avenue's west end so passing cars have somewhere to drive to.
    // The middle two give way to the tenant towers on the west side street.
    for (let i = 0; i < 5; i++) if (i === 0 || i === 4) addBlock(-13, -7.5 + i * 3.2, 3, 3, 3 + ((i * 53) % 4));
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

  /** Unlit, tone-map-free tube colour so it blooms; registered for the breathing animation when lit. */
  private neonTube(color: string, intensity: number): THREE.MeshBasicMaterial {
    const c = new THREE.Color(color);
    const m = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(intensity), toneMapped: false });
    if (intensity > 1) {
      m.userData.color = c;
      m.userData.base = intensity;
      this.neonStrips.push(m);
    }
    return m;
  }

  private buildStreetLights(): void {
    const glow = glowTexture();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3448, roughness: 0.6, metalness: 0.4 });
    const bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.2, 1.5), toneMapped: false });
    const lamp = (x: number, z: number, armDir: number) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 2.5, 8), poleMat);
      pole.position.set(x, 1.25, z);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.5), poleMat);
      arm.position.set(x, 2.48, z + armDir * 0.22);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.16), bulb);
      head.position.set(x, 2.44, z + armDir * 0.45);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffd8a0, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.copy(head.position);
      halo.scale.setScalar(1.3);
      const pool = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 3.2),
        new THREE.MeshBasicMaterial({ map: glow, color: 0xffc888, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, 0.14, z + armDir * 0.45);
      this.scene.add(pole, arm, head, halo, pool);
    };
    for (const x of [-9.8, -4.5, 1, 4.5, 9.9]) lamp(x, 5.55, -1);
    for (const x of [-8.8, 8.8]) lamp(x, -2.95, -1);

    // A few real coloured lights so neon spills onto the asphalt, walls and passers-by.
    const spill: [number, number, number, number][] = [
      [0xff5ec8, -5, 1.4, 0.9],
      [0x5ef0ff, 5, 1.4, 0.9],
      [0xb48cff, 0, 1.6, -3.6],
      [0xffb070, -2.5, 2, 5.4],
      [0xff7ad0, 3.5, 2, 5.4],
    ];
    for (const [color, x, y, z] of spill) {
      const l = new THREE.PointLight(color, 7, 8, 1.6);
      l.position.set(x, y, z);
      this.scene.add(l);
    }
  }

  /** Shell of each tenant tower: lobby, roof clutter, rooftop billboard and the vertical sign column. */
  private buildTowers(): void {
    const towers = new Map<string, DistrictSlot[]>();
    for (const slot of DISTRICT_SLOTS) {
      if (slot.tier !== 'floor' || !slot.building) continue;
      towers.set(slot.building, [...(towers.get(slot.building) ?? []), slot]);
    }
    const { w, d, lobbyH } = TOWER;
    const concrete = new THREE.MeshStandardMaterial({ color: 0x6a6478, roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1424, roughness: 0.7 });
    let n = 0;
    for (const [name, slots] of towers) {
      const { x, z } = slots[0];
      const top = floorBaseY(Math.max(...slots.map((s) => s.floor ?? 2)) + 1);
      const g = new THREE.Group();
      g.position.set(x, 0.12, z);
      // Sidewalk apron
      const apron = new THREE.Mesh(new THREE.BoxGeometry(w + 1.4, 0.12, d + 0.6), new THREE.MeshStandardMaterial({ color: 0xa496bc, roughness: 0.9 }));
      apron.position.set(0.5, -0.06, 0);
      apron.receiveShadow = true;
      g.add(apron);
      // Lobby: concrete box with a glowing glass entrance + building name plate
      const lobby = new THREE.Mesh(new THREE.BoxGeometry(w, lobbyH, d), concrete);
      lobby.position.y = lobbyH / 2;
      lobby.castShadow = lobby.receiveShadow = true;
      const door = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.95), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.8, 0.55), toneMapped: false }));
      door.rotation.y = Math.PI / 2;
      door.position.set(w / 2 + 0.01, 0.48, -0.4);
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.32), neonMaterial(neonSignTexture(name.toUpperCase(), '#fff2c0', undefined, 512, 150)));
      plate.rotation.y = Math.PI / 2;
      plate.position.set(w / 2 + 0.02, 1.12, -0.4);
      plate.material.color.setScalar(1.2);
      g.add(lobby, door, plate);
      // Roof: parapet, water tank, AC units and a lit billboard frame
      const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.22, d + 0.1), concrete);
      roof.position.y = top + 0.11;
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.55, 12), new THREE.MeshStandardMaterial({ color: 0x9ab0c8 }));
      tank.position.set(-0.6, top + 0.5, -0.6);
      const ac = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.4), new THREE.MeshStandardMaterial({ color: 0xd8d4e0 }));
      ac.position.set(0.5, top + 0.37, -0.7);
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(2.2, 0.7),
        neonMaterial(neonSignTexture(['虹 NIJI', 'カラオケ', 'SNACK', 'BAR 街'][n % 4], NEON[(n * 3 + 1) % NEON.length])),
      );
      board.rotation.y = Math.PI / 2;
      board.position.set(w / 2 - 0.3, top + 0.75, 0);
      for (const m of [roof, tank, ac]) m.castShadow = true;
      g.add(roof, tank, ac, board);
      // Vertical tenant-sign column on the street corner (one lit box per floor gets added per lot)
      const column = new THREE.Mesh(new THREE.BoxGeometry(0.62, top - lobbyH + 0.15, 0.18), dark);
      column.position.set(w / 2 - 0.36, lobbyH + (top - lobbyH) / 2, d / 2 + 0.09);
      column.castShadow = true;
      g.add(column);
      this.scene.add(g);
      n++;
    }
  }

  /** One storey of a tenant tower = one Floor Bar lot. */
  private buildFloorLot(slot: DistrictSlot): void {
    const { w, d, floorH } = TOWER;
    const floor = slot.floor ?? 2;
    const base = floorBaseY(floor);
    const idx = DISTRICT_SLOTS.indexOf(slot);
    const group = new THREE.Group();
    group.position.set(slot.x, 0.12, slot.z);
    const frontMat = new THREE.MeshStandardMaterial({ roughness: 0.75, emissive: 0xffffff, emissiveIntensity: 0 });
    const sideMat = new THREE.MeshStandardMaterial({ roughness: 0.8, emissive: 0xffffff, emissiveIntensity: 0 });
    const slabMat = new THREE.MeshStandardMaterial({ color: 0x5a5468, roughness: 0.9 });
    const backMat = new THREE.MeshStandardMaterial({ color: 0x4a445a, roughness: 0.9 });
    // Box faces: +x (street front), -x, +y, -y, +z (side facing camera), -z
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, floorH - 0.1, d), [frontMat, backMat, slabMat, slabMat, sideMat, backMat]);
    body.position.y = base + floorH / 2 + 0.05;
    body.castShadow = body.receiveShadow = true;
    body.userData.slotId = slot.id;
    group.add(body);
    this.pickables.push(body);

    // Concrete floor slab with a balcony ledge + railing along the street front (railing = "awning": tinted when owned)
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.1, d + 0.12), slabMat);
    slab.position.y = base + 0.05;
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, d), slabMat);
    ledge.position.set(w / 2 + 0.15, base + 0.05, 0);
    // Railing panel the sign is bolted to (tinted when owned)
    const awning = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, d - 0.7), new THREE.MeshStandardMaterial({ color: 0x8a8a9a, roughness: 0.6 }));
    awning.position.set(w / 2 + 0.29, base + 0.35, 0.3);
    group.add(slab, ledge, awning);

    // Horizontal lit sign hung on the balcony railing, out in front so the floor above never hides it
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(d - 0.8, 0.46), neonMaterial(null));
    sign.rotation.y = Math.PI / 2;
    sign.position.set(w / 2 + 0.32, base + 0.36, 0.3);
    sign.userData.slotId = slot.id;
    group.add(sign);
    this.pickables.push(sign);

    // This floor's box on the vertical tenant column (faces the camera side)
    const sideSign = new THREE.Mesh(new THREE.PlaneGeometry(0.54, floorH - 0.16), neonMaterial(null));
    sideSign.position.set(w / 2 - 0.36, base + floorH / 2 + 0.03, d / 2 + 0.19);
    sideSign.userData.slotId = slot.id;
    group.add(sideSign);
    this.pickables.push(sideSign);

    // Neon tube along the balcony lip, lit when owned
    const trim = this.neonTube('#2a2034', 1);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, d), trim);
    lip.position.set(w / 2 + 0.31, base + 0.08, 0);
    group.add(lip);

    // Floor bars have no flag or street light pool; keep the slots so sync() can treat every lot alike.
    const flag = new THREE.Group();
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }));
    pool.visible = false;
    group.add(flag, pool);

    const { halo, mats: haloMats } = makeHalo(body, w, floorH - 0.1, d);
    group.add(halo);

    this.scene.add(group);
    this.lots.set(slot.id, { slot, group, body, frontMat, sideMat, sign, sideSign, awning, flag, pool, trim, signKey: '', owned: null, hover: 0, halo, haloMats, haloLevel: 0, buyable: false });
    void idx;
  }

  /** Where labels and the selection gem float for a lot. */
  private anchor(slot: DistrictSlot, out: THREE.Vector3): THREE.Vector3 {
    if (slot.tier === 'floor') return out.set(slot.x + TOWER.w / 2 + 0.9, floorBaseY(slot.floor ?? 2) + TOWER.floorH * 0.55, slot.z + 0.6);
    return out.set(slot.x, LOT_SIZE[slot.tier][1] + 0.9, slot.z);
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

    // Neon tube trim outlining the front face (lit when owned).
    const trim = this.neonTube('#2a2034', 1);
    const tTop = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.06, 0.06), trim);
    tTop.position.set(0, h - 0.03, d / 2 + 0.04);
    const tL = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, 0.06), trim);
    tL.position.set(-w / 2 - 0.01, h / 2, d / 2 + 0.04);
    const tR = tL.clone();
    tR.position.x = w / 2 + 0.01;
    const tSide = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, d), trim);
    tSide.position.set(w / 2 + 0.04, h - 0.03, 0);
    group.add(tTop, tL, tR, tSide);

    // Fake light pool on the sidewalk in front of the door
    const pool = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 1.2, 1.6),
      new THREE.MeshBasicMaterial({ map: glowTexture(), color: 0xff7ac8, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0, 0.02, d / 2 + 0.7);
    group.add(pool);

    const { halo, mats: haloMats } = makeHalo(body, w, h, d);
    group.add(halo);

    this.scene.add(group);
    this.lots.set(slot.id, { slot, group, body, frontMat, sideMat, sign, sideSign, awning, flag, pool, trim, signKey: '', owned: null, hover: 0, halo, haloMats, haloLevel: 0, buyable: false });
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
        const floorBar = lot.slot.tier === 'floor';
        const front = floorBar ? floorFacadeTexture(seed, owned) : facadeTexture(seed, owned ? '#ff9ad2' : '#b8b0c8', owned, !owned);
        const side = floorBar ? floorFacadeTexture(seed + 1, owned) : facadeTexture(seed + 1, owned ? '#f08ac4' : '#a8a0bc', owned, true);
        for (const [mat, t] of [[lot.frontMat, front], [lot.sideMat, side]] as const) {
          mat.map?.dispose();
          mat.map = t;
          mat.emissiveMap = t;
          mat.emissiveIntensity = owned ? LIT_OWNED : LIT_VACANT;
          mat.needsUpdate = true;
        }
        lot.awning.material.color.set(owned ? NEON[idx % NEON.length] : 0x7a7a8a);
        lot.flag.visible = owned;
        lot.pool.material.opacity = owned && !floorBar ? 0.6 : 0;
        lot.pool.material.color.set(NEON[idx % NEON.length]);
        if (owned) lot.trim.color.set(NEON[idx % NEON.length]).multiplyScalar(2);
        else lot.trim.color.set(0x2a2034);
      }
      const tier = BAR_TIERS[lot.slot.tier];
      lot.buyable = !owned && state.cash >= tier.purchasePrice;
      const key = owned ? `o:${bar.name}` : `v:${tier.purchasePrice}`;
      if (key !== lot.signKey) {
        lot.signKey = key;
        const color = NEON[idx % NEON.length];
        if (lot.slot.tier === 'floor') {
          const fl = `${lot.slot.floor ?? 2}F`;
          const main = owned ? neonSignTexture(bar.name, color, fl) : leaseSignTexture(`${fl} · ¥${tier.purchasePrice.toLocaleString()}`);
          setNeonMap(lot.sign.material, main, owned ? 1.5 : 0.85);
          setNeonMap(lot.sideSign.material, tenantSignTexture(owned ? bar.name : 'テナント募集', fl, owned ? TENANT_BG[idx % TENANT_BG.length] : null), owned ? 1.35 : 0.7);
        } else {
          const main = owned ? neonSignTexture(bar.name, color, tier.name) : leaseSignTexture(`¥${tier.purchasePrice.toLocaleString()}`);
          setNeonMap(lot.sign.material, main, owned ? 1.5 : 1.0);
          lot.sign.scale.setScalar(owned ? 1 : 0.8);
          setNeonMap(lot.sideSign.material, verticalSignTexture(owned ? 'BAR' : '空', owned ? color : '#8a84a0'), owned ? 1.8 : 0.7);
        }
      }
    }
    const crowds = this.crowdSpecs(state);
    const crowdKey = crowds.map((c) => `${c.id}:${c.size}`).join(',');
    if (crowdKey !== this.crowdKey) {
      this.crowdKey = crowdKey;
      this.street.syncCrowds(crowds);
    }
  }

  /**
   * People gather at the door of every bar that opens tonight (your bar, or one with staff): a couple
   * of regulars at first, a crowd spilling along the facade once the bar is popular (hype).
   * Upstairs bars share their tower's lobby door.
   */
  private crowdSpecs(state: GameState): CrowdSpec[] {
    const specs: CrowdSpec[] = [];
    const towers = new Map<string, { slot: DistrictSlot; size: number }>();
    for (const id of state.barOrder) {
      const bar = state.bars[id];
      const slot = DISTRICT_SLOTS.find((s) => s.id === id);
      if (!bar || !slot) continue;
      const open = id === state.playerBarId || bar.staffIds.length > 0;
      if (!open) continue;
      if (slot.tier === 'floor') {
        const key = slot.building ?? slot.id;
        const t = towers.get(key) ?? { slot, size: 0 };
        t.size += 1 + Math.round(bar.hype * 6);
        towers.set(key, t);
        continue;
      }
      const [w, , d] = LOT_SIZE[slot.tier];
      const flagship = slot.tier === 'flagship';
      specs.push({
        id,
        x: slot.x,
        // Flagships face the avenue, so keep their crowd tight to the door, clear of traffic.
        z: slot.z + d / 2 + (flagship ? 0.08 : 0.35),
        nx: 0,
        nz: 1,
        halfWidth: w * 0.45,
        maxRanks: flagship ? 2 : 4,
        size: Math.min(CROWD_CAP[slot.tier], 2 + Math.round(bar.hype * 14)),
      });
    }
    for (const [key, t] of towers) {
      specs.push({
        id: `tower:${key}`,
        x: t.slot.x + TOWER.w / 2 + 0.3,
        z: t.slot.z - 0.4,
        nx: 1,
        nz: 0,
        halfWidth: 1.1,
        maxRanks: 3,
        size: Math.min(CROWD_CAP.floor, t.size),
      });
    }
    return specs;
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
    this.anchor(lot.slot, this.tmp).project(this.camera);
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
      const base = lot.owned ? LIT_OWNED : LIT_VACANT;
      lot.frontMat.emissiveIntensity = base + lot.hover * 0.35;
      lot.sideMat.emissiveIntensity = base + lot.hover * 0.25;
      // Affordable vacant lots breathe a golden outline halo (brighter on hover).
      lot.haloLevel += ((lot.buyable ? 1 : 0) - lot.haloLevel) * k;
      lot.halo.visible = lot.haloLevel > 0.01;
      if (lot.halo.visible) {
        const pulse = 0.7 + Math.sin(this.time * 3.2 + lot.slot.x * 0.7) * 0.3;
        const level = lot.haloLevel * (pulse + lot.hover * 0.4);
        lot.haloMats.forEach((m, i) => (m.opacity = HALO_SHELLS[i][1] * level));
      }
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
    // Slow neon breathing on the skyline, with the odd flicker.
    for (let i = 0; i < this.neonStrips.length; i++) {
      const m = this.neonStrips[i];
      const base = m.userData.base as number;
      const flick = Math.sin(this.time * 29 + i * 7.3) > 0.993 ? 0.35 : 1;
      m.color.copy(m.userData.color as THREE.Color).multiplyScalar(base * (0.85 + Math.sin(this.time * 1.7 + i) * 0.15) * flick);
    }
    this.street.update(dt, this.time);

    if (this.selected) {
      const lot = this.lots.get(this.selected);
      if (lot) {
        this.marker.visible = true;
        this.anchor(lot.slot, this.marker.position);
        this.marker.position.y += 0.1 + Math.sin(this.time * 3) * 0.15;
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

/**
 * Outline halo: nested back-face shells a little bigger than the lot body. Only the rim around the
 * silhouette shows (the body hides the rest), and additive HDR colour makes the bloom pass glow it.
 */
function makeHalo(body: THREE.Mesh, w: number, h: number, d: number): { halo: THREE.Group; mats: THREE.MeshBasicMaterial[] } {
  const halo = new THREE.Group();
  halo.position.copy(body.position);
  halo.visible = false;
  const mats = HALO_SHELLS.map(([pad]) => {
    const mat = new THREE.MeshBasicMaterial({
      color: HALO_COLOR,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const shell = new THREE.Mesh(new THREE.BoxGeometry(w + pad * 2, h + pad * 2, d + pad * 2), mat);
    shell.raycast = () => {}; // never steal clicks from the lot itself
    halo.add(shell);
    return mat;
  });
  return { halo, mats };
}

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

/** One tenant box on a tower's vertical sign column: solid colour, vertical name, floor number. */
function tenantSignTexture(text: string, floorLabel: string, bg: string | null): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg ?? '#f4f0f8';
    ctx.fillRect(0, 0, 128, 256);
    ctx.strokeStyle = bg ? 'rgba(0,0,0,0.35)' : '#c8b8d8';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 122, 250);
    const ink = bg && bg !== '#ffffff' && bg !== '#ffd23f' ? '#ffffff' : '#3a1440';
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 26px "Segoe UI", sans-serif';
    ctx.fillText(floorLabel, 64, 26);
    // Name runs top-to-bottom like a tate-kanban; long names shrink to fit.
    const chars = [...text].slice(0, 7);
    const step = Math.min(30, 200 / chars.length);
    ctx.font = `900 ${Math.round(step * 0.95)}px "Hiragino Sans", "Yu Gothic", "Segoe UI", sans-serif`;
    chars.forEach((ch, i) => ctx.fillText(ch, 64, 56 + step / 2 + i * step));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Storey facade for a tenant tower: grey tile with a band of windows (warm and lit when a bar is open). */
function floorFacadeTexture(seed: number, lit: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#8a8498';
    ctx.fillRect(0, 0, 256, 128);
    // Tile grid
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 256; x += 8) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 128);
      ctx.stroke();
    }
    for (let y = 0; y < 128; y += 8) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    // Window band (lower 60%), split into panes
    const warm = ['#ffcf8a', '#ff9ad2', '#c8a8ff', '#ffe0a0'][seed % 4];
    ctx.fillStyle = lit ? warm : '#2a2838';
    ctx.fillRect(10, 52, 236, 66);
    ctx.fillStyle = 'rgba(30,20,40,0.55)';
    for (let x = 10; x < 246; x += 59) ctx.fillRect(x, 52, 4, 66);
    if (lit) {
      // Silhouettes of guests inside
      ctx.fillStyle = 'rgba(60,20,70,0.45)';
      for (const px of [50, 120, 190]) {
        ctx.beginPath();
        ctx.arc(px + (seed % 13), 80, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(px + (seed % 13) - 12, 90, 24, 28);
      }
    } else {
      // Paper "for lease" notice taped to the glass
      ctx.fillStyle = '#f4f0e8';
      ctx.fillRect(100, 66, 56, 36);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function skyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#05041a');
    g.addColorStop(0.55, '#1a0f3e');
    g.addColorStop(0.85, '#3a1656');
    g.addColorStop(1, '#5a2066'); // city glow at the horizon
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    // Stars, thinning out toward the light-polluted horizon.
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 220; i++) {
      const y = Math.pow(rnd(), 1.6) * 360;
      ctx.globalAlpha = 0.35 + rnd() * 0.65 * (1 - y / 400);
      ctx.fillStyle = rnd() > 0.85 ? '#ffd8f0' : '#ffffff';
      const r = rnd() > 0.92 ? 1.6 : 0.9;
      ctx.beginPath();
      ctx.arc(rnd() * 512, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Moon
    ctx.globalAlpha = 1;
    const mg = ctx.createRadialGradient(420, 70, 0, 420, 70, 60);
    mg.addColorStop(0, 'rgba(255,248,230,0.55)');
    mg.addColorStop(1, 'rgba(255,248,230,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(340, 0, 172, 150);
    ctx.fillStyle = '#fff6e0';
    ctx.beginPath();
    ctx.arc(420, 70, 16, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
