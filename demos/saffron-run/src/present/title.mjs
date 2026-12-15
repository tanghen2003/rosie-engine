// @ts-check
// The game's name as one texture, for a quad that swings.
import { Framebuffer15, VectorFont, rgb15 } from '@rosie-engine/poly';
import { quadColor } from '@rosie-engine/quad';

const W = 208,
  H = 40;

/** @type {import('@rosie-engine/quad').QuadColors} */
const TITLE = (() => {
  const fb = new Framebuffer15(W, H);
  fb.clear(0);
  const ink = rgb15(248, 248, 248),
    shadow = rgb15(8, 0, 0);
  new VectorFont(22, { weight: 4 }).draw(fb, 'SAFFRON RUN', 'center', 8, { color: ink, shadow });
  return {
    w: W,
    h: H,
    texels: Uint16Array.from(fb.pixels, (c, i) => {
      if (!c) return 0;
      // Gold at the top to red at the foot.
      const y = Math.floor(i / W);
      return (c & 31) > 8 ? quadColor(255, 236 - y * 5, 120 - y * 2) : quadColor(80, 24, 48);
    }),
  };
})();

export { TITLE };
