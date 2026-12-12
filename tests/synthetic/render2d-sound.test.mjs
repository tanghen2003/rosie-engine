// render2d Phase 13, sound: StageOutput pairs a Stage with a sound unit (the NES's
// VirtualApu or the SNES's VirtualSnesAudio, no console needed), so a render2d game keeps
// its sound in snapshots and a host plays it through AudioSync like a console's.
import assert from 'node:assert/strict';
import { AudioSync, GameHarness, fnv32 } from '@rosie-engine/core';
import { VirtualApu } from '@rosie-engine/nes';
import { VirtualSnesAudio } from '@rosie-engine/snes';
import { Stage, StageOutput, rgba } from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

// A tiny render2d game: a square moves; music from frame 0, an effect every 50 frames.
const game = {
  init: () => ({ x: 0, frame: 0 }),
  step: (s, input) => {
    s.x = (s.x + (input & 1 ? 2 : 1)) % 200;
    s.frame++;
    return s.frame % 50 === 0 ? [{ type: 'chime' }] : [];
  },
  present: (s, events, out) => {
    out.stage.begin(rgba(10, 10, 30));
    out.stage.rect(s.x, 50, 8, 8, rgba(255, 200, 0));
    if (s.frame === 1) out.audio.playMusic('theme');
    for (const e of events)
      if (e.type === 'chime')
        out.audio.playSfx({
          id: 'chime',
          priority: 1,
          frames: 20,
          ...(out.audio instanceof VirtualApu ? { mask: 1 } : { voices: 1 }),
        });
    out.audio.tick();
  },
  snapshot: (s) => ({ ...s }),
  restore: (d) => ({ ...d }),
};

for (const [name, makeAudio] of [
  ['NES sound', () => new VirtualApu()],
  ['SNES sound', () => new VirtualSnesAudio()],
]) {
  const out = new StageOutput(new Stage(256, 240), makeAudio());
  eq([out.width, out.height], [256, 240]);
  const calls = [];
  const sink = new Proxy(
    {},
    {
      get:
        (_, k) =>
        (...a) =>
          calls.push([k, ...a]),
    },
  );
  const sync = new AudioSync(sink, 60);
  const h = new GameHarness(game, out, 1);
  for (let f = 0; f < 120; f++) {
    h.advance(f % 3 ? 1 : 0);
    sync.apply(out.audio);
  }
  eq(calls.find((c) => c[0] === 'startMusic')?.[1], 'theme', `${name}: music starts`);
  eq(calls.filter((c) => c[0] === 'playSfx').length, 2, `${name}: two chimes`);
  // Snapshots keep the sound: going back plays from the same place.
  const snap = h.snapshot();
  const picture = fnv32(out.render());
  const sound = JSON.stringify(out.snapshot());
  for (let f = 0; f < 30; f++) h.advance(0);
  h.rewindTo(snap);
  eq(JSON.stringify(out.snapshot()), sound, `${name}: sound restored`);
  game.present(h.state, [], out); // draw the restored frame (present also ticks once)
  eq(out.audio.frame, JSON.parse(sound).audio.frame + 1);
  eq(fnv32(out.render()), picture, `${name}: the same picture`);
  throws(() => out.restore({ version: 99, audio: {} }), /Stage output/);
}

console.log(`render2d sound: ${checks} checks`);
