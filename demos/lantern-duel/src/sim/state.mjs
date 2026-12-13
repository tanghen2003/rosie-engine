// @ts-check
// The whole game state: plain integers, booleans and strings, so a snapshot is a copy and
// the state hash covers everything. Fighter 0 is the player (left at the start), fighter 1
// the CPU.
import { ARENA, MATCH, SUB } from '../content/tuning.mjs';
import { seedRng } from './rng.mjs';

/**
 * A fighter. x and y in sub-units (y up from the floor); facing +1 (right) or -1;
 * move: what it is doing, mframe: frames since it began; stun: frames of hit or block stun
 * left; push: sub-units still to slide; crouch / back: holding down / away; walk: steps
 * taken (forward positive, for the walk cycle); motion: progress through down, forward
 * (0..3) with motionTimer frames left; buf / bufTimer: a button pressed while busy.
 * @typedef {{ x: number, y: number, vx: number, vy: number, facing: number, hp: number,
 *   shownHp: number, move: string, mframe: number, stun: number, push: number,
 *   hitDone: boolean, crouch: boolean, back: boolean, walk: number, motion: number,
 *   motionTimer: number, buf: string, bufTimer: number, wins: number }} Fighter
 */
/** @typedef {{ owner: number, x: number, vx: number, life: number }} Shot */
/** @typedef {{ x: number, y: number, t: number, kind: string }} Spark */
/** @typedef {'title' | 'intro' | 'fight' | 'end' | 'result'} Phase */
/**
 * @typedef {{ frame: number, phase: Phase, timer: number, round: number, clock: number,
 *   freeze: number, rng: number, fighters: Fighter[], shots: Shot[], sparks: Spark[],
 *   roundWinner: number, matchWinner: number, timeUp: boolean,
 *   ai: { plan: string, timer: number, alert: boolean } }} State
 */

/** @param {number} i @returns {Fighter} */
function newFighter(i) {
  const side = i === 0 ? -1 : 1;
  return {
    x: side * (ARENA.startGap >> 1) * SUB,
    y: 0,
    vx: 0,
    vy: 0,
    facing: -side,
    hp: MATCH.hp,
    shownHp: MATCH.hp,
    move: 'idle',
    mframe: 0,
    stun: 0,
    push: 0,
    hitDone: false,
    crouch: false,
    back: false,
    walk: 0,
    motion: 0,
    motionTimer: 0,
    buf: '',
    bufTimer: 0,
    wins: 0,
  };
}

// The next round: fresh fighters (keeping their wins), a full clock, the intro.
/** @param {State} s */
function newRound(s) {
  s.fighters = s.fighters.map((f, i) => ({ ...newFighter(i), wins: f.wins }));
  s.shots = [];
  s.sparks = [];
  s.round++;
  s.clock = MATCH.roundFrames;
  s.freeze = 0;
  s.phase = 'intro';
  s.timer = MATCH.introFrames;
  s.roundWinner = -1;
  s.timeUp = false;
  s.ai = { plan: 'wait', timer: 20, alert: false };
}

/** @param {State} s */
function newMatch(s) {
  s.fighters = [newFighter(0), newFighter(1)];
  s.round = 0;
  s.matchWinner = -1;
  newRound(s);
}

/** @param {number} [seed] @returns {State} */
function initState(seed = 1) {
  /** @type {State} */
  const s = /** @type {any} */ ({ frame: 0, rng: seedRng(seed) });
  newMatch(s);
  s.phase = 'title';
  s.timer = 0;
  return s;
}

/** @param {State} s */
const snapshotState = (s) => structuredClone(s);
/** @param {unknown} data @returns {State} */
const restoreState = (data) => structuredClone(/** @type {State} */ (data));

export { initState, newMatch, newRound, newFighter, snapshotState, restoreState };
