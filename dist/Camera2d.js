// A 2D camera as plain data, for the game's state: integer pixels, so it snapshots, hashes
// and replays like the rest of the state. `step` moves it; `present` passes its position
// to the renderer (render2d's Stage.view here).
//
//   init:    state.camera = camera2d(320, 180);
//   step:    followCamera(state.camera, hero.x + 8, hero.y + 8, {
//              deadZone: { x: 140, y: 70, w: 40, h: 40 },   // screen area the target may roam
//              bounds: { x: 0, y: 0, w: 4096, h: 720 },      // the world the view stays inside
//              lerp: 64,                                     // a quarter of the way per frame
//            });
//   present: stage.view(state.camera.x, state.camera.y);
//
// A world of rooms: keep the room's number in the state and use its rectangle as the bounds.
// When the target enters another one, pan there before following again:
//
//   step:    const r = regionAt(ROOMS, hero.x, hero.y);
//            if (r >= 0) state.room = r;
//            if (panCamera(state.camera, ROOMS[state.room], 8))
//              followCamera(state.camera, hero.x, hero.y, { bounds: ROOMS[state.room] });
//
// `parallax(x, 128)` is x at half speed, for layers drawn without Stage's tilemap parallax.
import { checkInt } from './Box2d.js';
const LIMIT = 1 << 30;
const int = (v, name) => checkInt(v, name, -LIMIT, LIMIT);
function camera2d(width, height, x = 0, y = 0) {
    return {
        x: int(x, 'camera x'),
        y: int(y, 'camera y'),
        width: checkInt(width, 'camera width', 1, LIMIT),
        height: checkInt(height, 'camera height', 1, LIMIT),
    };
}
function rect(r, name) {
    int(r.x, `${name} x`);
    int(r.y, `${name} y`);
    checkInt(r.w, `${name} width`, 0, LIMIT);
    checkInt(r.h, `${name} height`, 0, LIMIT);
    return r;
}
function axis(cam, target, zone0, zone1, lerp) {
    const onScreen = target - cam;
    const want = onScreen < zone0 ? target - zone0 : onScreen > zone1 ? target - zone1 : cam;
    const d = want - cam;
    if (d === 0)
        return cam;
    const step = Math.trunc((d * lerp) / 256);
    return cam + (step === 0 ? Math.sign(d) : step);
}
function clampAxis(cam, size, b0, bSize) {
    if (bSize <= size)
        return b0 + Math.floor((bSize - size) / 2);
    return Math.max(b0, Math.min(b0 + bSize - size, cam));
}
// Moves the camera so the view stays inside `bounds` (a smaller world is centred).
function clampCamera(cam, bounds) {
    rect(bounds, 'bounds');
    cam.x = clampAxis(cam.x, cam.width, bounds.x, bounds.w);
    cam.y = clampAxis(cam.y, cam.height, bounds.y, bounds.h);
    return cam;
}
// Moves the camera toward keeping the world point (tx, ty) in the dead zone, then clamps it
// to the bounds. Changes `cam` and returns it.
function followCamera(cam, tx, ty, o = {}) {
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
// Moves the camera at most `step` pixels per axis toward the nearest position whose view is
// inside `bounds`. Returns whether it is there, so a pan between rooms is done.
function panCamera(cam, bounds, step) {
    checkInt(step, 'pan step', 1, LIMIT);
    const to = clampCamera({ ...cam }, bounds);
    const toward = (v, t) => v + Math.max(-step, Math.min(step, t - v));
    cam.x = toward(cam.x, to.x);
    cam.y = toward(cam.y, to.y);
    return cam.x === to.x && cam.y === to.y;
}
// The index of the first region the point is in, or -1.
function regionAt(regions, x, y) {
    return regions.findIndex((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
}
// `value` scaled by an 8.8 factor, rounded down: the scroll of a layer that moves `factor`
// / 256 as fast as the camera.
function parallax(value, factor) {
    return Math.floor((int(value, 'value') * checkInt(factor, 'factor', -4096, 4096)) / 256);
}
export { camera2d, followCamera, clampCamera, panCamera, regionAt, parallax, };
