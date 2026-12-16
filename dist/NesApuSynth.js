import { Apu2A03 } from './Apu2A03.js';
import { FRAME_CYCLES_X2 } from './ApuTables.js';
// Frames between saved chip states (each a few hundred bytes).
const KEYFRAME_EVERY = 256;
const TARGETS = ['pulse1', 'pulse2', 'triangle', 'noise', 'dmc', 'status', 'frameCounter'];
// Writes grouped by score frame, after checking the score.
function scoreFrames(score, name) {
    const { frames, loop } = score;
    if (!Number.isInteger(frames) || frames < 1)
        throw new RangeError(`score ${name}: frames`);
    if (loop !== undefined && (!Number.isInteger(loop) || loop < 0 || loop >= frames))
        throw new RangeError(`score ${name}: loop must be in 0..${frames - 1}`);
    const out = Array.from({ length: frames }, () => []);
    score.writes.forEach((w, i) => {
        const reg = w.reg ?? 0;
        const bad = !Number.isInteger(w.frame) ||
            w.frame < 0 ||
            w.frame >= frames ||
            !TARGETS.includes(w.target) ||
            !Number.isInteger(reg) ||
            reg < 0 ||
            reg > 3 ||
            !Number.isInteger(w.value) ||
            w.value < 0 ||
            w.value > 255;
        if (bad)
            throw new RangeError(`score ${name}: write ${i}`);
        out[w.frame].push({ ...w, reg });
    });
    return out;
}
// One score played on a chip of its own, frame after frame, with keyframes for seeking.
class ScoreStream {
    constructor(score, name, region, memory, perFrame, cyclesX2) {
        this.score = score;
        this.perFrame = perFrame;
        this.cyclesX2 = cyclesX2;
        this.keyframes = new Map();
        // The next frame to play.
        this.frame = 0;
        // The power-on chip's output for each mute mask: what silence is.
        this.rest = new Int32Array(32);
        this.byFrame = scoreFrames(score, name);
        this.chip = new Apu2A03(region, memory);
        this.keyframes.set(0, structuredClone(this.chip.state));
        const idle = new Apu2A03(region, memory);
        for (let m = 0; m < 32; m++)
            this.rest[m] = idle.level(m);
    }
    // Plays frames from..from+count-1 into out[at..], adding to what is there.
    play(from, count, mute, out, at) {
        this.seek(from);
        for (let f = from; f < from + count; f++)
            this.playFrame(f, mute, out, at + (f - from) * this.perFrame);
    }
    // Brings the chip to the start of frame `to`: from where it is, or from the last keyframe
    // at or before `to` when that is nearer (or when `to` is behind).
    seek(to) {
        if (to === this.frame)
            return;
        let k = 0;
        for (const f of this.keyframes.keys())
            if (f <= to && f > k)
                k = f;
        if (this.frame > to || this.frame < k) {
            this.chip.state = structuredClone(this.keyframes.get(k));
            this.frame = k;
        }
        while (this.frame < to)
            this.playFrame(this.frame, 0, null, 0);
    }
    playFrame(f, mute, out, at) {
        if (f !== this.frame)
            throw new Error('score stream out of step');
        if (f % KEYFRAME_EVERY === 0 && !this.keyframes.has(f))
            this.keyframes.set(f, structuredClone(this.chip.state));
        this.applyWrites(f);
        const n = this.perFrame, x2 = this.cyclesX2;
        const rest = this.rest[mute & 31];
        let g = f * n, c = Math.floor((x2 * g) / (2 * n));
        for (let i = 0; i < n; i++, g++) {
            const next = Math.floor((x2 * (g + 1)) / (2 * n));
            const sum = this.chip.run(next - c, mute);
            if (out)
                out[at + i] += Math.floor(sum / (next - c)) - rest;
            c = next;
        }
        this.frame = f + 1;
    }
    applyWrites(f) {
        const { frames, loop } = this.score;
        let i = f;
        if (f >= frames) {
            if (loop === undefined) {
                if (f === frames)
                    this.chip.write('status', 0, 0);
                return;
            }
            i = loop + ((f - loop) % (frames - loop));
        }
        for (const w of this.byFrame[i])
            this.chip.write(w.target, w.reg, w.value);
    }
}
class NesApuSynth {
    constructor(bank, options = {}) {
        this.bank = bank;
        this.streams = new Map();
        this.region = options.region ?? 'ntsc';
        const pal = this.region === 'pal';
        this.fps = options.fps ?? (pal ? 50 : 60);
        this.samplesPerFrame = options.samplesPerFrame ?? (pal ? 960 : 800);
        if (this.region !== 'ntsc' && this.region !== 'pal')
            throw new RangeError(`region ${String(this.region)}`);
        if (!Number.isInteger(this.samplesPerFrame) || this.samplesPerFrame < 1)
            throw new RangeError('samplesPerFrame');
        if (!(this.fps > 0))
            throw new RangeError('fps');
        this.sampleRate = this.samplesPerFrame * this.fps;
        for (const [kind, scores] of [
            ['song', bank.songs],
            ['sfx', bank.sfx],
        ])
            for (const [id, s] of Object.entries(scores ?? {}))
                scoreFrames(s, `${kind} ${id}`);
    }
    // Music `track` from frame `fromFrame`, `frames` frames long; channels set in `mutedMask`
    // (bit i = NES_AUDIO_CHANNELS[i]) are silent.
    renderMusic(track, fromFrame, frames, mutedMask = 0) {
        const out = this.buffer(fromFrame, frames);
        this.stream('song', track).play(fromFrame, frames, mutedMask & 31, out, 0);
        return clamp(out);
    }
    // Sound effect `id` from its own frame `fromFrame`, `frames` frames long.
    renderSfx(id, fromFrame, frames) {
        const out = this.buffer(fromFrame, frames);
        this.stream('sfx', id).play(fromFrame, frames, 0, out, 0);
        return clamp(out);
    }
    // Length of effect `id` in frames. Request it with this many frames (playSfx) so the
    // effect starts at its first frame; otherwise its start is taken as its end minus this.
    sfxFrames(id) {
        const s = this.bank.sfx?.[id];
        if (!s)
            throw new RangeError(`unknown sound effect ${id}`);
        return s.frames;
    }
    // One video frame of a console's sound state (music, effect and muted channels mixed).
    frame(state) {
        const out = new Int32Array(this.samplesPerFrame);
        const m = state.music;
        if (m?.playing)
            this.stream('song', m.track).play(m.position, 1, state.mutedChannels & 31, out, 0);
        const s = state.sfx;
        if (s) {
            const at = state.frame - (s.end - this.sfxFrames(s.id));
            if (at >= 0)
                this.stream('sfx', s.id).play(at, 1, 0, out, 0);
        }
        return clamp(out);
    }
    buffer(from, frames) {
        if (!Number.isInteger(from) || from < 0)
            throw new RangeError('from frame');
        if (!Number.isInteger(frames) || frames < 0)
            throw new RangeError('frames');
        return new Int32Array(frames * this.samplesPerFrame);
    }
    stream(kind, id) {
        const key = `${kind}:${id}`;
        let s = this.streams.get(key);
        if (!s) {
            const score = (kind === 'song' ? this.bank.songs : this.bank.sfx)?.[id];
            if (!score)
                throw new RangeError(`unknown ${kind === 'song' ? 'music track' : 'sound effect'} ${id}`);
            s = new ScoreStream(score, `${kind} ${id}`, this.region, this.bank.dmcMemory, this.samplesPerFrame, FRAME_CYCLES_X2[this.region]);
            this.streams.set(key, s);
        }
        return s;
    }
}
function clamp(sums) {
    const out = new Int16Array(sums.length);
    for (let i = 0; i < sums.length; i++)
        out[i] = sums[i] > 32767 ? 32767 : sums[i];
    return out;
}
export { NesApuSynth };
