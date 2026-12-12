// The hardware panel beside the screen: how many sprites each scanline has (more than 8
// and the NES drops the rest), how full OAM is, and switches for the sprite limit and the
// flicker order. Read-only except for the switches, which go into the input as host
// commands, so a replay and Verify see them on the same frame.
import { NesConsole, SPRITE_LINE_LIMIT, spritesPerLine } from '@rosie-engine/nes';
import { Flicker, State } from '../index.js';
import { buildSprites } from '../present/sprites.js';

const LINES = 240;
const BAR_SCALE = 2; // px per sprite on the bar chart (48 px: up to 24 sprites)
const UPDATE_MS = 66;
const FLICKER_COMMANDS: Record<string, string> = {
  [Flicker.Off]: 'flicker-off',
  [Flicker.Alternate]: 'flicker-alternate',
  [Flicker.Rotate]: 'flicker-rotate',
};

type PanelElements = {
  chart: HTMLCanvasElement;
  stats: HTMLElement;
  limit: HTMLInputElement;
  flicker: NodeListOf<HTMLInputElement>;
};

function drawChart(ctx: CanvasRenderingContext2D, counts: Uint8Array) {
  const { width } = ctx.canvas;
  ctx.fillStyle = '#05070c';
  ctx.fillRect(0, 0, width, LINES);
  for (let y = 0; y < LINES; y++) {
    const n = counts[y]!;
    if (!n) continue;
    ctx.fillStyle = '#58d854';
    ctx.fillRect(0, y, Math.min(n, SPRITE_LINE_LIMIT) * BAR_SCALE, 1);
    if (n > SPRITE_LINE_LIMIT) {
      ctx.fillStyle = '#f83800';
      ctx.fillRect(SPRITE_LINE_LIMIT * BAR_SCALE, y, (n - SPRITE_LINE_LIMIT) * BAR_SCALE, 1);
    }
  }
  ctx.fillStyle = '#f8d878';
  ctx.fillRect(SPRITE_LINE_LIMIT * BAR_SCALE, 0, 1, LINES);
}

function statsText(s: State, counts: Uint8Array): string {
  const b = buildSprites(s);
  let over = 0,
    max = 0;
  for (const n of counts) {
    if (n > SPRITE_LINE_LIMIT) over++;
    max = Math.max(max, n);
  }
  return [
    `Sprites wanted: ${b.wanted}`,
    `In OAM: ${b.entries.length} of 64${b.dropped ? ` (${b.dropped} left out)` : ''}`,
    `Busiest line: ${max} sprites`,
    `Lines over ${SPRITE_LINE_LIMIT}: ${over}`,
  ].join('\n');
}

// `command` queues a host command for the next frame.
function createPanel(el: PanelElements, command: (name: string) => void) {
  const ctx = el.chart.getContext('2d')!;
  el.limit.addEventListener('change', () => command(el.limit.checked ? 'limit-on' : 'limit-off'));
  el.flicker.forEach((r) =>
    r.addEventListener('change', () => r.checked && command(FLICKER_COMMANDS[r.value]!)),
  );
  let last = 0;
  return {
    update(now: number, s: State, c: NesConsole) {
      if (now - last < UPDATE_MS) return;
      last = now;
      const counts = spritesPerLine(c.ppu);
      drawChart(ctx, counts);
      el.stats.textContent = statsText(s, counts);
      // Show the settings the state has (a replay may differ from the switches last used).
      el.limit.checked = s.settings.spriteLimit;
      el.flicker.forEach((r) => (r.checked = Number(r.value) === s.settings.flicker));
    },
  };
}

export { createPanel };
