// render2d Phase 3: view (world coordinates), visible, tilemap parallax and wrap, big maps,
// tileAt / setTile, and Camera2d (follow with dead zone, lerp and bounds) in a replayed game.
import assert from 'node:assert/strict';
import { fnv32, ReplaySession } from '@rosie-engine/core';
import {
  Stage,
  Image2d,
  BitmapFont,
  rgba,
  tileset,
  tileMap,
  tileAt,
  setTile,
  camera2d,
  followCamera,
  clampCamera,
  parallax,
} from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, m) => (assert.throws(f, m), checks++);

const BLACK = rgba(0, 0, 0);
const RED = rgba(255, 0, 0);
const px = (stage, x, y) => {
  const b = stage.render();
  const o = (y * stage.width + x) * 4;
  return rgba(b[o], b[o + 1], b[o + 2], b[o + 3]);
};
// An 8x8 tile image: tile 1 red, tile 2 green, tile 3 blue (8 pixels each, in a row).
const TILES = new Image2d(24, 8);
for (let y = 0; y < 8; y++)
  for (let x = 0; x < 24; x++) TILES.set(x, y, [RED, rgba(0, 255, 0), rgba(0, 0, 255)][x >> 3]);
const TS = tileset(TILES, 8);
const DOT = new Image2d(1, 1, Uint32Array.of(RED));

// ---- view ----
{
  const s = new Stage(32, 32);
  s.begin(BLACK);
  s.view(90, 40);
  s.image(DOT.frame(), 100, 50);
  s.rect(95, 45, 2, 1, rgba(0, 255, 0));
  s.line(90, 40, 92, 40, rgba(0, 0, 255));
  const font = new BitmapFont(new Image2d(1, 1, Uint32Array.of(rgba(9, 9, 9))), {
    width: 1,
    height: 1,
    chars: 'a',
  });
  s.text(font, 'a', 110, 60);
  s.view();
  s.image(DOT.frame(), 31, 31);
  eq(
    [px(s, 10, 10), px(s, 5, 5), px(s, 6, 5), px(s, 2, 0), px(s, 20, 20), px(s, 31, 31)],
    [RED, rgba(0, 255, 0), rgba(0, 255, 0), rgba(0, 0, 255), rgba(9, 9, 9), RED],
    'view moves world commands; view() goes back to screen',
  );
  s.begin(BLACK);
  s.image(DOT.frame(), 3, 3);
  eq(px(s, 3, 3), RED, 'begin resets the view');
  s.begin();
  s.view(10, 10);
  s.clip(0, 0, 4, 4);
  s.rect(10, 10, 32, 32, RED);
  eq([px(s, 0, 0), px(s, 4, 4)], [RED, BLACK], 'clip stays in screen coordinates');
  s.begin();
  throws(() => s.view(0.5, 0), /view x/);
  // visible: world rectangles against the clip.
  s.view(100, 100);
  ok(
    s.visible(100, 100, 1, 1) && s.visible(90, 90, 11, 11) && s.visible(131, 131, 4, 4),
    'on screen',
  );
  ok(
    !s.visible(90, 90, 10, 10) && !s.visible(132, 100, 4, 4) && !s.visible(100, 132, 1, 1),
    'off screen, edges excluded',
  );
  s.clip(8, 8, 8, 8);
  ok(s.visible(108, 108, 1, 1) && !s.visible(100, 100, 8, 8), 'the clip narrows what is visible');
}

// ---- tilemap: parallax and wrap ----
{
  const map = tileMap(3, 1, [1, 2, 3]);
  const at = (opts, view = 0, x = 0) => {
    const s = new Stage(24, 8);
    s.begin(BLACK);
    s.view(view, 0);
    s.tilemap(TS, map, opts);
    return px(s, x, 0);
  };
  eq(at({}, 8), rgba(0, 255, 0), 'parallax 256 (default): moves with the view');
  eq(at({ parallax: 128 }, 16), rgba(0, 255, 0), 'parallax 128: half as fast');
  eq(at({ parallax: 0 }, 16), RED, 'parallax 0: fixed');
  eq(at({ parallax: 128, scrollX: 8 }, 16), rgba(0, 0, 255), 'scrollX adds to the parallax scroll');
  eq(at({ parallax: 128 }, -3), at({ scrollX: -2 }), 'rounded down: -3 * 128 / 256 = -2');
  throws(() => at({ parallax: 5000 }), /parallax/);
  // wrap: false draws nothing outside the map.
  const s = new Stage(40, 16);
  s.begin(BLACK);
  s.tilemap(TS, map, { scrollX: -4, scrollY: -4, wrap: false });
  eq(
    [px(s, 3, 8), px(s, 4, 3), px(s, 4, 4), px(s, 27, 4), px(s, 28, 4), px(s, 4, 12)],
    [BLACK, BLACK, RED, rgba(0, 0, 255), BLACK, BLACK],
    'wrap false: only the map itself',
  );
  s.begin(BLACK);
  s.tilemap(TS, map, { scrollX: 20, wrap: false });
  eq(
    [px(s, 0, 0), px(s, 3, 0), px(s, 4, 0)],
    [rgba(0, 0, 255), rgba(0, 0, 255), BLACK],
    'scrolled past the end',
  );
  s.begin(BLACK);
  s.tilemap(TS, map, { scrollX: 20 });
  eq(px(s, 4, 0), RED, 'wrap true (default) repeats');
  // One axis only.
  s.begin(BLACK);
  s.tilemap(TS, map, { scrollX: 20, scrollY: -4, wrap: 'x' });
  eq(
    [px(s, 4, 2), px(s, 4, 4), px(s, 4, 12)],
    [BLACK, RED, BLACK],
    "wrap 'x': repeats sideways, not down",
  );
  s.begin(BLACK);
  s.tilemap(TS, map, { scrollX: 20, scrollY: -4, wrap: 'y' });
  eq(
    [px(s, 0, 4), px(s, 4, 4), px(s, 0, 13)],
    [rgba(0, 0, 255), BLACK, rgba(0, 0, 255)],
    "wrap 'y': repeats down, not sideways",
  );
  s.begin(BLACK);
  throws(() => s.tilemap(TS, map, { wrap: 'xy' }), /wrap must be/);
  s.begin(BLACK);
  s.clip(10, 0, 30, 16);
  s.tilemap(TS, map, { scrollX: -20, wrap: false });
  eq(
    [px(s, 19, 0), px(s, 20, 0), px(s, 10, 0)],
    [BLACK, RED, BLACK],
    'the map starts inside the clip',
  );
}

// ---- a big map: only the visible part is drawn ----
{
  const W = 4096,
    H = 2048;
  const big = tileMap(W, H);
  for (let i = 0; i < big.tiles.length; i++) big.tiles[i] = 1 + (i % 3);
  const s = new Stage(320, 180);
  const t0 = performance.now();
  for (let f = 0; f < 20; f++) {
    s.begin(BLACK);
    s.view(30000 + f, 15000);
    s.tilemap(TS, big, { wrap: false });
    s.render();
  }
  const ms = (performance.now() - t0) / 20;
  const tx = Math.floor((30019 + 5) / 8),
    ty = Math.floor((15000 + 7) / 8);
  eq(
    px(s, 5, 7),
    [RED, rgba(0, 255, 0), rgba(0, 0, 255)][(ty * W + tx) % 3],
    'the right tile far into the map',
  );
  ok(ms < 20, `a 4096x2048-tile map draws in ${ms.toFixed(2)} ms a frame`);
}

// ---- tileAt / setTile ----
{
  const m = tileMap(4, 3, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  eq([tileAt(m, 0, 0), tileAt(m, 3, 2), tileAt(m, 1, 1)], [1, 12, 6]);
  eq([tileAt(m, -1, 0), tileAt(m, 4, 0), tileAt(m, 0, 3)], [0, 0, 0], 'outside: empty');
  eq(
    [tileAt(m, -1, 0, true), tileAt(m, 4, 3, true), tileAt(m, -5, -4, true)],
    [4, 1, 12],
    'wrapping like the drawn map',
  );
  setTile(m, 2, 1, 99);
  eq(tileAt(m, 2, 1), 99);
  throws(() => setTile(m, 4, 0, 1), /tile x/);
  throws(() => setTile(m, 0, 0, 70000), /tile/);
  throws(() => tileAt(m, 0.5, 0), /tile x/);
}

// ---- Camera2d ----
{
  throws(() => camera2d(0, 10), /camera width/);
  throws(() => camera2d(10, 10, 0.5), /camera x/);
  const c = camera2d(100, 60);
  eq(c, { x: 0, y: 0, width: 100, height: 60 });
  ok(followCamera(c, 500, 300) === c, 'changes and returns the camera');
  eq([c.x, c.y], [450, 270], 'default: the target centred');
  // Dead zone: no movement inside, then just enough to bring the target back to its edge.
  const d = camera2d(100, 60);
  const zone = { x: 40, y: 20, w: 20, h: 20 };
  followCamera(d, 55, 35, { deadZone: zone });
  eq([d.x, d.y], [0, 0], 'inside the dead zone');
  followCamera(d, 70, 10, { deadZone: zone });
  eq([d.x, d.y], [10, -10], 'past the right and top edges');
  followCamera(d, 45, 40, { deadZone: zone });
  eq([d.x, d.y], [5, 0], 'back past the left edge; inside vertically');
  // Lerp: a share per call, at least a pixel, and it arrives exactly.
  const l = camera2d(100, 60);
  followCamera(l, 1050, 30, { lerp: 64 });
  eq(l.x, 250, 'a quarter of 1000');
  let calls = 1;
  while (l.x !== 1000 && calls < 100) (followCamera(l, 1050, 30, { lerp: 64 }), calls++);
  eq(l.x, 1000, `arrives (in ${calls} calls)`);
  ok(calls < 40);
  const back = camera2d(100, 60, 1000, 0);
  followCamera(back, 49, 30, { lerp: 1 });
  eq(back.x, 997, 'lerp 1: -1001 * 1 / 256 truncates to -3');
  followCamera(back, 49, 30, { lerp: 256 });
  eq(back.x, -1);
  const near = camera2d(100, 60, 0, 0);
  followCamera(near, 53, 30, { lerp: 1 });
  eq(near.x, 1, 'at least one pixel while not there (3 * 1 / 256 = 0)');
  const nearBack = camera2d(100, 60, 10, 0);
  followCamera(nearBack, 57, 30, { lerp: 1 });
  eq(nearBack.x, 9, 'and toward negative');
  throws(() => followCamera(back, 0, 0, { lerp: 0 }), /lerp/);
  throws(
    () => followCamera(back, 0, 0, { deadZone: { x: 0, y: 0, w: -1, h: 0 } }),
    /dead zone width/,
  );
  // Bounds: the view stays in the world; a smaller world is centred.
  const b = camera2d(100, 60);
  const world = { x: 0, y: 0, w: 1000, h: 40 };
  followCamera(b, 10, 10, { bounds: world });
  eq([b.x, b.y], [0, -10], 'clamped at the left; a 40-high world in a 60-high view is centred');
  followCamera(b, 2000, 10, { bounds: world });
  eq(b.x, 900, 'clamped at the right');
  eq(clampCamera(camera2d(100, 60, -50, 500), { x: -20, y: 0, w: 400, h: 300 }), {
    x: -20,
    y: 240,
    width: 100,
    height: 60,
  });
  throws(() => clampCamera(b, { x: 0, y: 0, w: 1.5, h: 1 }), /bounds width/);
  // parallax
  eq(
    [parallax(100, 128), parallax(-3, 128), parallax(7, 256), parallax(7, 0), parallax(10, -256)],
    [50, -2, 7, 0, -10],
  );
  throws(() => parallax(1, 5000), /factor/);
}

// ---- a replayed game with a camera in its state ----
{
  const sky = tileMap(4, 1, [1, 2, 3, 2]);
  const ground = tileMap(64, 4);
  for (let x = 0; x < 64; x++) ground.tiles[3 * 64 + x] = 1 + (x % 3);
  const Game = {
    init: () => ({ x: 20, y: 20, t: 0, camera: camera2d(64, 32) }),
    step(s, input) {
      s.t++;
      s.x = Math.max(0, Math.min(500, s.x + (input & 1 ? 3 : 0) - (input & 2 ? 2 : 0)));
      s.y = 20 + (s.t % 7);
      followCamera(s.camera, s.x, s.y, {
        deadZone: { x: 20, y: 8, w: 16, h: 16 },
        bounds: { x: 0, y: 0, w: 512, h: 32 },
        lerp: 96,
      });
      return [];
    },
    present(s, _e, stage) {
      stage.begin(rgba(0, 0, 40));
      stage.view(s.camera.x, s.camera.y);
      stage.tilemap(TS, sky, { parallax: 64 });
      stage.tilemap(TS, ground, { wrap: false, layer: 1 });
      if (stage.visible(s.x, s.y, 1, 1)) stage.image(DOT.frame(), s.x, s.y, { layer: 2 });
    },
    snapshot: (s) => structuredClone(s),
    restore: (d) => structuredClone(d),
  };
  const session = (inputs) => {
    let i = 0;
    const s = new ReplaySession({
      game: Game,
      output: new Stage(64, 32),
      createOutput: () => new Stage(64, 32),
      seed: 1,
      frameMs: 10,
      readInput: () => inputs[i++ % inputs.length],
      idleInput: 0,
      rewind: { every: 10, keep: 5 },
    });
    let t = 1000;
    const play = (n) => {
      s.pump(t);
      for (let k = 0; k < n; k++) s.pump((t += 10));
    };
    return { s, play };
  };
  const inputs = [1, 1, 1, 1, 0, 2, 1, 1]; // bit 0: right 3 px, bit 1: left 2 px
  const a = session(inputs);
  a.play(120);
  ok(a.s.harness.state.camera.x > 200, `the camera followed (x ${a.s.harness.state.camera.x})`);
  const picture = fnv32(a.s.output.render());
  eq(a.s.verify().divergence, 0, 'the run replays identically');
  a.s.rewind(25);
  const b = session(inputs);
  b.play(95);
  eq(
    fnv32(a.s.output.render()),
    fnv32(b.s.output.render()),
    'after rewind: the picture of frame 95',
  );
  ok(fnv32(b.s.output.render()) !== picture);
}

console.log(`render2d camera: ${checks} checks`);
