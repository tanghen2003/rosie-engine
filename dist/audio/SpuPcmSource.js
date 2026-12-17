import { SpuMixer } from './SpuMixer.js';
import { SPU_RATE, SPU_VOICES, VirtualSpu } from './VirtualSpu.js';
class SpuPcmSource {
    constructor(live, o = {}) {
        this.live = live;
        this.sampleRate = SPU_RATE;
        // The frame being played (interleaved, from the mixer) and how much of it is used.
        this.frame = null;
        this.used = 0;
        this.muted = 0;
        // live.changes when the copy last took the live state (-1: take it at the next frame).
        this.seen = -1;
        // By voice order: the frames added to its key on and its release, fixed when first seen.
        this.shifts = new Map();
        this.copy = new VirtualSpu({ fps: live.fps, soundRam: live.soundRam });
        this.mixer = new SpuMixer(this.copy, o);
    }
    seekMusic() {
        this.shifts.clear();
        this.seen = -1;
    }
    startSfx() { }
    setMutedChannels(mask) {
        this.muted = mask >>> 0;
    }
    render(left, right, count) {
        for (let i = 0; i < count; i++) {
            if (!this.frame || this.used * 2 >= this.frame.length)
                this.next();
            const f = this.frame, k = 2 * this.used++;
            left[i] = f[k];
            right[i] = f[k + 1];
        }
    }
    // Mixes the copy's next frame, with the live state taken if it changed.
    next() {
        if (this.frame)
            this.copy.tick();
        this.sync();
        this.frame = this.mixAudible();
        this.used = 0;
    }
    // The frame's samples without the muted voices; the copy keeps them for later frames.
    mixAudible() {
        if (!this.muted)
            return this.mixer.mix();
        const kept = this.copy.snapshot();
        for (let v = 0; v < SPU_VOICES; v++)
            if (this.muted & (1 << v))
                this.copy.stop(v);
        const out = this.mixer.mix();
        this.copy.restore(kept);
        return out;
    }
    // Takes the live state, moved to the copy's frame, when it changed.
    sync() {
        for (const [name, info] of this.live.sounds)
            if (!this.copy.sounds.has(name))
                this.copy.load(name, info.sample);
        if (this.live.changes === this.seen)
            return;
        this.seen = this.live.changes;
        const s = this.live.snapshot(), at = this.copy.frame, d = at - s.frame, shifts = new Map();
        s.voices = s.voices.map((v) => {
            if (!v)
                return null;
            const k = this.shifts.get(v.order) ?? { on: d, off: null };
            if (v.off !== null)
                k.off ?? (k.off = d);
            shifts.set(v.order, k);
            return { ...v, on: v.on + k.on, off: v.off === null ? null : v.off + k.off };
        });
        this.shifts = shifts;
        this.copy.restore({ ...s, frame: at });
    }
}
export { SpuPcmSource };
