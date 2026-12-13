// A bot that plays Lantern Duel's player side to the end of a match: it presses Start on
// the title, then fights from what it sees in the state. It guards (low against a sweep)
// when the CPU attacks near it or a shot comes, most of the time; from far off it throws
// with the real motion (down, down-forward, forward + Punch); at middle range it walks in
// or jumps in with a kick; up close it cycles punch, kick and sweep.
import { SUB } from '../src/content/tuning.mjs';
import { threatened } from '../src/sim/fighter.mjs';
import { PAD } from '../src/sim/pad.mjs';

const B = (/** @type {string[]} */ ...names) => names.reduce((m, n) => m | PAD.bit(n), 0);

function createBot() {
  let prev = 0,
    combo = 0;
  /** @type {number[]} */
  const queue = [];
  // Edges from the change in held buttons, as InputMapper would record them.
  const frame = (held) => {
    const edges = [];
    for (let b = 1; b <= 64; b <<= 1)
      if ((held ^ prev) & b) edges.push({ button: b, down: !!(held & b) });
    prev = held;
    return { held, edges };
  };
  const plan = (s) => {
    const me = s.fighters[0],
      foe = s.fighters[1];
    const fwd = foe.x >= me.x ? 'Right' : 'Left',
      back = fwd === 'Right' ? 'Left' : 'Right',
      d = Math.abs(foe.x - me.x) / SUB;
    const careful = (s.frame >> 3) % 10 < 6;
    if (careful && threatened(s, 0))
      return [foe.move === 'sweep' || foe.move === 'lowPunch' ? B('Down', back) : B(back)];
    if (me.move !== 'idle' && me.move !== 'walk' && me.move !== 'crouch' && me.move !== 'block')
      return [0];
    const mine = s.shots.some((sh) => sh.owner === 0);
    if (d > 110 && !mine && (s.frame >> 4) % 3 !== 0)
      return [B('Down'), B('Down', fwd), B(fwd, 'Punch'), 0, 0];
    if (d > 70) {
      if ((s.frame >> 4) % 9 === 0) return [B('Up', fwd), ...Array(16).fill(0), B('Kick'), 0];
      return [B(fwd)];
    }
    const hit = ['Punch', 'Kick', 'Down|Kick', 'Punch'][combo++ % 4];
    return [B(...hit.split('|')), ...Array(8).fill(0)];
  };
  return (s) => {
    if (s.phase === 'title' || s.phase === 'result')
      return frame(s.frame % 8 === 4 ? PAD.bit('Start') : 0);
    if (s.phase !== 'fight') return frame(0);
    if (!queue.length) queue.push(...plan(s));
    return frame(/** @type {number} */ (queue.shift()));
  };
}

export { createBot };
