// The NES sound chip (2A03's APU) without the CPU: five channels, the frame counter and the
// mixer, driven by register writes and run for a number of CPU cycles.
//
// - Timers are counted in CPU cycles; `run` jumps from one timer event to the next instead
//   of stepping every cycle, and returns the sum of the mixed output over those cycles, so
//   the caller can average it into samples (a box filter).
// - The frame counter runs in 4-step or 5-step mode from its last write, as on hardware; its
//   interrupt and the few cycles' delay after a write are not modelled.
// - All state is plain data (`state`), so a chip copies with structuredClone.
// - `mute` (bit i = channel i in NES_AUDIO_CHANNELS order) silences channels in the mix
//   while they keep running: the sound-effect side owns them for now.
import {
  ApuRegion,
  NOISE_PERIODS,
  DMC_RATES,
  FRAME_STEPS,
  FRAME_LENGTH,
  HALF_STEPS,
  PULSE_MIX,
  TND_MIX,
} from './ApuTables.js';
import {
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
} from './ApuChannels.js';
import { DmcState, DMC_MEMORY, newDmc, writeDmc, enableDmc, clockDmc } from './ApuDmc.js';

// What a register write goes to: a channel (registers 0..3), the status register (channel
// enables, register 0) or the frame counter (register 0).
type ApuTarget = 'pulse1' | 'pulse2' | 'triangle' | 'noise' | 'dmc' | 'status' | 'frameCounter';

type ApuState = {
  pulse1: PulseState;
  pulse2: PulseState;
  triangle: TriangleState;
  noise: NoiseState;
  dmc: DmcState;
  frameMode: 4 | 5;
  frameCycle: number;
  frameStep: number;
};

function newApuState(): ApuState {
  return {
    pulse1: newPulse(true),
    pulse2: newPulse(false),
    triangle: newTriangle(),
    noise: newNoise(),
    dmc: newDmc(),
    frameMode: 4,
    frameCycle: 0,
    frameStep: 0,
  };
}

class Apu2A03 {
  state: ApuState = newApuState();
  private readonly noisePeriods: readonly number[];
  private readonly dmcRates: readonly number[];
  readonly memory: Uint8Array;

  // `memory`: the DMC's sample memory (up to 16 KiB; the rest reads as 0).
  constructor(region: ApuRegion = 'ntsc', memory: Uint8Array = new Uint8Array(0)) {
    if (memory.length > DMC_MEMORY) throw new RangeError('DMC memory is at most 16 KiB');
    this.noisePeriods = NOISE_PERIODS[region];
    this.dmcRates = DMC_RATES[region];
    this.memory = new Uint8Array(DMC_MEMORY);
    this.memory.set(memory);
  }

  write(target: ApuTarget, reg: number, value: number): void {
    const s = this.state,
      v = value & 0xff;
    if (target === 'pulse1' || target === 'pulse2') writePulse(s[target], reg & 3, v);
    else if (target === 'triangle') writeTriangle(s.triangle, reg & 3, v);
    else if (target === 'noise') writeNoise(s.noise, reg & 3, v);
    else if (target === 'dmc') writeDmc(s.dmc, reg & 3, v);
    else if (target === 'status') this.writeStatus(v);
    else if (target === 'frameCounter') {
      s.frameMode = v & 0x80 ? 5 : 4;
      s.frameCycle = s.frameStep = 0;
      if (s.frameMode === 5) {
        this.quarterFrame();
        this.halfFrame();
      }
    } else throw new RangeError(`APU target ${String(target)}`);
  }

  // Bits 0..4 enable pulse 1, pulse 2, triangle, noise and DMC; disabling clears a length.
  private writeStatus(v: number): void {
    const s = this.state;
    const chans = [s.pulse1, s.pulse2, s.triangle, s.noise];
    chans.forEach((c, i) => {
      c.enabled = (v & (1 << i)) !== 0;
      if (!c.enabled) c.length = 0;
    });
    enableDmc(s.dmc, (v & 16) !== 0, this.memory);
  }

  // The mixed output now (0..32767), with the channels in `mute` silent.
  level(mute = 0): number {
    const s = this.state;
    const p = (mute & 1 ? 0 : pulseLevel(s.pulse1)) + (mute & 2 ? 0 : pulseLevel(s.pulse2));
    const t = mute & 4 ? 0 : triangleLevel(s.triangle),
      n = mute & 8 ? 0 : noiseLevel(s.noise),
      d = mute & 16 ? 0 : s.dmc.level;
    return PULSE_MIX[p]! + TND_MIX[3 * t + 2 * n + d]!;
  }

  // Runs `cycles` CPU cycles; returns the sum of the mixed output over them.
  run(cycles: number, mute = 0): number {
    const s = this.state;
    let sum = 0,
      left = cycles,
      level = this.level(mute);
    while (left > 0) {
      const steps = FRAME_STEPS[s.frameMode];
      const frameEvent = s.frameStep < 4 ? steps[s.frameStep]! : FRAME_LENGTH[s.frameMode];
      const k = Math.min(
        left,
        s.pulse1.wait,
        s.pulse2.wait,
        s.triangle.wait,
        s.noise.wait,
        s.dmc.wait,
        frameEvent - s.frameCycle,
      );
      sum += level * k;
      left -= k;
      if (this.advance(k)) level = this.level(mute);
    }
    return sum;
  }

  // Moves every timer `k` cycles (no timer passes 0); clocks those that reach it.
  private advance(k: number): boolean {
    const s = this.state;
    let changed = false;
    if ((s.pulse1.wait -= k) === 0) changed = (clockPulse(s.pulse1), true);
    if ((s.pulse2.wait -= k) === 0) changed = (clockPulse(s.pulse2), true);
    if ((s.triangle.wait -= k) === 0) changed = (clockTriangle(s.triangle), true);
    if ((s.noise.wait -= k) === 0) changed = (clockNoise(s.noise, this.noisePeriods), true);
    if ((s.dmc.wait -= k) === 0) changed = (clockDmc(s.dmc, this.dmcRates, this.memory), true);
    s.frameCycle += k;
    const steps = FRAME_STEPS[s.frameMode];
    if (s.frameStep < 4 && s.frameCycle === steps[s.frameStep]) {
      this.quarterFrame();
      if (HALF_STEPS.includes(s.frameStep)) this.halfFrame();
      s.frameStep++;
      changed = true;
    }
    if (s.frameCycle === FRAME_LENGTH[s.frameMode]) s.frameCycle = s.frameStep = 0;
    return changed;
  }

  private quarterFrame(): void {
    const s = this.state;
    clockEnvelope(s.pulse1.env, s.pulse1.volume);
    clockEnvelope(s.pulse2.env, s.pulse2.volume);
    clockEnvelope(s.noise.env, s.noise.volume);
    quarterFrameTriangle(s.triangle);
  }

  private halfFrame(): void {
    const s = this.state;
    halfFramePulse(s.pulse1);
    halfFramePulse(s.pulse2);
    if (s.triangle.length && !s.triangle.control) s.triangle.length--;
    if (s.noise.length && !s.noise.env.loop) s.noise.length--;
  }
}

export { ApuTarget, ApuState, Apu2A03 };
