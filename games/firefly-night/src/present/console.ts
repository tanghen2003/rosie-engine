// One-time console setup: pattern tables, palettes and the mirroring.
//
// Vertical mirroring: two nametables side by side, so the scroll plane is 512x240 (64x30
// tiles) and wraps vertically at 240. With the four-screen setting present.ts switches to
// four nametables (512x480). world.ts streams the garden and the sky into the plane; the
// score line uses plane rows 0-1 (field.ts), which the garden leaves free while the view
// is on it.
import { NesConsole, setPalettes, setTile } from '@rosie-engine/nes';
import { PALETTES, TILES } from '../content/art.js';

const COLUMNS = 32; // one screen

function prepareConsole(c: NesConsole) {
  const p = c.ppu;
  p.mirroring = 'vertical';
  for (const [t, rows] of Object.entries(TILES.background)) setTile(p, 0, Number(t), rows);
  for (const [t, rows] of Object.entries(TILES.sprites)) setTile(p, 1, Number(t), rows);
  setPalettes(p, PALETTES);
  p.control.backgroundTable = 0;
  p.control.spriteTable = 1;
  // The left 8 pixels are blank, as in many scrolling NES games: sprites cannot be placed
  // partly off the left edge, so they appear there whole instead of popping in.
  p.mask.backgroundLeft = p.mask.spritesLeft = false;
}

export { COLUMNS, prepareConsole };
