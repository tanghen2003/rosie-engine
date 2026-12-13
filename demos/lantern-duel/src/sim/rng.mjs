// @ts-check
// A seeded xorshift32 generator kept in the state as one integer, so the CPU's choices
// replay exactly.

/** The seed as a non-zero 32-bit state. @param {number} seed */
const seedRng = (seed) => (Math.imul(seed | 0, 0x9e3779b1) ^ 0x6d2b79f5) >>> 0 || 1;

/** Advances s.rng and returns 0 .. n - 1. @param {{ rng: number }} s @param {number} n */
function roll(s, n) {
  let x = s.rng;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.rng = x >>> 0;
  return s.rng % n;
}

export { seedRng, roll };
