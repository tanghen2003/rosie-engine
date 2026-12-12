// The score line and the title / result banners, written into the overlay (nametable 2)
// and placed on screen with scroll splits: the score line stays put while the garden
// scrolls under it, as on the hardware.
import { ScrollSplit, TileLayer, VirtualPpu } from '@rosie-engine/nes';
import { textTiles } from '../content/art.js';
import { SCREEN } from '../content/tuning.js';
import { Phase, State } from '../sim/state.js';
import { isDawn } from '../sim/night.js';
import { COLUMNS, OVERLAY_Y } from './console.js';

const BANNER_Y = OVERLAY_Y + 10; // overlay rows 40-44

const center = (text: string) => {
  const pad = Math.max(0, Math.floor((COLUMNS - text.length) / 2));
  return (' '.repeat(pad) + text).padEnd(COLUMNS).slice(0, COLUMNS);
};
const digits = (n: number, w: number) => String(Math.min(n, 10 ** w - 1)).padStart(w, '0');

function hudText(s: State): string {
  const seconds = Math.ceil(s.timer / 60);
  const time = s.phase === Phase.Play ? digits(seconds, 2) : '--';
  const label = isDawn(s) && (s.frame >> 4) & 1 ? 'DAWN' : 'TIME';
  // 29 characters, so column 0 (hidden by the left-edge mask) stays blank.
  return center(`CAUGHT ${digits(s.caught, 3)}  ${label} ${time}  BEST ${digits(s.best, 3)}`);
}

// The banner lines for the current phase, or null during play. The prompt blinks.
function bannerText(s: State): string[] | null {
  const blink = (s.frame >> 5) & 1;
  if (s.phase === Phase.Title)
    return ['', 'FIREFLY NIGHT', '', blink ? '' : 'PRESS JUMP TO START', ''];
  if (s.phase === Phase.Result)
    return [
      '',
      `${s.caught} FIREFLIES CAUGHT`,
      '',
      s.timer || blink ? '' : 'JUMP FOR ANOTHER NIGHT',
      '',
    ];
  return null;
}

// Plane y for a scanline: split.y + line. The garden's plane rows match screen rows.
function splitsFor(camX: number, banner: boolean): ScrollSplit[] {
  const garden = { x: camX, y: 0 };
  const splits: ScrollSplit[] = [{ line: SCREEN.hudLines, ...garden }];
  if (banner)
    splits.push(
      { line: SCREEN.bannerTop, x: 0, y: BANNER_Y * 8 - SCREEN.bannerTop },
      { line: SCREEN.bannerBottom, ...garden },
    );
  return splits;
}

function drawField(ppu: VirtualPpu, s: State) {
  const bg = new TileLayer(ppu);
  bg.setRow(0, OVERLAY_Y, textTiles(hudText(s)));
  const banner = bannerText(s);
  if (banner) banner.forEach((t, i) => bg.setRow(0, BANNER_Y + i, textTiles(center(t))));
  ppu.setScroll(0, OVERLAY_Y * 8); // scanlines above the first split: the score line
  ppu.setScrollSplits(splitsFor(s.camX, !!banner));
}

export { hudText, bannerText, splitsFor, drawField };
