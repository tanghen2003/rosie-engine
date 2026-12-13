// Integration: the assembled GameModule under GameHarness — a bot plays a night, the
// session replays exactly, snapshots restore to identical pixels, and the console keeps
// the hardware's 8 sprites per scanline.
import assert from 'node:assert/strict';
import { GameHarness, replayHashes, firstDivergence } from '@rosie-engine/core';
import { NesConsole, TileLayer, VirtualApu, channelMask, spritesPerLine } from '@rosie-engine/nes';
import { FireflyNight, prepareConsole, SYSTEM_PALETTE, synthBank } from '../dist/index.js';
import { NesApuSynth } from '@rosie-engine/nes/apu';
import { SFX, SONGS } from '../dist/content/sound.js';
import { restoreState, snapshotState } from '../dist/sim/state.js';
import { buildSprites } from '../dist/present/sprites.js';
import { playEvents, sfxLog } from '../dist/present/audio.js';
import { present } from '../dist/present/present.js';
import { createState } from '../dist/sim/state.js';
import { step } from '../dist/sim/step.js';
import { GLOW } from '../dist/content/art.js';
import { glowOf } from '../dist/present/glow.js';
import { columnTile } from '../dist/present/world.js';
import { ROUND } from '../dist/content/tuning.js';
import { bot } from './bot.mjs';

let checks = 0;
const ok = (c, m) => (assert.ok(c, m), checks++);
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const newConsole = () => {
  const c = new NesConsole(SYSTEM_PALETTE);
  prepareConsole(c);
  return c;
};

// 1. A bot plays a whole night; the tape replays on every frame. The panel's switches are
//    host commands in the tape, so they replay too.
const h = new GameHarness(FireflyNight, newConsole(), 0xf1ef1e);
const live = [];
let ends = 0,
  crowded = 0,
  oamFull = 0;
const SWITCHES = {
  1000: ['flicker-rotate'],
  1600: ['limit-off'],
  2200: ['limit-on', 'flicker-alternate'],
  2800: ['slowdown-off'],
  3400: ['slowdown-on'],
};
const LONGEST = ROUND.frames + 1200; // lag frames make the night longer than ROUND.frames
let lagged = 0,
  firstLag = -1;
for (let f = 0; f < LONGEST; f++) {
  const input = bot(h.state, f);
  if (SWITCHES[f]) input.commands = SWITCHES[f];
  const ev = h.advance(input);
  if (buildSprites(h.state).dropped) oamFull++;
  if (h.state.lag) {
    lagged++;
    if (firstLag < 0) firstLag = f;
    ok(f < 2800 || f >= 3400, 'no lag frames while slowdown is off');
  }
  live.push(h.hash());
  if (ev.some((e) => e.type === 'end')) {
    ends++;
    eq(h.output.apu.music, null, 'the music stops at the end of the night');
  }
  if (f % 60 === 0 && spritesPerLine(h.output.ppu).some((n) => n > 8)) crowded++;
}
const caught = h.state.best;
const log = sfxLog(h.output.apu);
ok(
  log.played > 0 && log.replaced > 0 && log.refused > 0,
  `effects are played, cut off and refused (${log.played} / ${log.replaced} / ${log.refused})`,
);
ok(ends === 1, 'the night ends once');
ok(caught >= 20, `the bot catches fireflies (got ${caught})`);
ok(crowded >= 10, `many samples have a line with more than 8 sprites (${crowded})`);
ok(lagged >= 100, `a crowded night slows down (${lagged} lag frames)`);
ok(firstLag > 1800, `the quiet start has no lag frames (first at ${firstLag})`);
ok(oamFull > 0, `at dawn OAM runs out of its 64 sprites (${oamFull} frames)`);
eq(firstDivergence(live, replayHashes(FireflyNight, h.tape)), 0, 'replay matches on every frame');
eq(
  firstDivergence(live, replayHashes(FireflyNight, JSON.parse(JSON.stringify(h.tape)))),
  0,
  'JSON tape replays',
);

// 2. Snapshot mid-night, restore into a fresh console, continue: same hashes and pixels.
{
  const a = new GameHarness(FireflyNight, newConsole(), 7);
  for (let f = 0; f < 1500; f++) a.advance(bot(a.state, f));
  const b = GameHarness.restore(
    FireflyNight,
    new NesConsole(SYSTEM_PALETTE),
    JSON.parse(JSON.stringify(a.snapshot())),
  );
  eq(b.hash(), a.hash());
  for (let f = 1500; f < 2100; f++) {
    const input = bot(a.state, f);
    a.advance(input);
    b.advance(structuredClone(input));
    if (f % 100 === 0) eq(b.hash(), a.hash(), `frame ${f}`);
  }
  const render = (harness) => {
    const c = new NesConsole(SYSTEM_PALETTE);
    c.restore(harness.snapshot().output);
    return Buffer.from(c.render());
  };
  ok(render(a).equals(render(b)), 'restored console renders the same frame');
}

// 3. The hardware limit is on: a line with more than 8 sprites draws fewer pixels than the
//    same frame without the limit.
{
  const c = newConsole();
  const g = new GameHarness(FireflyNight, c, 11);
  for (let f = 0; f < 200; f++) g.advance(f === 0 ? bot(g.state, 0) : { held: 0 });
  const p = c.ppu;
  const row = 100;
  p.setOamEntries(
    Array.from({ length: 12 }, (_, i) => ({ x: 8 + i * 16, y: row - 1, tile: 16, attr: 1 })),
  );
  const lit = (pixels) => {
    let n = 0;
    for (let x = 0; x < 256; x++) if (pixels[(row + 3) * 256 * 4 + x * 4] > 100) n++;
    return n;
  };
  eq(c.spriteLimit, true, 'the console keeps the hardware sprite limit');
  const limited = lit(c.render());
  c.spriteLimit = false;
  const all = lit(c.render());
  ok(limited < all, `a crowded line loses sprites (${limited} vs ${all} lit pixels)`);
}

// 4. Flicker: on a line with more than 8 sprites, which ones are drawn (the first 8 in OAM
//    order) changes from one frame to the next unless flicker is off.
{
  const g = new GameHarness(FireflyNight, newConsole(), 0xf1ef1e);
  for (let f = 0; f < 5000; f++) g.advance(bot(g.state, f));
  const drawnOnBusiestLine = (s) => {
    const entries = buildSprites(s).entries;
    const counts = new Map();
    for (const e of entries)
      for (let y = e.y + 1; y < e.y + 9; y++) counts.set(y, (counts.get(y) ?? 0) + 1);
    const line = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    const on = entries.filter((e) => e.y + 1 <= line && line < e.y + 9).slice(0, 8);
    return {
      over: counts.get(line),
      drawn: on
        .map((e) => `${e.x},${e.y},${e.tile}`)
        .sort()
        .join(' '),
    };
  };
  const at = (flicker, frame) => {
    const s = restoreState(structuredClone(snapshotState(g.state)));
    s.settings.flicker = flicker;
    s.tick = frame;
    return drawnOnBusiestLine(s);
  };
  const base = g.state.tick;
  ok(at(1, base).over > 8, `a busy line at dawn (${at(1, base).over} sprites)`);
  ok(at(1, base).drawn !== at(1, base + 1).drawn, 'alternate: other sprites drawn next frame');
  ok(at(2, base).drawn !== at(2, base + 1).drawn, 'rotate: other sprites drawn next frame');
  eq(at(0, base).drawn, at(0, base + 1).drawn, 'off: the same sprites every frame');
}

// 5. Sound: one effect voice. A higher or equal priority cuts the playing effect off, a
//    lower one is refused, and the music is silent only on the channels the effect takes.
{
  const apu = new VirtualApu();
  const ch = (names) => channelMask(names);
  playEvents(apu, [{ type: 'start', round: 1 }]);
  eq(apu.music?.track, 'night', 'the night music starts');
  eq(apu.mutedChannels, ch(['triangle']), 'the start jingle takes the bass');
  for (let i = 0; i < 20; i++) playEvents(apu, []);
  eq([apu.sfx, apu.mutedChannels], [null, 0], 'then the music has every channel');
  playEvents(apu, [{ type: 'catch', x: 0, y: 0 }]);
  playEvents(apu, [{ type: 'jump' }]);
  playEvents(apu, [{ type: 'catch', x: 0, y: 0 }]);
  playEvents(apu, [{ type: 'hit', lost: 6 }]);
  eq(apu.mutedChannels, ch(['pulse1', 'noise']), 'a hit takes the tune and the beat');
  playEvents(apu, [{ type: 'jump' }]);
  eq(
    sfxLog(apu).recent.map((o) => `${o.id} ${o.result} ${o.other ?? ''}`.trim()),
    [
      'jump refused hit',
      'hit replaced catch',
      'catch replaced catch',
      'jump refused catch',
      'catch played',
      'start played',
    ],
    "each request's outcome",
  );
  playEvents(apu, [{ type: 'dawn' }]);
  eq(apu.music?.track, 'dawn', 'dawn plays the faster loop');
  eq(apu.sfx?.id, 'hit', 'the dawn jingle cannot cut off a hit');
  playEvents(apu, [{ type: 'end', caught: 3 }]);
  eq([apu.music, apu.sfx?.id], [null, 'end'], 'the end jingle plays alone');
}

// 6. The jar's light: background palette 3 on whole 16x16 blocks around the child, more of
//    them as the jar fills, and brighter colours by a palette swap. Bush blocks keep theirs.
{
  const s = createState(3);
  step(s, { held: 8, edges: [{ button: 8, down: true }] });
  const c = newConsole();
  const lit = (caught) => {
    s.caught = caught;
    present(s, [], c);
    const bg = new TileLayer(c.ppu);
    let blocks = 0;
    for (let x = s.camX >> 3; x < (s.camX >> 3) + 32; x += 2)
      for (let y = 2; y < 26; y += 2) if (bg.paletteAt(x & ~1, y) === 3) blocks++;
    return { blocks, colors: Array.from(c.ppu.palette.subarray(13, 16)) };
  };
  eq(lit(0).blocks, 0, 'an empty jar gives no light');
  const counts = GLOW.map((g) => lit(g.from));
  GLOW.forEach((g, i) => eq(counts[i].colors, [...g.colors], `level ${i}: palette 3 colours`));
  ok(counts[0].blocks >= 4 && counts[0].blocks <= 9, `a little light (${counts[0].blocks} blocks)`);
  ok(counts[1].blocks > counts[0].blocks, 'more fireflies light more blocks');
  eq(counts[2].blocks, counts[1].blocks, 'level 2 is the same blocks, brighter');
  ok(counts[3].blocks > counts[2].blocks, 'the fullest jar lights the most blocks');
}

// 7. Panning: the plane is 30 rows, so off a tile boundary the top and bottom rows on
//    screen share one plane row. The row coming into view wins it; the other edge shows
//    its tiles. The score line is not shown during the pan, and the banner is written
//    only on rows on screen.
{
  const c = newConsole();
  const bg = new TileLayer(c.ppu);
  const s = createState(4);
  step(s, { held: 8, edges: [{ button: 8, down: true }] });
  const first = (s.camX >> 3) & ~1;
  const tilesOf = (row) =>
    Array.from({ length: 34 }, (_, i) => bg.get(first + i, ((row % 30) + 30) % 30));
  const world = (row) => Array.from({ length: 34 }, (_, i) => columnTile(first + i, row, -1000));

  present(s, [], c);
  eq(c.ppu.scrollSplits.length, 1, 'the score line is on a split over the garden');
  eq(tilesOf(29), world(29), 'on the garden, the bottom row is soil');

  s.phase = 2; // the result screen: panning up, new rows come in at the top
  s.camY = -4;
  present(s, [], c);
  eq(c.ppu.scrollSplits.length, 0, 'no score line during the pan');
  eq(tilesOf(29), world(-1), 'panning up: the bottom edge shows the incoming top row');
  s.camY = -8;
  present(s, [], c);
  eq(tilesOf(29), world(-1), 'on a tile boundary only 30 rows show: no shared row');
  const banner = bg.get(first + 8, 20);
  ok(banner === world(20)[8], 'the result banner is not written over row 20 (it is off screen)');

  s.phase = 1; // the next night: panning down, new rows come in at the bottom
  s.camY = -36;
  present(s, [], c);
  eq(tilesOf(25), world(25), 'panning down: the top edge shows the incoming bottom row');
  ok(
    world(25).some((t, i) => t !== world(-5)[i]),
    'and those differ from the row that belongs there',
  );

  // Looking up during play: the jar's light goes out before the sun, which shares its
  // palette, comes on screen.
  s.caught = 999;
  ok(glowOf(s) !== null, 'the jar lights the garden');
  s.camY = -100;
  eq(glowOf(s), null, 'and goes out while the sun can show');
  s.camY = -36;
  s.caught = 0;

  // Four-screen: 60 rows of VRAM, so each row on screen has its own.
  s.settings.vram = 2;
  present(s, [], c);
  eq(c.ppu.mirroring, 'four', 'the four-screen setting switches the mirroring');
  const own = (row) =>
    Array.from({ length: 34 }, (_, i) => bg.get(first + i, ((row % 60) + 60) % 60));
  eq([own(-5), own(25)], [world(-5), world(25)], 'four-screen: both edges show their own rows');
  eq(c.ppu.scrollY, 60 * 8 - 36, 'the scroll wraps at 480 lines');
}

// 8. Horizontal mirroring: the plane is 32 columns wide, so off a tile boundary the left
//    and right columns on screen share one. The left one wins (written last); the PPU
//    masks 8 px on the left, so only the right edge shows the wrong tiles.
{
  const s = createState(4);
  step(s, { held: 8, edges: [{ button: 8, down: true }] });
  const differs = (v) => {
    for (let r = 2; r < 30; r++)
      if (columnTile(v, r, -1000) !== columnTile(v + 32, r, -1000)) return r;
    return -1;
  };
  let v = 0;
  while (differs(v) < 0) v++;
  const row = differs(v);
  s.camX = v * 8 + 3;
  const shot = (vram) => {
    const c = newConsole();
    s.settings.vram = vram;
    present(s, [], c);
    return { c, pixels: Uint32Array.from(new Uint32Array(c.render().buffer)) };
  };
  const h = shot(1);
  eq(h.c.ppu.mirroring, 'horizontal', 'the horizontal setting switches the mirroring');
  const bg = new TileLayer(h.c.ppu);
  eq(bg.get(v, row), columnTile(v, row, -1000), 'the left column on screen keeps its tiles');
  eq(bg.get(v + 32, row), bg.get(v, row), 'the right column shares them');
  ok(bg.get(v + 32, row) !== columnTile(v + 32, row, -1000), 'which are not its own');

  const f = shot(2);
  const edgeDiffers = (x0, x1) => {
    for (let y = 16; y < 240; y++)
      for (let x = x0; x < x1; x++)
        if (h.pixels[y * 256 + x] !== f.pixels[y * 256 + x]) return true;
    return false;
  };
  ok(!edgeDiffers(0, 8), 'on screen the left 8 px are masked either way');
  ok(edgeDiffers(253, 256), 'the right edge differs from four-screen VRAM, which has no error');
  ok(!edgeDiffers(8, 240), 'and the rest of the screen is the same');
}

// The synth switch's bank: every song and effect, as chip scores that play and are heard.
{
  const bank = synthBank();
  eq(Object.keys(bank.songs), Object.keys(SONGS), 'one score per song');
  eq(Object.keys(bank.sfx), Object.keys(SFX), 'one score per effect');
  eq(
    [bank.songs.night.frames, bank.songs.night.loop],
    [64 * 15, 0],
    'night: 64 steps of 15 frames, looping',
  );
  const synth = new NesApuSynth(bank);
  for (const id of Object.keys(SONGS)) {
    const pcm = synth.renderMusic(id, 0, 120);
    ok(Math.max(...pcm) - Math.min(...pcm) > 1000, `song ${id} is heard`);
  }
  for (const id of Object.keys(SFX)) {
    const pcm = synth.renderSfx(id, 0, synth.sfxFrames(id));
    ok(Math.max(...pcm) - Math.min(...pcm) > 1000, `effect ${id} is heard`);
  }
  eq(synthBank(), bank, 'the same bank every time');
}

console.log(
  `PASS game (${checks} checks; bot caught ${caught}, crowded samples ${crowded}, OAM full ${oamFull} frames, lag frames ${lagged})`,
);
