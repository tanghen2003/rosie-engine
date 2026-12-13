// @ts-check
// The two bosses.
// - The Spindle (mid-boss): a bronze wheel that rolls in, bobs up and down while it spins,
//   throws rings of bullets along its spokes and aimed fans; it leaves if not beaten in time.
// - The Tidewarden (boss): a dome with two gun arms that turn to follow the glider. Its
//   patterns change with its hull: aimed fans, then a sweeping laser it charges first, then
//   a double spiral. The arms can be shot off for points.
// A beaten boss explodes for a while (dying), then goes.
import { fixedSin, wrapAngle } from '@rosie-engine/core';
import { RUN, SPINDLE, SUB, WARDEN, WARDEN_LASER } from '../content/tuning.mjs';
import { aimAt, blast, fan, ring, shoot } from './fire.mjs';
import { random } from './state.mjs';

/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('./state.mjs').Boss} Boss */

const ENTER = { spindle: 90, warden: 180 };
const START_X = 380 * SUB;

/** @param {State} s @param {'spindle' | 'warden'} kind */
function startBoss(s, kind) {
  const w = kind === 'warden';
  s.boss = {
    kind,
    x: START_X,
    y: 120 * SUB,
    hp: w ? WARDEN.hp : SPINDLE.hp,
    age: 0,
    angle: 0,
    flash: 0,
    arms: w
      ? [
          { hp: WARDEN.armHp, angle: 2048, flash: 0 },
          { hp: WARDEN.armHp, angle: 2048, flash: 0 },
        ]
      : [],
    laser: 0,
    ly: 0,
    out: false,
    dying: 0,
  };
}

// Whether the boss can be hurt: in place, and not already exploding.
const open = (/** @type {Boss} */ b) => b.age >= ENTER[b.kind] && !b.dying && !b.out;

// Where arm i hangs: above and below the hull.
/** @param {Boss} b @param {number} i @returns {[number, number]} */
const armAt = (b, i) => [b.x - 6 * SUB, b.y + (i ? 46 : -46) * SUB];

// The laser cycle: 0 none, 1 charging (aim line shown), 2 firing.
/** @param {Boss} b */
function laserStage(b) {
  if (b.kind !== 'warden' || b.laser <= 0) return 0;
  const c = b.laser % WARDEN_LASER.every;
  return c < WARDEN_LASER.charge ? 1 : c < WARDEN_LASER.charge + WARDEN_LASER.fire ? 2 : 0;
}

// Slides in from the right to x, over `frames`.
/** @param {Boss} b @param {number} x @param {number} frames */
function enter(b, x, frames) {
  b.x = START_X - Math.trunc(((START_X - x) * b.age) / frames);
}

/** @param {State} s @param {Boss} b */
function spindle(s, b) {
  b.angle = wrapAngle(b.angle + 22);
  if (b.age <= ENTER.spindle) return enter(b, SPINDLE.x * SUB, ENTER.spindle);
  b.y = 120 * SUB + ((fixedSin((b.age - ENTER.spindle) * 10) * 74 * SUB) >> 16);
  if (b.age > SPINDLE.leave) {
    b.out = true;
    b.x += 40;
    return;
  }
  if (b.age % 40 === 0) ring(s, b.x, b.y, 6, b.angle, 34);
  if (b.age % 120 === 60) fan(s, b.x, b.y, 5, 180, 40, 0);
}

// The Tidewarden's arms turn toward the glider and fire along their aim.
/** @param {State} s @param {Boss} b @param {number} phase */
function arms(s, b, phase) {
  b.arms.forEach((arm, i) => {
    if (arm.hp <= 0) return;
    if (arm.flash > 0) arm.flash--;
    const [x, y] = armAt(b, i),
      turn = wrapAngle(aimAt(s, x, y) - arm.angle + 2048) - 2048;
    arm.angle = wrapAngle(arm.angle + (turn > 20 ? 20 : turn < -20 ? -20 : turn));
    if ((b.age + i * 28) % 56 === 0)
      for (let k = 0; k < (phase === 3 ? 3 : 1); k++)
        shoot(s, x, y, arm.angle + (k - (phase === 3 ? 1 : 0)) * 120, 44, 1);
  });
}

/** @param {State} s @param {Boss} b */
function warden(s, b) {
  if (b.age <= ENTER.warden) return enter(b, WARDEN.x * SUB, ENTER.warden);
  if (b.age > WARDEN.leave) {
    b.out = true;
    b.x += 32;
    return;
  }
  const phase = b.hp * 3 > WARDEN.hp * 2 ? 1 : b.hp * 3 > WARDEN.hp ? 2 : 3;
  arms(s, b, phase);
  if (phase === 2 || laserStage(b)) b.laser++;
  const lz = laserStage(b);
  if (b.laser % WARDEN_LASER.every === 1) b.ly = b.y;
  if (!lz) b.y += (120 * SUB + ((fixedSin(b.age * 8) * 44 * SUB) >> 16) - b.y) >> 3;
  if (phase === 1 && b.age % 80 === 0) fan(s, b.x - 20 * SUB, b.y, 5, 220, 40, 0);
  if (phase === 2 && !lz && b.age % 70 === 0) fan(s, b.x - 20 * SUB, b.y, 3, 300, 40, 0);
  if (phase === 3 && !lz && b.age % 5 === 0) {
    b.angle = wrapAngle(b.angle + 170);
    ring(s, b.x - 16 * SUB, b.y, 2, b.angle, 30, 0);
  }
}

// Explosions round the boss while it dies; returns true when it is gone.
/** @param {State} s @param {Boss} b */
function dying(s, b) {
  if (b.dying % 7 === 0) {
    const r = random(s);
    blast(s, b.x + ((r & 63) - 32) * SUB, b.y + (((r >> 6) & 63) - 32) * SUB, 1 + ((r >> 12) % 3));
  }
  if (b.dying === 30) s.flash = 16;
  return --b.dying <= 0;
}

// One frame of the boss; returns 'gone' (beaten and done exploding), 'left' or ''.
/** @param {State} s */
function updateBoss(s) {
  const b = s.boss;
  if (!b) return '';
  b.age++;
  if (b.flash > 0) b.flash--;
  if (b.dying) return dying(s, b) ? 'gone' : '';
  if (b.kind === 'spindle') spindle(s, b);
  else warden(s, b);
  return b.out && b.x > START_X + 40 * SUB ? 'left' : '';
}

/** @param {Boss} b */
function beginDying(b) {
  b.dying = b.kind === 'warden' ? RUN.dyingFrames : 60;
  b.laser = 0;
}

export { startBoss, updateBoss, beginDying, open, armAt, laserStage, ENTER };
