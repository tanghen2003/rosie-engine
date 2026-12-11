// The reverse of the render2d NES translation: stageToNes turns a render2d frame into
// VirtualPpu state. Random frames that keep to STYLE_NES_STRICT convert, and PpuRenderer
// draws them to the same pixels as the Stage; frames the NES cannot show give reasons.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import { PpuRenderer } from '@rosie-engine/nes';
import {
  stageToNes,
  NES_SYSTEM_PALETTE,
  NES_COLORS,
  STYLE_NES_STRICT,
} from '@rosie-engine/nes/render2d';
import {
  Stage,
  Image2d,
  IndexedImage,
  Palette,
  tileset,
  tileMap,
  tileAttr,
  paletteLines,
  rgba,
} from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);

let seed = 4321;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;

const renderer = new PpuRenderer();
const nesPicture = (ppu) => {
  const out = new Uint8ClampedArray(256 * 240 * 4);
  renderer.render(ppu, NES_SYSTEM_PALETTE, out, { spriteLimit: true });
  return out;
};
// Converts and compares; returns the reasons when it does not convert.
function same(stage, name) {
  const want = fnv32(stage.render());
  const r = stageToNes(stage);
  if (!r.ok) return r.reasons;
  eq(fnv32(nesPicture(r.ppu)), want, name);
  return null;
}

const nesColor = () => NES_COLORS[rnd(64)];
const indices = (n, zeros = 3) => {
  const a = new Uint8Array(n);
  for (let i = 0; i < n; i++) a[i] = rnd(zeros) ? 1 + rnd(3) : 0;
  return a;
};

// ---- the guarantee: a STRICT frame converts ----
// Random frames full of things the NES cannot do. STYLE_NES_STRICT enforces most of its
// rules (it leaves out what breaks them); five are only checked. Whenever none of those
// five reports anything, the frame converts and PpuRenderer draws the same pixels.
const CHECK_ONLY = ['tileCount', 'onePalette', 'paletteRanges', 'scrollPlane', 'clip'];
// A quarter of the frames have no noise at all.
let noisy = true;
const odd = (p) => noisy && rnd(1000) < p * 1000;
let converted = 0,
  clean = 0,
  refused = 0,
  fixedUp = 0;
for (let k = 0; k < 200; k++) {
  noisy = k % 4 !== 0;
  const pal = new Palette(Array.from({ length: 32 }, nesColor));
  if (odd(0.2)) pal.set(5, rgba(rnd(256), rnd(256), rnd(256))); // not an NES colour
  const stage = new Stage(256, 240, STYLE_NES_STRICT);
  stage.begin(odd(0.2) ? rgba(rnd(256), rnd(256), rnd(256)) : nesColor());
  if (k % 7 === 3) stage.clip(8, 0, 248, 240);
  // Background: 64 tiles, a map with one palette per 2x2 cells (16x16).
  if (k % 9 !== 8) {
    const art = new IndexedImage(128, 32, indices(128 * 32), { palette: pal });
    const [mw, mh] = [
      [32, 30],
      [64, 60],
      [40, 36],
      [20, 20],
      [96, 12],
      [33, 31], // odd: wraps out of line with the plane
    ][k % 6];
    const tiles = [],
      attrs = [];
    const blockPal = Array.from({ length: ((mw + 1) >> 1) * ((mh + 1) >> 1) }, () => rnd(4));
    for (let y = 0; y < mh; y++)
      for (let x = 0; x < mw; x++) {
        tiles.push(rnd(5) ? 1 + rnd(64) : 0);
        attrs.push(
          tileAttr({
            palette: odd(0.002) ? rnd(4) : blockPal[(y >> 1) * ((mw + 1) >> 1) + (x >> 1)],
            flipX: odd(0.1),
            flipY: odd(0.05),
            front: odd(0.05),
          }),
        );
      }
    const lines = (range) => {
      if (rnd(2)) return undefined;
      const v = [];
      let now = rnd(range);
      for (let y = 0; y < 240; y++) {
        if (!rnd(30)) now = rnd(range);
        v.push(now);
      }
      return v;
    };
    const ts = tileset(art, 8),
      map = tileMap(mw, mh, tiles, attrs);
    stage.tilemap(ts, map, {
      paletteSize: 4,
      paletteOffset: odd(0.05) ? 16 : 0,
      scrollX: rnd(2000) - 1000,
      scrollY: rnd(2000) - 1000,
      wrap: k % 4 === 1 ? false : true,
      lineScrollX: lines(odd(0.1) ? 600 : 200),
      lineScrollY: lines(100),
      frontLayer: odd(0.3) ? 2 : undefined,
      mosaic: odd(0.1) ? 3 : 1,
      paletteLines: odd(0.1)
        ? paletteLines([{ line: 50, index: 2, color: nesColor() }])
        : undefined,
    });
    if (odd(0.2)) stage.tilemap(ts, tileMap(4, 4), { paletteSize: 4 }); // a second background
  }
  // Sprites: all 8x8 or all 8x16, now and then another size, in front of or behind the
  // background, with odd ones: tinted, see-through, row 0, off the left edge, RGBA...
  const tall = k % 2 === 1;
  const n = noisy ? rnd(80) : rnd(40);
  // Breaking a checked rule (a palette of its own, a background run): one sprite, now and then.
  const oddPalette = odd(0.05),
    oddRun = odd(0.05);
  for (let i = 0; i < n; i++) {
    const h = odd(0.03) ? (tall ? 8 : 16) : tall ? 16 : 8;
    const w = odd(0.02) ? 16 : 8;
    const img = odd(0.02)
      ? new Image2d(w, h, new Uint32Array(w * h).fill(nesColor()))
      : new IndexedImage(w, h, indices(w * h), {
          palette: i === 0 && oddPalette ? new Palette([0, nesColor()]) : pal,
        });
    const y = odd(0.02) ? -rnd(8) : noisy && i % 4 === 0 ? 100 + rnd(12) : 1 + rnd(235);
    const x = odd(0.02) ? -rnd(8) : rnd(252);
    stage.image(img.frame(), x, y, {
      layer: rnd(3) ? 1 : -1,
      paletteOffset:
        img instanceof IndexedImage ? (i === 0 && oddRun ? 4 : 16 + rnd(4) * 4) : undefined,
      flipX: !rnd(3),
      flipY: !rnd(3),
      tint: odd(0.02) ? rgba(200, 100, 50) : undefined,
      alpha: odd(0.03) ? 8 : odd(0.02) ? 0 : 16,
      angle: odd(0.02) ? 512 : 0,
      sprite: !odd(0.02),
      math: odd(0.02),
    });
  }
  if (odd(0.1)) stage.rect(10, 10, 30, 20, nesColor());
  if (odd(0.05)) {
    stage.clip(20, 20, 100, 100); // not a clip the NES can make
    stage.image(
      new IndexedImage(8, tall ? 16 : 8, indices(tall ? 128 : 64), { palette: pal }).frame(),
      30,
      30,
      {
        paletteOffset: 16,
      },
    );
  }
  if (odd(0.05)) stage.composite({ brightness: 8 });
  if (odd(0.05)) stage.lineBackground(Array.from({ length: 240 }, () => nesColor()));

  const v = stage.violations;
  if (v.length === 0) clean++;
  else fixedUp++;
  if (v.some((x) => CHECK_ONLY.includes(x.rule))) {
    refused++;
    continue;
  }
  const reasons = same(stage, `case ${k}`);
  if (reasons)
    assert.fail(
      `case ${k} keeps to STRICT (${v.map((x) => x.rule).join(', ') || 'no violations'}) but did not convert: ${reasons.join('; ')}`,
    );
  converted++;
}
ok(converted >= 100, `${converted} of 200 frames convert`);
ok(clean >= 20, `${clean} frames with no violations at all`);
ok(refused >= 20, `${refused} frames break a checked rule`);
ok(fixedUp - refused >= 30, 'frames that convert only after the enforced rules fixed them');

// ---- what the NES cannot show: the reasons ----
const plain = () => {
  const s = new Stage(256, 240);
  s.begin(NES_COLORS[0x0f]);
  return s;
};
const pal = new Palette(Array.from({ length: 32 }, (_, i) => NES_COLORS[(i * 5) % 64]));
const sprite = (h = 8) => new IndexedImage(8, h, new Uint8Array(8 * h).fill(1), { palette: pal });
const reasons = (s) => {
  const r = stageToNes(s);
  return r.ok ? [] : r.reasons;
};
const has = (s, re, m) =>
  ok(
    reasons(s).some((r) => re.test(r)),
    `${m}: ${reasons(s).join('; ')}`,
  );
{
  const s = plain();
  ok(stageToNes(s).ok, 'an empty frame converts');
  eq(same(s, 'backdrop only'), null);
}
has(new Stage(320, 240), /320x240, not 256x240/, 'size');
{
  const s = plain();
  s.rect(0, 0, 8, 8, NES_COLORS[1]);
  has(s, /rect: the NES draws only tiles and sprites/, 'rect');
}
{
  const s = plain();
  s.image(sprite().frame(), 20, 0, { paletteOffset: 16 });
  has(s, /on row 0 or above/, 'row 0');
}
{
  const s = plain();
  s.image(sprite().frame(), -3, 20, { paletteOffset: 16 });
  has(s, /partly off the left edge/, 'left edge');
}
{
  const s = plain();
  s.image(new Image2d(8, 8).frame(), 20, 20);
  has(s, /an RGBA image/, 'RGBA');
}
{
  const s = plain();
  s.image(sprite().frame(), 20, 20, { paletteOffset: 16, sprite: false });
  has(s, /sprite: false/, 'not a sprite');
}
{
  const s = plain();
  s.image(new IndexedImage(16, 16, new Uint8Array(256).fill(1), { palette: pal }).frame(), 20, 20, {
    paletteOffset: 16,
  });
  has(s, /16x16; NES sprites are 8x8 or 8x16/, 'size');
}
{
  const s = plain();
  s.image(sprite().frame(), 20, 20, { paletteOffset: 4 });
  has(s, /palette offset 4; NES sprites use runs 4..7/, 'sprite run');
}
{
  const s = plain();
  s.image(sprite().frame(), 20, 20, { paletteOffset: 16, alpha: 8 });
  has(s, /see-through/, 'alpha');
}
{
  const s = plain();
  const other = new Palette(Array.from({ length: 32 }, (_, i) => NES_COLORS[(i * 7 + 1) % 64]));
  s.image(sprite().frame(), 20, 20, { paletteOffset: 16 });
  s.image(sprite().frame(), 40, 20, { paletteOffset: 16, palette: other });
  has(s, /palette RAM 17: two draws need different colours/, 'palette RAM');
}
{
  const s = new Stage(256, 240);
  s.begin(0xff123456);
  has(s, /the background: colour #563412 is not an NES colour/, 'colour');
}
{
  const s = plain();
  s.image(sprite().frame(), 20, 20, { paletteOffset: 16 });
  s.clip(0, 0, 100, 240);
  s.image(sprite().frame(), 40, 20, { paletteOffset: 16 });
  has(s, /clip the NES cannot make/, 'clip');
}
// Background reasons.
const bgArt = new IndexedImage(16, 8, new Uint8Array(128).fill(1), { palette: pal });
{
  const s = plain();
  s.tilemap(tileset(bgArt, 8), tileMap(2, 1, [1, 2]), { paletteSize: 4 });
  s.tilemap(tileset(bgArt, 8), tileMap(2, 1, [1, 2]), { paletteSize: 4 });
  has(s, /more than one tilemap/, 'two tilemaps');
}
{
  const s = plain();
  s.tilemap(tileset(bgArt, 8), tileMap(2, 1, [1, 2], [tileAttr({ front: true }), 0]), {
    paletteSize: 4,
    frontLayer: 2,
  });
  has(s, /frontLayer/, 'frontLayer');
}
{
  const s = plain();
  s.tilemap(tileset(bgArt, 8), tileMap(2, 1, [1, 2]), { paletteSize: 4, paletteOffset: 16 });
  has(s, /colours 16..19; NES background palettes are runs 0..3/, 'background run');
}
{
  // Cells side by side in one 16x16 plane block with different palettes.
  const s = plain();
  s.tilemap(tileset(bgArt, 8), tileMap(2, 1, [1, 2], [0, tileAttr({ palette: 1 })]), {
    paletteSize: 4,
    wrap: false,
  });
  has(s, /needs two palettes/, 'attribute block');
}
{
  // Two row bands showing map columns 512 pixels apart at the same height: one plane cell.
  const s = plain();
  const two = new IndexedImage(
    16,
    8,
    new Uint8Array(128).map((_, i) => ((i & 15) < 8 ? 1 : 2)),
    {
      palette: pal,
    },
  );
  const t = Array.from({ length: 128 }, (_, i) => (i < 64 ? 1 : 2));
  s.tilemap(tileset(two, 8), tileMap(128, 1, t), {
    paletteSize: 4,
    lineScrollX: Array.from({ length: 240 }, (_, y) => (y < 120 ? 0 : 512)),
    lineScrollY: Array.from({ length: 240 }, (_, y) => (y < 120 ? 0 : -120)),
  });
  has(s, /more than a 512x480 plane holds/, 'plane');
}
{
  const s = plain();
  s.tilemap(tileset(new Image2d(8, 8), 8), tileMap(1, 1, [1]));
  has(s, /an RGBA tileset/, 'RGBA tiles');
}
{
  // 8x8 and 8x16 together: the 8x8 ones are 16 rows tall to the NES, which can crowd a
  // line the frame did not crowd. STRICT allows one sprite size per frame.
  const draw = (s) => {
    s.begin(NES_COLORS[0x0f]);
    s.image(sprite(16).frame(), 0, 100, { paletteOffset: 16 });
    for (let i = 0; i < 8; i++) s.image(sprite().frame(), 16 + i * 16, 92, { paletteOffset: 16 });
    for (let i = 0; i < 7; i++) s.image(sprite().frame(), 16 + i * 16, 101, { paletteOffset: 16 });
    return s;
  };
  has(draw(new Stage(256, 240)), /does not drop the ones the NES drops/, 'padding crowds a line');
  const strict = draw(new Stage(256, 240, STYLE_NES_STRICT));
  eq(
    strict.violations.map((v) => [v.rule, v.count]),
    [['spriteSizes', 15]],
  );
  eq(same(strict, 'one size'), null, 'STRICT leaves the 8x8 ones out, and it converts');
}

console.log(
  `stage to NES: ${checks} checks (${converted} of 200 random frames converted, ${clean} with no violations)`,
);
