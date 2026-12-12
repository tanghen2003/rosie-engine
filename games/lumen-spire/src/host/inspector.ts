// "Inside the engine": live views of what the engine is doing while the game runs.
// Read-only: the inspector never changes game state, so Verify and replays are unaffected.
// Only the open tab is drawn, at most every UPDATE_MS, so it costs nothing when closed.
import { FrameInput, GameHarness } from '@rosie-engine/core';
import {
  NES_AUDIO_CHANNELS,
  NES_BUTTON,
  NesConsole,
  PLANE_HEIGHT,
  PLANE_WIDTH,
  SPRITE_LINE_LIMIT,
  drawNametables,
  drawPatternTable,
  paletteColors,
  scrollSegments,
  spriteBoxes,
  spritesPerLine,
} from '@rosie-engine/nes';
import { GameEvent, State } from '../index.js';

type Harness = GameHarness<State, GameEvent, NesConsole, FrameInput>;
type Sources = { harness: () => Harness; output: () => NesConsole };

const UPDATE_MS = 66;
const KIND_NAMES: Record<number, string> = { 1: 'Ember', 2: 'Wisp', 3: 'Spark' };
const INPUT_ROWS = [
  ['Left', NES_BUTTON.Left],
  ['Right', NES_BUTTON.Right],
  ['Jump', NES_BUTTON.A],
  ['Start', NES_BUTTON.Start],
] as const;
const SEGMENT_COLORS = ['#fce0a8', '#a4e4fc', '#f87858', '#b8f818'];
const HISTORY = 120;
const PERF_SAMPLES = 240;

const $ = <T extends HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;
const rgb = (c: readonly number[]) => `rgb(${c[0]},${c[1]},${c[2]})`;

function blit(canvas: HTMLCanvasElement, data: Uint8ClampedArray, w: number, h: number) {
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
}

// Which tab is open, and when the open tab was last drawn (0 forces a redraw).
type View = { open: string; last: number };

// Makes the tab buttons switch panels, by click or with the left and right arrow keys.
function wireTabs(root: HTMLElement, view: View) {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  const select = (id: string) => {
    view.open = id;
    for (const t of tabs) {
      const on = t.dataset.tab === id;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      $(root, `#panel-${t.dataset.tab}`).hidden = !on;
    }
    view.last = 0;
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t.dataset.tab!));
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      const next = tabs[(i + d + tabs.length) % tabs.length]!;
      next.focus();
      select(next.dataset.tab!);
    });
  });
}

// Draws the whole background plane with the window each scroll segment shows, and lists
// the segments.
function drawPlane(
  root: HTMLElement,
  plane: HTMLCanvasElement,
  planeImage: Uint8ClampedArray,
  c: NesConsole,
) {
  blit(plane, drawNametables(c.ppu, c.systemPalette, planeImage), PLANE_WIDTH, PLANE_HEIGHT);
  const g = plane.getContext('2d')!;
  g.lineWidth = 3;
  scrollSegments(c.ppu).forEach((s, i) => {
    g.strokeStyle = SEGMENT_COLORS[i % SEGMENT_COLORS.length]!;
    const h = s.end - s.line;
    // The window wraps around the plane, so draw it in up to four pieces.
    for (const dx of [0, -PLANE_WIDTH])
      for (const dy of [0, -PLANE_HEIGHT]) g.strokeRect(s.x + dx + 1.5, s.y + dy + 1.5, 253, h - 3);
  });
  $(root, '#segments').innerHTML = scrollSegments(c.ppu)
    .map(
      (s, i) =>
        `<li><i style="background:${SEGMENT_COLORS[i % SEGMENT_COLORS.length]}"></i>Lines ${s.line}–${s.end - 1} show the plane from (${s.x}, ${s.y})</li>`,
    )
    .join('');
}

// Draws a bar per picture line for its sprite count, with the hardware limit marked.
function drawSpriteLines(root: HTMLElement, lines: HTMLCanvasElement, c: NesConsole) {
  const counts = spritesPerLine(c.ppu);
  const lg = lines.getContext('2d')!;
  lg.clearRect(0, 0, lines.width, lines.height);
  for (let y = 0; y < counts.length; y++) {
    lg.fillStyle = counts[y]! > SPRITE_LINE_LIMIT ? '#f83800' : '#a4e4fc';
    lg.fillRect(0, y, counts[y]! * 6, 1);
  }
  lg.fillStyle = '#fce0a8';
  lg.fillRect(SPRITE_LINE_LIMIT * 6, 0, 1, lines.height);
  const busiest = Math.max(...counts);
  $(root, '#lines-note').textContent =
    `Busiest line: ${busiest} sprite${busiest === 1 ? '' : 's'}${busiest > SPRITE_LINE_LIMIT ? ` (hardware shows ${SPRITE_LINE_LIMIT})` : ''}.`;
}

// The video tab: display switches, the sprite box overlay on the game picture, and the
// plane, pattern tables, palette and sprites per line.
function createVideoPanel(root: HTMLElement, overlay: HTMLCanvasElement, view: View) {
  const opt = (id: string) => $<HTMLInputElement>(root, `#${id}`);
  const showBg = opt('opt-bg'),
    showSpr = opt('opt-spr'),
    limit = opt('opt-limit'),
    boxes = opt('opt-boxes');
  let chrPalette = 0;
  root.querySelectorAll<HTMLButtonElement>('[data-pal]').forEach((b) =>
    b.addEventListener('click', () => {
      chrPalette = Number(b.dataset.pal);
      root
        .querySelectorAll('[data-pal]')
        .forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      view.last = 0;
    }),
  );
  const swatches = [...root.querySelectorAll<HTMLElement>('.swatch')];
  const plane = $<HTMLCanvasElement>(root, '#plane');
  const planeImage = new Uint8ClampedArray(PLANE_WIDTH * PLANE_HEIGHT * 4);
  const chr = [$<HTMLCanvasElement>(root, '#chr0'), $<HTMLCanvasElement>(root, '#chr1')];
  const lines = $<HTMLCanvasElement>(root, '#lines');

  return {
    // Display switches apply to whichever console is shown (live or replay). They change
    // only how frames are drawn, never the game state.
    applySwitches(c: NesConsole) {
      c.ppu.mask.showBackground = showBg.checked;
      c.ppu.mask.showSprites = showSpr.checked;
      c.spriteLimit = limit.checked;
    },
    drawOverlay(c: NesConsole) {
      const g = overlay.getContext('2d')!;
      g.clearRect(0, 0, overlay.width, overlay.height);
      if (!boxes.checked) return;
      const counts = spritesPerLine(c.ppu);
      g.lineWidth = 1;
      for (const s of spriteBoxes(c.ppu)) {
        g.strokeStyle = '#a4e4fc';
        g.strokeRect(s.x + 0.5, s.y + 0.5, s.width - 1, s.height - 1);
      }
      g.fillStyle = '#f8385866';
      for (let y = 0; y < counts.length; y++)
        if (counts[y]! > SPRITE_LINE_LIMIT) g.fillRect(0, y, 256, 1);
    },
    drawVideo(c: NesConsole) {
      drawPlane(root, plane, planeImage, c);
      for (const t of [0, 1] as const)
        blit(chr[t]!, drawPatternTable(c.ppu, t, chrPalette, c.systemPalette), 128, 128);
      paletteColors(c.ppu, c.systemPalette).forEach(
        (col, i) => (swatches[i]!.style.background = rgb(col)),
      );
      drawSpriteLines(root, lines, c);
    },
  };
}

// The input tab: a timeline of the buttons held over the last frames, and sub-frame taps.
function createInputPanel(root: HTMLElement) {
  const timeline = $<HTMLCanvasElement>(root, '#timeline');
  return function drawInput(h: Harness) {
    const g = timeline.getContext('2d')!;
    const rowH = timeline.height / INPUT_ROWS.length,
      colW = timeline.width / HISTORY;
    g.clearRect(0, 0, timeline.width, timeline.height);
    const first = Math.max(0, h.frame - HISTORY);
    let taps = 0;
    for (let f = first; f < h.frame; f++) {
      const input = h.inputAt(f);
      if (!input) continue; // a replay has no tape before its run started
      const x = (f - first) * colW;
      INPUT_ROWS.forEach(([, bit], r) => {
        const y = r * rowH;
        if (input.held & bit) {
          g.fillStyle = '#a4e4fc';
          g.fillRect(x, y + 4, Math.ceil(colW), rowH - 8);
        }
        const edges = (input.edges ?? []).filter((e) => e.button === bit);
        if (edges.some((e) => e.down) && edges.some((e) => !e.down) && !(input.held & bit)) {
          taps++;
          g.fillStyle = '#fce0a8'; // pressed and released inside one frame
          g.fillRect(x - 1, y + 2, colW + 2, rowH - 4);
        } else if (edges.length) {
          g.fillStyle = '#ffffff';
          g.fillRect(x, y + 2, 2, rowH - 4);
        }
      });
    }
    const now = h.inputAt(h.frame - 1) ?? { held: 0 };
    $(root, '#input-now').textContent = JSON.stringify(now);
    $(root, '#input-note').textContent =
      `Last ${Math.min(HISTORY, h.frame)} frames; ${taps} tap${taps === 1 ? '' : 's'} shorter than a frame.`;
  };
}

// The objects tab: a grid of the object table's slots and a list of the live objects.
function createObjectsPanel(root: HTMLElement) {
  const grid = [...root.querySelectorAll<HTMLElement>('.slot')];
  return function drawObjects(h: Harness) {
    const t = h.state.objects;
    const f = t.fields;
    const rows: string[] = [];
    for (let i = 0; i < t.capacity; i++) {
      const on = t.isActive(i);
      const kind = on ? (KIND_NAMES[f.kind[i]!] ?? '?') : '';
      grid[i]!.className = `slot${on ? ` k${f.kind[i]}` : ''}`;
      grid[i]!.title = on ? `${i}: ${kind}` : `${i}: free`;
      if (on)
        rows.push(
          `<tr><td>${i}</td><td>${kind}</td><td>${Math.round(f.x[i]! / 256)}</td><td>${Math.round(f.y[i]! / 256)}</td></tr>`,
        );
    }
    $(root, '#objects-body').innerHTML =
      rows.join('') || '<tr><td colspan="4">No objects</td></tr>';
    $(root, '#objects-note').textContent = `${t.count} of ${t.capacity} slots in use.`;
  };
}

// The sound tab: the music and sound effect playing, and which one owns each channel.
function createSoundPanel(root: HTMLElement) {
  const lamps = [...root.querySelectorAll<HTMLElement>('.lamp')];
  return function drawSound(c: NesConsole) {
    const m = c.apu.music,
      s = c.apu.sfx;
    $(root, '#music').textContent = m
      ? `${m.track} · ${m.playing ? 'playing' : 'paused'} · ${(m.position / 60).toFixed(1)} s`
      : 'none';
    $(root, '#sfx').textContent = s
      ? `${s.id} · priority ${s.priority} · until frame ${s.end}`
      : 'none';
    NES_AUDIO_CHANNELS.forEach((_, i) => {
      const bySfx = !!s && !!(s.mask & (1 << i));
      lamps[i]!.dataset.owner = bySfx ? 'sfx' : m?.playing ? 'music' : 'idle';
    });
  };
}

// The performance tab: a bar per recent animation frame's cost, and its percentiles.
function createPerfPanel(root: HTMLElement, perf: readonly number[]) {
  const spark = $<HTMLCanvasElement>(root, '#perf');
  return function drawPerf() {
    const g = spark.getContext('2d')!;
    const W = spark.width,
      H = spark.height,
      scale = H / 20; // 20 ms full height
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#fce0a8';
    g.fillRect(0, H - 16.7 * scale, W, 1);
    g.fillStyle = '#a4e4fc';
    perf.forEach((ms, i) =>
      g.fillRect(
        (i * W) / PERF_SAMPLES,
        H - Math.min(H, ms * scale),
        Math.ceil(W / PERF_SAMPLES),
        Math.min(H, ms * scale),
      ),
    );
    const sorted = [...perf].sort((a, b) => a - b);
    const q = (p: number) => (sorted[Math.floor(p * (sorted.length - 1))] ?? 0).toFixed(2);
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    $(root, '#perf-note').textContent =
      `Median ${q(0.5)} ms, p95 ${q(0.95)} ms, worst ${q(1)} ms of a 16.7 ms frame` +
      (mem ? ` · JS heap ${(mem.usedJSHeapSize / 1e6).toFixed(1)} MB` : '');
  };
}

function createInspector(root: HTMLElement, overlay: HTMLCanvasElement, src: Sources) {
  const view: View = { open: 'video', last: 0 };
  wireTabs(root, view);
  const video = createVideoPanel(root, overlay, view);
  const drawInput = createInputPanel(root);
  const drawObjects = createObjectsPanel(root);
  const drawSound = createSoundPanel(root);
  const perf: number[] = [];
  const drawPerf = createPerfPanel(root, perf);

  return {
    // Before a frame is drawn.
    prepare() {
      video.applySwitches(src.output());
    },
    // After a frame is drawn; `workMs` is what this animation frame cost.
    update(now: number, workMs: number) {
      perf.push(workMs);
      if (perf.length > PERF_SAMPLES) perf.shift();
      video.drawOverlay(src.output());
      if (now - view.last < UPDATE_MS || document.hidden) return;
      view.last = now;
      if (view.open === 'video') video.drawVideo(src.output());
      else if (view.open === 'input') drawInput(src.harness());
      else if (view.open === 'objects') drawObjects(src.harness());
      else if (view.open === 'sound') drawSound(src.output());
      else drawPerf();
    },
  };
}

export { createInspector };
