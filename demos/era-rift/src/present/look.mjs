// @ts-check
// What every era is told about the state, in whole pixels: where the player stands and in
// which pose, and where the foe and its studs are. Each era only chooses how to draw it.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { POSE } from '../content/art.mjs';
import { foeAt, grounded } from '../sim/rules.mjs';

const STUDS = 2; // with the foe and the player, 8 NES sprites on a line: the hardware's limit

function look(/** @type {import('../sim/rules.mjs').State} */ s) {
  const foe = foeAt(s);
  const studs = Array.from({ length: STUDS }, (_, k) => {
    const angle = (s.t * 28 + (k * 4096) / STUDS) & 4095,
      depth = -fixedCos(angle); // negative: in front of the foe
    return {
      x: foe.x + ((fixedSin(angle) * 23) >> 16),
      y: foe.y - ((depth * 6) >> 16),
      z: (depth * 23) >> 16,
    };
  });
  const pose = !grounded(s) ? POSE.jump : s.walk ? [1, 2, 0, 2][(s.walk >> 3) & 3] : POSE.stand;
  return {
    t: s.t,
    x: s.x >> 8,
    y: s.y >> 8,
    face: s.face,
    pose,
    stride: s.walk ? fixedSin((s.walk * 128) & 4095) : 0, // legs' swing, 16.16
    visible: !(s.hurt & 4),
    foe,
    studs,
  };
}

/** @typedef {ReturnType<typeof look>} Look */
export { look };
