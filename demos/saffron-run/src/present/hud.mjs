// @ts-check
// The text and bars: a scroll plane in front of everything, whose map is written again every
// frame with letters two cells high.
import { planeChar } from '@rosie-engine/quad';
import { Framebuffer15, VectorFont } from '@rosie-engine/poly';
import { GATES } from '../sim/course.mjs';
import { ALL_GATES } from '../sim/step.mjs';
import { RUN, WIND } from '../content/tuning.mjs';

/** @typedef {import('../sim/state.mjs').State} State */

const LETTERS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:./'-";
const COLS = 64,
  ROWS = 32,
  BAR = LETTERS.length * 2; // the bars' first cell: 0 to 8 pixels full, in two colors

// Letters 8 x 16 with a shadow, and the bars' cells.
function drawCells() {
  const font = new VectorFont(10),
    fb = new Framebuffer15(8, 16);
  const letters = [...LETTERS].flatMap((c) => {
    fb.clear(0);
    if (c !== ' ')
      font.draw(fb, c, Math.max(0, (7 - font.textWidth(c)) >> 1), 3, { color: 1, shadow: 2 });
    return Array.from(fb.pixels);
  });
  const bars = [3, 6].flatMap((color) =>
    Array.from({ length: 9 }, (_, full) =>
      Array.from({ length: 64 }, (_, i) => {
        const x = i & 7,
          y = i >> 3;
        if (y === 0 || y === 7) return 2;
        return x < full ? (y > 4 ? color + 1 : color) : 5;
      }),
    ).flat(),
  );
  return Uint8Array.from([...letters, ...bars]);
}
const CELLS = { colors: /** @type {const} */ (16), pixels: drawCells() };

const INKED = { palette: 3 };

const clock = (/** @type {number} */ frames) => {
  const tenths = Math.trunc((frames * 10) / 60),
    sec = Math.trunc(tenths / 10);
  return `${Math.trunc(sec / 60)}:${String(sec % 60).padStart(2, '0')}.${tenths % 10}`;
};

class Hud {
  // Written by write(), so it belongs to one output.
  map = {
    width: COLS,
    height: ROWS,
    size: /** @type {const} */ (8),
    chars: new Uint32Array(COLS * ROWS),
  };
  cells = CELLS;

  /** @param {string} str @param {number | 'center'} col @param {number} row */
  text(str, col, row) {
    const at = col === 'center' ? (40 - str.length) >> 1 : col;
    [...str].forEach((c, i) => {
      const n = LETTERS.indexOf(c) * 2;
      this.map.chars[row * COLS + at + i] = planeChar(n, INKED);
      this.map.chars[(row + 1) * COLS + at + i] = planeChar(n + 1, INKED);
    });
  }

  /** @param {number} col @param {number} row @param {number} cells @param {number} part @param {number} all @param {0 | 1} color */
  bar(col, row, cells, part, all, color) {
    const full = Math.min(cells * 8, Math.ceil((part * cells * 8) / all));
    for (let i = 0; i < cells; i++)
      this.map.chars[row * COLS + col + i] = planeChar(
        BAR + color * 9 + Math.max(0, Math.min(8, full - i * 8)),
        INKED,
      );
  }

  /** @param {State} s */
  write(s) {
    this.map.chars.fill(0);
    if (s.phase === 'title') return this.title(s);
    const gate = s.gate % GATES.length;
    const lap = Math.min(RUN.laps, 1 + Math.trunc(s.gate / GATES.length));
    this.text(`LAP ${lap}/${RUN.laps}`, 1, 1);
    const count = s.gate === ALL_GATES ? GATES.length : gate;
    this.text(`GATE ${String(count).padStart(2)}/${GATES.length}`, 29, 1);
    this.text(clock(s.runFrames), 1, 24);
    // With little time left it blinks.
    if (s.time > 300 || s.frame & 16 || s.phase !== 'run') {
      this.text(`TIME ${String(Math.ceil(s.time / 60)).padStart(2)}`, 'center', 1);
      this.bar(16, 3, 8, s.time, 900, 0);
    }
    this.text('WIND', 24, 24);
    this.bar(29, 25, 10, s.skiff.wind, WIND.full, 1);
    this.messages(s);
  }

  /** @param {State} s */
  title(s) {
    this.text('TWO LAPS OF THE CARAVAN TRAIL', 'center', 17);
    this.text('BEFORE THE SUN IS DOWN', 'center', 19);
    if (s.frame & 32) this.text('PRESS ENTER', 'center', 23);
  }

  /** @param {State} s */
  messages(s) {
    if (s.phase === 'ready')
      this.text(s.timer > 45 ? `${Math.ceil((s.timer - 45) / 35)}` : 'READY', 'center', 7);
    else if (s.phase === 'run' && s.runFrames < 50) this.text('GO', 'center', 7);
    else if (s.phase === 'run' && s.gate === GATES.length && s.frame & 8)
      this.text('LAST LAP', 'center', 7);
    else if (s.phase === 'done') {
      this.text('HOME BEFORE DARK', 'center', 8);
      this.text(`TIME ${clock(s.runFrames)}   BEST ${clock(s.best)}`, 'center', 11);
      this.text(`BUMPS ${s.skiff.bumps}`, 'center', 13);
      this.text('ENTER: AGAIN', 'center', 17);
    } else if (s.phase === 'lost') {
      this.text('THE SUN IS DOWN', 'center', 8);
      this.text(`${s.gate} OF ${ALL_GATES} GATES`, 'center', 11);
      this.text('ENTER: AGAIN', 'center', 17);
    }
  }
}

export { Hud, clock };
