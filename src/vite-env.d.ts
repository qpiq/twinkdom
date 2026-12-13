/// <reference types="vite/client" />

interface ThreeGameDiagnostics {
  frame: number;
  elapsed: number;
  phase: string;
  audio?: { started: boolean; state: string; song: string | null; steps: number; muted: boolean };
  day: number;
  renderer: { calls: number; triangles: number; geometries: number; textures: number };
  canvas: { clientWidth: number; clientHeight: number; width: number; height: number; dpr: number };
  /** District street life (pedestrians walking, crowds outside owned bars, cars on the avenue). */
  street?: { walkers: number; idlers: number; cars: number };
}

interface ThreeGameTestHooks {
  seed(value: number): void | Promise<void>;
  setState(name: string): { state: string } | Promise<{ state: string }>;
  setPausedForScreenshot(paused: boolean): void | Promise<void>;
  setReducedMotion(enabled: boolean): void | Promise<void>;
  hideDebugUi(hidden: boolean): void | Promise<void>;
  /** Screen position (CSS px) of a district lot while the map is showing. */
  projectLot?(slotId: string): { x: number; y: number } | null;
}

interface Window {
  __THREE_GAME_DIAGNOSTICS__?: ThreeGameDiagnostics;
  __THREE_GAME_TEST_HOOKS__?: ThreeGameTestHooks;
  __GAME__?: import('./debug/gameApi').GameApi;
}
