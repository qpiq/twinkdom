/**
 * Character portraits. Hand-drawn art from src/assets/portraits/ (sliced from the
 * resources/ sheets by scripts/slice_portraits.py) is used whenever it has loaded;
 * the procedural bust below is the fallback.
 *
 * Procedural manga-style bust portraits (canvas 2D, transparent background).
 * Customers derive their look from archetype + seed; staff from their StaffLook.
 * Outfits/accessories are the archetype read: suit+tie, mesh+earrings, beard+tank,
 * sweater+choker, blazer+shades, hoodie+drool.
 */
import { Rng } from '../core/rng';
import type { ArchetypeId } from '../sim/catalog';
import { CUSTOMER_PORTRAITS, STAFF_PORTRAITS } from '../sim/portraitManifest';
import type { StaffLevel, StaffLook } from '../sim/staff';

export const PORTRAIT_W = 256;
export const PORTRAIT_H = 320;
const CX = 128;

type Ctx = CanvasRenderingContext2D;
type HairStyle = 'neat' | 'swept' | 'fluffy' | 'spiky' | 'slick' | 'buzz' | 'messy' | 'wolf';
type Outfit = 'suit' | 'mesh' | 'tank' | 'sweater' | 'blazer' | 'hoodie' | 'apron' | 'vest' | 'waistcoat';
type EyeMood = 'bright' | 'sleepy' | 'cool' | 'sparkly';
type Mouth = 'smile' | 'smirk' | 'grin' | 'neutral' | 'open';

interface Look {
  skin: number;
  hair: string;
  style: HairStyle;
  eye: string;
  outfit: Outfit;
  outfitColor: string;
  accent: string;
  wide: boolean;
  mood: EyeMood;
  mouth: Mouth;
  beard: boolean;
  glasses: boolean;
  cap: boolean;
  shades: boolean;
  earrings: boolean;
  choker: boolean;
  glitter: boolean;
  drool: boolean;
  tieLoose: boolean;
  seed: number;
}

export type PortraitSpec =
  | { kind: 'customer'; archetype: ArchetypeId; seed: number }
  | { kind: 'staff'; level: StaffLevel; look: StaffLook; seed: number; face?: number };

// ------------------------------------------------------------------ hand-drawn art

const ART_URLS = import.meta.glob<string>('../assets/portraits/*.webp', { eager: true, query: '?url', import: 'default' });
const artImages = new Map<string, HTMLImageElement>();

function artUrl(file: string): string | undefined {
  return ART_URLS[`../assets/portraits/${file}`];
}

/** The art file for a spec, or undefined when the manifest has none for it. */
function artFile(spec: PortraitSpec): string | undefined {
  const list = spec.kind === 'customer' ? CUSTOMER_PORTRAITS[spec.archetype] : STAFF_PORTRAITS[spec.level];
  if (list.length === 0) return undefined;
  const index = spec.kind === 'staff' && spec.face !== undefined ? spec.face : spec.seed;
  return list[Math.abs(Math.floor(index)) % list.length];
}

function loadedArt(spec: PortraitSpec): HTMLImageElement | undefined {
  const file = artFile(spec);
  const img = file ? artImages.get(file) : undefined;
  return img && img.complete && img.naturalWidth > 0 ? img : undefined;
}

/** Load and decode every portrait image. Resolves (never rejects) once all have settled. */
export function preloadPortraitArt(): Promise<void> {
  const files = new Set([...Object.values(CUSTOMER_PORTRAITS).flat(), ...Object.values(STAFF_PORTRAITS).flat()]);
  const jobs: Promise<unknown>[] = [];
  for (const file of files) {
    const url = artUrl(file);
    if (!url || artImages.has(file)) continue;
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    artImages.set(file, img);
    jobs.push(img.decode().catch(() => undefined));
  }
  return Promise.all(jobs).then(() => undefined);
}

/** Rounded card with a white rim, so the rectangular art reads as a portrait sprite in the bar. */
function drawArtCard(ctx: Ctx, img: HTMLImageElement): void {
  const pad = 4;
  const r = 26;
  const w = PORTRAIT_W - pad * 2;
  const h = PORTRAIT_H - pad * 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, w, h, r);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.clip();
  const border = 5;
  ctx.beginPath();
  ctx.roundRect(pad + border, pad + border, w - border * 2, h - border * 2, r - border);
  ctx.clip();
  ctx.drawImage(img, pad + border, pad + border, w - border * 2, h - border * 2);
  // Warm bar-light vignette at the bottom so the card sits into the counter.
  const g = ctx.createLinearGradient(0, PORTRAIT_H * 0.7, 0, PORTRAIT_H);
  g.addColorStop(0, 'rgba(60, 10, 60, 0)');
  g.addColorStop(1, 'rgba(60, 10, 60, 0.28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, PORTRAIT_W, PORTRAIT_H);
  ctx.restore();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 120, 210, 0.85)';
  ctx.beginPath();
  ctx.roundRect(pad + 1.5, pad + 1.5, w - 3, h - 3, r - 1.5);
  ctx.stroke();
}

const SKINS = ['#ffe6d6', '#fbd5bf', '#f0c3a3', '#dca27d', '#b97c58', '#8f5c3e'];

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount)));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function hsl(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255);
  };
  return `#${((f(0) << 16) | (f(8) << 8) | f(4)).toString(16).padStart(6, '0')}`;
}

// ------------------------------------------------------------------ looks

function customerLook(archetype: ArchetypeId, seed: number): Look {
  const r = new Rng(seed * 7919 + 17);
  const base: Look = {
    skin: r.weighted([[0, 2], [1, 3], [2, 3], [3, 2], [4, 1.2], [5, 0.8]]) ?? 1,
    hair: '#2a2028', style: 'neat', eye: hsl(r.int(0, 40) + 10, 0.45, 0.32), outfit: 'suit', outfitColor: '#2b3550', accent: '#c8324a',
    wide: false, mood: 'bright', mouth: 'smile', beard: false, glasses: false, cap: false, shades: false,
    earrings: false, choker: false, glitter: false, drool: false, tieLoose: true, seed,
  };
  switch (archetype) {
    case 'salaryman':
      return { ...base, hair: r.pick(['#1e1a22', '#2e2420', '#3a2c26']), style: r.pick(['neat', 'swept'] as const),
        outfitColor: r.pick(['#26304a', '#33363f', '#46505e']), accent: r.pick(['#c8324a', '#2f6fd6', '#7a3fb0']),
        mood: 'sleepy', mouth: r.pick(['smile', 'neutral'] as const), glasses: r.chance(0.4) };
    case 'clubber':
      return { ...base, hair: r.pick(['#f3ead8', '#ffb3d9', '#a9d8ff', '#cdb4ff', '#9ff0d0']), style: r.pick(['spiky', 'wolf'] as const),
        eye: hsl(r.int(180, 300), 0.55, 0.45), outfit: 'mesh', outfitColor: '#141018', accent: '#c0c6d6',
        mood: 'cool', mouth: 'smirk', earrings: true, glitter: true };
    case 'bear':
      return { ...base, hair: r.pick(['#241a16', '#3a2a1e', '#1a1a1a']), style: 'buzz', wide: true, beard: true,
        outfit: 'tank', outfitColor: r.pick(['#8a8f99', '#1d1d22', '#b8323a', '#2f6b4a']), mood: 'bright', mouth: 'grin',
        cap: r.chance(0.6), accent: r.pick(['#e85d2a', '#2a5be8', '#222222']) };
    case 'twink':
      return { ...base, hair: r.pick(['#c8946a', '#ffaecf', '#d8cfe0', '#e2b56c', '#8a5a3c']), style: 'fluffy', skin: r.int(0, 2),
        eye: hsl(r.int(0, 360), 0.6, 0.45), outfit: 'sweater', outfitColor: r.pick(['#cbb8ff', '#b8f0d8', '#ffd2b8', '#ffc4dc']),
        mood: 'sparkly', mouth: 'smile', choker: true, accent: '#1a1420' };
    case 'vip':
      return { ...base, hair: r.pick(['#141014', '#3a1c18', '#2a2a30']), style: 'slick', outfit: 'blazer',
        outfitColor: r.pick(['#5a1428', '#16161c', '#1c2a44']), accent: '#e8c25a', mood: 'cool', mouth: 'smirk', shades: true };
    case 'hungry':
      return { ...base, hair: r.pick(['#5a3a26', '#2e2420', '#7a4a2a']), style: 'messy', outfit: 'hoodie',
        outfitColor: r.pick(['#ffc93c', '#3cc8c0', '#ff8a4c', '#7a8cff']), mood: 'bright', mouth: 'open', drool: true, accent: '#ffffff' };
  }
}

function staffLook(level: StaffLevel, look: StaffLook, seed: number): Look {
  const styles: HairStyle[] = ['neat', 'swept', 'fluffy', 'spiky', 'slick', 'messy', 'wolf', 'swept'];
  const natural = look.hairHue % 3 !== 0;
  const hair = natural ? hsl(20 + (look.hairHue % 25), 0.35, 0.12 + (look.hairHue % 7) * 0.03) : hsl(look.hairHue, 0.55, 0.72);
  const base: Look = {
    skin: look.skinTone, hair, style: styles[look.hairStyle % styles.length], eye: hsl(look.eyeHue, 0.5, 0.38),
    outfit: 'apron', outfitColor: hsl((look.outfit * 57) % 360, 0.55, 0.6), accent: '#2a2030', wide: false,
    mood: 'bright', mouth: 'smile', beard: false, glasses: false, cap: false, shades: false,
    earrings: look.accessory === 1, choker: false, glitter: false, drool: false, tieLoose: false, seed,
  };
  if (level === 'rookie') return { ...base, mood: 'sparkly', mouth: look.accessory % 2 ? 'grin' : 'smile' };
  if (level === 'balanced') return { ...base, outfit: 'vest', outfitColor: hsl((look.outfit * 57 + 200) % 360, 0.35, 0.35), mouth: 'smile' };
  return { ...base, outfit: 'waistcoat', outfitColor: '#16141c', style: look.hairStyle % 2 ? 'slick' : 'neat', mood: 'cool', mouth: 'smirk', glasses: look.accessory === 3 };
}

// ------------------------------------------------------------------ parts

function facePath(ctx: Ctx, wide: boolean): void {
  const w = wide ? 60 : 54;
  ctx.beginPath();
  ctx.moveTo(CX - w, 104);
  ctx.bezierCurveTo(CX - w - 1, 152, CX - w + 6, 182, CX - 26, 212);
  ctx.quadraticCurveTo(CX, 238, CX + 26, 212);
  ctx.bezierCurveTo(CX + w - 6, 182, CX + w + 1, 152, CX + w, 104);
  ctx.bezierCurveTo(CX + w - 4, 52, CX - w + 4, 52, CX - w, 104);
  ctx.closePath();
}

function drawTorso(ctx: Ctx, L: Look): void {
  const W = L.wide ? 122 : 104;
  const skin = SKINS[L.skin];
  const torso = () => {
    ctx.beginPath();
    ctx.moveTo(CX - W - 10, PORTRAIT_H);
    ctx.bezierCurveTo(CX - W, 276, CX - W + 20, 258, CX - 34, 248);
    ctx.lineTo(CX + 34, 248);
    ctx.bezierCurveTo(CX + W - 20, 258, CX + W, 276, CX + W + 10, PORTRAIT_H);
    ctx.closePath();
  };

  // Hood behind the neck
  if (L.outfit === 'hoodie') {
    ctx.fillStyle = shade(L.outfitColor, -0.25);
    ctx.beginPath();
    ctx.ellipse(CX, 246, 64, 26, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Neck
  const neck = ctx.createLinearGradient(0, 196, 0, 262);
  neck.addColorStop(0, shade(skin, -0.28));
  neck.addColorStop(0.5, shade(skin, -0.1));
  neck.addColorStop(1, skin);
  ctx.fillStyle = neck;
  ctx.beginPath();
  ctx.moveTo(CX - (L.wide ? 26 : 20), 196);
  ctx.lineTo(CX - (L.wide ? 30 : 23), 262);
  ctx.lineTo(CX + (L.wide ? 30 : 23), 262);
  ctx.lineTo(CX + (L.wide ? 26 : 20), 196);
  ctx.fill();

  const clothGrad = (color: string) => {
    const g = ctx.createLinearGradient(CX - W, 250, CX + W, PORTRAIT_H);
    g.addColorStop(0, shade(color, 0.12));
    g.addColorStop(0.6, color);
    g.addColorStop(1, shade(color, -0.3));
    return g;
  };
  const line = (w = 2.5, c = 'rgba(30,16,30,0.85)') => {
    ctx.lineWidth = w;
    ctx.strokeStyle = c;
  };

  switch (L.outfit) {
    case 'tank': {
      ctx.fillStyle = clothGrad(skin);
      torso();
      ctx.fill();
      line();
      ctx.stroke();
      // Pec + trap shading
      ctx.strokeStyle = shade(skin, -0.3);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(CX - 60, 300);
      ctx.quadraticCurveTo(CX - 20, 312, CX - 4, 296);
      ctx.moveTo(CX + 60, 300);
      ctx.quadraticCurveTo(CX + 20, 312, CX + 4, 296);
      ctx.stroke();
      ctx.fillStyle = clothGrad(L.outfitColor);
      ctx.beginPath();
      ctx.moveTo(CX - 74, PORTRAIT_H);
      ctx.lineTo(CX - 62, 252);
      ctx.lineTo(CX - 44, 252);
      ctx.quadraticCurveTo(CX, 300, CX + 44, 252);
      ctx.lineTo(CX + 62, 252);
      ctx.lineTo(CX + 74, PORTRAIT_H);
      ctx.closePath();
      ctx.fill();
      line();
      ctx.stroke();
      break;
    }
    case 'mesh': {
      ctx.fillStyle = clothGrad(skin);
      torso();
      ctx.fill();
      ctx.save();
      torso();
      ctx.clip();
      ctx.strokeStyle = 'rgba(16,10,20,0.85)';
      ctx.lineWidth = 1.6;
      for (let i = -20; i < 40; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 8, 240);
        ctx.lineTo(i * 8 + 90, PORTRAIT_H + 10);
        ctx.moveTo(i * 8, 240);
        ctx.lineTo(i * 8 - 90, PORTRAIT_H + 10);
        ctx.stroke();
      }
      ctx.restore();
      ctx.fillStyle = '#141018';
      ctx.beginPath();
      ctx.ellipse(CX, 250, 40, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      torso();
      line();
      ctx.stroke();
      break;
    }
    case 'suit':
    case 'blazer': {
      ctx.fillStyle = clothGrad(L.outfitColor);
      torso();
      ctx.fill();
      line();
      ctx.stroke();
      // Shirt V (white shirt for suit, black tee for blazer)
      ctx.fillStyle = L.outfit === 'suit' ? '#f6f4fa' : '#1a161e';
      ctx.beginPath();
      ctx.moveTo(CX - 34, 248);
      ctx.lineTo(CX, L.outfit === 'suit' ? PORTRAIT_H : 300);
      ctx.lineTo(CX + 34, 248);
      ctx.closePath();
      ctx.fill();
      if (L.outfit === 'suit') {
        // Open collar points
        ctx.fillStyle = '#ffffff';
        line(2);
        ctx.beginPath();
        ctx.moveTo(CX - 30, 246);
        ctx.lineTo(CX - 10, 270);
        ctx.lineTo(CX - 4, 252);
        ctx.closePath();
        ctx.moveTo(CX + 30, 246);
        ctx.lineTo(CX + 12, 272);
        ctx.lineTo(CX + 4, 252);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Loosened tie, knot pulled down and askew
        const kx = CX + (L.tieLoose ? 6 : 0);
        const ky = L.tieLoose ? 272 : 258;
        ctx.fillStyle = L.accent;
        ctx.beginPath();
        ctx.moveTo(kx - 9, ky);
        ctx.lineTo(kx + 9, ky);
        ctx.lineTo(kx + 6, ky + 12);
        ctx.lineTo(kx - 6, ky + 12);
        ctx.closePath();
        ctx.moveTo(kx - 6, ky + 12);
        ctx.lineTo(kx + 6, ky + 12);
        ctx.lineTo(kx + 14, PORTRAIT_H);
        ctx.lineTo(kx - 8, PORTRAIT_H);
        ctx.closePath();
        ctx.fill();
        line(2);
        ctx.stroke();
        ctx.strokeStyle = shade(L.accent, 0.35);
        ctx.lineWidth = 2;
        for (let y = ky + 18; y < PORTRAIT_H; y += 10) {
          ctx.beginPath();
          ctx.moveTo(kx - 6, y);
          ctx.lineTo(kx + 10, y + 6);
          ctx.stroke();
        }
      } else {
        // Gold chain
        ctx.strokeStyle = L.accent;
        ctx.lineWidth = 3;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(CX - 26, 252);
        ctx.quadraticCurveTo(CX, 296, CX + 26, 252);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = L.accent;
        ctx.beginPath();
        ctx.arc(CX, 282, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      // Lapels
      ctx.fillStyle = shade(L.outfitColor, -0.35);
      line(2);
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(CX + s * 34, 248);
        ctx.lineTo(CX + s * 16, 300);
        ctx.lineTo(CX + s * 6, PORTRAIT_H);
        ctx.lineTo(CX + s * 30, PORTRAIT_H);
        ctx.lineTo(CX + s * 44, 284);
        ctx.lineTo(CX + s * 52, 262);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      if (L.outfit === 'blazer') {
        ctx.fillStyle = L.accent;
        ctx.beginPath();
        ctx.arc(CX - 40, 290, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'sweater': {
      const g = clothGrad(L.outfitColor);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(CX - W - 20, PORTRAIT_H);
      ctx.bezierCurveTo(CX - W - 8, 270, CX - W + 10, 250, CX - 40, 244);
      ctx.lineTo(CX + 40, 244);
      ctx.bezierCurveTo(CX + W - 10, 250, CX + W + 8, 270, CX + W + 20, PORTRAIT_H);
      ctx.closePath();
      ctx.fill();
      line();
      ctx.stroke();
      // Knit ribs + cable
      ctx.strokeStyle = shade(L.outfitColor, -0.15);
      ctx.lineWidth = 2;
      for (let x = CX - 100; x < CX + 110; x += 12) {
        ctx.beginPath();
        ctx.moveTo(x, 270);
        ctx.lineTo(x + 2, PORTRAIT_H);
        ctx.stroke();
      }
      ctx.fillStyle = shade(L.outfitColor, 0.2);
      ctx.beginPath();
      ctx.ellipse(CX, 250, 44, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      line(2);
      ctx.stroke();
      break;
    }
    case 'hoodie': {
      ctx.fillStyle = clothGrad(L.outfitColor);
      torso();
      ctx.fill();
      line();
      ctx.stroke();
      ctx.fillStyle = shade(L.outfitColor, -0.18);
      ctx.beginPath();
      ctx.ellipse(CX, 254, 42, 14, 0, 0, Math.PI);
      ctx.fill();
      ctx.strokeStyle = '#f4f0ea';
      ctx.lineWidth = 3;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(CX + s * 14, 260);
        ctx.quadraticCurveTo(CX + s * 18, 286, CX + s * 12, 304);
        ctx.stroke();
        ctx.fillStyle = '#d0d0d8';
        ctx.fillRect(CX + s * 12 - 3, 302, 6, 8);
      }
      break;
    }
    case 'apron':
    case 'vest':
    case 'waistcoat': {
      const shirt = L.outfit === 'apron' ? L.outfitColor : '#f7f5fb';
      ctx.fillStyle = clothGrad(shirt);
      torso();
      ctx.fill();
      line();
      ctx.stroke();
      if (L.outfit === 'apron') {
        ctx.fillStyle = '#2c2434';
        ctx.beginPath();
        ctx.moveTo(CX - 46, PORTRAIT_H);
        ctx.lineTo(CX - 40, 282);
        ctx.lineTo(CX + 40, 282);
        ctx.lineTo(CX + 46, PORTRAIT_H);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#2c2434';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(CX - 36, 284);
        ctx.lineTo(CX - 22, 250);
        ctx.moveTo(CX + 36, 284);
        ctx.lineTo(CX + 22, 250);
        ctx.stroke();
        // Tiny rainbow pin
        const cols = ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787'];
        cols.forEach((c, i) => {
          ctx.fillStyle = c;
          ctx.fillRect(CX + 18, 292 + i * 2.2, 12, 2.2);
        });
      } else {
        ctx.fillStyle = clothGrad(L.outfitColor);
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(CX + s * 30, 252);
          ctx.lineTo(CX + s * 4, 310);
          ctx.lineTo(CX + s * 4, PORTRAIT_H);
          ctx.lineTo(CX + s * 76, PORTRAIT_H);
          ctx.lineTo(CX + s * 62, 262);
          ctx.closePath();
          ctx.fill();
          line(2);
          ctx.stroke();
        }
        if (L.outfit === 'waistcoat') {
          // Bow tie
          ctx.fillStyle = '#121018';
          ctx.beginPath();
          ctx.moveTo(CX, 258);
          ctx.lineTo(CX - 18, 248);
          ctx.lineTo(CX - 18, 268);
          ctx.closePath();
          ctx.moveTo(CX, 258);
          ctx.lineTo(CX + 18, 248);
          ctx.lineTo(CX + 18, 268);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.arc(CX, 258, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e8c25a';
          for (const y of [292, 308]) {
            ctx.beginPath();
            ctx.arc(CX + 10, y, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          ctx.strokeStyle = '#2a2030';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(CX - 6, 256);
          ctx.lineTo(CX + 4, 300);
          ctx.stroke();
        }
      }
      break;
    }
  }

  if (L.choker) {
    ctx.fillStyle = '#18121e';
    ctx.fillRect(CX - 22, 228, 44, 8);
    ctx.fillStyle = '#e8e2f0';
    ctx.beginPath();
    ctx.arc(CX, 240, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

interface Strand {
  rx: number;
  ry: number;
  tx: number;
  ty: number;
  w: number;
  bend: number;
}

function hairStrands(L: Look): { dome: { cy: number; rx: number; ry: number }; fringe: Strand[]; sides: Strand[]; up: Strand[] } {
  const r = new Rng(L.seed * 31 + 7);
  const dome = { cy: 108, rx: 70, ry: 60 };
  const fringe: Strand[] = [];
  const sides: Strand[] = [];
  const up: Strand[] = [];
  const make = (count: number, span: number, tipMin: number, tipMax: number, lean: number, jitter: number, wScale = 1.35) => {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const rx = CX - span + 2 * span * t;
      const center = Math.abs(t - 0.5) * 2;
      fringe.push({
        rx,
        ry: 62 + center * 18,
        tx: rx + lean + r.range(-jitter, jitter) + (t - 0.5) * 14,
        ty: r.range(tipMin, tipMax) - center * 10,
        w: ((2 * span) / count) * wScale,
        bend: lean * 0.4 + r.range(-6, 6),
      });
    }
  };
  const sideLocks = (bottom: number) => {
    for (const s of [-1, 1]) {
      sides.push({ rx: CX + s * 56, ry: 92, tx: CX + s * 60, ty: bottom + r.range(-6, 6), w: 26, bend: s * 4 });
      sides.push({ rx: CX + s * 50, ry: 96, tx: CX + s * 52, ty: bottom - 14 + r.range(-6, 6), w: 18, bend: s * 2 });
    }
  };
  switch (L.style) {
    case 'neat':
      make(7, 60, 100, 112, -10, 4);
      sideLocks(150);
      break;
    case 'swept':
      make(8, 62, 106, 128, 18, 6);
      sideLocks(162);
      break;
    case 'fluffy':
      dome.rx = 78;
      dome.ry = 66;
      make(9, 66, 120, 136, 0, 10, 1.5);
      sideLocks(182);
      break;
    case 'spiky':
      make(8, 62, 98, 124, 6, 14, 1.2);
      sideLocks(160);
      for (let i = 0; i < 6; i++) {
        const x = CX - 50 + i * 20;
        up.push({ rx: x, ry: 80, tx: x + r.range(-18, 18), ty: 30 + r.range(-6, 10), w: 28, bend: r.range(-8, 8) });
      }
      break;
    case 'slick':
      dome.ry = 62;
      fringe.push({ rx: CX + 18, ry: 66, tx: CX + 6, ty: 118, w: 10, bend: -8 });
      sideLocks(132);
      break;
    case 'buzz':
      dome.rx = 64;
      dome.ry = 56;
      dome.cy = 112;
      break;
    case 'messy':
      make(10, 64, 112, 140, 0, 12, 1.3);
      sideLocks(176);
      for (let i = 0; i < 3; i++) {
        const x = CX - 24 + i * 24;
        up.push({ rx: x, ry: 66, tx: x + r.range(-10, 10), ty: 46, w: 20, bend: r.range(-6, 6) });
      }
      break;
    case 'wolf':
      make(9, 64, 116, 134, 4, 12, 1.3);
      sideLocks(196);
      break;
  }
  return { dome, fringe, sides, up };
}

function strandPath(ctx: Ctx, s: Strand): void {
  const dx = s.tx - s.rx;
  const dy = s.ty - s.ry;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const mx = (s.rx + s.tx) / 2 + nx * s.bend;
  const my = (s.ry + s.ty) / 2 + ny * s.bend;
  ctx.moveTo(s.rx - nx * s.w * 0.5, s.ry - ny * s.w * 0.5);
  ctx.quadraticCurveTo(mx - nx * s.w * 0.3, my - ny * s.w * 0.3, s.tx, s.ty);
  ctx.quadraticCurveTo(mx + nx * s.w * 0.3, my + ny * s.w * 0.3, s.rx + nx * s.w * 0.5, s.ry + ny * s.w * 0.5);
  ctx.closePath();
}

function paintHairLayer(target: Ctx, L: Look, draw: (ctx: Ctx) => void, highlight: boolean, strands: Strand[] = []): void {
  const layer = document.createElement('canvas');
  layer.width = PORTRAIT_W;
  layer.height = PORTRAIT_H;
  const ctx = layer.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = L.hair;
  draw(ctx);
  ctx.globalCompositeOperation = 'source-atop';
  // Depth gradient: lighter crown, darker roots near the face
  const g = ctx.createLinearGradient(0, 40, 0, 200);
  g.addColorStop(0, shade(L.hair, 0.18));
  g.addColorStop(0.55, L.hair);
  g.addColorStop(1, shade(L.hair, -0.4));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, PORTRAIT_W, PORTRAIT_H);
  if (highlight) {
    // Glossy "angel ring": soft arc band, later broken up by strand lines.
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = shade(L.hair, 0.6);
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.ellipse(CX - 4, 112, 54, 40, 0, Math.PI * 1.15, Math.PI * 1.72);
    ctx.stroke();
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(CX - 4, 112, 54, 40, 0, Math.PI * 1.22, Math.PI * 1.5);
    ctx.stroke();
    ctx.restore();
  }
  // Strand lines
  const r = new Rng(L.seed + 99);
  ctx.strokeStyle = shade(L.hair, -0.45);
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 30; i++) {
    const x = CX + r.range(-74, 74);
    ctx.beginPath();
    ctx.moveTo(x, 52 + r.range(0, 24));
    ctx.quadraticCurveTo(x + r.range(-10, 10), 100, x + r.range(-16, 16), 116 + r.range(0, 50));
    ctx.stroke();
  }
  // Separation between fringe strands
  ctx.strokeStyle = shade(L.hair, -0.55);
  ctx.lineWidth = 1.8;
  for (const st of strands) {
    ctx.beginPath();
    strandPath(ctx, st);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
  // Ink outline: dilate a dark silhouette of the layer behind it.
  const ink = document.createElement('canvas');
  ink.width = PORTRAIT_W;
  ink.height = PORTRAIT_H;
  const ictx = ink.getContext('2d');
  if (ictx) {
    ictx.drawImage(layer, 0, 0);
    ictx.globalCompositeOperation = 'source-in';
    ictx.fillStyle = 'rgba(28,14,24,0.9)';
    ictx.fillRect(0, 0, PORTRAIT_W, PORTRAIT_H);
    for (const [ox, oy] of [[-1.6, 0], [1.6, 0], [0, -1.6], [0, 1.6]] as const) target.drawImage(ink, ox, oy);
  }
  target.drawImage(layer, 0, 0);
}

function drawHair(ctx: Ctx, L: Look, layer: 'back' | 'front'): void {
  const h = hairStrands(L);
  if (layer === 'back') {
    if (L.style === 'buzz' || L.style === 'slick' || L.style === 'neat') return;
    const extra = L.style === 'wolf' ? 26 : 8;
    paintHairLayer(ctx, L, (c) => {
      c.beginPath();
      c.ellipse(CX, h.dome.cy + 14, h.dome.rx - 2, h.dome.ry + extra, 0, 0, Math.PI * 2);
      c.fill();
    }, false);
    return;
  }
  const shape = (c: Ctx) => {
    c.beginPath();
    c.ellipse(CX, h.dome.cy, h.dome.rx, h.dome.ry, 0, Math.PI, Math.PI * 2);
    c.lineTo(CX + h.dome.rx, h.dome.cy - 12);
    c.lineTo(CX - h.dome.rx, h.dome.cy - 12);
    c.closePath();
    c.fill();
    for (const s of [...h.fringe, ...h.sides, ...h.up]) {
      c.beginPath();
      strandPath(c, s);
      c.fill();
    }
  };
  paintHairLayer(ctx, L, shape, L.style !== 'buzz', [...h.fringe, ...h.sides]);
  if (L.style === 'buzz') {
    // Hairline + stubble texture
    const r = new Rng(L.seed + 3);
    ctx.fillStyle = shade(L.hair, 0.2);
    for (let i = 0; i < 60; i++) {
      const a = Math.PI + r.next() * Math.PI;
      const rr = r.next() * 0.9;
      ctx.fillRect(CX + Math.cos(a) * h.dome.rx * rr, h.dome.cy + Math.sin(a) * h.dome.ry * rr, 1.5, 1.5);
    }
  }
}

function drawEye(ctx: Ctx, x: number, y: number, side: number, L: Look): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(side * 1.14, 1.14);
  const sleepy = L.mood === 'sleepy';
  const cool = L.mood === 'cool';
  const topY = sleepy ? -6 : cool ? -9 : -13;
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(-14, 2);
    ctx.bezierCurveTo(-8, topY, 8, topY - 1, 17, cool ? -5 : -3);
    ctx.bezierCurveTo(10, 9, -4, 10, -14, 2);
    ctx.closePath();
  };
  // Sclera
  shape();
  const sclera = ctx.createLinearGradient(0, -12, 0, 10);
  sclera.addColorStop(0, '#d8d4e6');
  sclera.addColorStop(0.4, '#ffffff');
  ctx.fillStyle = sclera;
  ctx.fill();
  // Iris + pupil (clipped)
  ctx.save();
  shape();
  ctx.clip();
  const ig = ctx.createRadialGradient(1, 4, 1, 1, 0, 12);
  ig.addColorStop(0, shade(L.eye, 0.55));
  ig.addColorStop(0.55, L.eye);
  ig.addColorStop(1, shade(L.eye, -0.55));
  ctx.fillStyle = ig;
  ctx.beginPath();
  ctx.ellipse(1, 1, 9.5, 11.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shade(L.eye, -0.75);
  ctx.beginPath();
  ctx.ellipse(1, 0, 4.2, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Lid shadow
  const lid = ctx.createLinearGradient(0, topY, 0, topY + 9);
  lid.addColorStop(0, 'rgba(40,20,40,0.55)');
  lid.addColorStop(1, 'rgba(40,20,40,0)');
  ctx.fillStyle = lid;
  ctx.fillRect(-16, topY - 2, 36, 12);
  // Highlights
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-3, -3, L.mood === 'sparkly' ? 4 : 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(5, 6, 1.6, 0, Math.PI * 2);
  ctx.fill();
  if (L.mood === 'sparkly') {
    ctx.beginPath();
    ctx.arc(4, -4, 1.4, 0, Math.PI * 2);
    ctx.arc(-4, 6, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Upper lash line with outer flick
  ctx.strokeStyle = '#22121c';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(-14, 2);
  ctx.bezierCurveTo(-8, topY, 8, topY - 1, 17, cool ? -5 : -3);
  ctx.lineTo(20, cool ? -8 : -6);
  ctx.stroke();
  // Lower lash (partial, thin)
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(14, 2);
  ctx.bezierCurveTo(8, 9, 0, 10, -6, 8);
  ctx.stroke();
  // Double-eyelid crease
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(60,30,40,0.6)';
  ctx.beginPath();
  ctx.moveTo(-8, topY - 3);
  ctx.quadraticCurveTo(4, topY - 8, 14, topY - 2);
  ctx.stroke();
  // Brow
  ctx.strokeStyle = shade(L.hair, -0.35);
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  const browY = topY - 12;
  if (sleepy) {
    ctx.moveTo(-14, browY - 1);
    ctx.quadraticCurveTo(0, browY - 6, 16, browY + 2);
  } else if (cool) {
    ctx.moveTo(-14, browY + 1);
    ctx.quadraticCurveTo(2, browY - 5, 18, browY - 3);
  } else {
    ctx.moveTo(-14, browY);
    ctx.quadraticCurveTo(2, browY - 7, 17, browY - 2);
  }
  ctx.stroke();
  ctx.restore();
}

function drawMouth(ctx: Ctx, L: Look): void {
  const y = 200;
  ctx.strokeStyle = '#6a2a34';
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.4;
  switch (L.mouth) {
    case 'smile':
      ctx.beginPath();
      ctx.moveTo(CX - 11, y - 1);
      ctx.quadraticCurveTo(CX, y + 6, CX + 11, y - 1);
      ctx.stroke();
      break;
    case 'neutral':
      ctx.beginPath();
      ctx.moveTo(CX - 8, y + 1);
      ctx.quadraticCurveTo(CX, y + 3, CX + 8, y);
      ctx.stroke();
      break;
    case 'smirk':
      ctx.beginPath();
      ctx.moveTo(CX - 9, y + 2);
      ctx.quadraticCurveTo(CX + 2, y + 4, CX + 12, y - 3);
      ctx.stroke();
      break;
    case 'grin':
    case 'open': {
      const open = L.mouth === 'open';
      ctx.fillStyle = '#7a2434';
      ctx.beginPath();
      if (open) ctx.ellipse(CX, y + 3, 7, 6, 0, 0, Math.PI * 2);
      else {
        ctx.moveTo(CX - 13, y - 2);
        ctx.quadraticCurveTo(CX, y + 14, CX + 13, y - 2);
        ctx.closePath();
      }
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = open ? '#ff8a9a' : '#ffffff';
      ctx.beginPath();
      if (open) ctx.ellipse(CX, y + 6, 4, 2.5, 0, 0, Math.PI * 2);
      else ctx.rect(CX - 9, y - 1, 18, 3.5);
      ctx.fill();
      break;
    }
  }
}

function drawFace(ctx: Ctx, L: Look): void {
  const skin = SKINS[L.skin];
  // Ears
  for (const s of [-1, 1]) {
    ctx.fillStyle = shade(skin, -0.08);
    ctx.beginPath();
    ctx.ellipse(CX + s * (L.wide ? 62 : 57), 146, 9, 16, s * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(80,40,40,0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  // Skin with soft key light from the upper-left
  facePath(ctx, L.wide);
  const g = ctx.createRadialGradient(CX - 18, 130, 10, CX, 150, 90);
  g.addColorStop(0, shade(skin, 0.12));
  g.addColorStop(0.6, skin);
  g.addColorStop(1, shade(skin, -0.2));
  ctx.fillStyle = g;
  ctx.fill();
  // Hair shadow on forehead
  ctx.save();
  facePath(ctx, L.wide);
  ctx.clip();
  const hs = ctx.createLinearGradient(0, 80, 0, 132);
  hs.addColorStop(0, 'rgba(90,40,60,0.35)');
  hs.addColorStop(1, 'rgba(90,40,60,0)');
  ctx.fillStyle = hs;
  ctx.fillRect(0, 70, PORTRAIT_W, 70);
  ctx.restore();
  // Jaw line-art
  ctx.strokeStyle = 'rgba(60,28,36,0.85)';
  ctx.lineWidth = 2.4;
  facePath(ctx, L.wide);
  ctx.stroke();

  if (L.beard) {
    ctx.save();
    facePath(ctx, L.wide);
    ctx.clip();
    ctx.fillStyle = L.hair;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.moveTo(CX - 64, 160);
    ctx.quadraticCurveTo(CX - 40, 186, CX - 22, 190);
    ctx.quadraticCurveTo(CX, 184, CX + 22, 190);
    ctx.quadraticCurveTo(CX + 40, 186, CX + 64, 160);
    ctx.lineTo(CX + 64, 240);
    ctx.lineTo(CX - 64, 240);
    ctx.closePath();
    ctx.fill();
    // Mustache
    ctx.beginPath();
    ctx.moveTo(CX - 18, 196);
    ctx.quadraticCurveTo(CX, 184, CX + 18, 196);
    ctx.quadraticCurveTo(CX, 190, CX - 18, 196);
    ctx.fill();
    ctx.globalAlpha = 1;
    const r = new Rng(L.seed + 5);
    ctx.fillStyle = shade(L.hair, 0.25);
    for (let i = 0; i < 90; i++) ctx.fillRect(CX + r.range(-56, 56), r.range(180, 228), 1.4, 2.2);
    ctx.restore();
  }

  // Blush with manga hatching
  ctx.fillStyle = 'rgba(255,110,140,0.28)';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(CX + s * 34, 176, 14, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(230,80,110,0.5)';
    ctx.lineWidth = 1.2;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(CX + s * 34 + i * 6 - 2, 179);
      ctx.lineTo(CX + s * 34 + i * 6 + 2, 172);
      ctx.stroke();
    }
  }
  // Eyes
  drawEye(ctx, CX - 27, 150, -1, L);
  drawEye(ctx, CX + 27, 150, 1, L);
  // Nose
  ctx.strokeStyle = shade(skin, -0.35);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(CX + 2, 166);
  ctx.quadraticCurveTo(CX + 7, 178, CX + 2, 182);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath();
  ctx.arc(CX - 1, 176, 2, 0, Math.PI * 2);
  ctx.fill();
  drawMouth(ctx, L);
  if (L.drool) {
    ctx.fillStyle = '#9fdcff';
    ctx.strokeStyle = '#3a6a9a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(CX + 6, 208);
    ctx.quadraticCurveTo(CX + 1, 218, CX + 6, 221);
    ctx.quadraticCurveTo(CX + 11, 218, CX + 6, 208);
    ctx.fill();
    ctx.stroke();
  }
  if (L.glitter) {
    ctx.fillStyle = '#fff3a8';
    for (const [x, y, s] of [[CX + 46, 164, 5], [CX + 54, 176, 3], [CX + 40, 182, 2.5]] as const) star(ctx, x, y, s);
  }
  if (L.earrings) {
    ctx.strokeStyle = '#d8dce8';
    ctx.lineWidth = 2.5;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(CX + s * 58, 166, 5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

function star(ctx: Ctx, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - s * 2);
  ctx.lineTo(x + s * 0.5, y - s * 0.5);
  ctx.lineTo(x + s * 2, y);
  ctx.lineTo(x + s * 0.5, y + s * 0.5);
  ctx.lineTo(x, y + s * 2);
  ctx.lineTo(x - s * 0.5, y + s * 0.5);
  ctx.lineTo(x - s * 2, y);
  ctx.lineTo(x - s * 0.5, y - s * 0.5);
  ctx.closePath();
  ctx.fill();
}

function drawHeadwear(ctx: Ctx, L: Look): void {
  if (L.glasses) {
    ctx.strokeStyle = '#2a2230';
    ctx.lineWidth = 2.2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.roundRect(CX + s * 27 - 19, 136, 38, 26, 6);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(CX - 8, 146);
    ctx.lineTo(CX + 8, 146);
    ctx.stroke();
  }
  if (L.cap) {
    ctx.fillStyle = L.accent;
    ctx.strokeStyle = 'rgba(28,14,24,0.85)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(CX, 104, 68, 56, 0, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = shade(L.accent, -0.3);
    ctx.beginPath();
    ctx.ellipse(CX + 10, 104, 72, 12, -0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★', CX, 86);
  }
  if (L.shades) {
    ctx.fillStyle = '#16121c';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(CX + s * 24, 74, 20, 11, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillRect(CX - 6, 70, 12, 3);
    ctx.fillStyle = 'rgba(255,200,240,0.6)';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(CX + s * 24 - 6, 70, 6, 3, -0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function lookFor(spec: PortraitSpec): Look {
  return spec.kind === 'customer' ? customerLook(spec.archetype, spec.seed) : staffLook(spec.level, spec.look, spec.seed);
}

function keyFor(spec: PortraitSpec): string {
  const file = loadedArt(spec) ? artFile(spec) : undefined;
  if (file) return `a:${file}`;
  return spec.kind === 'customer' ? `c:${spec.archetype}:${spec.seed}` : `s:${spec.level}:${spec.seed}`;
}

const cache = new Map<string, HTMLCanvasElement>();
const MAX_CACHE = 160;

export function portraitCanvas(spec: PortraitSpec): HTMLCanvasElement {
  const key = keyFor(spec);
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = PORTRAIT_W;
  canvas.height = PORTRAIT_H;
  const ctx = canvas.getContext('2d');
  const art = loadedArt(spec);
  if (ctx && art) {
    drawArtCard(ctx, art);
  } else if (ctx) {
    ctx.lineJoin = 'round';
    const L = lookFor(spec);
    drawHair(ctx, L, 'back');
    drawTorso(ctx, L);
    drawFace(ctx, L);
    if (!L.cap) drawHair(ctx, L, 'front');
    else if (L.style !== 'buzz') drawHair(ctx, { ...L, style: 'buzz' }, 'front');
    drawHeadwear(ctx, L);
  }
  if (cache.size >= MAX_CACHE) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(key, canvas);
  return canvas;
}

const urlCache = new Map<string, string>();
export function portraitUrl(spec: PortraitSpec): string {
  // HUD <img> tags show the art file directly; CSS frames it.
  const file = loadedArt(spec) ? artFile(spec) : undefined;
  const direct = file ? artUrl(file) : undefined;
  if (direct) return direct;
  const key = keyFor(spec);
  let url = urlCache.get(key);
  if (!url) {
    url = portraitCanvas(spec).toDataURL();
    if (urlCache.size >= MAX_CACHE) {
      const first = urlCache.keys().next().value;
      if (first !== undefined) urlCache.delete(first);
    }
    urlCache.set(key, url);
  }
  return url;
}

export function portraitKey(spec: PortraitSpec): string {
  return keyFor(spec);
}
