// Color cycling on poly, the two ways: water and a waterfall whose colors flow because the
// game rotates one shared color table each frame, not because the texels change.
//
// 1. The direct path (a Framebuffer15, as PolyScreen hosts draw): every texture that uses
//    the table holds the same Uint16Array as its `clut`. Writing into that array changes
//    all of them at once; there is nothing to track per texture.
// 2. The console path (PolyConsole, the era's GPU): VramLayout gives textures that share a
//    table one place in video memory, as the hardware did. The game writes the new colors
//    into that row of VRAM with gpu.write, and every texture placed with it draws them from
//    the next primitive on. The array itself is only what upload first copied.
//
// Both paths draw the same pixels; this script checks that for every frame.
//
//   npm install && npx tsc -b && node examples/poly-color-cycle.mjs
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import { Framebuffer15, rgb15, sprite } from '@rosie-engine/poly';
import { PolyConsole } from '@rosie-engine/poly/console';

// Four blues that flow (indexes 1..4) and a white foam that stays (index 5).
const BLUES = [rgb15(16, 40, 120), rgb15(24, 72, 168), rgb15(48, 112, 208), rgb15(96, 160, 232)];
const FOAM = rgb15(232, 240, 248);

// One 16-color table for both textures.
const water = new Uint16Array(16);
water[5] = FOAM;

// Sets the flowing colors for a frame: each index takes the next blue every 4 frames.
function cycle(table, frame) {
  const k = Math.floor(frame / 4);
  for (let i = 0; i < 4; i++) table[1 + i] = BLUES[(i + k) % 4];
}

// 16 x 16 textures written by hand (texel 0 is transparent): diagonal waves for the pool,
// vertical streaks with foam at the bottom for the falls. Both use the same table array.
const texture = (texel) => ({
  w: 16,
  h: 16,
  shift: 4,
  depth: 4,
  texels: Uint8Array.from({ length: 256 }, (_, i) => texel(i & 15, i >> 4)),
  clut: water,
});
const pool = texture((x, y) => 1 + (((x + y) >> 2) % 4));
const falls = texture((x, y) => (y >= 14 ? 5 : 1 + (((y + (x >> 2)) >> 1) % 4)));

// The scene: the falls above the pool, tiled across a 64 x 48 picture.
function draw(fb, poolTex, fallsTex) {
  for (let x = 0; x < 64; x += 16) {
    sprite(fb, fallsTex, x, 0);
    sprite(fb, fallsTex, x, 16);
    sprite(fb, poolTex, x, 32);
  }
}

const FRAMES = 20;

// 1. Direct: write into the shared array, draw.
const direct = [];
{
  const fb = new Framebuffer15(64, 48);
  for (let f = 0; f < FRAMES; f++) {
    cycle(water, f);
    fb.clear(0);
    draw(fb, pool, falls);
    direct.push(Uint16Array.from(fb.pixels));
  }
}

// 2. Console: place both textures (one table place for the two), upload once, then write
// the table's row of VRAM each frame.
const viaConsole = [];
{
  const con = new PolyConsole({ width: 64, height: 48 }),
    layout = con.layout();
  cycle(water, 0);
  const placedPool = layout.place(pool),
    placedFalls = layout.place(falls),
    { clutX, clutY } = placedPool.vram;
  assert.deepEqual([placedFalls.vram.clutX, placedFalls.vram.clutY], [clutX, clutY]);
  con.gpu.upload(placedPool);
  con.gpu.upload(placedFalls);
  const row = new Uint16Array(16);
  row[5] = FOAM;
  for (let f = 0; f < FRAMES; f++) {
    cycle(row, f);
    con.gpu.write(clutX, clutY, 16, 1, row);
    const fb = con.begin();
    fb.clear(0);
    draw(fb, placedPool, placedFalls);
    con.end();
    const p = con.pictures[0];
    viaConsole.push(con.gpu.read(p.x, p.y, p.w, p.h));
  }
}

// The same pixels both ways, and the colors move: four different pictures, then again.
const hashes = direct.map((px) => fnv32(new Uint8Array(px.buffer)));
for (let f = 0; f < FRAMES; f++) assert.deepEqual(viaConsole[f], direct[f], `frame ${f}`);
assert.equal(new Set(hashes).size, 4, 'four phases of the cycle');
assert.equal(hashes[0], hashes[16], 'the cycle comes round after 16 frames');
assert.equal(direct[0][30 * 64], direct[8][30 * 64], 'the foam stays');
assert.notEqual(direct[0][40 * 64], direct[8][40 * 64], 'the pool flows');
console.log(`${FRAMES} frames, the same pixels on both paths; picture hashes by phase:`);
console.log(`  ${[0, 4, 8, 12].map((f) => hashes[f].toString(16).padStart(8, '0')).join(' ')}`);
