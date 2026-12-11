import type { GameState } from '../simulation/state';
import { createMapRenderer } from './map-renderer';

export type Renderer = {
  ready?: Promise<void>;
  setMode(mode: GameState['mode']): void;
  rotateCamera(deltaX: number, deltaY: number): void;
  cameraYaw(): number;
  resize(): void;
  render(state: GameState, dt: number): void;
  dispose(): void;
};

// A separate canvas is necessary: a canvas cannot change from a 2D context to WebGL.
// Keep a live WebGL surface so scene assets load while the player uses the map.
export function createRenderer(canvas: HTMLCanvasElement): Renderer {
  const map = createMapRenderer(canvas);
  let mode: GameState['mode'] = '2d';
  let three: Renderer | undefined;
  let disposed = false;
  canvas.dataset.renderer = 'canvas2d';
  const surface = document.createElement('canvas');
  surface.id = 'wg-canvas-3d';
  surface.setAttribute('aria-label', 'Bellweather 3D harbor');
  surface.style.visibility = 'hidden';
  surface.style.pointerEvents = 'none';
  canvas.after(surface);
  const showThree = () => {
    if (disposed || mode !== '3d' || !three) return;
    surface.style.visibility = 'visible'; surface.style.pointerEvents = 'auto';
    canvas.style.visibility = 'hidden'; canvas.style.pointerEvents = 'none';
    canvas.dataset.renderer = 'webgl3d';
    three.resize();
  };
  void import('./three-renderer').then(({ createThreeRenderer }) => {
    if (disposed) return;
    three = createThreeRenderer(surface);
    void three.ready?.then(showThree);
    if (!three.ready) showThree();
  }).catch(error => {
    if (disposed) return;
    surface.remove();
    mode = '2d';
    canvas.style.visibility = 'visible'; canvas.style.pointerEvents = 'auto';
    canvas.dataset.renderer = 'canvas2d';
    canvas.dispatchEvent(new CustomEvent('world-game-renderer-fallback', {
      detail: { mode: '2d', reason: error instanceof Error ? error.message : '3D unavailable' }
    }));
    console.warn('3D unavailable; using the lightweight harbor map.', error);
  });

  return {
    rotateCamera(deltaX, deltaY) { three?.rotateCamera(deltaX, deltaY); },
    cameraYaw() { return three?.cameraYaw() ?? 0; },
    setMode(next) {
      if (disposed || mode === next) return;
      mode = next;
      if (next === '2d' || !three || (three.ready && canvas.dataset.renderer !== 'webgl3d')) {
        surface.style.visibility = 'hidden'; surface.style.pointerEvents = 'none';
        canvas.style.visibility = 'visible'; canvas.style.pointerEvents = 'auto';
        canvas.dataset.renderer = next === '3d' && three ? 'loading3d' : 'canvas2d';
        map.resize();
        if (next === '3d') void three?.ready?.then(showThree);
      } else {
        canvas.dataset.renderer = 'webgl3d';
        surface.style.visibility = 'visible'; surface.style.pointerEvents = 'auto';
        canvas.style.visibility = 'hidden'; canvas.style.pointerEvents = 'none';
        three.resize();
      }
    },
    resize() { map.resize(); three?.resize(); },
    render(state, dt) {
      if (disposed) return;
      if (mode === '3d' && three) three.render(state, dt);
      else map.render(state, dt);
    },
    dispose() {
      disposed = true;
      three?.dispose();
      surface.remove();
      map.dispose();
    }
  };
}
