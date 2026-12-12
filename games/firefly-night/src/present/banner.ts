// The title and result banners: text written into the world rows like the rest of the
// background (world.ts draws it with the row it is on), so it scrolls with the garden and
// obeys the same row order at the edges. The title is over the garden, the result in the
// morning sky, where the view comes to rest.
import { BG, textTiles } from '../content/art.js';
import { SUNRISE } from '../content/tuning.js';
import { Phase, State } from '../sim/state.js';

const COLUMNS = 32; // one screen
const TITLE_ROW = 10; // world rows 10-14 on the title screen
const RESULT_ROW = Math.floor((-SUNRISE.height + 80) / 8); // 80 px below the morning view's top

const center = (text: string) => {
  const pad = Math.max(0, Math.floor((COLUMNS - text.length) / 2));
  return (' '.repeat(pad) + text).padEnd(COLUMNS).slice(0, COLUMNS);
};

// The banner lines for the current phase, or null during play. The prompt blinks.
function bannerText(s: State): string[] | null {
  const blink = (s.tick >> 5) & 1;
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

// This frame's banner: its first world row and column, and each line's tiles (-1 where
// there is no letter, so the background shows through).
type Banner = { row: number; column: number; tiles: number[][] } | null;

function bannerOf(s: State): Banner {
  const lines = bannerText(s);
  if (!lines) return null;
  const space = BG.font;
  return {
    row: s.phase === Phase.Title ? TITLE_ROW : RESULT_ROW,
    column: Math.floor(s.camX / 8),
    tiles: lines.map((t) => textTiles(center(t)).map((tile) => (tile === space ? -1 : tile))),
  };
}

// The letter tile at world (column, row), or -1.
function letterAt(b: Banner, c: number, r: number): number {
  if (!b) return -1;
  return b.tiles[r - b.row]?.[c - b.column] ?? -1;
}

export { Banner, bannerOf, bannerText, letterAt };
