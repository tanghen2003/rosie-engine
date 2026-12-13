// A voice's volume envelope (attack, decay, sustain, release) as a pure function of time:
// the level at output sample t after key on, given when the key was released. No running
// state, so a voice can be heard from any point (after a restore, a seek) and every engine
// computes the same levels.
// - attack: samples from silence to full (0: full at once), always a straight line;
// - decay: samples from full down to `sustain`;
// - sustain: the level held while the key is down, 0..32767;
// - release: samples from the level at release down to silence;
// - curve: 'linear' (default) or 'exp', which falls fast and then slowly (a square curve
//   that reaches its target exactly at the end), close to the era's exponential modes.
// Times are capped at ADSR_MAX_SAMPLES (ten seconds at 44.1 kHz), which keeps the integer
// products exact.
// adsrFromRegisters turns the era's two envelope register words into an Adsr by running
// the hardware's integer steps once per phase and counting the samples each takes.

type Adsr = {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  curve?: 'linear' | 'exp';
};

const ENV_FULL = 32767,
  ADSR_MAX_SAMPLES = 441000;
const ADSR_HOLD: Adsr = { attack: 0, decay: 0, sustain: ENV_FULL, release: 0 };

// Throws unless every time is a whole number of samples within the cap and the sustain
// level is in range.
function checkAdsr(a: Adsr): void {
  for (const k of ['attack', 'decay', 'release'] as const) {
    const v = a[k];
    if (!Number.isInteger(v) || v < 0 || v > ADSR_MAX_SAMPLES)
      throw new RangeError(`adsr ${k} ${v}`);
  }
  if (!Number.isInteger(a.sustain) || a.sustain < 0 || a.sustain > ENV_FULL)
    throw new RangeError(`adsr sustain ${a.sustain}`);
  if (a.curve !== undefined && a.curve !== 'linear' && a.curve !== 'exp')
    throw new RangeError(`adsr curve ${String(a.curve)}`);
}

// From `from` toward `to`, r samples into d.
function fall(a: Adsr, from: number, to: number, r: number, d: number): number {
  const left = d - r;
  if (a.curve === 'exp') return to + Math.trunc(((from - to) * left * left) / (d * d));
  return to + Math.trunc(((from - to) * left) / d);
}

// The level before any release, t samples after key on.
function held(a: Adsr, t: number): number {
  if (t < a.attack) return Math.trunc((ENV_FULL * t) / a.attack);
  const r = t - a.attack;
  return r < a.decay ? fall(a, ENV_FULL, a.sustain, r, a.decay) : a.sustain;
}

// The level, 0..32767, t samples after key on; `off` is when the key was released (in
// samples after key on), or null while it is held.
function envelopeAt(a: Adsr, t: number, off: number | null): number {
  if (off === null || t < off) return held(a, t);
  const r = t - off;
  return r >= a.release ? 0 : fall(a, held(a, off), 0, r, a.release);
}

// One phase of the era's envelope: a rate (shift 0..31, step) and a mode.
type EnvPhase = { shift: number; step: number; exp: boolean };

// Samples the hardware takes to move from `from` to `to` (capped at ADSR_MAX_SAMPLES). A
// step comes every 1 << (shift - 11) samples and is step << (11 - shift); an exponential
// rise steps four times as slowly above 0x6000, an exponential fall scales each step by
// the level / 0x8000. Slow rates (shift 20 and up wait past the cap for one step, so the
// hardware's never-moving rate 0x7f) give the cap.
function phaseSamples(p: EnvPhase, from: number, to: number): number {
  const down = to < from;
  if (from === to) return 0;
  const wait = 1 << Math.max(0, p.shift - 11),
    size = p.step * (1 << Math.max(0, 11 - p.shift));
  let level = from,
    t = 0;
  while (down ? level > to : level < to) {
    if (p.exp && !down && level > 0x6000) t += wait * 4;
    else t += wait;
    level += p.exp && down ? (size * level) >> 15 : size;
    level = level < 0 ? 0 : level > ENV_FULL ? ENV_FULL : level;
    if (t >= ADSR_MAX_SAMPLES) return ADSR_MAX_SAMPLES;
  }
  return t;
}

// An Adsr from the era's envelope registers, two 16-bit words:
// - adsr1: attack mode (bit 15, 1 = exp), attack shift (14..10) and step (9..8, 7 - n),
//   decay shift (7..4, step -8, always exp), sustain level (3..0, (n + 1) * 0x800);
// - adsr2: sustain mode (15), direction (14) shift (12..8) and step (7..6), release mode
//   (5) and shift (4..0, step -8).
// The hardware runs at 44.1 kHz, as the mixer does, so the times need no scaling. What an
// Adsr cannot say is approximated: the attack is a straight line of the same length; the
// sustain phase holds its level (its own slope is dropped); the release is timed from the
// sustain level; one curve serves the decay and the release, 'exp' unless both are linear
// (no decay to do and a linear release).
function adsrFromRegisters(adsr1: number, adsr2: number): Adsr {
  for (const [k, v] of [
    ['adsr1', adsr1],
    ['adsr2', adsr2],
  ] as const)
    if (!Number.isInteger(v) || v < 0 || v > 0xffff) throw new RangeError(`${k} ${v}: 0..0xffff`);
  const sustain = Math.min(ENV_FULL, ((adsr1 & 15) + 1) * 0x800),
    attack = phaseSamples(
      { shift: (adsr1 >> 10) & 31, step: 7 - ((adsr1 >> 8) & 3), exp: (adsr1 & 0x8000) !== 0 },
      0,
      ENV_FULL,
    ),
    decay = phaseSamples({ shift: (adsr1 >> 4) & 15, step: -8, exp: true }, ENV_FULL, sustain),
    expRelease = (adsr2 & 0x20) !== 0,
    release = phaseSamples({ shift: adsr2 & 31, step: -8, exp: expRelease }, sustain, 0);
  const curve = decay > 0 || expRelease ? 'exp' : 'linear';
  return { attack, decay, sustain, release, curve };
}

export { Adsr, ADSR_HOLD, ADSR_MAX_SAMPLES, ENV_FULL, adsrFromRegisters, checkAdsr, envelopeAt };
