// 0.9.0: sprites, tile graphics, palettes, metatiles and audio channels by name.
import assert from 'node:assert/strict';
import {
  VirtualPpu,
  PpuRenderer,
  TileLayer,
  SpriteList,
  spriteAttr,
  spriteOptions,
  SPRITE_FLIP_X,
  SPRITE_FLIP_Y,
  SPRITE_BEHIND,
  encodeTile,
  decodeTile,
  tilePixel,
  setTile,
  readTile,
  spritePatternPixel,
  paletteIndex,
  writePaletteEntries,
  setBackdrop,
  setBackgroundPalette,
  setSpritePalette,
  setPalettes,
  channelMask,
  channelNames,
  NES_AUDIO_CHANNELS,
} from '@rosie-engine/nes';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (f, m) => (assert.throws(f, RangeError, m), checks++);

// ---- Sprite attributes ----
{
  eq([SPRITE_BEHIND, SPRITE_FLIP_X, SPRITE_FLIP_Y], [0x20, 0x40, 0x80]);
  eq(spriteAttr({ palette: 2, flipX: true }), 0x42);
  eq(spriteAttr({ palette: 3, flipY: true, behind: true }), 0xa3);
  eq(spriteAttr(), 0);
  eq(spriteAttr(0xff), 0xe3, 'a raw byte keeps only the bits OAM stores');
  eq(spriteOptions(0xa3), { palette: 3, behind: true, flipX: false, flipY: true });
  for (const a of [0, 0x42, 0xa3, 0xe1]) eq(spriteAttr(spriteOptions(a)), a, 'round trip');
  throws(() => spriteAttr({ palette: 4 }));
  throws(() => spriteAttr(256));
}

// ---- SpriteList: y is the first covered line; OAM stores one less ----
{
  const list = new SpriteList();
  list.add(10, 20, 5, { palette: 1 });
  list.add(30, 40, 6, 0x41);
  eq(list.entries, [
    { x: 10, y: 19, tile: 5, attr: 1, slot: 0 },
    { x: 30, y: 39, tile: 6, attr: 0x41, slot: 1 },
  ]);
  const ppu = new VirtualPpu();
  list.commit(ppu);
  eq(Array.from(ppu.oam.slice(0, 8)), [19, 5, 1, 10, 39, 6, 0x41, 30]);
  eq(ppu.oam[8], 0xff, 'unused entries hidden');
  // The renderer draws the sprite from line 20, where `add` was asked to put it.
  const p2 = new VirtualPpu();
  p2.control.spriteTable = 0;
  p2.mask.showSprites = p2.mask.spritesLeft = true;
  setTile(p2, 0, 1, Array(8).fill('11111111'));
  writePaletteEntries(p2, paletteIndex('sprite', 0, 1), [0x21]);
  const l2 = new SpriteList();
  l2.add(16, 20, 1);
  l2.commit(p2);
  const idx = new Uint8Array(256 * 240);
  new PpuRenderer().render(p2, Array(64).fill([0, 0, 0]), new Uint8ClampedArray(256 * 240 * 4), {
    indices: idx,
  });
  eq(
    [idx[19 * 256 + 16], idx[20 * 256 + 16], idx[27 * 256 + 16], idx[28 * 256 + 16]],
    [0, 0x21, 0x21, 0],
  );
  // 64 at most; the rest are counted.
  const full = new SpriteList();
  for (let i = 0; i < 70; i++) full.add(i, 0, 0);
  eq([full.length, full.dropped], [64, 6]);
  full.clear();
  eq([full.length, full.dropped], [0, 0]);
  throws(() => full.add(0, 0, 256));
}

// ---- Metasprites ----
{
  // Original-table style: parts carry their own attribute bytes; flipping the character
  // mirrors dx around the anchor and toggles each part's flip bit (x + (flip ? -dx - 8 : dx),
  // attr ^ 0x40), and `behind` applies to all parts.
  const parts = [
    { dx: -8, dy: -16, tile: 1, attr: 0x01 },
    { dx: 0, dy: -16, tile: 2, attr: 0x41 },
    { dx: -4, dy: -8, tile: 3, attr: 0x02 },
  ];
  const l = new SpriteList();
  l.addMeta(100, 50, parts);
  eq(
    l.entries.map((e) => [e.x, e.y + 1, e.tile, e.attr]),
    [
      [92, 34, 1, 0x01],
      [100, 34, 2, 0x41],
      [96, 42, 3, 0x02],
    ],
  );
  l.clear();
  l.addMeta(100, 50, parts, { flipX: true, behind: true });
  eq(
    l.entries.map((e) => [e.x, e.y + 1, e.tile, e.attr]),
    [
      [100, 34, 1, 0x61],
      [92, 34, 2, 0x21],
      [96, 42, 3, 0x62],
    ],
  );
  // Named style: parts without attr take the character's palette; flipY mirrors around the
  // anchor, so a two-tile body centred on the anchor swaps halves.
  const body = [
    { dx: 0, dy: -8, tile: 10 },
    { dx: 0, dy: 0, tile: 11 },
  ];
  l.clear();
  l.addMeta(40, 60, body, { palette: 2, flipY: true });
  eq(
    l.entries.map((e) => [e.y + 1, e.tile, e.attr]),
    [
      [60, 10, 0x82],
      [52, 11, 0x82],
    ],
  );
  // 8x16 sprites mirror by 16.
  l.clear();
  l.addMeta(0, 100, [{ dx: 0, dy: -16, tile: 4 }], { flipY: true, height: 16 });
  eq(l.entries[0].y + 1, 100);
  // A full list stops a metasprite part way and says how many parts fit.
  const f = new SpriteList();
  for (let i = 0; i < 63; i++) f.add(0, 0, 0);
  eq([f.addMeta(100, 50, parts), f.dropped], [1, 2]);
  // Lines outside `visible` are skipped (not counted as dropped).
  const v = new SpriteList({ visible: { top: 16, bottom: 200 } });
  eq(
    [v.add(0, 15, 0), v.add(0, 16, 0), v.add(0, 200, 0), v.add(0, 201, 0)],
    [false, true, true, false],
  );
  eq([v.length, v.dropped], [2, 0]);
  eq(new SpriteList().add(0, -1, 0), false, 'default: lines 0-239');
}

// ---- Tile graphics ----
{
  const drawn = [
    '.1111111',
    '1.2.3...',
    '33333333',
    '........',
    '0123.123',
    '22222222',
    '1.......',
    '.......3',
  ];
  const bytes = encodeTile(drawn);
  eq(bytes.length, 16);
  eq([bytes[0], bytes[8]], [0x7f, 0x00], 'row 0: low plane, high plane');
  eq([bytes[2], bytes[10]], [0xff, 0xff], 'colour 3 sets both planes');
  const asNumbers = drawn.map((r) => [...r].map((c) => (c === '.' ? 0 : Number(c))));
  eq(decodeTile(bytes), asNumbers, 'decode is the inverse');
  eq(encodeTile(asNumbers), bytes, 'number rows encode the same');
  // tilePixel reads any buffer at any offset (e.g. tiles kept outside the PPU).
  const buffer = new Uint8Array(100);
  buffer.set(bytes, 37);
  eq(tilePixel(buffer, 37, 4, 1), 3);
  eq(tilePixel(buffer, 37, 2, 1), 2);
  // Same answer as the existing sprite helper without flips.
  const chr = new Uint8Array(8192);
  chr.set(bytes, 5 * 16);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++)
      assert.equal(tilePixel(chr, 5 * 16, x, y), spritePatternPixel(chr, 5, x, y, 0));
  checks++;
  const ppu = new VirtualPpu();
  const rev = ppu.revisions.chr;
  setTile(ppu, 1, 255, drawn);
  eq(Array.from(ppu.chr.slice(4096 + 255 * 16, 4096 + 256 * 16)), Array.from(bytes));
  eq(readTile(ppu, 1, 255), asNumbers);
  eq(ppu.revisions.chr, rev + 1);
  throws(() => encodeTile(['1111111']));
  throws(() => encodeTile(Array(8).fill('11114111')));
  throws(() => encodeTile(Array(8).fill([0, 0, 0, 0, 0, 0, 0, 7])));
  throws(() => setTile(ppu, 2, 0, drawn));
  throws(() => setTile(ppu, 0, 256, drawn));
}

// ---- Palettes ----
{
  eq(
    [
      paletteIndex('background', 0, 0),
      paletteIndex('background', 3, 3),
      paletteIndex('sprite', 2, 1),
    ],
    [0, 15, 25],
  );
  const ppu = new VirtualPpu();
  setBackdrop(ppu, 0x0f);
  setBackgroundPalette(ppu, 1, [0x01, 0x02, 0x03]);
  setSpritePalette(ppu, 3, [0x30, 0x31, 0x32]);
  eq(
    [ppu.read(0x3f00), ppu.read(0x3f05), ppu.read(0x3f07), ppu.read(0x3f1d), ppu.read(0x3f1f)],
    [0x0f, 1, 3, 0x30, 0x32],
  );
  eq(ppu.read(0x3f10), 0x0f, 'sprite entry 0 is the backdrop cell');
  // setPalettes gives the same 32 bytes as writing a full table by hand.
  const table = [
    0x0f, 0x0c, 0x11, 0x31, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x0f, 0x16, 0x30, 0x0f, 0x0c, 0x03, 0x0f,
    0x0f, 0x0f, 0x16, 0x38, 0x0f, 0x06, 0x27, 0x38, 0x0f, 0x0c, 0x2c, 0x30, 0x0f, 0x0f, 0x0f, 0x0f,
  ];
  const byHand = new VirtualPpu();
  byHand.write(0x3f00, table);
  const named = new VirtualPpu();
  setPalettes(named, {
    backdrop: 0x0f,
    background: [[0x0c, 0x11, 0x31], null, [0x0f, 0x16, 0x30], [0x0c, 0x03, 0x0f]],
    sprites: [
      [0x0f, 0x16, 0x38],
      [0x06, 0x27, 0x38],
      [0x0c, 0x2c, 0x30],
    ],
  });
  eq(Array.from(named.palette), Array.from(byHand.palette));
  throws(() => setBackdrop(ppu, 0x40));
  throws(() => setSpritePalette(ppu, 4, [0, 0, 0]));
  throws(() => writePaletteEntries(ppu, 30, [0, 0, 0]));
  throws(() => setPalettes(ppu, { backdrop: 0, background: [[1, 2]] }));
}

// ---- Metatiles ----
{
  const ppu = new VirtualPpu('four');
  const bg = new TileLayer(ppu);
  const block = [
    [1, 2, 3, 4],
    [5, 6, 7, 8],
    [9, 10, 11, 12],
    [13, 14, 15, 16],
  ];
  // One attribute byte per 4x4 block, per quadrant: top-left 0, top-right 1, bottom-left 2,
  // bottom-right 3 → 0b11_10_01_00.
  bg.drawBlock(4, 8, block, [
    [0, 1],
    [2, 3],
  ]);
  eq([bg.get(4, 8), bg.get(7, 11)], [1, 16]);
  eq(ppu.read(0x2000 + 960 + 2 * 8 + 1), 0b11100100);
  bg.drawBlock(
    0,
    0,
    [
      [1, 1],
      [1, 1],
    ],
    2,
  );
  eq([bg.paletteAt(0, 0), bg.paletteAt(2, 0)], [2, 0], 'one palette covers only the block');
  bg.drawBlock(10, 10, [[7]]);
  eq(bg.get(10, 10), 7, 'tiles only, palettes untouched');
}

// ---- Audio channels by name ----
{
  eq(channelMask(['pulse1']), 1);
  eq(channelMask(['pulse2', 'noise']), 0b1010);
  eq(channelNames(0b10101), ['pulse1', 'triangle', 'dmc']);
  for (let m = 0; m < 32; m++) assert.equal(channelMask(channelNames(m)), m);
  checks++;
  eq(channelNames(channelMask([...NES_AUDIO_CHANNELS])), [...NES_AUDIO_CHANNELS]);
  throws(() => channelMask(['pulse3']));
}

console.log(`PASS graphics helpers (${checks} checks)`);
