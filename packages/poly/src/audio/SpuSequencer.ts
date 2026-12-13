// Plays SpuSongs on a VirtualSpu, as the era's sound libraries played sequenced music: a
// tick clock driven by the tempo, 16 channels with a program, volume, expression, pan and
// pitch bend, and notes keyed on the unit's voices through a bank's tones. Its state is
// plain data counted in ticks and frames, so it belongs in the game state beside the
// unit's: snapshots, hashes and replays cover it.
//
// - load(name, song, bank): a song and the bank it plays with (content, not state).
// - play(name, o): starts a song from its first tick, keying its first notes this frame;
//   `loop` (default true) plays it again from its loop start (or its start) at its loop
//   end (or its end); `priority` is its voices' priority (default 0), so sound effects
//   played above it take voices from it and the music comes back with its next notes.
// - tick(): once a video frame, after the unit's tick: the clock moves by the frame's
//   time at the current tempo and the events up to it are applied. Events land on frames
//   (a frame is 16.7 ms at 60 a second); the clock keeps the remainder, so the song keeps
//   its tempo over time.
// - stop(): releases every note; the song ends.
//
// Controllers: 7 volume, 10 pan, 11 expression change the sounding notes at once (with
// pitch bend, through VirtualSpu.setVolume / setPitch); 121 resets them, 120 and 123
// release every note on the channel. The others are left out (the sustain pedal among
// them).
import { snapshotVersion } from '@rosie-engine/core';
import { VirtualSpu } from './VirtualSpu.js';
import {
  SpuBank,
  SpuSong,
  SpuSongEvent,
  SpuTone,
  checkBank,
  checkSong,
  songLength,
  tonePitch,
  toneVolume,
} from './SpuSong.js';

const SEQ_CHANNELS = 16,
  SEQ_SNAPSHOT_VERSION = 1;

type SeqChannel = {
  program: number;
  volume: number;
  expression: number;
  pan: number;
  bend: number;
};
// A sounding note: its channel and key, the tone of its program, and the voice playing it
// (`order` tells the voice apart from a later one on the same voice).
type SeqNote = {
  ch: number;
  key: number;
  velocity: number;
  tone: number;
  voice: number;
  order: number;
};
type SpuSequencerSnapshot = {
  version: number;
  song: string | null;
  loop: boolean;
  priority: number;
  tick: number;
  // Microseconds x ticks per quarter of clock not yet turned into a tick.
  rest: number;
  tempo: number;
  next: number; // the index of the next event to apply
  channels: SeqChannel[];
  notes: SeqNote[];
};
type SpuSequencerPlayOptions = { loop?: boolean; priority?: number };

const freshChannel = (): SeqChannel => ({
  program: 0,
  volume: 100,
  expression: 127,
  pan: 64,
  bend: 0,
});

class SpuSequencer {
  // Loaded songs and their banks (content: not in snapshots).
  private readonly songs = new Map<string, { song: SpuSong; bank: SpuBank }>();
  private s: SpuSequencerSnapshot = {
    version: SEQ_SNAPSHOT_VERSION,
    song: null,
    loop: false,
    priority: 0,
    tick: 0,
    rest: 0,
    tempo: 500000,
    next: 0,
    channels: Array.from({ length: SEQ_CHANNELS }, freshChannel),
    notes: [],
  };

  constructor(readonly spu: VirtualSpu) {}

  // The song playing, or null.
  get song(): string | null {
    return this.s.song;
  }
  // The song's clock, in ticks.
  get position(): number {
    return this.s.tick;
  }

  load(name: string, song: SpuSong, bank: SpuBank): void {
    if (this.songs.has(name)) throw new RangeError(`song ${name} is already loaded`);
    checkSong(song);
    checkBank(bank, (sound) => this.spu.sounds.has(sound));
    this.songs.set(name, { song, bank });
  }

  play(name: string, o: SpuSequencerPlayOptions = {}): void {
    const loaded = this.songs.get(name);
    if (!loaded) throw new RangeError(`no song ${name}`);
    const priority = o.priority ?? 0;
    if (!Number.isInteger(priority)) throw new RangeError(`song priority ${priority}`);
    this.stop();
    Object.assign(this.s, {
      song: name,
      loop: o.loop ?? true,
      priority,
      tick: 0,
      rest: 0,
      tempo: loaded.song.tempo,
      next: 0,
      channels: Array.from({ length: SEQ_CHANNELS }, freshChannel),
    });
    this.apply();
  }

  stop(): void {
    for (const n of this.s.notes) if (this.sounding(n)) this.spu.keyOff(n.voice);
    this.s.notes = [];
    this.s.song = null;
  }

  tick(): void {
    const s = this.s;
    s.notes = s.notes.filter((n) => this.sounding(n));
    if (!s.song) return;
    const { song } = this.songs.get(s.song)!;
    s.rest += song.resolution * 1000000;
    const per = s.tempo * this.spu.fps,
      ticks = Math.floor(s.rest / per);
    s.rest -= ticks * per;
    s.tick += ticks;
    this.apply();
  }

  // Applies the events up to the clock. A looping song applies those before its loop end
  // and then goes round, releasing its notes; any other ends after its last tick.
  private apply(): void {
    const s = this.s;
    for (;;) {
      const { song, bank } = this.songs.get(s.song!)!,
        ev = song.events,
        start = song.loop?.start ?? 0,
        end = s.loop ? (song.loop?.end ?? songLength(song)) : songLength(song);
      while (s.next < ev.length && ev[s.next]!.at <= s.tick && (!s.loop || ev[s.next]!.at < end))
        this.event(ev[s.next++]!, bank);
      if (s.tick < end) return;
      if (!s.loop || end <= start) return this.stop();
      this.release(() => true);
      s.tick = start + ((s.tick - end) % (end - start));
      const first = ev.findIndex((e) => e.at >= start);
      s.next = first < 0 ? ev.length : first;
    }
  }

  private event(e: SpuSongEvent, bank: SpuBank): void {
    if (e.type === 'tempo') {
      this.s.tempo = e.tempo;
      return;
    }
    const c = this.s.channels[e.ch]!;
    if (e.type === 'on' && e.velocity > 0) this.noteOn(e.ch, e.key, e.velocity, bank);
    else if (e.type === 'on' || e.type === 'off')
      this.release((n) => n.ch === e.ch && n.key === e.key);
    else if (e.type === 'program') c.program = e.program;
    else if (e.type === 'bend') {
      c.bend = e.value;
      this.retune(e.ch, bank);
    } else this.control(e.ch, e.control, e.value, bank);
  }

  private control(ch: number, control: number, value: number, bank: SpuBank): void {
    const c = this.s.channels[ch]!;
    if (control === 7) c.volume = value;
    else if (control === 10) c.pan = value;
    else if (control === 11) c.expression = value;
    else if (control === 121) Object.assign(c, { ...freshChannel(), program: c.program });
    else if (control === 120 || control === 123) return this.release((n) => n.ch === ch);
    else return;
    this.retune(ch, bank);
  }

  // Keys on every tone of the channel's program that covers the key.
  private noteOn(ch: number, key: number, velocity: number, bank: SpuBank): void {
    const c = this.s.channels[ch]!;
    (bank[c.program] ?? []).forEach((t, tone) => {
      if (key < (t.keyLow ?? 0) || key > (t.keyHigh ?? 127)) return;
      const voice = this.spu.play(t.sound, {
        pitch: tonePitch(t, key, c.bend),
        volume: toneVolume(t, velocity, c.volume, c.expression, c.pan),
        adsr: t.adsr,
        reverb: t.reverb,
        priority: this.s.priority,
      });
      if (voice >= 0)
        this.s.notes.push({ ch, key, velocity, tone, voice, order: this.spu.voices[voice]!.order });
    });
  }

  // Sets the pitch and volume of the channel's sounding notes from its controllers.
  private retune(ch: number, bank: SpuBank): void {
    const c = this.s.channels[ch]!;
    for (const n of this.s.notes) {
      if (n.ch !== ch || !this.sounding(n)) continue;
      const t: SpuTone | undefined = bank[c.program]?.[n.tone];
      if (!t || t.sound !== this.spu.voices[n.voice]!.sound) continue; // program changed since
      this.spu.setPitch(n.voice, tonePitch(t, n.key, c.bend));
      this.spu.setVolume(n.voice, toneVolume(t, n.velocity, c.volume, c.expression, c.pan));
    }
  }

  // Releases the notes that `which` picks.
  private release(which: (n: SeqNote) => boolean): void {
    this.s.notes = this.s.notes.filter((n) => {
      if (!which(n)) return true;
      if (this.sounding(n)) this.spu.keyOff(n.voice);
      return false;
    });
  }

  // True while the note's voice still plays it (not taken by another sound, not ended).
  private sounding(n: SeqNote): boolean {
    return this.spu.voices[n.voice]?.order === n.order;
  }

  snapshot(): SpuSequencerSnapshot {
    return structuredClone(this.s);
  }
  restore(data: unknown): void {
    snapshotVersion(data, SEQ_SNAPSHOT_VERSION, 'sequencer');
    const s = structuredClone(data) as SpuSequencerSnapshot;
    if (s.song !== null && !this.songs.has(s.song))
      throw new RangeError(`sequencer snapshot: no song ${s.song}`);
    if (!Array.isArray(s.channels) || s.channels.length !== SEQ_CHANNELS || !Array.isArray(s.notes))
      throw new RangeError('sequencer snapshot channels');
    this.s = { ...s, version: SEQ_SNAPSHOT_VERSION };
  }
}

export { SpuSequencer, SpuSequencerSnapshot, SpuSequencerPlayOptions, SEQ_CHANNELS };
