// Plays songs on a QuadSound, with the song data of poly's sequencer (SpuSong: MIDI-like
// events in ticks, also what its readSeq reads) and instruments that are patches. Its state
// is part of the unit's, and the unit's tick() moves it.
//
// - load(name, song, bank): content, once.
// - play(name, o): from the first tick, its first notes in this frame; `loop` (default
//   true) goes round at the song's loop end, or its end; `priority` is its notes' (default
//   0), so that effects played above it take slots from it.
// - stop(): lets every note go; the song ends.
//
// The song has 16 channels, each with a program (an entry of the bank), volume, pan,
// expression and pitch bend (two semitones). Controllers 7, 10 and 11 change the notes that
// sound at once, 121 resets them, 120 and 123 let every note go; others do nothing. Events
// land on video frames, and the clock keeps what is left over, so the tempo stays right.
import { snapshotVersion } from '@rosie-engine/core';
import { SpuSong, SpuSongEvent, checkSong, songLength } from '@rosie-engine/poly/audio';
import type { QuadSound } from './QuadSound.js';

const SEQUENCER_VERSION = 1,
  CHANNELS = 16,
  BEND = 2; // semitones

// What a program plays for a range of keys.
type SoundTone = {
  patch: string;
  keyLow?: number; // default 0
  keyHigh?: number; // default 127
  key?: number; // always at this key (a drum)
  volume?: number; // 0..127, default 127
  pan?: number; // -15..15, default 0
};
type SoundBank = Readonly<Record<number, readonly SoundTone[]>>;
type Channel = { program: number; volume: number; expression: number; pan: number; bend: number };
type SequencerNote = {
  ch: number;
  key: number;
  velocity: number;
  program: number;
  tone: number;
  id: number; // the unit's
};
type SoundSequencerSnapshot = {
  version: number;
  song: string | null;
  loop: boolean;
  priority: number;
  tick: number;
  rest: number; // microseconds x ticks a quarter, not yet a tick
  tempo: number;
  next: number; // the event that comes next
  channels: Channel[];
  notes: SequencerNote[];
};

const channel = (): Channel => ({ program: 0, volume: 100, expression: 127, pan: 64, bend: 0 });
const silence = (): SoundSequencerSnapshot => ({
  version: SEQUENCER_VERSION,
  song: null,
  loop: false,
  priority: 0,
  tick: 0,
  rest: 0,
  tempo: 500000,
  next: 0,
  channels: Array.from({ length: CHANNELS }, channel),
  notes: [],
});

class SoundSequencer {
  private readonly songs = new Map<string, { song: SpuSong; bank: SoundBank }>();
  private s = silence();

  constructor(private readonly sound: QuadSound) {}

  get song(): string | null {
    return this.s.song;
  }
  // The song's clock in ticks.
  get position(): number {
    return this.s.tick;
  }

  load(name: string, song: SpuSong, bank: SoundBank): void {
    if (this.songs.has(name)) throw new RangeError(`song ${name} is already there`);
    checkSong(song);
    for (const [program, tones] of Object.entries(bank))
      for (const t of tones) this.checkTone(`bank program ${program}`, t);
    this.songs.set(name, { song, bank });
  }

  private checkTone(where: string, t: SoundTone): void {
    if (!this.sound.patches.has(t.patch)) throw new RangeError(`${where}: no patch ${t.patch}`);
    const { keyLow = 0, keyHigh = 127, key = 60, volume = 127, pan = 0 } = t;
    for (const [k, v, lo, hi] of [
      ['keyLow', keyLow, 0, 127],
      ['keyHigh', keyHigh, 0, 127],
      ['key', key, 0, 127],
      ['volume', volume, 0, 127],
      ['pan', pan, -15, 15],
    ] as const)
      if (!Number.isInteger(v) || v < lo || v > hi) throw new RangeError(`${where}: ${k} ${v}`);
  }

  play(name: string, o: { loop?: boolean; priority?: number } = {}): void {
    const loaded = this.songs.get(name);
    if (!loaded) throw new RangeError(`no song ${name}`);
    const { loop = true, priority = 0 } = o;
    if (!Number.isInteger(priority)) throw new RangeError(`song priority ${priority}`);
    this.stop();
    this.s = { ...silence(), song: name, loop, priority, tempo: loaded.song.tempo };
    this.apply();
  }

  stop(): void {
    this.letGo(() => true);
    this.s.song = null;
  }

  // One video frame on; QuadSound.tick calls it.
  tick(): void {
    const s = this.s;
    if (!s.song) return;
    s.notes = s.notes.filter((n) => this.sound.isPlaying(n.id));
    const { song } = this.songs.get(s.song)!,
      per = s.tempo * this.sound.fps;
    s.rest += song.resolution * 1000000;
    const ticks = Math.floor(s.rest / per);
    s.rest -= ticks * per;
    s.tick += ticks;
    this.apply();
  }

  // Applies the events up to the clock. At its end a looping song lets its notes go and
  // starts again from its loop's start; another one stops.
  private apply(): void {
    const s = this.s,
      { song, bank } = this.songs.get(s.song!)!,
      events = song.events,
      whole = songLength(song),
      start = song.loop?.start ?? 0,
      end = s.loop ? (song.loop?.end ?? whole) : whole;
    for (;;) {
      for (; s.next < events.length; s.next++) {
        const e = events[s.next]!;
        if (e.at > s.tick || (s.loop && e.at >= end)) break;
        this.event(e, bank);
      }
      if (s.tick < end) return;
      if (!s.loop || end <= start) return this.stop();
      this.letGo(() => true);
      s.tick = start + ((s.tick - end) % (end - start));
      const first = events.findIndex((e) => e.at >= start);
      s.next = first < 0 ? events.length : first;
    }
  }

  private event(e: SpuSongEvent, bank: SoundBank): void {
    if (e.type === 'tempo') {
      this.s.tempo = e.tempo;
      return;
    }
    const c = this.s.channels[e.ch]!;
    if (e.type === 'on' && e.velocity > 0) this.press(e.ch, e.key, e.velocity, bank);
    else if (e.type === 'on' || e.type === 'off')
      this.letGo((n) => n.ch === e.ch && n.key === e.key);
    else if (e.type === 'program') c.program = e.program;
    else if (e.type === 'bend') {
      c.bend = e.value;
      this.retune(e.ch, bank);
    } else this.control(e.ch, e.control, e.value, bank);
  }

  private control(ch: number, control: number, value: number, bank: SoundBank): void {
    const c = this.s.channels[ch]!;
    if (control === 7) c.volume = value;
    else if (control === 10) c.pan = value;
    else if (control === 11) c.expression = value;
    else if (control === 121) Object.assign(c, { ...channel(), program: c.program });
    else if (control === 120 || control === 123) return this.letGo((n) => n.ch === ch);
    else return;
    this.retune(ch, bank);
  }

  private press(ch: number, key: number, velocity: number, bank: SoundBank): void {
    const c = this.s.channels[ch]!;
    (bank[c.program] ?? []).forEach((t, tone) => {
      if (key < (t.keyLow ?? 0) || key > (t.keyHigh ?? 127)) return;
      const id = this.sound.play(t.patch, {
        key: keyOf(t, key, c.bend),
        volume: volumeOf(t, velocity, c),
        pan: panOf(t, c),
        priority: this.s.priority,
        channel: ch,
      });
      if (id >= 0) this.s.notes.push({ ch, key, velocity, program: c.program, tone, id });
    });
  }

  // Gives the channel's sounding notes its bend, volume and pan of now.
  private retune(ch: number, bank: SoundBank): void {
    const c = this.s.channels[ch]!;
    for (const n of this.s.notes) {
      if (n.ch !== ch) continue;
      const t = bank[n.program]![n.tone]!;
      this.sound.setKey(n.id, keyOf(t, n.key, c.bend));
      this.sound.setVolume(n.id, volumeOf(t, n.velocity, c), panOf(t, c));
    }
  }

  private letGo(which: (n: SequencerNote) => boolean): void {
    this.s.notes = this.s.notes.filter((n) => {
      if (!which(n)) return true;
      this.sound.release(n.id);
      return false;
    });
  }

  snapshot(): SoundSequencerSnapshot {
    const { channels, notes } = this.s;
    return {
      ...this.s,
      channels: channels.map((c) => ({ ...c })),
      notes: notes.map((n) => ({ ...n })),
    };
  }

  // null: no song.
  restore(data: unknown): void {
    if (data === null) {
      this.s = silence();
      return;
    }
    snapshotVersion(data, SEQUENCER_VERSION, 'quad music');
    const s = data as SoundSequencerSnapshot;
    if (s.song !== null && !this.songs.has(s.song))
      throw new RangeError(`sound snapshot: no song ${s.song}`);
    this.s = structuredClone(s);
  }
}

// A bend of -8192..8191 is BEND semitones down or up, in whole 1/128ths.
const keyOf = (t: SoundTone, key: number, bend: number): number =>
  (t.key ?? key) + Math.trunc((bend * BEND) / 64) / 128;

const FULL = 127 * 127 * 127 * 127;
const volumeOf = (t: SoundTone, velocity: number, c: Channel): number =>
  Math.trunc((128 * velocity * c.volume * c.expression * (t.volume ?? 127)) / FULL);

const panOf = (t: SoundTone, c: Channel): number =>
  Math.max(-15, Math.min(15, (t.pan ?? 0) + Math.trunc((c.pan - 64) / 4)));

export { SoundSequencer, SoundSequencerSnapshot, SoundTone, SoundBank };
