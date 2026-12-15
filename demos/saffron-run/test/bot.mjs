// A bot that drives Saffron Run: it presses Start, then steers for a point of the trail some
// way ahead, to the side of stones and dust devils, and uses the wind where the trail runs
// straight. `lazy` makes it leave the skiff where it is (to lose).
import { fixedAtan2 } from '@rosie-engine/core';
import { SUB } from '../src/content/tuning.mjs';
import { DEVIL_SPOTS, THINGS, TRAIL, beside, gap, length } from '../src/sim/course.mjs';
import { devilAt } from '../src/sim/skiff.mjs';
import { PAD } from '../src/sim/pad.mjs';

const turn = (a, b) => ((a - b + 2048) & 4095) - 2048;

function createBot({ lazy = false } = {}) {
  let prev = 0;
  // Edges from the change in held buttons, as InputMapper would record them.
  const frame = (...names) => {
    const held = names.reduce((m, n) => m | PAD.bit(n), 0),
      edges = [];
    for (let b = 1; b <= 64; b <<= 1)
      if ((held ^ prev) & b) edges.push({ button: b, down: !!(held & b) });
    prev = held;
    return { held, edges };
  };
  // The number of the trail point nearest (x, z).
  const nearest = (x, z) =>
    TRAIL.reduce(
      (best, p, i) => {
        const d = length(gap(x, p.x), gap(z, p.z));
        return d < best.d ? { d, i } : best;
      },
      { d: 1e9, i: 0 },
    ).i;
  return (s) => {
    if (s.phase === 'title') return frame(...(s.frame > 30 && s.frame % 8 === 0 ? ['Start'] : []));
    if (s.phase !== 'run' || lazy) return frame();
    const k = s.skiff,
      x = k.x / SUB,
      z = k.z / SUB;
    const i = nearest(x, z),
      aim = TRAIL[(i + 4) % TRAIL.length];
    // What is in the way ahead: go by it on the side with more room.
    const things = [...THINGS, ...DEVIL_SPOTS.map((_, n) => devilAt(n, s.frame + 25))];
    let side = 0;
    for (const t of things) {
      const dx = gap(t.x, x),
        dz = gap(t.z, z),
        far = length(dx, dz);
      const off = turn(fixedAtan2(dx, dz), k.heading);
      if (far > 330 || Math.abs(off) > 700) continue;
      const j = nearest(t.x, t.z),
        p = TRAIL[j];
      const right = turn(fixedAtan2(gap(t.x, p.x), gap(t.z, p.z)), p.heading) > 0;
      if (length(gap(t.x, p.x), gap(t.z, p.z)) < 110) side = right ? -58 : 58;
    }
    const to = beside(aim, side);
    const off = turn(fixedAtan2(gap(to.x, x), gap(to.z, z)), k.heading);
    const bend = Math.abs(turn(TRAIL[(i + 9) % TRAIL.length].heading, k.heading));
    return frame(
      'Go',
      ...(off > 40 ? ['Right'] : off < -40 ? ['Left'] : []),
      ...(bend < 200 && k.wind > 60 && side === 0 ? ['Wind'] : []),
    );
  };
}

export { createBot };
