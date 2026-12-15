// @ts-check
// The comparison page: every source shown by ConsoleCanvas (2D) and by GpuPicture, checked
// pixel by pixel, then timed. measure.mjs drives the same functions through
// window.gpuPresent.
import { PolyScreen } from '@rosie-engine/poly';
import { ConsoleCanvas } from '@rosie-engine/web';
import { GpuPicture } from './GpuPicture.mjs';
import { sources } from './sources.mjs';

/** @typedef {import('./sources.mjs').Source} Source */

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const nextFrame = () => new Promise((done) => requestAnimationFrame(done));

function newCanvas(
  /** @type {HTMLElement} */ parent,
  /** @type {string} */ label,
  /** @type {number} */ width,
  /** @type {number} */ height,
) {
  const figure = document.createElement('figure'),
    canvas = document.createElement('canvas'),
    caption = document.createElement('figcaption');
  [canvas.width, canvas.height] = [width, height];
  caption.textContent = label;
  figure.append(canvas, caption);
  parent.append(figure);
  return canvas;
}

function newGpu(/** @type {HTMLCanvasElement} */ canvas) {
  const gpu = GpuPicture.create(canvas);
  if (!gpu) throw new Error('this browser has no WebGL2');
  return gpu;
}

// A source with its two canvases. `frame` holds the RGBA picture, so that converting and
// showing can be timed apart.
function pair(/** @type {Source} */ source) {
  const { name, width, height } = source,
    ctx = newCanvas($('pictures'), `${name}: 2D canvas`, width, height).getContext('2d');
  const held = { width, height, frame: source.rgba(), render: () => held.frame };
  const flat = new ConsoleCanvas(/** @type {CanvasRenderingContext2D} */ (ctx)),
    gpu = newGpu(newCanvas($('pictures'), `${name}: GPU`, width, height));
  return { source, held, flat, gpu };
}

const differing = (/** @type {Uint8ClampedArray} */ a, /** @type {Uint8ClampedArray} */ b) => {
  let n = a.length === b.length ? 0 : 1;
  for (let i = 0; i < a.length; i += 4)
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3])
      n++;
  return n;
};

// All 65,536 words in one picture: every color, with bit 15 clear and set.
function checkColors() {
  const screen = new PolyScreen(256, 256),
    { pixels } = screen.fb,
    gpu = newGpu(document.createElement('canvas'));
  for (let i = 0; i < pixels.length; i++) pixels[i] = i;
  gpu.draw({ kind: 'bgr555', width: 256, height: 256, pixels });
  return { name: 'all 15-bit colors', frames: 1, pixels: differing(screen.render(), gpu.read()) };
}

const pairs = sources().map(pair);

// Pixels that differ from the software picture over `frames` frames of every source.
function check(/** @type {number} */ frames) {
  const results = [checkColors()];
  for (const { source, gpu } of pairs) {
    let pixels = 0;
    for (let f = 0; f < frames; f++) {
      source.present();
      const want = source.rgba();
      gpu.draw(source.gpu());
      pixels += differing(want, gpu.read());
    }
    results.push({ name: source.name, frames, pixels });
  }
  return results;
}

const stats = (/** @type {number[]} */ ms) => {
  const s = ms.slice().sort((a, b) => a - b);
  return {
    mean: s.reduce((a, b) => a + b, 0) / s.length,
    median: s[s.length >> 1] ?? 0,
    p99: s[Math.floor(s.length * 0.99)] ?? 0,
  };
};

// Main-thread time per animation frame, from the drawn picture to the last canvas call:
// `convert` gets the pixels ready (render()), `show` uploads and draws them. The two ways
// take turns, so a slow spell hits both. GPU work after the calls is not in it.
async function time(/** @type {number} */ frames) {
  const results = [];
  for (const { source, held, flat, gpu } of pairs) {
    /** @type {Record<'2d' | 'gpu', { convert: number[], show: number[], total: number[] }>} */
    const ms = {
      '2d': { convert: [], show: [], total: [] },
      gpu: { convert: [], show: [], total: [] },
    };
    for (let f = -20; f < frames * 2; f++) {
      await nextFrame();
      source.present();
      const way = f & 1 ? 'gpu' : '2d',
        t0 = performance.now();
      /** @type {number} */
      let t1;
      if (way === 'gpu') {
        const picture = source.gpu();
        t1 = performance.now();
        gpu.draw(picture);
      } else {
        held.frame = source.rgba();
        t1 = performance.now();
        flat.draw(held);
      }
      const t2 = performance.now();
      if (f < 0) continue; // warming up
      ms[way].convert.push(t1 - t0);
      ms[way].show.push(t2 - t1);
      ms[way].total.push(t2 - t0);
    }
    for (const way of /** @type {const} */ (['2d', 'gpu']))
      results.push({
        name: source.name,
        way,
        convert: stats(ms[way].convert),
        show: stats(ms[way].show),
        total: stats(ms[way].total),
      });
  }
  return results;
}

// The GPU's name, to tell real hardware from a software stand-in.
function renderer() {
  const gl = /** @type {NonNullable<typeof pairs[0]>} */ (pairs[0]).gpu.gl,
    info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

function table(/** @type {string[]} */ head, /** @type {(string | number)[][]} */ rows) {
  const t = document.createElement('table');
  for (const [i, cells] of [head, ...rows].entries()) {
    const tr = t.insertRow();
    for (const c of cells) {
      const cell = document.createElement(i ? 'td' : 'th');
      cell.textContent = typeof c === 'number' ? c.toFixed(3) : c;
      tr.append(cell);
    }
  }
  return t;
}

async function showResults() {
  const checks = check(60);
  $('check').replaceChildren(
    table(
      ['Picture', 'Frames', 'Pixels that differ'],
      checks.map((c) => [c.name, String(c.frames), String(c.pixels)]),
    ),
  );
  $('gpu').textContent = renderer();
  const times = await time(120);
  $('time').replaceChildren(
    table(
      ['Picture', 'Shown by', 'Convert', 'Show', 'Total', 'Total p99'],
      times.map((t) => [
        t.name,
        t.way === '2d' ? '2D canvas' : 'GPU',
        t.convert.mean,
        t.show.mean,
        t.total.mean,
        t.total.p99,
      ]),
    ),
  );
}

Object.assign(window, { gpuPresent: { check, time, renderer } });
if (!location.search.includes('manual'))
  showResults().catch((e) => ($('time').textContent = String(e)));
