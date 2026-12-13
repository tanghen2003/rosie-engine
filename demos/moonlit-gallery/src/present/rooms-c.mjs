// @ts-check
// Exhibits seven to nine (see rooms-a for the shape of a room):
// - Texture color depth: one painting made into 16-color, 256-color and direct-color
//   textures; the big one shows the mode's, the small ones 16 and direct for reference. The
//   last mode puts a texture window of an atlas on the big face instead.
// - Lighting: a row of marble statues, each with a flat and a smooth version, under one
//   light, three colored lights, or fog that darkens or mixes.
// - Render targets: a monitor showing a second camera's view of the wobble room, and a
//   mirror drawn by a camera behind the glass, at 128x64 or 32x16.
import {
  Camera,
  Geometry,
  Mesh,
  RenderTarget,
  boxGeometry,
  cylinderGeometry,
  quantizeTexture,
  rgb15,
  sphereGeometry,
  subTexture,
} from '@rosie-engine/poly';
import { TEXTURES, paintingRgba } from '../content/textures.mjs';
import { bayCenter } from '../sim/level.mjs';
import { panel } from './shapes.mjs';
import { at, bay } from './rooms-a.mjs';
import { rendererFor } from './view.mjs';

/** @typedef {import('./rooms-a.mjs').Room} Room */
/** @typedef {import('./view.mjs').Settings} Settings */

/** @returns {Room} */
function paintingRoom() {
  const rgba = paintingRgba();
  const [t16, t256, direct] = /** @type {const} */ ([15, 255, 'direct']).map((colors) =>
    quantizeTexture(128, 128, rgba, { colors }),
  );
  const looks = [t16, t256, direct, subTexture(TEXTURES.atlas, 64, 0, 32, 32)].map((map) => ({
    map,
    lit: false,
  }));
  const main = at(new Mesh(panel(160, 160, 128, 128), looks[0]), 0, -24, 250);
  const frame = at(new Mesh(boxGeometry(180, 180, 8), { color: [70, 44, 30] }), 0, -14, 256);
  const sides = [t16, direct].map((map, k) =>
    at(new Mesh(panel(80, 80, 128, 128), { map, lit: false }), k ? 140 : -140, -50, 250),
  );
  return {
    group: bay(6, [frame, main, ...sides]),
    apply: (mode) => {
      main.material = looks[mode];
      return {};
    },
  };
}

const WARM = [{ direction: [-3, -2, -1], color: [150, 130, 108] }];
const RGB = [
  { direction: [-3, -1, -1], color: [170, 30, 30] },
  { direction: [0, -3, -1], color: [30, 150, 30] },
  { direction: [3, -1, -1], color: [30, 40, 180] },
];
const MIST = [80, 92, 116];
/** @param {'darken' | 'mix'} mode @returns {Settings} */
const fogged = (mode) => ({
  lights: WARM,
  ambient: [44, 44, 52],
  fog: { near: 80, far: 470, color: MIST, mode },
  background: rgb15(MIST[0], MIST[1], MIST[2]),
});
/** @type {Settings[]} */
const LIGHT_MODES = [
  { lights: WARM, ambient: [44, 44, 52] },
  { lights: WARM, ambient: [44, 44, 52] },
  { lights: RGB, ambient: [30, 30, 30] },
  fogged('darken'),
  fogged('mix'),
];

/** @returns {Room} */
function statueRoom() {
  const marble = { map: TEXTURES.marble };
  const smooth = [];
  const flat = [];
  const parts = [];
  for (let k = 0; k < 6; k++) {
    const x = k & 1 ? 64 : -64,
      z = -60 + k * 60;
    const g =
      k % 3 === 2 ? cylinderGeometry(22, 84, 10) : sphereGeometry(30, 10, 8, { origin: 'bottom' });
    const s = at(new Mesh(g, marble), x, -36, z);
    const f = at(new Mesh(new Geometry(g.positions, g.faces, null), marble), x, -36, z);
    smooth.push(s);
    flat.push(f);
    parts.push(at(new Mesh(boxGeometry(50, 36, 50), { color: [96, 92, 100] }), x, 0, z), s, f);
  }
  return {
    group: bay(7, parts),
    apply: (mode) => {
      smooth.forEach((m) => (m.visible = mode > 0));
      flat.forEach((m) => (m.visible = mode === 0));
      return /** @type {Settings} */ (LIGHT_MODES[mode]);
    },
  };
}

// Two sizes of target, each with its own camera (the focal length spans the width), and a
// mirror camera whose near plane follows the visitor.
const SIZES = [
  [128, 64],
  [32, 16],
].map(([w, h]) => ({
  monitor: new RenderTarget(w, h),
  mirror: new RenderTarget(w, h),
  cam: new Camera({ focal: w >> 1, near: 16 }),
  mirrorCam: new Camera({ focal: w, near: 16 }),
  w,
  h,
}));
const MIRROR_Z = 250; // bay-local z of the glass

// A screen showing target texture tex (w x h texels), uv flipped across for a mirror.
/** @param {number} pw @param {number} ph @param {import('@rosie-engine/poly').PolyTexture} tex @param {boolean} flip */
function screen(pw, ph, tex, flip) {
  const g = panel(pw, ph, tex.w, tex.h);
  if (flip) g.faces[0].uv = [tex.w, 0, 0, 0, 0, tex.h, tex.w, tex.h];
  return new Mesh(g, { map: tex, lit: false });
}

/** @returns {Room} */
function targetRoom() {
  const tv = at(new Mesh(boxGeometry(104, 70, 30), { color: [40, 40, 46] }), -100, -50, 120);
  const stand = at(new Mesh(boxGeometry(20, 50, 20), { color: [60, 60, 66] }), -100, 0, 120);
  const screens = SIZES.map((t) => at(screen(92, 58, t.monitor.texture, false), -100, -56, 104));
  const glass = SIZES.map((t) => at(screen(180, 110, t.mirror.texture, true), 60, -20, MIRROR_Z));
  const lamps = [
    [-140, -40, [230, 80, 60]],
    [140, 40, [60, 200, 120]],
    [0, -200, [240, 210, 70]],
  ].map(([x, z, color]) =>
    at(new Mesh(boxGeometry(30, 90, 30), { color: /** @type {number[]} */ (color) }), +x, 0, +z),
  );
  const [, cz] = bayCenter(8);
  const [wx, wz] = bayCenter(1);
  return {
    group: bay(8, [stand, tv, ...screens, ...glass, ...lamps]),
    apply: (mode) => {
      screens.forEach((m, k) => (m.visible = k === mode));
      glass.forEach((m, k) => (m.visible = k === mode));
      return {};
    },
    prepare: (mode, _frame, scene, eye) => {
      const t = SIZES[mode];
      t.cam.position.set(wx + 160, -170, wz - 110);
      t.cam.target.set(wx, -60, wz + 60);
      rendererFor({}).render(scene, t.cam, t.monitor.fb);
      t.monitor.capture();
      glass[mode].visible = false;
      drawMirror(t, scene, eye, cz + MIRROR_Z);
      glass[mode].visible = true;
    },
  };
}

// The mirror: the visitor's camera reflected in the glass's plane (world z = mz) looks back
// into the room. Faces between it and the glass (the wall behind the glass) are cut away
// by a near plane at about the glass's depth; the screen's uv flips the picture. An
// approximation of a reflection, the way games of the era faked one.
/**
 * @param {{ mirror: RenderTarget, mirrorCam: Camera }} t @param {import('@rosie-engine/poly').Scene} scene
 * @param {{ eye: number[], look: number[] }} v @param {number} mz
 */
function drawMirror(t, scene, v, mz) {
  const d = mz - v.eye[2],
    ahead = Math.abs(v.look[2] - v.eye[2]); // of 256: how squarely the eye faces the glass
  const cam = t.mirrorCam;
  cam.near = Math.max(16, Math.trunc((d * ahead) / 256) - 8);
  cam.position.set(v.eye[0], v.eye[1], 2 * mz - v.eye[2]);
  cam.target.set(v.look[0], v.eye[1] - 16, 2 * mz - v.look[2]); // tipped up: the glass is above the eye
  rendererFor({ near: 'clip' }).render(scene, cam, t.mirror.fb);
  t.mirror.capture();
}

export { paintingRoom, statueRoom, targetRoom };
