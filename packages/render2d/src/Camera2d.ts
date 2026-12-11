// A 2D camera as plain data, for the game's state: integer pixels, so it snapshots, hashes
// and replays like the rest of the state. `step` moves it; `present` passes its position
// to Stage.view.
//
//   init:    state.camera = camera2d(320, 180);
//   step:    followCamera(state.camera, hero.x + 8, hero.y + 8, {
//              deadZone: { x: 140, y: 70, w: 40, h: 40 },   // screen area the target may roam
//              bounds: { x: 0, y: 0, w: 4096, h: 720 },      // the world the view stays inside
//              lerp: 64,                                     // a quarter of the way per frame
//            });
//   present: stage.view(state.camera.x, state.camera.y);
//
// `parallax(x, 128)` is x at half speed, for layers drawn without Stage's tilemap parallax.
import { checkInt } from './Image2d.js';

type Camera2d = { x: number; y: number; width: number; height: number };
type Rect2d = { x: number; y: number; w: number; h: number };
type CameraFollow = {
  // Screen rectangle the target may move in without the camera moving. Default: the
  // centre point, so the camera keeps the target centred.
  deadZone?: Rect2d;
  // World rectangle the view stays inside. A world smaller than the view on an axis is
  // centred on that axis.
  bounds?: Rect2d;
  // 8.8 share of the remaining distance moved per call, 1..256 (256 = at once). The camera
  // always moves at least one pixel while it is not there, so it arrives.
  lerp?: number;
};

const LIMIT = 1 << 30;
const int = (v: number, name: string) => checkInt(v, name, -LIMIT, LIMIT);

function camera2d(width: number, height: number, x = 0, y = 0): Camera2d {
  return {
    x: int(x, 'camera x'),
    y: int(y, 'camera y'),
    width: checkInt(width, 'camera width', 1, LIMIT),
    height: checkInt(height, 'camera height', 1, LIMIT),
  };
}

function rect(r: Rect2d, name: string): Rect2d {
  int(r.x, `${name} x`);
  int(r.y, `${name} y`);
  checkInt(r.w, `${name} width`, 0, LIMIT);
  checkInt(r.h, `${name} height`, 0, LIMIT);
  return r;
}

function axis(cam: number, target: number, zone0: number, zone1: number, lerp: number): number {
  const onScreen = target - cam;
  const want = onScreen < zone0 ? target - zone0 : onScreen > zone1 ? target - zone1 : cam;
  const d = want - cam;
  if (d === 0) return cam;
  const step = Math.trunc((d * lerp) / 256);
  return cam + (step === 0 ? Math.sign(d) : step);
}

function clampAxis(cam: number, size: number, b0: number, bSize: number): number {
  if (bSize <= size) return b0 + Math.floor((bSize - size) / 2);
  return Math.max(b0, Math.min(b0 + bSize - size, cam));
}

// Moves the camera so the view stays inside `bounds` (a smaller world is centred).
function clampCamera(cam: Camera2d, bounds: Rect2d): Camera2d {
  rect(bounds, 'bounds');
  cam.x = clampAxis(cam.x, cam.width, bounds.x, bounds.w);
  cam.y = clampAxis(cam.y, cam.height, bounds.y, bounds.h);
  return cam;
}

// Moves the camera toward keeping the world point (tx, ty) in the dead zone, then clamps it
// to the bounds. Changes `cam` and returns it.
function followCamera(cam: Camera2d, tx: number, ty: number, o: CameraFollow = {}): Camera2d {
  int(tx, 'target x');
  int(ty, 'target y');
  const z = o.deadZone
    ? rect(o.deadZone, 'dead zone')
    : { x: cam.width >> 1, y: cam.height >> 1, w: 0, h: 0 };
  const lerp = checkInt(o.lerp ?? 256, 'lerp', 1, 256);
  cam.x = axis(cam.x, tx, z.x, z.x + z.w, lerp);
  cam.y = axis(cam.y, ty, z.y, z.y + z.h, lerp);
  return o.bounds ? clampCamera(cam, o.bounds) : cam;
}

// `value` scaled by an 8.8 factor, rounded down: the scroll of a layer that moves `factor`
// / 256 as fast as the camera.
function parallax(value: number, factor: number): number {
  return Math.floor((int(value, 'value') * checkInt(factor, 'factor', -4096, 4096)) / 256);
}

export { Camera2d, Rect2d, CameraFollow, camera2d, followCamera, clampCamera, parallax };
