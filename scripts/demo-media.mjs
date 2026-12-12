// Records the README's screenshots and animations from the example games. Each game runs
// headless in a GameHarness from a fixed input (a bot or a golden tape), so the pictures are
// the same on every run and every machine.
//   node scripts/demo-media.mjs            write docs/media/*.png (stills and animations) (after tsc -b)
//   node scripts/demo-media.mjs --survey   write a contact sheet per game to dist-media/,
//                                          to choose the frames below
//   --only=<game>                          one game only, e.g. --only=firefly-night
import fs from 'node:fs';
import { GameHarness, decodeTape } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';
import { SnesConsole } from '@rosie-engine/snes';
import { Stage } from '@rosie-engine/render2d';
import { STYLE_NES_LOOSE } from '@rosie-engine/nes/render2d';
import * as lumen from '../games/lumen-spire/dist/index.js';
import * as saltwind from '../games/saltwind-saga/dist/index.js';
import * as glowmoth from '../games/glowmoth-hollow/dist/index.js';
import * as firefly from '../games/firefly-night/dist/index.js';
import { createBot as glowmothBot } from '../games/glowmoth-hollow/test/bot.mjs';
import { createBot as saltwindBot } from '../games/saltwind-saga/test/bot.mjs';
import { encodeApng, encodePng } from './media/encode.mjs';

const root = new URL('../', import.meta.url);
const golden = (game) =>
  JSON.parse(fs.readFileSync(new URL(`games/${game}/test/golden/golden.json`, root), 'utf8'));

// Input from a decoded tape, frame by frame.
const fromTape = (tape) => (_state, frame) => tape.inputs[frame] ?? { held: 0 };
// Idle for `wait` frames, then the bot.
const afterIdle = (wait, bot) => (state, frame) => (frame < wait ? { held: 0 } : bot(state));

// Each game: how to make its output and its input, then the stills (frame numbers) and
// the animation (first frame, frame count; every `every`-th frame is kept, default 2, and
// shown for `delay` hundredths of a second, default 3). Firefly Night keeps every frame:
// its sprites take turns on alternate frames, which every second frame would hide.
const GAMES = {
  'lumen-spire': {
    game: lumen.LumenSpire,
    output: () => {
      const c = new NesConsole(lumen.SYSTEM_PALETTE, 'four');
      lumen.prepareConsole(c);
      return c;
    },
    seed: () => decodeTape(golden('lumen-spire').runs[1].tape).seed,
    input: () => fromTape(decodeTape(golden('lumen-spire').runs[1].tape)),
    frames: 3000,
    stills: [1440, 1620],
    anim: { from: 1080, frames: 480 },
  },
  'saltwind-saga': {
    game: saltwind.SaltwindSaga,
    output: () => {
      const c = new SnesConsole();
      saltwind.prepareConsole(c);
      return c;
    },
    seed: () => 23063,
    input: () => afterIdle(240, saltwindBot()),
    frames: 6000,
    stills: [180, 360, 840],
    anim: { from: 200, frames: 560 },
  },
  'glowmoth-hollow': {
    game: glowmoth.GlowmothHollow,
    output: () => new Stage(256, 240, STYLE_NES_LOOSE),
    seed: () => 0,
    input: () => afterIdle(90, glowmothBot()),
    frames: 2400,
    stills: [60, 480, 1380],
    anim: { from: 150, frames: 480 },
  },
  'firefly-night': {
    game: firefly.FireflyNight,
    output: () => {
      const c = new NesConsole(firefly.SYSTEM_PALETTE);
      firefly.prepareConsole(c);
      return c;
    },
    seed: () => decodeTape(golden('firefly-night').runs[0].tape).seed,
    input: () => fromTape(decodeTape(golden('firefly-night').runs[0].tape)),
    frames: 4800,
    stills: [2880, 4560],
    anim: { from: 4440, frames: 240, every: 1, delay: 2 },
  },
};

// Runs a game and hands every frame's picture to `see(frame, picture)`.
function play(def, see) {
  const out = def.output();
  const h = new GameHarness(def.game, out, def.seed());
  const input = def.input();
  for (let f = 0; f < def.frames; f++) {
    h.advance(input(h.state, f));
    see(f + 1, { rgba: out.render().slice(), w: out.width, h: out.height });
  }
}

// A grid of every `step`-th frame at half size, numbered left to right.
function contactSheet(pics, cols = 8) {
  const { w, h } = pics[0],
    tw = w >> 1,
    th = h >> 1;
  const rows = Math.ceil(pics.length / cols);
  const W = cols * (tw + 2),
    H = rows * (th + 2),
    rgba = new Uint8Array(W * H * 4).fill(255);
  pics.forEach((p, n) => {
    const ox = (n % cols) * (tw + 2),
      oy = ((n / cols) | 0) * (th + 2);
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        const i = (y * 2 * p.w + x * 2) * 4,
          o = ((oy + y) * W + ox + x) * 4;
        rgba.set(p.rgba.subarray(i, i + 4), o);
      }
  });
  return { rgba, w: W, h: H };
}

const survey = process.argv.includes('--survey');
const outDir = new URL(survey ? 'dist-media/' : 'docs/media/', root);
fs.mkdirSync(outDir, { recursive: true });

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
for (const [name, def] of Object.entries(GAMES)) {
  if (only && name !== only) continue;
  if (survey) {
    const step = 60,
      pics = [];
    play(def, (f, pic) => f % step === 0 && pics.push(pic));
    fs.writeFileSync(new URL(`${name}-survey.png`, outDir), encodePng(contactSheet(pics)));
    console.log(`${name}: ${pics.length} frames, every ${step}`);
    continue;
  }
  const anim = [];
  play(def, (f, pic) => {
    const s = def.stills.indexOf(f);
    if (s >= 0) fs.writeFileSync(new URL(`${name}-${s + 1}.png`, outDir), encodePng(pic, 2));
    const g = def.anim;
    const every = g?.every ?? 2;
    if (g && f >= g.from && f < g.from + g.frames && (f - g.from) % every === 0) anim.push(pic);
  });
  if (anim.length) {
    const apng = encodeApng(anim, { scale: 2, delay: def.anim.delay ?? 3 });
    fs.writeFileSync(new URL(`${name}-play.png`, outDir), apng);
    console.log(`${name}-play.png: ${anim.length} frames, ${(apng.length / 1024).toFixed(0)} KB`);
  }
}
