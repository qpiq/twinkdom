/** Canvas-generated textures for the district and bar (no external assets). */
import * as THREE from 'three';
import { Rng } from '../core/rng';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function tex(c: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export const PRIDE = ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787'];

/** Glowing neon sign: tube-lettered text on a dark board. Use with MeshBasicMaterial (toneMapped off) for bloom. */
export function neonSignTexture(text: string, color: string, sub?: string, w = 512, h = 160): THREE.CanvasTexture {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = '#140a1e';
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 22);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  ctx.stroke();
  let size = sub ? 64 : 76;
  ctx.font = `800 ${size}px "Segoe UI", "Hiragino Sans", sans-serif`;
  while (ctx.measureText(text).width > w - 48 && size > 20) {
    size -= 4;
    ctx.font = `800 ${size}px "Segoe UI", "Hiragino Sans", sans-serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const ty = sub ? h * 0.42 : h / 2;
  ctx.shadowBlur = 24;
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, ty);
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.75;
  ctx.fillText(text, w / 2, ty);
  ctx.globalAlpha = 1;
  if (sub) {
    ctx.font = `600 ${Math.round(h * 0.17)}px "Segoe UI", "Hiragino Sans", sans-serif`;
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(sub, w / 2, h * 0.78);
  }
  return tex(c);
}

/** Building facade: windows (lit or dark), AC units, signage strips, shutter at street level. */
export function facadeTexture(seed: number, base: string, lit: boolean, shutter: boolean): THREE.CanvasTexture {
  const r = new Rng(seed);
  const [c, ctx] = canvas(256, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, base);
  g.addColorStop(1, shadeHex(base, -0.35));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  // Tile grime
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = `rgba(0,0,0,${r.range(0.02, 0.08)})`;
    ctx.fillRect(r.int(0, 255), r.int(0, 255), r.int(2, 8), r.int(2, 8));
  }
  // Floor bands + windows
  const cols = r.int(2, 4);
  for (let row = 0; row < 3; row++) {
    const y = 18 + row * 54;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, y + 44, 256, 4);
    for (let col = 0; col < cols; col++) {
      const ww = 200 / cols - 14;
      const x = 28 + col * (200 / cols);
      const on = lit && r.chance(0.7);
      ctx.fillStyle = on ? r.pick(['#ffd9a0', '#ffb7e0', '#c8e2ff', '#fff0c2']) : '#5a5878';
      ctx.fillRect(x, y, ww, 34);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(x + ww / 2 - 1, y, 2, 34);
      if (r.chance(0.3)) {
        ctx.fillStyle = '#d8d8e0';
        ctx.fillRect(x + ww - 18, y + 36, 18, 10);
      }
    }
  }
  if (shutter) {
    ctx.fillStyle = '#8c8ca0';
    ctx.fillRect(20, 186, 216, 70);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let y = 190; y < 256; y += 6) ctx.fillRect(20, y, 216, 2);
  } else {
    // Warm glowing doorway + noren curtain
    const dg = ctx.createLinearGradient(0, 186, 0, 256);
    dg.addColorStop(0, '#ffcf8a');
    dg.addColorStop(1, '#ff7ab8');
    ctx.fillStyle = dg;
    ctx.fillRect(60, 186, 136, 70);
    PRIDE.forEach((col, i) => {
      ctx.fillStyle = col;
      ctx.fillRect(60 + i * (136 / 6), 186, 136 / 6 - 2, 30);
    });
  }
  return tex(c);
}

function shadeHex(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * (1 + amount))));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** Paper "for lease" notice board (not neon) with tier + price. */
export function leaseSignTexture(price: string, w = 512, h = 160): THREE.CanvasTexture {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = '#fffaf2';
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 14);
  ctx.fill();
  ctx.strokeStyle = '#ff8ac8';
  ctx.lineWidth = 6;
  ctx.setLineDash([16, 10]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#3a1440';
  ctx.font = '800 50px "Segoe UI", "Hiragino Sans", sans-serif';
  ctx.fillText('テナント募集  FOR LEASE', w / 2, h * 0.38, w - 30);
  ctx.fillStyle = '#d0306a';
  ctx.font = '800 38px "Segoe UI", sans-serif';
  ctx.fillText(price, w / 2, h * 0.75);
  return tex(c);
}

export function asphaltTexture(): THREE.CanvasTexture {
  const r = new Rng(42);
  const [c, ctx] = canvas(512, 512);
  ctx.fillStyle = '#5e5670';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 5000; i++) {
    const v = r.int(40, 90);
    ctx.fillStyle = `rgba(${v},${v - 6},${v + 12},0.35)`;
    ctx.fillRect(r.int(0, 511), r.int(0, 511), 2, 2);
  }
  // Puddle reflections
  for (let i = 0; i < 6; i++) {
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 40);
    g.addColorStop(0, 'rgba(255,120,200,0.18)');
    g.addColorStop(1, 'rgba(255,120,200,0)');
    ctx.save();
    ctx.translate(r.int(0, 512), r.int(0, 512));
    ctx.scale(1.8, 0.7);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 40, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const t = tex(c, true);
  t.repeat.set(4, 3);
  return t;
}

export function lanternTexture(kanji: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createLinearGradient(0, 0, 128, 0);
  g.addColorStop(0, '#b0101c');
  g.addColorStop(0.5, '#ff4a3a');
  g.addColorStop(1, '#b0101c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(80,0,0,0.5)';
  ctx.lineWidth = 2;
  for (let y = 8; y < 128; y += 12) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
  }
  ctx.fillStyle = '#1a0a0a';
  ctx.font = 'bold 64px "Hiragino Mincho ProN", "Yu Mincho", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(kanji, 64, 66);
  return tex(c);
}

/** Bar interior back wall: plum wallpaper with subtle diamond pattern and wainscot. */
export function wallpaperTexture(hue: string): THREE.CanvasTexture {
  const [c, ctx] = canvas(512, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, hue);
  g.addColorStop(1, '#1a0f26');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = 'rgba(255,200,240,0.07)';
  ctx.lineWidth = 2;
  for (let x = -256; x < 768; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 180, 180);
    ctx.moveTo(x + 180, 0);
    ctx.lineTo(x, 180);
    ctx.stroke();
  }
  ctx.fillStyle = '#2a1a1c';
  ctx.fillRect(0, 180, 512, 76);
  ctx.fillStyle = 'rgba(255,220,180,0.08)';
  for (let x = 0; x < 512; x += 64) ctx.fillRect(x + 4, 188, 56, 60);
  const t = tex(c, true);
  t.repeat.set(2, 1);
  return t;
}

export function woodTexture(): THREE.CanvasTexture {
  const r = new Rng(9);
  const [c, ctx] = canvas(512, 128);
  ctx.fillStyle = '#4a2a1e';
  ctx.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 70; i++) {
    ctx.strokeStyle = `rgba(${r.int(20, 60)},${r.int(10, 30)},10,${r.range(0.2, 0.5)})`;
    ctx.lineWidth = r.range(1, 3);
    ctx.beginPath();
    const y = r.range(0, 128);
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y + r.range(-8, 8), 340, y + r.range(-8, 8), 512, y + r.range(-6, 6));
    ctx.stroke();
  }
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,220,200,0.25)');
  g.addColorStop(0.2, 'rgba(255,220,200,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 128);
  const t = tex(c, true);
  return t;
}

/** Soft radial glow card (fake light pools, halos). */
export function glowTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return tex(c);
}

export function textSpriteCanvas(text: string, color: string, w = 256, h = 96): HTMLCanvasElement {
  const [c, ctx] = canvas(w, h);
  drawPopupText(ctx, text, color, w, h);
  return c;
}

export function drawPopupText(ctx: CanvasRenderingContext2D, text: string, color: string, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  // Shrink long labels ("💰 TIP +¥12,000") so they never clip at the canvas edge.
  let size = Math.round(h * 0.6);
  ctx.font = `900 ${size}px "Segoe UI", sans-serif`;
  const maxW = w - 16;
  const width = ctx.measureText(text).width;
  if (width > maxW) {
    size = Math.max(12, Math.floor((size * maxW) / width));
    ctx.font = `900 ${size}px "Segoe UI", sans-serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#3a0f3a';
  ctx.strokeText(text, w / 2, h / 2);
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, h / 2);
}
