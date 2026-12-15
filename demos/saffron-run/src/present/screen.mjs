// @ts-check
// The game's output: a QuadConsole with its textures loaded and its color memory filled.
//
// `view` holds the panel's switches (what is drawn and how, never what the game does), and
// `report` what the last frame asked of the hardware when the check is on.
import { QuadConsole, quadColor } from '@rosie-engine/quad';
import { DUST, INK, ROCK, SAND, SKY } from '../content/colors.mjs';
import * as T from '../content/textures.mjs';
import { Hud } from './hud.mjs';
import { TITLE } from './title.mjs';
import { DUST_BANK } from './models.mjs';

/**
 * @typedef {{ floor: boolean, land: boolean, clouds: boolean, sun: boolean, hud: boolean,
 *   sprites: boolean, shimmer: boolean, sail: 'blend' | 'mesh' | 'solid', check: boolean }} View
 * @typedef {{ commands: number, pixels: number, textures: number,
 *   found: import('@rosie-engine/quad').QuadViolation[] }} Report
 */

/** The switches as the game draws without the panel. @type {Readonly<View>} */
const DEFAULT_VIEW = Object.freeze({
  floor: true,
  land: true,
  clouds: true,
  sun: true,
  hud: true,
  sprites: true,
  shimmer: true,
  sail: 'blend',
  check: false,
});

const PALETTES = [SAND, ROCK, SKY, INK];

class Screen extends QuadConsole {
  /** @type {View} */
  view = { ...DEFAULT_VIEW };
  /** @type {Report | null} */
  report = null;
  hud = new Hud();

  /** @param {{ keepPictures?: boolean }} [o] */
  constructor(o = {}) {
    super(o);
    PALETTES.forEach((list, p) =>
      list.forEach((c, i) => {
        if (c) this.planes.colors[p * 16 + i] = quadColor(c[0], c[1], c[2]) & 0x7fff;
      }),
    );
    this.turnDust(0);
    const { cloths, ...rest } = T;
    for (const t of [...Object.values(rest), ...Object.values(cloths), TITLE])
      this.sprites.vram.load(t);
  }

  // Moves the dust devil's colors on by one place: its bands go round.
  /** @param {number} by */
  turnDust(by) {
    DUST.forEach(([r, g, b], i) => {
      this.planes.colors[DUST_BANK + 1 + ((i + by) % 15)] = quadColor(r, g, b) & 0x7fff;
    });
  }
}

export { Screen, DEFAULT_VIEW };
