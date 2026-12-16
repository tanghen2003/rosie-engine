// The in-page side of the browser golden check. run.mjs bundles this file with esbuild and
// loads it into each browser. It replays every game's golden tapes through the same
// observe() the Node golden suites use (rendered pixels, events, music, sound) and compares
// each frame with the recording made under Node, then plays Saffron Run's bot run. It needs no
// canvas: the pixels come from the engine's software renderers, so this checks the browser's
// JavaScript engine. One more check draws with WebGL (webgl.mjs).
import { decodeTape, firstBehaviorDifference } from '@rosie-engine/core';
import { checkStageGl } from './webgl.mjs';
import * as lumen from '../../games/lumen-spire/test/golden/capture.mjs';
import * as saltwind from '../../games/saltwind-saga/test/golden/capture.mjs';
import * as glowmoth from '../../games/glowmoth-hollow/test/golden/capture.mjs';
import * as firefly from '../../games/firefly-night/test/golden/capture.mjs';
import { play as saffronPlay } from '../../demos/saffron-run/test/play.mjs';
import { createBot as saffronBot } from '../../demos/saffron-run/test/bot.mjs';
import saffronExpected from '../../demos/saffron-run/test/expected.json';
import lumenGolden from '../../games/lumen-spire/test/golden/golden.json';
import saltwindGolden from '../../games/saltwind-saga/test/golden/golden.json';
import glowmothGolden from '../../games/glowmoth-hollow/test/golden/golden.json';
import fireflyGolden from '../../games/firefly-night/test/golden/golden.json';

// The quad console, through a demo's bot run: no tape, but chains of hashes of the state,
// the pictures and the sound, recorded under Node.
function saffron() {
  const { frames, end, states, pictures, sound } = saffronPlay(saffronBot());
  const got = JSON.stringify({ frames, runFrames: end?.frames, states, pictures, sound }),
    want = JSON.stringify(saffronExpected);
  const diff = got === want ? null : { frame: 'unknown', expected: want, actual: got };
  return { frames, diff };
}

// One check per game and drawing path, as the Node golden suites run them.
const CHECKS = [
  { name: 'lumen-spire', observe: lumen.observe, golden: lumenGolden, path: 'ppu' },
  { name: 'lumen-spire render2d', observe: lumen.observe, golden: lumenGolden, path: 'render2d' },
  { name: 'saltwind-saga', observe: saltwind.observe, golden: saltwindGolden, path: 'ppu' },
  {
    name: 'saltwind-saga render2d',
    observe: saltwind.observe,
    golden: saltwindGolden,
    path: 'render2d',
  },
  { name: 'glowmoth-hollow', observe: glowmoth.observe, golden: glowmothGolden },
  { name: 'firefly-night', observe: firefly.observe, golden: fireflyGolden },
  { name: 'saffron-run', run: saffron },
];

// Replays one check's tapes. Returns its frame count, time and first difference (or null).
function runCheck(name) {
  const check = CHECKS.find((c) => c.name === name);
  const start = performance.now();
  if (check.run) return { name, ...check.run(), ms: performance.now() - start };
  let frames = 0;
  for (const run of check.golden.runs) {
    const tape = decodeTape(run.tape);
    const diff = firstBehaviorDifference(run.frames, check.observe(tape, check.path));
    if (diff)
      return { name, frames, ms: performance.now() - start, diff: { seed: tape.seed, ...diff } };
    frames += run.frames.length;
  }
  return { name, frames, ms: performance.now() - start, diff: null };
}

// The WebGL check, with a result like runCheck's (`skipped` without WebGL2).
async function runWebgl(name) {
  const start = performance.now();
  return { name, ...(await checkStageGl()), ms: performance.now() - start };
}

globalThis.rosieGolden = {
  names: [...CHECKS.map((c) => c.name), 'StageGl'],
  runCheck: (name) => (name === 'StageGl' ? runWebgl(name) : runCheck(name)),
};
