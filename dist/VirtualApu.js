// Virtual NES sound unit: which music plays and which sound effect owns which channels,
// measured in video frames so it is deterministic and part of the game state.
//
// This is a command model for recorded audio (music stems plus effect samples), not a
// waveform emulator. An AudioSink adapter (Web Audio or a test fake) turns state changes
// into playback; see `AudioSync`.
//
// - One music track at a time, with a frame position that survives pause/resume.
// - One sound effect voice: a lower-priority request is refused, equal or higher
//   replaces it (SoundArbiter). While active it mutes the music channels in its mask.
import { AudioSync } from '@rosie-engine/core';
import { SoundArbiter } from '@rosie-engine/core/retro';
const NES_AUDIO_CHANNELS = ['pulse1', 'pulse2', 'triangle', 'noise', 'dmc'];
// Channel names ⇄ the bit mask used by SfxRequest.mask and mutedChannels
// (bit i = NES_AUDIO_CHANNELS[i]).
function channelMask(channels) {
    let mask = 0;
    for (const c of channels) {
        const i = NES_AUDIO_CHANNELS.indexOf(c);
        if (i < 0)
            throw new RangeError(`audio channel ${String(c)}`);
        mask |= 1 << i;
    }
    return mask;
}
function channelNames(mask) {
    return NES_AUDIO_CHANNELS.filter((_, i) => (mask & (1 << i)) !== 0);
}
class VirtualApu {
    constructor() {
        this.frameCount = 0;
        this.musicState = null;
        this.arbiter = new SoundArbiter();
    }
    get frame() {
        return this.frameCount;
    }
    get music() {
        return this.musicState;
    }
    get sfx() {
        return this.arbiter.active;
    }
    // Music channels muted this frame (bit i = NES_AUDIO_CHANNELS[i]).
    get mutedChannels() {
        return this.arbiter.ownedChannels(this.frameCount);
    }
    // Advance one video frame: music position moves, finished effects end.
    tick() {
        this.frameCount++;
        if (this.musicState?.playing)
            this.musicState.position++;
        this.arbiter.refresh(this.frameCount);
    }
    playMusic(track, position = 0) {
        if (!Number.isInteger(position) || position < 0)
            throw new RangeError('music position');
        this.musicState = { track, position, playing: true };
    }
    stopMusic() {
        this.musicState = null;
    }
    pauseMusic() {
        if (this.musicState)
            this.musicState.playing = false;
    }
    resumeMusic() {
        if (this.musicState)
            this.musicState.playing = true;
    }
    // Returns false when refused by priority.
    playSfx(request) {
        if (!Number.isInteger(request.frames) || request.frames < 1)
            throw new RangeError('sfx frames');
        return this.arbiter.request({ id: request.id, priority: request.priority, mask: request.mask, duration: request.frames }, this.frameCount).accepted;
    }
    stopSfx(only) {
        this.arbiter.stop(only);
    }
    snapshot() {
        const sfx = this.arbiter.active;
        return {
            frame: this.frameCount,
            music: this.musicState ? { ...this.musicState } : null,
            sfx: sfx ? { ...sfx } : null,
        };
    }
    restore(s) {
        this.frameCount = s.frame;
        this.musicState = s.music ? { ...s.music } : null;
        this.arbiter.restore(s.sfx);
    }
}
// Playback side: AudioSink and AudioSync (from @rosie-engine/core, re-exported here).
export { channelMask, channelNames, NES_AUDIO_CHANNELS, VirtualApu, AudioSync, };
