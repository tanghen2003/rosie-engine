// @ts-check
// The whole game state: plain integers, booleans, strings and arrays of small objects, so
// a snapshot is a copy and the state hash covers everything. Positions are in SUB units.
import { nextRandom } from '@rosie-engine/core';
import { PLAYER, SUB } from '../content/tuning.mjs';

/** @typedef {'title' | 'play' | 'continue' | 'over' | 'clear'} Phase */
/**
 * @typedef {{ x: number, y: number, inv: number, dead: number, cool: number, lance: number,
 *   beam: number, tilt: number }} Player
 * @typedef {{ kind: string, path: string, x: number, y: number, y0: number, hp: number,
 *   age: number, item: string, flash: number }} Foe
 * @typedef {{ x: number, y: number, vx: number, vy: number }} Shot
 * @typedef {{ x: number, y: number, vx: number, vy: number, c: number }} Bullet
 * @typedef {{ x: number, y: number, kind: string, age: number }} Item
 * @typedef {{ x: number, y: number, age: number, size: number }} Blast
 * @typedef {{ at: number, kind: string, path: string, y: number, item: string }} Queued
 * @typedef {{ hp: number, angle: number, flash: number }} Arm
 * @typedef {{ kind: 'spindle' | 'warden', x: number, y: number, hp: number, age: number,
 *   angle: number, flash: number, arms: Arm[], laser: number, ly: number, out: boolean,
 *   dying: number }} Boss
 * @typedef {{ frame: number, phase: Phase, timer: number, t: number, next: number,
 *   seed: number, score: number, hi: number, lives: number, bombs: number, level: number,
 *   continues: number, flash: number, bombT: number, bossDone: number, player: Player,
 *   queue: Queued[], foes: Foe[], shots: Shot[], bullets: Bullet[], items: Item[],
 *   blasts: Blast[], boss: Boss | null }} State
 */

/** @returns {Player} */
function freshPlayer() {
  return {
    x: PLAYER.startX * SUB,
    y: PLAYER.startY * SUB,
    inv: PLAYER.invuln,
    dead: 0,
    cool: 0,
    lance: 0,
    beam: 0,
    tilt: 0,
  };
}

// A new run from the start of the stage; the high score carries over.
/** @param {State} s */
function newRun(s) {
  Object.assign(s, {
    phase: 'play',
    timer: 0,
    t: 0,
    next: 0,
    score: 0,
    lives: PLAYER.lives,
    bombs: PLAYER.bombs,
    level: 1,
    continues: 0,
    flash: 0,
    bombT: 0,
    bossDone: 0,
    player: freshPlayer(),
    queue: [],
    foes: [],
    shots: [],
    bullets: [],
    items: [],
    blasts: [],
    boss: null,
  });
}

/** @param {number} [seed] @returns {State} */
function initState(seed = 1) {
  /** @type {State} */
  const s = /** @type {any} */ ({ frame: 0, hi: 0, seed: seed | 0 || 1 });
  newRun(s);
  s.phase = 'title';
  return s;
}

// Core's seeded generator in the state: the same numbers on every replay.
/** @param {State} s */
function random(s) {
  s.seed = nextRandom(s.seed);
  return s.seed;
}

/** @param {State} s */
const snapshotState = (s) => structuredClone(s);
/** @param {unknown} data @returns {State} */
const restoreState = (data) => structuredClone(/** @type {State} */ (data));

export { initState, newRun, freshPlayer, random, snapshotState, restoreState };
