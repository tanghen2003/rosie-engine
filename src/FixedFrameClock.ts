// Turns wall-clock time into a whole number of fixed-length steps.
// Elapsed time is capped at 100 ms per call, so a stalled or hidden page does not catch up
// with a burst of frames. The first call only sets the reference time. With
// debitBeforeStep, the step's time is subtracted before `step` runs (matters only when
// `step` reads the accumulator indirectly, e.g. for interpolation).
class FixedFrameClock {
  private last = 0;
  private accumulator = 0;
  constructor(
    private readonly stepMs: number,
    private readonly debitBeforeStep = false,
  ) {}
  advance(now: number, step: () => void): void {
    this.accumulator += Math.min(100, now - (this.last || now));
    this.last = now;
    while (this.accumulator >= this.stepMs) {
      if (this.debitBeforeStep) this.accumulator -= this.stepMs;
      step();
      if (!this.debitBeforeStep) this.accumulator -= this.stepMs;
    }
  }
}

export { FixedFrameClock };
