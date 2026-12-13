// Plays SnesSong data on a SnesDsp: loads the instruments into audio RAM, then once per
// video frame keys voices on and off and sets their pitch, volume and envelope.
//
// Music and one sound effect share the eight voices. The voices a sound effect owns
// (`owned`, from VirtualSnesAudio's mutedChannels) take no music notes; the effect's notes
// play on them, and music comes back with its next note.
import { SnesDsp } from './SnesDsp.js';
import { adsrBytes } from './SnesDspEnvelope.js';
import { SnesSong, SnesSongNote, SnesAramLayout, notePitch } from './SnesSong.js';

// Note on / off events of a song by song frame.
type FrameEvents = { on: SnesSongNote[]; off: SnesSongNote[] };

function eventsOf(song: SnesSong): Map<number, FrameEvents> {
  const m = new Map<number, FrameEvents>();
  const at = (f: number) => {
    let e = m.get(f);
    if (!e) m.set(f, (e = { on: [], off: [] }));
    return e;
  };
  for (const n of song.notes) {
    if (!Number.isInteger(n.voice) || n.voice < 0 || n.voice > 7)
      throw new RangeError(`note voice ${n.voice}`);
    if (!song.instruments[n.instrument]) throw new RangeError(`no instrument ${n.instrument}`);
    at(n.at).on.push(n);
    at(n.at + n.length).off.push(n);
  }
  return m;
}

class SnesSequencer {
  private readonly events = new WeakMap<SnesSong, Map<number, FrameEvents>>();
  // The note each voice plays (to key off only that note), music or effect.
  private readonly playing: (SnesSongNote | null)[] = new Array(8).fill(null);

  constructor(
    private readonly dsp: SnesDsp,
    private readonly layout: SnesAramLayout,
    private readonly instruments: ReadonlyMap<string, SnesSong['instruments'][string]>,
  ) {}

  // Writes every instrument and the directory into audio RAM.
  load(): void {
    const dsp = this.dsp;
    dsp.dir = this.layout.dirPage;
    for (const [name, s] of this.layout.samples) {
      dsp.writeAram(s.start, this.instruments.get(name)!.brr);
      dsp.setSample(s.number, s.start, s.loop);
    }
  }

  // Echo and volume settings of a song.
  setUp(song: SnesSong): void {
    const dsp = this.dsp,
      e = song.echo;
    dsp.mainLeft = dsp.mainRight = song.mainVolume ?? 127;
    dsp.echoOn = e ? (song.echoVoices ?? 0xff) : 0;
    Object.assign(dsp.echo.regs, {
      start: this.layout.echoPage,
      delay: e?.delay ?? 0,
      feedback: e?.feedback ?? 0,
      volLeft: e?.volLeft ?? 0,
      volRight: e?.volRight ?? 0,
      fir: e?.fir ? [...e.fir] : [127, 0, 0, 0, 0, 0, 0, 0],
      write: !!e,
    });
  }

  // Applies song frame `frame` of `song` (-1: none), leaving out the voices in `skip`.
  // `restart`: the song just looped or started: its voices are keyed off first.
  frame(song: SnesSong, frame: number, skip: number, restart = false): void {
    if (frame < 0) return;
    let ev = this.events.get(song);
    if (!ev) this.events.set(song, (ev = eventsOf(song)));
    if (restart) this.stop(song, skip);
    const e = ev.get(frame);
    if (!e) return;
    for (const n of e.off)
      if (this.playing[n.voice] === n && !(skip & (1 << n.voice))) {
        this.dsp.keyOff(1 << n.voice);
        this.playing[n.voice] = null;
      }
    for (const n of e.on) if (!(skip & (1 << n.voice))) this.noteOn(n);
  }

  // Keys off the voices playing notes of `song` (all but `skip`).
  stop(song: SnesSong, skip = 0): void {
    for (let v = 0; v < 8; v++) {
      const n = this.playing[v];
      if (n && !(skip & (1 << v)) && song.notes.includes(n)) {
        this.dsp.keyOff(1 << v);
        this.playing[v] = null;
      }
    }
  }

  private noteOn(n: SnesSongNote): void {
    const ins = this.instruments.get(n.instrument)!;
    const v = this.dsp.voices[n.voice]!.regs;
    const vol = n.volume ?? 100,
      pan = n.pan ?? 0;
    v.volLeft = (vol * Math.min(64, 64 - pan)) >> 6;
    v.volRight = (vol * Math.min(64, 64 + pan)) >> 6;
    v.pitch = notePitch(ins.root ?? 0x1000, n.note ?? 0);
    v.sample = this.layout.samples.get(n.instrument)!.number;
    if (ins.adsr || ins.gain === undefined)
      [v.adsr1, v.adsr2] = adsrBytes(
        ins.adsr ?? { attack: 15, decay: 0, sustainLevel: 7, sustainRate: 0 },
      );
    else {
      v.adsr1 = 0;
      v.gain = ins.gain;
    }
    this.dsp.keyOn(1 << n.voice);
    this.playing[n.voice] = n;
  }

  // The voices' notes, for checkpoints.
  get notes(): readonly (SnesSongNote | null)[] {
    return this.playing;
  }
  setNotes(notes: readonly (SnesSongNote | null)[]): void {
    for (let v = 0; v < 8; v++) this.playing[v] = notes[v] ?? null;
  }
}

export { SnesSequencer };
