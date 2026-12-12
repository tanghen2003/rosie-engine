// The scrolling part of the hardware panel: how many tile rows are on screen against the
// rows the plane holds (30 with two nametables, 60 with four), the cartridge's VRAM (a host
// command, so it is in the tape), and a switch that hides the top and bottom 8 scanlines
// the way a TV's overscan did (page only: the game and its tape never see it), and the
// "look up" switch that pans the view into the morning sky at any time.
import { State } from '../index.js';
import { panTarget } from '../sim/camera.js';

function rowsText(s: State): string {
  const vram = s.settings.fourScreen ? 60 : 30;
  if (s.camY === 0) return `Tile rows on screen: 28 + 2 for the score line, of ${vram} in VRAM`;
  const shown = s.camY % 8 === 0 ? 30 : 31;
  const edge = panTarget(s) < s.camY ? 'bottom' : 'top';
  const note =
    shown > vram
      ? `\nThe top and bottom rows share one: the ${edge} edge shows the wrong tiles`
      : '';
  return `Tile rows on screen: ${shown}, of ${vram} in VRAM${note}`;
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
      if (r.checked) command(r.value === 'four' ? 'vram-four' : 'vram-two');
    }),
  );
  el.look.addEventListener('change', () => command(el.look.checked ? 'look-up' : 'look-down'));
  let last = '';
  return {
    update(s: State) {
      // Show the setting the state has (a replay may differ from the switch last used).
      el.vram.forEach((r) => (r.checked = (r.value === 'four') === s.settings.fourScreen));
      el.look.checked = s.settings.lookUp;
      const text = rowsText(s);
      if (text !== last) el.rows.textContent = last = text;
    },
  };
}

export { createScrollPanel };
