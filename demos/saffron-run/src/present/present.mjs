// @ts-check
// Draws one frame from the state. The scene is made once; each frame places the pieces near
// the skiff (the desert repeats, so each is drawn where its nearest copy is), aims the one
// camera that the quads and the floor share, and sets the planes. Nothing here changes the
// state, so a replay draws the same pictures.
import { fixedSin } from '@rosie-engine/core';
import { Camera, Scene } from '@rosie-engine/poly';
import {
  QUAD_LIMITS_STRICT,
  QuadRenderer,
  floorPlane,
  quadColor,
  quadViolations,
} from '@rosie-engine/quad';
import * as T from '../content/textures.mjs';
import { DEVIL_SPOTS, GATES, THINGS, gap, length } from '../sim/course.mjs';
import { devilAt } from '../sim/skiff.mjs';
import { ALL_GATES } from '../sim/step.mjs';
import { DESERT, UNIT } from './desert.mjs';
import { makeDevil, makeGate, makePuff, makeSkiff, makeThing, wavingCloth } from './models.mjs';
import { CLOUDS, GROUND, LAND, SUN, shimmer, skyRows } from './sky.mjs';
import { soundFrame } from './sound.mjs';
import { TITLE } from './title.mjs';

/** @typedef {import('../sim/state.mjs').State} State */
/** @typedef {import('./screen.mjs').Screen} Screen */
/** @typedef {import('@rosie-engine/poly').Object3D} Object3D */

const FAR = 1900; // things farther than this are not drawn

const scene = new Scene();
scene.ambient = [92, 88, 104];
scene.lights = [{ direction: [-4, -3, -2], color: [56, 52, 36] }];
const skiff = makeSkiff(),
  gates = GATES.map(makeGate),
  things = THINGS.map(makeThing),
  devils = DEVIL_SPOTS.map(makeDevil),
  puffs = Array.from({ length: 7 }, makePuff);
scene.add(...things, ...gates.map((g) => g.group), ...devils, ...puffs, skiff.group);

const camera = new Camera({ focal: 320, near: 84 });
const renderer = new QuadRenderer();

// Puts an object where its copy nearest the skiff is, or hides it.
/** @param {Object3D} o @param {{ x: number, z: number }} p @param {number} x @param {number} z */
function near(o, p, x, z) {
  const dx = gap(p.x, x),
    dz = gap(p.z, z);
  o.visible = length(dx, dz) < FAR;
  o.position.set(x + dx, 0, z + dz);
}

/** @param {State} s @param {Screen} screen @param {number} x @param {number} z */
function poseSkiff(s, screen, x, z) {
  const k = s.skiff,
    { group, turn, sail, flames, pilot } = skiff;
  group.position.set(x, 0, z);
  group.rotation.y = k.heading;
  // It leans into a turn and rocks on the ripples.
  turn.rotation.z = k.steer * 9;
  turn.rotation.x = (fixedSin(s.frame * 90) * Math.min(24, k.speed >> 6)) >> 16;
  turn.position.y = (fixedSin(s.frame * 130) * Math.min(2, k.speed >> 9)) >> 16;
  pilot.rotation.y = k.steer * 16;
  sail.rotation.y = 420 + k.steer * 14 + ((fixedSin(s.frame * 60) * 30) >> 16);
  const look = screen.view.sail;
  sail.material =
    look === 'blend'
      ? { calc: 'blend', lit: false }
      : look === 'mesh'
        ? { mesh: true, lit: false }
        : { lit: false };
  for (const f of flames) f.visible = k.windy && (s.frame & 2) > 0;
  puffs.forEach((p, i) => {
    const px = s.wake[2 + i * 2] >> 8,
      pz = s.wake[3 + i * 2] >> 8;
    p.width = p.height = 14 + i * 6;
    near(p, { x: px, z: pz }, x, z);
    p.position.y = -6 - i * 2;
    p.visible = length(gap(px, x), gap(pz, z)) > 40 && k.speed > 900;
  });
}

/** @param {State} s @param {Screen} screen */
function poseAll(s, screen) {
  const x = s.skiff.x >> 8,
    z = s.skiff.z >> 8;
  poseSkiff(s, screen, x, z);
  THINGS.forEach((t, i) => near(things[i], t, x, z));
  const cloth = wavingCloth(s.frame),
    next = s.phase === 'title' || s.gate === ALL_GATES ? -1 : s.gate % GATES.length;
  gates.forEach((g, i) => {
    near(g.group, GATES[i], x, z);
    g.cloth.geometry = cloth;
    g.cloth.textures = i === next ? T.cloths.next : T.cloths.later;
  });
  devils.forEach((d, i) => near(d, devilAt(i, s.frame), x, z));
  if (s.phase === 'title') camera.orbit(x, -50, z, 250, 110, s.cam);
  else camera.orbit(x, -56, z, 290, 130, s.cam);
}

// The planes: the floor under the same camera, and the sky down to where it begins.
/** @param {State} s @param {Screen} screen */
function setPlanes(s, screen) {
  const { planes: p, view, width, height, hud } = screen;
  const floor = floorPlane(camera, width, height, { unit: UNIT });
  const rows = /** @type {(number | null)[]} */ (floor.lineScale);
  const horizon = Math.max(
    0,
    rows.findIndex((k) => k !== null),
  );
  const dusk = Math.trunc((s.gate * 256) / ALL_GATES);
  const yaw = s.cam >> 1,
    scrollX = yaw - (width >> 1),
    scrollY = GROUND - horizon;
  const on = (/** @type {boolean} */ shown, /** @type {number} */ priority) =>
    shown ? priority : 0;
  p.setRotation(0, { ...DESERT, ...floor, priority: on(view.floor, 2), offset: 'a' });
  p.setScroll(0, {
    ...LAND,
    priority: on(view.land, 1),
    offset: 'a',
    scrollX,
    scrollY,
    ...(view.shimmer ? { lineX: shimmer(height, horizon, s.frame) } : {}),
  });
  p.setScroll(1, {
    ...CLOUDS,
    priority: on(view.clouds, 1),
    offset: 'a',
    mix: 9,
    scrollX: scrollX + (s.frame >> 3),
    scrollY,
  });
  p.setScroll(2, {
    ...SUN,
    priority: on(view.sun, 1),
    scrollX,
    scrollY: scrollY - (dusk >> 3),
  });
  hud.write(s);
  p.setScroll(3, { map: hud.map, cells: hud.cells, priority: on(view.hud, 7) });
  p.setSprites({ priority: on(view.sprites, 4), mix: [null, 7, null, null], offset: 'a' });
  p.back = skyRows(height, horizon, dusk);
  p.backOffset = 'a';
  // Evening takes the light away; a finished run dims behind its result.
  const dim = s.phase === 'done' || s.phase === 'lost' ? 56 : 0;
  const part = (/** @type {number} */ most) => -((most * dusk) >> 8) - dim;
  p.setOffset('a', [part(26), part(40), part(8)]);
  screen.turnDust(s.frame >> 1);
}

// Quads drawn straight onto the picture: the name on the title, the arrow to the next gate.
/** @param {State} s @param {Screen} screen */
function drawSigns(s, { sprites: chip, width }) {
  if (s.phase === 'title') {
    const swing = (/** @type {number} */ shift) => (fixedSin(s.frame * 24 + shift) * 7) >> 16;
    const [l, r] = [(width - 256) / 2, (width + 256) / 2];
    chip.quad(TITLE, [
      { x: l + swing(0), y: 46 + swing(900) },
      { x: r + swing(1500), y: 46 - swing(900) },
      { x: r - swing(700), y: 96 + swing(2100) },
      { x: l - swing(2300), y: 96 - swing(400) },
    ]);
  }
  if (s.phase !== 'run' && s.phase !== 'ready') return;
  const g = GATES[s.gate % GATES.length];
  const at = renderer.project(
    camera.target.x + gap(g.x, s.skiff.x >> 8),
    -190,
    camera.target.z + gap(g.z, s.skiff.z >> 8),
  );
  const bob = (fixedSin(s.frame * 70) * 3) >> 16;
  const inside = at.z > 0 && at.x > 16 && at.x < width - 16;
  const gold = quadColor(255, 208, 72);
  const tri = (/** @type {number[][]} */ [a, b, c]) => {
    const [p, q, r] = [a, b, c].map(([x, y]) => ({ x, y }));
    chip.polygon(gold, [p, q, r, r]);
  };
  if (inside) {
    const y = Math.max(44, Math.min(120, at.y)) + bob;
    tri([
      [at.x - 7, y - 10],
      [at.x + 7, y - 10],
      [at.x, y],
    ]);
  } else {
    // Off to the side: which way round is shorter.
    const right = s.phase === 'run' && turnTo(g, s) > 0;
    const x = right ? width - 12 + bob : 12 - bob,
      back = right ? -12 : 12;
    tri([
      [x + back, 78],
      [x, 88],
      [x + back, 98],
    ]);
  }
}

// Which side of the camera's view a spot is on: above 0 is to the right.
/** @param {{ x: number, z: number }} g @param {State} s */
function turnTo(g, s) {
  const dx = gap(g.x, s.skiff.x >> 8),
    dz = gap(g.z, s.skiff.z >> 8);
  return dx * (fixedSin(s.cam + 1024) >> 8) - dz * (fixedSin(s.cam) >> 8);
}

/**
 * @param {State} s @param {readonly import('../sim/step.mjs').GameEvent[]} events
 * @param {Screen} screen
 */
function present(s, events, screen) {
  poseAll(s, screen);
  setPlanes(s, screen);
  screen.begin();
  renderer.render(scene, camera, screen.sprites);
  drawSigns(s, screen);
  screen.end();
  soundFrame(s, events, screen.sound);
  screen.onSound?.(screen.sound);
  screen.sound.tick();
  const { commands, work, vram } = screen.sprites;
  screen.report = screen.view.check
    ? {
        commands,
        pixels: work.pixels,
        textures: vram.used - vram.reserved,
        found: quadViolations(screen, QUAD_LIMITS_STRICT),
      }
    : null;
}

export { present };
