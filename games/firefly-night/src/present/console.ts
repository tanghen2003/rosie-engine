// One-time console setup: pattern tables, palettes, and the parts of the scroll plane
// that never change.
//
// Scroll plane (four-screen mirroring; TileLayer tile coordinates, 64x60):
//   x 0-63, y 0-29    nametables 0 + 1: the garden, 512 px wide. The garden is 768 px
//                     wide, so world.ts streams the columns in view (world column c goes
//                     to plane column c mod 64); the ground rows are the same everywhere.
//   x 0-31, y 30-59   nametable 2: the overlay. Row 30 is the score line, rows 40-44 the
//                     banners; field.ts shows them on screen with scroll splits.
import { NesConsole, TileLayer, setPalettes, setTile } from '@rosie-engine/nes';
import { BG, PALETTES, TILES } from '../content/art.js';
import { SCREEN } from '../content/tuning.js';

const PLANE_COLUMNS = 64;
const COLUMNS = 32; // one screen
const ROWS = 30;
const OVERLAY_Y = 30;
const SKY_PALETTE = 2;

function prepareConsole(c: NesConsole) {
  const p = c.ppu;
  p.mirroring = 'four';
  for (const [t, rows] of Object.entries(TILES.background)) setTile(p, 0, Number(t), rows);
  for (const [t, rows] of Object.entries(TILES.sprites)) setTile(p, 1, Number(t), rows);
  setPalettes(p, PALETTES);
  p.control.backgroundTable = 0;
  p.control.spriteTable = 1;
  // The left 8 pixels are blank, as in many scrolling NES games: sprites cannot be placed
  // partly off the left edge, so they appear there whole instead of popping in.
  p.mask.backgroundLeft = p.mask.spritesLeft = false;
  const bg = new TileLayer(p);
  bg.fillPalette(0, 0, PLANE_COLUMNS, SCREEN.groundRow, SKY_PALETTE);
  bg.fill(0, SCREEN.groundRow, PLANE_COLUMNS, 1, BG.grass);
  bg.fill(0, SCREEN.groundRow + 1, PLANE_COLUMNS, ROWS - SCREEN.groundRow - 1, BG.soil);
  bg.fillPalette(0, SCREEN.groundRow, PLANE_COLUMNS, ROWS - SCREEN.groundRow, 0);
  bg.fill(0, OVERLAY_Y, COLUMNS, ROWS, BG.sky);
  bg.fillPalette(0, OVERLAY_Y, COLUMNS, ROWS, SKY_PALETTE);
}

export { COLUMNS, OVERLAY_Y, SKY_PALETTE, prepareConsole };
