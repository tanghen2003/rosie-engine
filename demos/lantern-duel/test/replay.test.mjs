// Lantern Duel: the bot plays a whole match against the CPU. Checks that it ends with a
// match result within the frame limit, that the player threw a special and both sides
// landed hits, that the state hashes and pictures are the same on every run and match
// test/expected.json (re-record with `node demos/lantern-duel/test/replay.test.mjs
// --record` after a deliberate change), and that the recorded inputs alone rebuild the run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GameHarness, fnv32 } from '@rosie-engine/core';
import { LanternDuel, Screen } from '../src/game.mjs';
import { createBot } from './bot.mjs';

const EXPECTED = new URL('expected.json', import.meta.url);
const LIMIT = 25000;

// One match, from the bot or from recorded inputs: the frame count, the result, what
// happened, and chains of state hashes and of pictures every 10 frames.
function play(source) {
  const screen = new Screen();
  const h = new GameHarness(LanternDuel, screen, 1);
  const inputs = [],
    seen = { special: 0, hits: [0, 0], blocks: 0, rounds: 0 };
  let result = null,
    states = '',
    pictures = '';
  const t0 = performance.now();
  while (!result && h.frame < LIMIT) {
    const input = Array.isArray(source) ? source[h.frame] : source(h.state);
    if (!input) break;
    inputs.push(input);
    const events = h.advance(input);
    for (const e of events) {
      if (e.type === 'special' && e.who === 0) seen.special++;
      if (e.type === 'hit') seen.hits[1 - e.who]++;
      if (e.type === 'block') seen.blocks++;
      if (e.type === 'ko' || e.type === 'timeup') seen.rounds++;
    }
    result = events.find((e) => e.type === 'match') ?? null;
    if (h.frame % 10 === 0 || result) {
      states = fnv32(new TextEncoder().encode(states + h.hash()));
      pictures = fnv32(
        new TextEncoder().encode(pictures + fnv32(new Uint8Array(screen.fb.pixels.buffer))),
      );
    }
  }
  const ms = (performance.now() - t0) / h.frame;
  return {
    frames: h.frame,
    result,
    seen,
    states,
    pictures,
    inputs,
    wins: h.state.fighters.map((f) => f.wins),
    ms,
  };
}

const a = play(createBot());
assert.ok(a.result, `no match result in ${LIMIT} frames`);
assert.ok(a.seen.special > 0, 'the player never threw a special');
assert.ok(a.seen.hits[0] > 0 && a.seen.hits[1] > 0, 'both sides should land hits');
assert.ok(a.seen.rounds >= 2, 'a match lasts at least two rounds');

const b = play(a.inputs);
assert.deepEqual(
  [b.frames, b.result, b.states, b.pictures],
  [a.frames, a.result, a.states, a.pictures],
  'the replay differs from the run',
);

const got = {
  frames: a.frames,
  winner: a.result.winner,
  wins: a.wins,
  states: a.states,
  pictures: a.pictures,
};
if (process.argv.includes('--record'))
  fs.writeFileSync(EXPECTED, JSON.stringify(got, null, 2) + '\n');
assert.deepEqual(got, JSON.parse(fs.readFileSync(EXPECTED, 'utf8')), 'differs from expected.json');
console.log(
  `PASS lantern-duel replay: ${a.frames} frames, ${a.seen.rounds} rounds, winner ${a.result.winner} (${a.wins.join('-')}), ${a.seen.special} specials, hits ${a.seen.hits.join('/')}, ${a.seen.blocks} blocks, ${a.ms.toFixed(2)} ms/frame`,
);
