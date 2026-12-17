// Single sound-effect voice with priority and music-channel takeover.
//
// Pure state; times are plain numbers (seconds on whatever clock the caller uses).
// - A request is refused while a voice is active and the request's priority is
//   lower than the active one. Equal or higher priority replaces it.
// - An active voice owns the music channels set in its mask until it ends.
// - A voice ends when the clock reaches its end time (checked on refresh/request)
//   or when it is stopped.
type SoundRequest<Id> = { id: Id; priority: number; mask: number; duration: number };
type ActiveSound<Id> = { id: Id; priority: number; mask: number; end: number };
type SoundDecision<Id> =
  | { accepted: false }
  | { accepted: true; replaced: ActiveSound<Id> | null; voice: ActiveSound<Id> };

class SoundArbiter<Id> {
  private current: ActiveSound<Id> | null = null;

  get active(): ActiveSound<Id> | null {
    return this.current;
  }

  // Ends the voice if its time is up. Returns the voice that ended, if any.
  refresh(now: number): ActiveSound<Id> | null {
    if (this.current && now >= this.current.end) return this.stop();
    return null;
  }

  request(request: SoundRequest<Id>, now: number): SoundDecision<Id> {
    this.refresh(now);
    if (this.current && request.priority < this.current.priority) return { accepted: false };
    const replaced = this.current;
    this.current = {
      id: request.id,
      priority: request.priority,
      mask: request.mask,
      end: now + request.duration,
    };
    return { accepted: true, replaced, voice: this.current };
  }

  // Stops the voice (optionally only if it is the given id). Returns what was stopped.
  stop(only?: Id): ActiveSound<Id> | null {
    if (!this.current || (only !== undefined && this.current.id !== only)) return null;
    const stopped = this.current;
    this.current = null;
    return stopped;
  }

  // Replaces the active voice, for restoring a saved state.
  restore(voice: ActiveSound<Id> | null): void {
    this.current = voice ? { ...voice } : null;
  }

  // Music channels currently owned by the voice.
  ownedChannels(now: number): number {
    return this.current && this.current.end > now ? this.current.mask : 0;
  }
}

// Gain changes for music channels while a voice owns some of them: owned channels
// drop to 0 now and return to `openGain` at `end`; others are set to `openGain` now.
type GainStep = { time: number; gain: number };

function channelGainSchedule(
  mask: number,
  end: number,
  now: number,
  channels: number,
  openGain: number,
): GainStep[][] {
  return Array.from({ length: channels }, (_, i) => {
    const owned = (mask & (1 << i)) !== 0 && end > now;
    return owned
      ? [
          { time: now, gain: 0 },
          { time: end, gain: openGain },
        ]
      : [{ time: now, gain: openGain }];
  });
}

// How long a sound owns its voice: an explicit frame count if given, otherwise
// its decoded length rounded to whole frames.
function ownershipSeconds(fps: number, durationSeconds: number, frames?: number): number {
  return (frames ?? Math.round(durationSeconds * fps)) / fps;
}

export {
  SoundRequest,
  ActiveSound,
  SoundDecision,
  SoundArbiter,
  GainStep,
  channelGainSchedule,
  ownershipSeconds,
};
