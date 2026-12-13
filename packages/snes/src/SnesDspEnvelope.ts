// The SNES DSP's volume envelope: an 11-bit level (0..0x7ff) moved by ADSR or GAIN.
//
// Changes happen at one of 32 rates: rate r steps once every RATE_PERIOD[r] samples
// (rate 0 never). The hardware staggers the rates with a shared counter and offsets;
// SnesEnvelope uses the plain period (a step when the sample count is a multiple of it),
// so steps can land a few samples earlier or later than on hardware.
//
// ADSR (ADSR1 bit 7 set): attack adds 32 at rate 2a + 1 (1024 at once for a = 15) until
// the level passes 0x7ff (clamped there); decay subtracts ((level - 1) >> 8) + 1 at rate 2d + 16 until the level's top three
// bits reach the sustain level; sustain does the same at the sustain rate. Release (key
// off) subtracts 8 every sample. GAIN (ADSR1 bit 7 clear): bit 7 clear sets the level to
// (gain & 0x7f) << 4; otherwise bits 5-6 pick linear down (32), exponential down, linear
// up (32) or bent up (32 below 0x600, then 8), at rate gain & 31.

// Samples between steps for each of the 32 rates (0: never).
// prettier-ignore
const RATE_PERIOD = Int16Array.of(
  0, 2048, 1536, 1280, 1024, 768, 640, 512, 384, 320, 256, 192, 160, 128, 96, 80,
  64, 48, 40, 32, 24, 20, 16, 12, 10, 8, 6, 5, 4, 3, 2, 1,
);

type EnvelopeMode = 'attack' | 'decay' | 'sustain' | 'release';

// Whether rate `rate` steps on sample number `tick`.
function rateFires(rate: number, tick: number): boolean {
  const p = RATE_PERIOD[rate & 31]!;
  return p !== 0 && tick % p === 0;
}

// Exponential decrease, the hardware's step.
const expDown = (level: number) => level - (((level - 1) >> 8) + 1);

// The ADSR register bytes from their fields: attack 0..15, decay 0..7, sustain level 0..7,
// sustain rate 0..31.
function adsrBytes(o: {
  attack: number;
  decay: number;
  sustainLevel: number;
  sustainRate: number;
}): [number, number] {
  return [
    0x80 | ((o.decay & 7) << 4) | (o.attack & 15),
    ((o.sustainLevel & 7) << 5) | (o.sustainRate & 31),
  ];
}

// One envelope: the level, the ADSR phase and the next step.
class SnesEnvelope {
  level = 0;
  mode: EnvelopeMode = 'release';

  keyOn(): void {
    this.level = 0;
    this.mode = 'attack';
  }
  keyOff(): void {
    this.mode = 'release';
  }

  // Advances one sample under the voice's ADSR1, ADSR2 and GAIN bytes.
  step(adsr1: number, adsr2: number, gain: number, tick: number): void {
    if (this.mode === 'release') {
      this.level = Math.max(0, this.level - 8);
      return;
    }
    if (adsr1 & 0x80) this.adsr(adsr1, adsr2, tick);
    else this.gain(gain, tick);
  }

  private adsr(adsr1: number, adsr2: number, tick: number): void {
    let v = this.level;
    if (this.mode === 'attack') {
      const a = adsr1 & 15;
      if (!rateFires(a * 2 + 1, tick)) return;
      v += a === 15 ? 1024 : 32;
      if (v > 0x7ff) this.mode = 'decay';
    } else if (this.mode === 'decay') {
      if (!rateFires(((adsr1 >> 4) & 7) * 2 + 16, tick)) return;
      v = expDown(v);
      if (v >> 8 <= adsr2 >> 5) this.mode = 'sustain';
    } else {
      if (!rateFires(adsr2 & 31, tick)) return;
      v = expDown(v);
    }
    this.level = Math.max(0, Math.min(0x7ff, v));
  }

  private gain(g: number, tick: number): void {
    if (!(g & 0x80)) {
      this.level = (g & 0x7f) << 4;
      return;
    }
    if (!rateFires(g & 31, tick)) return;
    const kind = (g >> 5) & 3;
    let v = this.level;
    if (kind === 0) v -= 32;
    else if (kind === 1) v = expDown(v);
    else if (kind === 2) v += 32;
    else v += v < 0x600 ? 32 : 8;
    this.level = Math.max(0, Math.min(0x7ff, v));
  }
}

export { RATE_PERIOD, EnvelopeMode, rateFires, adsrBytes, SnesEnvelope };
