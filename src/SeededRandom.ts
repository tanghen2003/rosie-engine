// A seeded random generator whose whole state is one 32-bit integer (xorshift32), so it can
// live in the game state: snapshots copy it, and a replay draws the same numbers. Keep the
// integer in the state and pass it through these functions:
//   s.rng = seedRandom(seed);
//   s.rng = nextRandom(s.rng); const pick = s.rng % 6;
// or let randomBelow do both steps on a field of an object.

// A non-zero state from any seed (0 is a valid seed; xorshift32 never leaves 0).
function seedRandom(seed: number): number {
  return (Math.imul(seed | 0, 0x9e3779b1) ^ 0x6d2b79f5) >>> 0 || 1;
}

// The next state after x: a number in 1 .. 2^32 - 1.
function nextRandom(x: number): number {
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0 || 1;
}

// Advances o[key] and returns a whole number in 0 .. n - 1.
function randomBelow<K extends string>(o: Record<K, number>, key: K, n: number): number {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`random range ${n}`);
  o[key] = nextRandom(o[key]);
  return o[key] % n;
}

export { seedRandom, nextRandom, randomBelow };
