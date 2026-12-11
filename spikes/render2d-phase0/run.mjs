// Phase 0 measurements in Node (`node spikes/render2d-phase0/run.mjs`):
// 1. Determinism: 600-frame hash chains (free style at 640x360, NES-like style at
//    256x240), compared with expected.json (record with --record). demo.html shows the
//    same chains in a browser.
// 2. Speed: whole frames (draw list + render) by resolution, sprite count, sprite mix and
//    style rules.
import fs from 'node:fs';
import { CHAINS, chain, frameCost, cases } from './bench.mjs';

const expectedFile = new URL('./expected.json', import.meta.url);
const hashes = Object.fromEntries(Object.keys(CHAINS).map((k) => [k, chain(k)]));
if (process.argv.includes('--record')) {
  fs.writeFileSync(expectedFile, JSON.stringify({ frames: 600, chains: hashes }, null, 2) + '\n');
  console.log('recorded', hashes);
} else {
  const expected = JSON.parse(fs.readFileSync(expectedFile, 'utf8')).chains;
  for (const [k, h] of Object.entries(hashes)) {
    const ok = h === expected[k];
    console.log(`determinism ${k}: 600 frames, chain ${h} ${ok ? 'matches' : 'DIFFERS from ' + expected[k]}`);
    if (!ok) process.exitCode = 1;
  }
}
const now = () => performance.now();
for (const c of cases()) console.log('frame', JSON.stringify(frameCost(now, c)));
