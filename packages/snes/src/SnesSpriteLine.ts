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

// Sprites on line y into out.index / prio (CGRAM index 128..255 or 0, priority 0..3);
// lower OAM index wins. Returns the sprites and slivers dropped by `limits`. Shared with
// the render2d translation.
type SnesSpriteLine = {
  index: Uint8Array;
  prio: Uint8Array;
  owner: Int16Array;
  list: Int16Array;
};
const newSnesSpriteLine = (): SnesSpriteLine => ({
  index: new Uint8Array(SNES_MAX_WIDTH),
  prio: new Uint8Array(SNES_MAX_WIDTH),
  owner: new Int16Array(SNES_MAX_WIDTH),
  list: new Int16Array(128),
});
function snesSpriteLine(
  ppu: VirtualSnesPpu,
  y: number,
  limits: { sprites: number; slivers: number },
  width: number,
  out: SnesSpriteLine,
): number {
  const ix = out.index,
    pr = out.prio,
    owner = out.owner;
  let dropped = 0;
  ix.fill(0);
  owner.fill(-1);
  const sizes = [ppu.spriteSize(false), ppu.spriteSize(true)];
  const oam = ppu.oam;
  // Sprite Y wraps at 256, or 512 on a tall picture.
  const yWrap = ppu.tall ? 511 : 255;
  let count = 0;
  for (let i = 0; i < 128; i++) {
    const hi = (oam[512 + (i >> 2)]! >> ((i & 3) * 2)) & 3;
    const size = sizes[hi >> 1]!;
    const left = ppu.spriteX(i);
    if (left <= -size || left >= width) continue;
    const row = (y - ppu.spriteY(i)) & yWrap;
    if (row >= size) continue;
    if (count === limits.sprites) {
      dropped++;
      continue;
    }
    out.list[count++] = i;
  }
  const tableBase = ppu.obj.chars,
    second = ppu.obj.chars + (ppu.obj.gap + 1) * 0x1000;
  let slivers = 0;
  for (let k = 0; k < count; k++) {
    const i = out.list[k]!;
    const hi = (oam[512 + (i >> 2)]! >> ((i & 3) * 2)) & 3;
    const size = sizes[hi >> 1]!;
    const left = ppu.spriteX(i);
    const attr = oam[i * 4 + 3]!;
    const name = oam[i * 4 + 2]!;
    const base = attr & 1 ? second : tableBase;
    let r = (y - ppu.spriteY(i)) & yWrap;
    if (attr & 0x80) r = size - 1 - r;
    const pal = 128 + ((attr >> 1) & 7) * 16;
    const prio = (attr >> 4) & 3;
    const hflip = attr & 0x40;
    const col0 = name & 15,
      row0 = name >> 4;
    const tileRow = ((row0 + (r >> 3)) & 15) << 4;
    for (let tx = 0; tx < size; tx += 8) {
      const sxl = left + tx;
      if (sxl <= -8 || sxl >= width) continue;
      if (slivers === limits.slivers) {
        dropped++;
        break;
      }
      slivers++;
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
  return dropped;
}

export { SnesSpriteLimit, snesLineLimits, SnesSpriteLine, newSnesSpriteLine, snesSpriteLine };
