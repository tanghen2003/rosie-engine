// The scrolling part of the hardware panel: how many tile rows are on screen against the
// rows and columns the plane holds (64x30, 32x60 or 64x60 tiles), the cartridge's VRAM (a host
// command, so it is in the tape), and a switch that hides the top and bottom 8 scanlines
// the way a TV's overscan did (page only: the game and its tape never see it), and the
// "look up" switch that pans the view into the morning sky at any time.
import { State, Vram } from '../index.js';
import { panTarget } from '../sim/camera.js';
import { planeColumns, planeRows } from '../present/world.js';

const VRAM_COMMANDS = { two: 'vram-two', horizontal: 'vram-horizontal', four: 'vram-four' };
const VRAM_VALUES = {
  [Vram.Vertical]: 'two',
  [Vram.Horizontal]: 'horizontal',
  [Vram.Four]: 'four',
};

// Tile rows and columns on screen against those in VRAM, and which edge shows the wrong
// tiles when the screen needs one more than VRAM holds.
function rowsText(s: State): string {
  const rows = planeRows(s),
    columns = planeColumns(s);
  const shownRows = s.camY === 0 ? '28 + 2 for the score line' : s.camY % 8 ? '31' : '30';
  const shownColumns = s.camX % 8 ? 33 : 32;
  const lines = [
    `Tile rows on screen: ${shownRows}, of ${rows} in VRAM`,
    `Tile columns on screen: ${shownColumns}, of ${columns} in VRAM`,
  ];
  if (shownRows === '31' && rows === 30) {
    const edge = panTarget(s) < s.camY ? 'bottom' : 'top';
    lines.push(`The top and bottom rows share one: the ${edge} edge shows the wrong tiles`);
  }
  if (shownColumns > columns)
    lines.push(
      'The left and right columns share one: the right edge shows the wrong tiles (the left 8 px are masked)',
    );
  return lines.join('\n');
}

type ScrollElements = {
  rows: HTMLElement;
  overscan: HTMLInputElement;
  screen: HTMLElement;
  vram: NodeListOf<HTMLInputElement>;
  look: HTMLInputElement;
};

// `command` queues a host command for the next frame (the VRAM switch is part of the game).
function createScrollPanel(el: ScrollElements, command: (name: string) => void) {
  const sync = () => el.screen.classList.toggle('overscan', el.overscan.checked);
  el.overscan.addEventListener('change', sync);
  sync();
  el.vram.forEach((r) =>
    r.addEventListener('change', () => {
      const name = VRAM_COMMANDS[r.value as keyof typeof VRAM_COMMANDS];
      if (r.checked && name) command(name);
    }),
  );
  el.look.addEventListener('change', () => command(el.look.checked ? 'look-up' : 'look-down'));
  let last = '';
  return {
    update(s: State) {
      // Show the setting the state has (a replay may differ from the switch last used).
      el.vram.forEach((r) => (r.checked = r.value === VRAM_VALUES[s.settings.vram]));
      el.look.checked = s.settings.lookUp;
      const text = rowsText(s);
      if (text !== last) el.rows.textContent = last = text;
    },
  };
}

export { createScrollPanel };
