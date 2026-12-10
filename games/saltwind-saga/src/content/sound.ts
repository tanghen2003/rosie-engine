// Music and sound effects of Saltwind Saga as data (original compositions). Plain shapes; the
// host hands them to a chip sink (@rosie-engine/web ChipAudioSink), which gives every note an
// exponential decay, so held notes are re-struck softly and pads are re-triggered.
//
// Melodies are written as token strings, one token per melody step: a note name ("F#5",
// "Bb4"), "-" to hold the previous note, "." for a rest; "|" separates bars (each bar is
// checked for length when the module loads). Chords are written one bar per word; "D,G"
// splits a bar in two halves, "A/C#" puts C# in the bass.
//
//   title    D major, 4/4, 92 BPM    32 bars   sea-wind overture
//   village  G major, 6/8, ~71 BPM   32 bars   lilting folk tune
//   field    A major, 4/4, 132 BPM   32 bars   travelling march
//   shrine   D dorian, 4/4, 67 BPM   24 bars   echoing, sparse, bronze bell tolls
//   battle   E minor, 4/4, 152 BPM   32 bars   bass ostinato, noise drums
//   boss     C minor, 4/4, 138 BPM   32 bars   3+3+2 syncopation, Neapolitan Db
//   victory  F major, 120 BPM        jingle + 8 bars calm tune
//   gameover G minor, 3/4, ~71 BPM   16 bars
//   ending   Eb major, 4/4, 76 BPM   24 bars

type Wave = 'square' | 'triangle' | 'sawtooth' | 'sine' | 'noise';
type Note = {
  wave: Wave;
  freq?: number;
  to?: number;
  at?: number;
  duration: number;
  volume: number;
};
type Song = { stepSeconds: number; steps: number; notesAt(step: number): Note[] };
type SongName =
  'title' | 'village' | 'field' | 'shrine' | 'battle' | 'boss' | 'victory' | 'gameover' | 'ending';
type SfxName =
  | 'cursor'
  | 'confirm'
  | 'cancel'
  | 'buzzer'
  | 'step'
  | 'door'
  | 'chest'
  | 'encounter'
  | 'slash'
  | 'hit'
  | 'crit'
  | 'miss'
  | 'fire'
  | 'frost'
  | 'heal'
  | 'enemyDie'
  | 'partyDown'
  | 'levelUp'
  | 'inn'
  | 'bell'
  | 'flee';

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// ---------------------------------------------------------------------------------------
// Notation helpers

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const acc = (s: string | undefined) => (s === '#' ? 1 : s === 'b' ? -1 : 0);

function midiOf(name: string): number {
  const r = /^([A-G])(#|b)?(\d)$/.exec(name);
  if (!r) throw new Error(`sound: bad note ${name}`);
  return 12 * (Number(r[3]) + 1) + PC[r[1]!]! + acc(r[2]);
}

type Ev = { m: number; len: number };

// One entry per token: the note starting there (with its length in tokens) or null.
function parseLine(src: string, perBar: number): (Ev | null)[] {
  const out: (Ev | null)[] = [];
  let last: Ev | null = null;
  for (const bar of src.split('|')) {
    const toks = bar.trim().split(/\s+/).filter(Boolean);
    if (toks.length !== perBar) throw new Error(`sound: bar of ${toks.length} tokens: ${bar}`);
    for (const t of toks) {
      if (t === '-') {
        if (last) last.len++;
        out.push(null);
      } else if (t === '.') {
        last = null;
        out.push(null);
      } else {
        last = { m: midiOf(t), len: 1 };
        out.push(last);
      }
    }
  }
  return out;
}

type Chord = { root: number; bass: number; tones: number[] };
const QUALITY: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  M7: [0, 4, 7, 11],
  sus4: [0, 5, 7],
};

function chordOf(sym: string): Chord {
  const r = /^([A-G])(#|b)?(m7|M7|m|7|sus4)?(?:\/([A-G])(#|b)?)?$/.exec(sym);
  if (!r) throw new Error(`sound: bad chord ${sym}`);
  const root = (PC[r[1]!]! + acc(r[2]) + 12) % 12;
  const bass = r[4] ? (PC[r[4]]! + acc(r[5]) + 12) % 12 : root;
  return { root, bass, tones: QUALITY[r[3] ?? '']! };
}

// One entry per bar; a bar holds one chord or two (each half a bar).
const chordBars = (src: string): Chord[][] =>
  src
    .trim()
    .split(/\s+/)
    .map((bar) => bar.split(',').map(chordOf));

// Lowest midi note >= lo with pitch class pc.
const above = (pc: number, lo: number) => lo + ((((pc - lo) % 12) + 12) % 12);
// k-th chord tone counted up from the root placed at or above lo (k past the top wraps up).
const ct = (c: Chord, k: number, lo: number) => {
  const n = c.tones.length;
  return above(c.root, lo) + c.tones[((k % n) + n) % n]! + 12 * Math.floor(k / n);
};

type Add = (k: number, n: Note) => void; // k: steps after the note's own step
type Voice = (m: number, lenSteps: number, add: Add) => void;

// A melodic voice. Long notes are softly re-struck every `restrike` steps so they seem held;
// `echo` adds two fading repeats that many seconds apart.
function lead(
  wave: Wave,
  volume: number,
  step: number,
  o: { oct?: number; restrike?: number; hold?: number; echo?: number; max?: number } = {},
): Voice {
  return (m, len, add) => {
    const freq = hz(m + 12 * (o.oct ?? 0));
    const duration = Math.min(len * step * (o.hold ?? 1.15), o.max ?? 2.2);
    add(0, { wave, freq, duration, volume });
    const every = o.restrike ?? 0;
    if (every > 0)
      for (let k = every, j = 0; k < len; k += every, j++)
        add(k, {
          wave,
          freq,
          duration: Math.min((len - k) * step * 1.1, 1.6),
          volume: volume * 0.42 * 0.8 ** j,
        });
    if (o.echo)
      for (const [d, g] of [
        [o.echo, 0.35],
        [2 * o.echo, 0.13],
      ] as const)
        add(0, { wave, freq, at: d, duration: Math.min(duration, 1.4), volume: volume * g });
  };
}

class Score {
  readonly S: Note[][];
  constructor(
    readonly step: number,
    readonly steps: number,
  ) {
    this.S = Array.from({ length: steps }, () => []);
  }
  add(i: number, n: Note) {
    this.S[((i % this.steps) + this.steps) % this.steps]!.push(n);
  }
  // Places a melody line starting at step `offset`, each token lasting tokenSteps steps.
  line(src: string, perBar: number, tokenSteps: number, offset: number, voice: Voice) {
    parseLine(src, perBar).forEach((e, t) => {
      if (!e) return;
      const i0 = offset + t * tokenSteps;
      voice(e.m, e.len * tokenSteps, (k, n) => this.add(i0 + k, n));
    });
  }
  song(): Song {
    const S = this.S;
    return { stepSeconds: this.step, steps: this.steps, notesAt: (i) => S[i % S.length]! };
  }
}

// The chord sounding at step i, with bars of barSteps steps.
function chordAt(bars: Chord[][], barSteps: number, i: number): Chord {
  const bar = bars[Math.floor(i / barSteps) % bars.length]!;
  return bar[Math.floor(((i % barSteps) * bar.length) / barSteps)]!;
}
// True at the first step of each chord.
function chordStart(bars: Chord[][], barSteps: number, i: number): boolean {
  const bar = bars[Math.floor(i / barSteps) % bars.length]!;
  return (i % barSteps) % (barSteps / bar.length) === 0;
}

const nz = (volume: number, duration: number, at?: number): Note =>
  at === undefined ? { wave: 'noise', duration, volume } : { wave: 'noise', duration, volume, at };
const tone = (wave: Wave, midi: number, volume: number, duration: number, at?: number): Note =>
  at === undefined
    ? { wave, freq: hz(midi), duration, volume }
    : { wave, freq: hz(midi), duration, volume, at };

// ---------------------------------------------------------------------------------------
// title: D major, 92 BPM, eighth-note steps. A A' B A'.

function title(): Song {
  const step = 60 / 92 / 2;
  const A =
    'F#5 - - - E5 F#5 A5 - | E5 - - - C#5 - A4 - | B4 - D5 - F#5 - B5 - | A5 - G5 - - - D5 - |' +
    'G5 - - F#5 E5 - B4 - | C#5 - E5 - A5 - G5 - | F#5 - - D5 B4 - D5 - | E5 - - - - - . .';
  const A2 =
    'F#5 - - - E5 F#5 A5 - | E5 - - - C#5 - A4 - | B4 - D5 - F#5 - B5 - | D6 - - C#6 B5 - A5 - |' +
    'B5 - - - G5 - D5 - | A5 - - - F#5 - D5 - | E5 - G5 - C#5 - E5 - | D5 - - - - - . .';
  const B =
    'D5 - F#5 - B5 - - A5 | B5 - - G5 D5 - B4 - | A4 - D5 - F#5 - A5 - | G5 - - E5 C#5 - - . |' +
    'D5 - F#5 - B5 - C#6 - | D6 - - B5 G5 - D5 - | E5 - G5 - B5 - - A5 | A5 - - - - - . .';
  const cA = 'D A/C# Bm G Em A D,G A';
  const cA2 = 'D A/C# Bm Bm/A G D/F# Em,A D';
  const cB = 'Bm G D A7 Bm G Em A';
  const bars = chordBars([cA, cA2, cB, cA2].join(' '));
  const sc = new Score(step, bars.length * 8);
  sc.line([A, A2, B, A2].join('|'), 8, 1, 0, lead('square', 0.065, step, { restrike: 2 }));
  // Rolling sixteenth figure (two notes per step) inside one octave and a half.
  const ARP = [0, 2, 4, 2, 1, 3, 5, 3, 2, 4, 3, 1, 0, 2, 1, 3];
  for (let i = 0; i < sc.steps; i++) {
    const c = chordAt(bars, 8, i),
      pos = i % 8,
      bar = Math.floor(i / 8);
    for (let h = 0; h < 2; h++)
      sc.add(i, tone('square', ct(c, ARP[(pos * 2 + h) % 16]!, 55), 0.026, 0.14, h ? step / 2 : 0));
    // Bass: chord bass on each chord change, then octave and fifth.
    const r = above(c.root, 36);
    const b = chordStart(bars, 8, i) ? above(c.bass, 36) : pos % 4 === 2 ? r + 12 : r + 7;
    if (pos % 2 === 0) sc.add(i, tone('triangle', b, 0.2, step * 2));
    // Sine pad on each half bar.
    if (pos % 4 === 0)
      for (let k = 0; k < 3; k++) sc.add(i, tone('sine', ct(c, k, 62), 0.028, step * 4.2));
    // Sea wind: a long, soft noise swell every two bars; light offbeat ticks in B and the last A.
    if (pos === 0 && bar % 2 === 0) sc.add(i, nz(0.03, step * 12));
    if (bar >= 16 && pos % 2 === 1) sc.add(i, nz(0.03, 0.04));
    if (pos === 0 && bar % 8 === 0) sc.add(i, nz(0.07, 0.9));
  }
  return sc.song();
}

// ---------------------------------------------------------------------------------------
// village: G major, 6/8, six eighth-note steps per bar. A B A(+low double) B'.

function village(): Song {
  const step = 0.28;
  const A =
    'D5 - G5 B5 - A5 | G5 - E5 C5 - E5 | D5 - B4 G4 - B4 | A4 - - D5 - C5 |' +
    'B4 - D5 G5 - B5 | C6 - - G5 - E5 | A5 - E5 F#5 - A5 | G5 - - - . .';
  const Bh =
    'B5 - G5 E5 - G5 | E5 - C5 G4 - C5 | D5 - B4 D5 - G5 | F#5 - - A5 - - |' +
    'G5 - E5 B4 - E5 | C5 - E5 A5 - C6 |';
  const B = Bh + 'B5 - A5 F#5 - D5 | A4 - - C5 - -';
  const B2 = Bh + 'B5 - A5 F#5 - A5 | G5 - - - . .';
  const cA = 'G C G D7 G C Am,D G';
  const cB = 'Em C G D Em Am D D7';
  const cB2 = 'Em C G D Em Am D G';
  const bars = chordBars([cA, cB, cA, cB2].join(' '));
  const sc = new Score(step, bars.length * 6);
  sc.line([A, B, A, B2].join('|'), 6, 1, 0, lead('square', 0.06, step, { restrike: 2 }));
  // Second time through A: a warm sine an octave below.
  sc.line(A, 6, 1, 16 * 6, lead('sine', 0.04, step, { oct: -1, hold: 1.4 }));
  const ARP = [-1, 1, 2, -1, 3, 2];
  for (let i = 0; i < sc.steps; i++) {
    const c = chordAt(bars, 6, i),
      pos = i % 6;
    if (pos === 0) sc.add(i, tone('triangle', above(c.bass, 38), 0.2, step * 3));
    if (pos === 3) sc.add(i, tone('triangle', above(c.root, 38) + 7, 0.17, step * 3));
    if (ARP[pos]! >= 0) sc.add(i, tone('square', ct(c, ARP[pos]!, 55), 0.024, step * 0.9));
    if (pos === 0) sc.add(i, nz(0.05, 0.03));
    if (pos === 3) sc.add(i, nz(0.035, 0.03));
    if (pos === 5) sc.add(i, nz(0.02, 0.05));
  }
  return sc.song();
}

// ---------------------------------------------------------------------------------------
// field: A major, 132 BPM, eighth-note steps, march bass. A A' B A'.

function field(): Song {
  const step = 60 / 132 / 2;
  const A =
    'E5 - - A4 C#5 - E5 - | B4 - - G#4 B4 - E5 - | C#5 - A4 - F#5 - E5 - | D5 - - - F#5 - A5 - |' +
    'A5 - - G#5 A5 - E5 - | F#5 - - E5 D5 - A4 - | B4 - C#5 D5 E5 - G#5 - | B5 - - - E5 - . .';
  const A2 =
    'E5 - - A4 C#5 - E5 - | B4 - - G#4 B4 - E5 - | C#5 - A4 - F#5 - A5 - | G#5 - - E5 C#5 - G#4 - |' +
    'A4 - D5 - F#5 - A5 - | E5 - - C#5 A4 - C#5 - | D5 - F#5 - E5 - G#5 - | A5 - - - - - . .';
  const B =
    'F#5 - - D5 A4 - D5 - | E5 - - B4 G#4 - B4 - | E5 - - C#5 G#4 - C#5 - | F#5 - E5 - C#5 - A4 - |' +
    'B4 - D5 - F#5 - B5 - | G#5 - - - E5 - B4 - | A5 - - F#5 D5 - F#5 - | G#5 - - - D5 - B4 -';
  const cA = 'A E/G# F#m D A D E E';
  const cA2 = 'A E/G# F#m C#m D A/C# Bm,E A';
  const cB = 'D E C#m F#m Bm E D E7';
  const bars = chordBars([cA, cA2, cB, cA2].join(' '));
  const sc = new Score(step, bars.length * 8);
  sc.line([A, A2, B, A2].join('|'), 8, 1, 0, lead('square', 0.065, step, { restrike: 2 }));
  for (let i = 0; i < sc.steps; i++) {
    const c = chordAt(bars, 8, i),
      pos = i % 8,
      bar = Math.floor(i / 8);
    const r = above(c.root, 40);
    // March: bass, fifth below, root, fifth below, on the beats.
    if (pos % 2 === 0) {
      const b = chordStart(bars, 8, i) ? above(c.bass, 40) : pos % 4 === 0 ? r : r - 5;
      sc.add(i, tone('triangle', b, 0.22, step * 1.8));
    } else {
      // Off-beat "pah" dyad.
      sc.add(i, tone('sawtooth', ct(c, 1, 60), 0.022, step * 0.8));
      sc.add(i, tone('sawtooth', ct(c, 2, 60), 0.022, step * 0.8));
    }
    // Snare on 2 and 4, hats between, a roll at the end of each eight-bar phrase.
    if (bar % 8 === 7 && pos >= 4) {
      sc.add(i, nz(0.07, 0.07));
      sc.add(i, nz(0.05, 0.06, step / 2));
    } else if (pos === 2 || pos === 6) sc.add(i, nz(0.09, 0.1));
    else if (pos % 2 === 1) sc.add(i, nz(0.03, 0.03));
  }
  return sc.song();
}

// ---------------------------------------------------------------------------------------
// shrine: D dorian, 67 BPM, eighth-note steps. A B C (C starts with only drone and bells).

function shrineBell(sc: Score, i: number, midi: number) {
  const f = hz(midi);
  sc.add(i, { wave: 'triangle', freq: f / 2, duration: 4, volume: 0.07 });
  sc.add(i, { wave: 'sine', freq: f, duration: 3.4, volume: 0.045 });
  sc.add(i, { wave: 'sine', freq: f * 1.19, duration: 2.4, volume: 0.02 });
  sc.add(i, { wave: 'sine', freq: f * 2.01, duration: 2.8, volume: 0.022 });
  sc.add(i, { wave: 'sine', freq: f * 2.98, duration: 1.2, volume: 0.01 });
}

function shrine(): Song {
  const step = 0.45;
  const Ah = 'A4 - - - D5 - E5 - | B4 - - - G4 - - . | F4 - A4 - D5 - E5 - | C5 - - - - - . . |';
  const Ab = 'D5 - - - F5 - - . | E5 - - D5 B4 - - . | C5 - E5 - G5 - - . | F5 - E5 - D5 - - -';
  const B =
    'C6 - - - A5 - - . | G5 - - - E5 - - . | D5 - - - B4 - D5 - | A4 - - - - - . . |' +
    'C5 - - - F5 - A5 - | G5 - - - B4 - E5 - | E5 - C5 - D5 - B4 - | A4 - - - - - . .';
  const rest = '. . . . . . . . |';
  const cA = 'Dm G/D Dm Am Dm G/D C Dm';
  const cB = 'F C G Dm F Em Am,G Am';
  const cC = 'Dm C Dm Am Dm G/D C Dm';
  const bars = chordBars([cA, cB, cC].join(' '));
  const sc = new Score(step, bars.length * 8);
  sc.line(
    [Ah + Ab, B, rest.repeat(4) + Ab].join('|'),
    8,
    1,
    0,
    lead('square', 0.045, step, { hold: 1.4, echo: 0.34, restrike: 4 }),
  );
  for (let i = 0; i < sc.steps; i++) {
    const c = chordAt(bars, 8, i),
      pos = i % 8,
      bar = Math.floor(i / 8);
    if (pos === 0) sc.add(i, tone('triangle', 38, 0.15, 3.4)); // D2 drone
    if (pos === 4) sc.add(i, tone('triangle', above(c.root, 38), 0.11, 1.8));
    if (pos === 0 || pos === 4)
      for (let k = 0; k < 3; k++) {
        sc.add(i, tone('sine', ct(c, k, 57), 0.022, 2.0));
        sc.add(i, tone('sine', ct(c, k, 57), 0.008, 1.6, 0.34));
      }
    // The drowned bell tolls every four bars (low D, or A on the way back up).
    if (pos === 0 && bar % 4 === 0) shrineBell(sc, i, bar % 8 === 4 ? 45 : 50);
    // Water drips on a fixed, irregular pattern.
    if ((i * 37) % 23 === 5)
      sc.add(i, { wave: 'sine', freq: 2400, to: 1300, at: 0.17, duration: 0.09, volume: 0.025 });
  }
  return sc.song();
}

// ---------------------------------------------------------------------------------------
// battle: E minor, 152 BPM, sixteenth-note steps; the melody is written in eighths.

function battle(): Song {
  const step = 60 / 152 / 4;
  const Ah =
    'E5 - B4 - E5 F#5 G5 A5 | B5 - - - A5 G5 F#5 G5 | E5 - - - C5 - E5 G5 | F#5 - - E5 D5 - A4 - |' +
    'E5 - B4 - E5 F#5 G5 A5 | B5 - - - D6 C6 B5 A5 |';
  const A = Ah + 'G5 - E5 C5 F#5 - A5 - | B5 - - - D#5 - F#5 -';
  const A2 = Ah + 'C6 - B5 G5 A5 - F#5 D5 | E5 - - - - - . .';
  const Bh =
    'C6 - - B5 A5 - E5 - | G5 - - F#5 E5 - B4 - | A4 - C5 - E5 - A5 - | F#5 - - - D#5 - B4 - |' +
    'E5 - G5 - C6 - - - | B5 - - A5 G5 - D5 - | E5 - A5 - C6 - B5 A5 |';
  const B = Bh + 'B5 - A5 - F#5 - D#5 -';
  const B2 = Bh + 'B5 - - - - - . .';
  const cA = 'Em Em C D Em Em C,D B';
  const cA2 = 'Em Em C D Em Em C,D Em';
  const cB = 'Am Em Am B C G Am B7';
  const cB2 = 'Am Em Am B C G Am B';
  const bars = chordBars([cA, cA2, cB, cB2].join(' '));
  const sc = new Score(step, bars.length * 16);
  const mel = [A, A2, B, B2].join('|');
  sc.line(mel, 8, 2, 0, lead('square', 0.065, step, { restrike: 4, hold: 1.05 }));
  sc.line(mel, 8, 2, 0, lead('sawtooth', 0.02, step, { oct: -1, hold: 1.0 }));
  // Ostinato on root, fifth and octave (null = rest).
  const OST = [0, null, 0, 12, 0, null, 7, 12, 0, null, 0, 12, 7, null, 12, 7];
  for (let i = 0; i < sc.steps; i++) {
    const c = chordAt(bars, 16, i),
      pos = i % 16,
      bar = Math.floor(i / 16);
    const o = OST[pos];
    if (o !== null && o !== undefined)
      sc.add(i, tone('triangle', above(c.root, 40) + o, 0.22, step * 0.95));
    if (pos % 4 === 2) {
      sc.add(i, tone('square', ct(c, 1, 64), 0.022, step * 1.2));
      sc.add(i, tone('square', ct(c, 2, 64), 0.022, step * 1.2));
    }
    const fill = bar % 8 === 7 && pos >= 8;
    if (fill) {
      if (pos % 2 === 0 || pos >= 12) sc.add(i, nz(0.1, 0.07));
    } else {
      if (pos === 0 || pos === 8 || pos === 10) {
        sc.add(i, nz(0.08, 0.04));
        sc.add(i, { wave: 'triangle', freq: 150, to: 50, duration: 0.08, volume: 0.12 });
      }
      if (pos === 4 || pos === 12) sc.add(i, nz(0.12, 0.11));
      if (pos % 2 === 0 && pos % 4 !== 0) sc.add(i, nz(0.035, 0.025));
      if (bar >= 16 && pos % 2 === 1) sc.add(i, nz(0.02, 0.02));
    }
  }
  return sc.song();
}

// ---------------------------------------------------------------------------------------
// boss: C minor, 138 BPM, sixteenth-note steps, 3+3+2 accents. A B A B.

function boss(): Song {
  const step = 60 / 138 / 4;
  const A =
    'C5 - - Eb5 - - G5 - | G5 - - F5 - - Eb5 D5 | C5 - - Eb5 - - Ab5 - | F5 - - D5 - - Bb4 - |' +
    'C6 - - Bb5 - - G5 - | Ab5 - - G5 - - Eb5 F5 | F5 - - Ab5 - - Db6 - | B5 - - G5 - - F5 D5';
  const B =
    'F5 - - Ab5 - - C6 - | Db6 - - C6 - - Ab5 - | C6 - - Bb5 - - Ab5 Eb5 | G5 - - - Bb5 - - - |' +
    'Ab5 - - G5 - - F5 C5 | Db5 - - F5 - - Ab5 - | D6 - - - Bb5 - F5 - | G5 - - B5 - - D6 -';
  const cA = 'Cm Cm Ab Bb Cm Cm Db G7';
  const cB = 'Fm Db Ab Eb Fm Db Bb G';
  const bars = chordBars([cA, cB, cA, cB].join(' '));
  const sc = new Score(step, bars.length * 16);
  const mel = [A, B, A, B].join('|');
  sc.line(mel, 8, 2, 0, lead('square', 0.065, step, { restrike: 4, hold: 1.05 }));
  sc.line(mel, 8, 2, 0, lead('sawtooth', 0.03, step, { oct: -1, hold: 1.0 }));
  // Bass hits grouped 3+3+2 in each half bar.
  const HITS: Record<number, number> = { 0: 0, 3: 0, 6: 12, 8: 0, 11: 7, 14: 12 };
  const GAP: Record<number, number> = { 0: 3, 3: 3, 6: 2, 8: 3, 11: 3, 14: 2 };
  for (let i = 0; i < sc.steps; i++) {
    const c = chordAt(bars, 16, i),
      pos = i % 16,
      bar = Math.floor(i / 16);
    const h = HITS[pos];
    if (h !== undefined) {
      const m = above(c.root, 36) + h;
      sc.add(i, tone('triangle', m, 0.21, step * GAP[pos]! * 0.95));
      sc.add(i, tone('sawtooth', m + 12, 0.03, step * GAP[pos]! * 0.8));
    }
    // Tense tremolo between the chord's third and fifth (second half only).
    if (bar >= 16) sc.add(i, tone('square', ct(c, pos % 2 ? 2 : 1, 60), 0.018, step * 0.9));
    if (pos === 0 || pos === 6 || pos === 8) {
      sc.add(i, nz(0.07, 0.05));
      sc.add(i, { wave: 'triangle', freq: 130, to: 45, duration: 0.1, volume: 0.1 });
    }
    if (pos === 4 || pos === 12) sc.add(i, nz(0.11, 0.1));
    if (pos === 14 && bar % 2 === 1) sc.add(i, nz(0.08, 0.08));
    if (pos % 2 === 1) sc.add(i, nz(bar >= 16 ? 0.03 : 0.02, 0.02));
    if (pos === 0 && bar % 8 === 0) sc.add(i, nz(0.05, 1.0));
  }
  return sc.song();
}

// ---------------------------------------------------------------------------------------
// victory: F major, 120 BPM, sixteenth-note steps. A 3 s jingle (F, Bb, F) then a calm
// eight-bar tune in eighths; the loop plays both.

function victory(): Song {
  const step = 60 / 120 / 4;
  const JINGLE = 'C5 . C5 F5 - - A5 - G5 . A5 Bb5 - - - D6 - C6 - - - - - -';
  const CALM =
    'A5 - G5 F5 C5 - F5 - | D6 - C6 A5 F5 - A5 - | Bb5 - - A5 G5 - F5 - | E5 - G5 - C6 - - - |' +
    'A5 - G5 F5 C5 - F5 - | D6 - C6 A5 F5 - A5 - | Bb5 - D5 - E5 - G5 - | F5 - - - - - . .';
  const bars = chordBars('F Dm Bb C F Dm Gm,C F');
  const J = 24;
  const sc = new Score(step, J + bars.length * 16);
  sc.line(JINGLE, 24, 1, 0, lead('square', 0.07, step, { restrike: 2 }));
  sc.line(CALM, 8, 2, J, lead('square', 0.05, step, { restrike: 4, hold: 1.2 }));
  // Jingle: chord hits on F (0, 3), Bb (12) and the long F (18).
  const F = chordOf('F'),
    Bb = chordOf('Bb');
  for (const [at, c, len] of [
    [0, F, 3],
    [3, F, 9],
    [12, Bb, 6],
    [18, F, 6],
  ] as const) {
    for (let k = 0; k < 3; k++) sc.add(at, tone('sawtooth', ct(c, k, 57), 0.025, step * len));
    sc.add(at, tone('triangle', above(c.root, 41), 0.2, step * len));
    sc.add(at, nz(0.07, 0.06));
  }
  sc.add(18, nz(0.05, 0.9));
  for (let i = J; i < sc.steps; i++) {
    const c = chordAt(bars, 16, i - J),
      pos = (i - J) % 16;
    if (pos % 8 === 0) sc.add(i, tone('triangle', above(c.root, 41), 0.19, step * 6));
    if (pos % 8 === 4) sc.add(i, tone('triangle', above(c.root, 41) + 7, 0.14, step * 4));
    if (pos % 2 === 0)
      sc.add(i, tone('sine', ct(c, [0, 1, 2, 1][(pos / 2) % 4]!, 60), 0.03, step * 2.5));
    if (pos % 4 === 2) sc.add(i, nz(0.02, 0.03));
  }
  return sc.song();
}

// ---------------------------------------------------------------------------------------
// gameover: G minor, 3/4, six eighth-note steps per bar.

function gameover(): Song {
  const step = 0.42;
  const A =
    'D5 - - - Bb4 - | Eb5 - - - Bb4 - | C5 - Eb5 - G5 - | F#5 - - - A4 - |' +
    'G5 - - - D5 - | Bb4 - G4 - Eb5 - | Eb5 - C5 D5 - C5 | Bb4 - A4 G4 - -';
  const B =
    'G5 - - F5 - Eb5 | D5 - - - F5 - | Eb5 - - D5 - C5 | D5 - - - Bb4 - |' +
    'Bb4 - - C5 - Eb5 | G5 - - - Eb5 - | A4 - - F#4 - A4 | C5 - A4 F#4 - -';
  const bars = chordBars('Gm Eb Cm D Gm Eb Cm,D Gm Eb Bb Cm Gm Eb Cm D D7');
  const sc = new Score(step, bars.length * 6);
  const mel = [A, B].join('|');
  sc.line(mel, 6, 1, 0, lead('square', 0.05, step, { restrike: 2, hold: 1.3 }));
  sc.line(mel, 6, 1, 0, lead('sine', 0.03, step, { oct: -1, hold: 1.4 }));
  const ARP = [0, 1, 2, 1, 2, 1];
  for (let i = 0; i < sc.steps; i++) {
    const c = chordAt(bars, 6, i),
      pos = i % 6;
    if (chordStart(bars, 6, i)) sc.add(i, tone('triangle', above(c.bass, 38), 0.19, step * 3.5));
    if (pos === 4 && chordAt(bars, 6, i - 4) === c)
      sc.add(i, tone('triangle', above(c.root, 38) + 7, 0.12, step * 2));
    sc.add(i, tone('sine', ct(c, ARP[pos]!, 55), 0.028, step * 1.8));
  }
  return sc.song();
}

// ---------------------------------------------------------------------------------------
// ending: Eb major, 76 BPM, eighth-note steps. A B A (second A with a low double).

function ending(): Song {
  const step = 60 / 76 / 2;
  const A =
    'G5 - - - F5 Eb5 Bb4 - | F5 - - - D5 - Bb4 - | Eb5 - - - G5 - C6 - | C6 - - Bb5 Ab5 - Eb5 - |' +
    'Bb5 - - G5 Eb5 - G5 - | C6 - - - Ab5 - Eb5 - | F5 - Ab5 - F5 - D5 - | Eb5 - - - - - . .';
  const B =
    'Eb5 - G5 - C6 - - Bb5 | Ab5 - - - Eb5 - C5 - | G5 - - F5 Eb5 - Bb4 - | D5 - - - F5 - - - |' +
    'G5 - - - C6 - Bb5 - | Ab5 - - G5 - - Eb5 - | F5 - - - D5 - F5 - | Ab5 - - - F5 - D5 -';
  const cA = 'Eb Bb/D Cm Ab Eb/G Ab Fm,Bb Eb';
  const cB = 'Cm Ab Eb Bb Cm Ab Bb Bb7';
  const bars = chordBars([cA, cB, cA].join(' '));
  const sc = new Score(step, bars.length * 8);
  sc.line([A, B, A].join('|'), 8, 1, 0, lead('square', 0.055, step, { restrike: 2, hold: 1.25 }));
  sc.line(A, 8, 1, 16 * 8, lead('sine', 0.035, step, { oct: -1, hold: 1.4 }));
  const ARP = [0, 1, 2, 3, 4, 3, 2, 1, 0, 2, 1, 3, 2, 4, 3, 2];
  for (let i = 0; i < sc.steps; i++) {
    const c = chordAt(bars, 8, i),
      pos = i % 8,
      bar = Math.floor(i / 8);
    for (let h = 0; h < 2; h++)
      sc.add(
        i,
        tone('sine', ct(c, ARP[(pos * 2 + h) % 16]!, 51), 0.03, step * 0.9, h ? step / 2 : 0),
      );
    if (chordStart(bars, 8, i)) sc.add(i, tone('triangle', above(c.bass, 39), 0.19, step * 3.5));
    else if (pos === 4) sc.add(i, tone('triangle', above(c.root, 39) + 7, 0.13, step * 3));
    if (pos === 0 && bar % 2 === 0) sc.add(i, nz(0.022, step * 10));
  }
  return sc.song();
}

const SONGS: Record<SongName, Song> = {
  title: title(),
  village: village(),
  field: field(),
  shrine: shrine(),
  battle: battle(),
  boss: boss(),
  victory: victory(),
  gameover: gameover(),
  ending: ending(),
};

// ---------------------------------------------------------------------------------------
// Sound effects

const sq = (freq: number, duration: number, volume: number, at = 0, to?: number): Note => ({
  wave: 'square',
  freq,
  duration,
  volume,
  ...(at ? { at } : {}),
  ...(to ? { to } : {}),
});
const wave = (
  w: Wave,
  freq: number,
  duration: number,
  volume: number,
  at = 0,
  to?: number,
): Note => ({ ...sq(freq, duration, volume, at, to), wave: w });

// Rising swirl: alternating notes climbing two octaves over a noise whoosh.
function encounterSfx(): Note[] {
  const out: Note[] = [{ wave: 'noise', duration: 0.8, volume: 0.06 }];
  for (let k = 0; k < 14; k++) {
    const f = 220 * 2 ** (k / 6.5) * (k % 2 ? 1.5 : 1);
    out.push(sq(f, 0.07, 0.05, k * 0.05, f * 1.12));
  }
  out.push(wave('sawtooth', 160, 0.8, 0.03, 0, 1100));
  return out;
}

// Deep bronze bell: hum, prime, minor-third tierce, quint, nominal and an upper partial, each
// with its own decay, plus a short strike.
function bellSfx(): Note[] {
  const f = hz(48); // C3
  return [
    { wave: 'noise', duration: 0.04, volume: 0.06 },
    wave('triangle', f / 2, 2.5, 0.16),
    wave('sine', f, 2.3, 0.08),
    wave('sine', f * 1.2, 1.8, 0.04),
    wave('sine', f * 1.5, 1.2, 0.025),
    wave('sine', f * 2, 2.0, 0.05),
    wave('sine', f * 2.012, 2.0, 0.03), // slight beating against the nominal
    wave('sine', f * 2.66, 0.7, 0.02),
  ];
}

const SFX: Record<SfxName, Note[]> = {
  cursor: [sq(1568, 0.045, 0.06)],
  confirm: [sq(988, 0.05, 0.07), sq(1480, 0.09, 0.07, 0.05)],
  cancel: [sq(784, 0.05, 0.065), sq(523, 0.09, 0.065, 0.05)],
  buzzer: [sq(147, 0.24, 0.08), sq(139, 0.24, 0.06)],
  step: [{ wave: 'noise', duration: 0.045, volume: 0.05 }],
  door: [
    { wave: 'noise', duration: 0.18, volume: 0.07 },
    wave('triangle', 180, 0.22, 0.2, 0, 85),
    sq(320, 0.14, 0.025, 0.06, 380),
  ],
  chest: [
    { wave: 'noise', duration: 0.06, volume: 0.06 },
    sq(587, 0.08, 0.06, 0.05),
    sq(740, 0.08, 0.06, 0.11),
    sq(880, 0.08, 0.06, 0.17),
    sq(1175, 0.3, 0.06, 0.23),
    wave('sine', 2349, 0.35, 0.04, 0.26),
  ],
  encounter: encounterSfx(),
  slash: [{ wave: 'noise', duration: 0.12, volume: 0.12 }, sq(1400, 0.1, 0.05, 0, 300)],
  hit: [{ wave: 'noise', duration: 0.1, volume: 0.15 }, wave('triangle', 220, 0.13, 0.25, 0, 60)],
  crit: [
    { wave: 'noise', duration: 0.15, volume: 0.18 },
    sq(1800, 0.2, 0.06, 0, 220),
    wave('triangle', 320, 0.24, 0.28, 0, 45),
    { wave: 'noise', at: 0.07, duration: 0.16, volume: 0.12 },
  ],
  miss: [{ wave: 'noise', duration: 0.14, volume: 0.04 }, wave('sine', 520, 0.14, 0.05, 0.02, 900)],
  fire: [
    { wave: 'noise', duration: 0.55, volume: 0.12 },
    wave('sawtooth', 140, 0.5, 0.05, 0, 55),
    { wave: 'noise', at: 0.12, duration: 0.05, volume: 0.1 },
    { wave: 'noise', at: 0.24, duration: 0.05, volume: 0.09 },
    { wave: 'noise', at: 0.37, duration: 0.06, volume: 0.08 },
  ],
  frost: [
    wave('triangle', 1760, 0.35, 0.08, 0, 2640),
    wave('sine', 2794, 0.2, 0.04, 0.05),
    wave('sine', 3322, 0.2, 0.04, 0.12),
    wave('sine', 2489, 0.25, 0.04, 0.19),
    wave('sine', 3729, 0.3, 0.035, 0.26),
    { wave: 'noise', duration: 0.3, volume: 0.025 },
  ],
  heal: [
    wave('sine', hz(76), 0.35, 0.06),
    wave('sine', hz(81), 0.35, 0.06, 0.08),
    wave('sine', hz(85), 0.35, 0.06, 0.16),
    wave('sine', hz(88), 0.5, 0.06, 0.24),
    wave('triangle', hz(64), 0.6, 0.12, 0, hz(69)),
  ],
  enemyDie: [
    { wave: 'noise', duration: 0.6, volume: 0.1 },
    sq(700, 0.5, 0.06, 0, 70),
    sq(520, 0.4, 0.03, 0.1, 60),
  ],
  partyDown: [
    sq(hz(67), 0.18, 0.06),
    sq(hz(63), 0.18, 0.06, 0.16),
    sq(hz(60), 0.5, 0.06, 0.32, hz(48)),
    wave('triangle', hz(43), 0.8, 0.18, 0.32, hz(36)),
  ],
  levelUp: [
    ...[67, 71, 74, 79, 83, 86].map((m, k) => sq(hz(m), 0.1, 0.06, k * 0.05)),
    sq(hz(91), 0.6, 0.05, 0.32),
    wave('sine', hz(86), 0.6, 0.04, 0.32),
    wave('sine', hz(83), 0.6, 0.04, 0.32),
    wave('triangle', hz(55), 0.6, 0.15, 0.32),
  ],
  inn: [
    wave('sine', hz(76), 0.3, 0.06),
    wave('sine', hz(79), 0.3, 0.06, 0.15),
    wave('sine', hz(84), 0.35, 0.06, 0.3),
    wave('sine', hz(83), 0.3, 0.06, 0.5),
    wave('sine', hz(79), 0.3, 0.06, 0.65),
    wave('sine', hz(84), 0.4, 0.07, 0.8),
    wave('triangle', hz(48), 1.2, 0.15),
    wave('triangle', hz(55), 0.4, 0.12, 0.8),
  ],
  bell: bellSfx(),
  flee: [
    { wave: 'noise', duration: 0.45, volume: 0.05 },
    ...[0, 1, 2, 3, 4, 5].map((k) => sq(k % 2 ? 660 : 880, 0.04, 0.05, k * 0.045)),
    sq(500, 0.2, 0.05, 0.27, 1500),
  ],
};

// Length of each sound effect in 60 Hz video frames (the game's sound state needs it), rounded up.
const SFX_FRAMES = Object.fromEntries(
  Object.entries(SFX).map(([k, ns]) => [
    k,
    Math.ceil(Math.max(...ns.map((n) => (n.at ?? 0) + n.duration)) * 60 - 1e-6),
  ]),
) as Record<SfxName, number>;

export { Note, Song, SongName, SfxName, SONGS, SFX, SFX_FRAMES };
