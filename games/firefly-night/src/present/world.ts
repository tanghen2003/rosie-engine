// Streams the garden columns in view into the scroll plane: the sky with its stars, the
// bushes and the jar's light (rows 2-25, with each 16x16 block's palette: bushes, lit sky
// or sky). The ground rows never change, so console.ts writes them once. Every frame
// writes all 33 columns that can be on screen, and the light's palette colours.
import { TileLayer, VirtualPpu, setBackgroundPalette } from '@rosie-engine/nes';
import { BG } from '../content/art.js';
import { BUSHES, SCREEN } from '../content/tuning.js';
import { SKY_PALETTE } from './console.js';
import { GLOW_PALETTE, Glow, glowRing } from './glow.js';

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

// A sky tile in the jar's light: the same stars on the lit colour (dim stars fade out).
function litTile(tile: number, ring: number): number {
  if (tile === BG.star) return ring === 2 ? BG.glowBrightStar : BG.glowDimStar;
  return ring === 2 ? BG.glowBright : BG.glowDim;
}

// One 16x16 block (world tile column c, row r, both even): its four tiles and its palette.
function drawBlock(bg: TileLayer, c: number, r: number, glow: Glow) {
  const bush = r === SCREEN.bushRow && bushPart(c) !== 0;
  const ring = bush ? 0 : glowRing(glow, c >> 1, r >> 1);
  for (let dy = 0; dy < 2; dy++)
    for (let dx = 0; dx < 2; dx++) {
      const tile = columnTile(c + dx, r + dy);
      bg.set(c + dx, r + dy, ring ? litTile(tile, ring) : tile);
    }
  bg.setPalette(c, r, bush ? BUSH_PALETTE : ring ? GLOW_PALETTE : SKY_PALETTE);
}

function drawWorld(ppu: VirtualPpu, camX: number, glow: Glow) {
  const bg = new TileLayer(ppu);
  const first = Math.floor(camX / 8) & ~1; // even, so attribute blocks line up
  for (let c = first; c <= first + 33; c += 2)
    for (let r = TOP_ROW; r < SCREEN.groundRow; r += 2) drawBlock(bg, c, r, glow);
  if (glow) setBackgroundPalette(ppu, GLOW_PALETTE, glow.level.colors);
}

export { columnTile, drawWorld };
