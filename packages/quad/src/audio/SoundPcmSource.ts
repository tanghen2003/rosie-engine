// A QuadSound as core's PcmSource, so web's PcmStreamSink can play it in a browser.
//
//   const source = new SoundPcmSource(sound);
//   const sink = new PcmStreamSink(source, { fps: 60, chunkSeconds: 1 / 30 });
//   // every game frame, after sound.tick():
//   source.hear();
//
// A sink asks for sound in chunks of a few frames, at times of its own. So hear() keeps the
// state of every game frame, and render() mixes them one after another, `delay` frames
// behind: each note starts on the frame it was played, whatever the sink's chunks are.
//
// When the game falls behind (a slow frame, a pause), the last state plays on: held notes
// go on sounding, and what the game does next is placed that much later. When too much is
// waiting, the oldest frames are left out. When the game jumps (a rewind, a replay), what
// was waiting is dropped, and the notes of the new frame go on from their age in it.
//
// Nothing here is part of the game's state. The unit's own notes are all there is to play,
// so the music and effect calls of AudioSync are not needed and do nothing; muting by
// channel works.
import type { PcmSource } from '@rosie-engine/core';
import { QuadSound, SOUND_RATE, SoundNote, SoundState } from './QuadSound.js';
import { SoundMixer } from './SoundMixer.js';

// By note: how many frames later than in the game it was pressed and let go.
type Shift = { on: number; off: number | null };

class SoundPcmSource implements PcmSource {
  readonly sampleRate = SOUND_RATE;
  private readonly mixer: SoundMixer;
  private readonly waiting: SoundState[] = [];
  private heard: QuadSound;
  // The game frame taken last, and the number of the frame mixed last.
  private taken: SoundState | null = null;
  private clock = 0;
  // Filling up: nothing new is taken until `delay` frames wait.
  private filling = true;
  private shifts = new Map<number, Shift>();
  private samples: Int16Array | null = null;
  private used = 0;
  private muted = 0;

  // `delay` is in frames: more than the frames in one of the sink's chunks.
  constructor(
    sound: QuadSound,
    readonly delay = 3,
  ) {
    if (!Number.isInteger(delay) || delay < 1 || delay > 60) throw new RangeError(`delay ${delay}`);
    this.heard = sound;
    this.mixer = new SoundMixer(sound);
  }

  // Takes this frame's state of the unit, or of another with the same waves and patches
  // (a replay's).
  hear(sound: QuadSound = this.heard): void {
    const s = sound.state,
      last = this.waiting[this.waiting.length - 1] ?? this.taken;
    this.heard = sound;
    if (last && s.frame !== last.frame + 1) {
      if (s === last) return;
      this.waiting.length = 0;
      this.taken = null;
      this.shifts.clear();
      this.filling = true;
    }
    this.waiting.push(s);
    if (this.waiting.length > this.delay * 3) this.waiting.splice(0, this.delay * 2);
  }

  seekMusic(): void {}
  startSfx(): void {}
  setMutedChannels(mask: number): void {
    this.muted = mask >>> 0;
  }

  render(left: Int16Array, right: Int16Array, count: number): void {
    for (let i = 0; i < count; i++) {
      if (!this.samples || this.used * 2 >= this.samples.length) this.next();
      left[i] = this.samples![this.used * 2]!;
      right[i] = this.samples![this.used * 2 + 1]!;
      this.used++;
    }
  }

  private next(): void {
    this.clock++;
    if (this.filling && this.waiting.length >= this.delay) this.filling = false;
    const s = this.filling ? null : this.waiting.shift();
    if (s) this.taken = s;
    else this.filling = true;
    this.samples = this.mixer.mix(this.placed(s ?? null), this.muted);
    this.used = 0;
  }

  // The state to mix as frame `clock`: a new one, or the last one a frame older.
  private placed(s: SoundState | null): SoundState {
    const from = s ?? this.taken;
    if (!from) return { frame: this.clock, notes: [], reverb: null };
    const late = this.clock - from.frame,
      shifts = new Map<number, Shift>();
    const notes = from.notes.map((n): SoundNote => {
      const k = this.shifts.get(n.id) ?? { on: late, off: null };
      if (n.off !== null) k.off ??= late;
      shifts.set(n.id, k);
      return { ...n, on: n.on + k.on, off: n.off === null ? null : n.off + k.off! };
    });
    this.shifts = shifts;
    return { frame: this.clock, notes, reverb: from.reverb };
  }
}

export { SoundPcmSource };
