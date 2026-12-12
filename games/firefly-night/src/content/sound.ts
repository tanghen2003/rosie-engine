// Music and sound effects as data. Plain shapes; the host hands them to a chip sink
// (@rosie-engine/web ChipAudioSink). Original loop in D minor: Dm Bb C Am, Dm Bb C A, eighth
// notes. Each music note names its NES channel (`channel`: 0 pulse 1, 1 pulse 2, 2 triangle,
// 3 noise), so an effect that takes a channel silences only that part of the music.

type Wave = 'square' | 'triangle' | 'noise';
type Note = {
  wave: Wave;
  channel?: number;
  freq?: number;
  to?: number;
  at?: number;
  duration: number;
  volume: number;
};

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// One bar per row, 8 eighths; 0 is a rest.
const MELODY = [
  [74, 0, 77, 0, 76, 74, 72, 0],
  [70, 0, 74, 0, 72, 70, 69, 0],
  [72, 0, 76, 0, 79, 0, 77, 76],
  [76, 0, 0, 0, 72, 0, 74, 0],
  [74, 0, 77, 0, 81, 0, 79, 77],
  [77, 0, 74, 0, 70, 0, 72, 74],
  [76, 0, 79, 0, 77, 76, 72, 0],
  [76, 0, 73, 0, 69, 0, 0, 0],
];
const CHORDS = [
  [62, 65, 69, 72],
  [58, 62, 65, 69],
  [60, 64, 67, 72],
  [57, 60, 64, 67],
  [62, 65, 69, 72],
  [58, 62, 65, 69],
  [60, 64, 67, 72],
  [57, 61, 64, 69],
];
const ROOTS = [38, 34, 36, 33, 38, 34, 36, 33];
const ARP = [0, 1, 2, 3, 2, 1, 2, 3];

// The night loop; `dawn` is the same loop, faster.
function nightNotes(i: number, len: number): Note[] {
  const bar = (i >> 3) & 7,
    beat = i & 7;
  const m = MELODY[bar]![beat]!;
  const notes: Note[] = [
    {
      wave: 'square',
      channel: 1,
      freq: hz(CHORDS[bar]![ARP[beat]!]!),
      duration: len * 0.8,
      volume: 0.025,
    },
  ];
  if (m)
    notes.push({ wave: 'square', channel: 0, freq: hz(m), duration: len * 1.6, volume: 0.045 });
  if (beat % 2 === 0)
    notes.push({
      wave: 'triangle',
      channel: 2,
      freq: hz(ROOTS[bar]! + (beat & 4 ? 12 : 0)),
      duration: len * 1.8,
      volume: 0.2,
    });
  if (beat % 4 === 2) notes.push({ wave: 'noise', channel: 3, duration: 0.03, volume: 0.04 });
  return notes;
}

const SONGS = {
  night: { stepSeconds: 0.25, steps: 64, notesAt: (i: number) => nightNotes(i, 0.25) },
  dawn: { stepSeconds: 0.17, steps: 64, notesAt: (i: number) => nightNotes(i, 0.17) },
};

const SFX: Record<string, Note[]> = {
  jump: [{ wave: 'square', freq: 260, to: 620, duration: 0.12, volume: 0.08 }],
  catch: [
    { wave: 'square', freq: 1175, duration: 0.05, volume: 0.07 },
    { wave: 'square', freq: 1568, at: 0.05, duration: 0.1, volume: 0.07 },
  ],
  start: [
    { wave: 'triangle', freq: 392, duration: 0.12, volume: 0.3 },
    { wave: 'triangle', freq: 523, at: 0.12, duration: 0.2, volume: 0.3 },
  ],
  swarm: [
    { wave: 'square', freq: 880, to: 1320, duration: 0.2, volume: 0.05 },
    { wave: 'square', freq: 1320, to: 1760, at: 0.2, duration: 0.2, volume: 0.04 },
  ],
  dawn: [
    { wave: 'triangle', freq: 523, duration: 0.15, volume: 0.3 },
    { wave: 'triangle', freq: 659, at: 0.15, duration: 0.15, volume: 0.3 },
    { wave: 'triangle', freq: 784, at: 0.3, duration: 0.3, volume: 0.3 },
  ],
  hit: [
    { wave: 'noise', duration: 0.12, volume: 0.25 },
    { wave: 'square', freq: 520, to: 140, duration: 0.3, volume: 0.08 },
  ],
  end: [
    { wave: 'square', freq: 784, duration: 0.15, volume: 0.07 },
    { wave: 'square', freq: 659, at: 0.15, duration: 0.15, volume: 0.07 },
    { wave: 'square', freq: 523, at: 0.3, duration: 0.4, volume: 0.07 },
  ],
};

export { SFX, SONGS };
