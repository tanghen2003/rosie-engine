// The game's random numbers: xorshift32 kept in the state, so replays repeat them.
import { State } from './state.js';

function next(s: State): number {
  let x = s.rng | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.rng = x >>> 0 || 1;
  return s.rng;
}

// An integer in [0, n).
function randInt(s: State, n: number): number {
  return next(s) % n;
}

// true with odds k in n.
function chance(s: State, k: number, n: number): boolean {
  return randInt(s, n) < k;
}

export { next, randInt, chance };
