// The NES sound chip synth (@rosie-engine/nes/apu, docs/PLAN-nes-fidelity.md F5): channel
// rules, frame timing, seeking and the console's sound commands. Scores are made up here.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import { VirtualApu, channelMask } from '@rosie-engine/nes';
import { Apu2A03, NesApuSynth, NesApuPcm, notePeriod, scoreFromNotes } from '@rosie-engine/nes/apu';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

const W = (frame, target, reg, value) => ({ frame, target, reg, value });
const pcmHash = (pcm) => fnv32(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength));
// Rising edges: samples above the midpoint after one below it.
function risingEdges(pcm) {
  let lo = Infinity,
    hi = -Infinity;
  for (const v of pcm) ((lo = Math.min(lo, v)), (hi = Math.max(hi, v)));
  const mid = (lo + hi) / 2;
  let n = 0;
  for (let i = 1; i < pcm.length; i++) if (pcm[i - 1] < mid && pcm[i] >= mid) n++;
  return n;
}
// A score with one setup frame, held for `frames` frames.
const held = (frames, writes) => ({ frames, writes });

// ---- Pulse: pitch, duty, length counter, sweep muting ----
{
  // 50% duty, constant volume 15, length halted; sweep negated so it never mutes.
  const tone = (period, duty = 2, r0 = 0x30) =>
    held(60, [
      W(0, 'status', 0, 1),
      W(0, 'pulse1', 0, (duty << 6) | r0 | 15),
      W(0, 'pulse1', 1, 0x08),
      W(0, 'pulse1', 2, period & 255),
      W(0, 'pulse1', 3, period >> 8),
    ]);
  const synth = new NesApuSynth({
    songs: { a: tone(253), b: tone(253, 0), c: tone(5), d: tone(253, 2, 0x10) },
  });
  const a = synth.renderMusic('a', 0, 60);
  eq(a.length, 48000, '60 frames of 800 samples');
  // 60 NTSC frames are 1786830 CPU cycles; one period is 16 * 254.
  const edges = risingEdges(a);
  ok(Math.abs(edges - 1786830 / (16 * 254)) <= 1, `pulse pitch (${edges} periods)`);
  // Samples are relative to the power-on chip (the triangle resting at level 15): silence
  // is 0.
  const high = (pcm) => {
    const part = pcm.slice(800, 8000),
      mid = (Math.max(...part) + Math.min(...part)) / 2;
    return part.filter((v) => v > mid).length / 7200;
  };
  ok(Math.abs(high(a) - 0.5) < 0.02, '50% duty');
  ok(Math.abs(high(synth.renderMusic('b', 0, 60)) - 0.125) < 0.02, '12.5% duty');
  const rest = synth.renderMusic('c', 0, 60)[0];
  eq(rest, 0, 'silence is 0');
  eq(new Set(synth.renderMusic('c', 0, 60)).size, 1, 'period under 8 is silent');
  // Length counter not halted: index 0 is 10 half frames (about 5 video frames).
  const d = synth.renderMusic('d', 0, 60);
  ok(Math.max(...d.slice(0, 800)) > rest, 'sounds at first');
  eq(new Set(d.slice(8 * 800)), new Set([rest]), 'silent once the length counter runs out');
}

// ---- Triangle, noise, envelope, DMC on the chip itself ----
{
  const apu = new Apu2A03();
  apu.write('status', 0, 0x04);
  apu.write('triangle', 0, 0xff); // control on, linear counter 127
  apu.write('triangle', 2, 99);
  apu.write('triangle', 3, 0);
  apu.run(7457); // a quarter frame loads the linear counter
  const steps = [];
  for (let i = 0; i < 64; i++) {
    apu.run(100);
    steps.push(apu.state.triangle.step);
  }
  eq(
    steps.slice(0, 33),
    Array.from({ length: 33 }, (_, i) => (steps[0] + i) & 31),
    '32 steps',
  );

  // Noise: the 15-bit shift register, mode 0 (bit 1) and mode 1 (bit 6).
  for (const mode of [0, 1]) {
    const n = new Apu2A03();
    n.write('noise', 2, mode << 7);
    let ref = 1;
    const got = [],
      want = [];
    for (let i = 0; i < 64; i++) {
      n.run(4);
      const fb = (ref ^ (ref >> (mode ? 6 : 1))) & 1;
      ref = (ref >> 1) | (fb << 14);
      got.push(n.state.noise.shift);
      want.push(ref);
    }
    eq(got, want, `noise shift register, mode ${mode}`);
  }

  // Envelope: decays 15 → 0 one step per quarter frame, then loops when asked.
  const e = new Apu2A03();
  e.write('status', 0, 1);
  e.write('pulse1', 0, 0x80); // envelope, divider 0, no loop
  e.write('pulse1', 3, 0x08);
  e.run(7457);
  eq(e.state.pulse1.env.decay, 15, 'started');
  for (let i = 0; i < 20; i++) e.run(7457);
  eq(e.state.pulse1.env.decay, 0, 'decayed');
  e.write('frameCounter', 0, 0x80); // 5-step mode clocks at once
  e.write('pulse1', 0, 0xa0); // loop
  e.run(7457);
  ok(e.state.pulse1.env.decay > 0, 'loops back to 15');

  // DMC: ones raise the level by 2 to 127 at most, zeros lower it to 0 at least.
  for (const [byte, from, end] of [
    [0xff, 100, 126],
    [0x00, 20, 0],
  ]) {
    const memory = new Uint8Array(16384).fill(byte);
    const d = new Apu2A03('ntsc', memory);
    d.write('dmc', 0, 0x0f); // fastest rate
    d.write('dmc', 1, from);
    d.write('dmc', 3, 1); // 17 bytes
    d.write('status', 0, 0x10);
    d.run(54 * 8 * 30);
    eq(d.state.dmc.level, end, `DMC level from ${from} with ${byte}`);
    eq(d.state.dmc.remaining, 0, 'sample done');
  }
  // Sweep: each half frame moves the period to its target. Pulse 1 negates with one's
  // complement (period - change - 1), pulse 2 with two's (period - change).
  const sweep = (target, r1) => {
    const c = new Apu2A03();
    c.write('status', 0, 3);
    c.write(target, 0, 0x3f);
    c.write(target, 1, r1);
    c.write(target, 2, 0);
    c.write(target, 3, 1); // period 256
    const got = [];
    for (let i = 0; i < 2; i++) {
      c.run(14916); // past the next half frame (4-step mode: cycles 14913 and 29829)
      got.push(c.state[target].period);
    }
    return got;
  };
  eq(sweep('pulse1', 0x81), [384, 576], 'sweep up by period >> 1');
  eq(sweep('pulse1', 0x89), [127, 63], 'pulse 1 negates: one less');
  eq(sweep('pulse2', 0x89), [128, 64], "pulse 2 negates: two's complement");
  eq(sweep('pulse1', 0x01), [256, 256], 'sweep off: no change');

  // Triangle length counter: the control bit halts it; without it the triangle stops.
  for (const [r0, runs] of [
    [0xff, true],
    [0x7f, false],
  ]) {
    const t = new Apu2A03();
    t.write('status', 0, 4);
    t.write('triangle', 0, r0);
    t.write('triangle', 2, 99);
    t.write('triangle', 3, 0); // length index 0: 10 half frames
    t.run(29830 * 6); // 12 half frames
    const step = t.state.triangle.step;
    t.run(1000);
    eq(t.state.triangle.step !== step, runs, `triangle ${runs ? 'halted' : 'counted'} length`);
    eq(t.state.triangle.length, runs ? 10 : 0);
  }

  throws(() => new Apu2A03('ntsc', new Uint8Array(16385)), /16 KiB/);
  throws(() => apu.write('mixer', 0, 0), /APU target/);
}

// ---- A whole song: seeking, loops, muting, the console's commands ----
const NOTES = [253, 225, 201, 189, 169, 150, 134, 126];
function song() {
  const writes = [
    W(0, 'status', 0, 0x1f),
    W(0, 'pulse1', 0, 0xbf),
    W(0, 'pulse1', 1, 0x08),
    W(0, 'triangle', 0, 0xff),
    W(0, 'noise', 0, 0x34),
    W(0, 'dmc', 1, 64),
  ];
  for (let f = 0; f < 600; f += 15) {
    const n = NOTES[(f / 15) % 8];
    writes.push(W(f, 'pulse1', 2, n), W(f, 'pulse1', 3, 0));
    writes.push(W(f, 'triangle', 2, (n * 2) & 255), W(f, 'triangle', 3, 0x08 | (n >> 7)));
    if (f % 60 === 0) writes.push(W(f, 'noise', 2, 6), W(f, 'noise', 3, 0x08));
    if (f % 120 === 0)
      writes.push(W(f, 'dmc', 0, 0x0e), W(f, 'dmc', 3, 2), W(f, 'status', 0, 0x1f));
  }
  return { frames: 600, loop: 120, writes };
}
const blip = {
  frames: 20,
  writes: [
    W(0, 'status', 0, 2),
    W(0, 'pulse2', 0, 0x9f),
    W(0, 'pulse2', 1, 0x08),
    W(0, 'pulse2', 2, 80),
    W(0, 'pulse2', 3, 0),
  ],
};
const dmcMemory = Uint8Array.from({ length: 4096 }, (_, i) => (i * 37) & 255);
const bank = () => ({ songs: { song: song() }, sfx: { blip }, dmcMemory });
{
  const whole = new NesApuSynth(bank()).renderMusic('song', 0, 1400);
  eq(pcmHash(whole), pcmHash(new NesApuSynth(bank()).renderMusic('song', 0, 1400)), 'repeatable');
  eq(pcmHash(whole), '7e819fd6', 'pinned song');
  const tail = (from, n) => whole.slice(from * 800, (from + n) * 800);
  // Any way of reaching a position gives the same samples.
  const s = new NesApuSynth(bank());
  eq(pcmHash(s.renderMusic('song', 700, 100)), pcmHash(tail(700, 100)), 'cold seek past keyframes');
  eq(pcmHash(s.renderMusic('song', 300, 50)), pcmHash(tail(300, 50)), 'seek back');
  eq(pcmHash(s.renderMusic('song', 350, 1)), pcmHash(tail(350, 1)), 'continue');
  eq(pcmHash(s.renderMusic('song', 1300, 100)), pcmHash(tail(1300, 100)), 'far ahead');
  eq(pcmHash(s.renderMusic('song', 3, 7)), pcmHash(tail(3, 7)), 'back to the start');
  // The loop repeats the writes from frame 120: notes come back in the same order.
  ok(new Set(whole).size > 50, 'many levels');
  // Muting: every channel muted is silence; one muted changes the sound.
  eq(Math.max(...s.renderMusic('song', 0, 30, 31)), 0, 'all muted');
  ok(pcmHash(s.renderMusic('song', 0, 30, 1)) !== pcmHash(tail(0, 30)), 'pulse 1 muted');

  // The console's sound commands, frame by frame.
  const apu = new VirtualApu(),
    synth = new NesApuSynth(bank()),
    music = new NesApuSynth(bank()),
    fx = new NesApuSynth(bank());
  apu.playMusic('song');
  const frames = [];
  for (let f = 0; f < 60; f++) {
    if (f === 10)
      apu.playSfx({
        id: 'blip',
        priority: 1,
        mask: channelMask(['pulse2']),
        frames: synth.sfxFrames('blip'),
      });
    frames.push(synth.frame(apu));
    apu.tick();
  }
  eq(pcmHash(frames[5]), pcmHash(tail(5, 1)), 'music alone');
  const want = Int32Array.from(music.renderMusic('song', 15, 1, channelMask(['pulse2'])));
  const sfx = fx.renderSfx('blip', 5, 1);
  for (let i = 0; i < 800; i++) want[i] = Math.min(32767, want[i] + sfx[i]);
  eq(Array.from(frames[15]), Array.from(want), 'music with pulse 2 muted plus the effect');
  eq(pcmHash(frames[40]), pcmHash(tail(40, 1)), 'effect over');
  apu.pauseMusic();
  eq(Math.max(...synth.frame(apu)), 0, 'paused');
  eq(synth.sfxFrames('blip'), 20);
  eq(synth.sampleRate, 48000);
}

// ---- Streaming to a host (the PcmSource shape) ----
{
  const ref = new NesApuSynth(bank());
  const pcm = new NesApuPcm(new NesApuSynth(bank()), { dcBlock: false });
  eq(pcm.sampleRate, 48000);
  const pull = (src, n) => {
    const l = new Int16Array(n),
      r = new Int16Array(n);
    src.render(l, r, n);
    eq(Array.from(r), Array.from(l), 'mono in both channels');
    return l;
  };
  eq(Math.max(...pull(pcm, 500)), 0, 'nothing playing');
  pcm.seekMusic('song', 100);
  // Odd-sized pulls cross frame boundaries.
  const got = [...pull(pcm, 333), ...pull(pcm, 1200), ...pull(pcm, 67)];
  eq(got, Array.from(ref.renderMusic('song', 100, 2)), 'music from frame 100');
  pcm.seekMusic('song', 40);
  pcm.startSfx('blip', 15); // 5 of its 20 frames played
  pcm.setMutedChannels(channelMask(['pulse2']));
  const mixed = pull(pcm, 1600);
  const m = ref.renderMusic('song', 40, 1),
    m2 = ref.renderMusic('song', 41, 1, channelMask(['pulse2'])),
    fx = ref.renderSfx('blip', 5, 2);
  const want = [...m, ...m2].map((v, i) => Math.min(32767, v + fx[i]));
  eq(Array.from(mixed), want, 'mute from the next frame, effect from its 6th frame');
  pcm.seekMusic(null, 0);
  pcm.startSfx('blip', 1);
  const last = pull(pcm, 1200);
  eq(Array.from(last.slice(0, 800)), Array.from(ref.renderSfx('blip', 19, 1)), 'last frame');
  eq(Math.max(...last.slice(800)), 0, 'then it stops');
  // An effect's chip adds nothing where it plays no note (no step from its resting
  // triangle when it starts or ends).
  const quiet = new NesApuSynth({
    sfx: {
      p: scoreFromNotes([{ channel: 'pulse1', frame: 2, frames: 2, pitch: 69 }], { frames: 6 }),
    },
  });
  const p = quiet.renderSfx('p', 0, 6);
  eq([Math.min(...p.slice(0, 1600)), Math.max(...p.slice(0, 1600))], [0, 0], 'silent before');
  eq([Math.min(...p.slice(3200)), Math.max(...p.slice(3200))], [0, 0], 'silent after');
  ok(Math.max(...p.slice(1600, 3200)) > 1000, 'the note');
  // A seek renders again with the channels muted now, even to the frame it was on.
  const again = new NesApuPcm(new NesApuSynth(bank()), { dcBlock: false });
  again.seekMusic('song', 10);
  pull(again, 100);
  again.setMutedChannels(31);
  again.seekMusic('song', 10);
  eq(Math.max(...pull(again, 800).map(Math.abs)), 0, 'all muted after the seek');
  pcm.startSfx(null, 0);
  throws(() => pcm.startSfx('none', 3), /unknown sound effect/);
  throws(() => pcm.seekMusic('song', -1), /music frame/);
  throws(() => pcm.render(new Int16Array(2), new Int16Array(4), 4), /render buffers/);
  // The DC blocker centres the output.
  const dc = new NesApuPcm(new NesApuSynth(bank()));
  dc.seekMusic('song', 0);
  const centred = pull(dc, 48000).slice(24000);
  const mean = centred.reduce((a, v) => a + v, 0) / centred.length;
  ok(Math.abs(mean) < 300, `DC removed (mean ${mean.toFixed(0)})`);
  ok(Math.min(...centred) < 0, 'swings below 0');
}

// ---- Notes to scores ----
{
  eq(
    [notePeriod(69, 'pulse1'), notePeriod(69, 'triangle'), notePeriod(57, 'pulse2')],
    [253, 126, 507],
  );
  eq(notePeriod(81, 'pulse1', 'pal'), Math.round(1662607000 / (16 * 880000)) - 1, 'PAL');
  eq([notePeriod(20, 'pulse1'), notePeriod(127, 'pulse1')], [-1, 8], 'too low; the top');
  const score = scoreFromNotes(
    [
      { channel: 'pulse1', frame: 0, frames: 30, pitch: 69, volume: 12 },
      { channel: 'triangle', frame: 30, frames: 20, pitch: 45 },
      { channel: 'noise', frame: 10, frames: 5, pitch: 3, duty: 1 },
      { channel: 'pulse1', frame: 30, frames: 50, pitch: 81, duty: 0 },
    ],
    { frames: 60, loop: 0 },
  );
  eq(score.writes[0], W(0, 'status', 0, 0x0d), 'channels used');
  const at30 = score.writes.filter((w) => w.frame === 30 && w.target === 'pulse1');
  eq(at30[0], W(30, 'pulse1', 0, 0xb0), 'the old note ends before the new one starts');
  eq(at30.at(-1), W(30, 'pulse1', 3, notePeriod(81, 'pulse1') >> 8));
  eq(score.loop, 0);
  ok(!score.writes.some((w) => w.frame >= 60), 'ends past the score left out');
  const pcm = new NesApuSynth({ songs: { s: score } }).renderMusic('s', 0, 30);
  const edges = risingEdges(pcm.slice(0, 9 * 800));
  ok(Math.abs(edges - (9 * 29780.5) / (16 * 254)) <= 2, `A 440 (${edges})`);
  throws(
    () => scoreFromNotes([{ channel: 'pulse1', frame: 0, frames: 1, pitch: 10 }], { frames: 5 }),
    /pitch 10/,
  );
  throws(
    () => scoreFromNotes([{ channel: 'noise', frame: 0, frames: 1, pitch: 16 }], { frames: 5 }),
    /note 0/,
  );
  throws(
    () => scoreFromNotes([{ channel: 'dmc', frame: 0, frames: 1, pitch: 1 }], { frames: 5 }),
    /note 0/,
  );
  throws(
    () => scoreFromNotes([{ channel: 'pulse1', frame: 5, frames: 1, pitch: 60 }], { frames: 5 }),
    /note 0/,
  );
  throws(() => scoreFromNotes([], { frames: 0 }), /frames/);
}

// ---- PAL, other rates, checks ----
{
  const pal = new NesApuSynth(bank(), { region: 'pal', fps: 50, samplesPerFrame: 960 });
  eq(pal.sampleRate, 48000);
  const palDefault = new NesApuSynth(bank(), { region: 'pal' });
  eq([palDefault.fps, palDefault.samplesPerFrame], [50, 960], 'PAL defaults to 50 fps');
  eq(pcmHash(palDefault.renderMusic('song', 0, 5)), pcmHash(pal.renderMusic('song', 0, 5)));
  eq(pal.renderMusic('song', 0, 5).length, 4800);
  ok(
    pcmHash(pal.renderMusic('song', 0, 5)) !==
      pcmHash(new NesApuSynth(bank()).renderMusic('song', 0, 5)),
  );
  const s = new NesApuSynth(bank());
  throws(() => s.renderMusic('none', 0, 1), /unknown music track none/);
  throws(() => s.renderSfx('none', 0, 1), /unknown sound effect none/);
  throws(() => s.sfxFrames('none'), /unknown sound effect/);
  throws(() => s.renderMusic('song', -1, 1), /from frame/);
  throws(() => new NesApuSynth({ songs: { x: { frames: 0, writes: [] } } }), /song x: frames/);
  throws(() => new NesApuSynth({ songs: { x: { frames: 5, loop: 5, writes: [] } } }), /loop/);
  throws(
    () => new NesApuSynth({ sfx: { x: { frames: 5, writes: [W(5, 'noise', 0, 1)] } } }),
    /write 0/,
  );
  throws(
    () => new NesApuSynth({ sfx: { x: { frames: 5, writes: [W(0, 'noise', 4, 1)] } } }),
    /write 0/,
  );
  throws(
    () => new NesApuSynth({ sfx: { x: { frames: 5, writes: [W(0, 'pulse3', 0, 1)] } } }),
    /write 0/,
  );
  throws(() => new NesApuSynth({}, { region: 'secam' }), /region/);
  throws(() => new NesApuSynth({}, { samplesPerFrame: 0 }), /samplesPerFrame/);
}

console.log(`PASS NES APU synth (${checks} checks)`);
