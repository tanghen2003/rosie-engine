// NES art as render2d assets (nesTileset, chrTileset, tileFrame, nesPalette): a picture
// drawn on a Stage from a game's own tile rows and PaletteSet matches what PpuRenderer
// draws from the same data written with setTile / setPalettes, pixel for pixel. Then the
// conversions themselves, and their errors.
import assert from 'node:assert/strict';
import { NesConsole, setTile, setPalettes, encodeTile } from '@rosie-engine/nes';
import {
  nesTileset,
  chrTileset,
  tileFrame,
  nesPalette,
  NES_COLORS,
  NES_SYSTEM_PALETTE,
} from '@rosie-engine/nes/render2d';
import { Stage, tileMap, rgba } from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

let seed = 99;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
const randomTile = () => Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => rnd(4)));

// A game's data, as a 0.12 game keeps it.
const BG = {};
for (let t = 0; t < 40; t++) BG[t] = randomTile();
const SPRITES = {};
for (let t = 0; t < 12; t++) SPRITES[t] = randomTile();
const PALETTES = {
  backdrop: 0x0f,
  background: [
    [0x16, 0x27, 0x30],
    [0x01, 0x11, 0x21],
    [0x09, 0x19, 0x29],
    [0x04, 0x14, 0x24],
  ],
  sprites: [[0x06, 0x26, 0x36], null, [0x0a, 0x1a, 0x3a], [0x02, 0x12, 0x32]],
};
const cells = Array.from({ length: 32 * 30 }, () => rnd(40));
const attrs = Array.from({ length: 16 * 15 }, () => rnd(4)); // one palette per 16x16 block
const objs = Array.from({ length: 8 }, () => ({
  tile: rnd(12),
  x: rnd(248),
  y: rnd(220),
  group: rnd(4),
  flipX: !!rnd(2),
  flipY: !!rnd(2),
}));

// The PPU way.
function viaPpu() {
  const nes = new NesConsole(NES_SYSTEM_PALETTE, 'horizontal');
  const p = nes.ppu;
  for (const [t, rows] of Object.entries(BG)) setTile(p, 0, Number(t), rows);
  for (const [t, rows] of Object.entries(SPRITES)) setTile(p, 1, Number(t), rows);
  setPalettes(p, PALETTES);
  p.control.backgroundTable = 0;
  p.control.spriteTable = 1;
  p.mask.backgroundLeft = p.mask.spritesLeft = true;
  const nt = new Array(1024).fill(0);
  cells.forEach((t, i) => (nt[i] = t));
  for (let by = 0; by < 8; by++)
    for (let bx = 0; bx < 8; bx++) {
      let v = 0;
      for (let q = 0; q < 4; q++) {
        const ax = bx * 2 + (q & 1),
          ay = by * 2 + (q >> 1);
        v |= (ay < 15 ? attrs[ay * 16 + ax] : 0) << (q * 2);
      }
      nt[960 + by * 8 + bx] = v;
    }
  p.write(0x2000, nt);
  const oam = new Array(256).fill(0xff);
  objs.forEach((o, i) => {
    oam[i * 4] = o.y - 1;
    oam[i * 4 + 1] = o.tile;
    oam[i * 4 + 2] = o.group | (o.flipX ? 0x40 : 0) | (o.flipY ? 0x80 : 0);
    oam[i * 4 + 3] = o.x;
  });
  p.setOamBytes(oam);
  return nes.render();
}

// The render2d way, from the same data.
function viaStage() {
  const pal = nesPalette(PALETTES);
  const bg = nesTileset(BG, pal),
    obj = nesTileset(SPRITES, pal);
  const map = tileMap(
    32,
    30,
    cells.map((t) => t + 1),
    cells.map((_, i) => attrs[(Math.floor(i / 32) >> 1) * 16 + ((i % 32) >> 1)]),
  );
  const stage = new Stage(256, 240);
  stage.begin(pal.get(0));
  stage.tilemap(bg, map, { paletteSize: 4, layer: 0 });
  // Lower OAM index on top: draw in reverse order on rising layers.
  objs.forEach((o, i) =>
    stage.image(tileFrame(obj, o.tile + 1), o.x, o.y, {
      paletteOffset: 16 + 4 * o.group,
      flipX: o.flipX,
      flipY: o.flipY,
      layer: 100 - i,
    }),
  );
  return stage.render();
}

const a = viaPpu(),
  b = viaStage();
let diff = 0;
for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
eq(diff, 0, 'the Stage picture from the game data equals PpuRenderer');

// The tileset holds the tiles as written: tile n is tileset tile n + 1.
const pal = nesPalette(PALETTES);
const set = nesTileset(BG, pal);
eq(set.count, 48, '40 tiles, 16 to a row, three rows');
eq(set.size, 8, '8x8 tiles');
const px = (s, n, x, y) => {
  const t = n - 1;
  return s.image.indices[(Math.floor(t / 16) * 8 + y) * s.image.width + (t % 16) * 8 + x];
};
eq(px(set, 8, 3, 5), BG[7][5][3], 'tile 7 is tileset tile 8');
eq(
  px(
    nesTileset({ 2: ['3.......', '', '', '', '', '', '', ''].map((r) => r.padEnd(8, '.')) }),
    3,
    0,
    0,
  ),
  3,
  'drawn string rows work, a sparse record leaves gaps',
);
eq(px(nesTileset([randomTile(), BG[3]]), 2, 2, 6), BG[3][6][2], 'an array of tiles');

// chrTileset reads CHR bytes, the same as nesTileset reads the rows they encode.
const chr = new Uint8Array(40 * 16);
for (let t = 0; t < 40; t++) chr.set(encodeTile(BG[t]), t * 16);
const fromChr = chrTileset(chr, pal);
eq(Array.from(fromChr.image.indices), Array.from(set.image.indices), 'CHR and rows agree');

// tileFrame: the frame of a tile.
const f = tileFrame(set, 18);
eq([f.sx, f.sy, f.w, f.h], [8, 8, 8, 8], 'tile 18 is row 1, column 1');

// nesPalette: from a PaletteSet or palette RAM; missing palettes are the backdrop.
eq(pal.length, 32, '32 entries');
eq(pal.get(0), NES_COLORS[0x0f], 'entry 0 is the backdrop');
eq(pal.get(5), NES_COLORS[0x01], 'background palette 1, colour 1');
eq(pal.get(21), NES_COLORS[0x0f], 'sprite palette 1 not given: the backdrop');
eq(pal.get(31), NES_COLORS[0x32], 'sprite palette 3, colour 3');
const ram = Array.from({ length: 32 }, (_, i) => i + 0x40); // high bits ignored, as the PPU does
eq(nesPalette(ram).get(3), NES_COLORS[3], 'palette RAM, masked to 6 bits');
const custom = Array.from({ length: 64 }, (_, i) => 0xff000000 + i);
eq(nesPalette(ram, custom).get(9), 0xff000009, 'another system palette');
// A system palette as [r, g, b] (what NesConsole takes) gives the console's own colours.
const rgb = Array.from({ length: 64 }, (_, i) => [i * 4, 255 - i, i]);
eq(nesPalette(ram, rgb).get(9), rgba(36, 246, 9), 'a system palette as [r, g, b]');
{
  // The custom system palette drawn both ways: PpuRenderer and the Stage agree.
  const nes = new NesConsole(rgb, 'horizontal');
  for (const [t, rows] of Object.entries(BG)) setTile(nes.ppu, 0, Number(t), rows);
  setPalettes(nes.ppu, PALETTES);
  nes.ppu.write(0x2000, cells.slice(0, 64));
  nes.ppu.mask.backgroundLeft = true;
  const a = nes.render();
  const p = nesPalette(PALETTES, rgb);
  const st = new Stage(256, 240);
  st.begin(p.get(0));
  st.tilemap(
    nesTileset(BG, p),
    tileMap(
      32,
      2,
      cells.slice(0, 64).map((t) => t + 1),
    ),
    {
      paletteSize: 4,
    },
  );
  const b = st.render();
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  eq(d, 0, 'a custom system palette matches PpuRenderer');
}

// Errors.
throws(() => nesTileset({ 0: ['1234....'] }), /8x8/, 'a tile that is not 8x8');
throws(() => nesTileset({ 0: Array(8).fill('4.......') }), /tile pixel/, 'colour 4');
throws(() => nesTileset({ 4096: randomTile() }), /tile number/, 'too many tiles');
throws(() => chrTileset(new Uint8Array(15)), /multiple of 16/, 'short CHR');
throws(() => tileFrame(set, 0), /tiles 1\.\.48/, 'tile 0 is empty, not a frame');
throws(() => tileFrame(set, 49), /tiles 1\.\.48/, 'past the end');
throws(() => nesPalette(new Array(31).fill(0)), /32 entries/, 'palette RAM size');
throws(() => nesPalette({ backdrop: 64 }), /colour 64/, 'a colour past 0x3F');
throws(() => nesPalette({ backdrop: 0, sprites: [[1, 2]] }), /3 colours/, 'two colours');
throws(
  () => nesPalette({ backdrop: 0, background: [null, null, null, null, null] }),
  /at most 4/,
  'five palettes',
);
throws(() => nesPalette({ backdrop: 5 }, [1, 2]), /no RGBA/, 'a short colour table');

console.log(`nes-assets: ${checks} checks`);
