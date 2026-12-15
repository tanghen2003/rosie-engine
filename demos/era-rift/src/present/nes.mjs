// @ts-check
// The room on a virtual NES: 8 x 8 tiles, 3 colors and a backdrop per tile or sprite.
import {
  NesConsole,
  SpriteList,
  TileLayer,
  setBackdrop,
  setPalettes,
  setTile,
} from '@rosie-engine/nes';
import { NES_SYSTEM_PALETTE } from '@rosie-engine/nes/render2d';
import { POSES, STUD, backdrop, foePixel } from '../content/art.mjs';
import { BLOCK, H, ROOM, W } from '../content/room.mjs';
import { PARTS } from '../content/cast.mjs';

const KEY = 0x24; // a magenta nothing here is drawn with: the backdrop when there is no room
const PALETTES = {
  backdrop: 0x0f,
  background: [
    /** @type {const} */ ([0x01, 0x0c, 0x31]), // far hills, near hills, stars and edges
    /** @type {const} */ ([0x07, 0x17, 0x27]), // blocks
  ],
  sprites: [
    /** @type {const} */ ([0x02, 0x27, 0x37]), // player: outline, suit, light
    /** @type {const} */ ([0x06, 0x16, 0x36]), // foe: rim, body, light
  ],
};
/** @type {Record<string, number>} */
const SUIT = { '.': 0, K: 1, D: 2, H: 2, h: 3, S: 3, V: 1, W: 3, B: 2, b: 3 };
/** @type {Record<string, number>} */
const SCENE = { sky: 0, star: 3, moon: 3, farEdge: 3, far: 1, nearEdge: 3, near: 2 };
const FOE_SHADE = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 1];
// One brick block, as 16 rows of 16.
const brick = (/** @type {number} */ x, /** @type {number} */ y) => {
  if (y === 0) return 3;
  if (y === 15 || y === 7) return 1;
  return (y < 7 ? x : x + 8) % 16 === 15 ? 1 : 2;
};

// 8 x 8 rows cut from a picture given as a function of x and y.
const cut = (
  /** @type {(x: number, y: number) => number} */ f,
  /** @type {number} */ x0,
  /** @type {number} */ y0,
) => Array.from({ length: 8 }, (_, y) => Array.from({ length: 8 }, (_, x) => f(x0 + x, y0 + y)));

const FOE_TILE = POSES.length * 6,
  STUD_TILE = FOE_TILE + 16;

const abgr = (/** @type {readonly number[]} */ [r, g, b]) =>
  (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;

class NesView {
  console = new NesConsole(NES_SYSTEM_PALETTE);
  output = this.console;
  key = abgr(NES_SYSTEM_PALETTE[KEY]);
  sprites = new SpriteList();

  constructor() {
    const { ppu } = this.console;
    setPalettes(ppu, PALETTES);
    ppu.control.backgroundTable = 0;
    ppu.control.spriteTable = 1;
    this.drawRoom();
    POSES.forEach((rows, p) => {
      for (let k = 0; k < 6; k++)
        setTile(
          ppu,
          1,
          p * 6 + k,
          cut((x, y) => SUIT[rows[y][x]], (k & 1) * 8, (k >> 1) * 8),
        );
    });
    for (let k = 0; k < 16; k++)
      setTile(
        ppu,
        1,
        FOE_TILE + k,
        cut((x, y) => FOE_SHADE[foePixel(x, y)], (k & 3) * 8, (k >> 2) * 8),
      );
    setTile(
      ppu,
      1,
      STUD_TILE,
      cut((x, y) => FOE_SHADE[STUD[y][x]], 0, 0),
    );
  }

  // The hills and the blocks, each different tile stored once.
  drawRoom() {
    const { ppu } = this.console,
      layer = new TileLayer(ppu);
    /** @type {Map<string, number>} */
    const known = new Map();
    for (let y = 0; y < H; y += 8)
      for (let x = 0; x < W; x += 8) {
        const solid = ROOM[(y / BLOCK) | 0][(x / BLOCK) | 0] === '#';
        const rows = solid
          ? cut(brick, x % BLOCK, y % BLOCK)
          : cut((px, py) => SCENE[backdrop(px, py)], x, y);
        const key = rows.join();
        let tile = known.get(key);
        if (tile === undefined) {
          known.set(key, (tile = known.size));
          setTile(ppu, 0, tile, rows);
        }
        layer.set(x / 8, y / 8, tile);
        layer.setPalette(x / 8, y / 8, solid ? 1 : 0);
      }
  }

  // Draws the parts asked for. Without the room, what is left empty has the color `key`.
  present(
    /** @type {import('./look.mjs').Look} */ l,
    /** @type {readonly import('../content/cast.mjs').Part[]} */ parts = PARTS,
  ) {
    const { ppu } = this.console,
      room = parts.includes('room'),
      foe = parts.includes('foe');
    ppu.mask.showBackground = room;
    setBackdrop(ppu, room ? PALETTES.backdrop : KEY);
    const list = this.sprites;
    list.clear();
    const stud = (/** @type {{ x: number, y: number }} */ s) =>
      list.add(s.x - 4, s.y - 4, STUD_TILE, { palette: 1 });
    if (foe) l.studs.filter((s) => s.z < 0).forEach(stud);
    if (l.visible && parts.includes('player'))
      for (let k = 0; k < 6; k++) {
        const column = l.face < 0 ? 1 - (k & 1) : k & 1;
        list.add(l.x - 8 + column * 8, l.y - 24 + (k >> 1) * 8, l.pose * 6 + k, {
          palette: 0,
          flipX: l.face < 0,
        });
      }
    for (let k = 0; foe && k < 16; k++)
      list.add(l.foe.x - 16 + (k & 3) * 8, l.foe.y - 16 + (k >> 2) * 8, FOE_TILE + k, {
        palette: 1,
      });
    if (foe) l.studs.filter((s) => s.z >= 0).forEach(stud);
    list.commit(ppu);
  }
}

export { NesView };
