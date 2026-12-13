// The NES sprite overflow flag, computed from OAM as the PPU's sprite evaluation sets it.
//
// The PPU looks for the sprites on each line in OAM order. After it has found 8, it should
// only test the Y byte of each later sprite, but the hardware has a bug: when a sprite is
// not on the line it advances both the sprite index n and the byte index m (m wraps 0..3),
// so the "Y" it tests is often a tile, attribute or X byte. The flag can then stay clear
// when a line has more than 8 sprites, or be set when it has only 8.
//
// - 'hardware' (the default) reproduces that bug; 'ideal' sets the flag on the first line
//   with more than 8 sprites.
// - The test always uses the hardware's 8, whatever `spriteLimit` a renderer draws with, so
//   a game that lifts the limit still learns where a real NES would overflow.
// - The PPU evaluates the sprites of line y while it draws line y - 1, and sets the flag
//   then: the line reported is the line that overflows (51 when line 50's evaluation finds
//   a ninth sprite for line 51). Lines 1..height are evaluated (the hardware also evaluates
//   for the line after the picture, so 240 at the default size). Nothing is evaluated for
//   line y when both background and sprites are off on line y - 1, the line it happens
//   during (with line writes, that line's mask).
// - On a tall picture (a ROSIE extension) a sprite's Y has nine bits (oamYHigh); a byte the
//   bug reads in place of Y gets that sprite's ninth bit too, so unused sprites (moved to
//   511) stay off every line.
// The flag is a result of the frame, like sprite-0 hit, not state: it is not in snapshots.
// Renderers do not compute it (games that never read it do not bundle this module): call
// nesSpriteOverflow(ppu) after a frame is drawn, before the PPU state changes.
import type { VirtualPpu } from './VirtualPpu.js';

type SpriteOverflowModel = 'hardware' | 'ideal';

const HARDWARE_PER_LINE = 8;

// The first picture line on which the overflow flag is set, or null when it stays clear.
function nesSpriteOverflow(
  ppu: VirtualPpu,
  model: SpriteOverflowModel = 'hardware',
): number | null {
  if (model !== 'hardware' && model !== 'ideal') throw new RangeError(`overflow model ${model}`);
  const { oam, oamYHigh } = ppu;
  // The registers line by line; a cursor only when there are line writes.
  const cursor = ppu.lineWrites.length ? ppu.newLineCursor()!.start(ppu) : null,
    mask = (cursor ?? ppu).mask;
  const h = ppu.control.spriteHeight;
  for (let y = 1; y <= ppu.height; y++) {
    cursor?.advance(y - 1);
    if (!mask.showBackground && !mask.showSprites) continue;
    // A sprite whose OAM Y is `v` covers lines v + 1 .. v + h.
    const on = (v: number) => y - 1 - v >= 0 && y - 1 - v < h;
    let n = 0,
      found = 0;
    for (; n < 64 && found < HARDWARE_PER_LINE; n++)
      if (on(oam[n * 4]! | (oamYHigh[n]! << 8))) found++;
    if (model === 'ideal') {
      for (; n < 64; n++) if (on(oam[n * 4]! | (oamYHigh[n]! << 8))) return y;
      continue;
    }
    for (let m = 0; n < 64; n++, m = (m + 1) & 3) {
      if (on(oam[n * 4 + m]! | (oamYHigh[n]! << 8))) return y;
    }
  }
  return null;
}

export { SpriteOverflowModel, nesSpriteOverflow };
