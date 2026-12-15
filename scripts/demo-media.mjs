// Records the README's screenshots and animations from the example games and the poly
// and quad demos. Each game runs
// headless in a GameHarness from a fixed input (a bot or a golden tape), so the pictures are
// the same on every run and every machine.
//   node scripts/demo-media.mjs            write docs/media/*.png (stills and animations) (after tsc -b)
//   node scripts/demo-media.mjs --survey   write a contact sheet per game to dist-media/,
//                                          to choose the frames below
//   --only=<game>                          one game only, e.g. --only=firefly-night
//   node scripts/demo-media.mjs --wav      write dist-media/firefly-night-synth.wav: Firefly
//                                          Night's golden tape heard through the sound chip
//                                          synth (@rosie-engine/nes/apu), nothing else
// Firefly Night also gets firefly-night-edge-*.png: the edge errors of a 30-row and a
// 32-column plane beside the same frame with four-screen VRAM.
import fs from 'node:fs';
import { GameHarness, decodeTape } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';
import { NesApuPcm, NesApuSynth } from '@rosie-engine/nes/apu';
import { SnesConsole } from '@rosie-engine/snes';
import { Stage } from '@rosie-engine/render2d';
import { STYLE_NES_LOOSE } from '@rosie-engine/nes/render2d';
import * as lumen from '../games/lumen-spire/dist/index.js';
import * as saltwind from '../games/saltwind-saga/dist/index.js';
import * as glowmoth from '../games/glowmoth-hollow/dist/index.js';
import * as firefly from '../games/firefly-night/dist/index.js';
import { createBot as glowmothBot } from '../games/glowmoth-hollow/test/bot.mjs';
import { createBot as saltwindBot } from '../games/saltwind-saga/test/bot.mjs';
import * as harbor from '../demos/harbor-night/src/game.mjs';
import { vramView } from '../demos/harbor-night/src/present/vram.mjs';
import * as lantern from '../demos/lantern-duel/src/game.mjs';
import * as cinder from '../demos/cinder-tide/src/game.mjs';
import * as moonlit from '../demos/moonlit-gallery/src/game.mjs';
import * as saffron from '../demos/saffron-run/src/game.mjs';
import { createBot as harborBot } from '../demos/harbor-night/test/bot.mjs';
import { createBot as lanternBot } from '../demos/lantern-duel/test/bot.mjs';
import { createBot as cinderBot } from '../demos/cinder-tide/test/bot.mjs';
import { botInputs as moonlitInputs } from '../demos/moonlit-gallery/test/bot.mjs';
import { createBot as saffronBot } from '../demos/saffron-run/test/bot.mjs';
import { encodeApng, encodePng, encodeWav } from './media/encode.mjs';

const root = new URL('../', import.meta.url);
const golden = (game) =>
  JSON.parse(fs.readFileSync(new URL(`games/${game}/test/golden/golden.json`, root), 'utf8'));

// Input from a decoded tape, frame by frame.
const fromTape = (tape) => (_state, frame) => tape.inputs[frame] ?? { held: 0 };
// A demo's bot, idle once it has nothing more to press.
const fromBot = (bot) => (state) => bot(state) ?? { held: 0 };
// Idle for `wait` frames, then the bot.
const afterIdle = (wait, bot) => (state, frame) => (frame < wait ? { held: 0 } : bot(state));

// Each game: how to make its output and its input, then the stills (frame numbers) and
// the animation (first frame, frame count; every `every`-th frame is kept, default 2, and
// shown for `delay` hundredths of a second, default 3). Firefly Night keeps every frame:
// its sprites take turns on alternate frames, which every second frame would hide. The
// poly demos draw 320x240 with noisy textures: their animations stay at that size (`scale`
// 1) and most keep every third frame, to keep the files near 2 MB.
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
  'harbor-night': {
    game: harbor.HarborNight,
    output: () => new harbor.Screen(),
    seed: () => 1,
    input: () => fromBot(harborBot()),
    frames: 4954,
    stills: [300, 3180],
    anim: { from: 3000, frames: 180, every: 3, delay: 5, scale: 1 },
  },
  'lantern-duel': {
    game: lantern.LanternDuel,
    output: () => new lantern.Screen(),
    seed: () => 1,
    input: () => fromBot(lanternBot()),
    frames: 3094,
    stills: [180, 1740],
    anim: { from: 360, frames: 240, every: 3, delay: 5, scale: 1 },
  },
  'cinder-tide': {
    game: cinder.CinderTide,
    output: () => new cinder.Screen(),
    seed: () => 1,
    input: () => fromBot(cinderBot()),
    frames: 6841,
    stills: [2040, 6120],
    anim: { from: 5880, frames: 240, every: 3, delay: 5, scale: 1 },
  },
  'moonlit-gallery': {
    game: moonlit.MoonlitGallery,
    output: () => new moonlit.Screen(),
    seed: () => 1,
    input: () => {
      const inputs = moonlitInputs();
      return (_state, frame) => inputs[frame] ?? { held: 0 };
    },
    frames: 966,
    stills: [180, 480, 720],
    anim: { from: 120, frames: 360, scale: 1 },
  },
  'saffron-run': {
    game: saffron.SaffronRun,
    output: () => new saffron.Screen(),
    seed: () => 1,
    input: () => fromBot(saffronBot()),
    frames: 2470,
    stills: [655, 2130],
    anim: { from: 560, frames: 180, every: 3, delay: 5, scale: 1 },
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

// Firefly Night's edge errors. The golden tape plays with the panel's look-up switch turned
// on at LOOK_AT: the view pans up into the morning (160 frames), then the bot runs about
// under the sky. Each case draws the same states with a VRAM setting that has an error and
// with four-screen VRAM, and keeps the frame where the two differ most.
const LOOK_AT = 2900;
const VRAM = { vertical: 0, horizontal: 1, four: 2 }; // the game's Vram values
const EDGE_CASES = [
  { name: 'vertical', vram: VRAM.vertical, from: LOOK_AT, to: LOOK_AT + 160 },
  { name: 'horizontal', vram: VRAM.horizontal, from: LOOK_AT + 160, to: LOOK_AT + 600 },
];

// The picture of state `s` drawn with `vram`. Drawing only reads the state.
function drawWith(s, vram) {
  const c = new NesConsole(firefly.SYSTEM_PALETTE);
  firefly.prepareConsole(c);
  const keep = s.settings.vram;
  s.settings.vram = vram;
  firefly.FireflyNight.present(s, [], c);
  s.settings.vram = keep;
  return { rgba: c.render().slice(), w: c.width, h: c.height };
}

const pixelsApart = (a, b) => {
  let n = 0;
  for (let i = 0; i < a.rgba.length; i += 4)
    if (
      a.rgba[i] !== b.rgba[i] ||
      a.rgba[i + 1] !== b.rgba[i + 1] ||
      a.rgba[i + 2] !== b.rgba[i + 2]
    )
      n++;
  return n;
};

function edgeComparison() {
  const tape = decodeTape(golden('firefly-night').runs[0].tape);
  const h = new GameHarness(
    firefly.FireflyNight,
    new NesConsole(firefly.SYSTEM_PALETTE),
    tape.seed,
  );
  const best = EDGE_CASES.map(() => ({ apart: -1 }));
  for (let f = 0; f < EDGE_CASES.at(-1).to; f++) {
    const input = { ...(tape.inputs[f] ?? { held: 0 }) };
    if (f === LOOK_AT) input.commands = [...(input.commands ?? []), 'look-up'];
    h.advance(input);
    EDGE_CASES.forEach((k, i) => {
      if (f < k.from || f >= k.to) return;
      const wrong = drawWith(h.state, k.vram),
        right = drawWith(h.state, VRAM.four);
      const apart = pixelsApart(wrong, right);
      if (apart > best[i].apart) best[i] = { apart, wrong, right, frame: f };
    });
  }
  EDGE_CASES.forEach((k, i) => {
    const b = best[i];
    fs.writeFileSync(new URL(`firefly-night-edge-${k.name}.png`, outDir), encodePng(b.wrong, 2));
    fs.writeFileSync(
      new URL(`firefly-night-edge-${k.name}-four.png`, outDir),
      encodePng(b.right, 2),
    );
    console.log(`firefly-night-edge-${k.name}: frame ${b.frame}, ${b.apart} pixels differ`);
  });
}

// Harbor Night's video memory as the hardware panel shows it, at its second still.
function harborVram() {
  const def = GAMES['harbor-night'],
    out = def.output(),
    h = new GameHarness(def.game, out, def.seed()),
    input = def.input(),
    at = def.stills[1];
  for (let f = 0; f < at; f++) h.advance(input(h.state, f));
  const pic = { rgba: vramView(out.fb), w: 1024, h: 512 };
  fs.writeFileSync(new URL('harbor-night-vram.png', outDir), encodePng(pic));
  console.log(`harbor-night-vram.png: frame ${at}`);
}

// Firefly Night's golden tape through the sound chip synth, the page's way: each frame's
// sound commands (the console's VirtualApu) go to NesApuPcm, which renders that frame's
// samples with its DC blocker.
function fireflyWav() {
  const def = GAMES['firefly-night'],
    out = def.output();
  const h = new GameHarness(def.game, out, def.seed());
  const input = def.input();
  const synth = new NesApuSynth(firefly.synthBank());
  const pcm = new NesApuPcm(synth),
    n = synth.samplesPerFrame;
  const samples = new Int16Array(def.frames * n),
    right = new Int16Array(n);
  let sfx = '';
  for (let f = 0; f < def.frames; f++) {
    h.advance(input(h.state, f));
    const a = out.apu,
      m = a.music;
    pcm.setMutedChannels(a.mutedChannels);
    pcm.seekMusic(m?.playing ? m.track : null, m?.playing ? m.position : 0);
    const key = a.sfx ? `${a.sfx.id}@${a.sfx.end}` : '';
    if (key !== sfx) pcm.startSfx(a.sfx?.id ?? null, a.sfx ? a.sfx.end - a.frame : 0);
    sfx = key;
    pcm.render(samples.subarray(f * n, (f + 1) * n), right, n);
  }
  const dir = new URL('dist-media/', root);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(new URL('firefly-night-synth.wav', dir), encodeWav(samples, synth.sampleRate));
  console.log(`firefly-night-synth.wav: ${def.frames} frames, ${synth.sampleRate} Hz`);
}
if (process.argv.includes('--wav')) {
  fireflyWav();
  process.exit(0);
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
    const apng = encodeApng(anim, { scale: def.anim.scale ?? 2, delay: def.anim.delay ?? 3 });
    fs.writeFileSync(new URL(`${name}-play.png`, outDir), apng);
    console.log(`${name}-play.png: ${anim.length} frames, ${(apng.length / 1024).toFixed(0)} KB`);
  }
}
if (!survey && (!only || only === 'firefly-night')) edgeComparison();
if (!survey && (!only || only === 'harbor-night')) harborVram();
