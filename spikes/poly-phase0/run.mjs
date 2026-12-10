// Phase 0 decision-gate measurements in Node (`node spikes/poly-phase0/run.mjs`):
// 1. Speed: textured triangles per 60 Hz frame (16.7 ms), whole frames with transform,
//    ordering table and raster; and raw raster throughput for PS1-sized triangles.
// 2. Determinism: a hash chain over 600 rendered frames, compared with expected.json
//    (record it with --record). Browsers show the same chain on demo.html.
import fs from 'node:fs';
import { fnv32 } from '@rosie-engine/core';
import { Framebuffer, triangle } from './raster.mjs';
import { W, H, renderFrame, TEXTURE } from './scene.mjs';

const now = () => performance.now();
const fb = new Framebuffer(W, H);

function chain(frames) {
  let h = '';
  for (let f = 0; f < frames; f++) {
    renderFrame(fb, f);
    h = fnv32(new TextEncoder().encode(h + fnv32(new Uint8Array(fb.pixels.buffer))));
  }
  return h;
}

// Whole frames: how many cubes fit in 16.7 ms.
function frameCost(cubes, frames = 120) {
  for (let f = 0; f < 20; f++) renderFrame(fb, f, { cubes }); // warm up
  const t0 = now();
  let tris = 0,
    drawn = 0,
    filled = 0;
  for (let f = 0; f < frames; f++) {
    tris += renderFrame(fb, f, { cubes });
    drawn += fb.triangles;
    filled += fb.filled;
  }
  const ms = (now() - t0) / frames;
  return { cubes, ms: +ms.toFixed(3), submitted: tris / frames, drawn: drawn / frames, pixels: filled / frames };
}

// Raw raster: textured-shaded triangles of about `size` pixels on a side.
function rasterThroughput(size, mode = 'texture-shaded') {
  let r = 7;
  const rnd = (n) => ((r = (Math.imul(r, 1103515245) + 12345) >>> 0) % n);
  const tris = Array.from({ length: 4000 }, () => {
    const x = rnd(W - size),
      y = rnd(H - size);
    const v = (dx, dy, u, vv) => ({ x: x + dx, y: y + dy, u, v: vv, r: 128, g: 128, b: 128 });
    return [v(0, 0, 0, 0), v(size, rnd(size >> 1), 63, 0), v(rnd(size), size, 0, 63)];
  });
  for (const t of tris.slice(0, 500)) triangle(fb, mode, ...t, TEXTURE);
  const t0 = now();
  for (let k = 0; k < 5; k++) for (const t of tris) triangle(fb, mode, ...t, TEXTURE);
  const perMs = (5 * tris.length) / (now() - t0);
  return { size, mode, perFrame: Math.round(perMs * (1000 / 60)) };
}

const expectedFile = new URL('./expected.json', import.meta.url);
const hash = chain(600);
if (process.argv.includes('--record')) {
  fs.writeFileSync(expectedFile, JSON.stringify({ frames: 600, chain: hash }, null, 2) + '\n');
  console.log(`recorded chain ${hash}`);
} else {
  const expected = JSON.parse(fs.readFileSync(expectedFile, 'utf8'));
  console.log(`determinism: 600 frames, chain ${hash} ${hash === expected.chain ? 'matches' : 'DIFFERS from ' + expected.chain}`);
  if (hash !== expected.chain) process.exitCode = 1;
}
for (const cubes of [3, 50, 150, 300]) console.log('frame', JSON.stringify(frameCost(cubes)));
for (const size of [16, 32, 64]) console.log('raster', JSON.stringify(rasterThroughput(size)));
console.log('raster', JSON.stringify(rasterThroughput(32, 'texture')));
console.log('raster', JSON.stringify(rasterThroughput(32, 'gouraud')));
