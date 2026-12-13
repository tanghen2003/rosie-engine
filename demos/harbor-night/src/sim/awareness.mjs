// @ts-check
// What alerts guards besides seeing the player: footsteps and the searchlights. Light
// positions are a pure function of the run's frame count, so they need no state.
import { fixedCos, fixedSin, FIXED_ONE } from '@rosie-engine/core';
import { CELL, GUARD, LIGHT, SUB } from '../content/tuning.mjs';
import { SEARCHLIGHTS } from '../content/guards.mjs';
import { chase, investigate } from './guards.mjs';
import { distance, lineClear } from './sight.mjs';

const C = CELL * SUB;
// Light paths in sub-units, rounded once when the module loads.
const PATHS = SEARCHLIGHTS.map((l) => ({
  cx: Math.round(l.center[0] * C),
  cy: Math.round(l.center[1] * C),
  ax: Math.round(l.ax * C),
  ay: Math.round(l.ay * C),
  speed: l.speed,
  phase: l.phase,
}));

// Where searchlight i's spot is at run frame f: [x, y] in sub-units.
/** @param {number} i @param {number} f */
function lightAt(i, f) {
  const p = PATHS[i],
    a = f * p.speed + p.phase;
  return [
    p.cx + Math.trunc((fixedSin(a) * p.ax) / FIXED_ONE),
    p.cy + Math.trunc((fixedCos(a) * p.ay) / FIXED_ONE),
  ];
}

/** @typedef {import('./state.mjs').State} State */

// A walking player is heard by guards in range with no wall between (sound passes crates).
/** @param {State} s */
function hear(s) {
  const p = s.player;
  if (p.crouch || (p.vx === 0 && p.vy === 0)) return false;
  let heard = false;
  for (const g of s.guards)
    if (
      g.mode !== 'chase' &&
      distance(p.x - g.x, p.y - g.y) <= GUARD.hear &&
      lineClear(g.x, g.y, p.x, p.y, false)
    ) {
      investigate(g, p.x, p.y);
      heard = true;
    }
  return heard;
}

// A player in a searchlight's spot sets the nearest guard chasing and sends the rest to
// look. Returns the light's index, or -1.
/** @param {State} s */
function spotlight(s) {
  const p = s.player;
  for (let i = 0; i < PATHS.length; i++) {
    const [x, y] = lightAt(i, s.runFrames);
    if (distance(p.x - x, p.y - y) > LIGHT.radius) continue;
    let near = s.guards[0];
    for (const g of s.guards)
      if (distance(p.x - g.x, p.y - g.y) < distance(p.x - near.x, p.y - near.y)) near = g;
    for (const g of s.guards)
      if (g === near) chase(g, p.x, p.y);
      else investigate(g, p.x, p.y);
    return i;
  }
  return -1;
}

export { lightAt, hear, spotlight, PATHS };
