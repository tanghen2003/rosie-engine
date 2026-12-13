// One voice of SnesDsp: its registers (volume, pitch, sample number, envelope bytes) and
// its playback state (BRR position, decoded samples, pitch counter, envelope).
//
// Pitch is 14 bits; 0x1000 plays the sample at 32 kHz, its recorded rate. Each output
// sample adds the pitch to a counter: the top bits step through the BRR samples and bits
// 4-11 pick the interpolation phase, four samples weighted by GAUSS, tap by tap as the
// hardware sums them.
//
// A block whose header has the end flag without the loop flag silences the voice as soon
// as it is decoded, as on hardware: that block itself is not heard.
import { BRR_BLOCK_BYTES, decodeBrrBlock } from './SnesBrr.js';
import { SnesEnvelope } from './SnesDspEnvelope.js';
import { GAUSS } from './SnesDspGauss.js';

// The registers of one voice.
type SnesVoiceRegs = {
  volLeft: number; // -128..127
  volRight: number;
  pitch: number; // 0..0x3fff
  sample: number; // SRCN: sample directory entry 0..255
  adsr1: number;
  adsr2: number;
  gain: number;
};

type SnesVoiceState = SnesVoiceRegs & {
  on: boolean;
  addr: number;
  header: number;
  buf: number[];
  hist: number[];
  pos: number;
  counter: number;
  level: number;
  mode: string;
  out: number;
};

const newVoiceRegs = (): SnesVoiceRegs => ({
  volLeft: 0,
  volRight: 0,
  pitch: 0,
  sample: 0,
  adsr1: 0,
  adsr2: 0,
  gain: 0,
});

class SnesDspVoice {
  readonly regs: SnesVoiceRegs = newVoiceRegs();
  readonly envelope = new SnesEnvelope();
  // Playing (from key on until the sample ends without a loop or the release reaches 0).
  on = false;
  // Address of the current BRR block and its header byte.
  private addr = 0;
  private header = 0;
  // buf[0..2]: the last three samples of the previous block; buf[3..18]: this block.
  private readonly buf = new Int16Array(19);
  private readonly hist = new Int32Array(2);
  private pos = 0;
  private counter = 0;
  // The last output sample (after the envelope), for OUTX and pitch modulation.
  out = 0;

  // Starts the sample at `start` from silence. Returns true when its first block already
  // ends it.
  keyOn(aram: Uint8Array, start: number): boolean {
    this.on = true;
    this.buf.fill(0);
    this.hist.fill(0);
    this.addr = start & 0xffff;
    this.header = decodeBrrBlock(aram, this.addr, this.hist, this.buf, 3);
    this.pos = 0;
    this.counter = 0;
    this.out = 0;
    this.envelope.keyOn();
    return this.endsHere();
  }

  // An end-without-loop header: release at level 0 now.
  private endsHere(): boolean {
    if ((this.header & 3) !== 1) return false;
    this.on = false;
    this.envelope.keyOff();
    this.envelope.level = 0;
    return true;
  }

  keyOff(): void {
    this.envelope.keyOff();
  }

  // The interpolated sample at the current position (16 bits, even). Each tap is scaled
  // on its own; the first three wrap at 16 bits, then the fourth is added with clamping.
  interpolated(): number {
    const b = this.buf,
      p = this.pos,
      g = ((this.counter >> 4) & 0xff) * 4;
    let s = ((GAUSS[g]! * b[p]!) >> 10) + ((GAUSS[g + 1]! * b[p + 1]!) >> 10);
    s =
      (((s + ((GAUSS[g + 2]! * b[p + 2]!) >> 10)) << 16) >> 16) +
      ((GAUSS[g + 3]! * b[p + 3]!) >> 10);
    return (s < -32768 ? -32768 : s > 32767 ? 32767 : s) & ~1;
  }

  // Moves on by `pitch`, decoding blocks as needed. `loopAddr` is the directory's loop
  // address for this sample. Returns true when the sample ended (end flag, no loop).
  advance(aram: Uint8Array, pitch: number, loopAddr: number): boolean {
    this.counter += pitch;
    while (this.counter >= 0x1000) {
      this.counter -= 0x1000;
      if (++this.pos < 16) continue;
      this.pos = 0;
      this.buf.copyWithin(0, 16, 19);
      // A block with the end flag here has the loop flag too (or it ended on decoding).
      this.addr = this.header & 1 ? loopAddr & 0xffff : (this.addr + BRR_BLOCK_BYTES) & 0xffff;
      this.header = decodeBrrBlock(aram, this.addr, this.hist, this.buf, 3);
      if (this.endsHere()) return true;
    }
    return false;
  }

  snapshot(): SnesVoiceState {
    return {
      ...this.regs,
      on: this.on,
      addr: this.addr,
      header: this.header,
      buf: Array.from(this.buf),
      hist: Array.from(this.hist),
      pos: this.pos,
      counter: this.counter,
      level: this.envelope.level,
      mode: this.envelope.mode,
      out: this.out,
    };
  }

  restore(s: SnesVoiceState): void {
    for (const k of Object.keys(this.regs) as (keyof SnesVoiceRegs)[]) this.regs[k] = s[k];
    this.on = s.on;
    this.addr = s.addr;
    this.header = s.header;
    this.buf.set(s.buf);
    this.hist.set(s.hist);
    this.pos = s.pos;
    this.counter = s.counter;
    this.envelope.level = s.level;
    this.envelope.mode = s.mode as SnesEnvelope['mode'];
    this.out = s.out;
  }
}

export { SnesVoiceRegs, SnesVoiceState, SnesDspVoice };
