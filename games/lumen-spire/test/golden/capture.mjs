// Records observable behaviour for fixed input tapes into golden.json:
// for every frame, observeNesConsole (rendered pixels, events, music, sound effect).
// Run against a known-good build only (`npm run golden:game`); golden.test.mjs replays the
// tapes and compares. Observations do not depend on the shape of the game state.
import fs from 'node:fs';
import { encodeTape, recordBehavior } from '@rosie-engine/core';
import { NesConsole, NES_BUTTON, observeNesConsole } from '@rosie-engine/nes';
import { useNesRender2d } from '@rosie-engine/nes/render2d';
import { LumenSpire, prepareConsole, SYSTEM_PALETTE } from '../../dist/index.js';
import { createTower, PLATFORM_GAP } from '../../dist/sim/tower.js';

const { A, Left, Right, Start } = NES_BUTTON;

function newConsole(path = 'ppu') {
  const c = new NesConsole(SYSTEM_PALETTE, 'four');
  if (path === 'render2d') useNesRender2d(c);
  prepareConsole(c);
  return c;
}

// Observations for a tape.
// path: 'ppu' or 'render2d' (useNesRender2d: render() through a Stage).
function observe(tape, path = 'ppu') {
  return recordBehavior(
    LumenSpire,
    () => newConsole(path),
    tape.seed,
    tape.inputs,
    (c, events) =>
      observeNesConsole(
        c,
        events.map((e) => e.type),
      ),
  );
}

// Tape generator: noisy input from its own LCG, plus Start presses and sub-frame taps.
function noiseTape(seed, frames) {
  let r = seed >>> 0;
  const rnd = (n) => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  const inputs = [];
  let held = 0;
  for (let f = 0; f < frames; f++) {
    const edges = [];
    const set = (b, on) => {
      if (!!(held & b) === on) return;
      held = on ? held | b : held & ~b;
      edges.push({ button: b, down: on });
    };
    if (f % 90 === 5) {
      set(Start, true);
      set(Start, false);
    }
    if (rnd(12) === 0) set(Left, !(held & Left));
    if (rnd(12) === 0) set(Right, !(held & Right));
    if (rnd(9) === 0) set(A, true);
    else if (held & A && rnd(4) === 0) set(A, false);
    if (rnd(40) === 0) {
      set(A, true);
      set(A, false);
    }
    inputs.push(edges.length ? { held, edges } : { held });
  }
  return { seed, inputs };
}

// A climbing bot that reads the game state. `wander` adds noise; `hunt` steers onto wisps.
function botTape(seed, frames, wander, hunt = false) {
  const tower = createTower();
  const h = { state: LumenSpire.init(seed) };
  let r = seed ^ 0x5bd1e995;
  const rnd = (n) => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) >>> 8) % n;
  const inputs = [];
  for (let f = 0; f < frames; f++) {
    const s = h.state,
      p = s.player;
    let input;
    if (s.phase !== 1)
      input = f % 20 === 0 ? { held: Start, edges: [{ button: Start, down: true }] } : { held: 0 };
    else {
      const row = tower.platformRow(s.levelSeed, Math.round(-p.y / 256 / PLATFORM_GAP) + 1);
      const px = p.x / 256 + 4;
      let best = null;
      row.forEach((t, col) => {
        if (t && (best === null || Math.abs(col * 8 + 4 - px) < Math.abs(best * 8 + 4 - px)))
          best = col;
      });
      const dx = best === null ? 0 : best * 8 + 4 - px;
      let held = Math.abs(dx) > 6 ? (dx < 0 ? Left : Right) : 0;
      if (rnd(100) < wander) held = rnd(2) ? Left : Right;
      if (hunt && !p.onGround && p.vy > 0) {
        const o = s.objects.fields;
        s.objects.forEachActive(0, 31, (i) => {
          const wx = o.x[i] / 256,
            wy = o.y[i] / 256,
            feet = p.y / 256;
          if (o.kind[i] === 2 && wy > feet && wy - feet < 48 && Math.abs(wx - p.x / 256) < 40)
            held = (held & ~(Left | Right)) | (wx < p.x / 256 ? Left : Right);
        });
      }
      const jump = p.onGround && Math.abs(dx) < 40 && rnd(100) >= wander;
      if (jump || p.vy < 0) held |= A;
      input = jump ? { held, edges: [{ button: A, down: true }] } : { held };
    }
    inputs.push(input);
    LumenSpire.step(h.state, input);
  }
  return { seed, inputs };
}

const FRAMES = 4000;
const CASES = [
  () => noiseTape(1, FRAMES),
  () => botTape(0xc0ffee, FRAMES, 0),
  () => botTape(7, FRAMES, 12, true),
  () => botTape(11, FRAMES, 0, true),
];

export { observe };

if (process.argv[1]?.endsWith('capture.mjs')) {
  const runs = CASES.map((make) => {
    const tape = make();
    return { tape: encodeTape(tape), frames: observe(tape) };
  });
  fs.writeFileSync(new URL('./golden.json', import.meta.url), JSON.stringify({ runs }));
  console.log(`recorded ${runs.length} tapes`);
}
