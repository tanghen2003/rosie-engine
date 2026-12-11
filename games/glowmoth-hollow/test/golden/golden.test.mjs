// Replays the tapes in golden.json and compares every frame's picture hash and events with
// the recording. A difference names the first frame that changed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeTape, firstBehaviorDifference } from '@rosie-engine/core';
import { observe } from './capture.mjs';

const { runs } = JSON.parse(fs.readFileSync(new URL('./golden.json', import.meta.url), 'utf8'));
let frames = 0;
for (const [i, run] of runs.entries()) {
  const got = observe(decodeTape(run.tape));
  const diff = firstBehaviorDifference(run.frames, got);
  assert.equal(diff, null, `tape ${i}: first difference ${JSON.stringify(diff)}`);
  frames += got.length;
}
console.log(`glowmoth-hollow golden: ${runs.length} tapes, ${frames} frames match`);
