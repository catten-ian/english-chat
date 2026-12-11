import type { GameMode } from './state';

// Input uses screen right/up. The map is north-up; the 3D camera looks toward
// logical +Z with a small fixed diagonal, while presentation reflects X.
export function movementFromScreen(mode: GameMode, right: number, down: number, cameraYaw = 0) {
  if (mode === '2d') return { x: right, z: down };
  const cosine = Math.cos(cameraYaw), sine = Math.sin(cameraYaw);
  return { x: cosine * right - sine * down, z: -sine * right - cosine * down };
}
