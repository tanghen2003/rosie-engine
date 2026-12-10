// Logic-frame scheduler with an optional periodic extra wait.
//
// Each call to runFrame() produces exactly one video frame. A game may ask for
// an additional wait frame after every Nth logic frame that it marks as
// "counted" (for example, a slowdown mode). The extra wait is published as its
// own frame on the next call and does not run game logic.
type ScheduledFrameKind = 'logic' | 'extra' | 'wait' | 'lag';

type FrameSchedulerHooks = {
  // Runs one logic step. Returns true when this step counts toward the period.
  logic: () => boolean;
  // Waits for the next frame boundary after logic has run.
  wait: () => void;
  // Publishes the frame. busy=true means the frame was dropped (lag).
  publish: (busy: boolean) => void;
};

class FrameScheduler {
  private counted = 0;
  private pendingWait = false;

  // period: counted logic frames before an extra wait is inserted. 0 disables it.
  constructor(private readonly period = 0) {
    if (!Number.isInteger(period) || period < 0) throw new RangeError('period');
  }

  reset(): void {
    this.counted = 0;
    this.pendingWait = false;
  }

  get phase(): number {
    return this.counted;
  }

  get waiting(): boolean {
    return this.pendingWait;
  }

  runFrame(hooks: FrameSchedulerHooks, lag = false): ScheduledFrameKind {
    // Lag is injected by the caller; it is never inferred from wall-clock speed.
    if (lag) {
      hooks.publish(true);
      return 'lag';
    }
    if (this.pendingWait) {
      this.pendingWait = false;
      hooks.wait();
      hooks.publish(false);
      return 'wait';
    }
    const counts = hooks.logic();
    if (counts && this.period > 0 && ++this.counted === this.period) {
      this.counted = 0;
      this.pendingWait = true;
      // The extra frame is published before the ordinary wait.
      hooks.publish(false);
      return 'extra';
    }
    hooks.wait();
    hooks.publish(false);
    return 'logic';
  }
}

export { FrameScheduler, FrameSchedulerHooks, ScheduledFrameKind };
