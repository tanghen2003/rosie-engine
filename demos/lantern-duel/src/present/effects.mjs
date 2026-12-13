// @ts-check
// What flies and flashes: blob shadows under the fighters (discs subtracted from the floor),
// the shots (semi-transparent orbs with an added glow) and hit sparks (added to the
// picture, growing and fading). Pools are built once; each frame shows as many as the
// state has.
import { Billboard, Group, Mesh, ONE, discGeometry, semiTexture } from '@rosie-engine/poly';
import { FIGHTERS } from '../content/fighters.mjs';
import { TEXTURES } from '../content/textures.mjs';
import { SHOT, SUB } from '../content/tuning.mjs';
import { texture } from './arena.mjs';

/** @typedef {import('../sim/state.mjs').State} State */

const shadows = [0, 1].map(
  () => new Mesh(discGeometry(22, 12), { color: [70, 66, 60], blending: 'subtract', ground: true }),
);

const ORBS = { ember: texture(TEXTURES.ember), frost: texture(TEXTURES.frost) };
// Glows and sparks mix every texel, and light that fog does not dim.
const GLOW = semiTexture(texture(TEXTURES.glow)),
  SPARK = semiTexture(texture(TEXTURES.spark));
const shots = FIGHTERS.map((look) => {
  const orb = new Billboard(
    ORBS[/** @type {'ember' | 'frost'} */ (look.shot)],
    34,
    34,
    { blending: 'blend' },
    'center',
  );
  const glow = new Billboard(
    GLOW,
    80,
    80,
    {
      blending: 'add',
      fog: false,
      color: look.shot === 'ember' ? [255, 150, 70] : [90, 170, 255],
    },
    'center',
  );
  return { orb, glow };
});
const sparks = Array.from(
  { length: 6 },
  () => new Billboard(SPARK, 20, 20, { blending: 'add', fog: false }, 'center'),
);

const shadowLayer = new Group().add(...shadows);
const effects = new Group().add(...shots.flatMap((s) => [s.glow, s.orb]), ...sparks);

const TINT = { hit: [160, 150, 130], block: [90, 120, 190], clash: [190, 160, 220] };

/** Moves the shadows, shots and sparks to match the state. @param {State} s */
function updateEffects(s) {
  s.fighters.forEach((f, i) => {
    const k = ONE - Math.min(ONE >> 1, f.y * 2); // smaller as the fighter rises
    shadows[i].position.set(Math.trunc(f.x / SUB), 0, 0);
    shadows[i].scale.set(k, ONE, (k * 3) >> 2);
  });
  shots.forEach(({ orb, glow }, i) => {
    const sh = s.shots.find((o) => o.owner === i);
    orb.visible = glow.visible = !!sh;
    if (!sh) return;
    const y = -((SHOT.y0 + SHOT.y1) >> 1);
    orb.position.set(Math.trunc(sh.x / SUB), y, 0);
    glow.position.set(Math.trunc(sh.x / SUB), y, 2);
    orb.width = orb.height = 30 + ((s.frame >> 1) & 3) * 2;
  });
  sparks.forEach((b, k) => {
    const sp = s.sparks[k];
    b.visible = !!sp;
    if (!sp) return;
    b.position.set(Math.trunc(sp.x / SUB), -Math.trunc(sp.y / SUB), -6);
    b.width = b.height = 26 + sp.t * 5;
    const tint = TINT[/** @type {keyof typeof TINT} */ (sp.kind)] ?? TINT.hit,
      fade = 14 - sp.t;
    b.material.color = tint.map((c) => Math.trunc((c * fade) / 10));
  });
}

export { shadowLayer, effects, updateEffects };
