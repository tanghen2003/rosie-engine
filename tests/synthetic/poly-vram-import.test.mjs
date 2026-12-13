// poly (experimental) VramImport: clut words, color tables and textures read out of video
// memory rectangles (4, 8 and 16 bits a texel, any corner, padding to powers of two), and
// TIM files built by hand. Synthetic data only.
import assert from 'node:assert/strict';
import {
  Framebuffer15,
  sprite,
  clutPosition,
  clutWord,
  clutFromVram,
  textureFromVram,
  readTim,
  timTexture,
} from '@rosie-engine/poly';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);
const img = (x, y, w, h, units) => ({ x, y, w, h, data: Uint16Array.from(units) });
const CLUT16 = Uint16Array.from({ length: 16 }, (_, i) => i * 0x421);

// Clut words: x in 16-unit steps in the low 6 bits, y in the next 9 (bit 15 unused).
{
  eq(clutPosition(0), { x: 0, y: 0 });
  eq(clutPosition((480 << 6) | (256 >> 4)), { x: 256, y: 480 });
  eq(clutPosition(0xffff), { x: 1008, y: 511 });
  eq(clutWord(256, 480), (480 << 6) | 16);
  for (const w of [0, 1, 0x1234, 0x7fff]) eq(clutWord(...Object.values(clutPosition(w))), w);
  throws(() => clutPosition(0x10000), /clut word 65536/);
  throws(() => clutWord(8, 0), /multiple of 16/);
  throws(() => clutWord(0, 512), /y 0\.\.511/);
}

// Color tables: 16 or 256 units from where the word points, copied out.
{
  const units = Array.from({ length: 32 * 2 }, (_, i) => i + 1);
  const vram = img(16, 100, 32, 2, units);
  eq([...clutFromVram(vram, clutWord(16, 101), 4)], units.slice(32, 48));
  eq([...clutFromVram(vram, clutWord(32, 100), 4)], units.slice(16, 32));
  const c = clutFromVram(vram, clutWord(16, 100), 4);
  c[0] = 999;
  eq(vram.data[0], 1, 'a copy, not a view');
  throws(() => clutFromVram(vram, clutWord(16, 100), 8), /vram unit 48,100: not in the 32x2/);
  throws(() => clutFromVram(vram, 0, 2), /clut depth 2/);
}

// 4 bits: four texels a unit, low nibble first; (u, v) inside the page, across units.
{
  const vram = img(64, 0, 2, 2, [0x3210, 0x7654, 0xba98, 0xfedc]);
  const t = textureFromVram(vram, { x: 64, y: 0, w: 8, h: 2, depth: 4, clut: CLUT16 });
  eq([t.w, t.h, t.shift, t.depth], [8, 2, 3, 4]);
  eq([...t.texels], [...Array(16).keys()]);
  eq(t.clut, CLUT16, 'the clut passed in, shared');
  const s = textureFromVram(vram, { x: 64, y: 0, u: 3, v: 1, w: 4, h: 1, depth: 4, clut: CLUT16 });
  eq([...s.texels], [11, 12, 13, 14], 'u 3: across the unit boundary');
  // Sides that are not powers of two: padded with texel 0.
  const p = textureFromVram(vram, { x: 64, y: 0, u: 1, w: 3, h: 3 - 1, depth: 4, clut: CLUT16 });
  eq([p.w, p.h], [4, 2]);
  eq([...p.texels], [1, 2, 3, 0, 9, 10, 11, 0]);
  throws(
    () => textureFromVram(vram, { x: 64, y: 0, w: 12, h: 1, depth: 4, clut: CLUT16 }),
    /vram unit 66,0/,
  );
  throws(() => textureFromVram(vram, { x: 64, y: 0, w: 4, h: 1, depth: 4 }), /needs a clut of 16/);
  throws(() => textureFromVram(vram, { x: 64, y: 0, w: 4, h: 1, depth: 2 }), /texture depth 2/);
  throws(() => textureFromVram(vram, { x: 64, y: 0, w: 0, h: 1, depth: 15 }), /texture 0x1/);
}

// 8 bits: two texels a unit, low byte first. 16 bits: units are the colors.
{
  const vram = img(0, 0, 2, 1, [0xbbaa, 0xddcc]);
  const clut = new Uint16Array(256);
  const t = textureFromVram(vram, { x: 0, y: 0, u: 1, w: 2, h: 1, depth: 8, clut });
  eq([...t.texels], [0xbb, 0xcc]);
  const d = textureFromVram(vram, { x: 0, y: 0, u: 1, w: 1, h: 1, depth: 15 });
  eq([d.depth, d.w, [...d.texels]], [15, 1, [0xddcc]]);
}

// Images outside video memory or with the wrong count of units.
{
  const o = { x: 0, y: 0, w: 1, h: 1, depth: 15 };
  throws(() => textureFromVram(img(1020, 0, 8, 1, Array(8).fill(0)), o), /8x1 at 1020,0: outside/);
  throws(() => textureFromVram(img(0, 0, 2, 2, [1, 2, 3]), o), /2x2: 3 units/);
}

// A TIM file by hand: 4 bits, a color-table block of two 16-color tables at (0, 480),
// then an 8 x 2 image at (640, 0).
const tim4 = () => {
  const words = [];
  const u32 = (n) => words.push(n & 0xffff, n >>> 16);
  u32(0x10);
  u32(8); // pixel mode 0, has a color table
  u32(12 + 32 * 2);
  words.push(0, 480, 16, 2);
  for (let i = 0; i < 32; i++) words.push(i === 16 ? 0x8000 : i * 0x21);
  u32(12 + 4 * 2);
  words.push(640, 0, 2, 2, 0x3210, 0x7654, 0xba98, 0x0fdc);
  return new Uint8Array(Uint16Array.from(words).buffer);
};
{
  const tim = readTim(tim4());
  eq(tim.depth, 4);
  eq([tim.image.x, tim.image.y, tim.image.w, tim.image.h], [640, 0, 2, 2]);
  eq([tim.clut.x, tim.clut.y, tim.clut.w, tim.clut.h], [0, 480, 16, 2]);
  const t0 = timTexture(tim),
    t1 = timTexture(tim, 1);
  eq([t0.w, t0.h, [...t0.texels].slice(12)], [8, 2, [12, 13, 15, 0]]);
  eq([t0.clut[1], t1.clut[0], t1.clut[1]], [0x21, 0x8000, 17 * 0x21]);
  throws(() => timTexture(tim, 2), /tim palette 2: the file has 2/);
  // Drawn as a sprite: texel 0 leaves the picture, the others are their colors.
  const fb = new Framebuffer15(8, 2);
  fb.clear(0x7fff);
  sprite(fb, t0, 0, 0);
  eq([fb.pixels[0], fb.pixels[1], fb.pixels[15]], [0x7fff, 0x21, 0x7fff]);
  eq(fb.pixels[14], 15 * 0x21);
}

// TIM files that are not textures or are cut short.
{
  const bytes = tim4();
  throws(() => readTim(new Uint8Array(8)), /not a TIM file/);
  const b24 = bytes.slice();
  b24[4] = 3;
  throws(() => readTim(b24), /pixel mode 3/);
  const noClut = bytes.slice();
  noClut[4] = 0;
  throws(() => readTim(noClut), /4-bit image without a color table/);
  throws(() => readTim(bytes.slice(0, bytes.length - 2)), /image block is cut short/);
  throws(() => readTim(bytes.slice(0, 20)), /color table block is cut short/);
  // 16 bits: no color table needed; the units are the texels.
  const direct = new Uint8Array(
    Uint16Array.from([0x10, 0, 2, 0, 12 + 2, 0, 5, 6, 1, 1, 0x1234]).buffer,
  );
  const tim = readTim(direct);
  eq([tim.depth, tim.clut, [...timTexture(tim).texels]], [15, null, [0x1234]]);
}

console.log(`PASS poly-vram-import (${checks} checks)`);
