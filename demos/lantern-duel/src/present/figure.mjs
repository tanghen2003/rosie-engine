// @ts-check
// The fighters as rigid parts in the 32-bit style: lit cylinders and spheres with smooth
// corner normals, each hung from a named joint Group (no skinning). The joints are posed
// by AnimationClips built from content/poses.mjs, played from the fighter's move frame in
// the state. A fighter facing left is the same figure mirrored (scale.x -1): poly lights
// and culls by normals, which the mirror turns too.
import {
  AnimationClip,
  Group,
  Mesh,
  ONE,
  boxGeometry,
  computeVertexNormals,
  cylinderGeometry,
  sphereGeometry,
} from '@rosie-engine/poly';
import { CLIPS, POSES } from '../content/poses.mjs';
import { SUB } from '../content/tuning.mjs';

/** @typedef {import('../content/fighters.mjs').FIGHTERS[number]} FighterLook */
/** @typedef {import('../sim/state.mjs').Fighter} Fighter */
/** @typedef {import('@rosie-engine/poly').Object3D} Object3D */

// The figure turns this far from side-on toward the camera (a three-quarter view).
const TURN = 1024 + 300;

/** A joint: an empty Group with a name, at (x, y, z). */
function joint(/** @type {string} */ name, x = 0, y = 0, z = 0) {
  const g = new Group();
  g.name = name;
  g.position.set(x, y, z);
  return g;
}

/** A mesh placed at (x, y, z), scaled on x and z (4.12). */
function part(
  /** @type {import('@rosie-engine/poly').Geometry} */ geo,
  /** @type {readonly number[]} */ color,
  y = 0,
  sx = ONE,
  sz = ONE,
  z = 0,
) {
  const m = new Mesh(geo, { color });
  m.position.set(0, y, z);
  m.scale.set(sx, ONE, sz);
  return m;
}

/** A limb of length len hanging down from its joint. */
const limb = (
  /** @type {number} */ r,
  /** @type {number} */ len,
  /** @type {readonly number[]} */ c,
) => part(cylinderGeometry(r, len, 8, { origin: 'center' }), c, len >> 1);

/** An arm: upper arm, elbow, forearm and fist. */
function arm(
  /** @type {string} */ side,
  /** @type {number} */ x,
  /** @type {number} */ y,
  /** @type {FighterLook} */ look,
) {
  const b = look.build,
    c = look.colors,
    upper = 17,
    lower = 16;
  const sleeve = b.coat ? c.vest : c.skin;
  const fore = joint(`fore${side}`, 0, upper, 0).add(
    limb(b.arm - 1, lower, b.coat ? c.vest : c.wrap),
    part(sphereGeometry(b.arm + 1, 6, 4), c.wrap, lower + 3),
  );
  return joint(`arm${side}`, x, y, 0).add(
    part(sphereGeometry(b.arm + 1, 6, 4), sleeve),
    limb(b.arm, upper, sleeve),
    fore,
  );
}

/** A leg: thigh, knee, shin and a boot pointing forward. */
function leg(/** @type {string} */ side, /** @type {number} */ x, /** @type {FighterLook} */ look) {
  const b = look.build,
    c = look.colors,
    thigh = (b.hip * 13) >> 5,
    shin = b.hip - thigh - 4;
  const boot = new Mesh(computeVertexNormals(boxGeometry(10, 5, 16, { origin: 'top' })), {
    color: c.boots,
  });
  boot.position.set(0, shin - 1, 3);
  const knee = joint(`shin${side}`, 0, thigh, 0).add(
    limb(b.leg - 1, shin, b.coat ? c.boots : c.trousers),
    boot,
  );
  return joint(`leg${side}`, x, 0, 0).add(limb(b.leg, thigh, c.trousers), knee);
}

/** Head and hair: short black hair for Kesh, white hair and a braid for Vora. */
function head(/** @type {FighterLook} */ look, /** @type {number} */ y) {
  const b = look.build,
    c = look.colors,
    r = b.head;
  const h = joint('head', 0, y, 0).add(
    part(cylinderGeometry(4, 6, 6), c.skin),
    part(sphereGeometry(r, 8, 6), c.skin, -r - 4),
    part(sphereGeometry(r + 1, 8, 4), c.hair, -r - 8, ONE, ONE, -5),
  );
  if (b.coat)
    h.add(part(cylinderGeometry(3, 22, 6, { origin: 'center' }), c.hair, -2, ONE, ONE, -r));
  return h;
}

/** A fighter's figure, built once. @param {FighterLook} look */
function buildFigure(look) {
  const b = look.build,
    c = look.colors,
    flat = (ONE * 7) / 10;
  const torso = joint('torso').add(
    part(cylinderGeometry(b.waist + 1, 7, 10), c.sash, 0, ONE, flat),
    part(cylinderGeometry(b.chest, b.torso - 8, 10), c.vest, -7, ONE, flat),
    part(sphereGeometry(b.chest, 10, 6), c.vest, -b.torso + b.chest, ONE, flat),
    head(look, -b.torso - 2),
    arm('A', b.chest + 2, -b.torso + 4, look),
    arm('B', -b.chest - 2, -b.torso + 4, look),
  );
  const hips = joint('hips').add(
    part(sphereGeometry(b.waist + 1, 8, 4), c.trousers, 0, ONE, flat),
    torso,
    leg('A', 6, look),
    leg('B', -6, look),
  );
  const body = joint('body').add(joint('pelvis', 0, -b.hip, 0).add(hips));
  body.rotation.y = TURN;
  return joint('root').add(body);
}

// The clips, built once: every clip moves every joint, so no pose is left over.
const CLIP = Object.fromEntries(
  Object.entries(CLIPS).map(([name, text]) => {
    const [mode, ...words] = text.split(' ');
    /** @type {[number, Record<string, number>][]} */
    const keys = [];
    for (let k = 0; k < words.length; k += 2)
      keys.push([Number(words[k]), POSES[/** @type {keyof typeof POSES} */ (words[k + 1])]]);
    const tracks = Object.keys(POSES.guard).map((key) => {
      const dot = key.indexOf('.');
      return {
        target: key.slice(0, dot),
        path: /** @type {import('@rosie-engine/poly').TrackPath} */ (key.slice(dot + 1)),
        keys: keys.map(([f, p]) => /** @type {[number, number]} */ ([f, p[key]])),
      };
    });
    return [name, new AnimationClip(name, tracks, { loop: mode === 'loop' })];
  }),
);

/** The clip and its frame for a fighter. @param {Fighter} f @param {number} i @param {number} frame */
function clipFor(f, i, frame) {
  if (f.move === 'idle') return [CLIP.idle, frame + i * 17];
  if (f.move === 'walk') return [CLIP.walk, f.walk];
  if (f.move === 'block' || f.move === 'blockstun')
    return [f.crouch ? CLIP.crouchBlock : CLIP.block, f.mframe];
  return [CLIP[f.move] ?? CLIP.idle, f.mframe];
}

/**
 * Stands a figure where the fighter is and poses it.
 * @param {Group} fig @param {Fighter} f @param {number} i @param {number} frame
 */
function poseFigure(fig, f, i, frame) {
  fig.position.set(Math.trunc(f.x / SUB), -Math.trunc(f.y / SUB), 0);
  fig.scale.x = f.facing > 0 ? ONE : -ONE;
  const [clip, at] = clipFor(f, i, frame);
  /** @type {AnimationClip} */ (clip).apply(fig, /** @type {number} */ (at));
}

export { buildFigure, poseFigure };
