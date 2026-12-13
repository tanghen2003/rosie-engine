// @ts-check
// Hits: boxes in sub-units [x0, x1, y0, y1] for attacks, bodies and shots; blocking; damage,
// stun and the slide that follows; shots flying, meeting and fading; the sparks they leave.
import { MOVES } from '../content/moves.mjs';
import { ARENA, BODY, MATCH, MOVE, SHOT, SUB } from '../content/tuning.mjs';
import { isActive, isLow, setMove } from './fighter.mjs';

/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('./state.mjs').Fighter} Fighter */
/** @typedef {import('../content/moves.mjs').Move} Move */
/** @typedef {{ type: 'hit', who: number, damage: number } | { type: 'block', who: number } | { type: 'clash' }} HitEvent */
/** A list hit events are added to. @typedef {{ push(...e: HitEvent[]): unknown }} HitSink */

const DEFENDING = ['idle', 'walk', 'crouch', 'block', 'blockstun'];

/** A box given relative to a fighter's feet and facing, in world units. */
function place(/** @type {Fighter} */ f, /** @type {readonly number[]} */ b) {
  const x0 = f.x + f.facing * b[0] * SUB,
    x1 = f.x + f.facing * b[1] * SUB;
  return [Math.min(x0, x1), Math.max(x0, x1), f.y + b[2] * SUB, f.y + b[3] * SUB];
}

/** Where a fighter can be hit. @param {Fighter} f */
const hurtBox = (f) => place(f, f.y > 0 ? BODY.air : isLow(f) ? BODY.crouch : BODY.stand);

/** Where a fighter's attack hits this frame, or null. @param {Fighter} f */
const hitBox = (f) => (isActive(f) && !f.hitDone ? place(f, MOVES[f.move].box) : null);

/** @param {Shot} sh */
const shotBox = (sh) => [
  sh.x - SHOT.half * SUB,
  sh.x + SHOT.half * SUB,
  SHOT.y0 * SUB,
  SHOT.y1 * SUB,
];
/** @typedef {import('./state.mjs').Shot} Shot */

const overlaps = (/** @type {number[]} */ a, /** @type {number[]} */ b) =>
  a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];

/** Whether a fighter blocks an attack of this level. @param {Fighter} f @param {string} level */
function canBlock(f, level) {
  if (f.y > 0 || !f.back || !DEFENDING.includes(f.move)) return false;
  return level === 'low' ? f.crouch : level === 'high' ? !f.crouch : true;
}

/** @param {State} s @param {number[]} a @param {number[]} b @param {string} kind */
function spark(s, a, b, kind) {
  const x = (Math.max(a[0], b[0]) + Math.min(a[1], b[1])) >> 1,
    y = (Math.max(a[2], b[2]) + Math.min(a[3], b[3])) >> 1;
  s.sparks.push({ x, y, t: 0, kind });
}

/**
 * Applies an attack to fighter i, coming from x = from: blocked or taken.
 * @param {State} s @param {number} i @param {Move} m @param {number} from
 * @returns {HitEvent}
 */
function strike(s, i, m, from) {
  const f = s.fighters[i],
    away = f.x >= from ? 1 : -1;
  f.push = away * m.push * SUB;
  if (canBlock(f, m.level)) {
    f.hp = Math.max(1, f.hp - m.chip);
    setMove(f, 'blockstun');
    f.stun = m.blockStun;
    s.freeze = Math.max(s.freeze, MATCH.freezeBlock);
    return { type: 'block', who: i };
  }
  f.hp = Math.max(0, f.hp - m.damage);
  setMove(f, 'hit');
  f.stun = m.hitStun;
  if (f.y > 0) [f.vy, f.vx] = [MOVE.hitLift, away * 16];
  s.freeze = Math.max(s.freeze, MATCH.freezeHit);
  return { type: 'hit', who: i, damage: m.damage };
}

// Attacks that touch the other body. Both are found before either lands, so a trade hits
// both fighters.
/** @param {State} s @param {HitSink} events */
function attacks(s, events) {
  const found = [0, 1].flatMap((i) => {
    const att = s.fighters[i],
      def = s.fighters[1 - i],
      hb = hitBox(att),
      body = hurtBox(def);
    return hb && def.move !== 'ko' && overlaps(hb, body)
      ? [{ i, hb, body, m: MOVES[att.move], from: att.x }]
      : [];
  });
  for (const { i, hb, body, m, from } of found) {
    s.fighters[i].hitDone = true;
    const e = strike(s, 1 - i, m, from);
    spark(s, hb, body, e.type);
    events.push(e);
  }
}

// Shots fly, meet each other (both go out) or hit the other fighter.
/** @param {State} s @param {HitSink} events */
function shots(s, events) {
  const wall = (ARENA.half + 40) * SUB;
  for (const sh of s.shots) [sh.x, sh.life] = [sh.x + sh.vx, sh.life - 1];
  const [a, b] = [s.shots.find((sh) => sh.owner === 0), s.shots.find((sh) => sh.owner === 1)];
  if (a && b && overlaps(shotBox(a), shotBox(b))) {
    spark(s, shotBox(a), shotBox(b), 'clash');
    a.life = b.life = 0;
    events.push({ type: 'clash' });
  }
  for (const sh of s.shots) {
    const def = s.fighters[1 - sh.owner],
      box = shotBox(sh),
      body = hurtBox(def);
    if (sh.life <= 0 || def.move === 'ko' || !overlaps(box, body)) continue;
    const e = strike(s, 1 - sh.owner, MOVES.special, sh.x);
    spark(s, box, body, e.type);
    events.push(e);
    sh.life = 0;
  }
  s.shots = s.shots.filter((sh) => sh.life > 0 && Math.abs(sh.x) < wall);
}

/** Sparks grow and fade. @param {State} s */
function ageSparks(s) {
  for (const sp of s.sparks) sp.t++;
  s.sparks = s.sparks.filter((sp) => sp.t < 14);
}

export { attacks, shots, ageSparks, strike, canBlock, hurtBox, hitBox, overlaps };
