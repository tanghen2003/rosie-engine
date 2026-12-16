// Looping music position helpers for multi-stem playback.
// Validates loop points against the shortest stem. Invalid or missing points
// fall back to looping the whole stem.
function resolveLoop(loop, duration) {
    const valid = !!loop && loop.start >= 0 && loop.end > loop.start && loop.end <= duration;
    return valid ? { start: loop.start, end: loop.end } : { start: 0, end: duration };
}
// Where to resume playback after `position` seconds of play, folding anything
// past the loop end back into the loop.
function loopResumeOffset(position, loop) {
    if (position < loop.end)
        return position;
    return loop.start + ((position - loop.start) % (loop.end - loop.start));
}
// Tracks elapsed play time across pause/resume on an external clock.
class PlaybackPosition {
    constructor() {
        this.position = 0;
        this.startedAt = null;
    }
    get playing() {
        return this.startedAt !== null;
    }
    start(now, offset = this.position) {
        this.position = offset;
        this.startedAt = now;
    }
    // Stops the clock and returns the accumulated position.
    pause(now) {
        if (this.startedAt !== null)
            this.position += Math.max(0, now - this.startedAt);
        this.startedAt = null;
        return this.position;
    }
    reset() {
        this.position = 0;
        this.startedAt = null;
    }
    current(now) {
        return this.startedAt === null
            ? this.position
            : this.position + Math.max(0, now - this.startedAt);
    }
}
export { resolveLoop, loopResumeOffset, PlaybackPosition };
