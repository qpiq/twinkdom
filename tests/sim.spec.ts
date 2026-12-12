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
    const gin = g.restock('lot-01', 'gin_tonic', 5);
    const beer = g.restock('lot-01', 'beer', 10);
    const tooPricey = g.buyBar('lot-05', 'Prism');
    const bought = g.buyBar('lot-02', '  Glitter\n Nook  ');
    const cand = g.listCandidates();
    const vet = cand.find((c) => c.level === 'veteran')!;
    const hire = g.hireStaff(vet.id);
    const assign = g.assignStaff('lot-01', vet.id);
    const cand2 = g.listCandidates().find((c) => c.level === 'rookie')!;
    g.hireStaff(cand2.id);
    const full = g.assignStaff('lot-01', cand2.id);
    return { start, gin, beer, tooPricey, bought, hire, assign, full, after: g.getState() };
  });
  expect(r.start).toMatchObject({ phase: 'MORNING', day: 1, daysUntilRent: 6, totalWeeklyRent: 40000, activeBarId: 'lot-01' });
  expect(r.start.ownedBars).toHaveLength(1);
  expect(r.gin.ok).toBe(false);
  expect(r.beer).toMatchObject({ ok: true, value: { cost: 2000, stock: 22 } });
  expect(r.tooPricey.ok).toBe(false);
  expect(r.bought).toMatchObject({ ok: true, value: { barId: 'lot-02', name: 'Glitter Nook' } });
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
    for (const id of ['chuhi', 'beer']) g.restock('lot-01', id, 40);
    for (const id of ['edamame', 'karaage']) g.restock('lot-01', id, 30);
    g.startNight();
    const cash0 = g.getState().cash;
    const results: { outcome: string; combo: number; fever: boolean }[] = [];
    let wrong: unknown = null;
    for (let guard = 0; guard < 400 && results.length < 6; guard++) {
      g.tick(0.5);
      for (const c of g.getCustomers('lot-01')) {
        if (results.length >= 6) break;
        const res = g.serveCustomer('lot-01', c.id, c.order.drinkId, c.order.snackId);
        if (res.ok) results.push({ outcome: res.value.outcome, combo: res.value.combo, fever: g.getState().fever.active });
      }
    }
    const feverAfter5 = g.getState().fever;
    for (let guard = 0; guard < 200 && !wrong; guard++) {
      g.tick(0.5);
      const c = g.getCustomers('lot-01')[0];
      if (c) wrong = g.serveCustomer('lot-01', c.id, c.order.drinkId === 'beer' ? 'chuhi' : 'beer', c.order.snackId);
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

test('night: out-of-stock serve earns nothing (no restock across nights)', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(() => {
    const g = window.__GAME__!;
    const served: number[] = [];
    for (let night = 0; night < 4; night++) {
      g.startNight();
      for (let i = 0; i < 400 && g.getState().phase === 'NIGHT'; i++) {
        g.tick(0.25);
        for (const c of g.getCustomers('lot-01')) {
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

test('staff auto-serve works without player clicks', async ({ page }) => {
  await boot(page);
  const report = await page.evaluate(() => {
    const g = window.__GAME__!;
    const vet = g.listCandidates().find((c) => c.level === 'veteran')!;
    g.hireStaff(vet.id);
    g.assignStaff('lot-01', vet.id);
    for (const id of ['chuhi', 'beer', 'edamame', 'karaage']) g.restock('lot-01', id, 30);
    g.startNight();
    g.tick(60); // whole night; auto-ends
    return { state: g.getState() };
  });
  const bar = report.state.lastNightReport!.bars[0];
  expect(report.state).toMatchObject({ phase: 'MORNING', day: 2, daysUntilRent: 5 });
  expect(bar.servedByStaff).toBeGreaterThan(3);
  expect(bar.wages).toBe(16000);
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
    for (let d = 1; d <= 7; d++) {
      g.startNight();
      g.endNight();
    }
    return { owned, end: g.getState() };
  });
  expect(r.owned.ownedBars).toHaveLength(9);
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
