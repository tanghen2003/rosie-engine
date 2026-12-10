// Synthetic tests for the wide SNES picture: VirtualSnesPpu/SnesConsole `width`, the tenth
// sprite X bit, numeric sprite limits, snapshots, Mode 7 and the perspective helper.
// Tiles and colors are made up for the test.
import assert from 'node:assert/strict';
import {
  SnesConsole,
  VirtualSnesPpu,
  SNES_HEIGHT,
  SNES_MIN_WIDTH,
  SNES_MAX_WIDTH,
  LAYER,
  encodeTile,
  mapEntry,
  rgb15,
  mode7Words,
  mode7Perspective,
} from '@rosie-engine/snes';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const throws = (fn, msg) => {
  assert.throws(fn, RangeError, msg);
  checks++;
};
const solid = (c) => new Array(64).fill(c);
const RED = rgb15(248, 0, 0),
  WHITE = rgb15(248, 248, 248),
  GREY = rgb15(64, 64, 64);
const MAP = 0x0000,
  CHARS = 0x1000,
  OBJ_CHARS = 0x4000;

function setup(width) {
  const c = new SnesConsole({ width });
  const p = c.ppu;
  p.mode = 1;
  p.mainScreen = LAYER.BG1 | LAYER.OBJ;
  Object.assign(p.bg[0], { tilemap: MAP, chars: CHARS, mapSize: 1 }); // 64x32 map
  p.obj.chars = OBJ_CHARS;
  p.obj.size = 0; // 8 / 16
  p.writeVram(CHARS + 16, encodeTile(solid(1), 4));
  p.writeVram(OBJ_CHARS, encodeTile(solid(1), 4));
  p.writeCgram(0, [GREY, RED]);
  p.writeCgram(128, [0, WHITE]);
  return c;
}
function frame(c, options = {}) {
  const colors = new Uint16Array(c.width * SNES_HEIGHT);
  c.renderer.render(c.ppu, c.frame, { ...options, colors, spriteLimit: c.spriteLimit });
  return (x, y) => colors[y * c.width + x];
}

// Width validation ----------------------------------------------------------------
eq([SNES_MIN_WIDTH, SNES_MAX_WIDTH], [256, 432]);
eq([new VirtualSnesPpu().width, new VirtualSnesPpu().wide], [256, false]);
for (const w of [255, 433, 300.5, NaN])
  throws(() => new VirtualSnesPpu({ width: w }), `width ${w} refused`);
eq(new SnesConsole({ width: 398 }).ppu.width, 398);

// Backgrounds show more of a 64-wide map ------------------------------------------------
{
  const c = setup(398);
  eq([c.width, c.height, c.frame.length], [398, 224, 398 * 224 * 4]);
  c.ppu.setMapEntry(0, 40, 0, mapEntry(1)); // x 320..327
  let at = frame(c);
  eq([at(319, 0), at(320, 0), at(327, 7)], [GREY, RED, RED], 'tile past x 255 drawn');
  c.ppu.setMapEntry(0, 49, 0, mapEntry(1)); // x 392..399: only 392..397 on screen
  at = frame(c);
  eq([at(391, 0), at(392, 0), at(397, 0)], [GREY, RED, RED], 'partial last column');
  c.ppu.bg[0].scrollX = 200;
  eq(frame(c)(120, 0), RED, 'scroll moves the wide view');
  // Mosaic copies across the whole width.
  c.ppu.bg[0].scrollX = 0;
  c.ppu.bg[0].mosaic = true;
  c.ppu.mosaicSize = 16;
  at = frame(c);
  eq([at(320, 0), at(335, 15)], [RED, RED], 'mosaic block past x 255');
}

// Sprite X keeps ten bits on a wide picture -----------------------------------------
{
  const c = setup(432);
  c.ppu.setSprites([
    { x: 300, y: 20, tile: 0 },
    { x: 428, y: 40, tile: 0 },
    { x: -4, y: 60, tile: 0 },
    { x: 500, y: 80, tile: 0 },
  ]);
  eq(
    [0, 1, 2, 3].map((i) => c.ppu.sprite(i).x),
    [300, 428, -4, 500],
  );
  eq(c.ppu.sprite(4).x, -256, 'unused sprites stay parked at x = -256');
  const at = frame(c);
  eq([at(299, 20), at(300, 20), at(307, 27)], [GREY, WHITE, WHITE], 'sprite past x 255');
  eq([at(427, 40), at(428, 40), at(431, 40)], [GREY, WHITE, WHITE], 'clipped at the right');
  eq([at(0, 60), at(3, 60), at(4, 60)], [WHITE, WHITE, GREY], 'slides in from the left');
  eq(at(256 - 4, 60), GREY, 'a negative X does not wrap to the right');
  // A raw OAM image holds nine bits: positions are sign-extended, as at width 256.
  const raw = new VirtualSnesPpu();
  raw.setSprites([
    { x: -8, y: 0, tile: 0 },
    { x: 200, y: 0, tile: 0 },
  ]);
  c.ppu.setOamBytes(raw.oam);
  eq([c.ppu.sprite(0).x, c.ppu.sprite(1).x, c.ppu.sprite(2).x], [-8, 200, -256]);
}
{
  // Width 256 keeps hardware behaviour: nine bits, so 300 wraps to -212 (off screen).
  const c = setup(256);
  c.ppu.setSprites([{ x: 300, y: 20, tile: 0 }]);
  eq([c.ppu.sprite(0).x, frame(c)(44, 20)], [-212, GREY]);
}

// Sprite limits ----------------------------------------------------------------------
{
  const c = setup(432);
  c.ppu.setSprites(Array.from({ length: 40 }, (_, i) => ({ x: i * 10, y: 100, tile: 0 })));
  let at = frame(c);
  eq([at(310, 100), at(320, 100)], [WHITE, GREY], 'default 32 per line');
  c.spriteLimit = 40;
  at = frame(c);
  eq([at(390, 100), c.renderer.droppedSprites], [WHITE, 0], '40 per line');
  c.spriteLimit = 36;
  frame(c);
  eq(c.renderer.droppedSprites, 4 * 8, '36 per line drops 4 on each of 8 lines');
  for (const bad of [0, 129, 1.5])
    throws(() => c.renderer.render(c.ppu, c.frame, { spriteLimit: bad }));
}

// Snapshots --------------------------------------------------------------------------
{
  const c = setup(400);
  c.ppu.setSprites([{ x: 350, y: 9, tile: 0 }]);
  c.spriteLimit = 40;
  const snap = c.snapshot();
  eq([snap.ppu.width, snap.ppu.oamXHigh[0], snap.spriteLimit], [400, 0, 40]);
  const copy = new SnesConsole({ width: 400 });
  copy.restore(JSON.parse(JSON.stringify(snap)));
  eq([copy.ppu.sprite(0).x, copy.ppu.sprite(1).x, copy.spriteLimit], [350, -256, 40]);
  throws(() => new SnesConsole().restore(snap), 'wide snapshot into a 256 console');
  throws(
    () => copy.restore({ ...snap, ppu: { ...snap.ppu, width: undefined, oamXHigh: undefined } }),
    'narrow snapshot into a wide console',
  );
  throws(() => copy.restore({ ...snap, spriteLimit: 0 }), 'bad stored sprite limit');
  const plain = new SnesConsole().snapshot();
  eq(['width' in plain.ppu, 'oamXHigh' in plain.ppu], [false, false], 'default shape kept');
}

// Mode 7 -----------------------------------------------------------------------------
{
  const c = new SnesConsole({ width: 320 });
  const p = c.ppu;
  p.mode = 7;
  p.mainScreen = LAYER.BG1;
  const pixels = [...new Array(64).fill(0), ...new Array(64).fill(1), ...new Array(64).fill(2)];
  const map = Array.from({ length: 128 * 128 }, (_, i) => (((i & 127) + (i >> 7)) & 1 ? 2 : 1));
  p.writeVram(0, mode7Words(map, pixels));
  p.writeCgram(0, [GREY, RED, WHITE]);
  let at = frame(c);
  eq([at(304, 0), at(312, 0)], [RED, WHITE], 'identity matrix across the wide picture');
  p.mode7.flipX = true;
  at = frame(c);
  eq([at(319, 0), at(311, 0)], [RED, WHITE], 'flipX mirrors the whole width');
  p.mode7.flipX = false;
  const persp = mode7Perspective({ x: 512, y: 512, angle: 0, height: 32, horizon: 80, width: 320 });
  eq(persp.regs.scrollX, 512 - 160, 'camera in the middle of the wide picture');
  eq(mode7Perspective({ x: 512, y: 512, angle: 0, height: 32, horizon: 80 }).regs.scrollX, 384);
}

console.log(`PASS snes wide picture (${checks} checks)`);
