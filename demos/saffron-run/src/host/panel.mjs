// @ts-check
// The hardware panel beside the screen: switches for the layers and how the sail is drawn,
// and what each frame asked of the hardware. The switches change only the screen's `view`,
// never the game: replays and Verify are the same with any setting.
import { SOUND_BYTES, SOUND_SLOTS } from '@rosie-engine/quad/audio';
import { QUAD_LIMITS_STRICT, QUAD_VRAM_BYTES } from '@rosie-engine/quad';

const UPDATE_MS = 120;
const COMMANDS = QUAD_LIMITS_STRICT.commands?.limit ?? 0,
  FILL = QUAD_LIMITS_STRICT.fill?.limit ?? 0;
const n = (/** @type {number} */ x) => x.toLocaleString('en');
const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));

/**
 * Wires the panel's switches to the screen's view and returns a function that redraws
 * the panel (call it every animation frame; it updates a few times a second).
 * @param {() => import('../present/screen.mjs').Screen} screenOf the screen on show
 */
function hardwarePanel(screenOf) {
  const panel = /** @type {HTMLDetailsElement} */ (el('hardware')),
    stats = el('hw-stats'),
    sounds = el('hw-sound'),
    found = el('hw-found');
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
    const { report: r, sound } = screenOf();
    sounds.textContent = `Sound slots: ${sound.slotsUsed} of ${SOUND_SLOTS}\nSound memory: ${n(sound.bytesUsed)} of ${n(SOUND_BYTES)} bytes`;
    stats.textContent = r
      ? `Quads: ${n(r.commands)} of about ${n(COMMANDS)}\nPixels drawn: ${n(r.pixels)} of about ${n(FILL)}\nTextures: ${n(r.textures)} of ${n(QUAD_VRAM_BYTES)} bytes`
      : 'Turn the check on to count each frame.';
    if (!r) found.textContent = '';
    else if (!r.found.length) found.textContent = 'Nothing the hardware could not do.';
    else found.textContent = r.found.map((v) => `${v.rule}: ${v.message}`).join('\n');
  };
}

export { hardwarePanel };
