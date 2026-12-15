// render2d Phase 8: palettes and indexed art. Palette (changes, cycling, copy on write),
// IndexedImage, indexed images and tilemaps on a Stage (offsets, transparency, flips,
// front cells), the colorsPerTile and subPalettes rules, asset packs, and the WebGL plan.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { fnv32 } from '@rosie-engine/core';
import {
  Stage,
  StageGl,
  Image2d,
  IndexedImage,
  Palette,
  rgba,
  tileset,
  tileMap,
  tileAttr,
  setTile,
  planFrame,
  checkOnly,
  AssetPack,
  encodeAssetPack,
  buildAssetPack,
  TILE_FLIP_X,
  TILE_FLIP_Y,
  TILE_FRONT,
  TILE_PALETTE,
} from '@rosie-engine/render2d';
import { STYLE_NES, NES_COLORS } from '@rosie-engine/nes/render2d';
import { STYLE_SNES } from '@rosie-engine/snes/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

const RED = rgba(255, 0, 0),
  GREEN = rgba(0, 255, 0),
  BLUE = rgba(0, 0, 255),
  WHITE = rgba(255, 255, 255),
  BLACK = rgba(0, 0, 0);
const px = (bytes, w, x, y) => {
  const i = (y * w + x) * 4;
  return (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0;
};

// ---- Palette ----
{
  const p = new Palette([RED, GREEN, BLUE]);
  eq([p.length, p.get(0), p.get(2)], [3, RED, BLUE]);
  const before = p.snapshot();
  p.set(0, WHITE);
  eq([before[0], p.get(0)], [RED, WHITE], 'a snapshot keeps its colours');
  const s1 = p.snapshot();
  ok(s1 === p.snapshot(), 'no change, the same snapshot');
  eq(s1[3], 0, 'past the length: transparent');
  p.setAll([BLACK, BLACK], 1);
  eq([p.get(1), p.get(2), s1[1]], [BLACK, BLACK, GREEN]);
  const c = new Palette([1, 2, 3, 4, 5]);
  c.cycle(1, 3);
  eq(
    [0, 1, 2, 3, 4].map((i) => c.get(i)),
    [1, 3, 4, 2, 5],
    'cycle by one',
  );
  c.cycle(1, 3, -1);
  eq(
    [0, 1, 2, 3, 4].map((i) => c.get(i)),
    [1, 2, 3, 4, 5],
    'and back',
  );
  c.cycle(0, 5, 7);
  eq(
    [0, 1, 2, 3, 4].map((i) => c.get(i)),
    [3, 4, 5, 1, 2],
    'by more than the count',
  );
  throws(() => new Palette([]), /palette length/);
  throws(() => new Palette(new Array(257).fill(0)), /palette length/);
  throws(() => new Palette([-1]), /palette colour 0/);
  throws(() => p.get(3), /palette index/);
  throws(() => p.set(0, 1.5), /color/);
  throws(() => p.setAll([1, 2, 3], 1), /palette colours/);
  throws(() => p.setAll([0.5]), /color/);
  throws(() => p.cycle(2, 2), /cycle count/);
}

// ---- IndexedImage ----
const sea = new Palette([0, RED, GREEN, BLUE, WHITE]);
{
  const img = new IndexedImage(4, 2, new Uint8Array([0, 1, 2, 3, 3, 2, 1, 0]), { palette: sea });
  eq([img.get(1, 0), img.get(0, 1), img.transparentZero, img.palette === sea], [1, 3, true, true]);
  eq(img.maxIndex(0, 0, 2, 2), 3);
  eq(img.maxIndex(0, 0, 1, 1), 0);
  img.set(0, 0, 9);
  eq(img.maxIndex(0, 0, 1, 1), 9, 'set forgets the remembered largest');
  eq(
    img.frames(2, 2).map((f) => f.sx),
    [0, 2],
  );
  throws(() => new IndexedImage(2, 2, new Uint8Array(3)), /image indices: 3, expected 4/);
  throws(() => img.set(0, 0, 256), /index/);
  throws(() => img.get(4, 0), /x/);
  const rgbaImg = new Image2d(3, 1, new Uint32Array([0, GREEN, RED]));
  const fromRgba = IndexedImage.fromImage(rgbaImg, sea);
  eq(Array.from(fromRgba.indices), [0, 2, 1], 'colours become their palette index');
  throws(
    () => IndexedImage.fromImage(new Image2d(2, 1, new Uint32Array([0, rgba(1, 2, 3)])), sea),
    /colour #ff030201 at \(1, 0\) is not in the palette/,
  );
}

// ---- indexed images on a Stage: the same picture as the RGBA image they stand for ----
function expand(img, pal, offset = 0) {
  const out = new Image2d(img.width, img.height);
  img.indices.forEach((k, i) => {
    out.pixels[i] = k === 0 && img.transparentZero ? 0 : (pal.snapshot()[(offset + k) & 255] ?? 0);
  });
  return out;
}
{
  let seed = 7;
  const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  const art = new IndexedImage(16, 12);
  for (let i = 0; i < art.indices.length; i++) art.indices[i] = rnd(6);
  const pal = new Palette([
    0,
    RED,
    GREEN,
    BLUE,
    WHITE,
    rgba(10, 20, 30, 128),
    rgba(1, 2, 3),
    rgba(9, 9, 9),
  ]);
  const draws = [
    [0, 0, {}],
    [20, 3, { flipX: true, flipY: true }],
    [40, 5, { angle: 700, scale: 300 }],
    [5, 30, { alpha: 9, tint: rgba(200, 100, 255) }],
    [30, 30, { paletteOffset: 2 }],
  ];
  const a = new Stage(80, 60),
    b = new Stage(80, 60);
  a.begin(rgba(40, 40, 40));
  b.begin(rgba(40, 40, 40));
  for (const [x, y, o] of draws) {
    a.image(art.frame(), x, y, { ...o, palette: pal });
    const { paletteOffset, ...rest } = o;
    b.image(expand(art, pal, paletteOffset ?? 0).frame(), x, y, rest);
  }
  eq(fnv32(a.render()), fnv32(b.render()), 'plain, flipped, turned, blended, tinted, offset');
  // transparentZero false: index 0 is a colour.
  const solid = new IndexedImage(2, 1, new Uint8Array([0, 1]), {
    transparentZero: false,
    palette: new Palette([GREEN, RED]),
  });
  const s = new Stage(4, 1);
  s.begin(BLACK);
  s.image(solid.frame(), 0, 0);
  eq([px(s.render(), 4, 0, 0), px(s.render(), 4, 1, 0)], [GREEN, RED], 'index 0 is drawn');
  // Each command keeps the colours it was added with.
  const flash = new Palette([0, RED]);
  const one = new IndexedImage(1, 1, new Uint8Array([1]), { palette: flash });
  s.begin(BLACK);
  s.image(one.frame(), 0, 0);
  flash.set(1, WHITE);
  s.image(one.frame(), 1, 0);
  const pic = s.render();
  eq([px(pic, 4, 0, 0), px(pic, 4, 1, 0)], [RED, WHITE], 'a change between commands');
  // The draw's palette wins over the image's own.
  s.begin(BLACK);
  s.image(one.frame(), 0, 0, { palette: sea });
  eq(px(s.render(), 4, 0, 0), RED);
  s.begin(BLACK);
  s.image(one.frame(), 0, 0, { palette: new Palette([0, GREEN]) });
  eq(px(s.render(), 4, 0, 0), GREEN);
  // Errors.
  s.begin();
  throws(() => s.image(new IndexedImage(1, 1).frame(), 0, 0), /needs a palette/);
  throws(() => s.image(new Image2d(1, 1).frame(), 0, 0, { palette: sea }), /for indexed images/);
  throws(
    () => s.image(new Image2d(1, 1).frame(), 0, 0, { paletteOffset: 0 }),
    /for indexed images/,
  );
  throws(() => s.image(one.frame(), 0, 0, { paletteOffset: 256 }), /paletteOffset/);
  // Palette cycling: the next frame shows the rotated colours.
  const water = new Palette([0, RED, GREEN, BLUE]);
  const strip = new IndexedImage(3, 1, new Uint8Array([1, 2, 3]), { palette: water });
  const seen = [];
  for (let f = 0; f < 3; f++) {
    s.begin(BLACK);
    s.image(strip.frame(), 0, 0);
    seen.push(px(s.render(), 4, 0, 0));
    water.cycle(1, 3);
  }
  eq(seen, [RED, GREEN, BLUE], 'cycling');
}

// ---- indexed tilemaps: cell palettes, flips, front cells ----
const tilePal = new Palette([0, RED, GREEN, BLUE, 0, WHITE, rgba(1, 1, 1), rgba(2, 2, 2)]);
// Tile 0: index 1 on the diagonal and index 2 at (0, 1); tile 1: all index 3.
const tiles = new IndexedImage(8, 4, undefined, { palette: tilePal });
for (let i = 0; i < 4; i++) tiles.set(i, i, 1);
tiles.set(0, 1, 2);
for (let y = 0; y < 4; y++) for (let x = 4; x < 8; x++) tiles.set(x, y, 3);
const ts = tileset(tiles, 4);
const attrs = [
  0,
  tileAttr({ flipX: true }),
  tileAttr({ flipY: true, palette: 1 }),
  tileAttr({ front: true }),
];
{
  eq(ts.opaque, false, 'an indexed tileset is never copied as opaque');
  eq([attrs[1], attrs[2], attrs[3]], [TILE_FLIP_X, TILE_FLIP_Y | 1, TILE_FRONT]);
  eq(TILE_PALETTE, 15);
  throws(() => tileAttr({ palette: 16 }), /tile palette/);
  const map = tileMap(4, 1, [1, 1, 1, 2], attrs);
  const s = new Stage(16, 4);
  s.begin(BLACK);
  s.tilemap(ts, map, { paletteSize: 4 });
  const p = s.render();
  eq(
    [px(p, 16, 0, 0), px(p, 16, 1, 1), px(p, 16, 0, 1), px(p, 16, 1, 0)],
    [RED, RED, GREEN, BLACK],
    'tile 0',
  );
  eq([px(p, 16, 7, 0), px(p, 16, 4, 0), px(p, 16, 7, 1)], [RED, BLACK, GREEN], 'flipped across');
  eq(
    [px(p, 16, 8, 3), px(p, 16, 8, 2), px(p, 16, 9, 1)],
    [WHITE, rgba(1, 1, 1), BLACK],
    'flipped down, palette 1',
  );
  eq(px(p, 16, 12, 0), BLUE, 'a front cell without frontLayer draws with the rest');
  // frontLayer: front cells above a sprite, the others below.
  s.begin(BLACK);
  s.tilemap(ts, map, { paletteSize: 4, frontLayer: 5 });
  s.rect(0, 0, 16, 4, rgba(9, 9, 9), { layer: 2 });
  const f = s.render();
  eq([px(f, 16, 0, 0), px(f, 16, 12, 0)], [rgba(9, 9, 9), BLUE], 'behind and in front');
  eq(s.commands, 3, 'two tilemap commands and the rect');
  // A wrapped palette offset; setTile with attributes.
  setTile(map, 0, 0, 1, tileAttr({ palette: 1, flipX: true, flipY: true }));
  eq(map.attrs[0], 0x31);
  s.begin(BLACK);
  s.tilemap(ts, map, { paletteSize: 4, paletteOffset: 252 });
  eq(px(s.render(), 16, 3, 3), RED, '252 + 4 + 1 wraps to colour 1');
  throws(() => setTile(map, 0, 0, 1, 128), /tile attributes/);
  throws(() => tileMap(1, 1, [1], [0, 0]), /map attributes: 2, expected 1/);
  throws(() => tileMap(1, 1, [1], [200]), /tile attributes/);
  s.begin();
  throws(
    () => s.tilemap(tileset(new IndexedImage(8, 8), 8), map),
    /indexed tileset needs a palette/,
  );
  throws(
    () => s.tilemap(tileset(new Image2d(8, 8), 8), map, { palette: tilePal }),
    /for indexed tilesets/,
  );
  throws(
    () => s.tilemap(tileset(new Image2d(8, 8), 8), map, { paletteSize: 4 }),
    /for indexed tilesets/,
  );
  throws(() => s.tilemap(ts, map, { paletteSize: 0 }), /paletteSize/);
  throws(() => s.tilemap(ts, map, { frontLayer: 1.5 }), /frontLayer/);
  // RGBA tilesets take flips and front cells too, and match an indexed copy.
  const m2 = tileMap(4, 1, [1, 1, 1, 2], [0, TILE_FLIP_X, TILE_FLIP_Y, TILE_FRONT]);
  const a = new Stage(16, 4),
    b = new Stage(16, 4);
  a.begin(BLACK);
  b.begin(BLACK);
  a.tilemap(tileset(expand(tiles, tilePal), 4), m2, { frontLayer: 1 });
  b.tilemap(ts, m2, { paletteSize: 4, frontLayer: 1 });
  eq(fnv32(a.render()), fnv32(b.render()), 'RGBA and indexed tilesets draw the same cells');
}

// ---- style rules: colorsPerTile and subPalettes ----
{
  const nesPal = new Palette(NES_COLORS.slice(0, 32));
  const sprite = new IndexedImage(8, 8, new Uint8Array(64).fill(3), { palette: nesPal });
  const wide = new IndexedImage(8, 8, new Uint8Array(64).fill(5), { palette: nesPal });
  const check = new Stage(256, 240, checkOnly(STYLE_NES));
  check.begin();
  check.image(sprite.frame(), 0, 0, { paletteOffset: 16 });
  eq(check.violations, [], 'a NES sprite: 4 colours, sub-palette 4');
  check.begin();
  check.image(wide.frame(), 0, 0, { paletteOffset: 6 });
  eq(
    check.violations.map((v) => [v.rule, v.message]),
    [
      ['colorsPerTile', 'indexed art uses index 5; the limit is 4 colours'],
      ['subPalettes', 'palette offset 6 is not one of 8 runs of 4'],
    ],
  );
  const strict = new Stage(256, 240, STYLE_NES);
  strict.begin(BLACK);
  strict.image(wide.frame(), 0, 0, { paletteOffset: 6 });
  strict.image(wide.frame(), 8, 0, { paletteOffset: 33 });
  const p = strict.render();
  // Index 5 wraps to 1; offset 6 rounds down to 4: colour 5. Offset 33 wraps to 0: colour 1.
  eq([px(p, 256, 0, 0), px(p, 256, 8, 0)], [NES_COLORS[5], NES_COLORS[1]], 'enforced');
  eq(
    strict.violations.map((v) => [v.rule, v.count]),
    [
      ['colorsPerTile', 2],
      ['subPalettes', 2],
    ],
  );
  // Tilemaps: paletteSize, offsets and cell palette numbers; only cells that show count.
  const big = new IndexedImage(16, 8, undefined, { palette: nesPal });
  big.indices.fill(1, 0, 8);
  big.set(8, 0, 7); // tile 1 uses index 7
  const bts = tileset(big, 8);
  const map = tileMap(40, 1, new Array(40).fill(1), new Array(40).fill(0));
  map.attrs[1] = 9; // palette 9: past 8 runs
  map.tiles[2] = 2;
  map.tiles[39] = 2; // off screen
  check.begin();
  check.tilemap(bts, map, { paletteSize: 4, wrap: false });
  eq(
    check.violations.map((v) => [v.rule, v.count]),
    [
      ['subPalettes', 1],
      ['colorsPerTile', 1],
    ],
    'one cell past the runs, one tile past the limit; the off-screen cell is not counted',
  );
  check.begin();
  check.tilemap(bts, map, { paletteSize: 8, paletteOffset: 2, wrap: false });
  eq(
    check.violations.find((v) => v.rule === 'subPalettes').message,
    "paletteSize 8; the style's runs are 4 colours",
  );
  strict.begin(BLACK);
  strict.tilemap(bts, map, { paletteSize: 8, paletteOffset: 2, wrap: false });
  const t = strict.render();
  // Enforced: size 4, offset 0, palette 9 wraps to 1 (colours 4-7), index 7 wraps to 3.
  eq(
    [px(t, 256, 0, 0), px(t, 256, 8, 0), px(t, 256, 16, 0)],
    [NES_COLORS[1], NES_COLORS[5], NES_COLORS[3]],
    'enforced on cells',
  );
  // Front and back commands of one tilemap count each cell once.
  const fm = tileMap(1, 1, [2], [TILE_FRONT]);
  check.begin();
  check.tilemap(bts, fm, { paletteSize: 4, frontLayer: 3, wrap: false });
  eq(
    check.violations.map((v) => [v.rule, v.count]),
    [['colorsPerTile', 1]],
    'counted once',
  );
  // SNES: 16 runs of 16.
  const snes = new Stage(256, 224, checkOnly(STYLE_SNES));
  snes.begin();
  const snesArt = new IndexedImage(8, 8, new Uint8Array(64).fill(15), {
    palette: new Palette(new Array(256).fill(WHITE)),
  });
  snes.image(snesArt.frame(), 0, 0, { paletteOffset: 240 });
  eq(snes.violations, []);
  // Rule validation.
  throws(
    () => new Stage(8, 8, { colorsPerTile: { mode: 'check', limit: 0 } }),
    /colorsPerTile limit/,
  );
  throws(
    () => new Stage(8, 8, { subPalettes: { mode: 'check', count: 32, size: 16 } }),
    /more than 256/,
  );
  throws(
    () => new Stage(8, 8, { subPalettes: { mode: 'x', count: 1, size: 1 } }),
    /subPalettes must be/,
  );
  throws(
    () => new Stage(8, 8, { colorsPerTile: { mode: 'x', limit: 4 } }),
    /colorsPerTile must be/,
  );
  // RGBA images are not checked at run time.
  check.begin();
  check.image(new Image2d(8, 8, new Uint32Array(64).fill(rgba(1, 2, 3))).frame(), 0, 0);
  ok(!check.violations.some((v) => v.rule === 'colorsPerTile'));
}

// ---- asset packs ----
{
  const own = new Palette([0, RED, GREEN]);
  const fish = new IndexedImage(2, 2, new Uint8Array([0, 1, 2, 1]), { palette: own });
  const bare = new IndexedImage(1, 1, new Uint8Array([4]), { transparentZero: false });
  const bytes = encodeAssetPack({
    images: { fish, bare, plain: new Image2d(1, 1, new Uint32Array([WHITE])) },
    palettes: { sea: [0, BLUE, WHITE] },
    frames: { fish: { image: 'fish', sx: 0, sy: 0, w: 2, h: 2 } },
    groups: {},
    fonts: {},
    tilesets: { fishTiles: { image: 'fish', size: 1 } },
  });
  const pack = AssetPack.decode(bytes);
  const f2 = pack.indexed('fish');
  eq([Array.from(f2.indices), f2.palette.get(2), f2.transparentZero], [[0, 1, 2, 1], GREEN, true]);
  eq([pack.indexed('bare').transparentZero, pack.indexed('bare').palette], [false, undefined]);
  ok(pack.frame('fish').image === f2 && pack.tileset('fishTiles').image === f2);
  ok(pack.palette('sea') === pack.palette('sea'), 'one shared Palette');
  eq(pack.palette('sea').get(1), BLUE);
  eq(pack.names.palettes, ['sea']);
  throws(() => pack.image('fish'), /is indexed: use indexed\("fish"\)/);
  throws(() => pack.indexed('plain'), /is not indexed: use image\("plain"\)/);
  throws(() => pack.palette('lava'), /no palette "lava"/);
  const s = new Stage(2, 2);
  s.begin(BLACK);
  s.image(pack.frame('fish'), 0, 0, { palette: pack.palette('sea') });
  eq([px(s.render(), 2, 0, 0), px(s.render(), 2, 1, 0)], [BLACK, BLUE]);
  throws(
    () =>
      encodeAssetPack({
        images: { fish },
        frames: {},
        groups: {},
        fonts: { f: { image: 'fish', width: 1, height: 1, chars: 'a' } },
        tilesets: {},
      }),
    /font "f" uses indexed image "fish"/,
  );
  // A pack whose last indexed image is cut short.
  const last = encodeAssetPack({
    images: { fish },
    frames: {},
    groups: {},
    fonts: {},
    tilesets: {},
  });
  throws(() => AssetPack.decode(last.slice(0, last.length - 1)), /data ends early/);
}

// ---- building packs with indexed images ----
function encodePng(w, h, pixels) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b) => {
    let c = 0xffffffff;
    for (const v of b) c = table[(c ^ v) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    Buffer.from(data).copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = pixels[y * w + x];
      raw.set([c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24], y * (1 + w * 4) + 1 + x * 4);
    }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', zlib.deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}
{
  const files = {
    'fish.png': encodePng(2, 1, [0, rgba(0x20, 0x60, 0xa0)]),
    'odd.png': encodePng(1, 1, [rgba(1, 2, 3)]),
  };
  const read = (f) => files[f];
  const { data, problems } = buildAssetPack(
    {
      palettes: { sea: ['transparent', '#102040', '#2060a0'] },
      images: { fish: { file: 'fish.png', indexed: 'sea' } },
    },
    read,
  );
  eq([Array.from(data.images.fish.indices), data.palettes.sea.length, problems], [[0, 2], 3, []]);
  throws(
    () => buildAssetPack({ images: { fish: { file: 'fish.png', indexed: 'lava' } } }, read),
    /no palette "lava" in the spec/,
  );
  throws(
    () =>
      buildAssetPack(
        {
          palettes: { sea: ['transparent'] },
          images: { odd: { file: 'odd.png', indexed: 'sea' } },
        },
        read,
      ),
    /image "odd" \(odd.png\): colour #ff030201 at \(0, 0\) is not in the palette/,
  );
  throws(
    () => buildAssetPack({ palettes: { sea: ['red'] }, images: {} }, read),
    /must be "#rrggbb" or "transparent"/,
  );
  throws(() => buildAssetPack({ palettes: { sea: [] }, images: {} }, read), /1 to 256 colours/);
  throws(
    () =>
      buildAssetPack(
        {
          palettes: { sea: ['transparent'] },
          images: {
            odd: { file: 'odd.png', indexed: 'sea', font: { width: 1, height: 1, chars: 'a' } },
          },
        },
        read,
      ),
    /a font cannot be indexed/,
  );
}

// ---- the WebGL plan and calls ----
function fakeGl() {
  const calls = [];
  return new Proxy(
    {
      calls,
      drawingBufferWidth: 16,
      drawingBufferHeight: 16,
      createShader: () => ({}),
      createProgram: () => ({}),
      createBuffer: () => ({}),
      createVertexArray: () => ({}),
      createTexture: () => ({}),
      createFramebuffer: () => ({}),
      canvas: new EventTarget(),
      isContextLost: () => false,
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getUniformLocation: (_, name) => ({ name }),
      getParameter: () => 4096,
    },
    {
      get(t, k) {
        if (k in t) return t[k];
        if (typeof k === 'string' && /^[A-Z_0-9]+$/.test(k)) return `GL_${k}`;
        return (...args) => calls.push([k, ...args]);
      },
    },
  );
}
{
  const pal = new Palette([0, RED, GREEN, BLUE]);
  const art = new IndexedImage(4, 4, new Uint8Array(16).fill(1), { palette: pal });
  const white = new Palette([0, WHITE]);
  const s = new Stage(16, 16);
  const frame = (other) => {
    s.begin();
    s.image(art.frame(), 0, 0);
    s.image(art.frame(), 4, 0, { paletteOffset: 1 });
    s.image(art.frame(), 8, 0, { palette: other });
    s.tilemap(tileset(art, 2), tileMap(2, 2, [1, 1, 1, 1], [0, TILE_FRONT, 0, 0]), {
      paletteSize: 1,
      frontLayer: 2,
    });
  };
  frame(white);
  const ops = planFrame(s.frame());
  eq(
    ops.map((o) => [o.op, o.op === 'images' ? o.count : o.command.cells]),
    [
      ['images', 2],
      ['images', 1],
      ['tilemap', 1],
      ['tilemap', 2],
    ],
    'one draw per palette; offsets per instance',
  );
  eq([ops[0].data[15], ops[0].data[31], ops[0].palette.limit], [0, 1, 256]);
  const gl = fakeGl();
  const r = new StageGl(gl);
  frame(white);
  r.draw(s);
  const uploads = gl.calls.filter((c) => c[0] === 'texImage2D').map((c) => [c[3], c[4], c[5]]);
  eq(
    uploads,
    [
      ['GL_RGBA8', 16, 16],
      ['GL_R8UI', 4, 4],
      ['GL_RGBA8', 256, 1],
      ['GL_RGBA8', 256, 1],
      ['GL_R32UI', 2, 2],
    ],
    'target, indices, two palettes, the map (the tileset is the same indices)',
  );
  const u = (name) =>
    gl.calls.filter((c) => c[0] === 'uniform1i' && c[1]?.name === name).map((c) => c[2]);
  eq(
    [u('cells'), u('psize')],
    [
      [1, 2],
      [1, 1],
    ],
  );
  // Another palette next frame: the unused one is freed.
  gl.calls.length = 0;
  frame(new Palette([0, BLUE]));
  r.draw(s);
  eq(gl.calls.filter((c) => c[0] === 'deleteTexture').length, 1, 'the unused palette texture');
  eq(
    gl.calls.filter((c) => c[0] === 'texImage2D').map((c) => c[3]),
    ['GL_RGBA8', 'GL_R32UI'],
    'the new palette and the new map; the image and the other palette are kept',
  );
  r.refresh(art);
  gl.calls.length = 0;
  frame(white);
  r.draw(s);
  ok(
    gl.calls.some((c) => c[0] === 'texImage2D' && c[3] === 'GL_R8UI'),
    'refresh uploads the indices again',
  );
}

console.log(`render2d palette: ${checks} checks`);
