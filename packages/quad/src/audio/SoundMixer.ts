// Turns a QuadSound's state into sound: for each video frame, that frame's 44.1 kHz stereo
// 16-bit samples (735 at 60 frames a second), left and right by turns. Integer samples and
// levels, so the same states give the same sound on every engine; tests hash it.
//
// Where a slot reads its wave and how loud it is follow from the state alone. What carries
// over from frame to frame is the last two samples of slots that others hear a sample late
// (feedback, and modulation by a later slot) and the reverb's delay lines. Both start empty
// when a frame does not follow the last one mixed (a restore, a seek).
//
// mix() gives the same samples again when it is called twice for a frame.
import { SpuReverb } from '@rosie-engine/poly/audio';
import { QuadSound, SoundNote, SoundState } from './QuadSound.js';
import { SILENT, attenuation } from './SoundEnvelope.js';
import { tremolo, vibrato } from './SoundLfo.js';
import { CheckedSlot } from './SoundPatch.js';
import { STEP_BITS, waveAt } from './SoundWave.js';

const ONE = 1 << STEP_BITS;

// Attenuation (64 units: 6 dB) to a factor of 32768: each unit is the 64th root of a half,
// found by halving the interval, as Math.pow may differ between engines.
const GAIN = (() => {
  const root = (x: number) => {
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (mid * mid < x) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  let unit = 0.5;
  for (let i = 0; i < 6; i++) unit = root(unit);
  const out = new Int32Array(SILENT + 1);
  for (let i = 0, v = 32768; i < SILENT; i++, v *= unit) out[i] = Math.round(v);
  return out;
})();

// What one slot of a note needs for a frame.
type Part = {
  slot: CheckedSlot;
  wave: ReturnType<QuadSound['waves']['get']>;
  wide: number; // how far 8-bit samples are shifted up
  step: number;
  place: number; // where the wave is at the frame's start, vibrato aside
  left: number; // factors of 32768
  right: number;
  effect: number;
};
// The last two samples of each slot of a note, newest first.
type Past = Int32Array;

const clamp16 = (v: number) => (v < -32768 ? -32768 : v > 32767 ? 32767 : v);
// 0 nothing, 7 all, 6 dB less with each step down.
const sendGain = (level: number) => (level ? 32768 >> (7 - level) : 0);
const panGain = (steps: number) => (steps >= 15 ? 0 : steps > 0 ? GAIN[steps * 32]! : 32768);

// White noise: sample t of note `seed`, with no state to keep.
function noise(seed: number, t: number): number {
  let h = Math.imul(t + 1, 0x9e3779b1) ^ Math.imul(seed + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >> 16;
}

// A part's wave at a place (units of 1 / ONE sample), between two samples.
function read(p: Part, place: number): number {
  const w = p.wave!,
    i = Math.floor(place / ONE),
    a = waveAt(w, i);
  if (a < 0) return 0;
  const b = waveAt(w, i + 1),
    va = w.data[a]! << p.wide,
    vb = b < 0 ? 0 : w.data[b]! << p.wide;
  return va + (((vb - va) * ((place - i * ONE) >> 6)) >> 12);
}

class SoundMixer {
  private readonly out: Int16Array;
  private readonly left: Int32Array;
  private readonly right: Int32Array;
  private readonly send: Int32Array;
  // By note: its slots' last samples when the frame last mixed began, and when it ended.
  private before = new Map<number, Past>();
  private after = new Map<number, Past>();
  private reverb: SpuReverb | null = null;
  private last: SoundState | null = null;
  private lastMuted = 0;

  constructor(readonly sound: QuadSound) {
    const n = sound.samplesPerFrame;
    this.out = new Int16Array(n * 2);
    [this.left, this.right, this.send] = [new Int32Array(n), new Int32Array(n), new Int32Array(n)];
  }

  // The samples of a frame, the unit's current one unless another is given. The array is
  // used again by the next call. Bit i of `muted` silences the notes of song channel i.
  mix(state: SoundState = this.sound.state, muted = 0): Int16Array {
    if (state === this.last && muted === this.lastMuted) return this.out;
    this.carry(state);
    for (const a of [this.left, this.right, this.send]) a.fill(0);
    for (const n of state.notes)
      if (n.channel === null || !(muted & (1 << n.channel))) this.addNote(n, state.frame);
    const rv = this.reverb,
      mix = state.reverb?.mix ?? 0;
    for (let i = 0; i < this.left.length; i++) {
      const wet = rv ? (rv.step(this.send[i]!) * mix) >> 7 : 0;
      this.out[i * 2] = clamp16(this.left[i]! + wet);
      this.out[i * 2 + 1] = clamp16(this.right[i]! + wet);
    }
    [this.last, this.lastMuted] = [state, muted];
    return this.out;
  }

  // Readies what goes over from frame to frame: kept when this frame follows the last one,
  // put back when it is the same one again, and emptied otherwise.
  private carry(state: SoundState): void {
    const r = state.reverb,
      on = this.last ? state.frame - this.last.frame : -1,
      old = this.reverb?.settings;
    if (!r) this.reverb = null;
    else if (!old || old.bytes !== r.bytes || old.feedback !== r.feedback)
      this.reverb = new SpuReverb({ ...r });
    else if (on === 0) this.reverb!.rewind();
    else if (on !== 1) this.reverb!.clear();
    this.reverb?.mark();
    if (on === 1) this.before = this.after;
    else if (on !== 0) this.before = new Map();
    this.after = new Map();
  }

  private addNote(n: SoundNote, frame: number): void {
    const count = this.sound.samplesPerFrame,
      t0 = (frame - n.on) * count,
      off = n.off === null ? null : (n.off - n.on) * count,
      parts = this.partsOf(n, t0),
      past: Past = this.before.get(n.id)?.slice() ?? new Int32Array(parts.length * 2),
      now = new Int32Array(parts.length),
      noiseSeed = n.id * 32;
    for (let i = 0; i < count; i++) {
      const t = t0 + i;
      let send = 0;
      for (let k = 0; k < parts.length; k++) {
        const p = parts[k]!,
          v = sampleOf(p, t, i, off, modulation(p.slot, k, now, past), noiseSeed + k);
        now[k] = v;
        this.left[i]! += (v * p.left) >> 15;
        this.right[i]! += (v * p.right) >> 15;
        send += (v * p.effect) >> 15;
      }
      this.send[i]! += send;
      for (let k = 0; k < now.length; k++) {
        past[k * 2 + 1] = past[k * 2]!;
        past[k * 2] = now[k]!;
      }
    }
    this.after.set(n.id, past);
  }

  private partsOf(n: SoundNote, t0: number): Part[] {
    return this.sound.patches.get(n.patch)!.map((slot, i) => {
      const wave = this.sound.waves.get(slot.wave),
        pan = Math.max(-15, Math.min(15, slot.pan + n.pan)),
        loud = (level: number) => Math.trunc((sendGain(level) * n.volume) / 128),
        out = loud(slot.out);
      return {
        slot,
        wave,
        wide: wave?.data instanceof Int8Array ? 8 : 0,
        step: this.sound.step(slot, n.key),
        place: this.sound.placeOf(slot, n, i, t0),
        left: Math.trunc((out * panGain(pan)) / 32768),
        right: Math.trunc((out * panGain(-pan)) / 32768),
        effect: loud(slot.effect),
      };
    });
  }
}

// What moves slot k's phase: the mean of its two inputs.
function modulation(s: CheckedSlot, k: number, now: Int32Array, past: Past): number {
  if (!s.by || s.depth < 5) return 0;
  const [x, y] = s.by;
  const a = input(x, k, now, past);
  return x === y ? a : (a + input(y, k, now, past)) >> 1;
}

// Slot j as slot k hears it: now, a sample late, or for itself the mean of the last two.
function input(j: number, k: number, now: Int32Array, past: Past): number {
  if (j < k) return now[j]!;
  return j > k ? past[j * 2]! : (past[j * 2]! + past[j * 2 + 1]!) >> 1;
}

// A part's output t samples after the note began, the i-th of this frame.
function sampleOf(
  p: Part,
  t: number,
  i: number,
  off: number | null,
  mod: number,
  seed: number,
): number {
  const s = p.slot,
    quiet = attenuation(s.envelope, t, off) + s.level * 4 + tremolo(s.lfo, t);
  if (quiet >= SILENT) return 0;
  let v: number;
  if (!p.wave) v = noise(seed, t);
  else {
    let place = p.place + i * p.step;
    if (s.lfo?.pitch) place += Math.trunc(vibrato(s.lfo, t) * p.step);
    // A full output (32768) moves the phase by 2^depth samples.
    if (mod) place += mod * (1 << (s.depth + STEP_BITS - 15));
    v = read(p, place);
  }
  return (v * GAIN[quiet]!) >> 15;
}

export { SoundMixer };
