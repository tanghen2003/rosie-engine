// Looping music position helpers for multi-stem playback.

type LoopPoints = { start: number; end: number };

// Validates loop points against the shortest stem. Invalid or missing points
// fall back to looping the whole stem.
function resolveLoop(loop: LoopPoints | undefined, duration: number): LoopPoints {
  const valid = !!loop && loop.start >= 0 && loop.end > loop.start && loop.end <= duration;
  return valid ? { start: loop!.start, end: loop!.end } : { start: 0, end: duration };
}

// Where to resume playback after `position` seconds of play, folding anything
// past the loop end back into the loop.
function loopResumeOffset(position: number, loop: LoopPoints): number {
  if (position < loop.end) return position;
  return loop.start + ((position - loop.start) % (loop.end - loop.start));
}

// Tracks elapsed play time across pause/resume on an external clock.
class PlaybackPosition {
  private position = 0;
  private startedAt: number | null = null;

  get playing(): boolean {
    return this.startedAt !== null;
  }

  start(now: number, offset = this.position): void {
    this.position = offset;
    this.startedAt = now;
  }

  // Stops the clock and returns the accumulated position.
  pause(now: number): number {
    if (this.startedAt !== null) this.position += Math.max(0, now - this.startedAt);
    this.startedAt = null;
    return this.position;
  }

  reset(): void {
    this.position = 0;
    this.startedAt = null;
  }

  current(now: number): number {
    return this.startedAt === null
      ? this.position
      : this.position + Math.max(0, now - this.startedAt);
  }
}

export { LoopPoints, resolveLoop, loopResumeOffset, PlaybackPosition };
