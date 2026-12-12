import * as THREE from 'three';

export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  return renderer;
}

/** Resize the drawing buffer to the canvas CSS size. Returns the CSS size when it changed. */
export function resizeRenderer(renderer: THREE.WebGLRenderer, maxDpr = 2): { width: number; height: number } | null {
  const canvas = renderer.domElement;
  const width = Math.max(1, Math.floor(canvas.clientWidth));
  const height = Math.max(1, Math.floor(canvas.clientHeight));
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  if (canvas.width === Math.floor(width * dpr) && canvas.height === Math.floor(height * dpr)) return null;
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  return { width, height };
}
