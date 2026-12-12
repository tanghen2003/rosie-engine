// render2d style rules: each rule in check mode (draws as asked, reports) and enforce mode
// (applies the rule), the presets, checkOnly, styleReport, and a strict-mode test of the
// kind a game would write: a replayed run with no violations.
import assert from 'node:assert/strict';
import { fnv32, ReplaySession } from '@rosie-engine/core';
import {
  Stage,
  Image2d,
  BitmapFont,
  rgba,
  tileset,
  tileMap,
  STYLE_FREE,
  checkOnly,
  styleReport,
} from '@rosie-engine/render2d';
import { NES_COLORS, STYLE_NES, STYLE_NES_LOOSE } from '@rosie-engine/nes/render2d';
import { STYLE_SNES } from '@rosie-engine/snes/render2d';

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
const solid = (w, h, c) => new Image2d(w, h, new Uint32Array(w * h).fill(c));
const BAR = solid(8, 1, WHITE); // 8x1, so rows are easy to count
const BOX = solid(4, 4, WHITE);

// ---- presets and validation ----
{
  eq(NES_COLORS.length, 64);
  eq(NES_COLORS[0x16], rgba(0xf8, 0x38, 0x00), 'RGBA packing of the NES table');
  eq(STYLE_FREE, {});
  eq(Object.keys(STYLE_NES_LOOSE), ['resolution', 'palette', 'tileSize']);
  const c = checkOnly(STYLE_NES);
  ok(
    Object.values(c).every((v) => v === 'check' || v.mode === 'check'),
    'checkOnly makes every rule report',
  );
  eq(c.spritesPerLine.limit, 8, 'and keeps its values');
  eq(STYLE_NES.spritesPerLine.mode, 'enforce', 'without changing the preset');
  eq(checkOnly({ rotation: undefined }), {});
  throws(() => new Stage(320, 240, STYLE_NES), /resolution is 256x240, not 320x240/);
  throws(() => new Stage(8, 8, { rotaton: 'check' }), /unknown style rule "rotaton"/);
  throws(() => new Stage(8, 8, { rotation: 'on' }), /rotation must be 'check' or 'enforce'/);
  throws(() => new Stage(8, 8, { alpha: { mode: 'check', levels: [17] } }), /alpha levels values/);
  throws(() => new Stage(8, 8, { alpha: { mode: 'check', levels: [] } }), /needs a list/);
  throws(() => new Stage(8, 8, { spritesPerLine: { mode: 'check', limit: 0 } }), /limit/);
  throws(() => new Stage(8, 8, { tileSize: { mode: 'check', sizes: [0] } }), /tileSize/);
  throws(() => new Stage(8, 8, { palette: { mode: 'check', colors: [] } }), /at least one colour/);
  throws(() => new Stage(8, 8, { palette: { mode: 'check', colors: [1.5] } }), /colour 0/);
  throws(() => new Stage(8, 8, { palette: { mode: 'x', colors: [1] } }), /palette must be/);
  throws(
    () => new Stage(8, 8, { resolution: { mode: 'x', width: 8, height: 8 } }),
    /resolution must be/,
  );
  throws(() => new Stage(8, 8, { scale: 'x' }), /scale must be/);
  throws(() => new Stage(8, 8, { tileSize: { mode: 'x', sizes: [8] } }), /tileSize must be/);
  throws(
    () => new Stage(8, 8, { spritesPerLine: { mode: 'x', limit: 8 } }),
    /spritesPerLine must be/,
  );
  // A free Stage reports nothing.
  const s = new Stage(8, 8);
  s.begin();
  s.image(BOX.frame(), 0, 0, { angle: 100, scale: 300, alpha: 5 });
  eq(s.violations, []);
}

// ---- resolution ----
{
  const s = new Stage(100, 50, { resolution: { mode: 'check', width: 256, height: 240 } });
  s.begin();
  eq(s.violations, [
    { rule: 'resolution', count: 1, message: "the picture is 100x50, the style's 256x240" },
  ]);
  ok(new Stage(256, 240, STYLE_NES));
  // LOOSE: 240 rows at any width.
  ok(new Stage(432, 240, STYLE_NES_LOOSE), 'a wide NES-style picture');
  ok(new Stage(1280, 240, STYLE_NES_LOOSE));
  throws(() => new Stage(256, 224, STYLE_NES_LOOSE), /resolution is height 240, not 256x224/);
  // SNES: 224 rows or the 239-row overscan.
  ok(new Stage(256, 239, STYLE_SNES));
  throws(() => new Stage(256, 240, STYLE_SNES), /resolution is 256x224 or 256x239, not 256x240/);
  // Width only, and a list together with a side.
  const w = new Stage(320, 200, { resolution: { mode: 'check', width: 256 } });
  w.begin();
  eq(w.violations[0].message, "the picture is 320x200, the style's width 256");
  const both = { mode: 'enforce', sizes: [[320, 180]], height: 240 };
  ok(new Stage(320, 180, { resolution: both }));
  ok(new Stage(400, 240, { resolution: both }));
  throws(() => new Stage(400, 180, { resolution: both }), /320x180 or height 240, not 400x180/);
  // Validation.
  const bad = (r, re) => throws(() => new Stage(8, 8, { resolution: r }), re);
  bad({ mode: 'check' }, /needs a width, a height or sizes/);
  bad({ mode: 'check', height: 0 }, /resolution height values must be integers 1..4096/);
  bad({ mode: 'check', width: 1.5 }, /resolution width values/);
  bad({ mode: 'check', sizes: [] }, /resolution sizes needs a list/);
  bad({ mode: 'check', sizes: [[8]] }, /entries are \[width, height\]/);
  bad({ mode: 'check', sizes: [[8, -1]] }, /resolution sizes values/);
}

// ---- palette ----
{
  const pal = [BLACK, rgba(255, 0, 0), rgba(0, 0, 200)];
  const make = (mode) => {
    const s = new Stage(4, 1, { palette: { mode, colors: pal } });
    s.begin(BLACK);
    s.rect(1, 0, 1, 1, rgba(250, 10, 10));
    s.rect(2, 0, 1, 1, rgba(0, 0, 100)); // 100 from black and from blue: a tie, so black
    s.rect(3, 0, 1, 1, rgba(255, 0, 0));
    return s;
  };
  const chk = make('check');
  eq([px(chk, 1, 0), px(chk, 2, 0)], [rgba(250, 10, 10), rgba(0, 0, 100)], 'check: drawn as asked');
  eq(chk.violations, [
    {
      rule: 'palette',
      count: 2,
      message: 'pixels outside the palette; first at (1, 0) is #fa0a0a',
      x: 1,
      y: 0,
    },
  ]);
  const enf = make('enforce');
  eq(
    [px(enf, 0, 0), px(enf, 1, 0), px(enf, 2, 0), px(enf, 3, 0)],
    [BLACK, rgba(255, 0, 0), BLACK, rgba(255, 0, 0)],
    'enforce: nearest colour; a tie goes to the earlier one',
  );
  eq(enf.violations[0].message, 'pixels outside the palette; first at (1, 0) was #fa0a0a');
  // Blends are mapped too: half red over black.
  const s = new Stage(1, 1, { palette: { mode: 'enforce', colors: pal } });
  s.begin(BLACK);
  s.rect(0, 0, 1, 1, rgba(255, 0, 0), { alpha: 8 });
  eq(px(s, 0, 0), BLACK, 'the blend (127, 0, 0) is 127 from black, 128 from red');
  // bgr555
  const b = new Stage(2, 1, { palette: { mode: 'enforce', colors: 'bgr555' } });
  b.begin(rgba(255, 128, 3));
  b.rect(1, 0, 1, 1, rgba(8, 16, 255));
  eq(
    [px(b, 0, 0), px(b, 1, 0)],
    [rgba(255, 132, 0), rgba(8, 16, 255)],
    '5 bits per channel, expanded as the SNES does',
  );
  eq(rules(b), [['palette', 1]], 'colours already on the grid are not reported');
  // Many colours: the cache is dropped and rebuilt without changing results.
  const big = new Stage(300, 240, { palette: { mode: 'enforce', colors: NES_COLORS } });
  big.begin();
  const img = new Image2d(300, 240);
  for (let i = 0; i < img.pixels.length; i++)
    img.pixels[i] = rgba(i & 255, (i >> 8) & 255, (i * 7) & 255);
  big.image(img.frame(), 0, 0);
  const first = fnv32(big.render());
  big.begin();
  big.image(img.frame(), 0, 0);
  eq(fnv32(big.render()), first, 'same picture after the cache was cleared');
  const all = new Set();
  const b8 = big.render();
  for (let i = 0; i < b8.length; i += 4) all.add(rgba(b8[i], b8[i + 1], b8[i + 2]));
  ok(
    [...all].every((c) => NES_COLORS.includes(c)),
    `only NES colours (${all.size} used)`,
  );
}

// ---- rotation, scale, alpha ----
{
  const draw = (style) => {
    const s = new Stage(16, 16, style);
    s.begin(BLACK);
    s.image(BOX.frame(), 4, 4, { angle: 512, scale: 512 });
    return s;
  };
  const free = fnv32(draw({}).render());
  const chk = draw({ rotation: 'check', scale: 'check' });
  eq(fnv32(chk.render()), free, 'check draws as asked');
  eq(
    chk.violations.map((v) => v.message),
    ['image drawn turned', 'image drawn at scale 512/256'],
  );
  const enf = draw({ rotation: 'enforce', scale: 'enforce' });
  const plain = new Stage(16, 16);
  plain.begin(BLACK);
  plain.image(BOX.frame(), 4, 4);
  eq(fnv32(enf.render()), fnv32(plain.render()), 'enforce: unturned at 1x');
  const full = new Stage(8, 8, { rotation: 'check' });
  full.begin();
  full.image(BOX.frame(), 0, 0, { angle: 4096 });
  eq(full.violations, [], 'a whole turn is not a rotation');
  // alpha levels
  const a = (mode, alpha, levels = [0, 8, 16]) => {
    const s = new Stage(1, 1, { alpha: { mode, levels } });
    s.begin(BLACK);
    s.rect(0, 0, 1, 1, rgba(160, 160, 160), { alpha });
    return [px(s, 0, 0) & 255, rules(s)];
  };
  eq(a('enforce', 16), [160, []]);
  eq(a('enforce', 5), [80, [['alpha', 1]]], '5 → 8 (50%)');
  eq(a('enforce', 4), [80, [['alpha', 1]]], 'a tie goes to the larger level');
  eq(a('enforce', 3), [0, [['alpha', 1]]], '3 → 0');
  eq(a('check', 3), [30, [['alpha', 1]]], 'check: drawn at 3/16');
  const many = new Stage(4, 4, { alpha: { mode: 'check', levels: [16] } });
  const font = new BitmapFont(solid(1, 1, WHITE), { width: 1, height: 1, chars: 'a' });
  many.begin();
  many.image(BOX.frame(), 0, 0, { alpha: 4 });
  many.line(0, 0, 3, 3, WHITE, { alpha: 2 });
  many.text(font, 'aa', 0, 0, { alpha: 1 });
  eq(
    many.violations,
    [{ rule: 'alpha', count: 4, message: 'alpha 4/16 (allowed: 16)', x: 0, y: 0 }],
    'one entry per rule, counting every case',
  );
}

// ---- tileSize ----
{
  const ts16 = tileset(solid(16, 16, WHITE), 16);
  const map = tileMap(1, 1, [1]);
  const chk = new Stage(16, 16, { tileSize: { mode: 'check', sizes: [8] } });
  chk.begin();
  chk.tilemap(ts16, map);
  eq([px(chk, 15, 15), chk.violations[0].message], [WHITE, '16-pixel tiles (allowed: 8)']);
  const enf = new Stage(16, 16, { tileSize: { mode: 'enforce', sizes: [8] } });
  enf.begin();
  throws(() => enf.tilemap(ts16, map), /the style allows 8-pixel tiles, not 16/);
  const snes = new Stage(256, 224, STYLE_SNES);
  snes.begin();
  snes.tilemap(ts16, map);
  eq(snes.violations, [], 'SNES allows 16');
}

// ---- spritesPerLine ----
{
  // Ten bars on row 0, three of them also... each 8x1 at x = 0, 8, ..., 72 on row 2;
  // and a 4x4 box drawn last (front-most) covering rows 0..3 at x 90.
  const scene = (style, frame = 0) => {
    const s = new Stage(100, 8, style);
    s.begin(BLACK, frame);
    for (let i = 0; i < 10; i++) s.image(BAR.frame(), i * 8, 2);
    s.image(BOX.frame(), 90, 0);
    return s;
  };
  const lit = (s, y) =>
    Array.from({ length: 10 }, (_, i) => (px(s, i * 8, y) === WHITE ? 1 : 0)).join('');
  const chk = scene({ spritesPerLine: { mode: 'check', limit: 8 } });
  eq(lit(chk, 2), '1111111111', 'check: all drawn');
  eq(chk.violations, [
    {
      rule: 'spritesPerLine',
      count: 1,
      message: 'rows with more than 8 images; first row 2, most on one row 11',
      x: 0,
      y: 2,
    },
  ]);
  const enf = scene({ spritesPerLine: { mode: 'enforce', limit: 8 } });
  eq(lit(enf, 2), '0001111111', 'enforce: the front-most 8 (the box and the last 7 bars)');
  eq(px(enf, 90, 2), WHITE, 'the box is front-most, so it counts first');
  eq([px(enf, 90, 1), px(enf, 90, 3)], [WHITE, WHITE], 'other rows of the box are untouched');
  // Flicker: the order rotates with begin's frame; every bar shows in some frame.
  const seen = new Array(10).fill(0);
  for (let f = 0; f < 11; f++) {
    const s = scene({ spritesPerLine: { mode: 'enforce', limit: 8, flicker: true } }, f);
    const l = lit(s, 2);
    eq(
      l.split('').filter((c) => c === '1').length + (px(s, 90, 2) === WHITE ? 1 : 0),
      8,
      `frame ${f}: 8 drawn`,
    );
    l.split('').forEach((c, i) => (seen[i] += +c));
  }
  ok(
    seen.every((n) => n > 0),
    `every bar shows (${seen})`,
  );
  eq(
    lit(scene({ spritesPerLine: { mode: 'enforce', limit: 8, flicker: true } }, 0), 2),
    '0001111111',
    'frame 0: as without flicker',
  );
  // Not counted: text, sprite: false, images outside the clip; rotated images count by
  // their box.
  const s = new Stage(100, 8, { spritesPerLine: { mode: 'enforce', limit: 1 } });
  const font = new BitmapFont(solid(1, 1, WHITE), { width: 1, height: 1, chars: 'a' });
  s.begin(BLACK);
  s.text(font, 'aaaa', 0, 0);
  s.image(BAR.frame(), 20, 0, { sprite: false });
  s.image(BAR.frame(), 200, 0);
  s.image(BAR.frame(), 40, 0);
  eq([px(s, 3, 0), px(s, 20, 0), px(s, 40, 0), s.violations], [WHITE, WHITE, WHITE, []]);
  s.begin(BLACK);
  s.image(BOX.frame(), 60, 2, { angle: 512 }); // a turned box, about rows 1..6
  s.image(BAR.frame(), 0, 3); // drawn later, so in front: it takes row 3
  const boxRow = (y) =>
    Array.from({ length: 12 }, (_, x) => px(s, 56 + x, y)).some((c) => c === WHITE);
  eq([px(s, 0, 3), rules(s)], [WHITE, [['spritesPerLine', 1]]], 'one row over the limit');
  eq([boxRow(2), boxRow(3), boxRow(4)], [true, false, true], 'the turned box loses only row 3');
}

// ---- styleReport ----
{
  eq(styleReport([{ rule: 'palette', count: 3, message: 'm' }]), ['style palette ×3: m']);
  eq(styleReport([]), []);
}

// ---- strict mode: a replayed NES-style game breaks no rule ----
{
  const tiles = tileset(new Image2d(8, 8, new Uint32Array(64).fill(NES_COLORS[0x1a])), 8);
  const map = tileMap(32, 30);
  for (let x = 0; x < 32; x++) map.tiles[29 * 32 + x] = 1;
  const hero = new Image2d(8, 8, new Uint32Array(64).fill(NES_COLORS[0x16]));
  const Game = {
    init: () => ({ x: 0, t: 0 }),
    step(s, input) {
      s.t++;
      s.x = (s.x + (input & 1 ? 2 : 1)) % 248;
      return [];
    },
    present(s, _e, stage) {
      stage.begin(NES_COLORS[0x0f], s.t);
      stage.tilemap(tiles, map);
      for (let i = 0; i < 6; i++) stage.image(hero.frame(), (s.x + i * 30) % 248, 200 + i);
    },
    snapshot: (s) => ({ ...s }),
    restore: (d) => ({ ...d }),
  };
  const session = new ReplaySession({
    game: Game,
    output: new Stage(256, 240, STYLE_NES),
    createOutput: () => new Stage(256, 240, STYLE_NES),
    seed: 1,
    frameMs: 10,
    readInput: () => 1,
    idleInput: 0,
  });
  let t = 0,
    worst = [];
  session.pump(t);
  for (let f = 0; f < 60; f++) {
    session.pump((t += 10));
    const v = session.output.violations;
    if (v.length) worst = v;
  }
  eq(worst, [], 'no violations in strict mode');
}

console.log(`render2d style: ${checks} checks`);
