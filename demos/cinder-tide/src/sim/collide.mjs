// @ts-check
// Who hits whom: shots and the lance against foes and boss parts, the bomb against
// everything, bullets, bodies and the laser against the glider, and the glider picking
// up items. Also scoring, item drops and losing a glider.
import {
  BOMB,
  BULLET,
  FOES,
  LANCE,
  LEVEL_MAX,
  PLAYER,
  RUN,
  SHOT,
  SPINDLE,
  SUB,
  WARDEN,
  WARDEN_LASER,
} from '../content/tuning.mjs';
import { blast } from './fire.mjs';
import { armAt, beginDying, laserStage, open } from './bosses.mjs';

/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('./state.mjs').Foe} Foe */
/** @typedef {{ type: string, [k: string]: unknown }} GameEvent */

// Whether (ax, ay) and (bx, by) are within w and h pixels of each other on each axis.
const near = (
  /** @type {number} */ ax,
  /** @type {number} */ ay,
  /** @type {number} */ bx,
  /** @type {number} */ by,
  /** @type {number} */ w,
  /** @type {number} */ h,
) => Math.abs(ax - bx) < w * SUB && Math.abs(ay - by) < h * SUB;

/** @param {State} s @param {Foe} f @param {number} d @param {GameEvent[]} events */
function hurtFoe(s, f, d, events) {
  f.hp -= d;
  f.flash = 3;
  if (f.hp > 0) return;
  const k = /** @type {keyof typeof FOES} */ (f.kind);
  s.score += FOES[k].score;
  blast(s, f.x, f.y, f.kind === 'kite' || f.kind === 'barge' ? 2 : 1);
  if (f.item) s.items.push({ x: f.x, y: f.y, kind: f.item, age: 0 });
  events.push({ type: 'kill', kind: f.kind });
}

// Damage to the boss: an arm when `arm` >= 0, else the hull.
/** @param {State} s @param {number} arm @param {number} d @param {GameEvent[]} events */
function hurtBoss(s, arm, d, events) {
  const b = s.boss;
  if (!b) return;
  if (arm >= 0) {
    const a = b.arms[arm];
    a.hp -= d;
    a.flash = 3;
    if (a.hp > 0) return;
    s.score += WARDEN.armScore;
    const [x, y] = armAt(b, arm);
    blast(s, x, y, 2);
    events.push({ type: 'kill', kind: 'arm' });
    return;
  }
  b.hp -= d;
  b.flash = 3;
  if (b.hp > 0) return;
  b.hp = 0;
  beginDying(b);
  s.bullets = [];
  s.score += b.kind === 'warden' ? WARDEN.score : SPINDLE.score;
  s.flash = 10;
  if (b.kind === 'spindle')
    for (const [kind, dy] of /** @type {const} */ ([
      ['P', -16],
      ['B', 16],
    ]))
      s.items.push({ x: b.x, y: b.y + dy * SUB, kind, age: 0 });
  events.push({ type: 'kill', kind: b.kind });
}

// The boss part a point within (w, h) pixels touches: an arm index, -1 the hull, or -2.
/** @param {State} s @param {number} x @param {number} y @param {number} w @param {number} h */
function bossPartAt(s, x, y, w, h) {
  const b = s.boss;
  if (!b || !open(b)) return -2;
  for (let i = 0; i < b.arms.length; i++) {
    const [ax, ay] = armAt(b, i);
    if (b.arms[i].hp > 0 && near(x, y, ax, ay, 12 + w, 10 + h)) return i;
  }
  const r = b.kind === 'warden' ? WARDEN.hit : SPINDLE.hit;
  return near(x, y, b.x, b.y, r + w, r + h) ? -1 : -2;
}

/** @param {State} s @param {GameEvent[]} events */
function shotsHit(s, events) {
  s.shots = s.shots.filter((t) => {
    const f = s.foes.find(
      (f) =>
        f.hp > 0 &&
        near(
          t.x,
          t.y,
          f.x,
          f.y,
          FOES[/** @type {keyof typeof FOES} */ (f.kind)].hw + SHOT.hw,
          FOES[/** @type {keyof typeof FOES} */ (f.kind)].hh + SHOT.hh,
        ),
    );
    if (f) return (hurtFoe(s, f, SHOT.damage, events), false);
    const part = bossPartAt(s, t.x, t.y, SHOT.hw, SHOT.hh);
    if (part > -2) return (hurtBoss(s, part, SHOT.damage, events), false);
    return true;
  });
  s.foes = s.foes.filter((f) => f.hp > 0);
}

// The lance pulse: everything in a band ahead of the glider.
/** @param {State} s @param {GameEvent[]} events */
function lanceHits(s, events) {
  const p = s.player;
  for (const f of s.foes) {
    const k = /** @type {keyof typeof FOES} */ (f.kind);
    if (f.x > p.x && Math.abs(f.y - p.y) < (FOES[k].hh + LANCE.hh) * SUB)
      hurtFoe(s, f, LANCE.damage, events);
  }
  s.foes = s.foes.filter((f) => f.hp > 0);
  const b = s.boss;
  if (!b || !open(b)) return;
  for (let i = 0; i < b.arms.length; i++) {
    const [ax, ay] = armAt(b, i);
    if (b.arms[i].hp > 0 && ax > p.x && Math.abs(ay - p.y) < (10 + LANCE.hh) * SUB)
      hurtBoss(s, i, LANCE.damage, events);
  }
  if (s.boss && open(s.boss) && Math.abs(b.y - p.y) < (WARDEN.hit + LANCE.hh) * SUB)
    hurtBoss(s, -1, LANCE.damage, events);
}

// The bomb's blow, once when it goes off.
/** @param {State} s @param {GameEvent[]} events */
function bombHits(s, events) {
  for (const f of s.foes) hurtFoe(s, f, BOMB.damage, events);
  s.foes = s.foes.filter((f) => f.hp > 0);
  if (s.boss && open(s.boss)) hurtBoss(s, -1, BOMB.damage, events);
}

// Whether anything would hit the glider where it is now.
/** @param {State} s */
function playerHit(s) {
  const p = s.player,
    r = PLAYER.hit + BULLET.hit;
  if (s.bullets.some((b) => near(b.x, b.y, p.x, p.y, r, r))) return true;
  if (
    s.foes.some((f) =>
      near(
        f.x,
        f.y,
        p.x,
        p.y,
        FOES[/** @type {keyof typeof FOES} */ (f.kind)].hw,
        FOES[/** @type {keyof typeof FOES} */ (f.kind)].hh,
      ),
    )
  )
    return true;
  const b = s.boss;
  if (!b || b.dying) return false;
  if (bossPartAt(s, p.x, p.y, 0, 0) > -2) return true;
  return laserStage(b) === 2 && p.x < b.x && Math.abs(p.y - b.ly) < WARDEN_LASER.hh * SUB;
}

// Loses a glider when something hits it; the last one leads to the continue screen.
/** @param {State} s @param {GameEvent[]} events */
function checkPlayer(s, events) {
  const p = s.player;
  if (p.dead || p.inv || !playerHit(s)) return;
  blast(s, p.x, p.y, 3);
  s.lives--;
  s.level = Math.max(1, s.level - 1);
  p.dead = PLAYER.respawn;
  s.flash = 6;
  events.push({ type: 'hit' });
  if (s.lives <= 0) {
    s.phase = 'continue';
    s.timer = RUN.continueFrames;
    events.push({ type: 'continue?' });
  }
}

/** @param {State} s @param {GameEvent[]} events */
function pickUp(s, events) {
  const p = s.player;
  if (p.dead) return;
  s.items = s.items.filter((it) => {
    if (!near(it.x, it.y, p.x, p.y, 14, 12)) return true;
    if (it.kind === 'P' && s.level < LEVEL_MAX) s.level++;
    else if (it.kind === 'B' && s.bombs < BOMB.max) s.bombs++;
    else s.score += 1000;
    events.push({ type: 'item', kind: it.kind });
    return false;
  });
}

export { shotsHit, lanceHits, bombHits, checkPlayer, playerHit, pickUp, hurtFoe, hurtBoss, near };
