/** Owns the WebGL renderer + bloom composer, switches District (Morning) <-> Bar (Night), routes input and VFX. */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createRenderer } from '../core/Renderer';
import type { GameSim } from '../sim/game';
import { BarScene } from './BarScene';
import { DistrictScene } from './DistrictScene';
import { Vfx } from './Vfx';
import { DISTRICT_SLOTS } from '../sim/district';

export type StageMode = 'district' | 'bar';

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly district = new DistrictScene();
  readonly bar = new BarScene();
  readonly vfx = new Vfx();
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly bloom: UnrealBloomPass;
  mode: StageMode = 'district';
  private pendingMode: StageMode | null = null;
  private fade = 0;
  private fadeDir = 0;
  private width = 1;
  private height = 1;
  selectedLot: string | null = null;
  onLotClick: ((slotId: string | null) => void) | null = null;
  onCustomerClick: ((customerId: string) => void) | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly box = new THREE.Box2();
  private drag: { x: number; y: number; moved: boolean; id: number } | null = null;
  /** Touch points on the canvas, for two-finger pinch zoom on the district map. */
  private readonly touches = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  /** A pinch ended this gesture: swallow the lift-off so it doesn't count as a tap on a lot. */
  private pinched = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly sim: GameSim,
    private readonly fadeEl: HTMLElement,
  ) {
    this.renderer = createRenderer(canvas);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.district.scene, this.district.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.3, 1.0);
    this.renderer.info.autoReset = false;
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.district.scene.add(this.vfx.root);
    this.bindInput();
    this.bindEvents();
    this.applyMode('district');
  }

  // ------------------------------------------------------------------ mode

  setMode(mode: StageMode, instant = false): void {
    if (mode === this.mode && this.pendingMode === null) return;
    if (instant) {
      this.applyMode(mode);
      return;
    }
    this.pendingMode = mode;
    this.fadeDir = 1;
  }

  private applyMode(mode: StageMode): void {
    this.mode = mode;
    this.pendingMode = null;
    const scene = mode === 'district' ? this.district.scene : this.bar.scene;
    scene.add(this.vfx.root);
    this.renderPass.scene = scene;
    this.renderPass.camera = mode === 'district' ? this.district.camera : this.bar.camera;
    this.bloom.strength = mode === 'district' ? 0.7 : 0.42;
    this.renderer.toneMappingExposure = mode === 'district' ? 1.2 : 1.0;
    this.updatePixelScale();
  }

  // ------------------------------------------------------------------ input

  private bindInput(): void {
    const c = this.canvas;
    const pinchSpan = (): number => {
      const [a, b] = [...this.touches.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const dropTouch = (e: PointerEvent): void => {
      this.touches.delete(e.pointerId);
      if (this.touches.size < 2) this.pinchDist = 0;
      if (this.touches.size === 0) this.pinched = false;
    };
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') {
        this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.touches.size === 2 && this.mode === 'district') {
          // Second finger down: switch from panning to pinching.
          this.pinchDist = pinchSpan();
          this.pinched = true;
          this.drag = null;
          return;
        }
      }
      if (this.pinched) return;
      this.drag = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
    });
    c.addEventListener('pointermove', (e) => {
      const rect = c.getBoundingClientRect();
      const touch = this.touches.get(e.pointerId);
      if (touch) {
        touch.x = e.clientX;
        touch.y = e.clientY;
      }
      if (this.mode === 'district' && this.touches.size >= 2) {
        const span = pinchSpan();
        if (this.pinchDist > 0 && span > 0) this.district.zoomBy(span / this.pinchDist);
        this.pinchDist = span;
        return;
      }
      if (this.pinched) return;
      if (this.mode === 'district') {
        if (this.drag && this.drag.id === e.pointerId && (e.buttons & 1 || e.pointerType !== 'mouse')) {
          const dx = e.clientX - this.drag.x;
          const dy = e.clientY - this.drag.y;
          if (this.drag.moved || Math.hypot(dx, dy) > 6) {
            this.drag.moved = true;
            this.district.pan(dx, dy, rect.height);
            this.drag.x = e.clientX;
            this.drag.y = e.clientY;
          }
        }
        const hovered = this.district.pick(e.clientX, e.clientY, rect);
        this.district.hovered = hovered;
        c.style.cursor = hovered ? 'pointer' : this.drag?.moved ? 'grabbing' : 'grab';
      } else {
        c.style.cursor = this.bar.pick(e.clientX, e.clientY, rect) ? 'pointer' : 'default';
      }
    });
    c.addEventListener('pointerup', (e) => {
      const rect = c.getBoundingClientRect();
      const wasDrag = this.drag?.moved ?? false;
      const wasPinch = this.pinched;
      dropTouch(e);
      this.drag = null;
      if (wasDrag || wasPinch) return;
      if (this.mode === 'district') {
        const slot = this.district.pick(e.clientX, e.clientY, rect);
        this.selectedLot = slot;
        if (slot) this.district.focus(slot);
        this.onLotClick?.(slot);
      } else {
        const id = this.bar.pick(e.clientX, e.clientY, rect);
        if (id) this.onCustomerClick?.(id);
      }
    });
    c.addEventListener('pointercancel', (e) => {
      dropTouch(e);
      this.drag = null;
    });
    c.addEventListener('pointerleave', (e) => {
      this.district.hovered = null;
      this.drag = null;
      if (e.pointerType !== 'mouse') dropTouch(e);
    });
    c.addEventListener(
      'wheel',
      (e) => {
        if (this.mode !== 'district') return;
        e.preventDefault();
        this.district.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
      },
      { passive: false },
    );
  }

  // ------------------------------------------------------------------ events -> VFX

  private bindEvents(): void {
    const bus = this.sim.bus;
    bus.on('customerServed', (e) => {
      if (this.mode !== 'bar' || e.barId !== this.sim.state.activeBarId) return;
      const head = this.bar.headPosition(e.customerId, this.tmp);
      this.bar.leave(e.customerId, 'happy');
      if (!head) return;
      const palette = e.fever ? 'rainbow' : e.by === 'staff' ? 'pink' : 'gold';
      this.vfx.burst(head, palette, e.fever ? 70 : e.by === 'staff' ? 22 : 42, e.fever ? 4 : 3);
      this.vfx.yen(head.setY(head.y + 0.4), `+¥${e.revenue.toLocaleString()}`, e.fever ? '#ffffff' : '#ffd84a', e.fever ? 1.2 : 1);
      // Tips pop separately, a little higher, so a lucky tip feels like a bonus.
      if (e.tip > 0) this.vfx.yen(head.clone().setY(head.y + 0.55), `💰 TIP +¥${e.tip.toLocaleString()}`, '#7dffb0', e.fever ? 1.15 : 0.95);
    });
    bus.on('customerFailed', (e) => {
      if (this.mode !== 'bar' || e.barId !== this.sim.state.activeBarId) return;
      const head = this.bar.headPosition(e.customerId, this.tmp);
      this.bar.leave(e.customerId, 'sad');
      if (!head) return;
      this.vfx.burst(head, 'gloom', 14, 1.4, 0.3);
      const label = e.reason === 'out_of_stock' ? 'SOLD OUT' : e.reason === 'patience' ? 'BYE…' : e.reason === 'no_karaoke' ? 'NO KARAOKE?!' : e.reason === 'not_stocked' ? 'NOT IN STOCK…' : 'WRONG!';
      this.vfx.yen(head.setY(head.y + 0.3), label, '#a8c0ff', 0.8);
    });
    bus.on('feverStarted', () => {
      this.bar.setFever(true);
      if (this.mode !== 'bar') return;
      this.vfx.rainbowArc(this.tmp.set(0, 2.2, 1), 3.6);
      this.vfx.fountain(this.tmp.set(-4, 1.3, 1));
      this.vfx.fountain(this.tmp.set(4, 1.3, 1));
      this.vfx.setFever(this.bar.frameBounds(this.box), 1);
    });
    bus.on('feverEnded', () => {
      this.bar.setFever(false);
      this.vfx.setFever(null);
    });
    bus.on('barPurchased', (e) => {
      const slot = DISTRICT_SLOTS.find((s) => s.id === e.barId);
      if (!slot) return;
      this.vfx.burst(this.tmp.set(slot.x, 3, slot.z), 'rainbow', 90, 5, 0.5);
      this.vfx.rainbowArc(this.tmp.set(slot.x, 2, slot.z + 1.5), 2.2);
    });
    bus.on('restocked', (e) => {
      if (this.mode !== 'district') return;
      const slot = DISTRICT_SLOTS.find((s) => s.id === e.barId);
      if (slot) this.vfx.burst(this.tmp.set(slot.x, 2.4, slot.z + 1), 'gold', 8, 2, 0.3);
    });
    bus.on('phaseChanged', (e) => {
      if (e.to === 'NIGHT') {
        this.bar.setFever(false);
        this.vfx.setFever(null);
      }
    });
  }

  // ------------------------------------------------------------------ frame

  private updatePixelScale(): void {
    const dpr = this.renderer.getPixelRatio();
    const ppu = this.mode === 'district' ? this.district.pixelsPerUnit(this.height) : this.bar.pixelsPerUnit(this.height);
    this.vfx.setPixelScale(ppu * dpr);
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.district.resize(width, height);
    this.bar.resize(width, height);
    this.updatePixelScale();
  }

  frame(dt: number): void {
    this.renderer.info.reset();
    const w = Math.max(1, Math.floor(this.canvas.clientWidth));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== this.width || h !== this.height || this.renderer.getPixelRatio() !== dpr) this.resize(w, h, dpr);

    // Cross-fade between scenes through the DOM overlay.
    if (this.fadeDir !== 0) {
      this.fade = THREE.MathUtils.clamp(this.fade + this.fadeDir * dt * 3.2, 0, 1);
      if (this.fade >= 1 && this.pendingMode) {
        this.applyMode(this.pendingMode);
        this.fadeDir = -1;
      } else if (this.fade <= 0) this.fadeDir = 0;
      this.fadeEl.style.opacity = String(this.fade);
    }

    if (this.mode === 'district') {
      this.district.sync(this.sim.state, this.selectedLot);
      this.district.update(dt);
      this.updatePixelScale();
    } else {
      this.bar.sync(this.sim.state);
      this.bar.update(dt);
    }
    this.vfx.update(dt);
    this.composer.render(dt);
  }

  project(customerId: string): { x: number; y: number; scale: number } | null {
    return this.mode === 'bar' ? this.bar.project(customerId, this.width, this.height) : null;
  }

  projectLot(slotId: string): { x: number; y: number } | null {
    return this.mode === 'district' ? this.district.project(slotId, this.width, this.height) : null;
  }
}
