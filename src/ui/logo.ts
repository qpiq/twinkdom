/**
 * Title logotype: chunky arcade-style lettering drawn as SVG.
 * Each letter sits on a bow-shaped baseline (bigger at the ends), filled with a sunset gradient
 * and wrapped in a white inner outline plus a thick purple outer outline and drop shadow.
 * A smaller rainbow kicker line with two stars sits above.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';
export const LOGO_FONT = "'Lilita One', 'Arial Black', 'Arial Rounded MT Bold', sans-serif";

const PURPLE = '#4a1778';
const RAINBOW = ['#ff3b6b', '#ff8a2a', '#ffd23a', '#3fd06a', '#3a9bff', '#9a5cff'];

let measureCtx: CanvasRenderingContext2D | null = null;
function advance(ch: string, size: number): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return size * 0.6;
  measureCtx.font = `400 ${size}px ${LOGO_FONT}`;
  return measureCtx.measureText(ch).width;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, ...kids: Node[]): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}

interface Glyph {
  ch: string;
  x: number;
  y: number;
  size: number;
}

/** Lay letters along a bow: ends bigger and slightly lower, centre smaller, overlapping a little. */
function layoutBow(word: string, base: number, bow: number, overlap: number): { glyphs: Glyph[]; width: number } {
  const n = word.length;
  const glyphs: Glyph[] = [];
  let x = 0;
  [...word].forEach((ch, i) => {
    const t = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const size = base * (1 + bow * t * t);
    // Spaces get a generous gap; letters a little air so the outlines don't fuse into one blob.
    const w = ch === ' ' ? size * 0.45 : advance(ch, size);
    glyphs.push({ ch, x: x + w / 2, y: base * 0.1 * t * t, size });
    x += w - size * overlap;
  });
  return { glyphs, width: x + base * overlap };
}

/** Same glyphs drawn several times: shadow, purple outline, white outline, gradient fill. */
function layered(glyphs: Glyph[], fill: string | ((i: number) => string), outer: number, inner: number, shadow: number): SVGGElement {
  const text = (g: Glyph, attrs: Record<string, string | number>) =>
    el('text', { x: g.x.toFixed(1), y: g.y.toFixed(1), 'font-size': g.size.toFixed(1), 'text-anchor': 'middle', ...attrs }, document.createTextNode(g.ch));
  const round = { 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
  return el(
    'g',
    { 'font-family': LOGO_FONT, 'font-weight': 400 },
    el('g', { transform: `translate(0 ${shadow})`, fill: PURPLE, stroke: PURPLE, 'stroke-width': outer, ...round }, ...glyphs.map((g) => text(g, {}))),
    el('g', { fill: PURPLE, stroke: PURPLE, 'stroke-width': outer, ...round }, ...glyphs.map((g) => text(g, {}))),
    el('g', { fill: '#fff', stroke: '#fff', 'stroke-width': inner, ...round }, ...glyphs.map((g) => text(g, {}))),
    el('g', {}, ...glyphs.map((g, i) => text(g, { fill: typeof fill === 'string' ? fill : fill(i) }))),
  );
}

function starPath(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.46;
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(1)},${(cy + Math.sin(a) * rr).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

function star(cx: number, cy: number, r: number, cls: string): SVGGElement {
  const d = starPath(cx, cy, r);
  return el(
    'g',
    { class: cls, style: `transform-origin:${cx}px ${cy}px` },
    el('path', { d, fill: PURPLE, stroke: PURPLE, 'stroke-width': r * 0.5, 'stroke-linejoin': 'round' }),
    el('path', { d, fill: '#ffe23a', stroke: '#fff', 'stroke-width': r * 0.16, 'stroke-linejoin': 'round' }),
    el('circle', { cx: cx - r * 0.18, cy: cy - r * 0.2, r: r * 0.16, fill: '#fff' }),
  );
}

/** Build the logo SVG. Call again after the web font loads to re-measure letter widths. */
export function buildLogo(word = 'TWINKDOM', kicker = 'TOKYO NI-CHŌME'): SVGSVGElement {
  const big = layoutBow(word, 112, 0.42, -0.035);
  const small = layoutBow(kicker, 40, 0, -0.06);
  const pad = 30;
  const W = Math.max(big.width, small.width + 160) + pad * 2;
  const bigBase = 222;
  const smallBase = 66;
  const offBig = (W - big.width) / 2;
  const offSmall = (W - small.width) / 2;
  for (const g of big.glyphs) {
    g.x += offBig;
    g.y += bigBase;
  }
  for (const g of small.glyphs) {
    g.x += offSmall;
    g.y += smallBase;
  }
  const H = bigBase + 74;
  const defs = el(
    'defs',
    {},
    el(
      'linearGradient',
      { id: 'logo-sunset', x1: 0, y1: bigBase - 150, x2: 0, y2: bigBase + 8, gradientUnits: 'userSpaceOnUse' },
      el('stop', { offset: '0', 'stop-color': '#fff7a0' }),
      el('stop', { offset: '0.3', 'stop-color': '#ffd21f' }),
      el('stop', { offset: '0.62', 'stop-color': '#ff8a1f' }),
      el('stop', { offset: '1', 'stop-color': '#ff2e7a' }),
    ),
  );
  // Glossy highlight band across the top of the big letters.
  const shine = el('g', { 'font-family': LOGO_FONT, fill: 'rgba(255,255,255,0.55)', 'clip-path': 'url(#logo-shine-clip)' });
  for (const g of big.glyphs) {
    shine.append(el('text', { x: g.x.toFixed(1), y: g.y.toFixed(1), 'font-size': g.size.toFixed(1), 'text-anchor': 'middle' }, document.createTextNode(g.ch)));
  }
  defs.append(el('clipPath', { id: 'logo-shine-clip' }, el('rect', { x: 0, y: 0, width: W, height: bigBase - 82 })));

  const kickerEnds = [small.glyphs[0].x - 40 - small.glyphs[0].size * 0.4, small.glyphs[small.glyphs.length - 1].x + 40 + small.glyphs[0].size * 0.4];
  return el(
    'svg',
    { class: 'logo-svg', viewBox: `0 0 ${W.toFixed(0)} ${H}`, role: 'img', 'aria-label': 'Twinkdom' },
    defs,
    layered(small.glyphs, (i) => RAINBOW[i % RAINBOW.length], 14, 7, 4),
    star(kickerEnds[0], smallBase - 14, 26, 'logo-star a'),
    star(kickerEnds[1], smallBase - 14, 26, 'logo-star b'),
    layered(big.glyphs, 'url(#logo-sunset)', 32, 15, 9),
    shine,
  );
}
