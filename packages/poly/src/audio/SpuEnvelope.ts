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

export { Adsr, ADSR_HOLD, ADSR_MAX_SAMPLES, ENV_FULL, checkAdsr, envelopeAt };
