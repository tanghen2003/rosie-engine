// @ts-check
// Guards: what each one does this frame. Modes:
//   patrol  walk to the next point of the route        look   look around there
//   search  walk to something heard or half seen      scan   look around there
//   chase   run at the player (or where it was last seen), then search if it got away
// Suspicion rises while a guard sees the player, faster when close, and falls otherwise.
// At GUARD.notice the guard goes to look; at GUARD.alarm it gives chase.
import { fixedAtan2, fixedSin } from '@rosie-engine/core';
import { CELL_SHIFT, GUARD } from '../content/tuning.mjs';
import { GUARDS } from '../content/guards.mjs';
import { slide, turnToward } from './player.mjs';
import { canSee, distance, sightRange } from './sight.mjs';

/** @typedef {'patrol' | 'look' | 'search' | 'scan' | 'chase'} GuardMode */
/**
 * @typedef {{ x: number, y: number, facing: number, mode: GuardMode, wp: number, timer: number,
 *   base: number, suspicion: number, tx: number, ty: number, lost: number, sees: boolean }} Guard
 */

const HALF = 1 << (CELL_SHIFT - 1);
const center = (/** @type {number} */ cell) => (cell << CELL_SHIFT) + HALF;

/** @returns {Guard[]} */
function startGuards() {
  return GUARDS.map((def) => ({
    x: center(def.route[0][0]),
    y: center(def.route[0][1]),
    facing: def.facing,
    mode: /** @type {GuardMode} */ ('look'),
    wp: 0,
    timer: GUARD.look,
    base: def.facing,
    suspicion: 0,
    tx: 0,
    ty: 0,
    lost: 0,
    sees: false,
  }));
}

// Steps toward (tx, ty); true on arrival.
/** @param {Guard} g @param {number} tx @param {number} ty @param {number} speed */
function walkTo(g, tx, ty, speed) {
  const dx = tx - g.x,
    dy = ty - g.y,
    d = distance(dx, dy);
  if (d <= speed) {
    slide(g, dx, dy, GUARD.radius);
    return true;
  }
  g.facing = turnToward(g.facing, fixedAtan2(dy, dx), GUARD.turn);
  const x0 = g.x,
    y0 = g.y;
  slide(g, Math.trunc((dx * speed) / d), Math.trunc((dy * speed) / d), GUARD.radius);
  return g.x === x0 && g.y === y0; // stuck against something: count it as there
}

// Looks left and right around `base` while the timer runs down; true when done.
/** @param {Guard} g */
function lookAround(g) {
  g.timer--;
  g.facing = (g.base + ((fixedSin(g.timer * 28) * 340) >> 16)) & 4095;
  return g.timer <= 0;
}

/** Sends a guard to look at (x, y), unless it is already chasing. @param {Guard} g */
function investigate(g, x, y) {
  if (g.mode === 'chase') return;
  g.mode = 'search';
  g.tx = x;
  g.ty = y;
}

/** @param {Guard} g @param {number} x @param {number} y */
function chase(g, x, y) {
  g.mode = 'chase';
  g.suspicion = GUARD.alarm;
  g.tx = x;
  g.ty = y;
  g.lost = 0;
}

// Suspicion from what the guard sees of the player this frame; may change its mode.
/** @param {Guard} g @param {import('./player.mjs').Player} p */
function perceive(g, p) {
  const d = canSee(g, p);
  g.sees = d >= 0;
  if (!g.sees) {
    if (g.mode !== 'chase' && g.suspicion > 0) g.suspicion--;
    return;
  }
  const range = sightRange(p);
  g.suspicion = Math.min(GUARD.alarm, g.suspicion + 1 + Math.trunc(((range - d) * 5) / range));
  if (g.suspicion >= GUARD.alarm) chase(g, p.x, p.y);
  else if (g.suspicion >= GUARD.notice) investigate(g, p.x, p.y);
}

/** One guard's movement for its mode. @param {Guard} g @param {number} i @param {import('./player.mjs').Player} p */
function act(g, i, p) {
  const route = GUARDS[i].route;
  if (g.mode === 'patrol') {
    const [c, r] = route[g.wp];
    if (walkTo(g, center(c), center(r), GUARD.patrol))
      [g.mode, g.timer, g.base] = ['look', GUARD.look, g.facing];
  } else if (g.mode === 'look') {
    if (lookAround(g)) [g.mode, g.wp] = ['patrol', (g.wp + 1) % route.length];
  } else if (g.mode === 'search') {
    if (walkTo(g, g.tx, g.ty, GUARD.search))
      [g.mode, g.timer, g.base] = ['scan', GUARD.scan, g.facing];
  } else if (g.mode === 'scan') {
    if (lookAround(g)) g.mode = 'patrol';
  } else {
    if (g.sees) [g.tx, g.ty, g.lost] = [p.x, p.y, 0];
    else g.lost++;
    walkTo(g, g.tx, g.ty, GUARD.chase);
    if (g.lost > GUARD.lost) [g.mode, g.suspicion] = ['search', GUARD.notice];
  }
}

// Updates every guard; returns whether one of them caught the player.
/** @param {Guard[]} guards @param {import('./player.mjs').Player} p */
function updateGuards(guards, p) {
  let caught = false;
  guards.forEach((g, i) => {
    perceive(g, p);
    act(g, i, p);
    if (distance(p.x - g.x, p.y - g.y) < GUARD.catch) caught = true;
  });
  return caught;
}

export { startGuards, updateGuards, investigate, chase };
