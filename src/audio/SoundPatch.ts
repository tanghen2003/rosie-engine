// An instrument for the sound unit: one or more slots that sound together as a note. Each
// slot plays a wave (or noise) with its own envelope and level, and may have its phase
// moved by the output of other slots, which is FM: a slot that is only heard through
// another one is a modulator (`out: 0`).
//
//   // A bell: one sine moves another's phase, 3.5 times as fast and dying away sooner.
//   const bell: SoundPatch = [
//     { wave: 'sine', ratio: 3.5, level: 24, envelope: { fade: 30000 } },
//     { wave: 'sine', by: 0, depth: 10, out: 6, envelope: { fade: 90000 } },
//   ];
//
// - by: the slots (one or two places in the patch) that modulate this one, averaged. An
//   earlier slot is heard as it is now, a later one as it was a sample ago, and the slot
//   itself (feedback) as the mean of its last two samples.
// - depth: 5..15; a full output moves the phase by 2^depth samples either way, which for a
//   1024-sample sine is pi at 9, and twice as much with each step. 0..4: not at all.
// - level: attenuation in steps of 0.375 dB, 0..255.
// - out, effect: what goes to the speakers and to the reverb: 0 nothing, 7 all, and 6 dB
//   less with each step down to 1 (36 dB less).
// - pan: -15 (left) .. 15 (right), 3 dB less on the far side with each step.
// - lfo: a slow triangle that moves the pitch (vibrato) and the level (tremolo).
import { SoundLfo } from './SoundLfo.js';
import { SoundEnvelope, checkEnvelope } from './SoundEnvelope.js';

type SoundSlot = {
  wave: string; // a loaded wave, or 'noise'
  ratio?: number; // times the note's pitch, in 1/64ths (default 1)
  fixed?: boolean; // always at the wave's root, whatever the note
  level?: number; // default 0: full
  envelope?: SoundEnvelope;
  by?: number | readonly [number, number];
  depth?: number; // default 9
  out?: number; // default 7
  effect?: number; // default 0
  pan?: number; // default 0
  lfo?: SoundLfo;
};
type SoundPatch = readonly SoundSlot[];

// A slot with its defaults, as the mixer uses it.
type CheckedSlot = {
  wave: string;
  ratio: number;
  fixed: boolean;
  level: number;
  envelope: Required<SoundEnvelope>;
  by: readonly [number, number] | null;
  depth: number;
  out: number;
  effect: number;
  pan: number;
  lfo: Required<SoundLfo> | null;
};

function checkPatch(name: string, p: SoundPatch, hasWave: (w: string) => boolean): CheckedSlot[] {
  if (!Array.isArray(p) || p.length < 1 || p.length > 32)
    throw new RangeError(`patch ${name}: 1 to 32 slots`);
  const slots = p.map((s: SoundSlot, i) => checkSlot(`patch ${name} slot ${i}`, s, p.length));
  for (const s of slots)
    if (s.wave !== 'noise' && !hasWave(s.wave))
      throw new RangeError(`patch ${name}: no wave ${s.wave}`);
  if (!slots.some((s) => s.out || s.effect)) throw new RangeError(`patch ${name} is never heard`);
  return slots;
}

function checkSlot(where: string, s: SoundSlot, count: number): CheckedSlot {
  const whole = (k: string, v: number, lo: number, hi: number) => {
    if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${where}: ${k} ${v}`);
    return v;
  };
  const { ratio = 1, by, lfo } = s;
  whole('ratio (in 1/64ths)', ratio * 64, 1, 32 * 64);
  const pair = by === undefined ? null : typeof by === 'number' ? ([by, by] as const) : by;
  pair?.forEach((b) => whole('by', b, 0, count - 1));
  return {
    wave: s.wave,
    ratio,
    fixed: !!s.fixed,
    level: whole('level', s.level ?? 0, 0, 255),
    envelope: checkEnvelope(where, s.envelope ?? {}),
    by: pair,
    depth: whole('depth', s.depth ?? 9, 0, 15),
    out: whole('out', s.out ?? 7, 0, 7),
    effect: whole('effect', s.effect ?? 0, 0, 7),
    pan: whole('pan', s.pan ?? 0, -15, 15),
    lfo: lfo
      ? {
          rate: whole('lfo rate', lfo.rate, 0, 31),
          pitch: whole('lfo pitch', lfo.pitch ?? 0, 0, 7),
          level: whole('lfo level', lfo.level ?? 0, 0, 7),
        }
      : null,
  };
}

export { SoundPatch, SoundSlot, CheckedSlot, checkPatch };
