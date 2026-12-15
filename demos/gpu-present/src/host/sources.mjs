// @ts-check
// The pictures to show: Era Rift's room as NES, SNES and 32-bit 3D, and a 320 x 240 picture
// of noise at the 32-bit console's usual size. Each source draws a frame, then gives it
// the way the 2D canvas needs it (RGBA bytes) and the way the GPU takes it.
import { PolyScreen } from '@rosie-engine/poly';
import { initState, step } from '../../../era-rift/src/sim/rules.mjs';
import { look } from '../../../era-rift/src/present/look.mjs';
import { NesView } from '../../../era-rift/src/present/nes.mjs';
import { SnesView } from '../../../era-rift/src/present/snes.mjs';
import { PolyView } from '../../../era-rift/src/present/poly.mjs';

/** @typedef {import('./GpuPicture.mjs').Picture} Picture */
/** @typedef {{ name: string, width: number, height: number, present(): void, rgba(): Uint8ClampedArray, gpu(): Picture }} Source */

// Era Rift's state with nobody at the controls, one step per frame.
function room() {
  const s = initState();
  return () => (step(s, { held: 0 }, () => {}), look(s));
}

// NES and SNES: their renderers write RGBA, so both ways start with the same render().
/** @returns {Source} */
function consoleSource(/** @type {string} */ name, /** @type {NesView | SnesView} */ view) {
  const next = room(),
    { width, height } = view.output;
  const rgba = () => view.output.render();
  return {
    name,
    width,
    height,
    present: () => view.present(next()),
    rgba,
    gpu: () => ({ kind: 'rgba', width, height, pixels: rgba() }),
  };
}

// poly draws 15-bit colors: the GPU takes them as they are, with no render() at all.
/** @returns {Source} */
function polySource(
  /** @type {string} */ name,
  /** @type {PolyScreen} */ screen,
  /** @type {() => void} */ present,
) {
  const { width, height } = screen,
    { pixels } = screen.fb;
  return {
    name,
    width,
    height,
    present,
    rgba: () => screen.render(),
    gpu: () => ({ kind: 'bgr555', width, height, pixels }),
  };
}

// New random colors every frame, bit 15 (which is not a color) included.
function noise(/** @type {PolyScreen} */ screen) {
  let r = 1;
  return () => {
    const p = screen.fb.pixels;
    for (let i = 0; i < p.length; i++) {
      r = (Math.imul(r, 1664525) + 1013904223) | 0;
      p[i] = r >>> 16;
    }
  };
}

/** @returns {Source[]} */
function sources() {
  const poly = new PolyView(),
    next = room(),
    big = new PolyScreen(320, 240);
  return [
    consoleSource('NES', new NesView()),
    consoleSource('SNES', new SnesView()),
    polySource('poly', poly.screen, () => poly.present(next())),
    polySource('poly 320x240 noise', big, noise(big)),
  ];
}

export { sources };
