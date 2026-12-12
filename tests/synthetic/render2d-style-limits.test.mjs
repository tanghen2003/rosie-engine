// render2d style rules for hardware limits past the look: spritesPerFrame, spriteSizes,
// tileCount, paletteBlock, backgroundLayers and effects, in check mode (draws as asked,
// reports) and enforce mode (applies the rule), and the STRICT presets.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  Stage,
  Image2d,
  IndexedImage,
  Palette,
  rgba,
  tileset,
  tileMap,
  tileAttr,
  paletteLines,
  checkOnly,
  STYLE_EFFECTS,
  BitmapFont,
} from '@rosie-engine/render2d';
import { STYLE_NES, STYLE_NES_STRICT, NES_COLORS } from '@rosie-engine/nes/render2d';
import { STYLE_SNES, STYLE_SNES_STRICT } from '@rosie-engine/snes/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, m) => (assert.throws(f, m), checks++);

const px = (stage, x, y) => {
  const b = stage.render();
  const o = (y * stage.width + x) * 4;
  return rgba(b[o], b[o + 1], b[o + 2], b[o + 3]);
};
const rules = (stage) => stage.violations.map((v) => [v.rule, v.count]);
const BLACK = rgba(0, 0, 0);
const WHITE = rgba(255, 255, 255);
const RED = rgba(255, 0, 0);
const GREEN = rgba(0, 255, 0);
const BLUE = rgba(0, 0, 255);
const solid = (w, h, c) => new Image2d(w, h, new Uint32Array(w * h).fill(c));
const BOX = solid(8, 8, WHITE);

// ---- presets and validation ----
{
  ok(new Stage(256, 240, STYLE_NES_STRICT), 'NES strict at 256x240');
  ok(new Stage(256, 224, STYLE_SNES_STRICT), 'SNES strict at 256x224');
  for (const k of Object.keys(STYLE_NES)) ok(k in STYLE_NES_STRICT, `NES strict keeps ${k}`);
  for (const k of Object.keys(STYLE_SNES)) ok(k in STYLE_SNES_STRICT, `SNES strict keeps ${k}`);
  eq(STYLE_NES_STRICT.effects.allowed, ['lineScroll']);
  eq(STYLE_EFFECTS.length, 10);
  const bad = (style, re) => throws(() => new Stage(8, 8, style), re);
  bad({ tileCount: { mode: 'enforce', limit: 4 } }, /tileCount can only be 'check'/);
  bad({ effects: { mode: 'check', allowed: ['sparkles'] } }, /unknown style effect "sparkles"/);
  bad({ effects: { mode: 'check' } }, /effects needs a list/);
  bad({ spriteSizes: { mode: 'check', sizes: [] } }, /spriteSizes needs a list/);
  bad({ spriteSizes: { mode: 'check', sizes: [[8]] } }, /entries are \[width, height\]/);
  bad({ spriteSizes: { mode: 'check', sizes: [[8, 0]] } }, /integers 1..4096/);
  bad({ spritesPerFrame: { mode: 'check', limit: 0 } }, /spritesPerFrame limit/);
  bad({ paletteBlock: { mode: 'never', size: 16 } }, /paletteBlock must be/);
  bad({ backgroundLayers: { mode: 'check', limit: 0 } }, /backgroundLayers limit/);
  ok(new Stage(8, 8, { effects: { mode: 'enforce', allowed: [] } }), 'no effects at all');
}

// ---- spritesPerFrame ----
{
  const draw = (mode) => {
    const s = new Stage(64, 8, { spritesPerFrame: { mode, limit: 3 } });
    s.begin(BLACK);
    for (let i = 0; i < 5; i++) s.image(BOX.frame(), i * 8, 0, { layer: i });
    s.image(BOX.frame(), 48, 0, { sprite: false }); // not a sprite
    s.image(BOX.frame(), 100, 0); // off the picture
    return s;
  };
  const c = draw('check');
  eq(rules(c), [['spritesPerFrame', 2]]);
  eq(c.violations[0].message, '5 images on the picture; the limit is 3');
  eq([px(c, 0, 0), px(c, 8, 0), px(c, 48, 0)], [WHITE, WHITE, WHITE], 'check draws them all');
  const e = draw('enforce');
  eq(
    [0, 8, 16, 24, 32, 48].map((x) => px(e, x, 0)),
    [BLACK, BLACK, WHITE, WHITE, WHITE, WHITE],
    'the two behind are not drawn',
  );
  // Dropped images do not count for spritesPerLine.
  const both = new Stage(64, 8, {
    spritesPerFrame: { mode: 'enforce', limit: 2 },
    spritesPerLine: { mode: 'check', limit: 2 },
  });
  both.begin();
  for (let i = 0; i < 4; i++) both.image(BOX.frame(), i * 8, 0);
  eq(rules(both), [['spritesPerFrame', 2]], 'no spritesPerLine report');
}

// ---- spriteSizes ----
{
  const sizes = [
    [8, 8],
    [8, 16],
  ];
  const draw = (mode) => {
    const s = new Stage(32, 16, { spriteSizes: { mode, sizes } });
    s.begin(BLACK);
    s.image(BOX.frame(), 0, 0);
    s.image(solid(8, 16, WHITE).frame(), 8, 0);
    s.image(solid(16, 16, RED).frame(), 16, 0);
    s.image(solid(4, 4, GREEN).frame(), 28, 12, { sprite: false }); // not a sprite
    return s;
  };
  const c = draw('check');
  eq(rules(c), [['spriteSizes', 1]]);
  eq(c.violations[0].message, 'a 16x16 image (allowed: 8x8, 8x16)');
  eq([c.violations[0].x, c.violations[0].y], [16, 0]);
  eq(px(c, 16, 0), RED);
  const e = draw('enforce');
  eq([px(e, 16, 0), px(e, 8, 15), px(e, 28, 12)], [BLACK, WHITE, GREEN]);
  // An image output() drops does not mark another command live.
  const out = new Stage(8, 8, { spriteSizes: { mode: 'enforce', sizes } });
  const src = new Stage(4, 4);
  src.begin(RED);
  out.begin(BLACK);
  out.image(BOX.frame(), 0, 0);
  out.output(src, 0, 0, { sprite: true });
  eq([out.commands, px(out, 0, 0)], [1, WHITE]);
}

// ---- tileCount ----
{
  // Eight 8x8 tiles, each a different colour.
  const art = new Image2d(64, 8);
  for (let t = 0; t < 8; t++)
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) art.pixels[y * 64 + t * 8 + x] = rgba(t * 30, 0, 0);
  const ts = tileset(art, 8);
  const map = tileMap(8, 1, [1, 2, 3, 4, 5, 1, 2, 0]);
  const s = new Stage(32, 8, { tileCount: { mode: 'check', limit: 3 } });
  s.begin();
  s.tilemap(ts, map, { wrap: false }); // shows cells 0..3: tiles 1-4
  eq(rules(s), [['tileCount', 1]]);
  eq(s.violations[0].message, '4 different tiles of one tileset shown; the limit is 3');
  s.begin();
  s.tilemap(ts, map, { wrap: false, scrollX: 32 }); // cells 4..7: tiles 5, 1, 2 and empty
  eq(rules(s), [], 'only the tiles that show count');
  // Two tilemaps of one tileset share the count; another tileset counts on its own.
  s.begin();
  s.tilemap(ts, tileMap(4, 1, [1, 2, 1, 2]));
  s.tilemap(ts, tileMap(4, 1, [3, 4, 3, 4]));
  s.tilemap(tileset(new Image2d(64, 8), 8), tileMap(4, 1, [5, 6, 7, 5]));
  eq(rules(s), [['tileCount', 1]]);
  // A tilemap with a frontLayer counts its tiles once.
  s.begin();
  const fm = tileMap(4, 1, [1, 2, 3, 1], [0, tileAttr({ front: true }), 0, 0]);
  s.tilemap(ts, fm, { frontLayer: 5 });
  eq(rules(s), [], 'frontLayer');
}

// ---- paletteBlock ----
{
  // Two 8x8 tiles of index 1; runs of 4 colours: run 0 red, run 1 green, run 2 blue.
  const img = new IndexedImage(16, 8, new Uint8Array(128).fill(1));
  const pal = new Palette([0, RED, 0, 0, 0, GREEN, 0, 0, 0, BLUE, 0, 0]);
  const ts = tileset(img, 8);
  const P = (n) => tileAttr({ palette: n });
  // 4x2 cells = two 16x16 blocks.
  // Block 0: palettes 0 0 / 0 1 -> one cell off.
  // Block 1: its first cell is empty (palette 2, not counted), so the next one sets it: 0.
  const map = tileMap(
    4,
    2,
    [1, 1, 0, 2, 2, 1, 1, 1],
    [P(0), P(0), P(2), P(0), P(0), P(1), P(0), P(0)],
  );
  const draw = (mode, o = {}) => {
    const s = new Stage(32, 16, { paletteBlock: { mode, size: 16 } });
    s.begin(BLACK);
    s.tilemap(ts, map, { palette: pal, paletteSize: 4, wrap: false, ...o });
    return s;
  };
  const c = draw('check');
  eq(rules(c), [['paletteBlock', 1]]);
  eq(c.violations[0].message, "cells whose palette differs from their 16x16 block's");
  eq(px(c, 8, 8), GREEN, 'check draws the cell as asked');
  const e = draw('enforce');
  eq(rules(e), [['paletteBlock', 1]]);
  eq([px(e, 8, 8), px(e, 0, 0), px(e, 24, 0)], [RED, RED, RED], 'drawn with the block palette');
  eq(map.attrs[5], P(1), "the game's map is not changed");
  // The same through an affine map (every cell checked).
  const a = draw('enforce', { affine: { a: 256, b: 0, c: 0, d: 256 } });
  eq([rules(a), px(a, 8, 8)], [[['paletteBlock', 1]], RED]);
  // A block of one tile: always fine. RGBA tilesets have no palette numbers.
  const s = new Stage(32, 16, { paletteBlock: { mode: 'check', size: 8 } });
  s.begin();
  s.tilemap(ts, map, { palette: pal, paletteSize: 4 });
  s.tilemap(tileset(new Image2d(8, 8), 8), map);
  eq(rules(s), []);
}

// ---- backgroundLayers ----
{
  const ts = tileset(solid(8, 8, RED), 8),
    ts2 = tileset(solid(8, 8, GREEN), 8);
  const draw = (mode) => {
    const s = new Stage(8, 8, { backgroundLayers: { mode, limit: 1 } });
    s.begin(BLACK);
    s.tilemap(ts, tileMap(1, 1, [1]), { frontLayer: 3 });
    s.tilemap(ts2, tileMap(1, 1, [1]), { layer: 1 });
    return s;
  };
  const c = draw('check');
  eq(
    [rules(c), c.violations[0].message, px(c, 0, 0)],
    [[['backgroundLayers', 1]], 'more than 1 tilemap layers in a frame', GREEN],
  );
  eq(px(draw('enforce'), 0, 0), RED, 'the second tilemap is not drawn');
  // One map drawn again is one layer.
  const again = new Stage(8, 8, { backgroundLayers: { mode: 'check', limit: 1 } });
  again.begin();
  const one = tileMap(1, 1, [1]);
  again.tilemap(ts, one);
  again.tilemap(ts, one, { screen: 'sub' });
  eq(rules(again), [], 'the same map twice');
  // Counted per frame.
  const s = draw('check');
  s.begin();
  s.tilemap(ts, tileMap(1, 1, [1]));
  eq(rules(s), []);
}

// ---- effects ----
{
  // Each effect: a draw with it and the same draw without it.
  const grad = new Image2d(16, 16);
  for (let i = 0; i < 256; i++) grad.pixels[i] = rgba(i, 255 - i, (i * 7) & 255);
  const gts = tileset(grad, 8);
  const gmap = tileMap(2, 2, [1, 2, 3, 4]);
  const idx = new IndexedImage(16, 16, new Uint8Array(256).fill(1), {
    palette: new Palette([0, RED]),
  });
  const rows = (f) => Array.from({ length: 16 }, (_, y) => f(y));
  const scenes = {
    lineScroll: (s, on) => s.tilemap(gts, gmap, on ? { lineScrollX: rows((y) => y) } : {}),
    paletteLines: (s, on) =>
      s.image(idx.frame(), 0, 0, {
        paletteLines: on ? paletteLines([{ line: 4, index: 1, color: BLUE }]) : undefined,
      }),
    lineBackground: (s, on) => on && s.lineBackground(rows((y) => rgba(y * 16, 0, 0))),
    affine: (s, on) => s.tilemap(gts, gmap, on ? { affine: { a: 128, b: 0, c: 0, d: 128 } } : {}),
    colorMath: (s, on) => {
      if (on) s.composite({ math: { fixed: rgba(64, 64, 64) } });
      s.image(grad.frame(), 0, 0, { math: on });
    },
    // Without colour math the sub screen does not show.
    subScreen: (s, on) => {
      s.image(grad.frame(), 0, 0, { math: on });
      if (!on) return;
      s.composite({ math: { with: 'sub' } });
      s.rect(0, 0, 8, 8, RED, { screen: 'sub' });
    },
    brightness: (s, on) => {
      s.image(grad.frame(), 0, 0);
      if (on) s.composite({ brightness: 7 });
    },
    mosaic: (s, on) => s.image(grad.frame(), 0, 0, { mosaic: on ? 4 : 1 }),
    window: (s, on) => {
      s.windowSpans({ left: 4, right: 9 });
      s.image(grad.frame(), 0, 0, on ? { window: { w1: 'inside' } } : {});
    },
    colorWindow: (s, on) => {
      s.image(grad.frame(), 0, 0);
      s.windowSpans({ left: 4, right: 9 });
      s.composite({ colorWindow: on ? { w1: 'inside', clip: 'inside' } : undefined });
    },
  };
  const effectOf = { subScreen: 'colorMath', colorWindow: 'window' };
  for (const [name, draw] of Object.entries(scenes)) {
    const effect = effectOf[name] ?? name;
    const pic = (style, on) => {
      const s = new Stage(16, 16, style);
      s.begin(BLACK);
      draw(s, on);
      return s;
    };
    const plain = fnv32(pic({}, false).render());
    const asked = fnv32(pic({}, true).render());
    ok(plain !== asked, `${name}: the effect shows`);
    const c = pic({ effects: { mode: 'check', allowed: [] } }, true);
    eq(rules(c), [['effects', { colorMath: 2, subScreen: 3 }[name] ?? 1]], `${name}: reported`);
    eq(c.violations[0].message, `${effect} is not allowed (allowed: none)`);
    eq(fnv32(c.render()), asked, `${name}: check draws it`);
    const e = pic({ effects: { mode: 'enforce', allowed: [] } }, true);
    eq(fnv32(e.render()), plain, `${name}: enforce leaves it out`);
    const allowed = pic({ effects: { mode: 'enforce', allowed: [effect] } }, true);
    eq([rules(allowed), fnv32(allowed.render())], [[], asked], `${name}: allowed`);
  }
}

// ---- draws, indexedArt, tint, spriteArea, oneSize ----
{
  const ip = new Palette(Array.from({ length: 32 }, (_, i) => NES_COLORS[i]));
  const ix = (w, h, o = {}) =>
    new IndexedImage(w, h, new Uint8Array(w * h).fill(1), { palette: ip, ...o });
  const pic = (style, draw) => {
    const s = new Stage(32, 32, style);
    s.begin(BLACK);
    draw(s);
    return s;
  };
  // draws
  const shapes = (s) => {
    s.rect(0, 0, 4, 4, RED);
    s.line(0, 8, 8, 8, RED);
    s.image(BOX.frame(), 16, 0, { sprite: false });
    s.image(BOX.frame(), 16, 16);
  };
  const dc = pic({ draws: { mode: 'check', allowed: ['sprite'] } }, shapes);
  eq(rules(dc), [['draws', 3]]);
  eq(dc.violations[0].message, 'rect is not allowed (allowed: sprite)');
  const de = pic({ draws: { mode: 'enforce', allowed: ['sprite'] } }, shapes);
  eq([de.commands, px(de, 0, 0), px(de, 16, 16)], [1, BLACK, WHITE]);
  const dt = pic({ draws: { mode: 'enforce', allowed: [] } }, (s) =>
    s.tilemap(tileset(BOX, 8), tileMap(1, 1, [1])),
  );
  eq([rules(dt), dt.commands], [[['draws', 1]], 0]);
  // text: one report per call; enforce draws no glyph but still measures.
  const font = new BitmapFont(solid(1, 1, WHITE), { width: 1, height: 1, chars: 'a' });
  const tc = pic({ draws: { mode: 'check', allowed: ['sprite'] } }, (s) =>
    s.text(font, 'aaa', 0, 0),
  );
  eq([rules(tc), tc.commands, px(tc, 2, 0)], [[['draws', 1]], 3, WHITE]);
  const te = new Stage(8, 8, { draws: { mode: 'enforce', allowed: ['sprite'] } });
  te.begin();
  eq([te.text(font, 'aaa', 0, 0), te.commands], [3, 0]);
  // indexedArt
  const art = (s) => {
    s.image(BOX.frame(), 0, 0);
    s.image(ix(8, 8).frame(), 8, 0);
    s.image(ix(8, 8, { transparentZero: false }).frame(), 16, 0);
    s.tilemap(tileset(BOX, 8), tileMap(1, 1, [1]), { layer: -1 });
  };
  eq(rules(pic({ indexedArt: 'check' }, art)), [['indexedArt', 3]]);
  eq(pic({ indexedArt: 'enforce' }, art).commands, 1);
  // tint
  const tinted = (s) => s.image(BOX.frame(), 0, 0, { tint: RED });
  eq(
    [rules(pic({ tint: 'check' }, tinted)), px(pic({ tint: 'check' }, tinted), 0, 0)],
    [[['tint', 1]], RED],
  );
  eq(px(pic({ tint: 'enforce' }, tinted), 0, 0), WHITE);
  // spriteArea
  const edge = (s) => {
    s.image(BOX.frame(), -2, 5);
    s.image(BOX.frame(), 10, 0);
    s.image(BOX.frame(), 20, 1);
    s.image(BOX.frame(), -2, 20, { sprite: false });
  };
  const ac = pic({ spriteArea: { mode: 'check', left: 0, top: 1 } }, edge);
  eq(
    [rules(ac), ac.violations[0].message],
    [[['spriteArea', 2]], 'a sprite at (-2, 5); sprites start at x 0, y 1'],
  );
  eq(pic({ spriteArea: { mode: 'enforce', left: 0, top: 1 } }, edge).commands, 2);
  // spriteSizes oneSize: the first sprite sets the frame's size.
  const sizes = {
    sizes: [
      [8, 8],
      [8, 16],
    ],
    oneSize: true,
  };
  const mixed = (s) => {
    s.image(solid(8, 16, WHITE).frame(), 0, 0);
    s.image(BOX.frame(), 8, 0);
    s.image(BOX.frame(), 16, 0, { sprite: false });
  };
  const oc = pic({ spriteSizes: { mode: 'check', ...sizes } }, mixed);
  eq(
    [rules(oc), oc.violations[0].message],
    [[['spriteSizes', 1]], "a 8x8 image; this frame's sprites are 8x16"],
  );
  eq(pic({ spriteSizes: { mode: 'enforce', ...sizes } }, mixed).commands, 2);
}

// ---- frontLayer and tileFlip effects, tileCount countEmpty ----
{
  const two = new Image2d(16, 8);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 16; x++) two.pixels[y * 16 + x] = x < 4 ? RED : x < 8 ? GREEN : BLUE;
  const ts = tileset(two, 8);
  const map = tileMap(2, 1, [1, 2], [tileAttr({ flipX: true }), tileAttr({ front: true })]);
  const pic = (mode) => {
    const s = new Stage(16, 8, { effects: { mode, allowed: [] } });
    s.begin(BLACK);
    s.tilemap(ts, map, { frontLayer: 4 });
    return s;
  };
  const c = pic('check');
  eq(rules(c), [['effects', 2]], 'frontLayer and one flipped cell');
  eq([px(c, 0, 0), px(c, 7, 0)], [GREEN, RED], 'check draws the flip');
  const e = pic('enforce');
  eq([px(e, 0, 0), px(e, 7, 0), e.commands], [RED, GREEN, 1], 'enforce: unflipped, one layer');
  eq(map.attrs[0], tileAttr({ flipX: true }), "the game's map is not changed");
  const s = new Stage(32, 8, { tileCount: { mode: 'check', limit: 2, countEmpty: true } });
  s.begin();
  s.tilemap(ts, tileMap(4, 1, [1, 2, 0, 1]));
  eq(rules(s), [['tileCount', 1]], 'the empty cell counts');
}

// ---- onePalette, paletteRanges ----
{
  const a = new Palette(Array.from({ length: 32 }, (_, i) => NES_COLORS[i]));
  const b = new Palette(Array.from({ length: 32 }, (_, i) => NES_COLORS[i]));
  const c = new Palette(Array.from({ length: 32 }, (_, i) => NES_COLORS[63 - i]));
  const img = (p) => new IndexedImage(8, 8, new Uint8Array(64).fill(3), { palette: p });
  const s = new Stage(32, 16, {
    onePalette: 'check',
    paletteRanges: { mode: 'check', tilemap: [0, 15], sprite: [16, 31] },
  });
  s.begin();
  s.image(img(a).frame(), 0, 0, { paletteOffset: 16 });
  s.image(img(b).frame(), 8, 0, { paletteOffset: 28 }); // same colours, another Palette
  s.image(img(a).frame(), 16, 0, { paletteOffset: 12 }); // 12..15: tile colours
  s.image(img(c).frame(), 24, 0, { paletteOffset: 16 }); // other colours
  s.image(img(a).frame(), 0, 8, { paletteOffset: 30 }); // 30..33: past 31
  s.tilemap(tileset(img(a), 8), tileMap(2, 1, [1, 1], [0, tileAttr({ palette: 4 })]), {
    paletteSize: 4,
  });
  eq(rules(s), [
    ['paletteRanges', 3],
    ['onePalette', 1],
  ]);
  eq(s.violations[0].message, 'tilemap colours outside 0..15');
  const only = new Stage(32, 8, { paletteRanges: { mode: 'check', sprite: [16, 31] } });
  only.begin();
  only.image(img(a).frame(), 16, 0, { paletteOffset: 12 });
  eq(only.violations[0].message, 'sprite colours outside 16..31 (palette offset 12)');
  throws(() => new Stage(8, 8, { onePalette: 'enforce' }), /onePalette can only be 'check'/);
  throws(
    () => new Stage(8, 8, { paletteRanges: { mode: 'check', sprite: [9, 3] } }),
    /first is past last/,
  );
  throws(
    () => new Stage(8, 8, { paletteRanges: { mode: 'check', sprite: [9] } }),
    /is \[first, last\]/,
  );
}

// ---- scrollPlane ----
{
  const ip = new Palette(Array.from({ length: 16 }, (_, i) => NES_COLORS[i]));
  const ts = tileset(new IndexedImage(16, 8, new Uint8Array(128).fill(1), { palette: ip }), 8);
  const rule = { scrollPlane: { mode: 'check', width: 64, height: 16, block: 16 } };
  const pic = (map, o = {}) => {
    const s = new Stage(64, 16, rule);
    s.begin();
    s.tilemap(ts, map, { paletteSize: 4, ...o });
    return s;
  };
  // A map the size of the plane, scrolled anywhere: fine.
  const fits = tileMap(8, 2, [1, 2, 1, 2, 1, 2, 1, 2, 2, 1, 2, 1, 2, 1, 2, 1]);
  eq(rules(pic(fits, { scrollX: 37, scrollY: -5 })), []);
  // A 10-cell-wide map: its repeat lands on the plane out of line.
  const wide = tileMap(
    10,
    2,
    Array.from({ length: 20 }, (_, i) => 1 + (i % 3 === 0 ? 1 : 0)),
  );
  const r = pic(wide, { scrollX: 44 }); // nine cells show: the first and last share a plane column
  eq(
    rules(r).map(([n]) => n),
    ['scrollPlane'],
  );
  eq(r.violations[0].message, 'different cells shown at one place of the 64x16 plane');
  // Two palettes in one 16x16 block of the plane.
  const blocks = tileMap(8, 2, Array(16).fill(1), [
    0,
    tileAttr({ palette: 1 }),
    ...Array(14).fill(0),
  ]);
  eq(pic(blocks).violations[0].message, 'two palettes in one 16x16 block of the plane');
  throws(
    () => new Stage(8, 8, { scrollPlane: { mode: 'enforce', width: 8, height: 8 } }),
    /can only be 'check'/,
  );
}

// ---- clip ----
{
  const pic = (draw) => {
    const s = new Stage(32, 16, { clip: { mode: 'check', lefts: [0, 8] } });
    s.begin();
    draw(s);
    return rules(s);
  };
  eq(
    pic((s) => (s.clip(8, 0, 24, 16), s.image(BOX.frame(), 8, 0), s.image(BOX.frame(), 16, 0))),
    [],
  );
  eq(
    pic((s) => (s.clip(0, 0, 20, 16), s.image(BOX.frame(), 0, 0))),
    [['clip', 1]],
    'right edge',
  );
  eq(
    pic((s) => {
      s.image(BOX.frame(), 0, 0);
      s.clip(8, 0, 24, 16);
      s.image(BOX.frame(), 8, 0);
    }),
    [['clip', 1]],
    'two lefts for images',
  );
  throws(
    () => new Stage(8, 8, { clip: { mode: 'enforce', lefts: [0] } }),
    /clip can only be 'check'/,
  );
}

// ---- validation of the new rules ----
{
  const bad = (style, re) => throws(() => new Stage(8, 8, style), re);
  bad({ draws: { mode: 'check', allowed: ['sprites'] } }, /unknown style draw "sprites"/);
  bad({ draws: { mode: 'check' } }, /draws needs a list/);
  bad({ indexedArt: 'yes' }, /indexedArt must be/);
  bad({ tint: 'no' }, /tint must be/);
  bad({ spriteArea: { mode: 'check', left: 0.5, top: 0 } }, /spriteArea left and top/);
  bad({ scrollPlane: { mode: 'check', width: 0, height: 8 } }, /scrollPlane size/);
  bad({ scrollPlane: { mode: 'check', width: 8, height: 8, block: 0 } }, /scrollPlane block/);
  bad({ clip: { mode: 'check', lefts: [-1] } }, /clip lefts/);
}

// ---- the strict presets on a frame that keeps to them ----
{
  const s = new Stage(256, 240, STYLE_NES_STRICT);
  const img = new IndexedImage(8, 16, new Uint8Array(128).fill(1));
  const pal = new Palette(Array.from({ length: 32 }, (_, i) => STYLE_NES.palette.colors[i]));
  s.begin(STYLE_NES.palette.colors[0x0f]);
  s.tilemap(tileset(new IndexedImage(8, 8, new Uint8Array(64).fill(2)), 8), tileMap(32, 30), {
    palette: pal,
    paletteSize: 4,
    lineScrollX: Array.from({ length: 240 }, (_, y) => (y < 32 ? 0 : 7)),
  });
  for (let i = 0; i < 64; i++)
    s.image(img.frame(), (i % 8) * 32, 1 + Math.floor(i / 8) * 24, {
      palette: pal,
      paletteOffset: 16,
    });
  eq(rules(s), [], 'a NES-shaped frame has no violations');
}

console.log(`render2d style limits: ${checks} checks`);
