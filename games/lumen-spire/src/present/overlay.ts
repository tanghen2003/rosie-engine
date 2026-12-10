// HUD, banners and the darkness band: text in nametable 1, the band in nametable 3, all
// placed on screen with per-scanline scroll splits (plain PPU state, kept in snapshots).
import { ScrollSplit, TileLayer, VirtualPpu } from '@rosie-engine/nes';
import { BG, textTiles } from '../content/art.js';
import { SCREEN } from '../content/tuning.js';
import { COLUMNS } from '../sim/tower.js';
import { Phase, State, score } from '../sim/state.js';
import { OVERLAY_X } from './console.js';

const center = (text: string) => {
  const pad = Math.max(0, Math.floor((COLUMNS - text.length) / 2));
  return (' '.repeat(pad) + text).padEnd(COLUMNS).slice(0, COLUMNS);
};
const digits = (n: number, w: number) => String(Math.min(n, 10 ** w - 1)).padStart(w, '0');

function hudText(s: State): string {
  return ` SCORE ${digits(score(s), 6)}       BEST ${digits(Math.max(s.best, score(s)), 6)} `.slice(
    0,
    COLUMNS,
  );
}

// The two banner lines for the current phase, or null during play. The prompt blinks.
function bannerText(s: State): [string, string] | null {
  const blink = (s.frame >> 5) & 1;
  if (s.phase === Phase.Title) return ['LUMEN SPIRE', blink ? '' : 'PRESS JUMP TO CLIMB'];
  if (s.phase === Phase.Fallen)
    return ['THE LANTERN FELL', s.timer || blink ? '' : 'JUMP TO CLIMB AGAIN'];
  return null;
}

function splitsFor(s: State, camPx: number, banner: boolean): ScrollSplit[] {
  const field = { x: 0, y: camPx - SCREEN.viewTop };
  const splits: ScrollSplit[] = [{ line: SCREEN.viewTop, ...field }];
  if (banner) {
    // Nametable 1 rows 4-8 (plane y 32) on scanlines bannerTop..bannerBottom.
    splits.push(
      { line: SCREEN.bannerTop, x: 256, y: 32 - SCREEN.bannerTop },
      { line: SCREEN.bannerBottom, ...field },
    );
  }
  // The darkness: nametable 3 (plane y 240) from darkLine down.
  if (s.scrolling && s.phase !== Phase.Title)
    splits.push({ line: SCREEN.darkLine, x: 256, y: 240 - SCREEN.darkLine });
  return splits;
}

function drawOverlay(ppu: VirtualPpu, s: State, camPx: number) {
  const bg = new TileLayer(ppu);
  bg.setRow(OVERLAY_X, 0, textTiles(hudText(s)));
  bg.fill(OVERLAY_X, 1, COLUMNS, 1, BG.hudRule);
  const banner = bannerText(s);
  if (banner)
    ['', banner[0], '', banner[1], ''].forEach((t, i) =>
      bg.setRow(OVERLAY_X, 4 + i, textTiles(center(t))),
    );
  ppu.setScroll(256, 0); // scanlines above the first split: the HUD
  ppu.setScrollSplits(splitsFor(s, camPx, !!banner));
}

export { hudText, bannerText, splitsFor, drawOverlay };
