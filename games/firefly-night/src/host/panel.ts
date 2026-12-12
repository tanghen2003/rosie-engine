// The hardware panel beside the screen: how many sprites each scanline has (more than 8
// and the NES drops the rest), how full OAM is, the estimated CPU work of recent frames
// and the lag frames it caused, and switches for the sprite limit, the flicker order and
// slowdown. Read-only except for the switches, which go into the input as host
// commands, so a replay and Verify see them on the same frame.
import { NesConsole, SPRITE_LINE_LIMIT, spritesPerLine } from '@rosie-engine/nes';
import { Flicker, State } from '../index.js';
import { CPU } from '../content/tuning.js';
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
  cpu: HTMLCanvasElement;
  cpuStats: HTMLElement;
  slowdown: HTMLInputElement;
};

// The last HISTORY frames the page showed (one per animation frame, so on a slow display
// some video frames are skipped): estimated cycles and whether each was a lag frame.
const HISTORY = 120;
const CYCLE_SCALE = 2 * CPU.frameCycles; // the top of the CPU chart
type History = { cycles: Float64Array; lag: Uint8Array; frame: number; n: number };

function record(h: History, s: State) {
  if (s.frame === h.frame) return;
  h.frame = s.frame;
  const i = ++h.n % HISTORY;
  h.cycles[i] = s.phase === 1 ? s.cycles : 0;
  h.lag[i] = s.lag ? 1 : 0;
}

// One bar per video frame, oldest on the left; red bars are lag frames. The yellow line is
// one frame's cycles.
function drawCpu(ctx: CanvasRenderingContext2D, h: History) {
  const { width, height } = ctx.canvas;
  const w = width / HISTORY;
  ctx.fillStyle = '#05070c';
  ctx.fillRect(0, 0, width, height);
  for (let k = 0; k < HISTORY; k++) {
    const i = (h.n + 1 + k) % HISTORY;
    const bar = Math.min(height, Math.round((h.cycles[i]! / CYCLE_SCALE) * height));
    ctx.fillStyle = h.lag[i] ? '#f83800' : '#3cbcfc';
    ctx.fillRect(k * w, height - bar, Math.max(1, w - 0.5), bar);
  }
  ctx.fillStyle = '#f8d878';
  ctx.fillRect(0, height - Math.round((CPU.frameCycles / CYCLE_SCALE) * height), width, 1);
}

function cpuText(s: State, h: History): string {
  let lags = 0;
  for (const l of h.lag) lags += l;
  const fps = Math.round((60 * (HISTORY - lags)) / HISTORY);
  const work = s.phase === 1 ? Math.round(s.cycles).toLocaleString('en') : '-';
  return [
    `This frame's work: ${work} cycles (one frame: ${Math.floor(CPU.frameCycles).toLocaleString('en')})`,
    `Game speed: ${fps} of 60 frames a second`,
    `Lag frames this night: ${s.lagFrames}`,
  ].join('\n');
}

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
  const cpuCtx = el.cpu.getContext('2d')!;
  const history: History = {
    cycles: new Float64Array(HISTORY),
    lag: new Uint8Array(HISTORY),
    frame: -1,
    n: 0,
  };
  el.slowdown.addEventListener('change', () =>
    command(el.slowdown.checked ? 'slowdown-on' : 'slowdown-off'),
  );
  el.limit.addEventListener('change', () => command(el.limit.checked ? 'limit-on' : 'limit-off'));
  el.flicker.forEach((r) =>
    r.addEventListener('change', () => r.checked && command(FLICKER_COMMANDS[r.value]!)),
  );
  let last = 0;
  return {
    // Call after every video frame; the drawing is throttled.
    update(now: number, s: State, c: NesConsole) {
      record(history, s);
      if (now - last < UPDATE_MS) return;
      last = now;
      const counts = spritesPerLine(c.ppu);
      drawChart(ctx, counts);
      el.stats.textContent = statsText(s, counts);
      drawCpu(cpuCtx, history);
      el.cpuStats.textContent = cpuText(s, history);
      el.slowdown.checked = s.settings.slowdown;
      // Show the settings the state has (a replay may differ from the switches last used).
      el.limit.checked = s.settings.spriteLimit;
      el.flicker.forEach((r) => (r.checked = Number(r.value) === s.settings.flicker));
    },
  };
}

export { createPanel };
