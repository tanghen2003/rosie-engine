// @ts-check
// One fighter's controls and movement. A command says what the stick and buttons ask for
// this frame (from the pad for the player, from the CPU for the other side); control()
// turns it into a move, physics() moves the body, and the special's motion is read by
// readMotion(). Hits are worked out in combat.mjs.
import { FIGHTERS } from '../content/fighters.mjs';
import { MOVES } from '../content/moves.mjs';
import { ARENA, BODY, MATCH, MOVE, SHOT, SUB } from '../content/tuning.mjs';

/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('./state.mjs').Fighter} Fighter */
/**
 * dx: -1, 0 or 1 across the screen; press: a button pressed this frame.
 * @typedef {{ dx: number, up: boolean, down: boolean, press: '' | 'punch' | 'kick' | 'special' }} Command
 */

/** @type {Command} */
const NO_COMMAND = { dx: 0, up: false, down: false, press: '' };
const NEUTRAL = ['idle', 'walk', 'crouch', 'block'];
const LOW_MOVES = ['idle', 'walk', 'crouch', 'block', 'lowPunch', 'sweep', 'hit', 'blockstun'];

/** @param {Fighter} f @param {string} move */
function setMove(f, move) {
  f.move = move;
  f.mframe = 0;
  f.hitDone = false;
}

/** Changes between standing states without restarting the clip if it is the same. */
const keepMove = (/** @type {Fighter} */ f, /** @type {string} */ move) =>
  f.move !== move && setMove(f, move);

/** The frames an attack lasts from start to finish. @param {string} move */
const moveLength = (move) => {
  const m = MOVES[move];
  return m.startup + m.active + m.recovery;
};

const isAttack = (/** @type {string} */ move) => move in MOVES;
const isNeutral = (/** @type {Fighter} */ f) => f.y === 0 && NEUTRAL.includes(f.move);
// Whether the fighter is low (its hurt box is the crouching one).
const isLow = (/** @type {Fighter} */ f) => f.y === 0 && f.crouch && LOW_MOVES.includes(f.move);

/** Whether the fighter's attack can hit this frame. @param {Fighter} f */
function isActive(f) {
  const m = MOVES[f.move];
  return !!m && f.mframe >= m.startup && f.mframe < m.startup + m.active;
}

// Down, down-forward, forward: the special's motion. Punch with motion 3 throws.
/** @param {Fighter} f @param {Command} cmd */
function readMotion(f, cmd) {
  const fwd = cmd.dx === f.facing;
  if (cmd.down && cmd.dx === 0) [f.motion, f.motionTimer] = [1, MATCH.motionFrames];
  else if (cmd.down && fwd && f.motion >= 1 && f.motion < 3)
    [f.motion, f.motionTimer] = [2, MATCH.motionFrames];
  else if (!cmd.down && fwd && (f.motion === 1 || f.motion === 2))
    [f.motion, f.motionTimer] = [3, MATCH.motionFrames];
  else if (f.motionTimer > 0) f.motionTimer--;
  else f.motion = 0;
}

// Whether the other side is about to hit: an attack starting or out near, or a shot coming.
/** @param {State} s @param {number} i */
function threatened(s, i) {
  const f = s.fighters[i],
    foe = s.fighters[1 - i];
  const near = Math.abs(foe.x - f.x) < 130 * SUB;
  if (near && isAttack(foe.move) && foe.move !== 'special' && !foe.hitDone) return true;
  return s.shots.some(
    (sh) => sh.owner !== i && Math.abs(sh.x - f.x) < 150 * SUB && (f.x - sh.x) * sh.vx > 0,
  );
}

/** A throw: a shot leaves the hand. @param {State} s @param {number} i */
function spawnShot(s, i) {
  const f = s.fighters[i];
  s.shots.push({
    owner: i,
    x: f.x + f.facing * 34 * SUB,
    vx: f.facing * SHOT.speed,
    life: SHOT.life,
  });
}

// Starts the buffered attack; a second special while a shot flies is a punch instead.
/** @param {State} s @param {number} i */
function startAttack(s, i) {
  const f = s.fighters[i];
  let move = f.buf;
  if (move === 'special' && s.shots.some((sh) => sh.owner === i)) move = 'punch';
  if (move === 'punch' && f.crouch) move = 'lowPunch';
  if (move === 'kick' && f.crouch) move = 'sweep';
  setMove(f, move);
  [f.buf, f.bufTimer, f.vx] = ['', 0, 0];
}

// Standing, walking, crouching and guarding, when free to act.
/** @param {State} s @param {number} i @param {Command} cmd */
function neutral(s, i, cmd) {
  const f = s.fighters[i],
    foe = s.fighters[1 - i];
  if (foe.x !== f.x) f.facing = foe.x > f.x ? 1 : -1;
  f.back = cmd.dx === -f.facing;
  f.crouch = cmd.down;
  if (f.buf) return startAttack(s, i);
  if (cmd.up) {
    setMove(f, 'jump');
    [f.vy, f.vx, f.crouch] = [MOVE.jumpUp, cmd.dx * MOVE.jumpSide, false];
    return;
  }
  const guard = f.back && threatened(s, i);
  f.vx = 0;
  if (cmd.down) keepMove(f, guard ? 'block' : 'crouch');
  else if (guard) keepMove(f, 'block');
  else if (cmd.dx) {
    keepMove(f, 'walk');
    const fwd = cmd.dx === f.facing;
    f.vx = Math.trunc((cmd.dx * (fwd ? MOVE.walk : MOVE.back) * FIGHTERS[i].speed) / 100);
    f.walk += fwd ? 1 : -1;
  } else keepMove(f, 'idle');
}

/**
 * One frame of a fighter's own decisions.
 * @param {State} s @param {number} i @param {Command} cmd
 */
function control(s, i, cmd) {
  const f = s.fighters[i];
  if (cmd.press) [f.buf, f.bufTimer] = [cmd.press, MATCH.bufferFrames];
  else if (f.bufTimer > 0 && --f.bufTimer === 0) f.buf = '';
  f.mframe++;
  if (f.move === 'ko' || f.move === 'win') return;
  if (f.move === 'hit' || f.move === 'blockstun') {
    [f.back, f.crouch] = [cmd.dx === -f.facing, cmd.down];
    if (--f.stun <= 0 && f.y === 0) setMove(f, 'idle');
    else return;
  }
  if (f.move === 'jump' || f.move === 'airKick') {
    if (f.move === 'jump' && (f.buf === 'punch' || f.buf === 'kick')) {
      setMove(f, 'airKick');
      [f.buf, f.bufTimer] = ['', 0];
    }
    return;
  }
  if (isAttack(f.move)) {
    if (f.move === 'special' && f.mframe === SHOT.spawnAt) spawnShot(s, i);
    if (f.mframe < moveLength(f.move)) return;
    setMove(f, 'idle');
  }
  neutral(s, i, cmd);
}

/** Keeps x inside the walls and near the other fighter. @param {Fighter} f @param {Fighter} foe */
function clampX(f, foe) {
  const wall = ARENA.wall * SUB,
    gap = ARENA.maxGap * SUB;
  let x = Math.max(-wall, Math.min(wall, f.x));
  x = Math.max(foe.x - gap, Math.min(foe.x + gap, x));
  return x;
}

/**
 * Moves a fighter: walking, jumping and falling, and sliding from a hit. A slide stopped
 * by a wall pushes the other fighter back instead.
 * @param {State} s @param {number} i
 */
function physics(s, i) {
  const f = s.fighters[i],
    foe = s.fighters[1 - i];
  f.x += f.vx;
  if (f.y > 0 || f.vy > 0) {
    f.y += f.vy;
    f.vy -= MOVE.gravity;
    if (f.y <= 0) {
      [f.y, f.vy, f.vx] = [0, 0, 0];
      if (f.move === 'jump' || f.move === 'airKick') setMove(f, 'idle');
      if (f.move === 'hit' && f.stun <= 0) setMove(f, 'idle');
    }
  }
  if (f.push) {
    const d = Math.trunc(f.push / 4) || Math.sign(f.push);
    f.push -= d;
    f.x += d;
  }
  const x = clampX(f, foe);
  if (x !== f.x && f.push && Math.sign(f.push) === Math.sign(f.x - x)) {
    foe.push -= f.push + (f.x - x);
    f.push = 0;
  }
  f.x = x;
}

/** Keeps the two bodies apart unless one is high in the air. @param {State} s */
function separate(s) {
  const [a, b] = s.fighters;
  if (a.y > 44 * SUB || b.y > 44 * SUB) return;
  const overlap = 2 * BODY.push * SUB - Math.abs(a.x - b.x);
  if (overlap <= 0) return;
  const dir = a.x !== b.x ? Math.sign(a.x - b.x) : -a.facing;
  a.x += dir * (overlap >> 1);
  b.x -= dir * (overlap - (overlap >> 1));
  // One pressed into a wall stays there; the other moves the rest of the way.
  const wall = ARENA.wall * SUB;
  for (const [f, g] of [
    [a, b],
    [b, a],
  ]) {
    const over = f.x - Math.max(-wall, Math.min(wall, f.x));
    f.x -= over;
    g.x -= over;
  }
}

export {
  NO_COMMAND,
  control,
  physics,
  separate,
  readMotion,
  setMove,
  isActive,
  isAttack,
  isLow,
  isNeutral,
  threatened,
  moveLength,
};
