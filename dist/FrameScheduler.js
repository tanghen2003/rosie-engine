class FrameScheduler {
    // period: counted logic frames before an extra wait is inserted. 0 disables it.
    constructor(period = 0) {
        this.period = period;
        this.counted = 0;
        this.pendingWait = false;
        if (!Number.isInteger(period) || period < 0)
            throw new RangeError('period');
    }
    reset() {
        this.counted = 0;
        this.pendingWait = false;
    }
    get phase() {
        return this.counted;
    }
    get waiting() {
        return this.pendingWait;
    }
    runFrame(hooks, lag = false) {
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
export { FrameScheduler };
