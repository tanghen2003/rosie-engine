// @ts-check
// The content's sprites and painted art as poly textures, built once: 16-color ones for
// the small sprites, 256-color ones for the bosses and the backdrop. Shadows need no art
// of their own: the sprite is drawn flattened in one grey, subtracted from the sea.
import { polyTexture } from '@rosie-engine/poly';
import * as S from '../content/sprites.mjs';
import * as P from '../content/painted.mjs';

/** @typedef {import('@rosie-engine/poly').PolyTexture} PolyTexture */
/** @typedef {{ w: number, h: number, texels: Uint8Array, colors: number[][], semi?: 'all' }} Art */

/** @param {Art} a @returns {PolyTexture} */
const tex = (a) => polyTexture(a.w, a.h, a.texels, a.colors, a.semi ? { semi: 'all' } : {});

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

export { ART };
