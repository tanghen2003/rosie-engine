// Synthetic tests for SNES songs on the DSP (@rosie-engine/snes/dsp): note pitches, song
// loops, the audio RAM layout, the sequencer through SnesDspSource, seeks that give exactly
// the samples of continuous play, sound effects taking voices, and AudioSync driving it
// through an AudioSink-shaped adapter. Instruments are made-up BRR blocks.
import assert from 'node:assert/strict';
import { AudioSync, fnv32 } from '@rosie-engine/core';
import { VirtualSnesAudio } from '@rosie-engine/snes';
import { PcmStreamSink } from '@rosie-engine/web';
import {
  SnesDspSource,
  renderSnesSong,
  snesAramLayout,
  notePitch,
  songFrame,
  dspSamplesForFrame,
} from '@rosie-engine/snes/dsp';

let checks = 0;
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, msg);
  checks++;
};
const ok = (c, msg) => {
  assert.ok(c, msg);
  checks++;
};
const throws = (fn, re, msg) => {
  assert.throws(fn, re, msg);
  checks++;
};

// One looping BRR block: a square wave of 16 samples.
const SQUARE = [0xb3, 0x77, 0x77, 0x77, 0x77, 0x88, 0x88, 0x88, 0x88];
// Two blocks, the second loops back to itself: a saw.
const SAW = [
  0xa0, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0xa3, 0x76, 0x54, 0x32, 0x10, 0xfe, 0xdc,
  0xba, 0x98,
];
const lead = { brr: SQUARE, adsr: { attack: 12, decay: 3, sustainLevel: 5, sustainRate: 14 } };
const bass = { brr: SAW, loopBlock: 1, root: 0x0800, gain: 0x60 };

// ---- pitches, loops, layout ----
eq(notePitch(0x1000, 0), 0x1000);
eq(notePitch(0x1000, 12), 0x2000);
eq(notePitch(0x1000, -12), 0x0800);
eq(notePitch(0x1000, 7), 6137, 'a fifth');
eq(notePitch(0x1000, -5), Math.floor((0x1000 * 6137) / 2 / 4096), 'down a fourth');
eq(notePitch(0x3000, 24), 0x3fff, 'clamped to 14 bits');
eq(
  [0, 59, 60, 119, 120, 121, 180].map((f) => songFrame({ length: 120, loopStart: 60 }, f)),
  [0, 59, 60, 119, 60, 61, 60],
);
eq(songFrame({ length: 120 }, 120), -1, 'no loop: stops');
{
  const l = snesAramLayout([{ instruments: { lead, bass } }, { instruments: { bass } }], 2);
  eq(
    [...l.samples.entries()],
    [
      ['lead', { number: 0, start: 0x300, loop: 0x300 }],
      ['bass', { number: 1, start: 0x309, loop: 0x309 + 9 }],
    ],
  );
  eq([l.dirPage, l.echoPage, l.sampleBytes, l.echoBytes], [2, 0xf0, 27, 4096]);
  eq(l.free, 0xf000 - 0x300 - 27);
  throws(
    () => snesAramLayout([{ instruments: { big: { brr: new Array(9 * 6000).fill(0) } } }], 15),
    /54000 bytes of samples and 30720 of echo do not fit \(19952 over\)/,
  );
  throws(() => snesAramLayout([{ instruments: { odd: { brr: [1, 2] } } }]), /whole 9-byte blocks/);
  const many = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`i${i}`, lead]));
  throws(() => snesAramLayout([{ instruments: many }]), /more than 64 instruments/);
}

// ---- a song ----
const SONG = {
  instruments: { lead, bass },
  length: 240,
  loopStart: 120,
  echo: { delay: 2, feedback: 40, volLeft: 50, volRight: 50, fir: [64, 32, 16, 0, 0, 0, 0, 16] },
  echoVoices: 1,
  notes: [
    ...[0, 30, 60, 90, 120, 150, 180, 210].map((at, i) => ({
      at: at + 10,
      length: 20,
      voice: 0,
      instrument: 'lead',
      note: [0, 4, 7, 12, 7, 4, 2, -1][i],
      pan: -20,
    })),
    ...[0, 60, 120, 180].map((at, i) => ({
      at,
      length: 50,
      voice: 1,
      instrument: 'bass',
      note: [0, 5, 7, 0][i],
      volume: 90,
      pan: 30,
    })),
    { at: 200, length: 30, voice: 7, instrument: 'lead', note: 19, volume: 60 },
  ],
};
const offsetOf = (frame) => {
  let n = 0;
  for (let f = 0; f < frame; f++) n += dspSamplesForFrame(f);
  return n;
};
const FRAMES = 700;
const whole = renderSnesSong(SONG, FRAMES);
{
  eq(whole.left.length, offsetOf(FRAMES));
  ok(
    whole.left.subarray(0, offsetOf(10)).some((s) => s !== 0),
    'the bass starts on frame 0',
  );
  ok(
    whole.left
      .subarray(offsetOf(10), offsetOf(30))
      .some((s, i) => s !== whole.right[offsetOf(10) + i]),
    'panned: left and right differ',
  );
  eq(
    fnv32(new Uint8Array(whole.left.buffer)) + fnv32(new Uint8Array(whole.right.buffer)),
    'a8693ce6e47d820b',
    'fixed hash of the song',
  );
}

// ---- seeks give the samples of continuous play ----
{
  const src = new SnesDspSource({ songs: { s: SONG }, checkpointFrames: 100 });
  const len = offsetOf(40);
  const L = new Int16Array(len),
    R = new Int16Array(len);
  for (const f of [0, 99, 100, 101, 345, 600, 250, 0, 601]) {
    src.seekMusic('s', f);
    src.render(L, R, len);
    const at = offsetOf(f);
    const same =
      L.every((s, i) => s === whole.left[at + i]) && R.every((s, i) => s === whole.right[at + i]);
    ok(same, `seek to frame ${f}`);
  }
  throws(() => src.seekMusic('nope', 0), /no song nope/);
  throws(() => src.seekMusic('s', -1), /music frame -1/);
  // Stopping the music lets its voices release to silence.
  src.seekMusic('s', 20);
  src.render(L, R, 100);
  src.seekMusic(null, 0);
  const tail = new Int16Array(offsetOf(30)),
    tailR = new Int16Array(offsetOf(30));
  src.render(tail, tailR, tail.length);
  // The voices release to level 0; what is left is the echo buffer settled at a constant
  // (arithmetic shifts round negative values down, as on the hardware).
  ok(
    src.dsp.voices.every((v) => v.envelope.level === 0),
    'stopped music releases its voices',
  );
  const end = tail.subarray(tail.length - 2000);
  ok(
    end.every((s) => s === end[0] && Math.abs(s) <= 4),
    'stopped music fades out',
  );
}

// ---- web's PcmStreamSink drives it as a PcmSource (seconds back to frames) ----
{
  const src = new SnesDspSource({ songs: { s: SONG } });
  const sink = new PcmStreamSink(src, { fps: 600988 / 10000, createContext: () => null });
  sink.startMusic('s', 345 / (600988 / 10000));
  const n = 2000;
  const L = new Int16Array(n),
    R = new Int16Array(n);
  src.render(L, R, n);
  const at = offsetOf(345);
  ok(
    L.every((v, i) => v === whole.left[at + i]) && R.every((v, i) => v === whole.right[at + i]),
    'the sink seeks the source to frame 345',
  );
}

// ---- sound effects ----
{
  const blip = {
    instruments: { blip: { brr: SQUARE } },
    length: 20,
    notes: [{ at: 0, length: 12, voice: 7, instrument: 'blip', note: 24, volume: 127 }],
  };
  const src = new SnesDspSource({ songs: { s: SONG }, sfx: { blip } });
  const plain = new SnesDspSource({ songs: { s: SONG }, sfx: { blip } });
  src.seekMusic('s', 195);
  plain.seekMusic('s', 195);
  const n = offsetOf(30);
  const a = [new Int16Array(n), new Int16Array(n)],
    b = [new Int16Array(n), new Int16Array(n)];
  src.setMutedChannels(0x80);
  src.startSfx('blip', 20);
  src.render(a[0], a[1], n);
  plain.render(b[0], b[1], n);
  ok(
    a[0].some((s, i) => s !== b[0][i]),
    'the effect is heard',
  );
  const later = [new Int16Array(4000), new Int16Array(4000)];
  src.setMutedChannels(0);
  src.render(later[0], later[1], 4000);
  ok(
    later[0].some((s) => s !== 0),
    'music goes on after the effect',
  );
  throws(() => src.startSfx('nope', 3), /no sound effect nope/);
  src.startSfx(null, 0);
  // An effect with no music playing.
  const solo = new SnesDspSource({ songs: { s: SONG }, sfx: { blip } });
  solo.startSfx('blip', 20);
  const s1 = [new Int16Array(3000), new Int16Array(3000)];
  solo.render(s1[0], s1[1], 3000);
  ok(
    s1[0].some((s) => s !== 0),
    'an effect alone',
  );
}

// ---- an effect playing across a music seek goes on ----
{
  // Direct gain: the effect's envelope does not depend on the DSP's sample count, so the
  // samples after the seek must match those of a source that never seeked.
  const tone = {
    instruments: { tone: { brr: SQUARE, gain: 0x7f } },
    length: 40,
    notes: [{ at: 0, length: 40, voice: 7, instrument: 'tone', note: 12, volume: 127 }],
  };
  const quiet = { instruments: {}, length: 600, loopStart: 0, notes: [] };
  const run = (seek) => {
    const src = new SnesDspSource({ songs: { quiet }, sfx: { tone } });
    src.seekMusic('quiet', 0);
    src.setMutedChannels(0x80);
    src.startSfx('tone', 40);
    const a = [new Int16Array(1000), new Int16Array(1000)];
    src.render(a[0], a[1], 1000);
    if (seek) src.seekMusic('quiet', 500);
    const b = [new Int16Array(3000), new Int16Array(3000)];
    src.render(b[0], b[1], 3000);
    return b[0];
  };
  const kept = run(true);
  ok(
    kept.some((x) => x !== 0),
    'the effect is still heard after the seek',
  );
  eq(Array.from(kept), Array.from(run(false)), 'and sounds as without the seek');
}

// ---- the end of a song without a loop keys off what still sounds ----
{
  const held = {
    instruments: { lead: { brr: SQUARE, gain: 0x7f } },
    length: 30,
    notes: [{ at: 0, length: 30, voice: 0, instrument: 'lead' }],
  };
  const src = new SnesDspSource({ songs: { held } });
  src.seekMusic('held', 0);
  const n = offsetOf(60);
  const L = new Int16Array(n),
    R = new Int16Array(n);
  src.render(L, R, n);
  ok(
    L.subarray(offsetOf(29), offsetOf(30)).some((x) => x !== 0),
    'the note sounds to the end',
  );
  ok(
    L.subarray(offsetOf(31)).every((x) => x === 0),
    'and is keyed off at frame length',
  );
}

// ---- seek cost: checkpoints while playing, and prepare ----
{
  const LONG = { ...SONG, length: 3000, loopStart: 0 };
  const pip = {
    instruments: { pip: { brr: SQUARE } },
    length: 10,
    notes: [{ at: 0, length: 5, voice: 6, instrument: 'pip' }],
  };
  const make = () => new SnesDspSource({ songs: { s: LONG }, sfx: { pip } });
  const take = (src, n) => {
    const l = new Int16Array(n),
      r = new Int16Array(n);
    src.render(l, r, n);
    return [Array.from(l), Array.from(r)];
  };
  const cold = make();
  cold.seekMusic('s', 2750);
  eq(cold.seekFrames, 2750, 'a cold far seek plays every frame');
  const warm = make();
  let slices = 1;
  while (!warm.prepare('s', 2750, 600)) slices++;
  eq(slices, 5, '600-frame slices reach the checkpoint at 2700 in five calls');
  warm.seekMusic('s', 2750);
  eq(warm.seekFrames, 50, 'a prepared seek plays from the last checkpoint');
  eq(take(warm, 3000), take(cold, 3000), 'with the same samples');
  // Playing saves checkpoints, so a seek back is cheap ...
  const play = make();
  play.seekMusic('s', 0);
  take(play, offsetOf(320));
  play.seekMusic('s', 310);
  eq(play.seekFrames, 10, 'checkpoint at 300 saved while playing');
  // ... unless an effect touched the DSP since the seek.
  const fx = make();
  fx.seekMusic('s', 0);
  fx.startSfx('pip', 10);
  take(fx, offsetOf(320));
  fx.seekMusic('s', 310);
  eq(fx.seekFrames, 310, 'no checkpoints after an effect');
  // prepare does not change what is playing.
  const p1 = make(),
    p2 = make();
  p1.seekMusic('s', 50);
  p2.seekMusic('s', 50);
  const head = [take(p1, 1000), take(p2, 1000)];
  eq(head[0], head[1]);
  p1.prepare('s', 1200);
  eq(take(p1, 4000), take(p2, 4000), 'prepare leaves playback alone');
  throws(
    () => new SnesDspSource({ songs: { s: LONG }, checkpointFrames: 0 }),
    /checkpointFrames 0/,
  );
}

// ---- errors in song data ----
throws(
  () => renderSnesSong({ ...SONG, notes: [{ at: 0, length: 1, voice: 8, instrument: 'lead' }] }, 2),
  /note voice 8/,
);
throws(
  () => renderSnesSong({ ...SONG, notes: [{ at: 0, length: 1, voice: 0, instrument: 'x' }] }, 2),
  /no instrument x/,
);
throws(() => new SnesDspSource({ songs: { s: { ...SONG, length: 0 } } }), /song s: length/);

// ---- AudioSync drives it through an AudioSink-shaped adapter ----
{
  const FPS = 60.0988;
  const src = new SnesDspSource({ songs: { s: SONG } });
  const sink = {
    startMusic: (track, seconds) => src.seekMusic(track, Math.round(seconds * FPS)),
    stopMusic: () => src.seekMusic(null, 0),
    playSfx: () => {},
    stopSfx: () => src.startSfx(null, 0),
    setMutedChannels: (m) => src.setMutedChannels(m),
  };
  const audio = new VirtualSnesAudio();
  const sync = new AudioSync(sink, FPS);
  audio.playMusic('s');
  const out = [];
  const pull = (frame) => {
    const n = dspSamplesForFrame(frame);
    const l = new Int16Array(n),
      r = new Int16Array(n);
    src.render(l, r, n);
    out.push(...l);
  };
  for (let f = 0; f < 50; f++) {
    sync.apply(audio);
    pull(f);
    audio.tick();
  }
  const saved = audio.snapshot();
  for (let f = 50; f < 80; f++) {
    sync.apply(audio);
    pull(f);
    audio.tick();
  }
  // Rewind to frame 50: AudioSync restarts the music there; the samples repeat exactly.
  audio.restore(saved);
  const before = out.length;
  for (let f = 50; f < 80; f++) {
    sync.apply(audio);
    pull(f);
    audio.tick();
  }
  const first = out.slice(offsetOf(50), offsetOf(80)),
    again = out.slice(before);
  eq(again.length, first.length);
  ok(
    again.every((s, i) => s === first[i]),
    'after a restore the music continues with the same samples',
  );
  ok(
    first.every((s, i) => s === whole.left[offsetOf(50) + i]),
    'and they are the song itself',
  );
}

console.log(`PASS snes dsp songs (${checks} checks)`);
