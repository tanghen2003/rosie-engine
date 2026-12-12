// Turns wall-clock time into a whole number of fixed-length steps.
// Elapsed time is capped at 100 ms per call, so a stalled or hidden page does not catch up
// with a burst of frames. The first call only sets the reference time. With
// debitBeforeStep, the step's time is subtracted before `step` runs (matters only when
// `step` reads the accumulator indirectly, e.g. for interpolation).
class FixedFrameClock {
    constructor(stepMs, debitBeforeStep = false) {
        this.stepMs = stepMs;
        this.debitBeforeStep = debitBeforeStep;
        this.last = 0;
        this.accumulator = 0;
    }
    advance(now, step) {
        this.accumulator += Math.min(100, now - (this.last || now));
        this.last = now;
        while (this.accumulator >= this.stepMs) {
            if (this.debitBeforeStep)
                this.accumulator -= this.stepMs;
            step();
            if (!this.debitBeforeStep)
                this.accumulator -= this.stepMs;
        }
    }
}
export { FixedFrameClock };
