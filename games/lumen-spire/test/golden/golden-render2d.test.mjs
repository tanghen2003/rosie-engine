// The same tapes drawn through render2d (renderPath 'render2d': NesConsole / SnesConsole
// drawTo into a Stage) must match the same golden recording frame for frame: the render2d
// translation gives the console renderer's pixels.
import fs from 'node:fs';
import { decodeTape, firstBehaviorDifference } from '@rosie-engine/core';
import { observe } from './capture.mjs';

const golden = JSON.parse(fs.readFileSync(new URL('./golden.json', import.meta.url), 'utf8'));
let frames = 0;
for (const run of golden.runs) {
  const tape = decodeTape(run.tape);
  const diff = firstBehaviorDifference(run.frames, observe(tape, 'render2d'));
  if (diff) {
    console.error(
      `seed ${tape.seed}: first difference at frame ${diff.frame} (render2d)\n  want ${diff.expected}\n  got  ${diff.actual}`,
    );
    process.exit(1);
  }
  frames += run.frames.length;
}
console.log(
  `PASS golden behaviour through render2d (${golden.runs.length} tapes, ${frames} frames identical)`,
);
