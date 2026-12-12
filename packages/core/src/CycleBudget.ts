// Per-frame work budget for emulating slowdown without a CPU emulator.
//
// - Each logic iteration admits one estimated workload (in abstract cycles).
// - Every video frame grants `frameCycles` (fractional values carry over).
// - If the workload does not fit, the frame is a lag frame: the unfinished
//   work carries over, minus `reserveCycles` that the frame spends elsewhere
//   (e.g. interrupt work that still runs on a lag frame).
// - Call `shouldLag` once per video frame; it returns true while the pending
//   workload is still unfinished. The caller must not run the iteration's
//   visible effects until it returns false.
// - `snapshot` gives the budget's state as plain data and `restore` puts it back, so a
//   game can keep the budget in its own state (hashed, replayed, rolled back).
type CycleBudgetSnapshot = { remaining: number | null; fractionalPhase: number; lags: number };

class CycleBudget {
  private remaining: number | null = null;
  private fractionalPhase = 0;
  private lags = 0;
  constructor(
    readonly frameCycles: number,
    readonly reserveCycles = 0,
  ) {
    if (
      !Number.isFinite(frameCycles) ||
      frameCycles < 1 ||
      !Number.isSafeInteger(reserveCycles) ||
      reserveCycles < 0 ||
      reserveCycles >= Math.floor(frameCycles)
    )
      throw new RangeError('invalid cycle budget');
  }
  get lagCount() {
    return this.lags;
  }
  get pendingCycles() {
    return this.remaining;
  }
  reset() {
    this.remaining = null;
    this.fractionalPhase = 0;
    this.lags = 0;
  }
  snapshot(): CycleBudgetSnapshot {
    return { remaining: this.remaining, fractionalPhase: this.fractionalPhase, lags: this.lags };
  }
  // Throws a RangeError for state no budget could be in.
  restore(s: CycleBudgetSnapshot): void {
    const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
    if (
      (s.remaining !== null && !count(s.remaining)) ||
      typeof s.fractionalPhase !== 'number' ||
      !(s.fractionalPhase >= 0 && s.fractionalPhase < 1) ||
      !count(s.lags)
    )
      throw new RangeError('invalid cycle budget snapshot');
    this.remaining = s.remaining;
    this.fractionalPhase = s.fractionalPhase;
    this.lags = s.lags;
  }
  // `estimatedCycles` is read only when no workload is pending.
  shouldLag(estimatedCycles: number): boolean {
    if (this.remaining === null) {
      if (!Number.isSafeInteger(estimatedCycles) || estimatedCycles < 0)
        throw new RangeError('invalid workload');
      this.remaining = estimatedCycles;
    }
    const total = this.frameCycles + this.fractionalPhase;
    const budget = Math.floor(total);
    this.fractionalPhase = total - budget;
    if (this.remaining <= budget) {
      this.remaining = null;
      return false;
    }
    this.remaining -= budget - this.reserveCycles;
    this.lags++;
    return true;
  }
}

// Linear workload estimate: base + sum(count * weight). Booleans count as 0 or 1.
// Weights are game data; this only does the arithmetic.
type WorkloadWeights<K extends string> = { readonly base: number } & Readonly<Record<K, number>>;
function estimateWorkload<K extends string>(
  weights: WorkloadWeights<K>,
  counts: Readonly<Record<K, number | boolean>>,
): number {
  let total = weights.base;
  for (const key of Object.keys(counts) as K[]) {
    const n: number | boolean = counts[key];
    total += (typeof n === 'boolean' ? (n ? 1 : 0) : n) * (weights[key] as number);
  }
  return total;
}

export { CycleBudget, CycleBudgetSnapshot, WorkloadWeights, estimateWorkload };
