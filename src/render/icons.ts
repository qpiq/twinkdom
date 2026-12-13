/** Procedural canvas icons for every drink/snack + the karaoke mic (tray, stock lists, order bubbles). */
import { ITEMS, type ItemId, type Tier } from '../sim/catalog';

export const TIER_COLORS: Readonly<Record<Tier, string>> = {
  cheap: '#5fe3b0',
  mid: '#8fa8ff',
  premium: '#ffc94a',
};

type Ctx = CanvasRenderingContext2D;

function glass(ctx: Ctx, path: () => void, liquid: string | CanvasGradient, fillTop: number): void {
  // Liquid clipped to the glass silhouette below fillTop.
  ctx.save();
  path();
  ctx.clip();
  ctx.fillStyle = liquid;
  ctx.fillRect(0, fillTop, 100, 100 - fillTop);
  ctx.restore();
  // Glass body
  ctx.save();
  path();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#3b2a4a';
  ctx.stroke();
  ctx.restore();
}

function highlight(ctx: Ctx, x: number, y0: number, y1: number): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y0);
  ctx.lineTo(x, y1);
  ctx.stroke();
  ctx.restore();
}

function bubbles(ctx: Ctx, pts: [number, number, number][]): void {
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  for (const [x, y, r] of pts) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function blob(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string, stroke = '#3b2a4a'): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

function lin(ctx: Ctx, y0: number, y1: number, a: string, b: string): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  return g;
}

function star(ctx: Ctx, x: number, y: number, r: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r * 0.3, y - r * 0.3);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + r * 0.3, y + r * 0.3);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r * 0.3, y + r * 0.3);
  ctx.lineTo(x - r, y);
  ctx.lineTo(x - r * 0.3, y - r * 0.3);
  ctx.closePath();
  ctx.fill();
}

const DRAW: Record<ItemId, (ctx: Ctx) => void> = {
  beer(ctx) {
    const p = () => {
      ctx.beginPath();
      ctx.roundRect(22, 22, 46, 68, 6);
    };
    glass(ctx, p, lin(ctx, 30, 90, '#ffcf4a', '#e98a12'), 32);
    // Handle
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#3b2a4a';
    ctx.beginPath();
    ctx.roundRect(66, 38, 18, 34, 9);
    ctx.stroke();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#f4f0ff';
    ctx.stroke();
    // Foam
    ctx.fillStyle = '#fffaf0';
    ctx.strokeStyle = '#3b2a4a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(20, 34);
    ctx.bezierCurveTo(16, 18, 32, 12, 38, 18);
    ctx.bezierCurveTo(44, 8, 60, 10, 62, 18);
    ctx.bezierCurveTo(74, 14, 76, 32, 70, 34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    bubbles(ctx, [[34, 60, 2.5], [50, 72, 2], [42, 80, 1.6], [56, 52, 1.8]]);
    highlight(ctx, 29, 40, 82);
  },
  chuhai(ctx) {
    const p = () => {
      ctx.beginPath();
      ctx.moveTo(30, 14);
      ctx.lineTo(70, 14);
      ctx.lineTo(66, 90);
      ctx.lineTo(34, 90);
      ctx.closePath();
    };
    glass(ctx, p, lin(ctx, 28, 90, '#fff59a', '#ffd23f'), 28);
    // Ice + lemon wheel
    ctx.fillStyle = 'rgba(230,250,255,0.85)';
    ctx.fillRect(38, 34, 12, 12);
    ctx.fillRect(50, 46, 11, 11);
    blob(ctx, 66, 20, 13, 13, '#ffe45c');
    ctx.strokeStyle = '#f3b400';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(66, 20);
      ctx.lineTo(66 + Math.cos(a) * 11, 20 + Math.sin(a) * 11);
      ctx.stroke();
    }
    bubbles(ctx, [[42, 70, 2.5], [56, 78, 2], [48, 60, 1.8]]);
    highlight(ctx, 36, 30, 80);
  },
  sake(ctx) {
    // Tokkuri flask + ochoko cup
    ctx.beginPath();
    ctx.moveTo(40, 14);
    ctx.lineTo(52, 14);
    ctx.bezierCurveTo(52, 30, 68, 40, 68, 64);
    ctx.bezierCurveTo(68, 84, 58, 90, 46, 90);
    ctx.bezierCurveTo(34, 90, 24, 84, 24, 64);
    ctx.bezierCurveTo(24, 40, 40, 30, 40, 14);
    ctx.closePath();
    ctx.fillStyle = lin(ctx, 14, 90, '#f6f2ea', '#d8cfc0');
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#3b2a4a';
    ctx.stroke();
    ctx.fillStyle = '#3a5ab0';
    ctx.fillRect(30, 54, 32, 6);
    ctx.font = '900 18px "Hiragino Sans", "Yu Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('酒', 46, 80);
    ctx.beginPath();
    ctx.moveTo(66, 70);
    ctx.lineTo(90, 70);
    ctx.lineTo(86, 88);
    ctx.lineTo(70, 88);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.stroke();
    blob(ctx, 78, 71, 11, 3, '#fff8d8');
  },

  whisky(ctx) {
    const p = () => {
      ctx.beginPath();
      ctx.moveTo(22, 40);
      ctx.lineTo(78, 40);
      ctx.lineTo(74, 88);
      ctx.lineTo(26, 88);
      ctx.closePath();
    };
    glass(ctx, p, lin(ctx, 56, 88, '#d98a3a', '#7a3c12'), 58);
    // Ice sphere
    ctx.save();
    ctx.beginPath();
    ctx.arc(50, 64, 15, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(225,245,255,0.75)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(59,42,74,0.6)';
    ctx.stroke();
    ctx.restore();
    // Thick base
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(27, 82, 46, 6);
    highlight(ctx, 30, 46, 80);
    // Little crown = vintage
    ctx.fillStyle = '#ffc94a';
    ctx.strokeStyle = '#3b2a4a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(36, 30);
    ctx.lineTo(38, 16);
    ctx.lineTo(45, 24);
    ctx.lineTo(50, 12);
    ctx.lineTo(55, 24);
    ctx.lineTo(62, 16);
    ctx.lineTo(64, 30);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  },
  cocktail(ctx) {
    const p = () => {
      ctx.beginPath();
      ctx.moveTo(20, 22);
      ctx.bezierCurveTo(18, 62, 34, 70, 50, 70);
      ctx.bezierCurveTo(66, 70, 82, 62, 80, 22);
      ctx.closePath();
    };
    glass(ctx, p, lin(ctx, 30, 70, '#ffb8e0', '#ff5ec8'), 32);
    // Stem + base
    ctx.fillStyle = '#e8f6ff';
    ctx.strokeStyle = '#3b2a4a';
    ctx.lineWidth = 2.5;
    ctx.fillRect(47, 70, 6, 16);
    ctx.strokeRect(47, 70, 6, 16);
    blob(ctx, 50, 88, 18, 4, '#e8f6ff');
    // Lime wedge + juniper
    ctx.beginPath();
    ctx.moveTo(62, 26);
    ctx.arc(62, 26, 14, Math.PI * 0.95, Math.PI * 1.95);
    ctx.closePath();
    ctx.fillStyle = '#ffd84a';
    ctx.fill();
    ctx.stroke();
    blob(ctx, 38, 46, 3.5, 3.5, '#5a4a9a');
    blob(ctx, 46, 52, 3, 3, '#5a4a9a');
    bubbles(ctx, [[56, 56, 2], [34, 38, 1.6]]);
  },
  champagne(ctx) {
    const p = () => {
      ctx.beginPath();
      ctx.moveTo(36, 10);
      ctx.lineTo(64, 10);
      ctx.bezierCurveTo(64, 50, 58, 62, 50, 62);
      ctx.bezierCurveTo(42, 62, 36, 50, 36, 10);
      ctx.closePath();
    };
    glass(ctx, p, lin(ctx, 20, 62, '#ffd6ea', '#ff7fb6'), 20);
    ctx.fillStyle = '#f4ecff';
    ctx.strokeStyle = '#3b2a4a';
    ctx.lineWidth = 2.5;
    ctx.fillRect(48, 62, 4, 22);
    ctx.strokeRect(48, 62, 4, 22);
    blob(ctx, 50, 88, 16, 4, '#f4ecff');
    bubbles(ctx, [[46, 30, 1.8], [54, 38, 1.6], [50, 48, 1.4], [44, 44, 1.2], [56, 24, 1.4]]);
    // Sparkle
    ctx.fillStyle = '#ffe680';
    ctx.beginPath();
    ctx.moveTo(78, 16);
    ctx.lineTo(81, 25);
    ctx.lineTo(90, 28);
    ctx.lineTo(81, 31);
    ctx.lineTo(78, 40);
    ctx.lineTo(75, 31);
    ctx.lineTo(66, 28);
    ctx.lineTo(75, 25);
    ctx.closePath();
    ctx.fill();
  },
  dom_perignon(ctx) {
    // Dark bottle, gold foil neck, shield label + sparkles
    ctx.beginPath();
    ctx.moveTo(43, 6);
    ctx.lineTo(57, 6);
    ctx.lineTo(57, 30);
    ctx.bezierCurveTo(57, 40, 70, 42, 70, 56);
    ctx.lineTo(70, 92);
    ctx.lineTo(30, 92);
    ctx.lineTo(30, 56);
    ctx.bezierCurveTo(30, 42, 43, 40, 43, 30);
    ctx.closePath();
    ctx.fillStyle = lin(ctx, 6, 92, '#2f5a3a', '#0e2416');
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#1a1020';
    ctx.stroke();
    ctx.fillStyle = '#f0c040';
    ctx.fillRect(42, 6, 16, 22);
    ctx.strokeRect(42, 6, 16, 22);
    ctx.beginPath();
    ctx.moveTo(36, 58);
    ctx.lineTo(64, 58);
    ctx.lineTo(64, 74);
    ctx.lineTo(50, 84);
    ctx.lineTo(36, 74);
    ctx.closePath();
    ctx.fillStyle = '#fff4d0';
    ctx.fill();
    ctx.strokeStyle = '#c89a20';
    ctx.lineWidth = 2;
    ctx.stroke();
    blob(ctx, 50, 68, 5, 5, '#f0c040', '#c89a20');
    highlight(ctx, 36, 60, 88);
    for (const [x, y, r] of [[80, 20, 7], [18, 34, 5], [84, 50, 4]] as const) star(ctx, x, y, r, '#ffe680');
  },
  edamame(ctx) {
    blob(ctx, 50, 74, 36, 16, '#f2e6d6');
    const pod = (x: number, y: number, rot: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(-22, 0);
      ctx.bezierCurveTo(-18, -12, 18, -12, 22, 0);
      ctx.bezierCurveTo(18, 9, -18, 9, -22, 0);
      ctx.fillStyle = '#6fcf4f';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#2f5a2a';
      ctx.stroke();
      for (const bx of [-10, 0, 10]) blob(ctx, bx, -1, 5, 4.5, '#92e36b', '#2f5a2a');
      ctx.restore();
    };
    pod(40, 58, -0.3);
    pod(60, 52, 0.4);
    pod(50, 68, 0.05);
  },
  chips(ctx) {
    // Party bag of potato chips
    ctx.beginPath();
    ctx.moveTo(24, 16);
    ctx.lineTo(76, 16);
    ctx.lineTo(72, 50);
    ctx.lineTo(78, 90);
    ctx.lineTo(22, 90);
    ctx.lineTo(28, 50);
    ctx.closePath();
    ctx.fillStyle = lin(ctx, 16, 90, '#ff6a6a', '#d02a4a');
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#3b2a4a';
    ctx.stroke();
    ctx.fillStyle = '#ffe45c';
    ctx.fillRect(24, 16, 52, 7);
    blob(ctx, 50, 60, 17, 13, '#ffe08a', '#a87018');
    blob(ctx, 44, 56, 9, 7, '#ffd060', '#a87018');
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 13px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CHIPS', 50, 38);
  },

  sweets(ctx) {
    const p = () => {
      ctx.beginPath();
      ctx.moveTo(28, 24);
      ctx.lineTo(72, 24);
      ctx.lineTo(60, 76);
      ctx.lineTo(40, 76);
      ctx.closePath();
    };
    ctx.save();
    p();
    ctx.clip();
    const bands = ['#fff4fa', '#ff8fb8', '#fffaf0', '#c19bff', '#ffe3a8', '#ff6f9e'];
    bands.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(0, 26 + i * 9, 100, 9);
    });
    ctx.restore();
    p();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#3b2a4a';
    ctx.stroke();
    ctx.fillStyle = '#f4ecff';
    ctx.fillRect(46, 76, 8, 10);
    blob(ctx, 50, 88, 16, 4, '#f4ecff');
    // Cream swirl + strawberry + wafer
    blob(ctx, 50, 20, 20, 9, '#fffaf6');
    blob(ctx, 50, 12, 12, 7, '#fffaf6');
    ctx.beginPath();
    ctx.moveTo(42, 8);
    ctx.bezierCurveTo(40, -6, 60, -6, 58, 8);
    ctx.lineTo(50, 18);
    ctx.closePath();
    ctx.fillStyle = '#ff3b5c';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#d99a4e';
    ctx.save();
    ctx.translate(66, 10);
    ctx.rotate(0.4);
    ctx.fillRect(-3, -14, 7, 22);
    ctx.strokeRect(-3, -14, 7, 22);
    ctx.restore();
  },
  ramen(ctx) {
    // Bowl with noodles, egg, naruto and nori
    ctx.beginPath();
    ctx.moveTo(12, 50);
    ctx.lineTo(88, 50);
    ctx.bezierCurveTo(86, 76, 70, 88, 50, 88);
    ctx.bezierCurveTo(30, 88, 14, 76, 12, 50);
    ctx.closePath();
    ctx.fillStyle = '#d8342e';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#3b2a4a';
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(22, 62);
    ctx.lineTo(78, 62);
    ctx.stroke();
    blob(ctx, 50, 50, 38, 9, '#f2c47a');
    ctx.strokeStyle = '#e8a040';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(22 + i * 6, 50);
      ctx.bezierCurveTo(32 + i * 6, 44, 40 + i * 6, 56, 52 + i * 6, 49);
      ctx.stroke();
    }
    ctx.fillStyle = '#1e3a24';
    ctx.fillRect(66, 28, 12, 22);
    ctx.strokeStyle = '#3b2a4a';
    ctx.strokeRect(66, 28, 12, 22);
    blob(ctx, 40, 46, 9, 6, '#ffffff');
    blob(ctx, 40, 46, 4, 3, '#ffa020', '#c06010');
    blob(ctx, 58, 46, 6, 4, '#ffffff');
    ctx.strokeStyle = '#ff5e9a';
    ctx.beginPath();
    ctx.arc(58, 46, 2.5, 0, Math.PI * 1.6);
    ctx.stroke();
    // Chopsticks
    ctx.strokeStyle = '#8a5a2a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(30, 12);
    ctx.lineTo(54, 46);
    ctx.moveTo(40, 10);
    ctx.lineTo(60, 44);
    ctx.stroke();
  },
  sushi(ctx) {
    // Two nigiri (salmon + tuna) on a wooden geta
    ctx.fillStyle = '#c8955a';
    ctx.strokeStyle = '#5a3a1a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(8, 66, 84, 14, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(16, 80, 8, 8);
    ctx.fillRect(76, 80, 8, 8);
    const nigiri = (x: number, fish: string, stripe: string) => {
      blob(ctx, x, 58, 17, 9, '#fbf8f2');
      ctx.beginPath();
      ctx.moveTo(x - 20, 54);
      ctx.bezierCurveTo(x - 16, 34, x + 16, 34, x + 20, 54);
      ctx.bezierCurveTo(x + 10, 50, x - 10, 50, x - 20, 54);
      ctx.fillStyle = fish;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#3b2a4a';
      ctx.stroke();
      ctx.strokeStyle = stripe;
      ctx.lineWidth = 2;
      for (const o of [-8, 0, 8]) {
        ctx.beginPath();
        ctx.moveTo(x + o - 3, 42);
        ctx.lineTo(x + o + 3, 50);
        ctx.stroke();
      }
    };
    nigiri(32, '#ff9a6a', '#ffe0c8');
    nigiri(68, '#e0304a', '#ff8a9a');
  },

};

const cache = new Map<string, HTMLCanvasElement>();

export function itemIconCanvas(id: ItemId, size = 96): HTMLCanvasElement {
  const key = `${id}:${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(size / 100, size / 100);
    ctx.lineJoin = 'round';
    DRAW[id](ctx);
  }
  cache.set(key, canvas);
  return canvas;
}

const urlCache = new Map<string, string>();
export function itemIconUrl(id: ItemId, size = 96): string {
  const key = `${id}:${size}`;
  let url = urlCache.get(key);
  if (!url) {
    url = itemIconCanvas(id, size).toDataURL();
    urlCache.set(key, url);
  }
  return url;
}

export function tierPips(tier: Tier): string {
  return tier === 'cheap' ? '¥' : tier === 'mid' ? '¥¥' : '¥¥¥';
}

export function itemTierColor(id: ItemId): string {
  return TIER_COLORS[ITEMS[id].tier];
}

/** Karaoke microphone with music notes. */
export function karaokeIconUrl(size = 96): string {
  const key = `karaoke:${size}`;
  let url = urlCache.get(key);
  if (url) return url;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(size / 100, size / 100);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Handle
    ctx.save();
    ctx.translate(50, 54);
    ctx.rotate(-0.5);
    ctx.fillStyle = lin(ctx, -10, 40, '#6a5a8a', '#2a1a3a');
    ctx.strokeStyle = '#1a1020';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(8, 0);
    ctx.lineTo(5, 42);
    ctx.lineTo(-5, 42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ff5ec8';
    ctx.fillRect(-8, 4, 16, 6);
    // Mesh head
    blob(ctx, 0, -14, 17, 17, '#d8d8e8', '#1a1020');
    ctx.strokeStyle = '#8a8aa0';
    ctx.lineWidth = 1.5;
    for (const o of [-8, 0, 8]) {
      ctx.beginPath();
      ctx.moveTo(o, -29);
      ctx.lineTo(o, 1);
      ctx.moveTo(-15, -14 + o);
      ctx.lineTo(15, -14 + o);
      ctx.stroke();
    }
    ctx.restore();
    // Notes
    ctx.fillStyle = '#ff5ec8';
    ctx.font = '900 26px "Segoe UI Symbol", sans-serif';
    ctx.fillText('♪', 70, 30);
    ctx.fillStyle = '#5ec8ff';
    ctx.fillText('♫', 12, 40);
  }
  url = canvas.toDataURL();
  urlCache.set(key, url);
  return url;
}
