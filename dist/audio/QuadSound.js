// The quad console's sound unit as a command model (experimental): 32 slots, each playing a
// wave from 512 KiB of sound memory or moving the phase of another (FM), and a reverb.
//
//   const sound = new QuadSound();
//   sound.load('sine', sineWave());                 // once: waves and instruments
//   sound.define('bell', bell);
//   sound.play('bell', { key: 72 });                // any frame
//   sound.tick();                                   // every frame
//
// A note of a patch takes as many slots as the patch has. When too few are free, notes of
// lower or equal priority give theirs up, the lowest and oldest first; a note that still
// does not fit is not played.
//
// The state is plain data counted in video frames, so snapshots, hashes and replays cover
// it; SoundMixer turns it into samples, and nothing in the mixer comes back here. Give the
// unit to a QuadConsole (`new QuadConsole({ sound })`) and it is in the console's snapshots.
// `music` plays songs on the same slots (SoundSequencer).
import { snapshotVersion } from '@rosie-engine/core';
import { checkPatch } from './SoundPatch.js';
import { silentFrom } from './SoundEnvelope.js';
import { vibrato } from './SoundLfo.js';
import { SoundSequencer } from './SoundSequencer.js';
import { STEP_BITS, checkWave, slotStep } from './SoundWave.js';
const SOUND_SLOTS = 32, SOUND_RATE = 44100, SOUND_BYTES = 512 * 1024, SOUND_SNAPSHOT_VERSION = 1;
const range = (what, v, lo, hi) => {
    if (!Number.isInteger(v) || v < lo || v > hi)
        throw new RangeError(`${what} ${v}`);
    return v;
};
const keyUnits = (key) => range('key (in 1/128ths)', key * 128, -64 * 128, 192 * 128);
class QuadSound {
    constructor(o = {}) {
        // Waves and patches by name: content, not in snapshots.
        this.waves = new Map();
        this.patches = new Map();
        this.bytes = 0;
        this.played = 0;
        this.s = { frame: 0, notes: [], reverb: null };
        this.fps = o.fps ?? 60;
        if (this.fps !== 50 && this.fps !== 60)
            throw new RangeError(`fps ${String(this.fps)}`);
        this.samplesPerFrame = SOUND_RATE / this.fps;
        this.music = new SoundSequencer(this);
    }
    // The state of this frame; it never changes, later frames have their own.
    get state() {
        return this.s;
    }
    // Bytes of sound memory in use: the waves and the reverb's delay lines.
    get bytesUsed() {
        return this.bytes + (this.s.reverb?.bytes ?? 0);
    }
    get slotsUsed() {
        return this.s.notes.reduce((n, note) => n + this.slotsOf(note), 0);
    }
    load(name, wave) {
        if (this.waves.has(name) || name === 'noise')
            throw new RangeError(`wave ${name} is already there`);
        const w = checkWave(name, wave);
        this.claim(w.data.byteLength, `wave ${name}`);
        this.bytes += w.data.byteLength;
        this.waves.set(name, w);
    }
    define(name, patch) {
        if (this.patches.has(name))
            throw new RangeError(`patch ${name} is already there`);
        this.patches.set(name, checkPatch(name, patch, (w) => this.waves.has(w)));
    }
    claim(bytes, what) {
        const free = SOUND_BYTES - this.bytesUsed;
        if (bytes > free)
            throw new RangeError(`sound memory full: ${what} needs ${bytes} bytes, ${free} free`);
    }
    // The reverb that slots with an `effect` go to, or null for none. Its delay lines take
    // `bytes` of sound memory.
    setReverb(r) {
        if (r) {
            range('reverb bytes (even)', r.bytes / 2, 32, SOUND_BYTES / 2);
            range('reverb feedback', r.feedback, 0, 127);
            range('reverb mix', r.mix, 0, 128);
            this.claim(r.bytes - (this.s.reverb?.bytes ?? 0), 'the reverb');
        }
        this.s = { ...this.s, reverb: r ? { ...r } : null };
    }
    // Starts a note and gives its id, or -1 when there is no room for it.
    play(patch, o = {}) {
        const slots = this.patches.get(patch);
        if (!slots)
            throw new RangeError(`no patch ${patch}`);
        const note = {
            id: this.played,
            patch,
            key: keyUnits(o.key ?? 60),
            volume: range('volume', o.volume ?? 128, 0, 128),
            pan: range('pan', o.pan ?? 0, -15, 15),
            priority: range('priority', o.priority ?? 0, -1000, 1000),
            channel: o.channel ?? null,
            on: this.s.frame,
            off: null,
        };
        const kept = this.makeRoom(slots.length, note.priority);
        if (!kept)
            return -1;
        this.played++;
        this.s = { ...this.s, notes: [...kept, note] };
        return note.id;
    }
    // The notes that stay when one of `count` slots comes, or null if it cannot.
    makeRoom(count, priority) {
        let free = SOUND_SLOTS - this.slotsUsed;
        if (free >= count)
            return this.s.notes;
        const gone = new Set();
        const order = this.s.notes
            .filter((n) => n.priority <= priority)
            .sort((a, b) => a.priority - b.priority || a.id - b.id);
        for (const n of order) {
            gone.add(n);
            free += this.slotsOf(n);
            if (free >= count)
                return this.s.notes.filter((k) => !gone.has(k));
        }
        return null;
    }
    slotsOf(note) {
        return this.patches.get(note.patch).length;
    }
    isPlaying(id) {
        return this.s.notes.some((n) => n.id === id);
    }
    // Lets the key go: the envelopes' release begins.
    release(id) {
        this.change(id, (n) => (n.off === null ? { ...n, off: this.s.frame } : n));
    }
    // Silences a note at once.
    stop(id) {
        this.change(id, () => null);
    }
    // Moves a sounding note to another key; its waves go on from where they are.
    setKey(id, key) {
        const to = keyUnits(key);
        this.change(id, (n) => {
            if (n.key === to)
                return n;
            const at = (this.s.frame - n.on) * this.samplesPerFrame;
            const places = this.patches.get(n.patch).map((slot, i) => {
                const now = this.placeOf(slot, n, i, at), bend = vibrato(slot.lfo, at);
                // The vibrato's part is measured in steps, so a new step changes it: take it out.
                return (now + Math.trunc(bend * this.step(slot, n.key)) - Math.trunc(bend * this.step(slot, to)));
            });
            return { ...n, key: to, moved: { at, places } };
        });
    }
    setVolume(id, volume, pan) {
        range('volume', volume, 0, 128);
        if (pan !== undefined)
            range('pan', pan, -15, 15);
        this.change(id, (n) => ({ ...n, volume, pan: pan ?? n.pan }));
    }
    change(id, to) {
        const notes = [];
        for (const n of this.s.notes) {
            const now = n.id === id ? to(n) : n;
            if (now)
                notes.push(now);
        }
        this.s = { ...this.s, notes };
    }
    // How far slot waves move in a sample on a key (in units of 1 << STEP_BITS).
    step(slot, key) {
        const root = (this.waves.get(slot.wave)?.root ?? 60) * 128;
        return Math.max(1, Math.trunc(slotStep(slot.fixed ? 0 : key - root) * slot.ratio));
    }
    // Where slot i of a note reads its wave t samples after it was pressed, vibrato aside.
    placeOf(slot, n, i, t) {
        const step = this.step(slot, n.key);
        return n.moved ? n.moved.places[i] + (t - n.moved.at) * step : t * step;
    }
    // The frame from which nothing of a note is heard.
    endOf(n) {
        const spf = this.samplesPerFrame, off = n.off === null ? null : (n.off - n.on) * spf;
        let last = 0;
        this.patches.get(n.patch).forEach((slot, i) => {
            if (!slot.out && !slot.effect)
                return;
            const w = this.waves.get(slot.wave);
            let end = silentFrom(slot.envelope, off);
            if (w && !w.loop) {
                const at = n.moved?.at ?? 0, left = w.end * (1 << STEP_BITS) - this.placeOf(slot, n, i, at);
                // Half as long again for a slot that others or a vibrato may slow down.
                const time = Math.ceil(left / this.step(slot, n.key));
                end = Math.min(end, at + (slot.lfo?.pitch || slot.by ? Math.ceil(time * 1.5) : time));
            }
            last = Math.max(last, end);
        });
        return n.on + Math.ceil(last / spf);
    }
    // One video frame on: notes that have ended free their slots, then the music moves.
    tick() {
        const frame = this.s.frame + 1;
        this.s = { ...this.s, frame, notes: this.s.notes.filter((n) => this.endOf(n) > frame) };
        this.music.tick();
    }
    snapshot() {
        return {
            version: SOUND_SNAPSHOT_VERSION,
            ...this.s,
            played: this.played,
            music: this.music.snapshot(),
        };
    }
    // Goes back to a snapshot; null silences the unit and starts it anew.
    restore(data) {
        if (data === null) {
            this.s = { frame: 0, notes: [], reverb: this.s.reverb };
            this.played = 0;
            return this.music.restore(null);
        }
        snapshotVersion(data, SOUND_SNAPSHOT_VERSION, 'quad sound');
        const { frame, notes, reverb, played, music } = data;
        for (const n of notes)
            if (!this.patches.has(n.patch))
                throw new RangeError(`sound snapshot: no patch ${n.patch}`);
        this.music.restore(music);
        this.s = { frame, notes: [...notes], reverb };
        this.played = played;
    }
}
export { QuadSound, SOUND_SLOTS, SOUND_RATE, SOUND_BYTES, };
