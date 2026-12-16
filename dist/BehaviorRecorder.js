// Golden-behaviour testing: run a tape through a game and record one observation string per
// frame (rendered pixels, events, sound, whatever the caller chooses). Observations depend
// only on what the game outputs, not on the shape of its state, so they survive refactors
// that reorganise the state; that is what makes them a safety net for restructuring.
//
// Typical use: record once against a known-good build, store the strings with the tape,
// and fail the test on the first frame that differs.
import { GameHarness } from './GameHarness.js';
// 32-bit FNV-1a of bytes, as 8 hex digits (e.g. for a rendered frame).
function fnv32(bytes) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++)
        h = Math.imul(h ^ bytes[i], 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
}
// Runs `inputs` from `seed` (the run's start) on a fresh output and returns one observation
// per frame. `present` runs as usual after every step; nothing is presented before the first
// step. A game with `prepare` must be prepared for the start first (await prepareGame).
function recordBehavior(game, createOutput, seed, inputs, observe) {
    const output = createOutput();
    const h = new GameHarness(game, output, seed);
    return inputs.map((input) => observe(output, h.advance(input), h.frame));
}
// First differing frame (1-based), or null when both lists are identical.
function firstBehaviorDifference(expected, actual) {
    const n = Math.max(expected.length, actual.length);
    for (let i = 0; i < n; i++)
        if (expected[i] !== actual[i])
            return { frame: i + 1, expected: expected[i], actual: actual[i] };
    return null;
}
export { fnv32, recordBehavior, firstBehaviorDifference };
