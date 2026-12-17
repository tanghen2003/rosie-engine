// Music data for SpuSequencer, in the shape the era's sequenced music had: MIDI-like
// events in ticks (note on and off, program, controller, pitch bend, tempo) played with a
// bank of programs, each a list of tones (a sample over a range of keys, with its root
// key, fine tuning, volume, pan, envelope and bend range). readSeq turns a SEQ file into
// a SpuSong; the bank is the game's (an instrument file's tone tables, or written by
// hand).
//
// Also the integer arithmetic the sequencer plays with:
// - tonePitch: a key, bent, to the 4.12 pitch VirtualSpu takes. Intervals are in 1/128ths
//   of a semitone, through a table of 2^(i/1536) built at load from + - * / alone, so it
//   is the same in every engine.
// - toneVolume: velocity, channel volume, expression and the tone's volume, panned, to the
//   [left, right] volume VirtualSpu takes (0..128 each; the center is full on both sides).
import { Adsr, checkAdsr } from './SpuEnvelope.js';

type SpuTone = {
  sound: string; // a sound loaded in the VirtualSpu
  keyLow?: number; // the keys it plays (default 0..127)
  keyHigh?: number;
  root?: number; // the key at which the sample plays at its recorded rate (default 60)
  fine?: number; // 0..127: 1/128ths of a semitone higher (default 0)
  volume?: number; // 0..127 (default 127)
  pan?: number; // 0..127, 64 the center (default)
  adsr?: Adsr; // default: full while held, silent at release
  reverb?: boolean;
  bendRange?: number; // semitones a full bend moves (0..48, default 2)
};
// Programs by number: the tones that sound for a note (several sound together).
type SpuBank = Readonly<Record<number, readonly SpuTone[]>>;

type SpuSongEvent =
  | { at: number; ch: number; type: 'on'; key: number; velocity: number }
  | { at: number; ch: number; type: 'off'; key: number }
  | { at: number; ch: number; type: 'program'; program: number }
  | { at: number; ch: number; type: 'control'; control: number; value: number }
  | { at: number; ch: number; type: 'bend'; value: number } // -8192..8191
  | { at: number; type: 'tempo'; tempo: number };

type SpuSong = {
  resolution: number; // ticks per quarter note
  tempo: number; // microseconds per quarter note at the start
  events: readonly SpuSongEvent[]; // in the order of `at`
  length?: number; // the tick the song ends at (default: its last event's)
  loop?: { start: number; end: number }; // ticks; played again from start at end
};

const isInt = (n: unknown, lo: number, hi: number): n is number =>
  Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;

// Throws unless the event's fields are in range.
function checkEvent(e: SpuSongEvent, i: number): void {
  const bad = (what: string) => {
    throw new RangeError(`song event ${i} (${e.type}): ${what}`);
  };
  if (e.type === 'tempo') {
    if (!isInt(e.tempo, 1, 0xffffff)) bad(`tempo ${e.tempo}`);
    return;
  }
  if (!isInt(e.ch, 0, 15)) bad(`channel ${e.ch}`);
  if (e.type === 'on' || e.type === 'off') {
    if (!isInt(e.key, 0, 127)) bad(`key ${e.key}`);
    if (e.type === 'on' && !isInt(e.velocity, 0, 127)) bad(`velocity ${e.velocity}`);
  } else if (e.type === 'program') {
    if (!isInt(e.program, 0, 127)) bad(`program ${e.program}`);
  } else if (e.type === 'control') {
    if (!isInt(e.control, 0, 127) || !isInt(e.value, 0, 127)) bad(`${e.control} = ${e.value}`);
  } else if (e.type === 'bend') {
    if (!isInt(e.value, -8192, 8191)) bad(`value ${e.value}`);
  } else bad('unknown type');
}

// Throws unless the song is whole: positive timing, events in order, a loop inside it.
function checkSong(song: SpuSong): void {
  if (!isInt(song.resolution, 1, 0xffff))
    throw new RangeError(`song resolution ${song.resolution}`);
  if (!isInt(song.tempo, 1, 0xffffff)) throw new RangeError(`song tempo ${song.tempo}`);
  let last = 0;
  song.events.forEach((e, i) => {
    if (!isInt(e.at, last, Number.MAX_SAFE_INTEGER))
      throw new RangeError(`song event ${i}: at ${e.at}, before ${last} or not a tick`);
    last = e.at;
    checkEvent(e, i);
  });
  const end = songLength(song);
  if (!isInt(end, last, Number.MAX_SAFE_INTEGER)) throw new RangeError(`song length ${end}`);
  const l = song.loop;
  if (l && (!isInt(l.start, 0, end) || !isInt(l.end, l.start + 1, end)))
    throw new RangeError(`song loop ${l.start}..${l.end} in a song of ${end} ticks`);
}

function songLength(song: SpuSong): number {
  return song.length ?? song.events[song.events.length - 1]?.at ?? 0;
}

// Throws unless every tone is in range and its sound is loaded (`has`).
function checkBank(bank: SpuBank, has: (sound: string) => boolean): void {
  for (const [p, tones] of Object.entries(bank))
    tones.forEach((t, i) => {
      const where = `bank program ${p} tone ${i}`;
      if (!has(t.sound)) throw new RangeError(`${where}: no sound ${t.sound}`);
      const fields: [string, number | undefined, number, number][] = [
        ['keyLow', t.keyLow, 0, 127],
        ['keyHigh', t.keyHigh, 0, 127],
        ['root', t.root, 0, 127],
        ['fine', t.fine, 0, 127],
        ['volume', t.volume, 0, 127],
        ['pan', t.pan, 0, 127],
        ['bendRange', t.bendRange, 0, 48],
      ];
      for (const [k, v, lo, hi] of fields)
        if (v !== undefined && !isInt(v, lo, hi)) throw new RangeError(`${where}: ${k} ${v}`);
      if (t.adsr) checkAdsr(t.adsr);
    });
}

// 2^(i / 1536) for i in 0..1535, in 16.16: a series for e^x with x = i ln 2 / 1536, using
// + - * / only, rounded.
const STEPS = 1536,
  LN2 = 0.6931471805599453,
  POW2 = Array.from({ length: STEPS }, (_, i) => {
    const x = (i * LN2) / STEPS;
    let term = 1,
      sum = 1;
    for (let n = 1; n < 16; n++) sum += term = (term * x) / n;
    return Math.round(sum * 65536);
  });

// The 4.12 pitch of `key` on a tone, bent by `bend` (-8192..8191), 1..16383 (the hardware's
// range: notes past it stay at its ends).
function tonePitch(t: SpuTone, key: number, bend: number): number {
  const d =
      (key - (t.root ?? 60)) * 128 + (t.fine ?? 0) + Math.trunc((bend * (t.bendRange ?? 2)) / 64),
    oct = Math.floor(d / STEPS),
    p = POW2[d - oct * STEPS]!;
  const pitch =
    oct >= 0 ? (p * (1 << Math.min(oct, 8))) >> 4 : Math.floor(p / (1 << Math.min(-oct, 24)) / 16);
  return pitch < 1 ? 1 : pitch > 16383 ? 16383 : pitch;
}

const FULL4 = 127 * 127 * 127 * 127;

// The [left, right] volume of a note: velocity, channel volume and expression (0..127) and
// the tone's volume, at the pan of the channel and the tone together (64 each: center).
function toneVolume(
  t: SpuTone,
  velocity: number,
  volume: number,
  expression: number,
  pan: number,
): [number, number] {
  const v = Math.trunc((128 * velocity * volume * expression * (t.volume ?? 127)) / FULL4),
    p0 = pan + (t.pan ?? 64) - 64,
    p = p0 < 0 ? 0 : p0 > 127 ? 127 : p0;
  return [Math.trunc((v * Math.min(128 - p, 64)) / 64), Math.trunc((v * Math.min(p + 1, 64)) / 64)];
}

export {
  SpuTone,
  SpuBank,
  SpuSongEvent,
  SpuSong,
  checkSong,
  checkBank,
  songLength,
  tonePitch,
  toneVolume,
};
