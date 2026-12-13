// poly (experimental) video memory layout: pictures, textures in texture pages and color
// tables placed in 1024 x 512 units by the hardware's rules, the budget report, the debug
// picture, packVram and the hardware check's vram rule. Synthetic data only.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  VramLayout,
  VRAM_WIDTH,
  VRAM_HEIGHT,
  unitsFor,
  packVram,
  polyTexture,
  directTexture,
  subTexture,
  semiTexture,
  sprite,
  Framebuffer15,
  HardwareCheck,
  POLY_LIMITS_STRICT,
  PixelFont,
} from '@rosie-engine/poly';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);

const colors = (n) => Array.from({ length: n }, (_, i) => [i * 8, 255 - i * 8, 100]);
const tex4 = (w, h) => polyTexture(w, h, new Uint8Array(w * h).fill(1), colors(3));
const tex8 = (w, h) => polyTexture(w, h, new Uint8Array(w * h).fill(20), colors(30));
const tex15 = (w, h) => directTexture(w, h, new Uint16Array(w * h).fill(0x1234));
const place = (t) => [t.vram.x, t.vram.y, t.vram.clutX, t.vram.clutY];

eq([VRAM_WIDTH, VRAM_HEIGHT], [1024, 512]);
eq([unitsFor(64, 4), unitsFor(64, 8), unitsFor(64, 15), unitsFor(2, 4)], [16, 32, 64, 1]);

// --- pictures ---
{
  const v = new VramLayout();
  eq(v.framebuffers(320, 240, { double: true }), [
    [0, 0],
    [0, 240],
  ]);
  // 480 rows do not fit twice under each other: side by side.
  eq(new VramLayout().framebuffers(512, 480, { double: true }), [
    [0, 0],
    [512, 0],
  ]);
  throws(() => new VramLayout().framebuffers(640, 480, { double: true }), /two 640x480 pictures/);
  eq(new VramLayout().framebuffers(640, 480), [[0, 0]]);
  throws(() => new VramLayout().framebuffers(0, 240), /picture 0x240/);
  throws(() => new VramLayout().framebuffers(1025, 2), /a 1025x2 picture do not fit/);
}

// --- textures in pages, color tables from the bottom ---
{
  const v = new VramLayout();
  v.framebuffers(320, 240, { double: true });
  const a = v.place(tex4(64, 64));
  // The first page clear of the pictures is at x 320 (a multiple of 64); 64 texels of 16
  // colors are 16 units across; the 16-color table goes on the bottom row.
  eq(place(a), [320, 0, 0, 511]);
  const b = v.place(tex8(32, 32));
  // 32 texels of 256 colors are 16 units: beside a, at a multiple of its own width.
  eq(place(b), [336, 0, 16, 511]);
  const c = v.place(tex15(16, 16));
  eq(place(c), [352, 0, 0, 0]); // direct color: no table
  // The same texels share a place; a window shares it too; a semi table is a new table.
  const again = v.place({ ...a });
  eq(place(again), place(a));
  eq(place(v.place(subTexture(a, 16, 16, 16, 16))), place(a));
  eq(place(v.place(semiTexture(a))), [320, 0, 272, 511]);
  eq(
    v.areas.map((r) => r.kind),
    ['picture', 'picture', 'texture', 'clut', 'texture', 'clut', 'texture', 'clut'],
  );
  // The report: bytes by kind adding up to 1 MiB, and the pages in use.
  const r = v.report();
  eq(r.pictures, 320 * 240 * 2 * 2);
  eq(r.textures, (16 * 64 + 16 * 32 + 16 * 16) * 2);
  eq(r.cluts, (16 + 256 + 16) * 2);
  eq(r.pictures + r.textures + r.cluts + r.free, 1024 * 1024);
  eq(r.pages, [[320, 0]]);
  // Unchanged texture data, with the place added.
  eq(a.texels, tex4(64, 64).texels);
  ok(!('vram' in tex4(4, 4)));
}

// Alignment: a texture sits at a multiple of its size inside its page.
{
  const v = new VramLayout();
  const small = v.place(tex4(16, 8)); // 4 units
  const big = v.place(tex4(32, 32)); // 8 units, rows at a multiple of 32
  eq([small.vram.x, small.vram.y], [0, 0]);
  eq([big.vram.x % 8, big.vram.y % 32], [0, 0]);
  eq([big.vram.x, big.vram.y], [8, 0]);
  // A full page of 16 colors is 64 units: a page to itself.
  const page = v.place(tex4(256, 256));
  eq([page.vram.x, page.vram.y], [64, 0]);
}

// Too large, or no room left.
{
  throws(
    () => new VramLayout().place(polyTexture(512, 4, new Uint8Array(2048), [[1, 1, 1]])),
    /512x4 texture is larger than a texture page/,
  );
  const v = new VramLayout();
  v.framebuffers(320, 240, { double: true });
  // A 256 x 256 direct-color texture spans 256 units from a page corner: right of the
  // pictures there is room at x 320 and 576, in both rows of pages (832 + 256 is past
  // the edge).
  const placed = [];
  throws(() => {
    for (let i = 0; i < 20; i++) placed.push(v.place(tex15(256, 256)));
  }, /VRAM full: no room for a 256x256 texture at depth 15/);
  eq(
    placed.map((t) => [t.vram.x, t.vram.y]),
    [
      [320, 0],
      [576, 0],
      [320, 256],
      [576, 256],
    ],
  );
  // A 256-color table needs 256 units on one row.
  const w = new VramLayout();
  w.framebuffers(1024, 512);
  throws(() => w.place(tex8(8, 8)), /VRAM full/);
}

// --- packVram and the picture are deterministic ---
{
  const set = [tex4(64, 64), tex8(64, 32), tex15(32, 32), tex4(16, 16)];
  const one = packVram(set, { width: 320, height: 240, double: true });
  const two = packVram(set, { width: 320, height: 240, double: true });
  eq(one.textures.map(place), two.textures.map(place));
  const pic = one.layout.picture();
  eq(pic.length, 1024 * 512 * 4);
  eq(fnv32(pic), fnv32(two.layout.picture()));
  // A picture unit is dark blue; free memory black; the direct texture shows its color.
  eq([...pic.subarray(0, 4)], [24, 32, 72, 255]);
  eq([...pic.subarray((511 * 1024 + 1023) * 4, (511 * 1024 + 1024) * 4)], [0, 0, 0, 255]);
  const d = one.textures[2].vram,
    o = (d.y * 1024 + d.x) * 4,
    c = 0x1234;
  const ch = (v) => (v << 3) | (v >> 2);
  eq([...pic.subarray(o, o + 3)], [ch(c & 31), ch((c >> 5) & 31), ch((c >> 10) & 31)]);
  eq(packVram([]).textures, []);
}

// --- the hardware check's vram rule ---
{
  const run = (fb, draw) => {
    const check = new HardwareCheck({ vram: { mode: 'check', double: true } });
    check.begin(fb);
    draw(fb);
    return check.end();
  };
  eq(
    run(new Framebuffer15(320, 240), (fb) => sprite(fb, tex4(64, 64), 0, 0)),
    [],
  );
  eq(
    run(new Framebuffer15(640, 480), () => {}),
    [{ rule: 'vram', count: 1, message: 'VRAM: two 640x480 pictures do not fit' }],
  );
  // Six full pages of direct color do not fit beside two 320 x 240 pictures.
  const big = Array.from({ length: 6 }, () => tex15(256, 256));
  const r = run(new Framebuffer15(320, 240), (fb) => {
    for (const t of big) sprite(fb, t, 0, 0, { w: 8, h: 8 });
  });
  eq(r[0].message, 'VRAM full: no room for a 256x256 texture at depth 15');
  // The strict preset has the rule; left out, `double` follows the picture's height: two
  // pictures up to 256 rows, one for interlaced pictures (640 x 480 fits once).
  eq(POLY_LIMITS_STRICT.vram, { mode: 'check' });
  const strict = (fb) => {
    const c = new HardwareCheck({ vram: POLY_LIMITS_STRICT.vram });
    c.begin(fb);
    fb.clear(0);
    return c.end();
  };
  eq(strict(new Framebuffer15(640, 480)), []);
  eq(strict(new Framebuffer15(320, 240)), []);
}

// A texture with its own place keeps it, and the check sees overlaps and page crossings.
{
  const v = new VramLayout();
  v.framebuffers(320, 240);
  const own = { ...tex4(64, 64), vram: { x: 448, y: 0, clutX: 32, clutY: 500 } };
  eq(place(v.place(own)), [448, 0, 32, 500]);
  eq(place(v.place({ ...own })), [448, 0, 32, 500]); // the same texels: shared
  // A texture placed by the layout goes elsewhere.
  ok(place(v.place(tex4(64, 64)))[0] !== 448);
  throws(
    () => v.place({ ...tex4(16, 16), vram: { x: 452, y: 8, clutX: 0, clutY: 0 } }),
    /16x16 texture at 452,8 overlaps something else/,
  );
  throws(
    () => v.place({ ...tex4(64, 64), vram: { x: 504, y: 0, clutX: 0, clutY: 0 } }),
    /crosses a texture page/,
  );
  throws(
    () => v.place({ ...tex4(16, 16), vram: { x: 600, y: 300, clutX: 8, clutY: 0 } }),
    /16-color table at 8,0 overlaps or is misaligned/,
  );
  throws(
    () => new VramLayout().place({ ...tex4(16, 16), vram: { x: 0, y: 250, clutX: 0, clutY: 0 } }),
    /crosses a texture page/,
  );
  // semiTexture's new table has no place yet: the copy drops `vram`.
  ok(!('vram' in semiTexture(own)));
  // In the hardware check: a texture placed over the picture.
  const c = new HardwareCheck({ vram: { mode: 'check' } });
  const fb = new Framebuffer15(320, 240);
  c.begin(fb);
  fb.clear(0);
  sprite(fb, { ...tex4(16, 16), vram: { x: 0, y: 0, clutX: 0, clutY: 511 } }, 0, 0);
  eq(c.end()[0].message, 'VRAM: a 16x16 texture at 0,0 overlaps something else');
}

// The check's packing is reused while the frame uses the same texels, tables and places,
// even through new texture objects, and redone when they change.
{
  const c = new HardwareCheck({ vram: { mode: 'check' } }),
    fb = new Framebuffer15(320, 240),
    base = tex4(64, 64);
  const run = (draw) => {
    c.begin(fb);
    fb.clear(0);
    draw();
    const r = c.end();
    return [r, c.packed];
  };
  const [, p1] = run(() => sprite(fb, { ...base }, 0, 0));
  const [, p2] = run(() => sprite(fb, { ...base }, 0, 0));
  ok(p1 === p2, 'same texels and tables: the packing is reused');
  const [, p3] = run(() => sprite(fb, tex4(64, 64), 0, 0));
  ok(p3 !== p2, 'new texels: packed again');
  const [r4, p4] = run(() =>
    sprite(fb, { ...base, vram: { x: 0, y: 0, clutX: 0, clutY: 0 } }, 0, 0),
  );
  ok(p4 !== p3);
  eq(r4[0].rule, 'vram');
}

// Text counts towards video memory: a pixel font's glyph sheet is a 16-color texture.
{
  const font = new PixelFont();
  eq([font.sheet.w, font.sheet.h, font.sheet.depth], [64, 32, 4]);
  ok(font.sheet === font.sheet);
  const c = new HardwareCheck({ vram: { mode: 'check' } }),
    fb = new Framebuffer15(320, 240);
  c.begin(fb);
  fb.clear(0);
  font.draw(fb, 'HI', 0, 0);
  eq(c.end(), []);
  eq([...c.meter.textures.keys()], [font.sheet.texels]);
}

console.log(`PASS poly-vram (${checks} checks)`);
