// The score line.
//
// The score line is plane rows 0-1, shown on scanlines 0-15 with the garden below it on a
// scroll split, so it stays put while the garden scrolls. Its text is on row 1: row 0 is
// the first 8 scanlines, which many TVs cut off (overscan). While the view pans into the
// morning sky the garden needs every plane row, so the score line is not shown.
import { TileLayer, VirtualPpu } from '@rosie-engine/nes';
import { textTiles } from '../content/art.js';
import { SCREEN } from '../content/tuning.js';
import { Phase, State } from '../sim/state.js';
import { isDawn } from '../sim/night.js';
import { COLUMNS } from './console.js';
import { SKY_PALETTE, planeRows, wrapRow } from './world.js';

const HUD_ROW = 1;

const center = (text: string) => {
  const pad = Math.max(0, Math.floor((COLUMNS - text.length) / 2));
  return (' '.repeat(pad) + text).padEnd(COLUMNS).slice(0, COLUMNS);
};
const digits = (n: number, w: number) => String(Math.min(n, 10 ** w - 1)).padStart(w, '0');

function hudText(s: State): string {
  const seconds = Math.ceil(s.timer / 60);
  const time = s.phase === Phase.Play ? digits(seconds, 2) : '--';
  const label = isDawn(s) && (s.tick >> 4) & 1 ? 'DAWN' : 'TIME';
  // 29 characters, so column 0 (hidden by the left-edge mask) stays blank.
  return center(`CAUGHT ${digits(s.caught, 3)}  ${label} ${time}  BEST ${digits(s.best, 3)}`);
}

function drawField(ppu: VirtualPpu, s: State) {
  const bg = new TileLayer(ppu);
  if (s.camY !== 0) {
    ppu.setScroll(s.camX, wrapRow(s.camY, planeRows(s) * 8));
    ppu.setScrollSplits([]);
    return;
  }
  bg.fill(0, 0, COLUMNS, 1, textTiles(' ')[0]!);
  bg.setRow(0, HUD_ROW, textTiles(hudText(s)));
  bg.fillPalette(0, 0, COLUMNS, 2, SKY_PALETTE);
  ppu.setScroll(0, 0); // scanlines 0-15: the score line
  ppu.setScrollSplits([{ line: SCREEN.hudLines, x: s.camX, y: 0 }]);
}

export { hudText, drawField };
