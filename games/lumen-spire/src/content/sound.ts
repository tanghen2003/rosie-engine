// Music and sound effects as data. Plain shapes; the host hands them to a chip sink
// (@rosie-engine/web ChipAudioSink). Original loop: Am F C G Am F G E, an arpeggio over a
// root/octave bass, 150 BPM sixteenths.

type Wave = 'square' | 'triangle' | 'noise';
type Note = {
  wave: Wave;
  freq?: number;
  to?: number;
  at?: number;
  duration: number;
  volume: number;
};

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

const CHORDS = [
  [57, 60, 64, 69],
  [53, 57, 60, 65],
  [60, 64, 67, 72],
  [55, 59, 62, 67],
  [57, 60, 64, 69],
  [53, 57, 60, 65],
  [55, 59, 62, 67],
  [52, 56, 59, 64],
];
const ROOTS = [45, 41, 48, 43, 45, 41, 43, 40];
const ARP = [0, 1, 2, 3, 2, 1, 0, 1, 0, 2, 3, 2, 1, 2, 3, 2];

const SONGS = {
  climb: {
    stepSeconds: 0.1,
    steps: 128,
    notesAt(i: number): Note[] {
      const bar = i >> 4;
      const notes: Note[] = [
        {
          wave: 'square',
          freq: hz(CHORDS[bar]![ARP[i & 15]!]! + 12),
          duration: 0.09,
          volume: 0.05,
        },
      ];
      if (i % 2 === 0)
        notes.push({
          wave: 'triangle',
          freq: hz(ROOTS[bar]! + (i & 4 ? 12 : 0)),
          duration: 0.18,
          volume: 0.22,
        });
      return notes;
    },
  },
};

const SFX: Record<string, Note[]> = {
  jump: [{ wave: 'square', freq: 280, to: 720, duration: 0.13, volume: 0.1 }],
  ember: [
    { wave: 'square', freq: 988, duration: 0.06, volume: 0.08 },
    { wave: 'square', freq: 1319, at: 0.06, duration: 0.12, volume: 0.08 },
  ],
  stomp: [
    { wave: 'noise', duration: 0.09, volume: 0.25 },
    { wave: 'triangle', freq: 220, to: 60, duration: 0.14, volume: 0.35 },
  ],
  fall: [{ wave: 'square', freq: 640, to: 70, duration: 0.75, volume: 0.1 }],
};

export { SONGS, SFX };
