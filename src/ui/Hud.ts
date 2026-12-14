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
import { itemIconUrl, karaokeIconUrl, tierPips, TIER_COLORS } from '../render/icons';
import { portraitUrl } from '../render/portraits';
import type { Stage } from '../render/Stage';
import { BALANCE } from '../sim/balance';
import { ARCHETYPES, DRINK_IDS, ITEMS, SNACK_IDS, type ItemId } from '../sim/catalog';
import { BAR_TIERS, DISTRICT_SLOTS, canStock, getSlot } from '../sim/district';
import { tipChance } from '../sim/night';
import type { GameSim } from '../sim/game';
import { STAFF_LEVELS, hireFee, type StaffMember } from '../sim/staff';
import type { ActionResult, BarState, Customer, NightReport, RentReport } from '../sim/state';
import { h, img, yen } from './dom';
import { buildLogo, LOGO_FONT } from './logo';

const DRINK_KEYS = ['1', '2', '3', '4', '5', '6', '7'];
const SNACK_KEYS = ['q', 'w', 'e', 'r', 't'];

type DrawerTab = 'stock' | 'staff';

interface Bubble {
  el: HTMLElement;
  ring: HTMLElement;
  /** Order shown (guest was tapped) vs. a "?" bubble. */
  revealed: boolean;
}

interface Gauge {
  el: HTMLElement;
  count: HTMLElement;
  fill: HTMLElement;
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
  private readonly manager: HTMLElement;
  private readonly barGrid: HTMLElement;
  private readonly stockAlert: HTMLElement;
  private readonly buyBtn: HTMLButtonElement;
  private readonly openBtn: HTMLButtonElement;
  private readonly buyBanner: HTMLElement;
  private readonly lotCard: HTMLElement;
  /** 'manage' = centered frame with every owned bar; 'buy' = frame hidden, pick a vacant lot on the map. */
  private view: 'manage' | 'buy' = 'manage';
  private readonly drawer: HTMLElement;
  private readonly drawerBody: HTMLElement;
  private readonly lotLabel: HTMLElement;
  private drawerTab: DrawerTab | null = null;
  /** bar + tab the drawer last showed: re-renders of the same view keep their scroll position. */
  private drawerKey = '';
  private selectedSlot: string | null = null;
  // Night
  private readonly night: HTMLElement;
  private readonly timerFill: HTMLElement;
  private readonly timerText: HTMLElement;
  private readonly comboEl: HTMLElement;
  private readonly tipEl: HTMLElement;
  private readonly feverMeter: HTMLElement;
  private readonly otherBars: HTMLElement;
  private readonly stockPanel: HTMLElement;
  private readonly bubbleLayer: HTMLElement;
  private readonly tray: HTMLElement;
  private readonly trayStatus: HTMLElement;
  private readonly bubbles = new Map<string, Bubble>();
  private selectedCustomer: string | null = null;
  private pendingDrink: ItemId | null = null;
  private pendingSnack: ItemId | null | undefined = undefined;
  private pendingKaraoke = false;
  /** Guests whose order the player has looked at (tapped) tonight. */
  private readonly revealed = new Set<string>();
  private trayKey = '';
  private otherKey = '';
  private readonly otherEls = new Map<string, { el: HTMLElement; line: HTMLElement }>();
  private stockKey = '';
  private readonly stockEls = new Map<ItemId | 'karaoke', Gauge>();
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
    this.barGrid = h('div', { class: 'mgr-grid' });
    this.stockAlert = h('div', { class: 'stock-alert', role: 'status' });
    this.buyBtn = h('button', { class: 'btn buy-new', type: 'button', onclick: () => this.setView('buy') });
    this.openBtn = h('button', { class: 'cta open-night', type: 'button', onclick: () => this.startNight() }, h('span', null, '🌙'), ' Open the bars!');
    this.manager = h(
      'section',
      { class: 'panel manager' },
      h(
        'header',
        { class: 'mgr-head' },
        h('h2', null, 'Get ready for tonight'),
        h('p', { class: 'mgr-label' }, '🙋 You work one bar alone. 👥 Pick ', h('b', null, 'staff'), ' for the others and 📦 ', h('b', null, 'stock'), ' for all of them.'),
      ),
      this.stockAlert,
      this.barGrid,
      h('footer', { class: 'mgr-foot' }, this.buyBtn, this.openBtn),
    );
    this.buyBanner = h(
      'div',
      { class: 'panel buy-banner' },
      h('div', null, h('b', null, '🏮 Pick a lot to open a new bar'), h('small', null, 'Tap any shuttered “FOR LEASE” building on the map. Drag to pan, pinch or wheel to zoom.')),
      h('button', { class: 'btn', type: 'button', onclick: () => this.setView('manage') }, '← Back to my bars'),
    );
    this.lotCard = h('aside', { class: 'panel lot-card' });
    this.drawerBody = h('div', { class: 'drawer-body' });
    this.drawer = h('section', { class: 'drawer' });
    this.lotLabel = h('div', { class: 'lot-label' });
    this.morning = h('div', { class: 'layer morning' }, this.manager, this.buyBanner, this.lotCard, this.drawer, this.lotLabel);
    this.root.append(this.morning);

    // ---------------------------------------------------------------- night
    this.timerFill = h('div', { class: 'timer-fill' });
    this.timerText = h('span', { class: 'timer-text' });
    this.comboEl = h('div', { class: 'combo' });
    this.tipEl = h('div', { class: 'tip-chance', title: 'Chance the next guest you serve leaves a tip — grows with your combo' });
    this.feverMeter = h('div', { class: 'fever-meter' });
    for (let i = 0; i < BALANCE.feverStreakThreshold; i++) this.feverMeter.append(h('i'));
    this.otherBars = h('aside', { class: 'other-bars' });
    this.stockPanel = h('aside', { class: 'stock-panel' });
    this.bubbleLayer = h('div', { class: 'bubble-layer' });
    this.trayStatus = h('div', { class: 'tray-status' });
    this.tray = h('div', { class: 'tray' });
    this.night = h(
      'div',
      { class: 'layer night' },
      h('div', { class: 'night-top' }, h('div', { class: 'timer' }, this.timerFill, this.timerText), h('div', { class: 'combo-wrap' }, this.comboEl, this.tipEl, this.feverMeter)),
      this.otherBars,
      this.stockPanel,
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
    stage.onLotClick = (slot) => this.onMapClick(slot);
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
      if (e.from === 'TITLE' && e.to === 'MORNING') this.queueModal(() => this.emptyShelvesModal());
      if (e.to === 'VICTORY') this.queueModal(() => this.endModal(true));
      if (e.to === 'GAME_OVER') this.queueModal(() => this.endModal(false));
    });
    bus.on('milestone', (m) => this.toast(m.title, m.text, 'milestone'));
    for (const ev of ['barPurchased', 'barRenamed', 'restocked', 'staffHired', 'staffFired', 'staffAssigned', 'playerBarChanged', 'karaokeInstalled'] as const) {
      bus.on(ev, () => {
        this.morningDirty = true;
      });
    }
    bus.on('customerServed', (e) => {
      if (e.by === 'player') this.flashCombo();
    });
    bus.on('comboBroken', () => this.comboEl.classList.add('broken'));
    bus.on('feverStarted', () => this.toast('🌈 RAINBOW FEVER!', 'Every guest tips double for 10 seconds — keep serving!', 'fever'));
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
      } else if (key === 'k') this.pickKaraoke();
      else if (key === 'tab') {
        e.preventDefault();
        this.cycleCustomer(e.shiftKey ? -1 : 1);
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

  /** At night: the bar the player is working. */
  private activeBar(): BarState | undefined {
    const id = this.sim.state.phase === 'NIGHT' ? this.sim.state.playerBarId : this.sim.state.activeBarId;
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
      this.setView('manage');
      if (!this.selectedSlot || !this.sim.state.bars[this.selectedSlot]) this.selectLot(this.sim.state.activeBarId);
    }
    if (p === 'NIGHT') {
      this.selectedCustomer = null;
      this.resetPicks();
      this.revealed.clear();
      this.otherKey = '';
      this.stockKey = '';
      this.closeDrawer();
      // Morning chatter (restock / hire confirmations) shouldn't linger over the night stage.
      for (const t of this.toastLayer.querySelectorAll('.toast.info, .toast.error')) t.remove();
    }
  }

  private startNight(): void {
    const st = this.sim.state;
    const open = st.barOrder.filter((id) => id === st.playerBarId || st.bars[id].staffIds.length > 0);
    const closed = st.barOrder.filter((id) => !open.includes(id));
    if (closed.length) this.toast('Staying dark tonight', `${closed.map((id) => st.bars[id].name).join(', ')} has no staff, so it won't open.`, 'error');
    const empty = open.filter((id) => !Object.values(st.bars[id].inventory).some((q) => (q ?? 0) > 0));
    if (empty.length) this.toast('Heads up', `${empty.map((id) => st.bars[id].name).join(', ')} has no stock — every order there will fail.`, 'error');
    else {
      const gaps = open
        .map((id) => ({ id, out: this.soldOut(id) }))
        .filter((g) => g.out.length);
      if (gaps.length) this.toast('Running on empty', gaps.map((g) => `${st.bars[g.id].name}: no ${g.out.map((i) => ITEMS[i].name).join(', ')}`).join(' · '), 'error');
    }
    this.audio.click();
    this.result(this.sim.startNight());
  }

  /** Shelf health for one bar: total units, items it can sell but has none of, and items running low. */
  private stockStatus(barId: string): { total: number; out: ItemId[]; low: { id: ItemId; qty: number }[]; level: 'empty' | 'low' | 'ok' } {
    const bar = this.sim.state.bars[barId];
    if (!bar) return { total: 0, out: [], low: [], level: 'ok' };
    const sellable = [...DRINK_IDS, ...SNACK_IDS].filter((i) => canStock(bar.tier, i));
    const total = sellable.reduce((a, i) => a + (bar.inventory[i] ?? 0), 0);
    const out = sellable.filter((i) => (bar.inventory[i] ?? 0) === 0);
    const low = sellable
      .map((id) => ({ id, qty: bar.inventory[id] ?? 0 }))
      .filter((x) => x.qty > 0 && x.qty <= BALANCE.lowStockQty);
    const level = total === 0 ? 'empty' : low.length || out.length ? 'low' : 'ok';
    return { total, out, low, level };
  }

  /** Menu items this bar can sell but has none of. */
  private soldOut(barId: string): ItemId[] {
    const bar = this.sim.state.bars[barId];
    if (!bar) return [];
    return [...DRINK_IDS, ...SNACK_IDS].filter((i) => canStock(bar.tier, i) && (bar.inventory[i] ?? 0) === 0);
  }

  // ================================================================ morning

  private setView(view: 'manage' | 'buy'): void {
    this.view = view;
    this.morning.dataset.view = view;
    this.closeDrawer();
    if (view === 'buy') {
      // Start with nothing picked so the whole map is in view and every vacant lot is an option.
      this.selectedSlot = null;
      this.stage.selectedLot = null;
    } else if (!this.selectedSlot || !this.sim.state.bars[this.selectedSlot]) {
      this.selectedSlot = this.sim.state.activeBarId;
      this.stage.selectedLot = this.selectedSlot;
    }
    this.morningDirty = true;
  }

  private onMapClick(slotId: string | null): void {
    const owned = slotId ? Boolean(this.sim.state.bars[slotId]) : false;
    if (this.view === 'buy') {
      if (slotId && owned) {
        this.stage.selectedLot = this.selectedSlot;
        this.toast('Already yours', `${this.sim.state.bars[slotId].name} is one of your bars — pick a “FOR LEASE” lot.`, 'info');
        return;
      }
      this.selectLot(slotId);
      return;
    }
    if (!slotId) {
      this.stage.selectedLot = this.selectedSlot;
      return;
    }
    if (owned) this.selectLot(slotId);
    else {
      this.setView('buy');
      this.selectLot(slotId);
    }
  }

  private selectLot(slotId: string | null): void {
    if (slotId === this.selectedSlot) {
      this.stage.selectedLot = slotId;
      return;
    }
    this.selectedSlot = slotId;
    this.stage.selectedLot = slotId;
    if (slotId && this.sim.state.bars[slotId]) this.sim.setActiveBar(slotId);
    else if (this.drawerTab) this.closeDrawer();
    if (slotId && this.view === 'manage') this.stage.district.focus(slotId);
    this.morningDirty = true;
    if (slotId) this.audio.click();
  }

  private renderMorning(): void {
    const st = this.sim.state;
    const buying = this.view === 'buy';
    const drawerOpen = this.drawerTab !== null;
    this.manager.hidden = buying;
    this.buyBanner.hidden = !buying || drawerOpen;
    this.openBtn.hidden = buying;

    // ---- Manager frame: one card per owned bar
    this.barGrid.replaceChildren(...st.barOrder.map((id) => this.barCard(st.bars[id])));
    // Stock never refills by itself: call out every bar with empty or thin shelves.
    const shelves = st.barOrder.map((id) => ({ id, s: this.stockStatus(id) }));
    const empty = shelves.filter((x) => x.s.level === 'empty');
    const low = shelves.filter((x) => x.s.level === 'low' && x.s.low.length);
    const nm = (xs: typeof shelves) => xs.map((x) => st.bars[x.id].name).join(', ');
    const lastAsked = st.lastNightReport && st.lastNightReport.day === st.day - 1 ? askedLine(st.lastNightReport.bars.map((b) => b.asked)) : null;
    this.stockAlert.hidden = !empty.length && !low.length && !lastAsked;
    this.stockAlert.className = `stock-alert ${empty.length ? 'bad' : 'warn'}`;
    this.stockAlert.replaceChildren(
      h('span', { class: 'sa-icon' }, empty.length ? '📦' : '⚠️'),
      h(
        'span',
        null,
        empty.length ? h('b', null, `Empty shelves: ${nm(empty)}. `) : null,
        low.length ? h('b', null, `Running low: ${nm(low)}. `) : null,
        'Unsold stock is thrown out every night — tap ',
        h('b', null, '📦 Stock'),
        ' to buy drinks & snacks before opening.',
        lastAsked,
      ),
    );
    this.barGrid.dataset.count = String(Math.min(st.barOrder.length, 4));
    const vacant = DISTRICT_SLOTS.length - st.barOrder.length;
    const cheapest = DISTRICT_SLOTS.filter((s) => !st.bars[s.id]).reduce((m, s) => Math.min(m, BAR_TIERS[s.tier].purchasePrice), Infinity);
    this.buyBtn.disabled = vacant === 0;
    this.buyBtn.replaceChildren(
      h('span', null, vacant === 0 ? '👑 The whole district is yours' : '＋ Buy a new bar'),
      h('small', null, vacant === 0 ? `${st.barOrder.length}/${DISTRICT_SLOTS.length} lots` : `${vacant} lot${vacant === 1 ? '' : 's'} for lease · from ${yen(cheapest)}`),
    );

    // ---- Buy mode: lot card for the picked vacant lot
    const slot = buying && this.selectedSlot ? getSlot(this.selectedSlot) : undefined;
    this.lotCard.hidden = !slot || Boolean(st.bars[slot.id]);
    if (slot && !st.bars[slot.id]) {
      const tier = BAR_TIERS[slot.tier];
      const nameInput = h('input', { class: 'name-input', maxLength: BALANCE.maxBarNameLength, placeholder: slot.defaultName, value: '' });
      const can = st.cash >= tier.purchasePrice;
      this.lotCard.replaceChildren(
        h('div', { class: 'card-kicker' }, `For lease · ${slot.address}`),
        h('h2', null, tier.name),
        this.lotFacts(slot.tier),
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
                this.setView('manage');
                this.selectLot(slot.id);
              }
            },
          },
          `Open here · ${yen(tier.purchasePrice)}`,
        ),
        h('p', { class: 'hint warn', hidden: can }, `You need ${yen(tier.purchasePrice - st.cash)} more.`),
      );
    }
    if (this.drawerTab) this.renderDrawer();
  }

  private lotFacts(tierId: BarState['tier']): HTMLElement {
    const tier = BAR_TIERS[tierId];
    return h(
      'ul',
      { class: 'facts' },
      h('li', null, '💺 ', h('b', null, String(tier.seats)), ' seats'),
      h('li', null, '👥 ', h('b', null, String(tier.staffSlots)), ' staff slots'),
      h('li', null, '🏮 Rent ', h('b', null, yen(tier.weeklyRent)), '/wk'),
      h('li', null, '🍸 Sells ', ...tier.itemTiers.map((t) => h('span', { class: 'tier-tag', style: `--c:${TIER_COLORS[t]}` }, t))),
    );
  }

  private barCard(bar: BarState): HTMLElement {
    const st = this.sim.state;
    const tier = BAR_TIERS[bar.tier];
    const slot = getSlot(bar.id);
    const staff = bar.staffIds.map((id) => st.roster[id]).filter((s): s is StaffMember => Boolean(s));
    const ss = this.stockStatus(bar.id);
    const stockState = ss.level === 'empty' ? 'bad' : ss.level === 'low' ? 'warn' : 'ok';
    const names = (ids: ItemId[]) => (ids.length > 3 ? `${ids.length} items` : ids.map((i) => ITEMS[i].name).join(', '));
    const stockLines: HTMLElement[] =
      ss.level === 'empty'
        ? [h('li', { class: 'bad' }, '📦 Empty shelves — buy stock!')]
        : [
            ...(ss.low.length
              ? [h('li', { class: 'warn', title: ss.low.map((l) => `${ITEMS[l.id].name}: ${l.qty} left`).join('\n') }, `⚠️ Low: ${ss.low.map((l) => `${ITEMS[l.id].name} ${l.qty}`).join(' · ')}`)]
              : []),
            ...(ss.out.length ? [h('li', { class: 'warn', title: ss.out.map((i) => ITEMS[i].name).join(', ') }, `🚫 Out of ${names(ss.out)}`)] : []),
            ...(ss.level === 'ok' ? [h('li', { class: 'ok' }, `📦 ${ss.total} items stocked`)] : []),
          ];
    const mine = bar.id === st.playerBarId;
    const staffState = mine || staff.length ? 'ok' : 'bad';

    const nameInput = h('input', { class: 'mgr-name', maxLength: BALANCE.maxBarNameLength, value: bar.name, title: 'Rename this bar', 'aria-label': 'Bar name' });
    const commit = () => {
      if (nameInput.value.trim() && nameInput.value !== bar.name) {
        this.result(this.sim.renameBar(bar.id, nameInput.value));
        this.audio.click();
      } else nameInput.value = bar.name;
      this.morningDirty = true;
    };
    nameInput.addEventListener('keydown', (e) => e.key === 'Enter' && nameInput.blur());
    nameInput.addEventListener('blur', commit);

    const faces = mine
      ? h('div', { class: 'mgr-faces' }, h('span', { class: 'mgr-face you', title: 'You work this bar alone' }, 'YOU'))
      : h(
          'div',
          { class: 'mgr-faces' },
          ...staff.map((s) => this.staffPortrait(s, 'mgr-face')),
          ...Array.from({ length: tier.staffSlots - staff.length }, () => h('span', { class: 'mgr-face empty', title: 'Empty staff slot' }, '+')),
        );
    const workHere = () => {
      const moved = staff.length;
      if (this.result(this.sim.setPlayerBar(bar.id))) {
        this.audio.click();
        this.toast('You’ll work here tonight', moved ? `${bar.name}: ${moved} staff went back to your roster — assign them to another bar.` : `${bar.name} is your bar tonight.`, 'info');
      }
    };
    const open = (tab: DrawerTab) => {
      this.selectLot(bar.id);
      this.openDrawer(tab);
    };
    return h(
      'article',
      {
        class: `mgr-card ${this.selectedSlot === bar.id ? 'active' : ''} stock-${ss.level}`,
        dataset: { bar: bar.id },
        onclick: (e: Event) => {
          if (!(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLButtonElement)) this.selectLot(bar.id);
        },
      },
      ss.level === 'ok' ? null : h('span', { class: `stock-ribbon ${ss.level}` }, ss.level === 'empty' ? '📦 NO STOCK' : '⚠️ LOW STOCK'),
      h('div', { class: 'mgr-card-head' }, nameInput, h('span', { class: 'mgr-edit', 'aria-hidden': 'true' }, '✏️'), mine ? h('span', { class: 'you-badge' }, '🙋 You') : null),
      h('div', { class: 'card-kicker' }, `${tier.name}${slot ? ` · ${slot.address}` : ''}`),
      faces,
      h(
        'ul',
        { class: 'checklist' },
        h(
          'li',
          { class: staffState },
          mine ? '🙋 You serve here — solo shift' : staff.length ? `👥 ${staff.length}/${tier.staffSlots} staff run it` : '👥 No staff — closed tonight!',
        ),
        ...stockLines,
        bar.hasKaraoke ? h('li', { class: 'ok' }, '🎤 Karaoke installed') : null,
      ),
      h(
        'div',
        { class: 'mgr-actions' },
        mine
          ? h('button', { class: 'btn ghost', type: 'button', title: 'Hire staff here for your other bars', onclick: () => open('staff') }, '👥 Hire')
          : h('button', { class: `btn ${staffState === 'ok' ? '' : 'primary'}`, type: 'button', onclick: () => open('staff') }, '👥 Staff'),
        h('button', { class: `btn ${stockState === 'ok' ? '' : 'primary'} ${ss.level === 'empty' ? 'pulse' : ''}`, type: 'button', onclick: () => open('stock') }, '📦 Stock'),
      ),
      mine || st.barOrder.length < 2 ? null : h('button', { class: 'btn small ghost work-here', type: 'button', onclick: workHere }, '🙋 Work here tonight instead'),
    );
  }

  private openDrawer(tab: DrawerTab): void {
    this.drawerTab = tab;
    this.drawer.classList.add('open');
    this.morning.classList.add('drawer-open');
    this.audio.click();
    this.morningDirty = true;
    this.renderDrawer();
  }

  private closeDrawer(): void {
    this.drawerTab = null;
    this.drawerKey = '';
    this.drawer.classList.remove('open', 'tall');
    this.morning.classList.remove('drawer-open');
    this.morningDirty = true;
  }

  private renderDrawer(): void {
    const bar = this.selectedSlot ? this.sim.state.bars[this.selectedSlot] : undefined;
    if (!bar || !this.drawerTab) {
      this.closeDrawer();
      return;
    }
    const tabBtn = (t: DrawerTab, label: string) =>
      h('button', { class: `tab ${this.drawerTab === t ? 'active' : ''}`, type: 'button', onclick: () => this.openDrawer(t) }, label);
    const stock = this.drawerTab === 'stock';
    const head = h(
      'div',
      { class: 'drawer-head' },
      this.sim.state.barOrder.length > 1 ? this.barSwitch(bar.id) : h('b', null, bar.name),
      tabBtn('stock', '📦 Stock'),
      tabBtn('staff', '👥 Staff'),
      h('button', { class: 'icon-btn', type: 'button', title: 'Close', onclick: () => this.closeDrawer() }, '✕'),
    );
    this.drawer.classList.add('tall');
    // Every purchase re-renders the drawer. Keep the body element mounted and put its scroll back,
    // otherwise (notably on phones) each "+1" tap jumps the list back to the top.
    const key = `${bar.id}:${this.drawerTab}`;
    const scrollTop = key === this.drawerKey ? this.drawerBody.scrollTop : 0;
    this.drawerKey = key;
    this.drawerBody.replaceChildren(stock ? this.stockView(bar) : this.staffView(bar));
    const oldHead = this.drawerBody.parentNode === this.drawer ? this.drawer.firstElementChild : null;
    if (oldHead && oldHead !== this.drawerBody) oldHead.replaceWith(head);
    else this.drawer.replaceChildren(head, this.drawerBody);
    this.drawerBody.scrollTop = scrollTop;
  }

  /** Bar picker in the drawer header so staff/stock can be set bar after bar without closing it. */
  private barSwitch(current: string): HTMLElement {
    const st = this.sim.state;
    const sel = h('select', { class: 'bar-switch', 'aria-label': 'Choose bar' }, ...st.barOrder.map((id) => h('option', { value: id, selected: id === current }, st.bars[id].name)));
    sel.addEventListener('change', () => {
      this.selectLot(sel.value);
      this.renderDrawer();
    });
    return sel;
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
        h('div', { class: 'item-econ' }, `sell ${yen(item.price)}`, h('small', null, `cost ${yen(item.unitCost)}`)),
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
      h('p', { class: 'waste-note' }, '🗑️ Tonight only: anything left unsold at closing is thrown out. Tomorrow starts from zero — buy what you expect to sell.'),
      h('div', { class: 'row quick' }, h('span', null, 'Quick fill:'), ...[10, 20, 30].map((n) => h('button', { class: 'btn small', type: 'button', onclick: () => fillTo(n) }, `to ${n} each`))),
      h('h4', null, '🍹 Drinks'),
      h('div', { class: 'item-grid' }, ...DRINK_IDS.map(card)),
      h('h4', null, '🍢 Snacks'),
      h('div', { class: 'item-grid' }, ...SNACK_IDS.map(card)),
      h('h4', null, '🎤 Karaoke'),
      this.karaokeCard(bar),
    );
  }

  private karaokeCard(bar: BarState): HTMLElement {
    const st = this.sim.state;
    const cost = BALANCE.karaokeInstallCost;
    return h(
      'div',
      { class: `karaoke-card ${bar.hasKaraoke ? 'owned' : ''}` },
      img(karaokeIconUrl(64), 'item-icon'),
      h(
        'div',
        null,
        h('b', null, bar.hasKaraoke ? '🎤 Karaoke installed' : '🎤 Karaoke machine'),
        h('small', null, `Some guests want to sing (${yen(BALANCE.karaokeFee)} a session) and walk out if there's no machine. One singer at a time, ${BALANCE.karaokeSessionSec}s each.`),
      ),
      bar.hasKaraoke
        ? null
        : h(
            'button',
            {
              class: 'btn primary',
              type: 'button',
              disabled: st.cash < cost,
              onclick: () => {
                if (this.result(this.sim.buyKaraoke(bar.id))) this.audio.purchase();
              },
            },
            `Install · ${yen(cost)}`,
          ),
    );
  }

  private staffPortrait(s: StaffMember, cls = 'staff-portrait'): HTMLImageElement {
    return img(portraitUrl({ kind: 'staff', level: s.level, look: s.look, seed: hashId(s.id), face: s.face }), cls, s.name);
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
    const mine = bar.id === st.playerBarId;
    const here = bar.staffIds.map((id) => st.roster[id]).filter((s): s is StaffMember => Boolean(s));
    const roster = Object.values(st.roster).filter((s) => s.assignedBarId !== bar.id);
    const act = (r: ActionResult<unknown>) => {
      if (this.result(r)) this.audio.click();
    };
    const working = mine
      ? h(
          'div',
          { class: 'staff-col' },
          h('h4', null, `${bar.name} tonight`),
          h('div', { class: 'empty-slot you-note' }, h('b', null, '🙋 This is your bar — you work it alone.'), h('br'), 'Staff can only run your other bars. Hire here, then assign them from another bar’s Staff tab.'),
        )
      : h(
      'div',
      { class: 'staff-col' },
      h('h4', null, `Working at ${bar.name} tonight (${here.length}/${slots})`),
      ...here.map((s) => this.staffCard(s, [h('button', { class: 'btn small', type: 'button', onclick: () => act(this.sim.unassignStaff(s.id)) }, 'Send home')])),
      ...Array.from({ length: slots - here.length }, (_, i) =>
        h('div', { class: 'empty-slot' }, here.length === 0 && i === 0 ? '⚠️ No staff — this bar stays closed tonight' : 'Empty slot'),
      ),
    );
    const rosterCol = h(
      'div',
      { class: 'staff-col' },
      h('h4', null, 'Your roster'),
      roster.length ? null : h('p', { class: 'hint' }, 'Nobody else hired yet.'),
      ...roster.map((s) => {
        const where = s.assignedBarId ? st.bars[s.assignedBarId]?.name : null;
        return this.staffCard(s, [
          mine
            ? h('small', null, where ? `Runs ${where}` : 'Not assigned yet')
            : h('button', { class: 'btn small', type: 'button', disabled: here.length >= slots, onclick: () => act(this.sim.assignStaff(bar.id, s.id)) }, where ? `Move here (from ${where})` : 'Assign here'),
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
                  if (!mine && here.length < slots) this.sim.assignStaff(bar.id, r.value.staffId);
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

  /** Guests at the bar the player is working tonight. */
  private customersHere(): Customer[] {
    const st = this.sim.state;
    return (st.night?.customers ?? []).filter((c) => c.barId === st.playerBarId);
  }

  private resetPicks(): void {
    this.pendingDrink = null;
    this.pendingSnack = undefined;
    this.pendingKaraoke = false;
    this.trayKey = '';
  }

  /** Tapping a guest reveals their order (and patience) and makes them the serve target. */
  private selectCustomer(id: string): void {
    if (id !== this.selectedCustomer) this.resetPicks();
    this.selectedCustomer = id;
    this.revealed.add(id);
    this.trayKey = '';
    this.audio.click();
  }

  private cycleCustomer(dir: number): void {
    const list = this.customersHere();
    if (!list.length) return;
    const i = list.findIndex((c) => c.id === this.selectedCustomer);
    this.selectCustomer(list[(i + dir + list.length) % list.length].id);
  }

  /** The selected guest, if still waiting. No auto-targeting: the player picks who to serve first. */
  private currentCustomer(): Customer | undefined {
    const c = this.customersHere().find((x) => x.id === this.selectedCustomer);
    if (!c && this.selectedCustomer) {
      this.selectedCustomer = null;
      this.resetPicks();
    }
    return c;
  }

  private karaokeBusy(): number {
    const st = this.sim.state;
    return st.playerBarId ? (st.night?.karaokeBusy[st.playerBarId] ?? 0) : 0;
  }

  /** Nudge the player to pick a guest before choosing items. */
  private needGuest(): boolean {
    if (this.currentCustomer()) return true;
    this.trayStatus.classList.remove('nudge');
    void this.trayStatus.offsetWidth;
    this.trayStatus.classList.add('nudge');
    this.audio.buzzer();
    return false;
  }

  private pickDrink(id: ItemId): void {
    if (!this.needGuest()) return;
    this.audio.iceShake();
    this.pendingDrink = this.pendingDrink === id ? null : id;
    this.trySubmit();
  }

  private pickSnack(id: ItemId | null): void {
    if (!this.needGuest()) return;
    this.audio.click();
    this.pendingSnack = this.pendingSnack === id ? undefined : id;
    this.trySubmit();
  }

  private pickKaraoke(): void {
    const bar = this.activeBar();
    if (!bar?.hasKaraoke || !this.needGuest()) return;
    const busy = this.karaokeBusy();
    if (busy > 0 && !this.pendingKaraoke) {
      this.toast('🎤 Mic is busy', `Someone is singing — free in ${Math.ceil(busy)}s.`, 'info');
      this.audio.buzzer();
      return;
    }
    this.audio.click();
    this.pendingKaraoke = !this.pendingKaraoke;
    this.trySubmit();
  }

  private trySubmit(): void {
    this.trayKey = '';
    const c = this.currentCustomer();
    if (!c || !this.pendingDrink || this.pendingSnack === undefined) return;
    // A karaoke order isn't complete until the mic is picked too.
    if (c.order.karaoke && !this.pendingKaraoke) return;
    const r = this.sim.serveCustomer(c.barId, c.id, this.pendingDrink, this.pendingSnack, this.pendingKaraoke);
    if (r.ok && r.value.outcome === 'karaoke_busy') {
      this.toast('🎤 Mic is busy', 'Wait for the current singer to finish.', 'info');
      return;
    }
    this.selectedCustomer = null;
    this.resetPicks();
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

  /** Read-only status of the bars your staff are running tonight. */
  private renderOtherBars(): void {
    const st = this.sim.state;
    const night = st.night;
    if (!night) return;
    const others = st.barOrder.filter((id) => id !== st.playerBarId);
    this.otherBars.hidden = others.length === 0;
    const key = others.map((id) => `${id}:${st.bars[id].name}`).join('|');
    if (key !== this.otherKey) {
      this.otherKey = key;
      this.otherEls.clear();
      this.otherBars.replaceChildren(
        h('h4', null, 'Run by your staff'),
        ...others.map((id) => {
          const bar = st.bars[id];
          const closed = night.stats[id]?.closed ?? true;
          const line = h('small');
          const el = h(
            'div',
            { class: `other-bar ${closed ? 'closed' : ''}`, dataset: { bar: id } },
            h('b', null, bar.name),
            closed ? h('small', null, '🌑 Closed — no staff') : line,
          );
          this.otherEls.set(id, { el, line });
          return el;
        }),
      );
    }
    for (const id of others) {
      const t = this.otherEls.get(id);
      const stats = night.stats[id];
      if (!t || !stats || stats.closed) continue;
      const waiting = night.customers.filter((c) => c.barId === id).length;
      const text = `👥${st.bars[id].staffIds.length} · ✅ ${stats.served} served · ⏳ ${waiting} waiting · ${yen(stats.revenue + stats.tips)}`;
      if (t.line.textContent !== text) t.line.textContent = text;
    }
  }

  /** Right-hand stock list: "N remaining" plus a bar that drains as the night goes on. */
  private renderStock(): void {
    const st = this.sim.state;
    const bar = this.activeBar();
    const night = st.night;
    if (!bar || !night) return;
    const items = [...DRINK_IDS, ...SNACK_IDS].filter((id) => canStock(bar.tier, id));
    const key = `${bar.id}|${bar.hasKaraoke}`;
    if (key !== this.stockKey) {
      this.stockKey = key;
      this.stockEls.clear();
      const row = (id: ItemId) => {
        const count = h('span', { class: 'sp-count' });
        const fill = h('i', { class: 'sp-fill' });
        const el = h(
          'div',
          { class: 'sp-row', dataset: { item: id } },
          img(itemIconUrl(id, 48), 'sp-icon'),
          h('div', { class: 'sp-main' }, h('div', { class: 'sp-line' }, h('b', null, ITEMS[id].name), count), h('div', { class: 'sp-bar' }, fill)),
        );
        this.stockEls.set(id, { el, count, fill });
        return el;
      };
      const children: HTMLElement[] = [
        h('h4', null, '🍹 Drinks'),
        ...items.filter((id) => ITEMS[id].kind === 'drink').map(row),
        h('h4', null, '🍢 Snacks'),
        ...items.filter((id) => ITEMS[id].kind === 'snack').map(row),
      ];
      if (bar.hasKaraoke) {
        const count = h('span', { class: 'sp-count' });
        const fill = h('i', { class: 'sp-fill' });
        const el = h(
          'div',
          { class: 'sp-row karaoke' },
          img(karaokeIconUrl(48), 'sp-icon'),
          h('div', { class: 'sp-main' }, h('div', { class: 'sp-line' }, h('b', null, 'Karaoke'), count), h('div', { class: 'sp-bar' }, fill)),
        );
        this.stockEls.set('karaoke', { el, count, fill });
        children.push(h('h4', null, '🎤 Karaoke'), el);
      }
      this.stockPanel.replaceChildren(...children);
    }
    const start = night.startStock[bar.id] ?? {};
    for (const id of items) {
      const t = this.stockEls.get(id);
      if (!t) continue;
      const qty = bar.inventory[id] ?? 0;
      const frac = qty / Math.max(1, start[id] ?? 0, qty);
      const text = qty === 0 ? 'Sold out' : `${qty} remaining`;
      if (t.count.textContent !== text) {
        t.count.textContent = text;
        t.count.dataset.n = String(qty); // compact count on phones
      }
      t.fill.style.transform = `scaleX(${frac.toFixed(3)})`;
      t.el.classList.toggle('low', qty > 0 && (qty <= 3 || frac < 0.25));
      t.el.classList.toggle('out', qty === 0);
    }
    const k = this.stockEls.get('karaoke');
    if (k) {
      const busy = this.karaokeBusy();
      const text = busy > 0 ? `In use · ${Math.ceil(busy)}s` : 'Free';
      if (k.count.textContent !== text) {
        k.count.textContent = text;
        k.count.dataset.n = busy > 0 ? `${Math.ceil(busy)}s` : 'free';
      }
      k.fill.style.transform = `scaleX(${(busy > 0 ? 1 - busy / BALANCE.karaokeSessionSec : 1).toFixed(3)})`;
      k.el.classList.toggle('busy', busy > 0);
    }
  }

  private renderTray(): void {
    const bar = this.activeBar();
    if (!bar) return;
    const c = this.currentCustomer();
    const busy = Math.ceil(this.karaokeBusy());
    const key = `${bar.id}|${JSON.stringify(bar.inventory)}|${this.pendingDrink}|${String(this.pendingSnack)}|${this.pendingKaraoke}|${c?.id ?? ''}|${busy}|${this.customersHere().length > 0}`;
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
    const extras: HTMLElement[] = [
      h('button', { class: `tray-btn none ${this.pendingSnack === null ? 'sel' : ''}`, type: 'button', title: 'No snack (Space)', onclick: () => this.pickSnack(null) }, h('span', { class: 'none-icon' }, '🚫'), h('kbd', null, '␣')),
    ];
    if (bar.hasKaraoke) {
      extras.push(
        h(
          'button',
          {
            class: `tray-btn karaoke ${this.pendingKaraoke ? 'sel' : ''} ${busy > 0 ? 'busy' : ''}`,
            type: 'button',
            dataset: { item: 'karaoke' },
            title: busy > 0 ? `Karaoke in use (${busy}s)` : 'Karaoke (K)',
            onclick: () => this.pickKaraoke(),
          },
          img(karaokeIconUrl(72), 'tray-icon'),
          h('kbd', null, 'K'),
          busy > 0 ? h('span', { class: 'qty' }, `${busy}s`) : null,
        ),
      );
    }
    this.tray.replaceChildren(
      h('div', { class: 'tray-row' }, h('span', { class: 'tray-label' }, 'Drinks'), ...drinks.map((id, i) => btn(id, DRINK_KEYS[i], 'drink'))),
      h('div', { class: 'tray-row' }, h('span', { class: 'tray-label' }, 'Snacks'), ...snacks.map((id, i) => btn(id, SNACK_KEYS[i], 'snack')), ...extras),
    );
    const missing = c?.order.unstockedItem ?? null;
    if (c && missing && (this.activeBar()?.inventory[missing] ?? 0) === 0) {
      const a = ARCHETYPES[c.archetypeId];
      this.trayStatus.replaceChildren(
        h('b', { class: 'unstocked-msg' }, `🛒 ${a.name} wants ${ITEMS[missing].name}`),
        h('i', null, ' — you have none! Stock it tomorrow so they stay.'),
      );
    } else if (c) {
      const a = ARCHETYPES[c.archetypeId];
      const parts: (Node | string)[] = [
        h('b', null, `${a.moodCue} ${a.name}`),
        ' — ',
        this.pendingDrink ? h('span', null, ITEMS[this.pendingDrink].name) : h('i', null, 'pick a drink'),
        ' + ',
        this.pendingSnack === undefined ? h('i', null, 'snack or 🚫') : h('span', null, this.pendingSnack ? ITEMS[this.pendingSnack].name : 'no snack'),
      ];
      if (c.order.karaoke || this.pendingKaraoke) {
        parts.push(' + ', this.pendingKaraoke ? h('span', null, '🎤 karaoke') : busy > 0 ? h('i', null, `🎤 mic free in ${busy}s`) : h('i', null, '🎤 karaoke'));
      }
      this.trayStatus.replaceChildren(...parts);
    } else if (this.customersHere().length) {
      this.trayStatus.replaceChildren(h('b', null, '👆 Tap a guest to see their order'), h('i', null, ' — who has waited longest?'));
    } else this.trayStatus.replaceChildren(h('i', null, 'Waiting for guests… ✨'));
  }

  private renderBubbles(): void {
    const list = this.customersHere();
    const seen = new Set<string>();
    for (const c of list) {
      const pos = this.stage.project(c.id);
      if (!pos) continue;
      seen.add(c.id);
      const revealed = this.revealed.has(c.id);
      let b = this.bubbles.get(c.id);
      if (b && b.revealed !== revealed) {
        b.el.remove();
        this.bubbles.delete(c.id);
        b = undefined;
      }
      if (!b) {
        b = this.makeBubble(c, revealed);
        this.bubbleLayer.append(b.el);
        this.bubbles.set(c.id, b);
      }
      const frac = Math.max(0, c.patience / c.maxPatience);
      b.ring.style.setProperty('--p', `${(frac * 100).toFixed(1)}%`);
      // Only a late, subtle sweat cue: spotting the most impatient guest is the player's call.
      b.el.classList.toggle('low', frac < 0.25);
      b.el.classList.toggle('sel', c.id === this.selectedCustomer);
      // Sit the bubble (and its 8px tail) right on top of the portrait frame, never over the face.
      const s = pos.scale < 1 ? 0.82 : 1;
      b.el.style.transformOrigin = '50% 100%';
      b.el.style.transform = `translate(${pos.x.toFixed(1)}px, ${(pos.y - 9 * s).toFixed(1)}px) translate(-50%, -100%) scale(${s})`;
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

  private makeBubble(c: Customer, revealed: boolean): Bubble {
    const a = ARCHETYPES[c.archetypeId];
    const ring = h('div', { class: 'patience' });
    const data = { customer: c.id, drink: c.order.drinkId, snack: c.order.snackId ?? '', karaoke: c.order.karaoke ? '1' : '' };
    if (!revealed) {
      const el = h(
        'button',
        { class: 'bubble hidden-order', type: 'button', title: `${a.name} — tap to take their order`, dataset: data, onclick: () => this.selectCustomer(c.id) },
        h('span', { class: 'cue' }, a.moodCue),
        h('span', { class: 'ask' }, '?'),
      );
      return { el, ring, revealed };
    }
    const icons = h(
      'div',
      { class: 'order' },
      img(itemIconUrl(c.order.drinkId, 72), 'order-icon', ITEMS[c.order.drinkId].name),
      c.order.snackId ? h('span', { class: 'plus' }, '+') : null,
      c.order.snackId ? img(itemIconUrl(c.order.snackId, 72), 'order-icon', ITEMS[c.order.snackId].name) : null,
      c.order.karaoke ? h('span', { class: 'plus' }, '+') : null,
      c.order.karaoke ? img(karaokeIconUrl(72), 'order-icon', 'Karaoke') : null,
    );
    const tiers = h(
      'div',
      { class: 'order-tiers' },
      h('span', { style: `--c:${TIER_COLORS[c.hint.drinkTier]}` }, tierPips(c.hint.drinkTier)),
      c.hint.snackTier ? h('span', { style: `--c:${TIER_COLORS[c.hint.snackTier]}` }, tierPips(c.hint.snackTier)) : null,
    );
    const missing = c.order.unstockedItem;
    const el = h(
      'button',
      { class: `bubble ${missing ? 'unstocked' : ''}`, type: 'button', title: a.name, dataset: data, onclick: () => this.selectCustomer(c.id) },
      ring,
      h('span', { class: 'cue' }, a.moodCue),
      icons,
      missing ? h('span', { class: 'unstocked-tag' }, '🛒 Out of stock') : tiers,
    );
    return { el, ring, revealed };
  }

  private renderNight(): void {
    const st = this.sim.state;
    const night = st.night;
    if (!night) return;
    const frac = night.timeRemaining / night.durationSec;
    this.timerFill.style.transform = `scaleX(${frac})`;
    this.timerText.textContent = night.timeRemaining <= BALANCE.lastCallSec ? `Last call! ${night.timeRemaining.toFixed(0)}s` : `🌙 ${Math.ceil(night.timeRemaining)}s`;
    this.comboEl.textContent = st.combo > 0 ? `Combo ×${st.combo}` : 'Combo';
    const tipPct = Math.round(tipChance(st) * 100);
    const tipText = st.fever.active ? '💰 Tips guaranteed!' : `💰 Tip chance ${tipPct}%`;
    if (this.tipEl.textContent !== tipText) {
      this.tipEl.textContent = tipText;
      this.tipEl.classList.toggle('hot', st.fever.active || tipPct >= 60);
    }
    const segs = this.feverMeter.children;
    for (let i = 0; i < segs.length; i++) segs[i].classList.toggle('on', st.fever.active || i < st.fever.streak);
    this.feverMeter.classList.toggle('active', st.fever.active);
    this.feverMeter.dataset.label = st.fever.active ? `FEVER ${st.fever.remaining.toFixed(1)}s` : 'Fever';
    document.body.classList.toggle('fever', st.fever.active);
    this.audio.fever = st.fever.active;
    this.renderOtherBars();
    this.renderStock();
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
    const name = h('input', { class: 'name-input', maxLength: BALANCE.maxBarNameLength, placeholder: DISTRICT_SLOTS[0].defaultName, value: '' });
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
    // Logo: re-measure once the bundled display font is ready so letter spacing is exact.
    const logo = h('h1', { class: 'title-logo' }, buildLogo());
    void document.fonts?.load(`400 118px ${LOGO_FONT}`).then(() => logo.replaceChildren(buildLogo()));
    const card = this.modal(
      'title-modal',
      h('div', { class: 'title-faces' }, ...faces),
      h('p', { class: 'tagline' }, 'Based on a real Nichome Story'),
      h('label', { class: 'field' }, h('span', null, 'Name your first bar'), name),
      h('button', { class: 'cta', type: 'button', onclick: start }, '✨ Open the doors'),
      h(
        'ul',
        { class: 'how' },
        h('li', null, '🌆 Before opening: stock drinks & snacks, hire staff, buy new lots and karaoke.'),
        h('li', null, '🙋 You work one bar alone. Every other bar needs staff — their skill decides how it does.'),
        h('li', null, '🌙 Night: tap a guest to see their order, then tap the drink + snack (keys 1–7, Q–T, Space, K).'),
        h('li', null, '💰 Keep a combo going: every perfect serve in a row makes tips more likely.'),
        h('li', null, '🌈 5 perfect serves in a row = Rainbow Fever (every guest tips, double size).'),
        h('li', null, `🏮 Rent is due every ${BALANCE.rentPeriodDays} days. Own all ${DISTRICT_SLOTS.length} lots for a full week to win.`),
      ),
    );
    // Browsers only allow sound after a click/tap/key, so the title opens on an arcade-style
    // "TAP TO START" gate: that first gesture starts the disco theme, then the menu card appears.
    const gated = this.audio.status().state !== 'running';
    const screen = h('div', { class: `title-screen ${gated ? 'gated' : ''}` });
    const pressStart = h('button', { class: 'press-start', type: 'button' }, h('span', null, '▶ TAP TO START'), h('small', null, '🎵 sound on · click, tap or press any key'));
    const openGate = (e?: Event) => {
      if (!screen.classList.contains('gated')) return;
      e?.preventDefault();
      this.audio.unlock();
      screen.classList.remove('gated');
      window.removeEventListener('keydown', onKey);
      // Focus the name field so Enter starts the game right away.
      requestAnimationFrame(() => name.focus({ preventScroll: true }));
    };
    const onKey = (e: KeyboardEvent) => {
      if (!screen.isConnected) return window.removeEventListener('keydown', onKey);
      openGate(e);
    };
    if (gated) {
      window.addEventListener('keydown', onKey);
      screen.addEventListener('pointerdown', (e) => openGate(e));
      // If the browser lets this site autoplay, the music is already playing: skip the gate.
      this.audio.onRunning(() => {
        if (!screen.classList.contains('gated')) return;
        screen.classList.remove('gated');
        window.removeEventListener('keydown', onKey);
      });
    }
    screen.append(titleBackdrop(), h('div', { class: 'title-stack' }, logo, pressStart, card));
    return screen;
  }

  /** Day 1: the starter bar opens with nothing on the shelves. Point the player at the Stock tab. */
  private emptyShelvesModal(): HTMLElement {
    const st = this.sim.state;
    const barId = st.barOrder[0];
    const bar = barId ? st.bars[barId] : null;
    const buy = () => {
      this.nextModal(); // shows anything queued behind this one, else closes
      if (!barId) return;
      this.setView('manage');
      this.selectLot(barId);
      this.openDrawer('stock');
    };
    return this.modal(
      'shelves-modal',
      h('div', { class: 'shelves-art', 'aria-hidden': 'true' }, '🍺', '📦', '🍡'),
      h('h2', null, 'Your shelves are empty!'),
      h(
        'p',
        null,
        h('b', null, bar?.name ?? 'Your bar'),
        ' has no drinks or snacks yet — every order would fail. Buy some stock before opening tonight.',
      ),
      h('p', { class: 'hint' }, '💡 Nothing carries over: drinks and snacks left unsold at closing are thrown out. Restock every morning, and don’t over-buy!'),
      h('button', { class: 'cta', type: 'button', onclick: buy }, '📦 Buy stock now'),
    );
  }

  private nightReportModal(r: NightReport): HTMLElement {
    const rows = r.bars.map((b) =>
      b.closed
        ? h('tr', { class: 'closed' }, h('td', null, b.name), h('td', { colspan: '5' }, '🌑 Closed — no staff'))
        : h(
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
      askedLine(r.bars.map((b) => b.asked)),
      soldWastedSummary(r),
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
    this.dayEl.textContent = `Day ${st.day} · ${isNight ? 'Open 🌙' : 'Prep 🌆'}`;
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
      // Don't rebuild the manager while a bar name is being typed (it would steal focus).
      const editing = document.activeElement instanceof HTMLInputElement && this.morning.contains(document.activeElement);
      if (this.morningDirty && !editing) {
        this.morningDirty = false;
        this.renderMorning();
      }
      this.updateLotLabel();
    } else if (isNight) this.renderNight();
  }
}

/** Pink sky behind the title: big rainbow arc, soft clouds and twinkling stars (deterministic layout). */
function titleBackdrop(): HTMLElement {
  const stars: HTMLElement[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 44; i++) {
    const size = i % 3 === 0 ? 26 + rnd() * 30 : 14 + rnd() * 26;
    const star = h('span', { class: `tb-star ${i % 3 === 0 ? 'gold' : i % 3 === 1 ? 'white' : 'pink'}` });
    star.style.left = `${(rnd() * 100).toFixed(1)}%`;
    star.style.top = `${(rnd() * 100).toFixed(1)}%`;
    star.style.width = star.style.height = `${size.toFixed(0)}px`;
    star.style.animationDelay = `${(-rnd() * 3).toFixed(2)}s`;
    star.style.animationDuration = `${(1.6 + rnd() * 2.2).toFixed(2)}s`;
    stars.push(star);
  }
  const backdrop = h(
    'div',
    { class: 'title-backdrop', 'aria-hidden': 'true' },
    h('div', { class: 'tb-rainbow' }),
    h('div', { class: 'tb-cloud c1' }),
    h('div', { class: 'tb-cloud c2' }),
    h('div', { class: 'tb-cloud c3' }),
    ...stars,
  );
  bounceStars(backdrop, rnd);
  return backdrop;
}

/** Big chunky stars that fall, bounce off the floor and walls, and spin — runs until the title closes. */
function bounceStars(host: HTMLElement, rnd: () => number): void {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const COLORS = ['#ffe23a', '#ff7ad0', '#7de8ff', '#b48cff', '#7dff9a', '#ffb04a'];
  const GRAVITY = 1400; // px/s²
  const balls = Array.from({ length: 9 }, (_, i) => {
    const size = 34 + rnd() * 40;
    const el = h('span', { class: 'tb-bouncer' });
    el.style.width = el.style.height = `${size.toFixed(0)}px`;
    el.style.background = COLORS[i % COLORS.length];
    el.style.filter = `drop-shadow(0 0 8px ${COLORS[i % COLORS.length]})`;
    host.append(el);
    return {
      el,
      size,
      x: rnd() * 0.9,
      y: rnd() * 0.5,
      vx: (rnd() < 0.5 ? -1 : 1) * (90 + rnd() * 160),
      vy: -rnd() * 300,
      // Every star bounces back up to its own height, so they never settle.
      bounceV: 700 + rnd() * 450,
      rot: rnd() * 360,
      spin: (rnd() - 0.5) * 360,
      init: false,
    };
  });
  let last = performance.now();
  const step = (now: number) => {
    if (!host.isConnected) return; // title closed: stop animating
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const W = host.clientWidth || window.innerWidth;
    const H = host.clientHeight || window.innerHeight;
    for (const b of balls) {
      if (!b.init) {
        b.x *= W;
        b.y *= H;
        b.init = true;
      }
      b.vy += GRAVITY * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += b.spin * dt;
      if (b.y + b.size > H) {
        b.y = H - b.size;
        b.vy = -b.bounceV;
        b.spin = -b.spin * 0.8 + (b.vx > 0 ? 120 : -120);
      }
      if (b.x < 0) {
        b.x = 0;
        b.vx = Math.abs(b.vx);
      } else if (b.x + b.size > W) {
        b.x = W - b.size;
        b.vx = -Math.abs(b.vx);
      }
      // Squash a little right at the floor.
      const squash = b.y + b.size > H - 6 ? 0.8 : 1;
      b.el.style.transform = `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px) rotate(${b.rot.toFixed(1)}deg) scale(${(2 - squash).toFixed(2)}, ${squash})`;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * Night wrap-up: what sold and what was thrown out at close, item by item, with totals
 * (sold = menu price earned; wasted = what the leftovers cost to buy). Null if nothing was stocked.
 */
function soldWastedSummary(r: NightReport): HTMLElement | null {
  const sold: Partial<Record<ItemId, number>> = {};
  const wasted: Partial<Record<ItemId, number>> = {};
  for (const b of r.bars) {
    for (const [id, n] of Object.entries(b.sold) as [ItemId, number][]) sold[id] = (sold[id] ?? 0) + n;
    for (const [id, n] of Object.entries(b.wasted) as [ItemId, number][]) wasted[id] = (wasted[id] ?? 0) + n;
  }
  const ids = [...DRINK_IDS, ...SNACK_IDS].filter((id) => (sold[id] ?? 0) > 0 || (wasted[id] ?? 0) > 0);
  if (!ids.length) return null;
  let soldUnits = 0;
  let soldValue = 0;
  let wastedUnits = 0;
  const rows = ids.map((id) => {
    const s = sold[id] ?? 0;
    const w = wasted[id] ?? 0;
    soldUnits += s;
    soldValue += s * ITEMS[id].price;
    wastedUnits += w;
    return h(
      'tr',
      null,
      h('td', null, img(itemIconUrl(id), 'sw-icon'), ITEMS[id].name),
      h('td', { class: 'sw-sold' }, s ? `×${s}` : '—', s ? h('small', null, yen(s * ITEMS[id].price)) : null),
      h('td', { class: w ? 'sw-wasted' : '' }, w ? `×${w}` : '—', w ? h('small', null, `-${yen(w * ITEMS[id].unitCost)}`) : null),
    );
  });
  return h(
    'div',
    { class: 'sold-wasted' },
    h('h3', null, '📦 Stock tonight'),
    h(
      'table',
      { class: 'report sw-table' },
      h('thead', null, h('tr', null, h('th', null, 'Item'), h('th', null, 'Sold'), h('th', null, 'Thrown out'))),
      h('tbody', null, ...rows),
      h(
        'tfoot',
        null,
        h(
          'tr',
          null,
          h('td', null, 'Total'),
          h('td', { class: 'sw-sold' }, `×${soldUnits}`, h('small', null, yen(soldValue))),
          h('td', { class: wastedUnits ? 'sw-wasted' : '' }, `×${wastedUnits}`, h('small', null, wastedUnits ? `-${yen(r.totalWastedCost)}` : yen(0))),
        ),
      ),
    ),
    wastedUnits
      ? h('p', { class: 'wasted-line' }, `🗑️ ${wastedUnits} unsold item${wastedUnits === 1 ? '' : 's'} thrown out — ${yen(r.totalWastedCost)} of stock wasted. Buy a little less tomorrow?`)
      : h('p', { class: 'sw-clean' }, '✨ Sold out clean — nothing wasted!'),
  );
}

/** "🛒 Guests asked for: Sake ×2 · Sushi" — items you didn't carry, summed across bars; null if none. */
function askedLine(asks: readonly Partial<Record<ItemId, number>>[]): HTMLElement | null {
  const total: Partial<Record<ItemId, number>> = {};
  for (const a of asks) for (const [id, n] of Object.entries(a) as [ItemId, number][]) total[id] = (total[id] ?? 0) + n;
  const entries = (Object.entries(total) as [ItemId, number][]).sort((x, y) => y[1] - x[1]);
  if (!entries.length) return null;
  return h(
    'p',
    { class: 'asked-line' },
    h('b', null, '🛒 Guests asked for: '),
    entries.map(([id, n]) => `${ITEMS[id].name}${n > 1 ? ` ×${n}` : ''}`).join(' · '),
    ' — you had none. Stock them and they’ll stay!',
  );
}
