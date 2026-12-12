/** Procedural canvas icons for every drink/snack (used by tray, stock drawer, order bubbles). */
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

const DRAW: Record<ItemId, (ctx: Ctx) => void> = {
  chuhi(ctx) {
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
  gin_tonic(ctx) {
    const p = () => {
      ctx.beginPath();
      ctx.moveTo(20, 22);
      ctx.bezierCurveTo(18, 62, 34, 70, 50, 70);
      ctx.bezierCurveTo(66, 70, 82, 62, 80, 22);
      ctx.closePath();
    };
    glass(ctx, p, lin(ctx, 30, 70, '#d9fbff', '#8fd8ef'), 32);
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
    ctx.fillStyle = '#9be15d';
    ctx.fill();
    ctx.stroke();
    blob(ctx, 38, 46, 3.5, 3.5, '#5a4a9a');
    blob(ctx, 46, 52, 3, 3, '#5a4a9a');
    bubbles(ctx, [[56, 56, 2], [34, 38, 1.6]]);
  },
  umeshu_soda(ctx) {
    const p = () => {
      ctx.beginPath();
      ctx.moveTo(26, 30);
      ctx.lineTo(74, 30);
      ctx.lineTo(70, 90);
      ctx.lineTo(30, 90);
      ctx.closePath();
    };
    glass(ctx, p, lin(ctx, 40, 90, '#ffd0a8', '#e7884f'), 40);
    // Plum
    blob(ctx, 50, 72, 12, 11, '#a6c94a');
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.arc(46, 68, 3, 0, Math.PI * 2);
    ctx.fill();
    // Ume blossom on rim
    ctx.save();
    ctx.translate(72, 26);
    for (let i = 0; i < 5; i++) {
      ctx.rotate((Math.PI * 2) / 5);
      blob(ctx, 0, -7, 5, 6, '#ffb3cf');
    }
    blob(ctx, 0, 0, 3, 3, '#ffe066');
    ctx.restore();
    bubbles(ctx, [[38, 50, 2], [60, 58, 1.8], [44, 84, 1.6]]);
    highlight(ctx, 33, 44, 84);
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
  karaage(ctx) {
    blob(ctx, 50, 78, 38, 12, '#fdf6ec');
    const piece = (x: number, y: number, r: number) => {
      ctx.beginPath();
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const rr = r * (0.85 + ((i * 37) % 7) / 30);
        const px = x + Math.cos(a) * rr;
        const py = y + Math.sin(a) * rr * 0.85;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = '#d9862b';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#5a2f10';
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,220,140,0.7)';
      ctx.beginPath();
      ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.25, 0, Math.PI * 2);
      ctx.fill();
    };
    piece(36, 62, 14);
    piece(60, 64, 15);
    piece(48, 46, 13);
    // Lemon wedge
    ctx.beginPath();
    ctx.moveTo(74, 46);
    ctx.arc(74, 46, 11, Math.PI * 0.6, Math.PI * 1.6);
    ctx.closePath();
    ctx.fillStyle = '#ffe45c';
    ctx.fill();
    ctx.strokeStyle = '#3b2a4a';
    ctx.lineWidth = 2;
    ctx.stroke();
  },
  gyoza(ctx) {
    blob(ctx, 50, 70, 42, 18, '#ffffff');
    ctx.strokeStyle = '#5b8cff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(50, 70, 36, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
    const dumpling = (x: number, y: number) => {
      ctx.beginPath();
      ctx.moveTo(x - 15, y + 6);
      ctx.bezierCurveTo(x - 14, y - 16, x + 14, y - 16, x + 15, y + 6);
      ctx.closePath();
      ctx.fillStyle = lin(ctx, y - 14, y + 6, '#fff3df', '#e2a25a');
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#5a3410';
      ctx.stroke();
      ctx.lineWidth = 1.5;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(x + i * 5, y - 10 + Math.abs(i));
        ctx.lineTo(x + i * 5 + 2, y - 4);
        ctx.stroke();
      }
    };
    dumpling(32, 66);
    dumpling(50, 62);
    dumpling(68, 66);
  },
  cheese_plate(ctx) {
    blob(ctx, 50, 74, 40, 14, '#a87b52', '#4a2c14');
    ctx.beginPath();
    ctx.moveTo(22, 70);
    ctx.lineTo(56, 44);
    ctx.lineTo(60, 70);
    ctx.closePath();
    ctx.fillStyle = '#ffd95a';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#7a5410';
    ctx.stroke();
    for (const [x, y, r] of [[44, 62, 3], [52, 56, 2.5], [38, 66, 2]] as const) blob(ctx, x, y, r, r, '#f0b93a', '#b08020');
    // Grapes
    for (const [x, y] of [[70, 50], [78, 50], [74, 58], [66, 58], [82, 58], [74, 66]] as const) blob(ctx, x, y, 5, 5, '#a35bd6', '#4a1f6a');
    blob(ctx, 30, 52, 7, 7, '#fff0c8', '#7a5410');
  },
  parfait(ctx) {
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
