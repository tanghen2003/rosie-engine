// The SNES DSP's echo: a delay line in audio RAM, an 8-tap FIR filter and feedback.
//
// The buffer starts at page `start` (start * 0x100) and is delay * 2048 bytes long (16 ms
// per step at 32 kHz; delay 0 is 4 bytes), so samples and echo share the 64 KiB. Each
// sample: read the stereo pair at the buffer position, run the last eight pairs through
// the FIR (each tap (sample * coef) >> 6; the first seven summed with 16-bit wrap, the
// eighth added with clamping, low bit cleared, as on hardware), give that to the main mix
// (scaled by the echo volume) and write the echo input (voices with echo on) plus the
// feedback (fir * feedback >> 7) back, when writes are on. From public descriptions of
// the DSP, not checked against hardware; changes of `delay` apply at once.

const clamp16 = (v: number) => (v < -32768 ? -32768 : v > 32767 ? 32767 : v);
// The 16-bit sample at byte `a` of audio RAM, halved (the echo keeps 15 bits).
const readEcho = (aram: Uint8Array, a: number) =>
  (((aram[a & 0xffff]! | (aram[(a + 1) & 0xffff]! << 8)) << 16) >> 16) >> 1;
// The sum of FIR taps 0..7 over the ring `hist` (pairs; `ch` 0 left, 1 right) at `at`.
function firSum(hist: Int32Array, fir: readonly number[], at: number, ch: number): number {
  let s = 0;
  for (let i = 0; i < 7; i++) s += (hist[((at + 1 + i) & 7) * 2 + ch]! * fir[i]!) >> 6;
  s = (s << 16) >> 16;
  return clamp16(s + ((hist[at * 2 + ch]! * fir[7]!) >> 6)) & ~1;
}

// The echo registers.
type SnesEchoRegs = {
  start: number; // ESA: page 0..255
  delay: number; // EDL: 0..15
  feedback: number; // EFB: -128..127
  volLeft: number; // EVOL: -128..127
  volRight: number;
  fir: number[]; // eight coefficients, -128..127
  write: boolean; // FLG bit 5 clear: the buffer is written
};

const newEchoRegs = (): SnesEchoRegs => ({
  start: 0,
  delay: 0,
  feedback: 0,
  volLeft: 0,
  volRight: 0,
  fir: [127, 0, 0, 0, 0, 0, 0, 0],
  write: false,
});

type SnesEchoState = { pos: number; hist: number[]; at: number };

class SnesEcho {
  readonly regs: SnesEchoRegs = newEchoRegs();
  // Byte offset in the buffer.
  private pos = 0;
  // The last eight pairs read (left at 2k, right at 2k + 1), a ring at `at`.
  private readonly hist = new Int32Array(16);
  private at = 0;
  // FIR output of the last sample (left, right), before the echo volume.
  firLeft = 0;
  firRight = 0;

  // One sample: reads, filters, writes. inLeft / inRight is the echo input. Returns the
  // echo's share of the main mix in out[0], out[1].
  step(aram: Uint8Array, inLeft: number, inRight: number, out: Int32Array): void {
    const r = this.regs;
    const addr = (r.start * 0x100 + this.pos) & 0xffff;
    this.at = (this.at + 1) & 7;
    this.hist[this.at * 2] = readEcho(aram, addr);
    this.hist[this.at * 2 + 1] = readEcho(aram, addr + 2);
    const fl = firSum(this.hist, r.fir, this.at, 0),
      fr = firSum(this.hist, r.fir, this.at, 1);
    this.firLeft = fl;
    this.firRight = fr;
    out[0] = (fl * r.volLeft) >> 7;
    out[1] = (fr * r.volRight) >> 7;
    if (r.write) {
      const wl = clamp16(inLeft + ((fl * r.feedback) >> 7)) & ~1,
        wr = clamp16(inRight + ((fr * r.feedback) >> 7)) & ~1;
      aram[addr] = wl & 0xff;
      aram[(addr + 1) & 0xffff] = (wl >> 8) & 0xff;
      aram[(addr + 2) & 0xffff] = wr & 0xff;
      aram[(addr + 3) & 0xffff] = (wr >> 8) & 0xff;
    }
    const length = r.delay ? (r.delay & 15) * 2048 : 4;
    this.pos += 4;
    if (this.pos >= length) this.pos = 0;
  }

  snapshot(): SnesEchoRegs & SnesEchoState {
    return {
      ...this.regs,
      fir: [...this.regs.fir],
      pos: this.pos,
      hist: Array.from(this.hist),
      at: this.at,
    };
  }

  restore(s: SnesEchoRegs & SnesEchoState): void {
    const r = this.regs;
    r.start = s.start;
    r.delay = s.delay;
    r.feedback = s.feedback;
    r.volLeft = s.volLeft;
    r.volRight = s.volRight;
    r.fir = [...s.fir];
    r.write = s.write;
    this.pos = s.pos;
    this.hist.set(s.hist);
    this.at = s.at;
  }
}

export { SnesEchoRegs, SnesEchoState, SnesEcho };
