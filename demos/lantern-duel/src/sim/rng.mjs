// @ts-check
// The CPU's dice: core's seeded generator, kept in the state as one integer (s.rng), so
// its choices replay exactly.
import { randomBelow, seedRandom } from '@rosie-engine/core';

/** The seed as a non-zero 32-bit state. */
const seedRng = seedRandom;

/** Advances s.rng and returns 0 .. n - 1. @param {{ rng: number }} s @param {number} n */
const roll = (s, n) => randomBelow(s, 'rng', n);

export { seedRng, roll };
