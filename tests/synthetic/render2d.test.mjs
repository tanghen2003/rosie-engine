// render2d: Stage commands, exact transforms, clipping, tilemaps, text, golden pictures and
// replay (rewind / loadState present again, so the picture follows the state).
import assert from 'node:assert/strict';
import { fnv32, ReplaySession } from '@rosie-engine/core';
import {
  Stage,
  Image2d,
  BitmapFont,
  rgba,
  tileset,
  tileMap,
  STAGE_MAX_WIDTH,
  STAGE_MAX_HEIGHT,
} from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, m) => (assert.throws(f, m), checks++);

const BLACK = rgba(0, 0, 0);
const px = (stage, x, y) => {
  const b = stage.render();
  const o = (y * stage.width + x) * 4;
  return rgba(b[o], b[o + 1], b[o + 2], b[o + 3]);
};
const hash = (stage) => fnv32(stage.render());

// A 16x16 image where every pixel differs; opaque.
const TEST = new Image2d(16, 16);
for (let i = 0; i < 256; i++) TEST.pixels[i] = rgba(i, (i * 7) & 255, (i * 13) & 255);
const FRAME = TEST.frame();
const draw = (opts, size = 64, x = 24, y = 24) => {
  const s = new Stage(size, size);
  s.begin(BLACK);
  s.image(FRAME, x, y, opts);
  s.render();
  return s;
};
const same = (a, b) => a.render().every((v, i) => v === b.render()[i]);

// ---- images, frames, tilesets, maps ----
{
  eq(rgba(1, 2, 3, 4), 0x04030201, 'packed RGBA, red in the low byte');
  throws(() => rgba(256, 0, 0), /red/);
  throws(() => rgba(0, 0, 0, 1.5), /alpha/);
  throws(() => new Image2d(0, 4), /image width/);
  throws(() => new Image2d(4, 4, new Uint32Array(3)), /pixels/);
  const img = Image2d.fromRgba(2, 1, [1, 2, 3, 4, 5, 6, 7, 8]);
  eq([img.get(0, 0), img.get(1, 0)], [rgba(1, 2, 3, 4), rgba(5, 6, 7, 8)], 'fromRgba');
  throws(() => Image2d.fromRgba(2, 1, [1, 2, 3]), /bytes/);
  img.set(1, 0, rgba(9, 9, 9));
  eq(img.get(1, 0), rgba(9, 9, 9));
  throws(() => img.get(2, 0), /x/);
  throws(() => img.set(0, 0, -1), /color/);
  eq(
    TEST.frame(4, 8),
    { image: TEST, sx: 4, sy: 8, w: 12, h: 8 },
    'frame defaults to the rest of the image',
  );
  throws(() => TEST.frame(8, 0, 9, 1), /frame width/);
  const cells = TEST.frames(8, 8);
  eq(cells.length, 4);
  eq([cells[3].sx, cells[3].sy], [8, 8], 'row by row');
  eq(TEST.frames(8, 8, 3).length, 3);
  throws(() => TEST.frames(8, 8, 5), /frame count/);

  const ts = tileset(TEST, 8);
  eq([ts.columns, ts.count, ts.opaque], [2, 4, true]);
  const holes = new Image2d(16, 16, TEST.pixels.slice());
  holes.set(15, 15, 0);
  eq(tileset(holes, 8).opaque, false, 'one transparent pixel makes the tileset cutout');
  throws(() => tileset(TEST, 17), /tile size/);
  eq(tileMap(2, 1, [3, 0]).tiles, Uint16Array.of(3, 0));
  eq(tileMap(3, 2).tiles.length, 6);
  throws(() => tileMap(2, 2, [1]), /map tiles/);
  throws(() => tileMap(1, 1, [70000]), /tile/);
}

// ---- stage basics ----
{
  eq([STAGE_MAX_WIDTH, STAGE_MAX_HEIGHT], [1280, 720]);
  throws(() => new Stage(1281, 720), /stage width/);
  throws(() => new Stage(1280, 721), /stage height/);
  const s = new Stage(4, 3);
  eq(s.render().length, 4 * 3 * 4, 'RGBA bytes');
  eq(px(s, 0, 0), BLACK, 'black before the first frame');
  throws(() => s.rect(0, 0, 1, 1, BLACK), /begin/);
  s.begin(rgba(10, 20, 30, 0));
  eq(px(s, 3, 2), rgba(10, 20, 30), 'background is opaque');
  const first = s.render();
  ok(s.render() === first, 'render without new commands returns the same picture');
  throws(() => s.image(FRAME, 0, 0), /begin/, 'a frame needs begin() again after render');
  throws(
    () => s.text(new BitmapFont(TEST, { width: 8, height: 8, chars: 'ab' }), '', 0, 0),
    /begin/,
  );
  s.begin();
  throws(() => s.image(FRAME, 0.5, 0), /x/);
  throws(() => s.image(FRAME, 0, 0, { alpha: 17 }), /alpha/);
  throws(() => s.image(FRAME, 0, 0, { scale: 0 }), /scale/);
  throws(() => s.image(FRAME, 0, 0, { layer: 1e6 }), /layer/);
  throws(() => s.image(FRAME, 0, 0, { tint: -1 }), /color/);
  throws(() => s.rect(0, 0, -1, 1, BLACK), /width/);
  s.rect(0, 0, 1, 1, BLACK);
  eq(s.commands, 1);
  s.begin();
  eq(s.commands, 0, 'begin forgets the previous commands');
  // Byte order is canvas ImageData order.
  s.rect(0, 0, 4, 3, rgba(1, 2, 3));
  eq(Array.from(s.render().slice(0, 4)), [1, 2, 3, 255]);
}

// ---- exact transforms ----
{
  const plain = draw({});
  const at = (st, x, y) => px(st, x, y);
  eq(at(plain, 24, 24), TEST.get(0, 0));
  eq(at(plain, 39, 39), TEST.get(15, 15));
  ok(
    same(draw({ flipX: true, flipY: true }), draw({ angle: 2048 })),
    '180 degrees = flipX + flipY',
  );
  ok(same(draw({}), draw({ angle: 4096 })), 'a full turn = no turn');
  ok(same(draw({}), draw({ angle: -4096 * 3 })), 'negative angles wrap');
  const turned = draw({ angle: 1024 });
  let transpose = true;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      if (at(turned, 24 + 15 - y, 24 + x) !== TEST.get(x, y)) transpose = false;
  ok(transpose, '90 degrees clockwise is a transpose');
  const big = draw({ scale: 512 });
  let up = true;
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++)
      if (at(big, 16 + x, 16 + y) !== TEST.get(x >> 1, y >> 1)) up = false;
  ok(up, 'scale 512 is a 2x2 upscale about the centre');
  eq(at(big, 15, 15), BLACK, 'nothing outside the scaled frame');
  const flippedTurn = draw({ angle: 2048, flipX: true });
  eq(at(flippedTurn, 24, 24), TEST.get(0, 15), 'flips apply to the turned frame');
  const half = draw({ alpha: 8 });
  const p = at(half, 30, 30),
    q = TEST.get(6, 6);
  eq(
    [p & 255, (p >>> 8) & 255, (p >>> 16) & 255],
    [(q & 255) >> 1, ((q >>> 8) & 255) >> 1, ((q >>> 16) & 255) >> 1],
    'alpha 8 over black halves',
  );
  ok(same(draw({ tint: rgba(255, 255, 255) }), draw({})), 'a white tint changes nothing');
  eq(at(draw({ tint: rgba(0, 255, 0) }), 30, 30) & 0xff00ff, 0, 'a green tint keeps only green');
  eq(
    at(draw({ tint: rgba(0, 255, 0), angle: 4 }), 31, 31) & 0xff00ff,
    0,
    'tint on the turned path',
  );
  eq(at(draw({ alpha: 0 }), 30, 30), BLACK, 'alpha 0 draws nothing');
  eq(at(draw({ alpha: 8, angle: 8 }), 31, 31) >>> 24, 255, 'blending keeps the picture opaque');
  // Partly or wholly off the picture.
  eq(at(draw({}, 64, -8, -8), 0, 0), TEST.get(8, 8), 'clipped at the top-left');
  ok(same(draw({}, 64, 70, 70), draw({}, 64, -40, -40)), 'off screen draws nothing');
  ok(
    same(draw({ angle: 300 }, 64, 200, 200), draw({}, 64, -40, -40)),
    'turned off screen draws nothing',
  );
}

// ---- soft alpha ----
{
  const glow = new Image2d(2, 1);
  glow.set(0, 0, rgba(255, 255, 255, 128));
  glow.set(1, 0, rgba(255, 255, 255, 0));
  const s = new Stage(2, 1);
  s.begin(BLACK);
  s.image(glow.frame(), 0, 0);
  eq(px(s, 0, 0), rgba(128, 128, 128), 'per-pixel alpha 128 of white over black');
  eq(px(s, 1, 0), BLACK, 'alpha 0 is skipped');
  s.begin(BLACK);
  s.image(glow.frame(), 0, 0, { alpha: 8 });
  eq(px(s, 0, 0), rgba(63, 63, 63), 'image alpha times pixel alpha (255 * 64 / 256, rounded down)');
}

// ---- order, layers, clip ----
{
  const s = new Stage(8, 8);
  const red = rgba(255, 0, 0),
    blue = rgba(0, 0, 255),
    green = rgba(0, 255, 0);
  s.begin(BLACK);
  s.rect(0, 0, 8, 8, red, { layer: 1 });
  s.rect(0, 0, 8, 8, blue, { layer: 0 });
  s.rect(2, 2, 2, 2, green, { layer: 1 });
  eq([px(s, 0, 0), px(s, 2, 2)], [red, green], 'layer 1 over layer 0; same layer in order added');
  s.begin(BLACK);
  s.clip(2, 2, 3, 3);
  s.rect(0, 0, 8, 8, red);
  s.clip();
  s.rect(7, 7, 1, 1, blue);
  eq(
    [px(s, 1, 1), px(s, 2, 2), px(s, 4, 4), px(s, 5, 5), px(s, 7, 7)],
    [BLACK, red, red, BLACK, blue],
    'clip then reset',
  );
  s.begin(BLACK);
  s.clip(-5, -5, 7, 7);
  s.image(FRAME, -4, -4);
  s.line(0, 0, 7, 7, red);
  eq([px(s, 1, 1), px(s, 2, 2)], [red, BLACK], 'clip is cut to the picture');
  eq(px(s, 0, 0), red, 'the line is drawn after the image');
  s.begin(BLACK);
  s.clip(20, 20, 4, 4);
  s.rect(0, 0, 8, 8, red);
  s.image(FRAME, 0, 0);
  s.image(FRAME, 0, 0, { angle: 9 });
  s.tilemap(tileset(TEST, 8), tileMap(1, 1, [1]));
  eq(px(s, 0, 0), BLACK, 'an empty clip draws nothing');
  s.begin();
  throws(() => s.clip(0, 0, -1, 1), /clip width/);
  throws(() => s.clip(0), /clip y/);
}

// ---- rect and line ----
{
  const s = new Stage(8, 8);
  const white = rgba(255, 255, 255);
  s.begin(BLACK);
  s.rect(1, 1, 2, 2, rgba(255, 255, 255, 0));
  eq(px(s, 1, 1), white, "a rect ignores its color's alpha");
  s.begin(BLACK);
  s.rect(0, 0, 8, 8, white, { alpha: 4 });
  s.rect(0, 0, 8, 8, white, { alpha: 0 });
  eq(
    px(s, 0, 0),
    rgba(63, 63, 63),
    'rect alpha 4 (255 * 64 / 256, rounded down); alpha 0 draws nothing',
  );
  const lit = (st) => {
    let n = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (px(st, x, y) !== BLACK) n++;
    return n;
  };
  s.begin(BLACK);
  s.line(7, 3, 0, 3, white);
  eq(lit(s), 8, 'horizontal line, both ends');
  s.begin(BLACK);
  s.line(2, 0, 2, 7, white);
  eq(lit(s), 8, 'vertical line');
  s.begin(BLACK);
  s.line(0, 0, 7, 7, white);
  eq([lit(s), px(s, 3, 3)], [8, white], 'diagonal');
  s.begin(BLACK);
  s.line(0, 0, 7, 2, white);
  eq([lit(s), px(s, 0, 0), px(s, 7, 2)], [8, white, white], 'shallow line: one pixel per column');
  s.begin(BLACK);
  s.line(3, 3, 3, 3, white);
  eq(lit(s), 1, 'a point');
  s.begin(BLACK);
  s.line(-10, 4, 20, 4, white, { alpha: 8 });
  eq([lit(s), px(s, 0, 4)], [8, rgba(127, 127, 127)], 'clipped, blended');
  s.begin(BLACK);
  s.line(0, 0, 7, 7, white, { alpha: 0 });
  eq(lit(s), 0, 'line alpha 0');
}

// ---- tilemaps ----
{
  const ts = tileset(TEST, 8); // tiles 1..4 are the four 8x8 quarters
  const map = tileMap(2, 2, [1, 2, 3, 4]);
  const s = new Stage(16, 16);
  s.begin(BLACK);
  s.tilemap(ts, map);
  let whole = true;
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) if (px(s, x, y) !== TEST.get(x, y)) whole = false;
  ok(whole, 'a 2x2 map of the quarters is the image');
  s.begin(BLACK);
  s.tilemap(ts, map, { scrollX: 3, scrollY: -5 });
  eq(px(s, 0, 0), TEST.get(3, 11), 'scrolled, wrapping (negative too)');
  eq(px(s, 15, 15), TEST.get(2, 10), 'wraps on the far side');
  s.begin(BLACK);
  s.tilemap(ts, tileMap(2, 1, [0, 9]));
  eq([px(s, 0, 0), px(s, 8, 0)], [BLACK, BLACK], 'tile 0 is empty; past the tileset draws nothing');
  // A cutout tileset: transparent and half-transparent pixels.
  const cut = new Image2d(2, 2);
  cut.set(0, 0, rgba(255, 0, 0));
  cut.set(1, 0, rgba(255, 255, 255, 128));
  const cts = tileset(cut, 2);
  eq(cts.opaque, false);
  s.begin(rgba(0, 0, 255));
  s.tilemap(cts, tileMap(1, 1, [1]));
  eq(
    [px(s, 0, 0), px(s, 1, 0), px(s, 0, 1)],
    [rgba(255, 0, 0), rgba(128, 128, 255), rgba(0, 0, 255)],
    'cutout tiles',
  );
}

// ---- text ----
{
  // A 4x2-cell font of 2x2 glyphs: 'A' is red, 'B' green.
  const img = new Image2d(8, 4);
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 2; x++) {
      img.set(x, y, rgba(255, 0, 0));
      img.set(2 + x, y, rgba(0, 255, 0));
    }
  const font = new BitmapFont(img, { width: 2, height: 2, chars: 'AB', advance: 3, lineHeight: 4 });
  eq(font.measure('AB\nA'), { width: 6, height: 6 });
  ok(font.glyph('A') && !font.glyph('Z'));
  const s = new Stage(12, 8);
  s.begin(BLACK);
  eq(s.text(font, 'AZB\nB', 1, 1), 9, 'returns the widest line');
  eq(
    [px(s, 1, 1), px(s, 4, 1), px(s, 7, 1), px(s, 1, 5)],
    [rgba(255, 0, 0), BLACK, rgba(0, 255, 0), rgba(0, 255, 0)],
    'unknown characters advance; newline',
  );
  s.begin(BLACK);
  s.text(font, 'A', 0, 0, { tint: rgba(0, 0, 0), layer: 2 });
  s.rect(0, 0, 1, 1, rgba(0, 0, 255), { layer: 1 });
  eq(px(s, 0, 0), BLACK, 'text options: tint and layer');
  throws(() => new BitmapFont(img, { width: 2, height: 2, chars: 'ABCDEFGHI' }), /cells/);
  throws(() => new BitmapFont(img, { width: 9, height: 2, chars: 'A' }), /glyph width/);
  eq(
    new BitmapFont(img, { width: 2, height: 2, chars: 'AA' }).glyph('A').sx,
    0,
    'first cell wins for a repeated character',
  );
}

// ---- golden pictures: a scene of every command over several frames ----
function scene(stage, f) {
  const ts = tileset(TEST, 8);
  const sheet = TEST.frames(8, 8);
  stage.begin(rgba(16, 20, 40));
  stage.tilemap(ts, tileMap(4, 3, [1, 2, 3, 4, 4, 3, 2, 1, 0, 1, 0, 2]), {
    scrollX: f * 3,
    scrollY: f,
  });
  for (let i = 0; i < 12; i++) {
    const x = (i * 37 + f * (i + 1)) % 140,
      y = (i * 23 + f * 2) % 90;
    stage.image(sheet[i & 3], x, y, {
      flipX: i % 2 === 1,
      alpha: i % 3 === 0 ? 10 : 16,
      angle: i % 4 === 0 ? f * 40 * (i + 1) : 0,
      scale: i % 4 === 0 ? 192 + ((f * 9 + i) % 192) : 256,
      tint: i % 5 === 0 ? rgba(255, 180, 120) : undefined,
      layer: i % 2,
    });
  }
  stage.rect(0, 0, 160, 10, rgba(0, 0, 0), { alpha: 10, layer: 5 });
  stage.line(0, 99, 159, 99 - (f % 40), rgba(255, 255, 0), { layer: 5 });
  stage.clip(100, 0, 60, 100);
  stage.image(TEST.frame(), 120 - (f % 30), 40, { angle: f * 64, scale: 384, layer: 6 });
}
{
  const s = new Stage(160, 100);
  const hashes = [];
  for (const f of [0, 7, 31, 90]) {
    scene(s, f);
    hashes.push(hash(s));
  }
  eq(hashes, ['9807b315', 'e1d8c414', '8da28936', '6f3feb45'], 'golden picture hashes');
  // Frame 31 drawn on its own is the same picture: no state between frames.
  const t = new Stage(160, 100);
  scene(t, 31);
  eq(hash(t), hashes[2]);
}

// ---- replay: rewind and loadState present again ----
{
  const Game = {
    init: () => ({ x: 10, t: 0 }),
    step(s, input) {
      s.t++;
      s.x = (s.x + input) % 150;
      return [];
    },
    present(s, _e, stage) {
      stage.begin(rgba(0, 0, 32));
      stage.image(FRAME, s.x, 20, { angle: s.t * 100 });
      stage.text(
        new BitmapFont(TEST, { width: 8, height: 8, chars: '0123' }),
        String(s.t % 4),
        0,
        0,
      );
    },
    snapshot: (s) => ({ ...s }),
    restore: (d) => ({ ...d }),
  };
  const session = () => {
    const s = new ReplaySession({
      game: Game,
      output: new Stage(160, 64),
      createOutput: () => new Stage(160, 64),
      seed: 1,
      frameMs: 10,
      readInput: () => 3,
      idleInput: 0,
      rewind: { every: 5, keep: 4 },
    });
    let t = 1000;
    const play = (n) => {
      s.pump(t);
      for (let i = 0; i < n; i++) s.pump((t += 10));
    };
    return { s, play };
  };
  const reference = (frames) => {
    const { s, play } = session();
    play(frames);
    return hash(s.output);
  };
  const { s, play } = session();
  play(17);
  ok(s.output.commands <= 2, 'commands are per frame, not accumulated');
  eq(s.rewind(6), 6);
  eq(hash(s.output), reference(11), 'after rewind the picture is the rewound frame');
  const save = JSON.parse(JSON.stringify(s.saveState()));
  const { s: other, play: playOther } = session();
  playOther(3);
  ok(other.loadState(save));
  eq(hash(other.output), reference(11), 'after loadState the picture is the saved frame');
  playOther(4);
  eq(hash(other.output), reference(15), 'and play continues from there');
}

console.log(`render2d: ${checks} checks`);
