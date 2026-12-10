// Observable behaviour (rendered pixels, events, music and sound) must match the golden
// recording frame for frame. To change behaviour on purpose, run `npm run golden:saltwind`
// against the new build and review the diff of golden.json.
import fs from 'node:fs';
import { decodeTape, firstBehaviorDifference } from '@rosie-engine/core';
import { observe } from './capture.mjs';

const golden = JSON.parse(fs.readFileSync(new URL('./golden.json', import.meta.url), 'utf8'));
let frames = 0;
for (const run of golden.runs) {
  const tape = decodeTape(run.tape);
  const diff = firstBehaviorDifference(run.frames, observe(tape));
  if (diff) {
    console.error(
      `seed ${tape.seed}: first difference at frame ${diff.frame}\n  want ${diff.expected}\n  got  ${diff.actual}`,
    );
    process.exit(1);
  }
  frames += run.frames.length;
}
console.log(
  `PASS saltwind golden behaviour (${golden.runs.length} tapes, ${frames} frames identical)`,
);
