import { expect, test, type Page } from '@playwright/test';

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== 'desktop-chrome', 'sim checks run once on desktop');
});

async function boot(page: Page, seed = 7) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('/');
  await page.waitForFunction(() => Boolean(window.__GAME__) && (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 3);
  await page.evaluate((s) => {
    window.__GAME__!.setRealtime(false);
    window.__GAME__!.newGame(s);
  }, seed);
  return errors;
}

test('morning: starter bar, lot purchase with custom name, tier-gated restock, staff', async ({ page }) => {
  const errors = await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    const start = g.getState();
    const cocktail = g.restock('lot-01', 'cocktail', 5);
    const beer = g.restock('lot-01', 'beer', 10);
    const tooPricey = g.buyBar('lot-05', 'Prism');
    const cantAfford = g.buyBar('lot-02', 'Too soon'); // ¥50,000 savings can't cover a ¥120,000 lot
    g.setCash(200_000);
    const bought = g.buyBar('lot-02', '  Glitter\n Nook  ');
    const cand = g.listCandidates();
    const vet = cand.find((c) => c.level === 'veteran')!;
    const hire = g.hireStaff(vet.id);
    const playerBarRefused = g.assignStaff('lot-01', vet.id); // you work your bar alone
    const assign = g.assignStaff('lot-02', vet.id);
    const cand2 = g.listCandidates().find((c) => c.level === 'rookie')!;
    g.hireStaff(cand2.id);
    const full = g.assignStaff('lot-02', cand2.id);
    return { start, cocktail, beer, tooPricey, cantAfford, bought, hire, playerBarRefused, assign, full, after: g.getState() };
  });
  expect(r.start).toMatchObject({ phase: 'MORNING', day: 1, daysUntilRent: 6, totalWeeklyRent: 40000, activeBarId: 'lot-01', playerBarId: 'lot-01' });
  expect(r.start.ownedBars).toHaveLength(1);
  expect(r.cocktail.ok).toBe(false); // mid-tier drink at a tiny bar
  expect(r.beer).toMatchObject({ ok: true, value: { cost: 1580, stock: 10 } });
  expect(r.tooPricey.ok).toBe(false);
  expect(r.start.cash).toBe(50000);
  expect(r.cantAfford.ok).toBe(false);
  expect(r.bought).toMatchObject({ ok: true, value: { barId: 'lot-02', name: 'Glitter Nook' } });
  expect(r.playerBarRefused.ok).toBe(false);
  expect(r.hire.ok && r.assign.ok).toBe(true);
  expect(r.full.ok).toBe(false); // tiny bar has one staff slot
  expect(r.after.totalWeeklyRent).toBe(80000);
  expect(r.after.milestones).toEqual(expect.arrayContaining(['opening', 'first_expansion', 'first_hire']));
  expect(errors).toEqual([]);
});

test('night: correct serve pays, wrong serve resets combo, 5-streak triggers Rainbow Fever', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    for (const id of ['beer', 'chuhai', 'sake']) g.restock('lot-01', id, 40);
    for (const id of ['edamame', 'chips']) g.restock('lot-01', id, 30);
    g.startNight();
    const cash0 = g.getState().cash;
    const results: { outcome: string; combo: number; fever: boolean }[] = [];
    let wrong: unknown = null;
    for (let guard = 0; guard < 400 && results.length < 6; guard++) {
      g.tick(0.5);
      for (const c of g.getCustomers('lot-01')) {
        if (results.length >= 6) break;
        if (c.order.karaoke) continue; // no machine here: they leave on their own
        const res = g.serveCustomer('lot-01', c.id, c.order.drinkId, c.order.snackId);
        if (res.ok) results.push({ outcome: res.value.outcome, combo: res.value.combo, fever: g.getState().fever.active });
      }
    }
    const feverAfter5 = g.getState().fever;
    for (let guard = 0; guard < 200 && !wrong; guard++) {
      g.tick(0.5);
      const c = g.getCustomers('lot-01').find((x) => !x.order.karaoke);
      if (c) wrong = g.serveCustomer('lot-01', c.id, c.order.drinkId === 'beer' ? 'chuhai' : 'beer', c.order.snackId);
    }
    const invalid = g.serveCustomer('lot-01', 'c-nope', 'beer', null);
    return { cash0, results, feverAfter5, wrong, invalid, state: g.getState() };
  });
  expect(r.results.slice(0, 5).every((x) => x.outcome === 'served')).toBe(true);
  expect(r.results[4].combo).toBe(5);
  expect(r.feverAfter5.active).toBe(true);
  expect(r.state.cash).toBeGreaterThan(r.cash0);
  expect(r.wrong).toMatchObject({ ok: true, value: { outcome: 'wrong_order', revenue: 0 } });
  expect(r.state.combo).toBe(0);
  expect(r.invalid.ok).toBe(false);
});

test('night: out-of-stock serve earns nothing (unsold stock is wasted at close)', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    // One small opening order, then never again: stock must run out (leftovers are thrown out at close).
    for (const id of ['beer', 'chuhai']) g.restock('lot-01', id, 12);
    for (const id of ['edamame', 'chips']) g.restock('lot-01', id, 6);
    const served: number[] = [];
    for (let night = 0; night < 4; night++) {
      g.startNight();
      for (let i = 0; i < 400 && g.getState().phase === 'NIGHT'; i++) {
        g.tick(0.25);
        for (const c of g.getCustomers('lot-01')) {
          if (c.order.karaoke) continue;
          const res = g.serveCustomer('lot-01', c.id, c.order.drinkId, c.order.snackId);
          if (res.ok && res.value.outcome === 'out_of_stock') return { res, served, inventory: g.snapshot().bars['lot-01'].inventory };
        }
      }
      if (g.getState().phase === 'NIGHT') g.endNight();
      served.push(g.getState().lastNightReport!.bars[0].served);
    }
    return { res: null, served, inventory: null };
  });
  console.log('served per night before stock-out:', r.served, 'inventory at stock-out:', r.inventory);
  expect(r.res).toMatchObject({ ok: true, value: { outcome: 'out_of_stock', revenue: 0, tip: 0 } });
});

test('staff run your other bars on their own; the player works one bar alone', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    g.setCash(1_000_000);
    g.buyBar('lot-02', 'Staffed');
    g.buyBar('lot-03', 'Dark');
    const vet = g.listCandidates().find((c) => c.level === 'veteran')!;
    g.hireStaff(vet.id);
    g.assignStaff('lot-02', vet.id);
    for (const bar of ['lot-01', 'lot-02', 'lot-03']) for (const id of ['beer', 'chuhai', 'sake', 'edamame', 'chips']) g.restock(bar, id, 30);
    g.startNight();
    g.tick(5);
    const mid = g.getState();
    const staffBarGuest = g.getCustomers('lot-02')[0];
    const notYourBar = staffBarGuest ? g.serveCustomer('lot-02', staffBarGuest.id, staffBarGuest.order.drinkId, staffBarGuest.order.snackId) : null;
    const darkGuests = g.getCustomers('lot-03').length;
    g.tick(60); // whole night; auto-ends
    return { mid, notYourBar, darkGuests, state: g.getState() };
  });
  const bars = Object.fromEntries(r.state.lastNightReport!.bars.map((b) => [b.barId, b]));
  expect(r.mid).toMatchObject({ phase: 'NIGHT', playerBarId: 'lot-01', activeBarId: 'lot-01' });
  expect(r.mid.night!.closedBars).toEqual(['lot-03']);
  expect(r.notYourBar?.ok).toBe(false);
  expect(r.darkGuests).toBe(0);
  expect(r.state).toMatchObject({ phase: 'MORNING', day: 2, daysUntilRent: 5 });
  expect(bars['lot-02'].servedByStaff).toBeGreaterThan(3);
  expect(bars['lot-02'].wages).toBe(16000);
  expect(bars['lot-01'].servedByStaff).toBe(0);
  expect(bars['lot-03']).toMatchObject({ closed: true, served: 0, wages: 0 });
});

test('switching your bar sends its staff back to the roster', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    g.setCash(1_000_000);
    g.buyBar('lot-02', 'Other');
    const c = g.listCandidates()[0];
    g.hireStaff(c.id);
    g.assignStaff('lot-02', c.id);
    const sw = g.setPlayerBar('lot-02');
    return { sw, state: g.getState(), roster: g.listRoster() };
  });
  expect(r.sw.ok).toBe(true);
  expect(r.state.playerBarId).toBe('lot-02');
  expect(r.state.ownedBars.find((b) => b.id === 'lot-02')!.staffIds).toEqual([]);
  expect(r.roster[0].assignedBarId).toBeNull();
});

test('karaoke: guests without a machine walk out; with one they pay the session fee and the mic gets busy', async ({ page }) => {
  await boot(page, 11);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    g.setCash(2_000_000);
    const restockAll = () => { for (const id of ['beer', 'chuhai', 'sake', 'edamame', 'chips']) g.restock('lot-01', id, 200); };
    restockAll();
    // Night 1: no machine. Any karaoke-seeker leaves without being served.
    g.startNight();
    let sawSeeker = false;
    for (let i = 0; i < 240 && g.getState().phase === 'NIGHT'; i++) {
      g.tick(0.25);
      if (g.getCustomers('lot-01').some((c) => c.order.karaoke)) sawSeeker = true;
    }
    if (g.getState().phase === 'NIGHT') g.endNight();
    const buy = g.buyKaraoke('lot-01');
    const again = g.buyKaraoke('lot-01');
    // Later nights: serve the first karaoke order we see.
    let served: { revenue: number; busy: number } | null = null;
    for (let night = 0; night < 6 && !served; night++) {
      restockAll(); // shelves start empty every day
      g.startNight();
      for (let i = 0; i < 240 && !served && g.getState().phase === 'NIGHT'; i++) {
        g.tick(0.25);
        const c = g.getCustomers('lot-01').find((x) => x.order.karaoke);
        if (!c) continue;
        const res = g.serveCustomer('lot-01', c.id, c.order.drinkId, c.order.snackId, true);
        if (res.ok && res.value.outcome === 'served') served = { revenue: res.value.revenue, busy: g.getState().night!.karaokeBusy['lot-01'] };
      }
      if (g.getState().phase === 'NIGHT') g.endNight();
      if (g.getState().phase === 'RENT_CHECK') g.continueAfterRent();
    }
    return { sawSeeker, buy, again, served };
  });
  expect(r.sawSeeker).toBe(true);
  expect(r.buy).toMatchObject({ ok: true, value: { cost: 150000 } });
  expect(r.again.ok).toBe(false);
  expect(r.served).not.toBeNull();
  expect(r.served!.revenue).toBeGreaterThanOrEqual(8000);
  expect(r.served!.busy).toBeGreaterThan(9);
});

test('7-day rent: paid -> RENT_CHECK -> day 8; bankruptcy -> GAME_OVER', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    const seen: number[] = [];
    for (let d = 1; d <= 7; d++) {
      seen.push(g.getState().daysUntilRent);
      g.startNight();
      g.endNight();
    }
    const atRent = g.getState();
    g.continueAfterRent();
    const day8 = g.getState();

    g.newGame(7);
    g.setCash(170_000);
    g.buyBar('lot-02', 'Debt Trap'); // 170k - 120k = 50k, rent 80k/week, no sales
    for (let d = 1; d <= 7; d++) {
      g.startNight();
      g.endNight();
    }
    return { seen, atRent, day8, broke: g.getState() };
  });
  expect(r.seen).toEqual([6, 5, 4, 3, 2, 1, 0]);
  expect(r.atRent.phase).toBe('RENT_CHECK');
  expect(r.atRent.lastRentReport).toMatchObject({ day: 7, amount: 40000, outcome: 'paid' });
  expect(r.day8).toMatchObject({ phase: 'MORNING', day: 8, daysUntilRent: 6 });
  expect(r.broke.phase).toBe('GAME_OVER');
  expect(r.broke.cash).toBeLessThan(0);
});

test('victory: own every lot and survive a full rent week', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    g.setCash(20_000_000);
    for (const slot of g.listSlots()) if (!slot.owned) g.buyBar(slot.id, `Bar ${slot.id}`);
    const owned = g.getState();
    const total = g.listSlots().length;
    const floorBars = g.listSlots().filter((sl) => sl.tier === 'floor').length;
    for (let d = 1; d <= 7; d++) {
      g.startNight();
      g.endNight();
    }
    return { owned, total, floorBars, end: g.getState() };
  });
  expect(r.total).toBe(17);
  expect(r.floorBars).toBe(8);
  expect(r.owned.ownedBars).toHaveLength(r.total);
  expect(r.owned.milestones).toEqual(expect.arrayContaining(['half_town', 'district_legend']));
  expect(r.end.phase).toBe('VICTORY');
  expect(r.end.lastRentReport!.outcome).toBe('victory');
});

test('deterministic: same seed, same customers', async ({ page }) => {
  await boot(page);
  const [a, b] = await page.evaluate(() => {
    const g = window.__GAME__!;
    const run = () => {
      g.newGame(99);
      g.startNight();
      g.tick(12);
      return g.getCustomers().map((c) => `${c.id}:${c.archetypeId}:${c.order.drinkId}:${c.order.snackId}`);
    };
    return [run(), run()];
  });
  expect(a.length).toBeGreaterThan(0);
  expect(a).toEqual(b);
});

test('new game starts with empty shelves; unsold stock is wasted at close', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    const start = { ...g.snapshot().bars['lot-01'].inventory };
    g.restock('lot-01', 'beer', 5);
    g.restock('lot-01', 'edamame', 50);
    g.startNight();
    g.endNight();
    const afterNight = { ...g.snapshot().bars['lot-01'].inventory };
    const report = g.getState().lastNightReport!;
    return { start, afterNight, wasted: report.bars[0].wasted, wastedCost: report.totalWastedCost };
  });
  expect(Object.values(r.start).reduce((a, b) => a + (b ?? 0), 0)).toBe(0);
  expect(Object.values(r.afterNight).reduce((a, b) => a + (b ?? 0), 0)).toBe(0);
  expect(r.wasted.edamame).toBe(50); // no customers were served
  expect(r.wastedCost).toBeGreaterThan(0);
});

test('bartender names: featured names show up, never duplicated in roster + pool', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    const featured = ['Shogo', 'Tomo', 'Tarou', 'Lukas', 'Ryo', 'Kelvin', 'Akira', 'Bruno', 'Santi'];
    const seen = new Set<string>();
    let dupes = 0;
    for (let seed = 1; seed <= 40; seed++) {
      g.newGame(seed);
      const names = g.listCandidates().map((c) => c.name);
      if (new Set(names).size !== names.length) dupes++;
      names.forEach((n) => seen.add(n));
    }
    return { featuredSeen: featured.filter((n) => seen.has(n)), dupes };
  });
  expect(r.featuredSeen).toHaveLength(9);
  expect(r.dupes).toBe(0);
});

test('orders come from the shelves; ~5% of guests ask for something you do not carry', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    g.setCash(10_000_000);
    // Stock only beer + edamame (topped up every morning), leaving chuhai/sake/chips empty.
    let total = 0;
    let unstocked = 0;
    let badNormal = 0;
    const seen = new Set<string>();
    for (let night = 0; night < 30; night++) {
      g.restock('lot-01', 'beer', 300);
      g.restock('lot-01', 'edamame', 300);
      g.startNight();
      for (let i = 0; i < 2000 && g.getState().phase === 'NIGHT'; i++) {
        g.tick(0.05);
        for (const c of g.getCustomers('lot-01')) {
          if (seen.has(c.id)) continue;
          seen.add(c.id);
          total++;
          if (c.order.wantsUnstocked) {
            unstocked++;
            if (!['chuhai', 'sake', 'chips'].includes(c.order.unstockedItem ?? '')) badNormal++;
          } else if (c.order.drinkId !== 'beer' || (c.order.snackId !== null && c.order.snackId !== 'edamame')) badNormal++;
        }
      }
      if (g.getState().phase === 'NIGHT') g.endNight();
      if (g.getState().phase === 'RENT_CHECK') g.continueAfterRent();
    }
    const asked = g.getState().lastNightReport;
    return { total, unstocked, badNormal, report: Boolean(asked) };
  });
  console.log(`guests ${r.total}, asked for unstocked ${r.unstocked} (${((100 * r.unstocked) / r.total).toFixed(1)}%)`);
  expect(r.badNormal).toBe(0);
  expect(r.unstocked / r.total).toBeGreaterThan(0.02);
  expect(r.unstocked / r.total).toBeLessThan(0.09);
});

test('tips: a higher combo makes a tip more likely; Rainbow Fever always tips', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    g.setCash(10_000_000);
    const low = { n: 0, tips: 0 };
    const high = { n: 0, tips: 0 };
    const fever = { n: 0, tips: 0 };
    for (let night = 0; night < 25; night++) {
      for (const id of ['beer', 'chuhai', 'sake', 'edamame', 'chips']) g.restock('lot-01', id, 200);
      g.startNight();
      for (let i = 0; i < 2000 && g.getState().phase === 'NIGHT'; i++) {
        g.tick(0.05);
        for (const c of g.getCustomers('lot-01')) {
          if (c.order.karaoke || c.order.wantsUnstocked) continue;
          const res = g.serveCustomer('lot-01', c.id, c.order.drinkId, c.order.snackId);
          if (!res.ok || res.value.outcome !== 'served') continue;
          const bucket = res.value.fever ? fever : res.value.combo <= 2 ? low : res.value.combo >= 9 ? high : null;
          if (!bucket) continue;
          bucket.n++;
          if (res.value.tip > 0) bucket.tips++;
        }
      }
      if (g.getState().phase === 'NIGHT') g.endNight();
      if (g.getState().phase === 'RENT_CHECK') g.continueAfterRent();
    }
    return { low, high, fever };
  });
  const rate = (b: { n: number; tips: number }) => b.tips / Math.max(1, b.n);
  console.log(`tip rate combo≤2 ${(rate(r.low) * 100).toFixed(0)}% (n=${r.low.n}), combo≥9 ${(rate(r.high) * 100).toFixed(0)}% (n=${r.high.n}), fever ${(rate(r.fever) * 100).toFixed(0)}% (n=${r.fever.n})`);
  expect(r.low.n).toBeGreaterThan(10);
  expect(r.high.n).toBeGreaterThan(10);
  expect(rate(r.high)).toBeGreaterThan(rate(r.low) + 0.25);
  expect(rate(r.fever)).toBe(1);
});

test('night report: per-item sold + thrown out adds up to what was stocked', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    const stocked: Record<string, number> = { beer: 6, chuhai: 6, sake: 6, edamame: 4, chips: 4 };
    for (const [id, n] of Object.entries(stocked)) g.restock('lot-01', id, n);
    g.startNight();
    for (let i = 0; i < 400 && g.getState().phase === 'NIGHT'; i++) {
      g.tick(0.25);
      for (const c of g.getCustomers('lot-01')) if (!c.order.karaoke) g.serveCustomer('lot-01', c.id, c.order.drinkId, c.order.snackId);
    }
    if (g.getState().phase === 'NIGHT') g.endNight();
    const bar = g.getState().lastNightReport!.bars[0];
    return { stocked, sold: bar.sold, wasted: bar.wasted };
  });
  const soldTotal = Object.values(r.sold).reduce((a, b) => a + (b ?? 0), 0);
  expect(soldTotal).toBeGreaterThan(0);
  for (const [id, n] of Object.entries(r.stocked)) {
    expect(((r.sold as Record<string, number>)[id] ?? 0) + ((r.wasted as Record<string, number>)[id] ?? 0)).toBe(n);
  }
});
