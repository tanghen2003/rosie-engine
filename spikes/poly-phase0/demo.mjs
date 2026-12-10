// Browser side of the spike: draws the scene at 60 Hz (scaled 3x, pixelated), and on
// request measures frame cost and the 600-frame hash chain, to compare with Node.
import { fnv32 } from '@rosie-engine/core';
import { Framebuffer } from './raster.mjs';
import { W, H, renderFrame } from './scene.mjs';

const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const image = ctx.createImageData(W, H);
const fb = new Framebuffer(W, H);
const info = document.getElementById('info');
const cubesInput = document.getElementById('cubes');
let frame = 0;
let costs = [];

function tick() {
  const t0 = performance.now();
  renderFrame(fb, frame++, { cubes: Number(cubesInput.value) });
  fb.toRgba(image.data);
  ctx.putImageData(image, 0, 0);
  costs.push(performance.now() - t0);
  if (costs.length === 60) {
    const sorted = costs.sort((a, b) => a - b);
    info.textContent = `${fb.triangles} triangles · ${fb.filled.toLocaleString()} pixels filled · frame ${sorted[30].toFixed(2)} ms median, ${sorted[57].toFixed(2)} ms p95`;
    costs = [];
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

document.getElementById('check').addEventListener('click', () => {
  const off = new Framebuffer(W, H);
  let h = '';
  const t0 = performance.now();
  for (let f = 0; f < 600; f++) {
    renderFrame(off, f);
    h = fnv32(new TextEncoder().encode(h + fnv32(new Uint8Array(off.pixels.buffer))));
  }
  document.getElementById('chain').textContent =
    `600-frame chain ${h} (${h === EXPECTED ? 'matches Node' : 'DIFFERS from Node ' + EXPECTED}) in ${Math.round(performance.now() - t0)} ms`;
});
