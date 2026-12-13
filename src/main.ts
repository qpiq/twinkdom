import './styles.css';
import '@fontsource/lilita-one/index.css';
import { AudioEngine } from './audio/AudioEngine';
import { Loop } from './core/Loop';
import { createGameApi } from './debug/gameApi';
import { preloadPortraitArt } from './render/portraits';
import { Stage } from './render/Stage';
import { GameSim } from './sim/game';
import { Hud } from './ui/Hud';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
const app = document.querySelector<HTMLElement>('#app');
if (!canvas || !app) throw new Error('Missing #game-canvas / #app');

const params = new URLSearchParams(window.location.search);
if (params.has('gallery')) {
  await preloadPortraitArt();
  const { showGallery } = await import('./debug/gallery');
  showGallery(app);
  throw new Error('gallery mode');
}
// Decode the hand-drawn portraits before the first frame so no procedural stand-ins flash.
await preloadPortraitArt();
const seed = Number(params.get('seed') ?? '') || 20261212;

const sim = new GameSim(seed);
const fade = document.createElement('div');
fade.id = 'fade';
app.append(fade);
const stage = new Stage(canvas, sim, fade);
const audio = new AudioEngine();
const hud = new Hud(app, sim, stage, audio);

// Phase -> scene + music
sim.bus.on('phaseChanged', (e) => {
  stage.setMode(e.to === 'NIGHT' ? 'bar' : 'district');
  audio.playSong(e.to === 'NIGHT' ? 'night' : e.to === 'TITLE' ? 'title' : 'morning');
  if (e.to !== 'NIGHT') audio.fever = false;
});
// Background gameplay SFX (player-serve SFX are triggered by the HUD on click)
sim.bus.on('customerServed', (e) => {
  if (e.by === 'staff' && e.barId === sim.state.activeBarId) audio.clink();
});
sim.bus.on('customerFailed', (e) => {
  if (e.by !== 'player' && e.barId === sim.state.activeBarId) audio.sigh();
});

let realtime = true;
let frame = 0;
let elapsed = 0;
let lastDt = 1 / 60;

const loop = new Loop(
  (dt) => {
    frame += 1;
    elapsed += dt;
    lastDt = dt;
    if (realtime) sim.update(dt);
  },
  () => {
    stage.frame(lastDt);
    hud.update();
    const info = stage.renderer.info;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame,
      elapsed,
      phase: sim.state.phase,
      day: sim.state.day,
      audio: audio.status(),
      renderer: { calls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures },
      canvas: { clientWidth: canvas.clientWidth, clientHeight: canvas.clientHeight, width: canvas.width, height: canvas.height, dpr: stage.renderer.getPixelRatio() },
      street: stage.district.street.stats(),
    };
  },
);

window.__GAME__ = createGameApi(sim, {
  setRealtime: (enabled) => {
    realtime = enabled;
  },
  isRealtime: () => realtime,
});

window.__THREE_GAME_TEST_HOOKS__ = {
  seed: (value) => sim.reset(value),
  setState: (name) => {
    sim.reset();
    if (name === 'title') return { state: name };
    sim.startGame();
    if (name === 'morning') return { state: name };
    if (name === 'night') {
      sim.startNight();
      sim.tick(6);
      return { state: name };
    }
    throw new Error(`Unknown state "${name}"`);
  },
  setPausedForScreenshot: (paused) => {
    realtime = !paused;
  },
  setReducedMotion: (enabled) => {
    stage.vfx.reducedMotion = enabled;
  },
  hideDebugUi: () => {},
  projectLot: (slotId) => stage.projectLot(slotId),
};

loop.start();
if (import.meta.hot) import.meta.hot.dispose(() => loop.stop());
