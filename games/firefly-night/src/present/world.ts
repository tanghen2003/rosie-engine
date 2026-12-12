// Streams the garden columns in view into the scroll plane: the sky with its stars and the
// bushes (rows 2-25, with the bushes' palette). The ground rows never change, so
// console.ts writes them once. Every frame writes all 33 columns that can be on screen.
import { TileLayer, VirtualPpu } from '@rosie-engine/nes';
import { BG } from '../content/art.js';
import { BUSHES, SCREEN } from '../content/tuning.js';
import { SKY_PALETTE } from './console.js';

const TOP_ROW = 2; // rows 0-1 are always under the score line
const BUSH_PALETTE = 1;

// The sky tile at world (column, row): a fixed scatter of stars.
function skyTile(c: number, r: number): number {
  const h = Math.imul(c * 31 + r * 977 + 7, 0x9e3779b1) >>> 27; // 0..31
  if (h === 0) return BG.star;
  if (h < 3) return BG.starDim;
  return BG.sky;
}

// 0 = no bush, 1 = left half, 2 = right half.
function bushPart(c: number): number {
  if (BUSHES.includes(c)) return 1;
  return BUSHES.includes(c - 1) ? 2 : 0;
}

function columnTile(c: number, r: number): number {
  if (r >= SCREEN.bushRow) {
    const part = bushPart(c),
      top = r === SCREEN.bushRow;
    if (part === 1) return top ? BG.bushTopLeft : BG.bushBottomLeft;
    if (part === 2) return top ? BG.bushTopRight : BG.bushBottomRight;
  }
  return skyTile(c, r);
}

function drawWorld(ppu: VirtualPpu, camX: number) {
  const bg = new TileLayer(ppu);
  const first = Math.floor(camX / 8) & ~1; // even, so attribute pairs line up
  for (let c = first; c <= first + 33; c++) {
    for (let r = TOP_ROW; r < SCREEN.groundRow; r++) bg.set(c, r, columnTile(c, r));
    if ((c & 1) === 0)
      bg.fillPalette(c, SCREEN.bushRow, 2, 2, bushPart(c) ? BUSH_PALETTE : SKY_PALETTE);
  }
}

export { columnTile, drawWorld };
