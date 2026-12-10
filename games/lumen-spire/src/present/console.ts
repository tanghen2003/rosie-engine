// One-time console setup: pattern tables, palettes, fixed nametables.
//
// Background plane layout (four-screen mirroring; TileLayer tile coordinates, 64x60):
//   x 0-31,  y 0-59   nametables 0 + 2: the tower, a 256x480 strip the playfield scrolls
//   x 32-63, y 0-29   nametable 1: HUD (rows 0-1) and banners (rows 4-8)
//   x 32-63, y 30-59  nametable 3: the darkness band
import { NesConsole, TileLayer, setPalettes, setTile } from '@rosie-engine/nes';
import { BG, PALETTES, TILES } from '../content/art.js';

const TOWER_X = 0;
const OVERLAY_X = 32;
const DARK_Y = 30;

function prepareConsole(c: NesConsole) {
  const p = c.ppu;
  p.mirroring = 'four';
  for (const [t, rows] of Object.entries(TILES.background)) setTile(p, 0, Number(t), rows);
  for (const [t, rows] of Object.entries(TILES.sprites)) setTile(p, 1, Number(t), rows);
  setPalettes(p, PALETTES);
  p.control.backgroundTable = 0;
  p.control.spriteTable = 1;
  p.mask.backgroundLeft = p.mask.spritesLeft = true;
  const bg = new TileLayer(p);
  bg.fillPalette(TOWER_X, 0, 32, 60, 0);
  bg.fillPalette(OVERLAY_X, 0, 32, DARK_Y, 2);
  bg.fill(OVERLAY_X, DARK_Y, 32, 1, BG.mist);
  bg.fill(OVERLAY_X, DARK_Y + 1, 32, 29, BG.dark);
  bg.fillPalette(OVERLAY_X, DARK_Y, 32, 30, 3);
  c.spriteLimit = false;
}

export { TOWER_X, OVERLAY_X, DARK_Y, prepareConsole };
