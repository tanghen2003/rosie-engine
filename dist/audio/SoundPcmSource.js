import { SOUND_RATE } from './QuadSound.js';
import { SoundMixer } from './SoundMixer.js';
class SoundPcmSource {
    // `delay` is in frames: more than the frames in one of the sink's chunks.
    constructor(sound, delay = 3) {
        this.delay = delay;
        this.sampleRate = SOUND_RATE;
        this.waiting = [];
        // The game frame taken last, and the number of the frame mixed last.
        this.taken = null;
        this.clock = 0;
        // Filling up: nothing new is taken until `delay` frames wait.
        this.filling = true;
        this.shifts = new Map();
        this.samples = null;
        this.used = 0;
        this.muted = 0;
        if (!Number.isInteger(delay) || delay < 1 || delay > 60)
            throw new RangeError(`delay ${delay}`);
        this.heard = sound;
        this.mixer = new SoundMixer(sound);
    }
    // Takes this frame's state of the unit, or of another with the same waves and patches
    // (a replay's).
    hear(sound = this.heard) {
        const s = sound.state, last = this.waiting[this.waiting.length - 1] ?? this.taken;
        this.heard = sound;
        if (last && s.frame !== last.frame + 1) {
            if (s === last)
                return;
            this.waiting.length = 0;
            this.taken = null;
            this.shifts.clear();
            this.filling = true;
        }
        this.waiting.push(s);
        if (this.waiting.length > this.delay * 3)
            this.waiting.splice(0, this.delay * 2);
    }
    seekMusic() { }
    startSfx() { }
    setMutedChannels(mask) {
        this.muted = mask >>> 0;
    }
    render(left, right, count) {
        for (let i = 0; i < count; i++) {
            if (!this.samples || this.used * 2 >= this.samples.length)
                this.next();
            left[i] = this.samples[this.used * 2];
            right[i] = this.samples[this.used * 2 + 1];
            this.used++;
        }
    }
    next() {
        this.clock++;
        if (this.filling && this.waiting.length >= this.delay)
            this.filling = false;
        const s = this.filling ? null : this.waiting.shift();
        if (s)
            this.taken = s;
        else
            this.filling = true;
        this.samples = this.mixer.mix(this.placed(s ?? null), this.muted);
        this.used = 0;
    }
    // The state to mix as frame `clock`: a new one, or the last one a frame older.
    placed(s) {
        const from = s ?? this.taken;
        if (!from)
            return { frame: this.clock, notes: [], reverb: null };
        const late = this.clock - from.frame, shifts = new Map();
        const notes = from.notes.map((n) => {
            const k = this.shifts.get(n.id) ?? { on: late, off: null };
            if (n.off !== null)
                k.off ?? (k.off = late);
            shifts.set(n.id, k);
            return { ...n, on: n.on + k.on, off: n.off === null ? null : n.off + k.off };
        });
        this.shifts = shifts;
        return { frame: this.clock, notes, reverb: from.reverb };
    }
}
export { SoundPcmSource };
