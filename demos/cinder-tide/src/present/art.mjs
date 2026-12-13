// @ts-check
// The content's sprites and painted art as poly textures, built once: 16-color ones for
// the small sprites, 256-color ones for the bosses and the backdrop. Each sprite also gets
// a shadow twin (every texel one grey, semi-transparent) drawn subtracted on the sea.
import { polyTexture } from '@rosie-engine/poly';
import * as S from '../content/sprites.mjs';
import * as P from '../content/painted.mjs';

/** @typedef {import('@rosie-engine/poly').PolyTexture} PolyTexture */
/** @typedef {{ w: number, h: number, texels: Uint8Array, colors: number[][], semi?: 'all' }} Art */

/** @param {Art} a @returns {PolyTexture} */
const tex = (a) => polyTexture(a.w, a.h, a.texels, a.colors, a.semi ? { semi: 'all' } : {});

// The same shape in one grey, every texel semi-transparent.
/** @param {Art} a @param {number} grey */
const shadowOf = (a, grey) => {
  const texels = a.texels.map((t) => (t ? 1 : 0));
  return polyTexture(a.w, a.h, texels, [[grey, grey, grey - 8]], { semi: 'all' });
};

const ART = {
  wren: tex(S.WREN),
  dart: tex(S.DART),
  moth: tex(S.MOTH),
  kite: tex(S.KITE),
  barge: tex(S.BARGE),
  itemP: tex(S.ITEM_P),
  itemB: tex(S.ITEM_B),
  orbPink: tex(S.ORB_PINK),
  orbCyan: tex(S.ORB_CYAN),
  shot: tex(S.SHOT),
  spindle: tex(P.SPINDLE_ART),
  warden: tex(P.WARDEN_ART),
  arm: tex(P.ARM_ART),
  glow: tex(P.GLOW_ART),
  cloud: tex(P.CLOUD_ART),
  mesa: tex(P.MESA_ART),
  sea: tex(P.SEA_ART),
};

const SHADOWS = {
  wren: shadowOf(S.WREN, 72),
  kite: shadowOf(S.KITE, 72),
  barge: shadowOf(S.BARGE, 96),
  warden: shadowOf(P.WARDEN_ART, 48),
  spindle: shadowOf(P.SPINDLE_ART, 48),
};

export { ART, SHADOWS };
