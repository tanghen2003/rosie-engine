// poly (experimental) sequenced music: VirtualSpu.setPitch / setVolume (the sample
// position carries on), the SpuSong arithmetic (pitch from keys and bends, volume and
// pan), SpuSequencer (the tick clock, notes, controllers, loops, voices taken by effects,
// snapshots) and readSeq on SEQ files built by hand. Synthetic sounds only.
import assert from 'node:assert/strict';
import { fnv32 } from '@rosie-engine/core';
import {
  VirtualSpu,
  SpuMixer,
  SpuSequencer,
  encodeAdpcm,
  decodeAdpcm,
  tonePitch,
  toneVolume,
  readSeq,
} from '@rosie-engine/poly/audio';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);

// A rising saw of n samples at 44.1 kHz: its samples tell where a voice plays.
const saw = (n) => Array.from({ length: n }, (_, i) => ((i * 37) % 4000) * 8 - 16000);
const unit = () => {
  const spu = new VirtualSpu();
  spu.load('saw', encodeAdpcm(saw(28 * 600), { rate: 44100 }));
  spu.load('hum', encodeAdpcm(saw(28 * 40), { rate: 44100, loopStart: 0 }));
  return spu;
};

// setPitch: the position carries on from where the pitch changed.
{
  const spu = unit(),
    mixer = new SpuMixer(spu),
    pcm = decodeAdpcm(spu.sounds.get('saw').sample.data);
  const v = spu.play('saw');
  for (let f = 0; f < 10; f++) spu.tick();
  spu.setPitch(v, 6144);
  eq(spu.voices[v].seg, { at: 7350, pos: 7350 * 4096 });
  const out = mixer.mix(),
    level = (s) => (((s * 32767) >> 15) * 128) >> 7;
  eq([out[0], out[2], out[4]], [level(pcm[7350]), level(pcm[7351]), level(pcm[7353])]);
  // A second change starts from the first's position.
  spu.tick();
  spu.setPitch(v, 2048);
  eq(spu.voices[v].seg, { at: 8085, pos: 7350 * 4096 + 735 * 6144 });
  // (16800 - 7350 - 735 * 1.5) x 2 = 16695 samples more: ends at 8085 + 16695 = 24780,
  // in frame 34 (at 4096 all along it would be frame 23).
  while (spu.voices[v]) spu.tick();
  eq(spu.frame, 34, 'the end moves with the pitch');
  spu.setPitch(v, 4096); // a free voice: nothing
  throws(() => spu.setPitch(spu.play('hum'), 0), /pitch 0/);
  const h = spu.play('hum');
  spu.setVolume(h, [128, 0]);
  eq(spu.voices[h].volume, [128, 0]);
  throws(() => spu.setVolume(h, 129), /volume 129,129/);
  const before = spu.changes;
  spu.setPitch(h, spu.voices[h].pitch);
  eq(spu.changes, before, 'the same pitch: no change');
}

// Pitch and volume of tones: 128ths of a semitone, a table of 2^(i/1536).
{
  const t = { sound: 'saw' };
  eq(
    [60, 72, 48, 61].map((k) => tonePitch(t, k, 0)),
    [4096, 8192, 2048, 4339],
  );
  eq(tonePitch({ ...t, fine: 64 }, 60, 0), 4216, 'half a semitone');
  eq(
    [-8192, 2048, 8191].map((b) => tonePitch(t, 60, b)),
    [3649, 4216, 4595],
    'bends, 2 semitones',
  );
  eq(tonePitch({ ...t, bendRange: 12 }, 60, -8192), 2048, 'an octave down');
  eq([tonePitch({ ...t, root: 0 }, 127, 0), tonePitch({ ...t, root: 127 }, 0, 0)], [16383, 2]);
  eq(toneVolume(t, 127, 127, 127, 64), [128, 128], 'full, center');
  eq(toneVolume(t, 127, 100, 127, 64), [100, 100]);
  eq(toneVolume(t, 64, 127, 127, 64), [64, 64]);
  eq(toneVolume(t, 127, 127, 127, 0), [128, 2], 'left');
  eq(toneVolume({ ...t, pan: 127 }, 127, 127, 127, 64), [2, 128], 'the tone pans too');
}

// A song: 96 ticks a quarter at 120 a minute is 3.2 ticks a frame.
const bank = {
  0: [{ sound: 'hum' }],
  5: [
    { sound: 'hum', keyHigh: 59, root: 48 },
    { sound: 'saw', keyLow: 50, volume: 64, pan: 0 },
  ],
};
const song = {
  resolution: 96,
  tempo: 500000,
  events: [
    { at: 0, ch: 0, type: 'on', key: 60, velocity: 127 },
    { at: 48, ch: 0, type: 'bend', value: 4096 },
    { at: 64, ch: 0, type: 'control', control: 7, value: 50 },
    { at: 96, ch: 0, type: 'off', key: 60 },
  ],
  length: 192,
};
const run = (spu, seq, frames) => {
  for (let f = 0; f < frames; f++) (spu.tick(), seq.tick());
};

{
  const spu = unit(),
    seq = new SpuSequencer(spu);
  seq.load('a', song, bank);
  seq.load('b', { ...song, loop: { start: 0, end: 96 } }, bank);
  seq.play('a', { loop: false });
  eq([spu.voices[0].sound, spu.voices[0].pitch, spu.voices[0].volume], ['hum', 4096, [100, 100]]);
  run(spu, seq, 15); // tick 48: the bend
  eq([seq.position, spu.voices[0].pitch], [48, 4339], 'bend 4096 of 2 semitones: one up');
  run(spu, seq, 5); // tick 64
  eq(spu.voices[0].volume, [50, 50], 'channel volume 50');
  run(spu, seq, 9);
  eq(spu.voices[0].off, null, 'frame 29, tick 92: held');
  run(spu, seq, 1);
  eq([seq.position, spu.voices[0].off], [96, 30], 'frame 30, tick 96: released');
  run(spu, seq, 29);
  eq(seq.song, 'a', 'tick 188');
  run(spu, seq, 1);
  eq(seq.song, null, 'tick 192: the end');

  // Looping at 96: the note is keyed again at the loop start, the tick clock keeps its rest.
  seq.play('b');
  const first = spu.voices[0] ?? spu.voices.find((v) => v);
  run(spu, seq, 30);
  const again = spu.voices.filter((v) => v && v.off === null);
  eq(again.length, 1, 'one held note after the loop');
  ok(again[0].order > first.order, 'keyed again');
  eq([seq.position, again[0].on], [0, spu.frame], 'tick 96 is tick 0 again');
  seq.stop();
  ok(
    spu.voices.every((v) => !v || v.off !== null),
    'stop releases',
  );
  eq(seq.song, null);
}

// Programs, layered tones, key ranges, controllers, tempo, voices taken by an effect.
{
  const spu = unit(),
    seq = new SpuSequencer(spu);
  seq.load(
    'layers',
    {
      resolution: 96,
      tempo: 500000,
      events: [
        { at: 0, ch: 3, type: 'program', program: 5 },
        { at: 0, ch: 3, type: 'on', key: 55, velocity: 127 },
        { at: 0, ch: 3, type: 'on', key: 40, velocity: 127 },
        { at: 0, ch: 3, type: 'on', key: 70, velocity: 127 },
        { at: 0, type: 'tempo', tempo: 250000 },
        { at: 32, ch: 3, type: 'control', control: 10, value: 127 },
        { at: 64, ch: 3, type: 'control', control: 123, value: 0 },
      ],
    },
    bank,
  );
  seq.play('layers');
  const on = spu.voices.filter(Boolean).map((v) => [v.sound, v.pitch, v.volume]);
  eq(on, [
    ['hum', 6137, [100, 100]], // key 55, root 48: 7 semitones up
    ['saw', 3068, [50, 0]], // the second tone of key 55 (root 60), volume 64, panned left
    ['hum', 2580, [100, 100]], // key 40: only the first tone
    ['saw', 7298, [50, 0]], // key 70: only the second tone
  ]);
  // An effect takes voice 0 from the music: the music leaves it alone.
  spu.play('saw', { voice: 0, priority: 1 });
  run(spu, seq, 5); // 6.4 ticks a frame at the new tempo: tick 32, pan right
  eq(spu.voices[0].sound, 'saw');
  eq(spu.voices[0].volume, [128, 128], 'the effect keeps its volume');
  eq(spu.voices[1].volume, [50, 50], 'pan 127 and the tone at 0: center');
  run(spu, seq, 5);
  eq(spu.voices[0].off, null, 'all notes off leaves the effect');
  ok(
    [1, 2, 3].every((i) => spu.voices[i].off !== null),
    'all notes off',
  );
}

// Snapshots: the sequencer and the unit restored together play on the same way.
{
  const spu = unit(),
    seq = new SpuSequencer(spu),
    mixer = new SpuMixer(spu, { interpolation: 'linear' });
  seq.load('b', { ...song, loop: { start: 0, end: 96 } }, bank);
  seq.play('b');
  run(spu, seq, 20);
  const kept = [spu.snapshot(), seq.snapshot()];
  const hashes = () => {
    const out = [];
    for (let f = 0; f < 80; f++) {
      run(spu, seq, 1);
      out.push(fnv32(new Uint8Array(mixer.mix().buffer)));
    }
    return out;
  };
  const a = hashes();
  spu.restore(kept[0]);
  seq.restore(kept[1]);
  mixer.reset();
  eq(hashes(), a, 'the same 80 frames after a restore');
  throws(() => seq.restore({ ...kept[1], song: 'nope' }), /no song nope/);
  throws(() => seq.restore({ ...kept[1], version: 9 }), /sequencer/);
}

// Bad songs and banks.
{
  const spu = unit(),
    seq = new SpuSequencer(spu);
  const bad = (s, re) => throws(() => seq.load(String(checks), { ...song, ...s }, bank), re);
  bad({ resolution: 0 }, /song resolution 0/);
  bad({ events: [song.events[1], song.events[0]] }, /song event 1: at 0, before 48/);
  bad({ events: [{ at: 0, ch: 16, type: 'off', key: 1 }] }, /channel 16/);
  bad({ events: [{ at: 0, ch: 0, type: 'bend', value: 8192 }] }, /value 8192/);
  bad({ loop: { start: 96, end: 96 } }, /song loop 96\.\.96/);
  throws(() => seq.load('x', song, { 1: [{ sound: 'none' }] }), /program 1 tone 0: no sound none/);
  throws(() => seq.load('x', song, { 1: [{ sound: 'hum', root: 128 }] }), /root 128/);
  throws(() => seq.play('x'), /no song x/);
  seq.load('a', song, bank);
  throws(() => seq.load('a', song, bank), /already loaded/);
}

// readSeq: a SEQ file by hand.
const seqFile = (body) =>
  Uint8Array.from([
    ...[0x70, 0x51, 0x45, 0x53, 0, 0, 0, 1], // "pQES", version 1
    0,
    96, // 96 ticks a quarter
    0x07,
    0xa1,
    0x20, // 500000 microseconds a quarter
    4,
    2,
    ...body,
  ]);
{
  const file = seqFile([
    0,
    0xc0,
    5, // program 5
    0,
    0x90,
    55,
    100, // note on
    0x60,
    55,
    0, // running status, 96 ticks on: velocity 0 is note off
    0,
    0xb0,
    99,
    20, // loop start at 96
    0,
    7,
    80, // running status: volume 80
    0,
    0xe0,
    0,
    0x50, // bend 0x50 x 128 - 8192 = 2048
    0,
    0xf0,
    2,
    1,
    2, // system exclusive, skipped
    0x81,
    0,
    0xff,
    0x51,
    3,
    0x03,
    0xd0,
    0x90, // 128 ticks on: tempo 250000
    0,
    0xb0,
    99,
    30, // loop end at 224
    0,
    0xff,
    0x2f,
    0,
  ]);
  const s = readSeq(file);
  eq([s.resolution, s.tempo, s.length, s.loop], [96, 500000, 224, { start: 96, end: 224 }]);
  eq(s.events, [
    { at: 0, ch: 0, type: 'program', program: 5 },
    { at: 0, ch: 0, type: 'on', key: 55, velocity: 100 },
    { at: 96, ch: 0, type: 'off', key: 55 },
    { at: 96, ch: 0, type: 'control', control: 7, value: 80 },
    { at: 96, ch: 0, type: 'bend', value: 2048 },
    { at: 224, type: 'tempo', tempo: 250000 },
  ]);
  const spu = unit(),
    seq = new SpuSequencer(spu);
  seq.load('file', s, bank);
  seq.play('file');
  eq([spu.voices[0].sound, spu.voices[1].sound], ['hum', 'saw'], 'program 5, key 55: two tones');
  throws(() => readSeq(new Uint8Array(15)), /not a SEQ file/);
  throws(() => readSeq(seqFile([0, 0x90, 60])), /cut short/);
  throws(() => readSeq(seqFile([0, 60, 1])), /data byte with no status/);
  throws(() => readSeq(seqFile([0, 0xf3, 0])), /status f3/);
  eq(readSeq(seqFile([])).events, [], 'no events');
}

console.log(`PASS poly-spu-sequencer (${checks} checks)`);
