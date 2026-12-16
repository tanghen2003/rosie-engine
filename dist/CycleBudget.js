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
    snapshot() {
        return { remaining: this.remaining, fractionalPhase: this.fractionalPhase, lags: this.lags };
    }
    // Throws a RangeError for state no budget could be in.
    restore(s) {
        const count = (n) => Number.isSafeInteger(n) && n >= 0;
        if ((s.remaining !== null && !count(s.remaining)) ||
            typeof s.fractionalPhase !== 'number' ||
            !(s.fractionalPhase >= 0 && s.fractionalPhase < 1) ||
            !count(s.lags))
            throw new RangeError('invalid cycle budget snapshot');
        this.remaining = s.remaining;
        this.fractionalPhase = s.fractionalPhase;
        this.lags = s.lags;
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
