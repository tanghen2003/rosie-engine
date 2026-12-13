// @ts-check
// The CPU fighter (fighter 1). Every so often it picks a plan from the distance and the
// seeded generator in the state: walk in, back off, guard, jump in, attack or throw. Between
// choices it follows the plan, and it guards when the player attacks if its last roll made
// it alert, and then also strikes back while a missed or blocked attack recovers. Its commands go through the same control() as the player's.
import { MOVES } from '../content/moves.mjs';
import { SUB } from '../content/tuning.mjs';
import { threatened } from './fighter.mjs';
import { roll } from './rng.mjs';

/** @typedef {import('./state.mjs').State} State */
/** @typedef {import('./fighter.mjs').Command} Command */

const ATTACKS = ['punch', 'kick', 'sweep', 'special'];

/** A plan for the distance d (world units). @param {State} s @param {number} d */
function choose(s, d) {
  const r = roll(s, 100),
    canThrow = !s.shots.some((sh) => sh.owner === 1);
  if (d > 170) {
    if (r < 30 && canThrow) return 'special';
    if (r < 75 || d > 230) return 'approach';
    return r < 88 ? 'jumpIn' : 'wait';
  }
  if (d > 75) {
    if (r < 30) return 'approach';
    if (r < 48) return d < 100 ? 'kick' : 'approach';
    if (r < 62 && canThrow) return 'special';
    if (r < 74) return 'jumpIn';
    return r < 90 ? 'guard' : 'crouch';
  }
  if (r < 30) return 'punch';
  if (r < 52) return 'kick';
  if (r < 70) return 'sweep';
  if (r < 90) return 'guard';
  return 'retreat';
}

/** The CPU's command for this frame. @param {State} s @returns {Command} */
function cpuCommand(s) {
  const me = s.fighters[1],
    foe = s.fighters[0],
    ai = s.ai;
  const toward = Math.sign(foe.x - me.x) || me.facing,
    d = Math.abs(foe.x - me.x) / SUB;
  /** @type {Command} */
  const cmd = { dx: 0, up: false, down: false, press: '' };
  if (ai.alert && threatened(s, 1)) {
    [cmd.dx, cmd.down] = [-toward, foe.move === 'sweep' || foe.move === 'lowPunch'];
    return cmd;
  }
  // Punishes an attack that missed or was blocked while it recovers.
  const m = MOVES[foe.move];
  if (ai.alert && m && d < 64 && foe.y === 0 && foe.mframe === m.startup + m.active + 1) {
    cmd.press = foe.move === 'sweep' ? 'kick' : 'punch';
    return cmd;
  }
  if (ai.timer > 0) ai.timer--;
  else {
    ai.plan = choose(s, d);
    ai.alert = roll(s, 100) < 80;
    ai.timer = d > 75 ? 8 + roll(s, 14) : 4 + roll(s, 8);
    if (ATTACKS.includes(ai.plan))
      cmd.press = ai.plan === 'sweep' ? 'kick' : /** @type {Command['press']} */ (ai.plan);
    if (ai.plan === 'sweep') cmd.down = true;
    if (ai.plan === 'jumpIn') [cmd.up, cmd.dx] = [true, toward];
    return cmd;
  }
  if (ai.plan === 'approach') cmd.dx = toward;
  else if (ai.plan === 'retreat' || ai.plan === 'guard') cmd.dx = -toward;
  else if (ai.plan === 'crouch') [cmd.down, cmd.dx] = [true, -toward];
  else if (ai.plan === 'sweep') cmd.down = true;
  else if (ai.plan === 'jumpIn' && me.move === 'jump' && d < 80 && me.vy < 40) cmd.press = 'kick';
  return cmd;
}

export { cpuCommand };
