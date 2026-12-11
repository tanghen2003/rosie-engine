// Measurements shared by Node (run.mjs) and the browser page (demo.mjs), so both print the
// same table.
import { fnv32 } from '@rosie-engine/core';
import { Stage } from './stage.mjs';
import { buildFrame, PALETTE64 } from './scene.mjs';

const NES_STYLE = { spritesPerLine: 8, spriteMode: 'enforce', palette: PALETTE64, paletteMode: 'enforce' };

// Hash chains over 600 frames: the free style at 640x360, and an NES-like style.
const CHAINS = {
  free: { width: 640, height: 360, sprites: 500, style: {} },
  nes: { width: 256, height: 240, sprites: 64, style: NES_STYLE },
};

function chain(name, frames = 600) {
  const c = CHAINS[name];
  const stage = new Stage(c.width, c.height, c.style);
  let h = '';
  for (let f = 0; f < frames; f++) {
    buildFrame(stage, f, { sprites: c.sprites });
    h = fnv32(new TextEncoder().encode(h + fnv32(stage.render())));
  }
  return h;
}

// Median and p95 of whole frames (build the draw list + render), in ms.
function frameCost(now, { width, height, sprites, mix = 'mixed', style = {}, frames = 120 }) {
  const stage = new Stage(width, height, style);
  for (let f = 0; f < 20; f++) {
    buildFrame(stage, f, { sprites, mix });
    stage.render();
  }
  const times = [];
  for (let f = 20; f < 20 + frames; f++) {
    const t0 = now();
    buildFrame(stage, f, { sprites, mix });
    stage.render();
    times.push(now() - t0);
  }
  times.sort((a, b) => a - b);
  const q = (p) => +times[Math.min(times.length - 1, Math.floor(p * times.length))].toFixed(2);
  return { size: `${width}x${height}`, sprites, mix, style: style.spritesPerLine ? 'nes' : style.palette ? 'palette' : 'free', median: q(0.5), p95: q(0.95), dropped: stage.stats.rowsDropped };
}

function cases() {
  const out = [];
  for (const [width, height] of [
    [256, 240],
    [640, 360],
    [1280, 720],
  ])
    for (const sprites of [100, 500, 1000, 2000, 4000]) out.push({ width, height, sprites });
  for (const mix of ['plain', 'alpha', 'turned']) out.push({ width: 640, height: 360, sprites: 1000, mix });
  out.push({ width: 640, height: 360, sprites: 500, style: { palette: NES_STYLE.palette, paletteMode: 'enforce' } });
  out.push({ width: 256, height: 240, sprites: 64, style: NES_STYLE });
  out.push({ width: 768, height: 720, sprites: 500, style: NES_STYLE });
  return out;
}

export { CHAINS, chain, frameCost, cases, NES_STYLE };
