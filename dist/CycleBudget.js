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
class CycleBudget {
    constructor(frameCycles, reserveCycles = 0) {
        this.frameCycles = frameCycles;
        this.reserveCycles = reserveCycles;
        this.remaining = null;
        this.fractionalPhase = 0;
        this.lags = 0;
        if (!Number.isFinite(frameCycles) ||
            frameCycles < 1 ||
            !Number.isSafeInteger(reserveCycles) ||
            reserveCycles < 0 ||
            reserveCycles >= Math.floor(frameCycles))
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
    // `estimatedCycles` is read only when no workload is pending.
    shouldLag(estimatedCycles) {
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
function estimateWorkload(weights, counts) {
    let total = weights.base;
    for (const key of Object.keys(counts)) {
        const n = counts[key];
        total += (typeof n === 'boolean' ? (n ? 1 : 0) : n) * weights[key];
    }
    return total;
}
export { CycleBudget, estimateWorkload };
