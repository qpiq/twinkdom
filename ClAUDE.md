# CLAUDE.md

## Project Overview

Game Name: Twinkdom

A 2D/2.5D management tycoon and active clicker/serving game set in **Tokyo's gay bar district** (inspired by Shinjuku Ni-chōme).
- **Premise:** The protagonist is an immigrant entrepreneur who opens a tiny starter gay bar in Tokyo. By earning profits, managing stock and staff, and surviving weekly rent checks, the player expands across every available bar lot in the district until they own the entire gay town—without going bankrupt.
- **Win Condition:** Purchase/open a bar on every district slot and survive at least one full 7-day rent cycle owning the entire district.
- **Lose Condition:** Cash falls below `¥0` after the weekly Day-7 rent deduction (or cannot cover mandatory rent).
- **Aesthetic & Tone:** Cheerful, cute, warm, and proudly gay—featuring **realistic manga-style** character art of handsome and cute young guys, vibrant UI accents, **sparkles, rainbows**, and celebratory particle bursts.
- **Target Platform:** Web browser & **GitHub Pages** (`https://<username>.github.io/<repo>/`).

---

## Agent & Tooling Instructions (OpenCode + Three.js Skills)
- **Skill Loading:** Before planning or implementing features, load and follow the `threejs-game-director` skill (and specialist skills like `threejs-game-ui-designer`, `threejs-game-vfx`, `threejs-game-audio`, `threejs-game-verify` as needed).
- **Incremental Scope:** Implement one cohesive vertical slice or module per prompt to keep context lean and TypeScript builds green (`npm run build`).
- **Verification:** Rely on `npm run build` and headless Playwright state checks via `window.__GAME__` (do not rely on visual screenshot parsing).

---

## Core Gameplay Loop: Two-Turn Daily Cycle

Each in-game day consists of **two distinct phases** (`MORNING` -> `NIGHT`). Every **7 days** (Day 7, 14, 21...), **weekly rent** for all owned bars is automatically deducted.

### Phase 1: Morning Turn (District Map & Management Phase)
The player views the **2D/2.5D Tokyo Gay District Map** (`OrthographicCamera` overlooking narrow neon alleys, rainbow crosswalks, lanterns, and clickable building lots) and prepares all owned bars for the night:
1. **District Expansion (Lot Conquest):**
   - Click vacant/for-lease lots on the district map to buy and open a new bar if savings allow.
   - **Custom Bar Naming:** When opening a bar (or anytime in Morning overview), the player can type a custom name for each bar.
   - **Lot Tiers:**
     - *Tiny Alley Bar (Starter, ~4–6 seats):* Low weekly rent, low capacity.
     - *Mid-Size Corner Lounge (~8–12 seats):* Moderate rent, unlocks mid/high-tier drink slots.
     - *Flagship Club / Mega Bar (~16+ seats):* High weekly rent, huge foot traffic, high profit ceiling.
2. **Inventory & Resupply (Per Bar):**
   - Purchase daily stock of **Drinks** and **Snacks** before the night shift starts (unsold perishable snacks carry over with minor spoilage, or drinks carry over cleanly to reward smart planning).
   - **Tiers (Cheap -> Expensive):**
     - *Cheap:* Chu-Hi / Highball, Draft Beer, Edamame, Karaage.
     - *Mid-Tier:* Craft Gin & Tonic, Umeshu Soda, Gyoza Platter, Cheese Plate.
     - *Premium:* Champagne / Sparkling Rosé, Vintage Whisky, Luxury Fruit Parfait.
   - **Customer Budget Matching:** Not every customer buys expensive items—budget-conscious regulars want cheap drinks, while wealthy/celebratory patrons order premium bottles. Stocking only expensive items loses budget customers; stocking only cheap items caps profit margins.
3. **Staff Assignment (Per Bar):**
   - Hire from a pool of manga-styled bartenders/hosts and assign them to specific bars for the night:
     - *Young / Rookie Staff:* Low daily wage, **high charm/attraction** (pulls more customers into the bar), **low auto-serve accuracy** (requires more active player clicking).
     - *Balanced / Charismatic Staff:* Medium wage, moderate crowd pull, moderate auto-serve accuracy.
     - *Veteran / Experienced Staff:* High daily wage, **lower novelty crowd pull** (attracts fewer random walk-ins, though boosts VIP satisfaction), **high auto-serve accuracy** (automatically serves customers accurately without player clicks).

### Phase 2: Night Turn (Active Bar Service & Clicker Phase)
Time runs across a timed night shift (e.g., 45–60 seconds per night, or toggleable bar tabs if owning multiple bars).
1. **Customer Arrival & Visual Clues:**
   - Customers enter owned bars based on bar size, staff attraction rating, and district hype.
   - Each customer displays a **realistic manga portrait/sprite** with clear **visual archetypes/looks** (e.g., *Salaryman after work*, *Trendy Harajuku/Shinjuku clubber*, *Muscle bear*, *Stylish twink*, *Wealthy VIP*, *Hungry late-night visitor*) plus subtle mood/speech-bubble visual cues hinting at their desired drink & snack tier/type.
2. **Active Clicker Mechanic + Staff Automation:**
   - **Player Action:** Click on a customer (or active bar) and click the matching **Drink** and/or **Snack** icon from the bar's counter tray before their patience bar runs out.
   - **Staff Assist:** Assigned staff periodically auto-serve customers based on their **Experience Accuracy %**—veterans reliably handle other bars while the player focuses manually on their busiest or newest bar!
   - **Resolution:**
     - *Correct Match + Item In Stock:* Earn money (`¥`), trigger **rainbow & sparkle particles**, boost bar hype/combo multiplier, and build customer satisfaction.
     - *Wrong Selection OR Out of Stock:* **¥0 gained**, customer leaves disappointed, combo resets (visual sweatdrop/cloud effect).

---

## Recommended Engagement & Fun Mechanics (Built-In Polish)
Include these lightweight systems to deepen strategy and game feel:
- **Fever / Pride Rainbow Rush Mode:** Serving 5+ customers in a row without mistakes triggers **Rainbow Fever** for 10 seconds—doubling tips, filling the screen edge with rainbow sparkles, and speeding up music energy.
- **Multi-Bar Quick-Switch Tabs (Night Turn):** When the player owns 2+ bars, top/side bar tabs show live customer alert badges (`!`) and patience rings so the player can jump between bars to rescue overwhelmed rookie staff while veteran staff hold down quieter bars.
- **Immigrant Owner Milestones / Story Beats:** Short, uplifting milestone popups (Day 1 Opening, First Staff Hire, First District Expansion, Half-Town Owned, District Legend) reflecting the protagonist's journey building a welcoming community in Tokyo.
- **Rent Warning & Cash-Flow Preview:** In the Morning HUD, always show `Days Until Rent (X/7)` and `Projected Weekly Rent Total` next to current `Savings (¥)` so players never get blindsided.

---

## Tech Stack & Architecture
- **Stack:** Vite + TypeScript (strict) + Three.js + Procedural Web Audio API + HTML/CSS UI overlay.
- **GitHub Pages Build & Deployment:**
  - `vite.config.ts` MUST use `base: './'` (or `/<repo-name>/`) and output to `dist/` so assets resolve properly under a subpath.
  - Include `.github/workflows/deploy.yml` using `actions/upload-pages-artifact` and `actions/deploy-pages` to auto-deploy `dist/` on pushes to `main`.
  - Never use root-leading asset URLs like `'/textures/foo.png'` in code; always use relative paths or ES module imports so GitHub Pages subpaths don't 404.

```text
src/
├── core/          # State machine (TITLE, MORNING, NIGHT, RENT_CHECK, VICTORY, GAME_OVER), loop, seeded RNG, event bus
├── sim/           # Pure TypeScript game logic (NO Three.js imports)
│   ├── district.ts # Tokyo gay district slots, bar tiers, custom names, rent calculation
│   ├── catalog.ts  # Drinks, snacks, customer archetypes, look-to-preference mapping
│   ├── staff.ts    # Staff roster, attraction vs. auto-accuracy stats, daily wages
│   ├── morning.ts  # Purchasing stock, assigning staff, buying lots
│   └── night.ts    # Customer spawning, patience timers, click validation, staff auto-serve, Rainbow Fever
├── render/        # Three.js OrthographicCamera scene (Tokyo alley map + bar interior stage), Three.js sparkle/rainbow VFX
├── ui/            # Cheerful pastel/neon HTML/CSS HUD, manga portrait cards, bar switcher tabs, custom name inputs
├── audio/         # Procedural Web Audio synthesizer: Morning (Acid Jazz + Funk) & Night (Jazz Fusion + Pop) + SFX
├── debug/         # Deterministic `window.__GAME__` hooks for Playwright testing
└── main.ts        # Entry point
```

---

## Visuals, VFX & Procedural Audio Standards
- **3D/2.5D Scene (`render/`):**
  - Use `THREE.OrthographicCamera` with smooth pan/zoom on the Tokyo district map during `MORNING`, transitioning cleanly into the active bar interior view (or split stage) during `NIGHT`.
  - Generate crisp procedural/canvas-drawn **realistic manga-style character portraits** (layered hair, expressive eyes, outfits, accessories tied to drink preferences) and vibrant Tokyo alley details (rainbow flags, glowing lanterns, neon signs) if external image assets are absent.
  - Implement a dedicated Three.js particle system (`threejs-game-vfx`) for **gold/rainbow sparkles**, floating `¥` popups, and Pride Fever bursts.
- **Procedural Music & SFX (`audio/`):**
  - Synthesize dynamic Web Audio loops (with mute/volume toggle in HUD):
    - **Morning Theme:** Groovy **Acid Jazz + Funk** (syncopated Rhodes-style electric piano chords, slap/funk bassline, crisp hi-hat groove).
    - **Night Theme:** Upbeat **Jazz Fusion + Pop** (bright synth/brass leads, driving pop-fusion drum groove, energetic chord progressions that intensify during Rainbow Fever).
  - **SFX:** Glass clinks, ice shake, cash register chime, sparkle arpeggio on combo, soft buzzer on wrong order, dramatic drum/chime on Day-7 rent payment.

---

## Testing & Verification (`window.__GAME__`)
Expose deterministic helpers on `window.__GAME__`:
- `getState()`: Returns `{ phase, day, daysUntilRent, cash, totalWeeklyRent, ownedBars, activeBarId, score }`.
- `buyBar(slotId, name)`: Purchases a district lot in Morning phase.
- `restock(barId, itemId, qty)`: Adds drink/snack inventory.
- `assignStaff(barId, staffId)`: Assigns staff to a bar.
- `startNight()` / `endNight()`: Transitions phases cleanly.
- `serveCustomer(barId, customerId, drinkId, snackId)`: Simulates player click-serving for automated Playwright tests.