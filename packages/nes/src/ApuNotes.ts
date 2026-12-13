// Notes to a sound chip score: a small authoring helper for NesApuSynth.
//
// A note names a channel, a start frame, a length in frames and a pitch (a MIDI note number,
// 69 = A 440 Hz; for noise, the noise period index 0..15). It becomes the register writes a
// simple NES sound driver makes: constant volume with the length counter halted, a write of
// the period at the start, volume 0 (or the triangle's linear counter 0) at the end.
// Pitches come from a table of twelve frequencies and octave doubling, so the timer periods
// are exact integers on every machine.
import { ApuRegisterWrite, NesApuScore } from './NesApuSynth.js';
import { ApuRegion, CPU_HZ } from './ApuTables.js';

type ApuNoteChannel = 'pulse1' | 'pulse2' | 'triangle' | 'noise';
type ApuNote = {
  channel: ApuNoteChannel;
  frame: number;
  frames: number;
  // MIDI note number (pulse, triangle), or the noise period index 0..15 (noise).
  pitch: number;
  // 0..15, default 15 (not used by the triangle).
  volume?: number;
  // Pulse duty 0..3 (12.5%, 25%, 50%, 25% negated), default 2; noise mode 0 or 1, default 0.
  duty?: number;
};

// Octave 4 (MIDI 60..71) in milli-hertz, equal temperament.
const OCTAVE_4 = [
  261626, 277183, 293665, 311127, 329628, 349228, 369994, 391995, 415305, 440000, 466164, 493883,
];
const BIT: Record<ApuNoteChannel, number> = { pulse1: 1, pulse2: 2, triangle: 4, noise: 8 };

// Frequency of MIDI note `n` in milli-hertz.
function noteMilliHz(n: number): number {
  const octave = Math.floor(n / 12) - 5;
  const f = OCTAVE_4[n - Math.floor(n / 12) * 12]!;
  return octave >= 0 ? f * (1 << octave) : f / (1 << -octave);
}

// The timer period that plays MIDI note `n` on a pulse (16 CPU cycles per timer step and
// sequence) or the triangle (32 steps), or -1 when it does not fit 0..2047.
function notePeriod(
  n: number,
  channel: 'pulse1' | 'pulse2' | 'triangle',
  region: ApuRegion = 'ntsc',
): number {
  const steps = channel === 'triangle' ? 32 : 16;
  const p = Math.round((CPU_HZ[region] * 1000) / (steps * noteMilliHz(n))) - 1;
  return p >= 0 && p <= 2047 ? p : -1;
}

function checkNote(n: ApuNote, i: number, frames: number): void {
  const int = (v: unknown, lo: number, hi: number) =>
    Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  const good =
    n.channel in BIT &&
    int(n.frame, 0, frames - 1) &&
    int(n.frames, 1, 1e9) &&
    int(n.volume ?? 15, 0, 15) &&
    int(n.duty ?? (n.channel === 'noise' ? 0 : 2), 0, n.channel === 'noise' ? 1 : 3) &&
    (n.channel === 'noise' ? int(n.pitch, 0, 15) : int(n.pitch, 0, 127));
  if (!good) throw new RangeError(`note ${i}`);
}

// The writes that start and end one note.
function noteWrites(
  n: ApuNote,
  region: ApuRegion,
  i: number,
): [ApuRegisterWrite[], ApuRegisterWrite[]] {
  const c = n.channel,
    vol = n.volume ?? 15;
  if (c === 'noise') {
    const r0 = 0x30 | vol;
    return [
      [
        { frame: 0, target: c, reg: 0, value: r0 },
        { frame: 0, target: c, reg: 2, value: ((n.duty ?? 0) << 7) | n.pitch },
        { frame: 0, target: c, reg: 3, value: 0 },
      ],
      [{ frame: 0, target: c, reg: 0, value: 0x30 }],
    ];
  }
  const p = notePeriod(n.pitch, c, region);
  if (p < 0) throw new RangeError(`note ${i}: pitch ${n.pitch} is out of the ${c}'s range`);
  const on: ApuRegisterWrite[] = [];
  if (c === 'triangle') on.push({ frame: 0, target: c, reg: 0, value: 0xff });
  else
    on.push(
      { frame: 0, target: c, reg: 0, value: ((n.duty ?? 2) << 6) | 0x30 | vol },
      { frame: 0, target: c, reg: 1, value: 0x08 },
    );
  on.push(
    { frame: 0, target: c, reg: 2, value: p & 255 },
    { frame: 0, target: c, reg: 3, value: p >> 8 },
  );
  const off = c === 'triangle' ? 0x80 : ((n.duty ?? 2) << 6) | 0x30;
  return [on, [{ frame: 0, target: c, reg: 0, value: off }]];
}

// A score of `frames` frames (looping from `loop` when given) playing `notes`. A note's end
// write comes before a later note's start in the same frame; ends past the score are left out.
function scoreFromNotes(
  notes: readonly ApuNote[],
  o: { frames: number; loop?: number; region?: ApuRegion },
): NesApuScore {
  if (!Number.isInteger(o.frames) || o.frames < 1) throw new RangeError('frames');
  const ends: ApuRegisterWrite[] = [],
    starts: ApuRegisterWrite[] = [];
  let used = 0;
  notes.forEach((n, i) => {
    checkNote(n, i, o.frames);
    used |= BIT[n.channel];
    const [on, off] = noteWrites(n, o.region ?? 'ntsc', i);
    for (const w of on) starts.push({ ...w, frame: n.frame });
    const end = n.frame + n.frames;
    if (end < o.frames) for (const w of off) ends.push({ ...w, frame: end });
  });
  const writes = [{ frame: 0, target: 'status' as const, reg: 0, value: used }, ...ends, ...starts];
  writes.sort((a, b) => a.frame - b.frame);
  const score: NesApuScore = { frames: o.frames, writes };
  if (o.loop !== undefined) score.loop = o.loop;
  return score;
}

export { ApuNote, ApuNoteChannel, notePeriod, scoreFromNotes };
