// A model of the SNES sound DSP: eight voices playing BRR samples from 64 KiB of audio RAM,
// each with pitch, four-tap interpolation, an ADSR or GAIN envelope and a stereo volume,
// mixed at 32 kHz into 16-bit stereo (clamped after each voice, as on hardware), with
// noise, pitch modulation and an echo (SnesEcho). Integer maths only: the same registers
// and RAM give the same samples on every machine, so the output can be hashed in tests.
//
// This is not the SPC700: nothing runs a sound program. A sequencer (or a test) writes the
// registers, here plain fields (`voices[i].regs`, `mainLeft`, `dir`, ...), between calls
// to `render`. The sample directory at `dir * 0x100` holds four bytes per sample number:
// start address and loop address, little-endian.
//
// Simplified from the hardware: key on starts at once (no 5-sample delay), envelope rates
// use plain periods (see SnesDspEnvelope) and the interpolation table is an approximation
// (SnesDspGauss). From public descriptions of the DSP, not checked against hardware.
import { SnesDspVoice, SnesVoiceState } from './SnesDspVoice.js';
import { SnesEcho, SnesEchoRegs, SnesEchoState } from './SnesDspEcho.js';
import { rateFires } from './SnesDspEnvelope.js';

const SNES_DSP_RATE = 32000;
const ARAM_BYTES = 0x10000;

type SnesDspSnapshot = {
  aram: number[];
  voices: SnesVoiceState[];
  mainLeft: number;
  mainRight: number;
  dir: number;
  mute: boolean;
  endx: number;
  tick: number;
  noiseRate: number;
  noiseOn: number;
  pitchMod: number;
  echoOn: number;
  noise: number;
  echo: SnesEchoRegs & SnesEchoState;
};

const clamp16 = (v: number) => (v < -32768 ? -32768 : v > 32767 ? 32767 : v);

// Samples in video frame `frame` at `fps` frames per `fpsScale` seconds: the counts add up
// exactly (532 or 533 at 60.0988 Hz), and frame n's count depends only on n.
function dspSamplesForFrame(frame: number, fps = 600988, fpsScale = 10000): number {
  const at = (n: number) => {
    const a = n * SNES_DSP_RATE * fpsScale;
    return (a - (a % fps)) / fps;
  };
  return at(frame + 1) - at(frame);
}

class SnesDsp {
  readonly aram = new Uint8Array(ARAM_BYTES);
  readonly voices: readonly SnesDspVoice[] = Array.from({ length: 8 }, () => new SnesDspVoice());
  // Main volume, -128..127 (127 is about full).
  mainLeft = 127;
  mainRight = 127;
  // Page of the sample directory.
  dir = 0;
  // FLG bit 6: silence the output (voices keep running).
  mute = false;
  // Voices left out of the mix (bit i = voice i), e.g. music voices a sound effect owns.
  // Not a hardware register: the voices keep running.
  muteVoices = 0;
  // ENDX: bit i set when voice i reached a block with the end flag.
  endx = 0;
  // FLG bits 0-4: the noise generator's rate (0..31, as the envelope rates).
  noiseRate = 0;
  // NON: voices playing noise instead of their sample (bit i = voice i).
  noiseOn = 0;
  // PMON: voices 1..7 whose pitch the previous voice's output modulates.
  pitchMod = 0;
  // EON: voices sent to the echo.
  echoOn = 0;
  // The echo: its registers are `echo.regs` (start, delay, feedback, volumes, FIR, write).
  readonly echo = new SnesEcho();
  // Samples rendered since the start (drives the envelope rates).
  private tick = 0;
  // The noise generator's 15-bit shift register.
  private noise = 0x4000;
  private readonly echoOut = new Int32Array(2);

  // Copies bytes into audio RAM (wrapping at 64 KiB).
  writeAram(address: number, bytes: ArrayLike<number>): void {
    for (let i = 0; i < bytes.length; i++) this.aram[(address + i) & 0xffff] = bytes[i]! & 0xff;
  }

  // Sets sample directory entry `n`: where the sample starts and where it loops to.
  setSample(n: number, start: number, loop = start): void {
    const at = this.dir * 0x100 + (n & 0xff) * 4;
    this.writeAram(at, [start & 0xff, (start >> 8) & 0xff, loop & 0xff, (loop >> 8) & 0xff]);
  }

  // Start and loop address of sample `n`.
  sampleAddress(n: number): { start: number; loop: number } {
    const at = this.dir * 0x100 + (n & 0xff) * 4,
      a = this.aram;
    return {
      start: a[at & 0xffff]! | (a[(at + 1) & 0xffff]! << 8),
      loop: a[(at + 2) & 0xffff]! | (a[(at + 3) & 0xffff]! << 8),
    };
  }

  // Loop address of sample `n` (sampleAddress without the object, for the sample loop).
  private loopAddress(n: number): number {
    const at = this.dir * 0x100 + (n & 0xff) * 4 + 2;
    return this.aram[at & 0xffff]! | (this.aram[(at + 1) & 0xffff]! << 8);
  }

  // KON: starts the voices in `mask` from their sample's start.
  keyOn(mask: number): void {
    for (let i = 0; i < 8; i++)
      if (mask & (1 << i)) {
        const v = this.voices[i]!;
        this.endx &= ~(1 << i);
        if (v.keyOn(this.aram, this.sampleAddress(v.regs.sample).start)) this.endx |= 1 << i;
      }
  }

  // KOFF: moves the voices in `mask` to their release.
  keyOff(mask: number): void {
    for (let i = 0; i < 8; i++) if (mask & (1 << i)) this.voices[i]!.keyOff();
  }

  // ENVX and OUTX of a voice: the envelope's top seven bits and the output's top byte.
  envx(i: number): number {
    return this.voices[i]!.envelope.level >> 4;
  }
  outx(i: number): number {
    return this.voices[i]!.out >> 8;
  }

  // Renders `count` stereo samples into left / right from `offset`.
  render(left: Int16Array, right: Int16Array, count: number, offset = 0): void {
    for (let k = 0; k < count; k++) {
      if (rateFires(this.noiseRate, this.tick)) {
        const n = this.noise;
        this.noise = (((n << 13) ^ (n << 14)) & 0x4000) | (n >> 1);
      }
      let l = 0,
        r = 0,
        el = 0,
        er = 0;
      for (let i = 0; i < 8; i++) {
        const v = this.voices[i]!;
        if (!v.on) {
          v.out = 0;
          continue;
        }
        const o = this.voiceSample(v, i);
        if (this.muteVoices & (1 << i)) continue;
        const vl = (o * v.regs.volLeft) >> 7,
          vr = (o * v.regs.volRight) >> 7;
        l = clamp16(l + vl);
        r = clamp16(r + vr);
        if (this.echoOn & (1 << i)) {
          el = clamp16(el + vl);
          er = clamp16(er + vr);
        }
      }
      this.echo.step(this.aram, el, er, this.echoOut);
      l = clamp16(clamp16((l * this.mainLeft) >> 7) + this.echoOut[0]!);
      r = clamp16(clamp16((r * this.mainRight) >> 7) + this.echoOut[1]!);
      left[offset + k] = this.mute ? 0 : l;
      right[offset + k] = this.mute ? 0 : r;
      this.tick++;
    }
  }

  // One output sample of voice i, then its envelope and position move on.
  private voiceSample(v: SnesDspVoice, i: number): number {
    const regs = v.regs;
    const src = this.noiseOn & (1 << i) ? (this.noise << 17) >> 16 : v.interpolated();
    const o = (src * v.envelope.level) >> 11;
    v.out = o;
    v.envelope.step(regs.adsr1, regs.adsr2, regs.gain, this.tick);
    if (v.envelope.mode === 'release' && v.envelope.level === 0) v.on = false;
    let pitch = regs.pitch & 0x3fff;
    // Pitch modulation by the previous voice's output (this sample's): up to twice the
    // pitch (0..0x7ffe), not clamped to 14 bits.
    if (i > 0 && this.pitchMod & (1 << i)) pitch += ((this.voices[i - 1]!.out >> 5) * pitch) >> 10;
    const ended = v.advance(this.aram, pitch, this.loopAddress(regs.sample));
    if (ended) this.endx |= 1 << i;
    return o;
  }

  snapshot(): SnesDspSnapshot {
    return {
      aram: Array.from(this.aram),
      voices: this.voices.map((v) => v.snapshot()),
      mainLeft: this.mainLeft,
      mainRight: this.mainRight,
      dir: this.dir,
      mute: this.mute,
      endx: this.endx,
      tick: this.tick,
      noiseRate: this.noiseRate,
      noiseOn: this.noiseOn,
      pitchMod: this.pitchMod,
      echoOn: this.echoOn,
      noise: this.noise,
      echo: this.echo.snapshot(),
    };
  }

  restore(s: SnesDspSnapshot): void {
    if (s.aram.length !== ARAM_BYTES || s.voices.length !== 8)
      throw new RangeError('invalid SNES DSP snapshot');
    this.aram.set(s.aram);
    s.voices.forEach((v, i) => this.voices[i]!.restore(v));
    this.mainLeft = s.mainLeft;
    this.mainRight = s.mainRight;
    this.dir = s.dir;
    this.mute = s.mute;
    this.endx = s.endx;
    this.tick = s.tick;
    this.noiseRate = s.noiseRate;
    this.noiseOn = s.noiseOn;
    this.pitchMod = s.pitchMod;
    this.echoOn = s.echoOn;
    this.noise = s.noise;
    this.echo.restore(s.echo);
  }
}

export { SNES_DSP_RATE, ARAM_BYTES, SnesDspSnapshot, dspSamplesForFrame, SnesDsp };
