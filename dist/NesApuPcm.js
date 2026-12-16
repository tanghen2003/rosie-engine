// The high-pass's pole, 0.995 in Q15.
const DC_POLE = 32604;
class NesApuPcm {
    constructor(synth, options = {}) {
        this.synth = synth;
        this.track = null;
        this.musicAt = 0;
        this.sfx = null;
        this.sfxAt = 0;
        this.sfxEnd = 0;
        this.muted = 0;
        // The frame's music samples last rendered, and what they were rendered for.
        this.musicFrame = null;
        this.musicKey = '';
        this.sfxFrame = null;
        this.sfxKey = '';
        this.lastIn = 0;
        this.lastOut = 0;
        this.sampleRate = synth.sampleRate;
        this.perFrame = synth.samplesPerFrame;
        this.dcBlock = options.dcBlock ?? true;
    }
    // Plays `track` from video frame `frame` (null: no music).
    seekMusic(track, frame) {
        if (track !== null && (!Number.isInteger(frame) || frame < 0))
            throw new RangeError('music frame');
        this.track = track;
        this.musicAt = track === null ? 0 : frame * this.perFrame;
        // Render again after a seek, even to the same frame, with the channels muted now.
        this.musicKey = '';
    }
    // Plays effect `id` with `framesLeft` frames to go (null: no effect).
    startSfx(id, framesLeft) {
        this.sfx = id;
        if (id === null)
            return;
        const frames = this.synth.sfxFrames(id);
        const left = Math.max(0, Math.min(frames, Math.round(framesLeft)));
        this.sfxAt = (frames - left) * this.perFrame;
        this.sfxEnd = frames * this.perFrame;
    }
    // Music channels to silence (bit i = NES_AUDIO_CHANNELS[i]).
    setMutedChannels(mask) {
        this.muted = mask & 31;
    }
    // The next `count` samples, the same in both channels.
    render(left, right, count) {
        if (left.length < count || right.length < count)
            throw new RangeError('render buffers');
        for (let i = 0; i < count; i++) {
            let v = 0;
            if (this.track !== null)
                v += this.musicSample();
            if (this.sfx !== null)
                v += this.sfxSample();
            const out = this.dcBlock ? this.highPass(v) : v;
            left[i] = right[i] = out > 32767 ? 32767 : out < -32768 ? -32768 : out;
        }
    }
    musicSample() {
        const n = this.perFrame, f = Math.floor(this.musicAt / n), key = `${this.track}@${f}`;
        if (key !== this.musicKey) {
            this.musicFrame = this.synth.renderMusic(this.track, f, 1, this.muted);
            this.musicKey = key;
        }
        return this.musicFrame[this.musicAt++ - f * n];
    }
    sfxSample() {
        if (this.sfxAt >= this.sfxEnd) {
            this.sfx = null;
            return 0;
        }
        const n = this.perFrame, f = Math.floor(this.sfxAt / n), key = `${this.sfx}@${f}`;
        if (key !== this.sfxKey) {
            this.sfxFrame = this.synth.renderSfx(this.sfx, f, 1);
            this.sfxKey = key;
        }
        return this.sfxFrame[this.sfxAt++ - f * n];
    }
    // y = x - x' + 0.995 y', in integers.
    highPass(x) {
        const y = x - this.lastIn + Math.floor((this.lastOut * DC_POLE) / 32768);
        this.lastIn = x;
        this.lastOut = y;
        return y;
    }
}
export { NesApuPcm };
