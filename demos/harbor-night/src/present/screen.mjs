// @ts-check
// The game's output: poly's 320x240 BGR555 screen, read by hosts as RGBA (core's
// RasterOutput). The presenter redraws every frame, so there is nothing to snapshot.
//
// `view` holds the hardware panel's switches (how the picture is drawn, never what the
// game does), and `report` what the last frame drew when the hardware check is on.
import { PolyScreen } from '@rosie-engine/poly';

/**
 * @typedef {{
 *   quadSplit: import('@rosie-engine/poly').QuadSplit,
 *   near: import('@rosie-engine/poly').NearMode,
 *   divide: import('@rosie-engine/poly').Divide,
 *   fog: 'darken' | 'mix',
 *   dither: boolean,
 *   check: boolean,
 * }} View
 * @typedef {{
 *   primitives: number,
 *   fill: number,
 *   found: import('@rosie-engine/poly').PolyViolation[],
 * }} Report
 */

/** The switches as the game draws without the panel. @type {Readonly<View>} */
const DEFAULT_VIEW = Object.freeze({
  quadSplit: 'fan',
  near: 'drop',
  divide: 'exact',
  fog: 'darken',
  dither: true,
  check: false,
});

class Screen extends PolyScreen {
  /** @type {View} */
  view = { ...DEFAULT_VIEW };
  /** @type {Report | null} */
  report = null;

  constructor() {
    super(320, 240);
  }
}

export { Screen, DEFAULT_VIEW };
