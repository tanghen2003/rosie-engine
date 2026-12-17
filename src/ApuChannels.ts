// The NES sound chip's tone channels (two pulses, triangle, noise), as plain-data state and
// functions, so a whole chip copies with structuredClone (keyframes for seeking).
//
// Each channel has a timer that counts down CPU cycles (`wait`); when it reaches 0 the
// channel steps its sequence and reloads. The chip (Apu2A03) runs all timers together and
// clocks envelopes, sweeps, length and linear counters from its frame counter.
// Register numbers are 0..3 within a channel, in the hardware's order.
import { LENGTH_TABLE, DUTY_TABLE, TRIANGLE_TABLE } from './ApuTables.js';

type Envelope = { start: boolean; divider: number; decay: number; loop: boolean };
type EnvelopeRegs = { constant: boolean; volume: number; env: Envelope };

type PulseState = EnvelopeRegs & {
  // Pulse 1 negates its sweep with one's complement (one less), pulse 2 with two's.
  first: boolean;
  enabled: boolean;
  duty: number;
  step: number;
  period: number;
  wait: number;
  length: number;
  sweepOn: boolean;
  sweepPeriod: number;
  sweepNegate: boolean;
  sweepShift: number;
  sweepDivider: number;
  sweepReload: boolean;
};

type TriangleState = {
  enabled: boolean;
  control: boolean;
  linearLoad: number;
  linear: number;
  linearReload: boolean;
  step: number;
  period: number;
  wait: number;
  length: number;
};

type NoiseState = EnvelopeRegs & {
  enabled: boolean;
  mode: boolean;
  periodIndex: number;
  wait: number;
  shift: number;
  length: number;
};

const newEnvelope = (): Envelope => ({ start: false, divider: 0, decay: 0, loop: false });

function newPulse(first: boolean): PulseState {
  return {
    first,
    enabled: false,
    constant: false,
    volume: 0,
    env: newEnvelope(),
    duty: 0,
    step: 0,
    period: 0,
    wait: 2,
    length: 0,
    sweepOn: false,
    sweepPeriod: 0,
    sweepNegate: false,
    sweepShift: 0,
    sweepDivider: 0,
    sweepReload: false,
  };
}

function newTriangle(): TriangleState {
  return {
    enabled: false,
    control: false,
    linearLoad: 0,
    linear: 0,
    linearReload: false,
    step: 0,
    period: 0,
    wait: 1,
    length: 0,
  };
}

function newNoise(): NoiseState {
  return {
    enabled: false,
    constant: false,
    volume: 0,
    env: newEnvelope(),
    mode: false,
    periodIndex: 0,
    wait: 4,
    shift: 1,
    length: 0,
  };
}

// ---- Shared units ----

// A quarter-frame clock of an envelope.
function clockEnvelope(env: Envelope, volume: number): void {
  if (env.start) {
    env.start = false;
    env.decay = 15;
    env.divider = volume;
  } else if (env.divider === 0) {
    env.divider = volume;
    if (env.decay > 0) env.decay--;
    else if (env.loop) env.decay = 15;
  } else env.divider--;
}

const envelopeLevel = (c: EnvelopeRegs): number => (c.constant ? c.volume : c.env.decay);

// The length counter loads only while the channel is enabled.
const loadLength = (c: { enabled: boolean; length: number }, v: number) => {
  if (c.enabled) c.length = LENGTH_TABLE[v >> 3]!;
};

// Envelope registers shared by pulse and noise: --LC VVVV (L: loop and length halt).
function writeEnvelopeReg(c: EnvelopeRegs, v: number): void {
  c.env.loop = (v & 0x20) !== 0;
  c.constant = (v & 0x10) !== 0;
  c.volume = v & 15;
}

// ---- Pulse ----

function writePulse(p: PulseState, reg: number, v: number): void {
  if (reg === 0) {
    p.duty = v >> 6;
    writeEnvelopeReg(p, v);
  } else if (reg === 1) {
    p.sweepOn = (v & 0x80) !== 0;
    p.sweepPeriod = (v >> 4) & 7;
    p.sweepNegate = (v & 8) !== 0;
    p.sweepShift = v & 7;
    p.sweepReload = true;
  } else if (reg === 2) p.period = (p.period & 0x700) | v;
  else {
    p.period = (p.period & 0xff) | ((v & 7) << 8);
    loadLength(p, v);
    p.step = 0;
    p.env.start = true;
  }
}

function sweepTarget(p: PulseState): number {
  const change = p.period >> p.sweepShift;
  if (!p.sweepNegate) return p.period + change;
  return p.period - change - (p.first ? 1 : 0);
}

// Silent below period 8 or when the sweep would go past 0x7FF, even with the sweep off.
const pulseMuted = (p: PulseState): boolean => p.period < 8 || sweepTarget(p) > 0x7ff;

function pulseLevel(p: PulseState): number {
  if (!p.length || pulseMuted(p) || !DUTY_TABLE[p.duty]![p.step]) return 0;
  return envelopeLevel(p);
}

// One timer clock: the sequencer counts down; the timer runs at half the CPU clock.
function clockPulse(p: PulseState): void {
  p.step = (p.step + 7) & 7;
  p.wait = 2 * (p.period + 1);
}

function halfFramePulse(p: PulseState): void {
  if (p.length && !p.env.loop) p.length--;
  if (p.sweepDivider === 0 && p.sweepOn && p.sweepShift && !pulseMuted(p))
    p.period = Math.max(0, sweepTarget(p));
  if (p.sweepDivider === 0 || p.sweepReload) {
    p.sweepDivider = p.sweepPeriod;
    p.sweepReload = false;
  } else p.sweepDivider--;
}

// ---- Triangle ----

function writeTriangle(t: TriangleState, reg: number, v: number): void {
  if (reg === 0) {
    t.control = (v & 0x80) !== 0;
    t.linearLoad = v & 0x7f;
  } else if (reg === 2) t.period = (t.period & 0x700) | v;
  else if (reg === 3) {
    t.period = (t.period & 0xff) | ((v & 7) << 8);
    loadLength(t, v);
    t.linearReload = true;
  }
}

// The triangle steps only while both counters are non-zero, and keeps its level otherwise.
function clockTriangle(t: TriangleState): void {
  if (t.length && t.linear) t.step = (t.step + 1) & 31;
  t.wait = t.period + 1;
}

const triangleLevel = (t: TriangleState): number => TRIANGLE_TABLE[t.step]!;

function quarterFrameTriangle(t: TriangleState): void {
  if (t.linearReload) t.linear = t.linearLoad;
  else if (t.linear) t.linear--;
  if (!t.control) t.linearReload = false;
}

// ---- Noise ----

function writeNoise(n: NoiseState, reg: number, v: number): void {
  if (reg === 0) writeEnvelopeReg(n, v);
  else if (reg === 2) {
    n.mode = (v & 0x80) !== 0;
    n.periodIndex = v & 15;
  } else if (reg === 3) {
    loadLength(n, v);
    n.env.start = true;
  }
}

// One timer clock: the 15-bit shift register, fed back from bit 1 (bit 6 in mode 1).
function clockNoise(n: NoiseState, periods: readonly number[]): void {
  const fb = (n.shift ^ (n.shift >> (n.mode ? 6 : 1))) & 1;
  n.shift = (n.shift >> 1) | (fb << 14);
  n.wait = periods[n.periodIndex]!;
}

const noiseLevel = (n: NoiseState): number => (n.length && !(n.shift & 1) ? envelopeLevel(n) : 0);

export {
  PulseState,
  TriangleState,
  NoiseState,
  newPulse,
  newTriangle,
  newNoise,
  clockEnvelope,
  writePulse,
  pulseLevel,
  clockPulse,
  halfFramePulse,
  writeTriangle,
  clockTriangle,
  triangleLevel,
  quarterFrameTriangle,
  writeNoise,
  clockNoise,
  noiseLevel,
};
