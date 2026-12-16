class SoundArbiter {
    constructor() {
        this.current = null;
    }
    get active() {
        return this.current;
    }
    // Ends the voice if its time is up. Returns the voice that ended, if any.
    refresh(now) {
        if (this.current && now >= this.current.end)
            return this.stop();
        return null;
    }
    request(request, now) {
        this.refresh(now);
        if (this.current && request.priority < this.current.priority)
            return { accepted: false };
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
    stop(only) {
        if (!this.current || (only !== undefined && this.current.id !== only))
            return null;
        const stopped = this.current;
        this.current = null;
        return stopped;
    }
    // Replaces the active voice, for restoring a saved state.
    restore(voice) {
        this.current = voice ? { ...voice } : null;
    }
    // Music channels currently owned by the voice.
    ownedChannels(now) {
        return this.current && this.current.end > now ? this.current.mask : 0;
    }
}
function channelGainSchedule(mask, end, now, channels, openGain) {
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
function ownershipSeconds(fps, durationSeconds, frames) {
    return (frames ?? Math.round(durationSeconds * fps)) / fps;
}
export { SoundArbiter, channelGainSchedule, ownershipSeconds, };
