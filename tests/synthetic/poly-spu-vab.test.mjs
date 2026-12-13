// poly (experimental) readVab: a VAB instrument file built by hand (header and body apart
// and in one file) into a SpuBank and its samples, played by SpuSequencer. Synthetic
// sounds only.
import assert from 'node:assert/strict';
import {
  VirtualSpu,
  SpuSequencer,
  encodeAdpcm,
  adsrFromRegisters,
  readVab,
} from '@rosie-engine/poly/audio';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const throws = (fn, re) => (assert.throws(fn, re), checks++);

const saw = (n) => Array.from({ length: n }, (_, i) => ((i * 37) % 4000) * 8 - 16000);
const short = encodeAdpcm(saw(56), { rate: 44100 }).data, // 2 blocks
  looped = encodeAdpcm(saw(112), { rate: 44100, loopStart: 28 }).data; // 4 blocks

// A VAB header: programs 0 and 3 have tones, samples 1 and 2.
const header = (o = {}) => {
  const vh = new Uint8Array(32 + 2048 + 2 * 512 + 512),
    dv = new DataView(vh.buffer);
  dv.setUint32(0, 0x56414270, true); // "pBAV"
  dv.setUint32(4, 7, true);
  dv.setUint32(12, vh.length + short.length + looped.length, true);
  dv.setUint16(18, 2, true); // programs with tones
  dv.setUint16(20, 4, true); // tones
  dv.setUint16(22, o.samples ?? 2, true);
  vh[24] = 127; // bank volume
  vh[25] = 64; // bank pan
  const program = (p, tones, volume, pan) => {
    const at = 32 + p * 16;
    [vh[at], vh[at + 1], vh[at + 4]] = [tones, volume, pan];
  };
  const tone = (block, slot, t) => {
    const at = 32 + 2048 + block * 512 + slot * 32;
    [vh[at + 1], vh[at + 2], vh[at + 3], vh[at + 4], vh[at + 5]] = [
      t.mode,
      t.vol,
      t.pan,
      t.center,
      t.shift,
    ];
    [vh[at + 6], vh[at + 7], vh[at + 12], vh[at + 13]] = [t.min, t.max, 2, t.pbmax];
    dv.setUint16(at + 16, t.adsr1, true);
    dv.setUint16(at + 18, t.adsr2, true);
    dv.setInt16(at + 22, t.vag, true);
  };
  const base = { mode: 0, vol: 127, pan: 64, center: 60, shift: 0, min: 0, max: 127, pbmax: 2 };
  program(0, 1, 127, 64);
  tone(0, 0, { ...base, vol: 100, shift: 10, pbmax: 12, adsr1: 0x000f, adsr2: 0x0020, vag: 1 });
  program(3, 3, 64, 32);
  tone(1, 0, { ...base, mode: 4, center: 48, max: 59, adsr1: 0x000f, adsr2: 0, vag: o.vag ?? 2 });
  tone(1, 1, { ...base, adsr1: 0, adsr2: 0, vag: 0 }); // plays no sample
  tone(1, 2, { ...base, pan: 127, min: 60, adsr1: 0x000f, adsr2: 0, vag: 1 });
  const sizes = 32 + 2048 + 2 * 512;
  dv.setUint16(sizes + 2, short.length / 8, true);
  dv.setUint16(sizes + 4, looped.length / 8, true);
  return vh;
};
const body = Uint8Array.from([...short, ...looped]);

{
  const { bank, samples } = readVab(header(), body);
  const full = adsrFromRegisters(0x000f, 0);
  eq(Object.keys(bank), ['0', '3'], 'programs with tones');
  eq(bank[0], [
    {
      sound: 'vab1',
      keyLow: 0,
      keyHigh: 127,
      root: 60,
      fine: 10,
      volume: 100,
      pan: 64,
      adsr: adsrFromRegisters(0x000f, 0x0020),
      bendRange: 12,
    },
  ]);
  const t3 = { keyLow: 0, keyHigh: 127, root: 60, fine: 0, adsr: full, bendRange: 2 };
  eq(bank[3], [
    // Volume 127 x 64 / 127; pan 64 with the program's 32 (left of center by 32).
    { ...t3, sound: 'vab2', keyHigh: 59, root: 48, volume: 64, pan: 32, reverb: true },
    { ...t3, sound: 'vab1', keyLow: 60, volume: 64, pan: 95 },
  ]);
  eq(
    samples.map((s) => [s.name, s.sample.rate, [...s.sample.data]]),
    [
      ['vab1', 44100, [...short]],
      ['vab2', 44100, [...looped]],
    ],
  );
  // One file: the body after the header. Names of the game's own.
  const one = readVab(Uint8Array.from([...header(), ...body]), undefined, {
    name: (n) => `kit/${n}`,
  });
  eq([one.bank[3][0].sound, one.samples[1].name], ['kit/2', 'kit/2']);

  // Played: program 3, key 55 is the first tone; key 72 the third.
  const spu = new VirtualSpu(),
    seq = new SpuSequencer(spu);
  for (const s of samples) spu.load(s.name, s.sample);
  seq.load(
    'song',
    {
      resolution: 96,
      tempo: 500000,
      events: [
        { at: 0, ch: 0, type: 'program', program: 3 },
        { at: 0, ch: 0, type: 'on', key: 55, velocity: 127 },
        { at: 0, ch: 0, type: 'on', key: 72, velocity: 127 },
      ],
      length: 96,
    },
    bank,
  );
  seq.play('song');
  eq(
    spu.voices.filter(Boolean).map((v) => [v.sound, v.pitch, v.reverb]),
    [
      ['vab2', 6137, true], // 7 semitones above its center key 48
      ['vab1', 8192, false],
    ],
  );
}

// Files that are not VABs or do not hold together.
{
  throws(() => readVab(new Uint8Array(64)), /not a VAB header/);
  throws(() => readVab(header().subarray(0, 3000), body), /header is cut short \(3000 of 3616/);
  throws(() => readVab(header({ vag: 3 }), body), /plays sample 3 of 2/);
  throws(() => readVab(header(), body.subarray(0, 40)), /sample 2 runs past the body \(40 bytes\)/);
  throws(() => readVab(header({ samples: 300 }), body), /2 programs, 300 samples/);
}

console.log(`PASS poly-spu-vab (${checks} checks)`);
