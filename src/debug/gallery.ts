/** `?gallery` dev page: every archetype/staff portrait variant + item icons, for art review. */
import { ARCHETYPE_IDS, ITEM_IDS } from '../sim/catalog';
import { Rng } from '../core/rng';
import { CUSTOMER_PORTRAITS, STAFF_PORTRAITS } from '../sim/portraitManifest';
import { generateStaff, type StaffLevel } from '../sim/staff';
import { itemIconCanvas } from '../render/icons';
import { portraitCanvas } from '../render/portraits';

export function showGallery(root: HTMLElement): void {
  root.innerHTML = '';
  root.style.cssText = 'overflow:auto;height:100%;padding:12px;background:linear-gradient(135deg,#ffe3f3,#e3ecff);display:flex;flex-wrap:wrap;gap:8px;align-content:flex-start';
  const add = (c: HTMLCanvasElement, label: string, w = 128) => {
    const fig = document.createElement('figure');
    fig.style.cssText = 'margin:0;text-align:center;font:11px sans-serif;color:#402040';
    const clone = document.createElement('canvas');
    clone.width = c.width;
    clone.height = c.height;
    clone.getContext('2d')?.drawImage(c, 0, 0);
    clone.style.width = `${w}px`;
    clone.style.background = 'rgba(255,255,255,0.5)';
    clone.style.borderRadius = '10px';
    fig.append(clone, Object.assign(document.createElement('figcaption'), { textContent: label }));
    root.append(fig);
  };
  // Every hand-drawn face, labelled with the archetype / level it is mapped to.
  for (const a of ARCHETYPE_IDS) {
    CUSTOMER_PORTRAITS[a].forEach((file, i) => add(portraitCanvas({ kind: 'customer', archetype: a, seed: i }), `${a} · ${file}`, 112));
  }
  const rng = new Rng(5);
  for (const level of ['rookie', 'balanced', 'veteran'] as StaffLevel[]) {
    STAFF_PORTRAITS[level].forEach((file, i) => {
      const st = generateStaff(rng, `g${level}${i}`, level);
      add(portraitCanvas({ kind: 'staff', level, look: st.look, seed: i, face: i }), `${level} · ${file}`, 112);
    });
  }
  for (const id of ITEM_IDS) add(itemIconCanvas(id, 96), id, 72);
}
