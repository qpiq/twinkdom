/**
 * Night street life for the district map: low-poly pedestrians strolling the sidewalks and alley,
 * crowds outside the player's open bars (bigger the more popular the bar), and the occasional car / taxi on the avenue.
 * Purely cosmetic; uses its own RNG so it never touches the sim's seeded stream.
 */
import * as THREE from 'three';
import { Rng } from '../core/rng';
import { glowTexture } from './textures';

interface Lane {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

/** Walkable segments (world XZ) that avoid every building footprint. */
const LANES: readonly Lane[] = [
  { ax: -11, az: 4.95, bx: 11, bz: 4.95 }, // sidewalk in front of the tiny-bar row
  { ax: -10.5, az: 1.3, bx: 10.5, bz: 1.3 }, // back alley, north side
  { ax: -10.5, az: 0.5, bx: 10.5, bz: 0.5 }, // back alley, south side
  { ax: 0, az: 4.9, bx: 0, bz: 0.25 }, // rainbow-crosswalk passage
  { ax: -8.9, az: 5.2, bx: -8.9, bz: -2.6 }, // west side street
  { ax: 9.3, az: 5.2, bx: 9.3, bz: -2.6 }, // east side street
];
const LANE_WEIGHTS = [5, 4, 4, 1.5, 2, 2];

/** Raised sidewalk slabs from DistrictScene ([centre z, depth, width], centred on x = 0, top at y = 0.12). */
const SLABS: readonly (readonly [number, number, number])[] = [[3, 2.8, 16], [-1.5, 3.4, 15], [-6, 4.0, 13], [-10.5, 3, 28]];
/** Add a glow in each instance's own colour so figures stay colourful under the dim night lighting. */
function selfLit(mat: THREE.MeshStandardMaterial, amount: number): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'vec3 totalEmissiveRadiance = emissive;',
      `vec3 totalEmissiveRadiance = emissive;
      #ifdef USE_COLOR
        totalEmissiveRadiance += vColor.rgb * ${amount.toFixed(2)};
      #endif`,
    );
  };
  return mat;
}

function groundY(x: number, z: number): number {
  for (const [cz, d, w] of SLABS) if (Math.abs(z - cz) <= d / 2 && Math.abs(x) <= w / 2) return 0.12;
  return 0;
}

/** Body colours: bright, varied, readable against the dark streets. */
const OUTFITS = [0xff5ec8, 0x5ef0ff, 0xffffff, 0xffd84a, 0x9a6aff, 0xff7a5a, 0x4fd08a, 0xff4d6d, 0x4d9dff, 0xffa040, 0xb8f060, 0xe070ff, 0x40e0c0, 0xff90b0];
const SKIN = [0xffdcc0, 0xf2c8a4, 0xd8a47a, 0xa8734a, 0x7a4a2a];
const CAR_COLORS = [0x14141a, 0xf2f2f4, 0xe8c820, 0x2a6a4a, 0xa82a3a, 0x3a5ab0, 0x8a8a98];

/** Pose of one figure; all figures are drawn with one InstancedMesh per body part. */
interface Figure {
  index: number;
  x: number;
  z: number;
  rotY: number;
  scale: number;
  bob: number;
  sway: number;
}

const MAX_FIGURES = 192;
/** Simplified figure: sphere head on an inverted-pyramid body, plus a contact shadow. */
const PARTS = ['body', 'head', 'blob'] as const;
/** Overall figure size relative to the original 0.9-unit-tall pedestrians. */
const FIGURE_SCALE = 0.72;
/** Walking pace (world units/s). */
const WALK_SPEED: readonly [number, number] = [0.44, 0.76];
type Part = (typeof PARTS)[number];

interface Walker extends Figure {
  lane: Lane;
  /** 0..1 along the lane. */
  t: number;
  dir: 1 | -1;
  speed: number;
  side: number;
  phase: number;
  pause: number;
}

/** A crowd outside one door. (x, z) is the spot in front of the door; (nx, nz) points away from the building. */
export interface CrowdSpec {
  id: string;
  x: number;
  z: number;
  nx: number;
  nz: number;
  /** How far the crowd may spread along the facade either side of the door. */
  halfWidth: number;
  /** Ranks of people out from the door (keep low where traffic passes). */
  maxRanks: number;
  size: number;
}

interface Idler extends Figure {
  phase: number;
}

interface Car {
  group: THREE.Group;
  x: number;
  dir: 1 | -1;
  speed: number;
}

export class StreetLife {
  readonly root = new THREE.Group();
  private readonly rng = new Rng(9091);
  private readonly walkers: Walker[] = [];
  private readonly idlers = new Map<string, Idler[]>();
  private readonly free: number[] = [];
  private readonly parts = {} as Record<Part, THREE.InstancedMesh>;
  private readonly rig = new THREE.Group();
  private readonly rigBody = new THREE.Group();
  private readonly rigParts = {} as Record<Part, THREE.Object3D>;
  private readonly hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly tmpColor = new THREE.Color();
  private readonly cars: Car[] = [];
  private carTimer = 2.5;
  private readonly mats = new Map<string, THREE.Material>();
  private readonly glow = glowTexture();
  private readonly geo = {
    // 4-sided cone flipped point-down = inverted pyramid; turned 45° so a flat face looks forward.
    body: new THREE.ConeGeometry(0.2, 0.52, 4).rotateX(Math.PI).rotateY(Math.PI / 4),
    head: new THREE.SphereGeometry(0.12, 14, 10),
    blob: new THREE.PlaneGeometry(0.42, 0.42).rotateX(-Math.PI / 2),
  };

  constructor(walkerCount = 26) {
    const white = selfLit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, flatShading: true }), 0.45);
    const geoFor: Record<Part, THREE.BufferGeometry> = { body: this.geo.body, head: this.geo.head, blob: this.geo.blob };
    const blobMat = new THREE.MeshBasicMaterial({ map: this.glow, color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false });
    for (const part of PARTS) {
      const mat = part === 'blob' ? blobMat : part === 'head' ? selfLit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), 0.25) : white;
      const mesh = new THREE.InstancedMesh(geoFor[part], mat, MAX_FIGURES);
      mesh.frustumCulled = false;
      for (let i = 0; i < MAX_FIGURES; i++) {
        mesh.setMatrixAt(i, this.hidden);
        if (part !== 'blob') mesh.setColorAt(i, this.tmpColor.set(0xffffff));
      }
      this.parts[part] = mesh;
      this.root.add(mesh);
      const node = new THREE.Object3D();
      this.rigParts[part] = node;
      (part === 'blob' ? this.rig : this.rigBody).add(node);
    }
    this.rig.add(this.rigBody);
    const rp = this.rigParts;
    rp.body.position.y = 0.26; // tip touches the ground
    rp.head.position.y = 0.64;
    rp.blob.position.y = 0.015;
    for (let i = MAX_FIGURES - 1; i >= 0; i--) this.free.push(i);
    for (let i = 0; i < walkerCount; i++) {
      const lane = this.rng.weighted(LANES.map((l, k) => [l, LANE_WEIGHTS[k]] as const)) ?? LANES[0];
      const w = this.spawnWalker(lane, this.rng.next());
      // Every few walkers, add a companion walking side by side.
      if (this.rng.chance(0.3)) {
        const buddy = this.spawnWalker(lane, w.t);
        buddy.dir = w.dir;
        buddy.speed = w.speed;
        buddy.side = w.side + (w.side > 0 ? -0.28 : 0.28);
        buddy.phase = w.phase + Math.PI * 0.6;
        i++;
      }
    }
  }

  // ------------------------------------------------------------------ figures

  private mat(color: number, basic = false): THREE.Material {
    const key = `${basic ? 'b' : 's'}${color}`;
    let m = this.mats.get(key);
    if (!m) {
      m = basic ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
      this.mats.set(key, m);
    }
    return m;
  }

  private makeFigure(): Figure {
    const r = this.rng;
    const index = this.free.pop();
    if (index === undefined) throw new Error('StreetLife: out of figure slots');
    const colors: Record<Part, number> = { body: r.pick(OUTFITS), head: r.pick(SKIN), blob: 0 };
    for (const part of PARTS) {
      if (part === 'blob') continue;
      this.parts[part].setColorAt(index, this.tmpColor.set(colors[part]));
      const ic = this.parts[part].instanceColor;
      if (ic) ic.needsUpdate = true;
    }
    const f: Figure = { index, x: 0, z: 0, rotY: 0, scale: FIGURE_SCALE * r.range(0.88, 1.1), bob: 0, sway: 0 };
    return f;
  }

  private releaseFigure(f: Figure): void {
    for (const part of PARTS) this.parts[part].setMatrixAt(f.index, this.hidden);
    this.free.push(f.index);
  }

  /** Pose the shared rig for a figure and copy every part's world matrix into its instance slot. */
  private writeFigure(f: Figure): void {
    const rp = this.rigParts;
    this.rig.position.set(f.x, groundY(f.x, f.z), f.z);
    this.rig.rotation.y = f.rotY;
    this.rig.scale.setScalar(f.scale);
    this.rigBody.position.y = f.bob;
    this.rigBody.rotation.z = f.sway;
    this.rig.updateMatrixWorld(true);
    for (const part of PARTS) this.parts[part].setMatrixAt(f.index, rp[part].matrixWorld);
  }

  private spawnWalker(lane: Lane, t: number): Walker {
    const f = this.makeFigure();
    const w: Walker = {
      ...f,
      lane,
      t,
      dir: this.rng.chance(0.5) ? 1 : -1,
      speed: this.rng.range(WALK_SPEED[0], WALK_SPEED[1]),
      side: this.rng.range(-0.22, 0.22),
      phase: this.rng.range(0, Math.PI * 2),
      pause: 0,
    };
    this.walkers.push(w);
    return w;
  }

  /** Walk cycle for a limbless figure: a little hop per step plus a side-to-side waddle. */
  private animateStep(f: Figure, step: number, bob: number): void {
    f.sway = step;
    f.bob = bob;
  }

  // ------------------------------------------------------------------ crowds outside owned bars

  /**
   * Keep a crowd gathered outside every open bar's door: a couple of regulars when it's quiet,
   * a packed queue spilling along the facade when the bar is popular. Figures already standing
   * keep their spot; the crowd only grows or thins at the back.
   */
  syncCrowds(crowds: readonly CrowdSpec[]): void {
    const ids = new Set(crowds.map((c) => c.id));
    for (const [id, list] of this.idlers) {
      if (ids.has(id)) continue;
      for (const f of list) this.releaseFigure(f);
      this.idlers.delete(id);
    }
    for (const c of crowds) {
      const list = this.idlers.get(c.id) ?? [];
      while (list.length > c.size) {
        const f = list.pop();
        if (f) this.releaseFigure(f);
      }
      while (list.length < c.size && this.free.length > 0) list.push(this.placeIdler(c, list.length));
      this.idlers.set(c.id, list);
    }
  }

  /** Spot `i` in a crowd: rank after rank out from the door, each rank spread along the facade. */
  private placeIdler(c: CrowdSpec, i: number): Idler {
    const f = this.makeFigure();
    const r = this.rng;
    // Tangent along the facade (perpendicular to the outward normal).
    const tx = -c.nz;
    const tz = c.nx;
    const perRank = Math.max(2, Math.floor((c.halfWidth * 2) / 0.3));
    const rank = Math.min(Math.floor(i / perRank), c.maxRanks - 1);
    const k = i % perRank;
    // Fill from the door outward to both sides: 0, +1, -1, +2, -2 ...
    const slot = k === 0 ? 0 : Math.ceil(k / 2) * (k % 2 ? 1 : -1);
    const u = THREE.MathUtils.clamp(slot * 0.3 + (rank % 2) * 0.15 + r.range(-0.07, 0.07), -c.halfWidth, c.halfWidth);
    const v = 0.05 + rank * 0.27 + r.range(-0.05, 0.05);
    f.x = c.x + tx * u + c.nx * v;
    f.z = c.z + tz * u + c.nz * v;
    // Most face the door; some turn to chat with a neighbour.
    const toDoorX = c.x - f.x - c.nx * 0.6;
    const toDoorZ = c.z - f.z - c.nz * 0.6;
    f.rotY = Math.atan2(toDoorX, toDoorZ) + (r.chance(0.35) ? r.range(-1.6, 1.6) : r.range(-0.3, 0.3));
    return { ...f, phase: r.range(0, Math.PI * 2) };
  }

  // ------------------------------------------------------------------ cars

  private spawnCar(): void {
    const r = this.rng;
    const dir: 1 | -1 = r.chance(0.5) ? 1 : -1;
    // Japan drives on the left: eastbound (+x) keeps to the -z side of the avenue.
    const z = dir === 1 ? -3.72 : -3.18;
    const color = r.pick(CAR_COLORS);
    const taxi = r.chance(0.35);
    const group = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.5 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.24, 0.5), paint);
    body.position.y = 0.24;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.44), new THREE.MeshStandardMaterial({ color: 0x1a2030, roughness: 0.1, metalness: 0.8, emissive: 0x2a3a5a, emissiveIntensity: 0.4 }));
    cabin.position.set(-0.06, 0.45, 0);
    group.add(body, cabin);
    const wheelGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.06, 10).rotateX(Math.PI / 2);
    const tire = this.mat(0x0a0a0e);
    for (const [wx, wz] of [[0.36, 0.24], [-0.36, 0.24], [0.36, -0.24], [-0.36, -0.24]] as const) {
      const wheel = new THREE.Mesh(wheelGeo, tire);
      wheel.position.set(wx, 0.12, wz);
      group.add(wheel);
    }
    const head = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.8, 2.2), toneMapped: false });
    const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.15, 0.2), toneMapped: false });
    const lampGeo = new THREE.BoxGeometry(0.03, 0.06, 0.1);
    for (const s of [-1, 1]) {
      const hl = new THREE.Mesh(lampGeo, head);
      hl.position.set(0.58, 0.27, s * 0.16);
      const tl = new THREE.Mesh(lampGeo, tail);
      tl.position.set(-0.58, 0.27, s * 0.16);
      group.add(hl, tl);
    }
    if (taxi) {
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.07, 0.08), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.2, 0.3), toneMapped: false }));
      sign.position.set(-0.06, 0.59, 0);
      group.add(sign);
    }
    // Headlight beam pooled on the asphalt.
    const beam = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 0.8).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.glow, color: 0xfff0c0, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    beam.position.set(1.4, 0.03, 0);
    group.add(beam);
    const x = dir === 1 ? -22 : 22;
    group.position.set(x, 0, z);
    group.rotation.y = dir === 1 ? 0 : Math.PI;
    this.root.add(group);
    this.cars.push({ group, x, dir, speed: r.range(3.2, 5) });
  }

  private disposeCar(car: Car): void {
    this.root.remove(car.group);
    car.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      const m = o.material as THREE.Material;
      if (![...this.mats.values()].includes(m)) m.dispose();
    });
  }

  // ------------------------------------------------------------------ frame

  update(dt: number, time: number): void {
    for (const w of this.walkers) {
      const l = w.lane;
      const len = Math.hypot(l.bx - l.ax, l.bz - l.az);
      if (w.pause > 0) {
        w.pause -= dt;
        this.animateStep(w, 0, 0);
      } else {
        w.t += (w.dir * w.speed * dt) / len;
        if (w.t > 1 || w.t < 0) {
          w.t = THREE.MathUtils.clamp(w.t, 0, 1);
          w.dir = w.dir === 1 ? -1 : 1;
          w.pause = this.rng.range(0.4, 2.5);
        }
        w.phase += dt * w.speed * 9;
        this.animateStep(w, Math.sin(w.phase) * 0.12, Math.abs(Math.cos(w.phase)) * 0.05);
      }
      const dx = (l.bx - l.ax) / len;
      const dz = (l.bz - l.az) / len;
      // Offset sideways from the lane centre (perpendicular), so walkers don't share one line.
      w.x = l.ax + (l.bx - l.ax) * w.t - dz * w.side;
      w.z = l.az + (l.bz - l.az) * w.t + dx * w.side;
      w.rotY = Math.atan2(dx * w.dir, dz * w.dir);
      this.writeFigure(w);
    }
    for (const list of this.idlers.values()) {
      for (const f of list) {
        f.bob = Math.sin(time * 1.6 + f.phase) * 0.008;
        f.sway = Math.sin(time * 0.9 + f.phase) * 0.04;
        this.writeFigure(f);
      }
    }
    for (const part of PARTS) this.parts[part].instanceMatrix.needsUpdate = true;

    this.carTimer -= dt;
    if (this.carTimer <= 0) {
      if (this.cars.length < 2) this.spawnCar();
      this.carTimer = this.rng.range(5, 12);
    }
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      car.x += car.dir * car.speed * dt;
      car.group.position.x = car.x;
      if (Math.abs(car.x) > 23) {
        this.disposeCar(car);
        this.cars.splice(i, 1);
      }
    }
  }

  /** Counts for debug / tests. */
  stats(): { walkers: number; idlers: number; cars: number } {
    let idlers = 0;
    for (const l of this.idlers.values()) idlers += l.length;
    return { walkers: this.walkers.length, idlers, cars: this.cars.length };
  }
}
