// @ts-check
// The room on a virtual SNES: 15 colors a sprite, shaded blocks, and an evening sky whose
// color changes on every few lines (HDMA).
import {
  LAYER,
  SnesConsole,
  SnesTileBank,
  encodeTile,
  mapEntry,
  rgb15,
  sliceTiles,
} from '@rosie-engine/snes';
import { POSES, STUD, backdrop, foePixel } from '../content/art.mjs';
import { BLOCK, H, ROOM, W } from '../content/room.mjs';
import { PARTS } from '../content/cast.mjs';

const VRAM = { blocksMap: 0, hillsMap: 0x400, blocks: 0x1000, sprites: 0x2000, hills: 0x4000 };
const color = (/** @type {number} */ hex) => rgb15(hex >> 16, (hex >> 8) & 255, hex & 255);
const mix = (
  /** @type {number} */ a,
  /** @type {number} */ b,
  /** @type {number} */ k,
  /** @type {number} */ n,
) => {
  const c = (/** @type {number} */ s) => {
    const p = (a >> s) & 255,
      q = (b >> s) & 255;
    return (p + Math.trunc(((q - p) * k) / n)) << s;
  };
  return c(16) | c(8) | c(0);
};
const ramp = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ n) =>
  Array.from({ length: n }, (_, k) => color(mix(a, b, k, n - 1)));

const SUIT = '.KDHhSVWBb';
const SUIT_COLORS = [
  0, 0x281830, 0xa84818, 0xe87820, 0xf8b850, 0xf8e0b8, 0x304878, 0xf8f8f8, 0x3858a0, 0x80a8e8,
];
const FOE_COLORS = [
  0,
  ...ramp(0x380818, 0xf87860, 11),
  color(0xf8d8c0),
  color(0xf8f8f0),
  color(0x201028),
];
const BLOCK_COLORS = [0, ...ramp(0x302030, 0xb88868, 8), color(0xe8c890)];
const SCENE = ['sky', 'star', 'moon', 'farEdge', 'nearEdge'];
const SKY = { top: 0x101038, bottom: 0xd06868 };

// Hills darken toward the ground in four steps, mixed at the joins by a checkerboard.
function hillPixel(/** @type {number} */ x, /** @type {number} */ y) {
  const what = backdrop(x, y);
  if (what !== 'far' && what !== 'near') return SCENE.indexOf(what);
  const step = Math.min(3, Math.max(0, (y - 104 + ((x ^ y) & 1) * 8) >> 5));
  return (what === 'far' ? 5 : 9) + step;
}
const HILL_COLORS = [
  0,
  color(0xf8f8d8),
  color(0xf8e8c0),
  color(0xb080b0),
  color(0x706098),
  ...ramp(0x805890, 0x503870, 4),
  ...ramp(0x403060, 0x181030, 4),
];

// A stone block: a lit top and left edge, a dark lower right one, and a rounded middle.
function stonePixel(/** @type {number} */ x, /** @type {number} */ y) {
  if (y === 0) return 9;
  if (x === 15 || y === 15) return 1;
  if (x === 0 || y === 1) return 8;
  if (x === 14 || y === 14) return 2;
  return 7 - ((x + y * 2) >> 3) + (((x * 7) ^ (y * 5)) % 11 === 0 ? 1 : 0);
}

const image = (
  /** @type {number} */ w,
  /** @type {number} */ h,
  /** @type {(x: number, y: number) => number} */ f,
) => Array.from({ length: w * h }, (_, i) => f(i % w, (i / w) | 0));

// The sprite sheet, 16 tiles wide: the four poses in 32 x 32 cells, then the foe and the stud.
const SHEET = image(128, 64, (x, y) => {
  if (y >= 32) return x < 32 ? foePixel(x, y - 32) : x < 40 && y < 40 ? STUD[y - 32][x - 32] : 0;
  return SUIT.indexOf(POSES[x >> 5][y - 8]?.[(x & 31) - 8] ?? '.');
});
const FOE_TILE = 64,
  STUD_TILE = 68;

// The sky: the backdrop's color changes every four lines.
const SKY_LINES = Array.from({ length: 40 }, (_, k) => ({
  line: k * 4,
  target: /** @type {const} */ ('cgram'),
  index: 0,
  color: color(mix(SKY.top, SKY.bottom, k, 39)),
}));

class SnesView {
  console = new SnesConsole();
  output = this.console;
  key = 0xffff00ff;

  constructor() {
    const { ppu } = this.console;
    ppu.mode = 1;
    Object.assign(ppu.bg[0], { tilemap: VRAM.blocksMap, chars: VRAM.blocks });
    Object.assign(ppu.bg[1], { tilemap: VRAM.hillsMap, chars: VRAM.hills });
    ppu.obj.chars = VRAM.sprites;
    ppu.obj.size = 1; // 8 x 8 and 32 x 32
    ppu.writeCgram(16, HILL_COLORS);
    ppu.writeCgram(32, BLOCK_COLORS);
    ppu.writeCgram(128, SUIT_COLORS.map(color));
    ppu.writeCgram(144, FOE_COLORS);
    ppu.writeVram(
      VRAM.sprites,
      sliceTiles(SHEET, 128, 64).flatMap((t) => encodeTile(t, 4)),
    );
    this.drawLayer(VRAM.hillsMap, VRAM.hills, 1, hillPixel);
    this.drawLayer(VRAM.blocksMap, VRAM.blocks, 2, (x, y) =>
      ROOM[(y / BLOCK) | 0][(x / BLOCK) | 0] === '#' ? stonePixel(x % BLOCK, y % BLOCK) : 0,
    );
  }

  // Cuts a room-sized picture into tiles and writes them with their map.
  drawLayer(
    /** @type {number} */ map,
    /** @type {number} */ chars,
    /** @type {number} */ palette,
    /** @type {(x: number, y: number) => number} */ f,
  ) {
    const { ppu } = this.console,
      bank = new SnesTileBank(4);
    const entries = sliceTiles(image(W, H, f), W, H).map((t) => {
      const { tile, hflip, vflip } = bank.add(t);
      return mapEntry(tile, { palette, hflip, vflip });
    });
    ppu.writeVram(map, entries);
    ppu.writeVram(chars, bank.words());
  }

  // Draws the parts asked for. Without the room, what is left empty has the color `key`.
  present(
    /** @type {import('./look.mjs').Look} */ l,
    /** @type {readonly import('../content/cast.mjs').Part[]} */ parts = PARTS,
  ) {
    const { ppu } = this.console,
      room = parts.includes('room'),
      foe = parts.includes('foe');
    ppu.mainScreen = room ? LAYER.BG1 | LAYER.BG2 | LAYER.OBJ : LAYER.OBJ;
    ppu.writeCgram(0, [color(0xff00ff)]); // the key; the sky's lines replace it
    ppu.setHdma(room ? SKY_LINES : []);
    /** @type {import('@rosie-engine/snes').SnesSprite[]} */
    const list = [];
    const add = (/** @type {import('@rosie-engine/snes').SnesSprite} */ s) =>
      list.push({ ...s, y: s.y & 255, priority: 3 });
    const stud = (/** @type {{ x: number, y: number }} */ s) =>
      add({ x: s.x - 4, y: s.y - 4, tile: STUD_TILE, palette: 1 });
    if (foe) l.studs.filter((s) => s.z < 0).forEach(stud);
    if (l.visible && parts.includes('player'))
      add({
        x: l.x - 16,
        y: l.y - 32,
        tile: l.pose * 4,
        palette: 0,
        large: true,
        hflip: l.face < 0,
      });
    if (foe) add({ x: l.foe.x - 16, y: l.foe.y - 16, tile: FOE_TILE, palette: 1, large: true });
    if (foe) l.studs.filter((s) => s.z >= 0).forEach(stud);
    ppu.setSprites(list);
  }
}

export { SnesView };
