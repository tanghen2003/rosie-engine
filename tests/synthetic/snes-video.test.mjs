// Synthetic tests for @rosie-engine/snes: tile formats, the tile bank, background layers
// and priority, sprites, color math, brightness, HDMA, mosaic, Mode 7, audio, snapshots.
// All tiles and colors are made up for the test.
import assert from 'node:assert/strict';
import { AudioSync } from '@rosie-engine/core';
import {
  SnesConsole,
  VirtualSnesPpu,
  SnesRenderer,
  SnesTileBank,
  SNES_PAD,
  SNES_BUTTON,
  SNES_WIDTH,
  SNES_HEIGHT,
  LAYER,
  encodeTile,
  decodeTile,
  tilePixel,
  mapEntry,
  readMapEntry,
  sliceTiles,
  rgb15,
  rgb24,
  mixRgb15,
  mode7Words,
  mode7Matrix,
  mode7Perspective,
  voiceMask,
} from '@rosie-engine/snes';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const ok = (c, msg) => {
  assert.ok(c, msg);
  checks++;
};
const solid = (c) => new Array(64).fill(c);
const pattern = (f) => Array.from({ length: 64 }, (_, i) => f(i & 7, i >> 3));

// Colors ---------------------------------------------------------------------
eq(rgb15(255, 0, 0), 31);
eq(rgb15(0, 255, 0), 31 << 5);
eq(rgb15(0, 0, 255), 31 << 10);
eq(rgb24(rgb15(255, 255, 255)), [255, 255, 255]);
eq(rgb24(rgb15(64, 128, 8)), [66, 132, 8]);
eq(mixRgb15(0, 0x7fff, 0), 0);
eq(mixRgb15(0, 0x7fff, 16), 0x7fff);
eq(mixRgb15(0, 31, 8), 16);

// Tile formats ---------------------------------------------------------------
for (const bpp of [2, 4, 8]) {
  const max = (1 << bpp) - 1;
  const px = pattern((x, y) => (x * 3 + y * 5) & max);
  const words = encodeTile(px, bpp);
  eq(words.length, bpp * 4, `${bpp}bpp word count`);
  eq(decodeTile(words, 0, bpp), px, `${bpp}bpp round trip`);
}
// Hardware layout: 2bpp row 0 = plane 0 in the low byte, plane 1 in the high byte.
eq(
  encodeTile(
    pattern((x, y) => (y === 0 && x === 0 ? 3 : 0)),
    2,
  )[0],
  0x8080,
);
eq(
  encodeTile(
    pattern((x, y) => (y === 1 && x === 7 ? 4 : 0)),
    4,
  )[8 + 1],
  0x0001,
);
assert.throws(() => encodeTile(solid(4), 2), RangeError);
assert.throws(() => encodeTile([1, 2], 4), RangeError);

eq(mapEntry(5, { palette: 3, priority: true, hflip: true }), 5 | (3 << 10) | 0x2000 | 0x4000);
eq(readMapEntry(mapEntry(1023, { vflip: true, palette: 7 })), {
  tile: 1023,
  palette: 7,
  priority: false,
  hflip: false,
  vflip: true,
});
assert.throws(() => mapEntry(1024), RangeError);

// Tile bank: duplicates and mirror images are stored once.
{
  const bank = new SnesTileBank(4);
  const arrow = pattern((x, y) => (x === y || x === 0 ? 5 : 0));
  const a = bank.add(arrow);
  eq(a, { tile: 1, hflip: false, vflip: false });
  eq(bank.add(arrow), a, 'exact duplicate');
  eq(bank.add(pattern((x, y) => arrow[y * 8 + 7 - x])), { tile: 1, hflip: true, vflip: false });
  eq(bank.add(pattern((x, y) => arrow[(7 - y) * 8 + x])), { tile: 1, hflip: false, vflip: true });
  eq(bank.add(solid(0)), { tile: 0, hflip: false, vflip: false }, 'blank is tile 0');
  eq(bank.count, 2);
  eq(bank.words().length, 32);
  eq(sliceTiles(new Array(16 * 8).fill(1), 16, 8).length, 2);
}

// A console with two 4bpp BG layers and sprites (mode 1). ------------------------
const BG1_MAP = 0x0000,
  BG2_MAP = 0x0400,
  BG3_MAP = 0x0800,
  BG_CHARS = 0x1000,
  BG3_CHARS = 0x3000,
  OBJ_CHARS = 0x4000;
const RED = rgb15(248, 0, 0),
  GREEN = rgb15(0, 248, 0),
  BLUE = rgb15(0, 0, 248),
  WHITE = rgb15(248, 248, 248),
  GREY = rgb15(64, 64, 64);

function setup() {
  const c = new SnesConsole();
  const p = c.ppu;
  p.mode = 1;
  Object.assign(p.bg[0], { tilemap: BG1_MAP, chars: BG_CHARS });
  Object.assign(p.bg[1], { tilemap: BG2_MAP, chars: BG_CHARS });
  Object.assign(p.bg[2], { tilemap: BG3_MAP, chars: BG3_CHARS });
  p.obj.chars = OBJ_CHARS;
  p.obj.size = 3; // 16 / 32
  // BG tiles: 1 = solid color 1, 2 = left half color 2 (right half transparent).
  p.writeVram(BG_CHARS + 16, encodeTile(solid(1), 4));
  p.writeVram(
    BG_CHARS + 32,
    encodeTile(
      pattern((x) => (x < 4 ? 2 : 0)),
      4,
    ),
  );
  p.writeVram(BG3_CHARS + 8, encodeTile(solid(3), 2));
  // Sprite tile 0..: solid color 1; 16x16 uses 0, 1, 16, 17.
  for (const t of [0, 1, 16, 17]) p.writeVram(OBJ_CHARS + t * 16, encodeTile(solid(1), 4));
  // Palettes: backdrop grey; BG palette 0: 1 red, 2 green; palette 1: 1 blue.
  p.writeCgram(0, [GREY, RED, GREEN]);
  p.writeCgram(16, [0, BLUE]);
  p.writeCgram(3, [WHITE]); // BG3 (2bpp) palette 0 color 3
  p.writeCgram(128, [0, WHITE]); // sprite palette 0
  p.writeCgram(192, [0, rgb15(0, 0, 128)]); // sprite palette 4 (takes part in color math)
  return c;
}
const colors = new Uint16Array(SNES_WIDTH * SNES_HEIGHT);
function frame(c, options = {}) {
  c.renderer.render(c.ppu, c.frame, { ...options, colors, spriteLimit: c.spriteLimit });
  return (x, y) => colors[y * SNES_WIDTH + x];
}

{
  const c = setup();
  eq([c.width, c.height], [256, 224]);
  let at = frame(c);
  eq(at(0, 0), GREY, 'empty map shows the backdrop');
  c.ppu.setMapEntry(0, 0, 0, mapEntry(1));
  c.ppu.setMapEntry(1, 0, 0, mapEntry(1, { palette: 1 }));
  at = frame(c);
  eq(at(3, 3), RED, 'BG1 in front of BG2 at equal tile priority');
  c.ppu.setMapEntry(1, 0, 0, mapEntry(1, { palette: 1, priority: true }));
  eq(frame(c)(3, 3), BLUE, 'BG2 high priority beats BG1 low');
  c.ppu.mainScreen = LAYER.BG1;
  eq(frame(c)(3, 3), RED, 'main screen mask');
  c.ppu.mainScreen = LAYER.BG1 | LAYER.BG2 | LAYER.BG3 | LAYER.OBJ;
  eq(frame(c, { hideLayers: LAYER.BG2 })(3, 3), RED, 'hideLayers');

  // Scroll, wrapping and flips.
  c.ppu.setMapEntry(0, 1, 0, mapEntry(2, { hflip: true }));
  at = frame(c);
  eq([at(8, 0), at(12, 0)], [GREY, GREEN], 'hflip mirrors the half tile');
  c.ppu.bg[0].scrollX = 4;
  c.ppu.bg[1].scrollX = 4;
  at = frame(c);
  eq([at(4, 0), at(8, 0)], [GREY, GREEN], 'horizontal scroll');
  c.ppu.bg[0].scrollX = 256 + 4;
  eq(frame(c)(8, 0), GREEN, 'scroll wraps the 32x32 map');
  c.ppu.bg[0].scrollX = 0;
  c.ppu.bg[1].scrollX = 0;

  // Mode 1 BG3 priority flag: BG3H moves in front of everything.
  c.ppu.setMapEntry(2, 0, 0, mapEntry(1, { priority: true }));
  eq(frame(c)(1, 1), BLUE, 'BG3 high is behind BG2 high normally');
  c.ppu.bg3Priority = true;
  eq(frame(c)(1, 1), WHITE, 'bg3Priority puts BG3 high in front');
  c.ppu.bg3Priority = false;

  // 64x32 maps and big tiles.
  c.ppu.bg[0].mapSize = 1;
  c.ppu.setMapEntry(0, 40, 0, mapEntry(1));
  ok(c.ppu.mapAddress(0, 40, 0) === BG1_MAP + 0x400 + 8, 'second screen of a 64-wide map');
  c.ppu.bg[0].scrollX = 40 * 8;
  eq(
    frame(c, { hideLayers: LAYER.BG2 | LAYER.BG3 })(0, 0),
    RED,
    '64-wide map scrolled to column 40',
  );
  c.ppu.bg[0].scrollX = 0;
  c.ppu.bg[0].mapSize = 0;
  c.ppu.bg[0].bigTiles = true;
  c.ppu.setMapEntry(0, 0, 0, mapEntry(1)); // tiles 1, 2, 17, 18
  at = frame(c, { hideLayers: LAYER.BG2 | LAYER.BG3 });
  eq([at(1, 1), at(9, 1), at(13, 1)], [RED, GREEN, GREY], '16x16 tile: n then n+1');
  c.ppu.bg[0].bigTiles = false;
}

// Sprites ---------------------------------------------------------------------
{
  const c = setup();
  c.ppu.setMapEntry(0, 0, 0, mapEntry(1, { priority: true }));
  c.ppu.setSprites([{ x: 2, y: 2, tile: 0, palette: 0, priority: 1 }]);
  let at = frame(c);
  eq(at(4, 4), RED, 'OBJ1 is behind BG1 high');
  c.ppu.setSprites([{ x: 2, y: 2, tile: 0, palette: 0, priority: 3 }]);
  at = frame(c);
  eq([at(4, 4), at(17, 17), at(18, 18)], [WHITE, WHITE, GREY], 'OBJ3 in front; small = 16x16');
  c.ppu.setSprites([{ x: 100, y: 50, tile: 0, palette: 0, priority: 3, large: true }]);
  at = frame(c);
  eq(
    [at(100 + 31, 50), at(100 + 32, 50)],
    [GREY, GREY],
    '32x32 sprite reads empty tiles as transparent',
  );
  eq(at(100, 50), WHITE);
  // Read back and x wrap.
  c.ppu.setSprites([
    { x: -8, y: 10, tile: 0x123, palette: 5, priority: 2, hflip: true, large: true },
  ]);
  eq(c.ppu.sprite(0), {
    x: -8,
    y: 10,
    tile: 0x123,
    palette: 5,
    priority: 2,
    hflip: true,
    vflip: false,
    large: true,
  });
  eq(c.ppu.sprite(1).x, -256, 'unused sprites are parked at x = -256');
  // Lower OAM index wins even at a lower priority.
  c.ppu.writeCgram(144, [0, GREEN]);
  c.ppu.setSprites([
    { x: 0, y: 100, tile: 0, palette: 1, priority: 0 },
    { x: 0, y: 100, tile: 0, palette: 0, priority: 3 },
  ]);
  eq(frame(c)(4, 104), GREEN, 'lower index wins between sprites');
  // 32 sprites per line.
  const row = Array.from({ length: 40 }, (_, i) => ({ x: (i % 16) * 16, y: 150, tile: 0 }));
  c.ppu.setSprites(row);
  frame(c);
  ok(c.renderer.droppedSprites > 0, 'line limits drop sprites');
  c.spriteLimit = false;
  frame(c);
  eq(c.renderer.droppedSprites, 0, 'limit can be lifted');
}

// Color math, brightness, HDMA, mosaic -------------------------------------------
{
  const c = setup();
  c.ppu.setMapEntry(0, 0, 0, mapEntry(1));
  c.ppu.colorMath.layers = LAYER.BG1;
  c.ppu.fixedColor = rgb15(0, 0, 248);
  eq(frame(c)(0, 0), RED | BLUE, 'add fixed color');
  c.ppu.colorMath.subtract = true;
  c.ppu.fixedColor = rgb15(128, 0, 0);
  eq(frame(c)(0, 0), rgb15(120, 0, 0), 'subtract');
  c.ppu.colorMath.subtract = false;
  c.ppu.colorMath.half = true;
  c.ppu.fixedColor = rgb15(248, 0, 0);
  eq(frame(c)(0, 0), RED, 'half of red + red');
  // Sub screen: BG2 (blue) on the sub screen, averaged with BG1 red on main.
  c.ppu.setMapEntry(1, 0, 0, mapEntry(1, { palette: 1 }));
  c.ppu.mainScreen = LAYER.BG1;
  c.ppu.subScreen = LAYER.BG2;
  c.ppu.colorMath.subScreen = true;
  const at = frame(c);
  eq(at(0, 0), 15 | (15 << 10), 'red/blue blend through the sub screen');
  eq(at(10, 0), GREY, 'backdrop is not in the math layers');
  c.ppu.colorMath.layers = 0;
  c.ppu.brightness = 7;
  eq(frame(c)(0, 0), 15, 'brightness 7 halves');
  c.ppu.forceBlank = true;
  eq(frame(c)(0, 0), 0, 'forced blank');
  c.ppu.forceBlank = false;
  c.ppu.brightness = 15;

  // HDMA: a gradient in CGRAM 0 and a scroll change from line 100.
  c.ppu.mainScreen = LAYER.BG1;
  c.ppu.setMapEntry(0, 0, 13, mapEntry(1));
  c.ppu.setHdma([
    { line: 0, target: 'cgram', index: 0, color: rgb15(0, 0, 8) },
    { line: 50, target: 'cgram', index: 0, color: rgb15(0, 0, 200) },
    { line: 100, target: 'scroll', bg: 0, x: -8, y: 0 },
  ]);
  const h = frame(c);
  eq([h(50, 10), h(50, 60)], [rgb15(0, 0, 8), rgb15(0, 0, 200)], 'HDMA CGRAM gradient');
  eq([h(0, 104), h(8, 104)], [rgb15(0, 0, 200), RED], 'HDMA scroll applies from its line');
  eq(c.ppu.cgram[0], GREY, 'HDMA does not change the PPU');
  assert.throws(
    () =>
      c.ppu.setHdma([
        { line: 5, target: 'brightness', value: 3 },
        { line: 4, target: 'brightness', value: 3 },
      ]),
    RangeError,
  );
  c.ppu.setHdma([]);

  // Mosaic: 4x4 blocks take their top-left pixel.
  c.ppu.setMapEntry(0, 0, 0, mapEntry(2));
  c.ppu.bg[0].mosaic = true;
  c.ppu.mosaicSize = 8;
  const m = frame(c);
  eq([m(0, 0), m(7, 7)], [GREEN, GREEN], 'mosaic block');
  c.ppu.bg[0].mosaic = false;
}

// Mode 7 ------------------------------------------------------------------------
{
  const c = new SnesConsole();
  const p = c.ppu;
  p.mode = 7;
  p.mainScreen = LAYER.BG1;
  // Tile 1 = color 1, tile 2 = color 2; map: a checkerboard of 1 and 2.
  const pixels = [...new Array(64).fill(0), ...new Array(64).fill(1), ...new Array(64).fill(2)];
  const map = Array.from({ length: 128 * 128 }, (_, i) => (((i & 127) + (i >> 7)) & 1 ? 2 : 1));
  p.writeVram(0, mode7Words(map, pixels));
  p.writeCgram(0, [GREY, RED, GREEN]);
  let at = frame(c);
  eq([at(0, 0), at(8, 0), at(8, 8)], [RED, GREEN, RED], 'identity matrix shows the plane');
  Object.assign(p.mode7, mode7Matrix(0, 512));
  at = frame(c);
  eq([at(15, 0), at(16, 0)], [RED, GREEN], 'zoom 2x doubles the tiles');
  Object.assign(p.mode7, mode7Matrix(1024)); // a quarter turn
  ok(Math.abs(p.mode7.a) <= 1 && p.mode7.b === 256 && p.mode7.c === -256, 'quarter-turn matrix');
  Object.assign(p.mode7, { a: 256, b: 0, c: 0, d: 256, scrollX: -16, wrap: 'clear' });
  at = frame(c);
  eq([at(0, 0), at(16, 0)], [GREY, RED], 'clear wrap shows the backdrop outside the plane');
  p.mode7.wrap = 'tile0';
  eq(frame(c)(0, 0), GREY, 'tile0 outside (tile 0 is color 0)');
  p.mode7.wrap = 'repeat';
  eq(frame(c)(0, 0), RED, 'repeat wraps the plane');
  p.mode7.scrollX = 0;
  const persp = mode7Perspective({ x: 512, y: 512, angle: 0, height: 32, horizon: 80 });
  eq(persp.hdma.length, SNES_HEIGHT - 81);
  eq(persp.hdma[0].line, 81);
  ok(
    persp.hdma.every((w, i, a) => i === 0 || Math.abs(w.a) <= Math.abs(a[i - 1].a)),
    'nearer lines zoom in',
  );
  Object.assign(p.mode7, persp.regs);
  p.setHdma([
    { line: 0, target: 'mainScreen', mask: 0 },
    { line: 81, target: 'mainScreen', mask: LAYER.BG1 },
    ...persp.hdma,
  ]);
  at = frame(c);
  eq(at(10, 10), GREY, 'sky above the horizon');
  ok(at(10, 200) === RED || at(10, 200) === GREEN, 'floor below the horizon');
}

// Audio and snapshots ---------------------------------------------------------------
{
  const c = setup();
  c.audio.playMusic('field');
  ok(c.audio.playSfx({ id: 'hit', priority: 1, frames: 3 }), 'sfx accepted');
  eq(c.audio.mutedChannels, voiceMask([6, 7]), 'default sfx voices');
  ok(!c.audio.playSfx({ id: 'step', priority: 0, frames: 3 }), 'lower priority refused');
  const sent = [];
  const sink = {
    startMusic: (t, s) => sent.push(['start', t, s]),
    stopMusic: () => sent.push(['stop']),
    playSfx: (id) => sent.push(['sfx', id]),
    stopSfx: () => sent.push(['stopSfx']),
    setMutedChannels: (m) => sent.push(['mute', m]),
  };
  const sync = new AudioSync(sink, 60);
  sync.apply(c.audio);
  for (let i = 0; i < 4; i++) {
    c.audio.tick();
    sync.apply(c.audio);
  }
  eq(sent, [['start', 'field', 0], ['sfx', 'hit'], ['mute', 0xc0], ['stopSfx'], ['mute', 0]]);

  c.ppu.setMapEntry(0, 0, 0, mapEntry(1));
  c.ppu.setSprites([{ x: 5, y: 5, tile: 0 }]);
  c.ppu.setHdma([{ line: 10, target: 'fixedColor', color: 5 }]);
  const before = Array.from(c.render());
  const snap = JSON.parse(JSON.stringify(c.snapshot()));
  const d = new SnesConsole();
  d.restore(snap);
  eq(Array.from(d.render()), before, 'restored console renders the same frame');
  eq(d.audio.music, c.audio.music);
  assert.throws(() => d.restore({ ...snap, version: 99 }), RangeError);
}

// Controller --------------------------------------------------------------------------
eq(SNES_PAD.names.length, 12);
ok(SNES_PAD.pressed({ held: SNES_BUTTON.A, edges: [{ button: SNES_BUTTON.A, down: true }] }, 'A'));
eq(SNES_PAD.namesOf(SNES_BUTTON.L | SNES_BUTTON.R), ['L', 'R']);

// The renderer can be used on its own (debug views).
{
  const r = new SnesRenderer();
  const p = new VirtualSnesPpu();
  const out = new Uint8ClampedArray(SNES_WIDTH * SNES_HEIGHT * 4 + 1).subarray(1);
  r.render(p, out);
  eq([out[0], out[1], out[2], out[3]], [0, 0, 0, 255], 'unaligned output buffer');
  assert.throws(() => r.render(p, new Uint8ClampedArray(10)), RangeError);
}

console.log(`PASS snes video (${checks} checks)`);
