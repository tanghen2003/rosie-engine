// Sprite evaluation for one scanline, shared by SnesRenderer and the render2d translation
// (SnesStage): which sprites are on the line, the per-line limits, and the front-most
// sprite pixel at each X.
import { VirtualSnesPpu, SNES_MAX_WIDTH } from './VirtualSnesPpu.js';

// true: 32 sprites and 34 slivers per line, as on hardware. false: no limit. A number n:
// n sprites (1..128) and ceil(n * 34 / 32) slivers per line.
type SnesSpriteLimit = boolean | number;
function snesLineLimits(limit: SnesSpriteLimit): { sprites: number; slivers: number } {
  if (limit === true) return { sprites: 32, slivers: 34 };
  if (limit === false) return { sprites: 128, slivers: Infinity };
  if (!Number.isInteger(limit) || limit < 1 || limit > 128)
    throw new RangeError(`sprite limit ${limit}: must be true, false or 1..128`);
  return { sprites: limit, slivers: Math.ceil((limit * 34) / 32) };
}

// Sprite drop order when a line has more slivers than allowed. 'rosie' (the default) keeps
// the slivers of the front-most sprites; 'hardware' keeps those of the back-most, as the
// PPU loads slivers from the end of its list, so the front sprites lose theirs.
type SnesSpriteDropOrder = 'rosie' | 'hardware';

// Per-line hardware flags: bit 0 range over (more than 32 sprites on the line), bit 1 time
// over (more than 34 slivers among the 32 kept). They describe the hardware limits whatever
// `spriteLimit` draws.
const SNES_SPRITE_RANGE_OVER = 1;
const SNES_SPRITE_TIME_OVER = 2;

// Sprites on line y into out.index / prio (CGRAM index 128..255 or 0, priority 0..3);
// sprites earlier in evaluation order win. Evaluation starts at ppu.obj.firstSprite (the
// priority rotation; default 0) and wraps through all 128. Returns the sprites and
// slivers dropped by `limits`; out.flags gets the line's hardware flags and out.found /
// out.slivers what the flags count. Shared with the render2d translation.
type SnesSpriteLine = {
  index: Uint8Array;
  prio: Uint8Array;
  owner: Int16Array;
  list: Int16Array;
  // Slivers each listed sprite may draw (the rest are dropped).
  allow: Uint8Array;
  flags: number;
  found: number;
  slivers: number;
};
const newSnesSpriteLine = (): SnesSpriteLine => ({
  index: new Uint8Array(SNES_MAX_WIDTH),
  prio: new Uint8Array(SNES_MAX_WIDTH),
  owner: new Int16Array(SNES_MAX_WIDTH),
  list: new Int16Array(128),
  allow: new Uint8Array(128),
  flags: 0,
  found: 0,
  slivers: 0,
});

// The size of sprite i (8..64).
function spriteSizeOf(ppu: VirtualSnesPpu, i: number): number {
  const hi = (ppu.oam[512 + (i >> 2)]! >> ((i & 3) * 2)) & 3;
  return ppu.spriteSize((hi & 2) !== 0);
}

// Slivers of a sprite at `left` (size wide) that touch the picture.
function visibleSlivers(left: number, size: number, width: number): number {
  let n = 0;
  for (let tx = 0; tx < size; tx += 8) if (left + tx > -8 && left + tx < width) n++;
  return n;
}

// The row of sprite i that line y shows (Y wraps at 256, or 512 on a tall picture). With
// OBJ interlace each line shows every other row, from field `field` (0 or 1), so sprites
// look half as tall on the woven frame.
function spriteRow(ppu: VirtualSnesPpu, i: number, y: number, field: number): number {
  const r = (y - ppu.spriteY(i)) & (ppu.tall ? 511 : 255);
  return ppu.objInterlace ? r * 2 + field : r;
}

// Lists the sprites on line y in evaluation order into out.list; returns how many.
function evaluateLine(
  ppu: VirtualSnesPpu,
  y: number,
  width: number,
  list: Int16Array,
  field: number,
): number {
  const first = (ppu.obj.firstSprite ?? 0) & 127;
  const small = ppu.spriteSize(false),
    large = ppu.spriteSize(true),
    oam = ppu.oam;
  let count = 0;
  for (let k = 0; k < 128; k++) {
    const i = (first + k) & 127;
    const size = (oam[512 + (i >> 2)]! >> ((i & 3) * 2)) & 2 ? large : small;
    // The row first: it rules out most sprites.
    if (spriteRow(ppu, i, y, field) >= size) continue;
    const left = ppu.spriteX(i);
    // Off the line, except at X = -256, which the hardware counts as in range (it takes a
    // place among the 32 but draws nothing).
    if ((left <= -size || left >= width) && left !== -256) continue;
    list[count++] = i;
  }
  return count;
}

// Fills out.allow for the first `count` listed sprites from a sliver budget, front first
// ('rosie') or back first ('hardware'). Returns the sprites that lose slivers.
function shareSlivers(
  ppu: VirtualSnesPpu,
  out: SnesSpriteLine,
  count: number,
  budget: number,
  width: number,
  order: SnesSpriteDropOrder,
): number {
  let dropped = 0;
  for (let n = 0; n < count; n++) {
    const k = order === 'hardware' ? count - 1 - n : n;
    const i = out.list[k]!;
    const want = visibleSlivers(ppu.spriteX(i), spriteSizeOf(ppu, i), width);
    const got = Math.min(want, budget);
    if (got < want) dropped++;
    out.allow[k] = got;
    budget -= got;
  }
  return dropped;
}

function snesSpriteLine(
  ppu: VirtualSnesPpu,
  y: number,
  limits: { sprites: number; slivers: number },
  width: number,
  out: SnesSpriteLine,
  order: SnesSpriteDropOrder = 'rosie',
  field = 0,
): number {
  out.index.fill(0);
  out.owner.fill(-1);
  const found = evaluateLine(ppu, y, width, out.list, field);
  // The hardware flags: 32 sprites, 34 slivers among them.
  let slivers = 0;
  for (let k = 0; k < Math.min(found, 32); k++) {
    const i = out.list[k]!;
    slivers += visibleSlivers(ppu.spriteX(i), spriteSizeOf(ppu, i), width);
  }
  out.found = found;
  out.slivers = slivers;
  out.flags =
    (found > 32 ? SNES_SPRITE_RANGE_OVER : 0) | (slivers > 34 ? SNES_SPRITE_TIME_OVER : 0);
  const count = Math.min(found, limits.sprites);
  const budget = limits.slivers === Infinity ? 255 * 128 : limits.slivers;
  const dropped = found - count + shareSlivers(ppu, out, count, budget, width, order);
  for (let k = 0; k < count; k++)
    drawSprite(ppu, y, out.list[k]!, out.allow[k]!, width, out, field);
  return dropped;
}

// Draws up to `allow` visible slivers (left to right) of sprite i on line y where no
// earlier sprite has a pixel.
function drawSprite(
  ppu: VirtualSnesPpu,
  y: number,
  i: number,
  allow: number,
  width: number,
  out: SnesSpriteLine,
  field: number,
): void {
  const oam = ppu.oam,
    ix = out.index,
    pr = out.prio,
    owner = out.owner;
  const size = spriteSizeOf(ppu, i);
  const left = ppu.spriteX(i);
  const attr = oam[i * 4 + 3]!;
  const name = oam[i * 4 + 2]!;
  const base = attr & 1 ? ppu.obj.chars + (ppu.obj.gap + 1) * 0x1000 : ppu.obj.chars;
  let r = spriteRow(ppu, i, y, field);
  if (attr & 0x80) r = size - 1 - r;
  const pal = 128 + ((attr >> 1) & 7) * 16;
  const prio = (attr >> 4) & 3;
  const hflip = attr & 0x40;
  const col0 = name & 15,
    row0 = name >> 4;
  const tileRow = ((row0 + (r >> 3)) & 15) << 4;
  for (let tx = 0; tx < size && allow > 0; tx += 8) {
    const sxl = left + tx;
    if (sxl <= -8 || sxl >= width) continue;
    allow--;
    const ptx = hflip ? size - 8 - tx : tx;
    const tile = tileRow | ((col0 + (ptx >> 3)) & 15);
    const addr = (base + tile * 16) & 0x7fff;
    const w0 = ppu.vram[(addr + (r & 7)) & 0x7fff]!,
      w1 = ppu.vram[(addr + 8 + (r & 7)) & 0x7fff]!;
    for (let px = 0; px < 8; px++) {
      const x = sxl + px;
      if (x < 0 || x >= width || owner[x]! !== -1) continue;
      const bit = hflip ? px : 7 - px;
      const c =
        ((w0 >> bit) & 1) |
        (((w0 >> (bit + 8)) & 1) << 1) |
        (((w1 >> bit) & 1) << 2) |
        (((w1 >> (bit + 8)) & 1) << 3);
      if (!c) continue;
      owner[x] = i;
      ix[x] = pal + c;
      pr[x] = prio;
    }
  }
}

// Per-frame sprite flags of a renderer: whether any line was over, and each line's bits.
type SnesSpriteFlags = { rangeOver: boolean; timeOver: boolean; lines: Uint8Array };
const newSnesSpriteFlags = (): SnesSpriteFlags => ({
  rangeOver: false,
  timeOver: false,
  lines: new Uint8Array(0),
});
// Clears `f` for a frame of `height` lines.
function resetSnesSpriteFlags(f: SnesSpriteFlags, height: number): void {
  if (f.lines.length !== height) f.lines = new Uint8Array(height);
  else f.lines.fill(0);
  f.rangeOver = f.timeOver = false;
}
function setSnesSpriteFlags(f: SnesSpriteFlags, y: number, bits: number): void {
  f.lines[y] = bits;
  if (bits & SNES_SPRITE_RANGE_OVER) f.rangeOver = true;
  if (bits & SNES_SPRITE_TIME_OVER) f.timeOver = true;
}

export {
  SnesSpriteLimit,
  snesLineLimits,
  SnesSpriteDropOrder,
  SNES_SPRITE_RANGE_OVER,
  SNES_SPRITE_TIME_OVER,
  SnesSpriteLine,
  newSnesSpriteLine,
  snesSpriteLine,
  SnesSpriteFlags,
  newSnesSpriteFlags,
  resetSnesSpriteFlags,
  setSnesSpriteFlags,
};
