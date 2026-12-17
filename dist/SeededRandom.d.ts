declare function seedRandom(seed: number): number;
declare function nextRandom(x: number): number;
declare function randomBelow<K extends string>(o: Record<K, number>, key: K, n: number): number;
export { seedRandom, nextRandom, randomBelow };
