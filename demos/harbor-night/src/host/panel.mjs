// @ts-check
// The hardware panel beside the screen: what each frame drew against the era's limits
// (primitives, weighted fill, the strict check's report), a view of video memory, and
// switches for how the picture is drawn (quad split, near plane, divide, fog, dither). The
// switches change only the screen's `view`, never the game: replays and Verify are the
// same with any setting.
import { POLY_LIMITS_STRICT } from '@rosie-engine/poly';
import { vramReport, vramView } from '../present/vram.mjs';

const UPDATE_MS = 120;
const PRIMITIVES = POLY_LIMITS_STRICT.primitives?.limit ?? 0,
  FILL = POLY_LIMITS_STRICT.fill?.limit ?? 0;
const n = (/** @type {number} */ x) => x.toLocaleString('en');

/** @param {string} id */
const el = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/**
 * Wires the panel's switches to the screen's view and returns a function that redraws
 * the panel (call it every animation frame; it updates a few times a second).
 * @param {() => import('../present/screen.mjs').Screen} screenOf the screen on show
 */
function hardwarePanel(screenOf) {
  const panel = /** @type {HTMLDetailsElement} */ (el('hardware')),
    stats = el('hw-stats'),
    found = el('hw-found'),
    canvas = /** @type {HTMLCanvasElement} */ (el('hw-vram')),
    ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')),
    image = ctx.createImageData(1024, 512);
  const r = vramReport();
  el('hw-vram-use').textContent =
    `Pictures ${n(r.pictures)} B · textures ${n(r.textures)} B · color tables ${n(r.cluts)} B · free ${n(r.free)} B`;
  // Every input with data-view="key" sets that key of the view: checkboxes a boolean,
  // radio buttons their value.
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (
    panel.querySelectorAll('input[data-view]')
  ))
    input.addEventListener('change', () => {
      const view = /** @type {Record<string, unknown>} */ (screenOf().view),
        key = /** @type {string} */ (input.dataset.view);
      if (input.type === 'checkbox') view[key] = input.checked;
      else if (input.checked) view[key] = input.value;
    });
  let last = 0;
  return (/** @type {number} */ now) => {
    if (!panel.open || now - last < UPDATE_MS) return;
    last = now;
    const screen = screenOf(),
      rep = screen.report;
    stats.textContent = rep
      ? `Primitives: ${n(rep.primitives)} of ${n(PRIMITIVES)}\nWeighted fill: ${n(rep.fill)} of ${n(FILL)} pixels`
      : 'Turn the hardware check on to count each frame.';
    found.textContent = rep
      ? rep.found.length
        ? rep.found.map((v) => `${v.rule}: ${v.message}`).join('\n')
        : 'Within every strict limit.'
      : '';
    image.data.set(vramView(screen.fb));
    ctx.putImageData(image, 0, 0);
  };
}

export { hardwarePanel };
