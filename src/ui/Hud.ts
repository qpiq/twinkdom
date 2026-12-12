/**
 * Cheerful rainbow HTML HUD over the Three.js stage.
 * Morning: savings + Day X/7 rent countdown + projected rent, lot card with custom naming,
 * bottom drawer (Stock / Staff). Night: timer, combo + Fever meter, bar switcher tabs with
 * `!` alerts and patience rings, projected order bubbles over each customer, drink/snack tray.
 * Modals: title, night report, rent check, victory, game over. Milestone toasts.
 * The HUD only calls GameSim actions; rules stay in sim/.
 */
import type { AudioEngine } from '../audio/AudioEngine';
import { hashId } from '../render/BarScene';
import { itemIconUrl, tierPips, TIER_COLORS } from '../render/icons';
import { portraitUrl } from '../render/portraits';
import type { Stage } from '../render/Stage';
import { BALANCE } from '../sim/balance';
import { ARCHETYPES, DRINK_IDS, ITEMS, SNACK_IDS, type ItemId } from '../sim/catalog';
import { BAR_TIERS, DISTRICT_SLOTS, canStock, getSlot } from '../sim/district';
import type { GameSim } from '../sim/game';
import { STAFF_LEVELS, hireFee, type StaffMember } from '../sim/staff';
import type { ActionResult, BarState, Customer, NightReport, RentReport } from '../sim/state';
import { h, img, yen } from './dom';

const DRINK_KEYS = ['1', '2', '3', '4', '5', '6'];
const SNACK_KEYS = ['q', 'w', 'e', 'r', 't'];

type DrawerTab = 'stock' | 'staff';

interface Bubble {
  el: HTMLElement;
  ring: HTMLElement;
}

export class Hud {
  private readonly root: HTMLElement;
  // Top bar
  private readonly top: HTMLElement;
  private readonly dayEl: HTMLElement;
  private readonly cashEl: HTMLElement;
  private readonly rentEl: HTMLElement;
  private readonly rentRing: HTMLElement;
  private readonly rentAmt: HTMLElement;
  private readonly wagesEl: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  // Morning
  private readonly morning: HTMLElement;
  private readonly barList: HTMLElement;
  private readonly lotCard: HTMLElement;
  private readonly drawer: HTMLElement;
  private readonly drawerBody: HTMLElement;
  private readonly lotLabel: HTMLElement;
  private drawerTab: DrawerTab | null = null;
  private selectedSlot: string | null = null;
  // Night
  private readonly night: HTMLElement;
  private readonly timerFill: HTMLElement;
  private readonly timerText: HTMLElement;
  private readonly comboEl: HTMLElement;
  private readonly feverMeter: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly bubbleLayer: HTMLElement;
  private readonly tray: HTMLElement;
  private readonly trayStatus: HTMLElement;
  private readonly bubbles = new Map<string, Bubble>();
  private selectedCustomer: string | null = null;
  private pendingDrink: ItemId | null = null;
  private pendingSnack: ItemId | null | undefined = undefined;
  private trayKey = '';
  private tabsKey = '';
  private readonly tabEls = new Map<string, { el: HTMLElement; ring: HTMLElement; bang: HTMLElement }>();
  // Overlays
  private readonly modalLayer: HTMLElement;
  private readonly toastLayer: HTMLElement;
  private readonly modalQueue: (() => HTMLElement)[] = [];
  private modalOpen = false;
  private lastCash = 0;
  private morningDirty = true;

  constructor(
    parent: HTMLElement,
    private readonly sim: GameSim,
    private readonly stage: Stage,
    private readonly audio: AudioEngine,
  ) {
    this.root = h('div', { id: 'hud' });
    parent.append(this.root);

    // ---------------------------------------------------------------- top bar
    this.dayEl = h('div', { class: 'chip day-chip' });
    this.cashEl = h('strong', { class: 'cash-value' });
    this.rentRing = h('div', { class: 'rent-ring' });
    this.rentEl = h('strong');
    this.rentAmt = h('small');
    this.wagesEl = h('small', { class: 'wages' });
    this.muteBtn = h('button', { class: 'icon-btn', type: 'button', title: 'Mute / unmute (M)', onclick: () => this.toggleMute() });
    const vol = h('input', { type: 'range', min: '0', max: '1', step: '0.05', class: 'volume', title: 'Volume' });
    vol.value = String(audio.volume);
    vol.addEventListener('input', () => audio.setVolume(Number(vol.value)));
    this.top = h(
      'header',
      { class: 'topbar' },
      h('div', { class: 'logo' }, h('span', null, 'Twink'), h('span', { class: 'logo-dom' }, 'dom')),
      this.dayEl,
      h('div', { class: 'chip cash-chip' }, h('small', null, 'Savings'), this.cashEl),
      h('div', { class: 'chip rent-chip' }, this.rentRing, h('div', null, this.rentEl, this.rentAmt)),
      this.wagesEl,
      h('div', { class: 'audio' }, this.muteBtn, vol),
    );
    this.root.append(this.top);

    // ---------------------------------------------------------------- morning
    this.barList = h('div', { class: 'bar-list' });
    this.lotCard = h('aside', { class: 'panel lot-card' });
    this.drawerBody = h('div', { class: 'drawer-body' });
    this.drawer = h('section', { class: 'drawer' });
    this.lotLabel = h('div', { class: 'lot-label' });
    const openBtn = h('button', { class: 'cta open-night', type: 'button', onclick: () => this.startNight() }, h('span', null, '🌙'), ' Open the bars!');
    this.morning = h(
      'div',
      { class: 'layer morning' },
      h('aside', { class: 'panel my-bars' }, h('h3', null, 'My bars'), this.barList, h('p', { class: 'hint' }, 'Tip: tap a lot on the map. Drag to pan, wheel to zoom.')),
      this.lotCard,
      this.drawer,
      this.lotLabel,
      openBtn,
    );
    this.root.append(this.morning);

    // ---------------------------------------------------------------- night
    this.timerFill = h('div', { class: 'timer-fill' });
    this.timerText = h('span', { class: 'timer-text' });
    this.comboEl = h('div', { class: 'combo' });
    this.feverMeter = h('div', { class: 'fever-meter' });
    for (let i = 0; i < BALANCE.feverStreakThreshold; i++) this.feverMeter.append(h('i'));
    this.tabs = h('nav', { class: 'bar-tabs' });
    this.bubbleLayer = h('div', { class: 'bubble-layer' });
    this.trayStatus = h('div', { class: 'tray-status' });
    this.tray = h('div', { class: 'tray' });
    this.night = h(
      'div',
      { class: 'layer night' },
      h('div', { class: 'night-top' }, h('div', { class: 'timer' }, this.timerFill, this.timerText), h('div', { class: 'combo-wrap' }, this.comboEl, this.feverMeter)),
      this.tabs,
      this.bubbleLayer,
      h('div', { class: 'tray-wrap' }, this.trayStatus, this.tray),
      h('button', { class: 'ghost close-early', type: 'button', onclick: () => this.sim.endNight() }, 'Close up early'),
    );
    this.root.append(this.night);

    this.modalLayer = h('div', { class: 'modal-layer' });
    this.toastLayer = h('div', { class: 'toast-layer' });
    this.root.append(this.modalLayer, this.toastLayer, h('div', { class: 'fever-frame' }));

    this.bindSim();
    this.bindKeys();
    stage.onLotClick = (slot) => this.selectLot(slot);
    stage.onCustomerClick = (id) => this.selectCustomer(id);
    this.updateMute();
    this.onPhase();
  }

  // ================================================================ wiring

  private bindSim(): void {
    const bus = this.sim.bus;
    bus.on('phaseChanged', (e) => {
      this.onPhase();
      if (e.from === 'NIGHT' && this.sim.state.lastNightReport) {
        const report = this.sim.state.lastNightReport;
        this.queueModal(() => this.nightReportModal(report));
      }
      if (e.to === 'RENT_CHECK' || e.to === 'VICTORY' || e.to === 'GAME_OVER') {
        const rent = this.sim.state.lastRentReport;
        if (rent) this.queueModal(() => this.rentModal(rent));
      }
      if (e.to === 'VICTORY') this.queueModal(() => this.endModal(true));
      if (e.to === 'GAME_OVER') this.queueModal(() => this.endModal(false));
    });
    bus.on('milestone', (m) => this.toast(m.title, m.text, 'milestone'));
    for (const ev of ['barPurchased', 'barRenamed', 'restocked', 'staffHired', 'staffFired', 'staffAssigned'] as const) {
      bus.on(ev, () => {
        this.morningDirty = true;
      });
    }
    bus.on('customerServed', (e) => {
      if (e.by === 'player') this.flashCombo();
    });
    bus.on('comboBroken', () => this.comboEl.classList.add('broken'));
    bus.on('feverStarted', () => this.toast('🌈 RAINBOW FEVER!', 'Double tips for 10 seconds — keep serving!', 'fever'));
  }

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'm' || e.key === 'M') {
        this.toggleMute();
        return;
      }
      if (this.sim.state.phase !== 'NIGHT' || this.modalOpen) return;
      const bar = this.activeBar();
      if (!bar) return;
      const key = e.key.toLowerCase();
      const drinks = DRINK_IDS.filter((id) => canStock(bar.tier, id));
      const snacks = SNACK_IDS.filter((id) => canStock(bar.tier, id));
      const di = DRINK_KEYS.indexOf(key);
      const si = SNACK_KEYS.indexOf(key);
      if (di >= 0 && drinks[di]) this.pickDrink(drinks[di]);
      else if (si >= 0 && snacks[si]) this.pickSnack(snacks[si]);
      else if (key === ' ' || key === 'x') {
        e.preventDefault();
        this.pickSnack(null);
      } else if (key === 'tab') {
        e.preventDefault();
        this.cycleCustomer(e.shiftKey ? -1 : 1);
      } else if (key === 'arrowleft' || key === 'arrowright') {
        const order = this.sim.state.barOrder;
        const i = order.indexOf(bar.id);
        const next = order[(i + (key === 'arrowright' ? 1 : order.length - 1)) % order.length];
        this.switchBar(next);
      }
    });
  }

  private toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.muted);
    this.updateMute();
  }

  private updateMute(): void {
    this.muteBtn.textContent = this.audio.muted ? '🔇' : '🔊';
  }

  private activeBar(): BarState | undefined {
    const id = this.sim.state.activeBarId;
    return id ? this.sim.state.bars[id] : undefined;
  }

  private result(r: ActionResult<unknown>): boolean {
    if (!r.ok) {
      this.toast('Hmm…', r.error, 'error');
      this.audio.buzzer();
    }
    return r.ok;
  }

  // ================================================================ phase

  private onPhase(): void {
    const p = this.sim.state.phase;
    this.root.dataset.phase = p;
    this.top.hidden = p === 'TITLE';
    this.morning.hidden = p !== 'MORNING';
    this.night.hidden = p !== 'NIGHT';
    document.body.classList.remove('fever');
    if (p === 'TITLE') {
      this.modalQueue.length = 0;
      this.closeModal();
      this.queueModal(() => this.titleModal());
    }
    if (p === 'MORNING') {
      this.morningDirty = true;
      if (!this.selectedSlot || !this.sim.state.bars[this.selectedSlot]) this.selectLot(this.sim.state.activeBarId);
    }
    if (p === 'NIGHT') {
      this.selectedCustomer = null;
      this.pendingDrink = null;
      this.pendingSnack = undefined;
      this.trayKey = '';
      this.tabsKey = '';
      this.closeDrawer();
      // Morning chatter (restock / hire confirmations) shouldn't linger over the night stage.
      for (const t of this.toastLayer.querySelectorAll('.toast.info, .toast.error')) t.remove();
    }
  }

  private startNight(): void {
    const st = this.sim.state;
    const empty = st.barOrder.filter((id) => !Object.values(st.bars[id].inventory).some((q) => (q ?? 0) > 0));
    if (empty.length) this.toast('Heads up', `${empty.map((id) => st.bars[id].name).join(', ')} has no stock — every order there will fail.`, 'error');
    else {
      const gaps = st.barOrder
        .map((id) => ({ id, out: this.soldOut(id) }))
        .filter((g) => g.out.length);
      if (gaps.length) this.toast('Running on empty', gaps.map((g) => `${st.bars[g.id].name}: no ${g.out.map((i) => ITEMS[i].name).join(', ')}`).join(' · '), 'error');
    }
    this.audio.click();
    this.result(this.sim.startNight());
  }

  /** Menu items this bar can sell but has none of. */
  private soldOut(barId: string): ItemId[] {
    const bar = this.sim.state.bars[barId];
    if (!bar) return [];
    return [...DRINK_IDS, ...SNACK_IDS].filter((i) => canStock(bar.tier, i) && (bar.inventory[i] ?? 0) === 0);
  }

  // ================================================================ morning

  private selectLot(slotId: string | null): void {
    this.selectedSlot = slotId;
    this.stage.selectedLot = slotId;
    if (slotId && this.sim.state.bars[slotId]) this.sim.setActiveBar(slotId);
    else if (this.drawerTab) this.closeDrawer();
    this.morningDirty = true;
    if (slotId) this.audio.click();
  }

  private renderMorning(): void {
    const st = this.sim.state;
    // Bar list
    this.barList.replaceChildren(
      ...st.barOrder.map((id) => {
        const bar = st.bars[id];
        const stock = Object.values(bar.inventory).reduce((a, b) => (a ?? 0) + (b ?? 0), 0) ?? 0;
        return h(
          'button',
          { class: `bar-chip ${this.selectedSlot === id ? 'active' : ''}`, type: 'button', dataset: { bar: id }, onclick: () => this.selectLot(id) },
          h('b', null, bar.name),
          h('small', null, `${BAR_TIERS[bar.tier].name} · ${bar.staffIds.length}/${BAR_TIERS[bar.tier].staffSlots} staff · ${stock} stock`),
          stock === 0 ? h('i', { class: 'warn-dot', title: 'No stock' }, '!') : this.soldOut(id).length ? h('i', { class: 'warn-dot low', title: 'Some items sold out' }, '!') : null,
        );
      }),
      h('div', { class: 'district-count' }, `District: ${st.barOrder.length}/${DISTRICT_SLOTS.length} lots`),
    );

    // Lot card
    const slot = this.selectedSlot ? getSlot(this.selectedSlot) : undefined;
    this.lotCard.hidden = !slot;
    if (slot) {
      const tier = BAR_TIERS[slot.tier];
      const bar = st.bars[slot.id];
      const facts = h(
        'ul',
        { class: 'facts' },
        h('li', null, '💺 ', h('b', null, String(tier.seats)), ' seats'),
        h('li', null, '👥 ', h('b', null, String(tier.staffSlots)), ' staff slots'),
        h('li', null, '🏮 Rent ', h('b', null, yen(tier.weeklyRent)), '/wk'),
        h('li', null, '🍸 Sells ', ...tier.itemTiers.map((t) => h('span', { class: 'tier-tag', style: `--c:${TIER_COLORS[t]}` }, t))),
      );
      const nameInput = h('input', { class: 'name-input', maxLength: BALANCE.maxBarNameLength, placeholder: slot.defaultName, value: bar ? bar.name : '' });
      if (bar) {
        const commit = () => {
          if (nameInput.value.trim() && nameInput.value !== bar.name) {
            this.result(this.sim.renameBar(bar.id, nameInput.value));
            this.audio.click();
          }
        };
        nameInput.addEventListener('keydown', (e) => e.key === 'Enter' && nameInput.blur());
        nameInput.addEventListener('blur', commit);
        this.lotCard.replaceChildren(
          h('div', { class: 'card-kicker' }, `${tier.name} · ${slot.address}`),
          h('label', { class: 'field' }, h('span', null, 'Bar name ✏️'), nameInput),
          facts,
          h('div', { class: 'row' },
            h('button', { class: 'btn', type: 'button', onclick: () => this.openDrawer('stock') }, '📦 Stock'),
            h('button', { class: 'btn', type: 'button', onclick: () => this.openDrawer('staff') }, '👥 Staff'),
          ),
        );
      } else {
        const can = st.cash >= tier.purchasePrice;
        this.lotCard.replaceChildren(
          h('div', { class: 'card-kicker' }, `For lease · ${slot.address}`),
          h('h2', null, tier.name),
          facts,
          h('label', { class: 'field' }, h('span', null, 'Name your new bar'), nameInput),
          h(
            'button',
            {
              class: 'cta buy',
              type: 'button',
              disabled: !can,
              onclick: () => {
                if (this.result(this.sim.buyBar(slot.id, nameInput.value || slot.defaultName))) {
                  this.audio.purchase();
                  this.selectLot(slot.id);
                }
              },
            },
            `Open here · ${yen(tier.purchasePrice)}`,
          ),
          h('p', { class: 'hint warn', hidden: can }, `You need ${yen(tier.purchasePrice - st.cash)} more.`),
        );
      }
    }
    if (this.drawerTab) this.renderDrawer();
  }

  private openDrawer(tab: DrawerTab): void {
    this.drawerTab = tab;
    this.drawer.classList.add('open');
    this.morning.classList.add('drawer-open');
    this.audio.click();
    this.renderDrawer();
  }

  private closeDrawer(): void {
    this.drawerTab = null;
    this.drawer.classList.remove('open');
    this.morning.classList.remove('drawer-open');
  }

  private renderDrawer(): void {
    const bar = this.selectedSlot ? this.sim.state.bars[this.selectedSlot] : undefined;
    if (!bar || !this.drawerTab) {
      this.closeDrawer();
      return;
    }
    const tabBtn = (t: DrawerTab, label: string) =>
      h('button', { class: `tab ${this.drawerTab === t ? 'active' : ''}`, type: 'button', onclick: () => this.openDrawer(t) }, label);
    const head = h(
      'div',
      { class: 'drawer-head' },
      h('b', null, bar.name),
      tabBtn('stock', '📦 Stock'),
      tabBtn('staff', '👥 Staff'),
      h('button', { class: 'icon-btn', type: 'button', title: 'Close', onclick: () => this.closeDrawer() }, '✕'),
    );
    this.drawerBody.replaceChildren(this.drawerTab === 'stock' ? this.stockView(bar) : this.staffView(bar));
    this.drawer.replaceChildren(head, this.drawerBody);
  }

  private stockView(bar: BarState): HTMLElement {
    const buy = (id: ItemId, qty: number) => {
      if (this.result(this.sim.restock(bar.id, id, qty))) this.audio.restock();
    };
    const card = (id: ItemId) => {
      const item = ITEMS[id];
      const ok = canStock(bar.tier, id);
      const qty = bar.inventory[id] ?? 0;
      return h(
        'div',
        { class: `item-card ${ok ? '' : 'locked'}`, style: `--c:${TIER_COLORS[item.tier]}` },
        img(itemIconUrl(id), 'item-icon'),
        h('div', { class: 'item-name' }, item.name, h('small', null, `${item.jpName} · ${tierPips(item.tier)}`)),
        h('div', { class: 'item-econ' }, `sell ${yen(item.price)}`, h('small', null, `cost ${yen(item.unitCost)}${item.perishable ? ' · spoils' : ''}`)),
        h('div', { class: `stock-count ${qty === 0 ? 'zero' : ''}` }, String(qty)),
        ok
          ? h('div', { class: 'qty-btns' }, ...[1, 5, 10].map((n) => h('button', { type: 'button', onclick: () => buy(id, n), title: `Buy ${n} for ${yen(item.unitCost * n)}` }, `+${n}`)))
          : h('div', { class: 'lock-note' }, '🔒 Corner Lounge+'),
      );
    };
    const fillTo = (target: number) => {
      let spent = 0;
      for (const id of [...DRINK_IDS, ...SNACK_IDS]) {
        if (!canStock(bar.tier, id)) continue;
        const need = target - (bar.inventory[id] ?? 0);
        if (need > 0) {
          const r = this.sim.restock(bar.id, id, need);
          if (r.ok) spent += r.value.cost;
        }
      }
      if (spent > 0) {
        this.audio.restock();
        this.toast('Restocked', `Topped up to ${target} each for ${yen(spent)}.`, 'info');
      } else this.toast('Already stocked', `Everything is at ${target}+ (or you are out of cash).`, 'info');
    };
    return h(
      'div',
      { class: 'stock-view' },
      h('div', { class: 'row quick' }, h('span', null, 'Quick fill:'), ...[10, 20, 30].map((n) => h('button', { class: 'btn small', type: 'button', onclick: () => fillTo(n) }, `to ${n} each`))),
      h('h4', null, '🍹 Drinks ', h('small', null, '(never spoil)')),
      h('div', { class: 'item-grid' }, ...DRINK_IDS.map(card)),
      h('h4', null, '🍢 Snacks ', h('small', null, `(${Math.round(BALANCE.snackSpoilageRate * 100)}% of leftovers spoil overnight)`)),
      h('div', { class: 'item-grid' }, ...SNACK_IDS.map(card)),
    );
  }

  private staffPortrait(s: StaffMember, cls = 'staff-portrait'): HTMLImageElement {
    return img(portraitUrl({ kind: 'staff', level: s.level, look: s.look, seed: hashId(s.id) }), cls, s.name);
  }

  private statBar(label: string, value: number, color: string): HTMLElement {
    return h('div', { class: 'stat' }, h('span', null, label), h('i', { style: `--v:${Math.round(value * 100)}%;--c:${color}` }), h('b', null, `${Math.round(value * 100)}%`));
  }

  private staffCard(s: StaffMember, actions: HTMLElement[]): HTMLElement {
    const lv = STAFF_LEVELS[s.level];
    return h(
      'div',
      { class: `staff-card lv-${s.level}` },
      this.staffPortrait(s),
      h('div', { class: 'staff-info' },
        h('div', { class: 'staff-name' }, s.name, h('span', { class: 'lv-badge' }, lv.title)),
        this.statBar('Charm', s.charm, '#ff6ec7'),
        this.statBar('Accuracy', s.accuracy, '#5fd3ff'),
        h('small', null, `${yen(s.nightlyWage)}/night · serves every ${s.serveIntervalSec}s${s.vipAppeal > 0 ? ' · attracts VIPs' : ''}`),
        h('div', { class: 'row' }, ...actions),
      ),
    );
  }

  private staffView(bar: BarState): HTMLElement {
    const st = this.sim.state;
    const slots = BAR_TIERS[bar.tier].staffSlots;
    const here = bar.staffIds.map((id) => st.roster[id]).filter((s): s is StaffMember => Boolean(s));
    const roster = Object.values(st.roster).filter((s) => s.assignedBarId !== bar.id);
    const act = (r: ActionResult<unknown>) => {
      if (this.result(r)) this.audio.click();
    };
    const working = h(
      'div',
      { class: 'staff-col' },
      h('h4', null, `Working at ${bar.name} tonight (${here.length}/${slots})`),
      ...here.map((s) => this.staffCard(s, [h('button', { class: 'btn small', type: 'button', onclick: () => act(this.sim.unassignStaff(s.id)) }, 'Send home')])),
      ...Array.from({ length: slots - here.length }, () => h('div', { class: 'empty-slot' }, 'Empty slot — you serve solo here')),
    );
    const rosterCol = h(
      'div',
      { class: 'staff-col' },
      h('h4', null, 'Your roster'),
      roster.length ? null : h('p', { class: 'hint' }, 'Nobody else hired yet.'),
      ...roster.map((s) => {
        const where = s.assignedBarId ? st.bars[s.assignedBarId]?.name : null;
        return this.staffCard(s, [
          h('button', { class: 'btn small', type: 'button', disabled: here.length >= slots, onclick: () => act(this.sim.assignStaff(bar.id, s.id)) }, where ? `Move here (from ${where})` : 'Assign here'),
          h('button', { class: 'btn small ghost', type: 'button', onclick: () => act(this.sim.fireStaff(s.id)) }, 'Let go'),
        ]);
      }),
    );
    const hireCol = h(
      'div',
      { class: 'staff-col' },
      h('h4', null, 'Hiring pool ', h('small', null, '(new faces each week)')),
      ...st.candidates.map((c) =>
        this.staffCard(c, [
          h(
            'button',
            {
              class: 'btn small primary',
              type: 'button',
              disabled: st.cash < hireFee(c),
              onclick: () => {
                const r = this.sim.hireStaff(c.id);
                if (this.result(r) && r.ok) {
                  this.audio.register(hireFee(c));
                  if (here.length < slots) this.sim.assignStaff(bar.id, r.value.staffId);
                }
              },
            },
            `Hire · ${yen(hireFee(c))}`,
          ),
        ]),
      ),
    );
    return h('div', { class: 'staff-view' }, working, rosterCol, hireCol);
  }

  private updateLotLabel(): void {
    const id = this.stage.district.hovered;
    if (!id || this.sim.state.phase !== 'MORNING') {
      this.lotLabel.hidden = true;
      return;
    }
    const p = this.stage.projectLot(id);
    const slot = getSlot(id);
    if (!p || !slot) return;
    const bar = this.sim.state.bars[id];
    this.lotLabel.hidden = false;
    this.lotLabel.textContent = bar ? `${bar.name} ★` : `${BAR_TIERS[slot.tier].name} · ${yen(BAR_TIERS[slot.tier].purchasePrice)}`;
    this.lotLabel.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -100%)`;
  }

  // ================================================================ night

  private switchBar(barId: string): void {
    if (barId === this.sim.state.activeBarId) return;
    this.sim.setActiveBar(barId);
    this.selectedCustomer = null;
    this.pendingDrink = null;
    this.pendingSnack = undefined;
    this.trayKey = '';
    this.audio.click();
  }

  private customersHere(): Customer[] {
    const st = this.sim.state;
    return (st.night?.customers ?? []).filter((c) => c.barId === st.activeBarId);
  }

  private selectCustomer(id: string): void {
    this.selectedCustomer = id;
    this.audio.click();
  }

  private cycleCustomer(dir: number): void {
    const list = this.customersHere();
    if (!list.length) return;
    const i = list.findIndex((c) => c.id === this.selectedCustomer);
    this.selectedCustomer = list[(i + dir + list.length) % list.length].id;
  }

  private ensureSelection(): Customer | undefined {
    const list = this.customersHere();
    let c = list.find((x) => x.id === this.selectedCustomer);
    if (!c && list.length) {
      // Auto-target the most impatient guest so the player can just tap drink + snack.
      c = list.reduce((a, b) => (b.patience < a.patience ? b : a));
      this.selectedCustomer = c.id;
      this.pendingDrink = null;
      this.pendingSnack = undefined;
    }
    if (!c) this.selectedCustomer = null;
    return c;
  }

  private pickDrink(id: ItemId): void {
    this.audio.iceShake();
    this.pendingDrink = this.pendingDrink === id ? null : id;
    this.trySubmit();
  }

  private pickSnack(id: ItemId | null): void {
    this.audio.click();
    this.pendingSnack = this.pendingSnack === id ? undefined : id;
    this.trySubmit();
  }

  private trySubmit(): void {
    this.trayKey = '';
    const c = this.ensureSelection();
    if (!c || !this.pendingDrink || this.pendingSnack === undefined) return;
    const r = this.sim.serveCustomer(c.barId, c.id, this.pendingDrink, this.pendingSnack);
    this.pendingDrink = null;
    this.pendingSnack = undefined;
    this.selectedCustomer = null;
    if (!r.ok) {
      this.result(r);
      return;
    }
    if (r.value.outcome === 'served') {
      this.audio.clink();
      this.audio.register(r.value.revenue + r.value.tip);
      if (r.value.combo >= 2) this.audio.sparkle(r.value.combo);
    } else this.audio.buzzer();
  }

  private flashCombo(): void {
    this.comboEl.classList.remove('pop', 'broken');
    void this.comboEl.offsetWidth;
    this.comboEl.classList.add('pop');
  }

  private renderTabs(): void {
    const st = this.sim.state;
    const night = st.night;
    if (!night) return;
    // Rebuild buttons only when the set of bars / names / staff changes; live values update in place
    // so a click is never lost to a mid-click DOM swap.
    const structKey = st.barOrder.map((id) => `${id}:${st.bars[id].name}:${st.bars[id].staffIds.length}`).join('|');
    if (structKey !== this.tabsKey) {
      this.tabsKey = structKey;
      this.tabEls.clear();
      this.tabs.replaceChildren(
        ...st.barOrder.map((id) => {
          const bar = st.bars[id];
          const staffN = bar.staffIds.length;
          const ring = h('span', { class: 'p-ring' });
          const bang = h('b', { class: 'bang' }, '!');
          const el = h(
            'button',
            { class: 'bar-tab', type: 'button', dataset: { bar: id }, onclick: () => this.switchBar(id) },
            ring,
            h('span', { class: 'tab-name' }, bar.name),
            staffN ? h('small', null, `👥${staffN}`) : h('small', { class: 'solo' }, 'solo'),
            bang,
          );
          this.tabEls.set(id, { el, ring, bang });
          return el;
        }),
      );
    }
    this.tabs.hidden = st.barOrder.length < 2;
    for (const id of st.barOrder) {
      const t = this.tabEls.get(id);
      if (!t) continue;
      const list = night.customers.filter((c) => c.barId === id);
      const minP = list.reduce((m, c) => Math.min(m, c.patience / c.maxPatience), 1);
      const alert = list.some((c) => c.patience / c.maxPatience < 0.35);
      t.el.classList.toggle('active', st.activeBarId === id);
      t.el.classList.toggle('alert', alert);
      t.bang.hidden = !alert;
      const n = String(list.length);
      if (t.ring.textContent !== n) t.ring.textContent = n;
      const pct = `${Math.round(minP * 100)}%`;
      if (t.ring.style.getPropertyValue('--p') !== pct) t.ring.style.setProperty('--p', pct);
    }
  }

  private renderTray(): void {
    const bar = this.activeBar();
    if (!bar) return;
    const c = this.ensureSelection();
    const key = `${bar.id}|${JSON.stringify(bar.inventory)}|${this.pendingDrink}|${String(this.pendingSnack)}|${c?.id ?? ''}`;
    if (key === this.trayKey) return;
    this.trayKey = key;
    const drinks = DRINK_IDS.filter((id) => canStock(bar.tier, id));
    const snacks = SNACK_IDS.filter((id) => canStock(bar.tier, id));
    const btn = (id: ItemId, hotkey: string, kind: 'drink' | 'snack') => {
      const qty = bar.inventory[id] ?? 0;
      const sel = kind === 'drink' ? this.pendingDrink === id : this.pendingSnack === id;
      return h(
        'button',
        {
          class: `tray-btn ${sel ? 'sel' : ''} ${qty === 0 ? 'empty' : ''}`,
          type: 'button',
          dataset: { item: id },
          style: `--c:${TIER_COLORS[ITEMS[id].tier]}`,
          title: `${ITEMS[id].name} (${hotkey.toUpperCase()})`,
          onclick: () => (kind === 'drink' ? this.pickDrink(id) : this.pickSnack(id)),
        },
        img(itemIconUrl(id, 72), 'tray-icon'),
        h('kbd', null, hotkey.toUpperCase()),
        h('span', { class: 'qty' }, String(qty)),
      );
    };
    this.tray.replaceChildren(
      h('div', { class: 'tray-row' }, h('span', { class: 'tray-label' }, 'Drinks'), ...drinks.map((id, i) => btn(id, DRINK_KEYS[i], 'drink'))),
      h(
        'div',
        { class: 'tray-row' },
        h('span', { class: 'tray-label' }, 'Snacks'),
        ...snacks.map((id, i) => btn(id, SNACK_KEYS[i], 'snack')),
        h('button', { class: `tray-btn none ${this.pendingSnack === null ? 'sel' : ''}`, type: 'button', title: 'No snack (Space)', onclick: () => this.pickSnack(null) }, h('span', { class: 'none-icon' }, '🚫'), h('kbd', null, '␣')),
      ),
    );
    if (c) {
      const a = ARCHETYPES[c.archetypeId];
      this.trayStatus.replaceChildren(
        h('b', null, `${a.moodCue} ${a.name}`),
        ' — ',
        this.pendingDrink ? h('span', null, ITEMS[this.pendingDrink].name) : h('i', null, 'pick a drink'),
        ' + ',
        this.pendingSnack === undefined ? h('i', null, 'snack or 🚫') : h('span', null, this.pendingSnack ? ITEMS[this.pendingSnack].name : 'no snack'),
      );
    } else this.trayStatus.replaceChildren(h('i', null, 'Waiting for guests… ✨'));
  }

  private renderBubbles(): void {
    const list = this.customersHere();
    const seen = new Set<string>();
    for (const c of list) {
      const pos = this.stage.project(c.id);
      if (!pos) continue;
      seen.add(c.id);
      let b = this.bubbles.get(c.id);
      if (!b) {
        const ring = h('div', { class: 'patience' });
        const icons = h(
          'div',
          { class: 'order' },
          img(itemIconUrl(c.order.drinkId, 72), 'order-icon', ITEMS[c.order.drinkId].name),
          c.order.snackId ? h('span', { class: 'plus' }, '+') : null,
          c.order.snackId ? img(itemIconUrl(c.order.snackId, 72), 'order-icon', ITEMS[c.order.snackId].name) : null,
        );
        const tiers = h(
          'div',
          { class: 'order-tiers' },
          h('span', { style: `--c:${TIER_COLORS[c.hint.drinkTier]}` }, tierPips(c.hint.drinkTier)),
          c.hint.snackTier ? h('span', { style: `--c:${TIER_COLORS[c.hint.snackTier]}` }, tierPips(c.hint.snackTier)) : null,
        );
        const el = h(
          'button',
          { class: 'bubble', type: 'button', title: ARCHETYPES[c.archetypeId].name, dataset: { customer: c.id, drink: c.order.drinkId, snack: c.order.snackId ?? '' }, onclick: () => this.selectCustomer(c.id) },
          ring,
          h('span', { class: 'cue' }, ARCHETYPES[c.archetypeId].moodCue),
          icons,
          tiers,
        );
        this.bubbleLayer.append(el);
        b = { el, ring };
        this.bubbles.set(c.id, b);
      }
      const frac = Math.max(0, c.patience / c.maxPatience);
      b.ring.style.setProperty('--p', `${(frac * 100).toFixed(1)}%`);
      b.el.classList.toggle('low', frac < 0.35);
      b.el.classList.toggle('sel', c.id === this.selectedCustomer);
      b.el.style.transform = `translate(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px) translate(-50%, -100%) scale(${pos.scale < 1 ? 0.82 : 1})`;
      b.el.style.zIndex = pos.scale < 1 ? '1' : '2';
    }
    for (const [id, b] of this.bubbles) {
      if (!seen.has(id)) {
        b.el.remove();
        this.bubbles.delete(id);
      }
    }
    this.stage.bar.selectedId = this.selectedCustomer;
  }

  private renderNight(): void {
    const st = this.sim.state;
    const night = st.night;
    if (!night) return;
    const frac = night.timeRemaining / night.durationSec;
    this.timerFill.style.transform = `scaleX(${frac})`;
    this.timerText.textContent = night.timeRemaining <= BALANCE.lastCallSec ? `Last call! ${night.timeRemaining.toFixed(0)}s` : `🌙 ${Math.ceil(night.timeRemaining)}s`;
    this.comboEl.textContent = st.combo > 0 ? `Combo ×${st.combo}` : 'Combo';
    const segs = this.feverMeter.children;
    for (let i = 0; i < segs.length; i++) segs[i].classList.toggle('on', st.fever.active || i < st.fever.streak);
    this.feverMeter.classList.toggle('active', st.fever.active);
    this.feverMeter.dataset.label = st.fever.active ? `FEVER ${st.fever.remaining.toFixed(1)}s` : 'Fever';
    document.body.classList.toggle('fever', st.fever.active);
    this.audio.fever = st.fever.active;
    this.renderTabs();
    this.renderTray();
    this.renderBubbles();
  }

  // ================================================================ modals + toasts

  private queueModal(make: () => HTMLElement): void {
    this.modalQueue.push(make);
    if (!this.modalOpen) this.nextModal();
  }

  private nextModal(): void {
    const make = this.modalQueue.shift();
    if (!make) {
      this.closeModal();
      return;
    }
    this.modalOpen = true;
    this.modalLayer.classList.add('open');
    this.modalLayer.replaceChildren(make());
  }

  private closeModal(): void {
    this.modalOpen = false;
    this.modalLayer.classList.remove('open');
    this.modalLayer.replaceChildren();
  }

  private modal(cls: string, ...children: (Node | null)[]): HTMLElement {
    return h('div', { class: `modal ${cls}` }, h('div', { class: 'rainbow-rule' }), ...children);
  }

  private titleModal(): HTMLElement {
    const name = h('input', { class: 'name-input', maxLength: BALANCE.maxBarNameLength, placeholder: 'Little Rainbow', value: '' });
    const faces = (['twink', 'bear', 'clubber', 'salaryman', 'vip'] as const).map((a, i) =>
      img(portraitUrl({ kind: 'customer', archetype: a, seed: 3000 + i * 71 }), 'title-face'),
    );
    const start = () => {
      this.audio.unlock();
      this.audio.purchase();
      this.closeModal();
      this.sim.startGame(name.value || undefined);
    };
    name.addEventListener('keydown', (e) => e.key === 'Enter' && start());
    return this.modal(
      'title-modal',
      h('div', { class: 'title-faces' }, ...faces),
      h('h1', { class: 'title-logo' }, h('span', null, 'Twink'), h('span', { class: 'logo-dom' }, 'dom')),
      h('p', { class: 'tagline' }, 'New in Tokyo with one tiny bar in Ni-chōme. Serve with heart, survive rent day, and make the whole gay town yours. 🏳️‍🌈'),
      h('label', { class: 'field' }, h('span', null, 'Name your first bar'), name),
      h('button', { class: 'cta', type: 'button', onclick: start }, '✨ Open the doors'),
      h(
        'ul',
        { class: 'how' },
        h('li', null, '☀️ Morning: stock drinks & snacks, hire staff, buy new lots.'),
        h('li', null, '🌙 Night: read each guest’s bubble, tap the drink + snack (keys 1–6, Q–T, Space).'),
        h('li', null, '🌈 5 perfect serves in a row = Rainbow Fever (double tips).'),
        h('li', null, `🏮 Rent is due every ${BALANCE.rentPeriodDays} days. Own all ${DISTRICT_SLOTS.length} lots for a full week to win.`),
      ),
    );
  }

  private nightReportModal(r: NightReport): HTMLElement {
    const rows = r.bars.map((b) =>
      h(
        'tr',
        null,
        h('td', null, b.name),
        h('td', null, `${b.served}`, b.servedByStaff ? h('small', null, ` (${b.servedByStaff} staff)`) : null),
        h('td', null, `${b.failed + b.walkouts}`),
        h('td', null, `${b.turnedAway}`),
        h('td', null, yen(b.revenue + b.tips)),
        h('td', null, b.wages ? `-${yen(b.wages)}` : '—'),
      ),
    );
    const good = r.net >= 0;
    return this.modal(
      'report-modal',
      h('h2', null, `Night ${r.day} wrap-up ${good ? '🥂' : '💧'}`),
      h(
        'table',
        { class: 'report' },
        h('thead', null, h('tr', null, h('th', null, 'Bar'), h('th', null, 'Served'), h('th', null, 'Missed'), h('th', null, 'Turned away'), h('th', null, 'Takings'), h('th', null, 'Wages'))),
        h('tbody', null, ...rows),
      ),
      h(
        'div',
        { class: 'report-totals' },
        h('div', null, h('small', null, 'Takings + tips'), h('b', null, yen(r.totalRevenue + r.totalTips))),
        h('div', null, h('small', null, 'Wages'), h('b', null, `-${yen(r.totalWages)}`)),
        h('div', { class: good ? 'pos' : 'neg' }, h('small', null, 'Net tonight'), h('b', null, yen(r.net))),
        h('div', null, h('small', null, 'Best combo / Fevers'), h('b', null, `×${r.bestCombo} / ${r.feverCount}🌈`)),
      ),
      h('button', { class: 'cta', type: 'button', onclick: () => this.nextModal() }, this.sim.state.phase === 'MORNING' ? `☀️ Good morning, Day ${this.sim.state.day}` : 'Continue'),
    );
  }

  private rentModal(r: RentReport): HTMLElement {
    this.audio.rentDrum(r.outcome !== 'bankrupt');
    const proceed = () => {
      if (this.sim.state.phase === 'RENT_CHECK') this.sim.continueAfterRent();
      this.nextModal();
    };
    return this.modal(
      `rent-modal ${r.outcome}`,
      h('div', { class: 'drum' }, '🥁'),
      h('h2', null, `Day ${r.day}: Rent day!`),
      h(
        'div',
        { class: 'rent-math' },
        h('div', null, h('small', null, 'Savings'), h('b', null, yen(r.cashBefore))),
        h('div', null, h('small', null, 'Weekly rent'), h('b', { class: 'neg' }, `-${yen(r.amount)}`)),
        h('div', null, h('small', null, 'After rent'), h('b', { class: r.cashAfter < 0 ? 'neg' : 'pos' }, yen(r.cashAfter))),
      ),
      h('p', null, r.outcome === 'bankrupt' ? 'The landlord is not amused…' : r.outcome === 'victory' ? 'Paid in full — and the whole district is yours!' : 'Paid in full. The lanterns stay lit for another week! 🏮'),
      h('button', { class: 'cta', type: 'button', onclick: proceed }, r.outcome === 'paid' ? `On to Day ${r.day + 1}` : 'Continue'),
    );
  }

  private endModal(win: boolean): HTMLElement {
    const st = this.sim.state;
    if (win) this.audio.milestone();
    return this.modal(
      win ? 'victory-modal' : 'gameover-modal',
      h('h1', null, win ? '👑 District Legend!' : 'Bankrupt…'),
      h('p', null, win
        ? `Every lot in the district glows with your colors. From one tiny bar to the whole gay town in ${st.day} days.`
        : `Rent came due on Day ${st.day} and the savings ran dry. Every legend has a rough week — try again?`),
      h('div', { class: 'rent-math' },
        h('div', null, h('small', null, 'Days'), h('b', null, String(st.day))),
        h('div', null, h('small', null, 'Bars owned'), h('b', null, `${st.barOrder.length}/${DISTRICT_SLOTS.length}`)),
        h('div', null, h('small', null, 'Lifetime earnings'), h('b', null, yen(st.lifetimeEarnings))),
      ),
      h('button', { class: 'cta', type: 'button', onclick: () => { this.closeModal(); this.sim.reset((st.seed + 1) >>> 0); } }, win ? 'Play again' : 'Try again'),
    );
  }

  toast(title: string, text: string, kind: 'milestone' | 'error' | 'info' | 'fever'): void {
    if (kind === 'milestone') this.audio.milestone();
    if (kind === 'fever') this.audio.feverStart();
    const el = h('div', { class: `toast ${kind}` }, h('b', null, title), h('span', null, text));
    this.toastLayer.append(el);
    window.setTimeout(() => el.classList.add('out'), kind === 'milestone' ? 4200 : 2600);
    window.setTimeout(() => el.remove(), kind === 'milestone' ? 4800 : 3200);
    while (this.toastLayer.childElementCount > 4) this.toastLayer.firstElementChild?.remove();
  }

  // ================================================================ frame

  update(): void {
    const st = this.sim.state;
    if (st.phase === 'TITLE') return;
    // Top bar
    const isNight = st.phase === 'NIGHT';
    this.dayEl.textContent = `Day ${st.day} · ${isNight ? 'Night 🌙' : 'Morning ☀️'}`;
    const cash = Math.round(st.cash);
    if (cash !== this.lastCash) {
      this.cashEl.textContent = yen(cash);
      this.cashEl.classList.remove('bump-up', 'bump-down');
      void this.cashEl.offsetWidth;
      this.cashEl.classList.add(cash > this.lastCash ? 'bump-up' : 'bump-down');
      this.lastCash = cash;
    }
    const left = this.sim.daysUntilRent();
    const rent = this.sim.totalWeeklyRent();
    this.rentEl.textContent = left === 0 ? 'Rent due tonight!' : `Rent in ${left}/7 days`;
    this.rentAmt.textContent = `${yen(rent)}/wk`;
    this.rentRing.style.setProperty('--p', `${((BALANCE.rentPeriodDays - left) / BALANCE.rentPeriodDays) * 100}%`);
    const danger = st.cash < rent && left <= 2;
    this.top.classList.toggle('danger', danger);
    const wages = this.sim.projectedNightlyWages();
    this.wagesEl.textContent = !isNight && wages > 0 ? `Tonight’s wages ${yen(wages)}` : '';

    if (st.phase === 'MORNING') {
      if (this.morningDirty) {
        this.morningDirty = false;
        this.renderMorning();
      }
      this.updateLotLabel();
    } else if (isNight) this.renderNight();
  }
}
