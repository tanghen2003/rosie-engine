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
import type { SpuReverbSettings } from '@rosie-engine/poly/audio';
import { CheckedSlot, SoundPatch, checkPatch } from './SoundPatch.js';
import { silentFrom } from './SoundEnvelope.js';
import { vibrato } from './SoundLfo.js';
import { SoundSequencer, SoundSequencerSnapshot } from './SoundSequencer.js';
import { STEP_BITS, SoundWave, checkWave, slotStep } from './SoundWave.js';

const SOUND_SLOTS = 32,
  SOUND_RATE = 44100,
  SOUND_BYTES = 512 * 1024,
  SOUND_SNAPSHOT_VERSION = 1;

// A sounding note. Never changed in place: a change makes a new object, so states can share
// them.
type SoundNote = Readonly<{
  id: number; // counts up, so the oldest has the lowest
  patch: string;
  key: number; // in 1/128ths of a semitone
  volume: number; // 0..128
  pan: number; // -15..15, added to the slots'
  priority: number;
  channel: number | null; // the song's channel, or null
  on: number; // the frame it was pressed
  off: number | null; // the frame it was let go
  // Where each slot's wave was at the last change of key, `at` samples after `on`.
  moved?: Readonly<{ at: number; places: readonly number[] }>;
}>;
// What the mixer needs of a frame.
type SoundState = Readonly<{
  frame: number;
  notes: readonly SoundNote[];
  reverb: Readonly<SpuReverbSettings> | null;
}>;
type SoundSnapshot = SoundState & {
  readonly version: number;
  readonly played: number;
  readonly music: SoundSequencerSnapshot;
};
type SoundPlayOptions = {
  key?: number; // semitones, 60 (default) is middle C; parts of 1/128 allowed
  volume?: number; // 0..128, default 128
  pan?: number; // -15..15, default 0
  priority?: number; // default 0
  channel?: number | null;
};

const range = (what: string, v: number, lo: number, hi: number): number => {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${what} ${v}`);
  return v;
};
const keyUnits = (key: number) => range('key (in 1/128ths)', key * 128, -64 * 128, 192 * 128);

class QuadSound {
  readonly fps: 50 | 60;
  readonly samplesPerFrame: number;
  // Waves and patches by name: content, not in snapshots.
  readonly waves = new Map<string, ReturnType<typeof checkWave>>();
  readonly patches = new Map<string, readonly CheckedSlot[]>();
  readonly music: SoundSequencer;
  private bytes = 0;
  private played = 0;
  private s: SoundState = { frame: 0, notes: [], reverb: null };

  constructor(o: { fps?: 50 | 60 } = {}) {
    this.fps = o.fps ?? 60;
    if (this.fps !== 50 && this.fps !== 60) throw new RangeError(`fps ${String(this.fps)}`);
    this.samplesPerFrame = SOUND_RATE / this.fps;
    this.music = new SoundSequencer(this);
  }

  // The state of this frame; it never changes, later frames have their own.
  get state(): SoundState {
    return this.s;
  }
  // Bytes of sound memory in use: the waves and the reverb's delay lines.
  get bytesUsed(): number {
    return this.bytes + (this.s.reverb?.bytes ?? 0);
  }
  get slotsUsed(): number {
    return this.s.notes.reduce((n, note) => n + this.slotsOf(note), 0);
  }

  load(name: string, wave: SoundWave): void {
    if (this.waves.has(name) || name === 'noise')
      throw new RangeError(`wave ${name} is already there`);
    const w = checkWave(name, wave);
    this.claim(w.data.byteLength, `wave ${name}`);
    this.bytes += w.data.byteLength;
    this.waves.set(name, w);
  }

  define(name: string, patch: SoundPatch): void {
    if (this.patches.has(name)) throw new RangeError(`patch ${name} is already there`);
    this.patches.set(
      name,
      checkPatch(name, patch, (w) => this.waves.has(w)),
    );
  }

  private claim(bytes: number, what: string): void {
    const free = SOUND_BYTES - this.bytesUsed;
    if (bytes > free)
      throw new RangeError(`sound memory full: ${what} needs ${bytes} bytes, ${free} free`);
  }

  // The reverb that slots with an `effect` go to, or null for none. Its delay lines take
  // `bytes` of sound memory.
  setReverb(r: SpuReverbSettings | null): void {
    if (r) {
      range('reverb bytes (even)', r.bytes / 2, 32, SOUND_BYTES / 2);
      range('reverb feedback', r.feedback, 0, 127);
      range('reverb mix', r.mix, 0, 128);
      this.claim(r.bytes - (this.s.reverb?.bytes ?? 0), 'the reverb');
    }
    this.s = { ...this.s, reverb: r ? { ...r } : null };
  }

  // Starts a note and gives its id, or -1 when there is no room for it.
  play(patch: string, o: SoundPlayOptions = {}): number {
    const slots = this.patches.get(patch);
    if (!slots) throw new RangeError(`no patch ${patch}`);
    const note: SoundNote = {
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
    if (!kept) return -1;
    this.played++;
    this.s = { ...this.s, notes: [...kept, note] };
    return note.id;
  }

  // The notes that stay when one of `count` slots comes, or null if it cannot.
  private makeRoom(count: number, priority: number): readonly SoundNote[] | null {
    let free = SOUND_SLOTS - this.slotsUsed;
    if (free >= count) return this.s.notes;
    const gone = new Set<SoundNote>();
    const order = this.s.notes
      .filter((n) => n.priority <= priority)
      .sort((a, b) => a.priority - b.priority || a.id - b.id);
    for (const n of order) {
      gone.add(n);
      free += this.slotsOf(n);
      if (free >= count) return this.s.notes.filter((k) => !gone.has(k));
    }
    return null;
  }

  private slotsOf(note: SoundNote): number {
    return this.patches.get(note.patch)!.length;
  }

  isPlaying(id: number): boolean {
    return this.s.notes.some((n) => n.id === id);
  }

  // Lets the key go: the envelopes' release begins.
  release(id: number): void {
    this.change(id, (n) => (n.off === null ? { ...n, off: this.s.frame } : n));
  }

  // Silences a note at once.
  stop(id: number): void {
    this.change(id, () => null);
  }

  // Moves a sounding note to another key; its waves go on from where they are.
  setKey(id: number, key: number): void {
    const to = keyUnits(key);
    this.change(id, (n) => {
      if (n.key === to) return n;
      const at = (this.s.frame - n.on) * this.samplesPerFrame;
      const places = this.patches.get(n.patch)!.map((slot, i) => {
        const now = this.placeOf(slot, n, i, at),
          bend = vibrato(slot.lfo, at);
        // The vibrato's part is measured in steps, so a new step changes it: take it out.
        return (
          now + Math.trunc(bend * this.step(slot, n.key)) - Math.trunc(bend * this.step(slot, to))
        );
      });
      return { ...n, key: to, moved: { at, places } };
    });
  }

  setVolume(id: number, volume: number, pan?: number): void {
    range('volume', volume, 0, 128);
    if (pan !== undefined) range('pan', pan, -15, 15);
    this.change(id, (n) => ({ ...n, volume, pan: pan ?? n.pan }));
  }

  private change(id: number, to: (n: SoundNote) => SoundNote | null): void {
    const notes: SoundNote[] = [];
    for (const n of this.s.notes) {
      const now = n.id === id ? to(n) : n;
      if (now) notes.push(now);
    }
    this.s = { ...this.s, notes };
  }

  // How far slot waves move in a sample on a key (in units of 1 << STEP_BITS).
  step(slot: CheckedSlot, key: number): number {
    const root = (this.waves.get(slot.wave)?.root ?? 60) * 128;
    return Math.max(1, Math.trunc(slotStep(slot.fixed ? 0 : key - root) * slot.ratio));
  }

  // Where slot i of a note reads its wave t samples after it was pressed, vibrato aside.
  placeOf(slot: CheckedSlot, n: SoundNote, i: number, t: number): number {
    const step = this.step(slot, n.key);
    return n.moved ? n.moved.places[i]! + (t - n.moved.at) * step : t * step;
  }

  // The frame from which nothing of a note is heard.
  private endOf(n: SoundNote): number {
    const spf = this.samplesPerFrame,
      off = n.off === null ? null : (n.off - n.on) * spf;
    let last = 0;
    this.patches.get(n.patch)!.forEach((slot, i) => {
      if (!slot.out && !slot.effect) return;
      const w = this.waves.get(slot.wave);
      let end = silentFrom(slot.envelope, off);
      if (w && !w.loop) {
        const at = n.moved?.at ?? 0,
          left = w.end * (1 << STEP_BITS) - this.placeOf(slot, n, i, at);
        // Half as long again for a slot that others or a vibrato may slow down.
        const time = Math.ceil(left / this.step(slot, n.key));
        end = Math.min(end, at + (slot.lfo?.pitch || slot.by ? Math.ceil(time * 1.5) : time));
      }
      last = Math.max(last, end);
    });
    return n.on + Math.ceil(last / spf);
  }

  // One video frame on: notes that have ended free their slots, then the music moves.
  tick(): void {
    const frame = this.s.frame + 1;
    this.s = { ...this.s, frame, notes: this.s.notes.filter((n) => this.endOf(n) > frame) };
    this.music.tick();
  }

  snapshot(): SoundSnapshot {
    return {
      version: SOUND_SNAPSHOT_VERSION,
      ...this.s,
      played: this.played,
      music: this.music.snapshot(),
    };
  }

  // Goes back to a snapshot; null silences the unit and starts it anew.
  restore(data: unknown): void {
    if (data === null) {
      this.s = { frame: 0, notes: [], reverb: this.s.reverb };
      this.played = 0;
      return this.music.restore(null);
    }
    snapshotVersion(data, SOUND_SNAPSHOT_VERSION, 'quad sound');
    const { frame, notes, reverb, played, music } = data as SoundSnapshot;
    for (const n of notes)
      if (!this.patches.has(n.patch)) throw new RangeError(`sound snapshot: no patch ${n.patch}`);
    this.music.restore(music);
    this.s = { frame, notes: [...notes], reverb };
    this.played = played;
  }
}

export {
  QuadSound,
  SoundNote,
  SoundState,
  SoundSnapshot,
  SoundPlayOptions,
  SOUND_SLOTS,
  SOUND_RATE,
  SOUND_BYTES,
};
