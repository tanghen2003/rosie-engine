// The sound unit's reverb, a design of ROSIE's own (not the hardware's program): four comb
// filters in parallel and two all-pass filters after them, on integer samples. Its delay
// lines share one work area whose size comes out of sound memory; a larger area gives
// longer delays, a fuller room. Integer only, so every engine hears the same tail. The
// delay lines saturate at 24 bits, so feedback up to 127 (a comb gain of up to 128) never
// overflows 32-bit arithmetic.
import { SpuReverbSettings } from './VirtualSpu.js';

// Delay lengths as parts of the work area (in samples): combs, then all-passes.
const COMBS = [1116, 1188, 1277, 1356],
  PASSES = [556, 441],
  TOTAL = [...COMBS, ...PASSES].reduce((s, n) => s + n, 0),
  LIMIT = (1 << 23) - 1;

const sat = (v: number) => (v > LIMIT ? LIMIT : v < -LIMIT ? -LIMIT : v);

class SpuReverb {
  private readonly lines: Int32Array[];
  private readonly pos: number[];
  // The lines and positions as they were at the last mark, for rewind.
  private saved: { lines: Int32Array[]; pos: number[] } | null = null;

  constructor(readonly settings: Readonly<SpuReverbSettings>) {
    const samples = settings.bytes >> 1;
    this.lines = [...COMBS, ...PASSES].map(
      (n) => new Int32Array(Math.max(1, Math.trunc((n * samples) / TOTAL))),
    );
    this.pos = this.lines.map(() => 0);
  }

  // The reverb of one input sample.
  step(x: number): number {
    const fb = this.settings.feedback;
    let sum = 0;
    for (let i = 0; i < COMBS.length; i++) {
      const line = this.lines[i]!,
        p = this.pos[i]!,
        y = line[p]!;
      line[p] = sat(x + ((y * fb) >> 7));
      this.pos[i] = p + 1 === line.length ? 0 : p + 1;
      sum += y;
    }
    let out = sum >> 2;
    for (let i = COMBS.length; i < this.lines.length; i++) {
      const line = this.lines[i]!,
        p = this.pos[i]!,
        y = line[p]!;
      line[p] = sat(out + (y >> 1));
      this.pos[i] = p + 1 === line.length ? 0 : p + 1;
      out = y - (out >> 1);
    }
    return out;
  }

  clear(): void {
    for (const l of this.lines) l.fill(0);
    this.pos.fill(0);
  }

  // Remembers the current state, so a frame can be mixed again from it.
  mark(): void {
    const s = (this.saved ??= { lines: this.lines.map((l) => new Int32Array(l.length)), pos: [] });
    this.lines.forEach((l, i) => s.lines[i]!.set(l));
    s.pos = [...this.pos];
  }

  // Goes back to the last mark (or empty, with none).
  rewind(): void {
    const s = this.saved;
    if (!s) return this.clear();
    this.lines.forEach((l, i) => l.set(s.lines[i]!));
    s.pos.forEach((p, i) => (this.pos[i] = p));
  }
}

export { SpuReverb };
