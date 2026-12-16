// @ts-check
// Saffron Run's music, as text: a bar is 16 steps, a step a note (C4 is middle C), `-` to
// hold it, or `.` for silence. Drums use x for a stroke and o for a soft one. Each part is a
// line of bars played one after another; parts start together. The scale is D, E flat,
// F sharp, G, A, B flat, C.
/**
 * @typedef {{ play: string, volume: number, pan?: number, bars: string[] }} Part
 * @typedef {{ beats: number, loop: boolean, parts: Part[] }} Tune  `beats` a minute
 */

const REST = '. . . . . . . . . . . . . . . .';
const DUM = 'x . . . . . . o x . . . . . . .';
const TEK = '. . x . . . x . . . . . x . o .';
const TURN = '. . x . . . x . . . x . x o x x';
const RIQ = 'x . o . x . o . x . o . x . o o';

const on = (/** @type {string} */ root, /** @type {string} */ fifth) =>
  `${root} - . ${root} . . ${fifth} - ${root} - . . ${fifth} - ${root} -`;
const BASS = [
  on('D2', 'A2'),
  on('D2', 'A2'),
  on('C2', 'G2'),
  on('D2', 'A2'),
  on('G2', 'D2'),
  on('G2', 'D2'),
  on('D#2', 'A#2'),
  on('D2', 'A2'),
];
const MELODY = [
  'D4 - D#4 F#4 - - G4 - F#4 - D#4 - D4 - - -',
  'A4 - - G4 - F#4 - - G4 - F#4 D#4 D4 - - -',
  'C4 - D4 - D#4 - F#4 - G4 - F#4 - D#4 - D4 -',
  'D4 - - - . . A3 - D4 - D#4 - D4 - - -',
  'D5 - - C5 - A#4 - - A4 - A#4 - C5 - A#4 -',
  'A4 - - - G4 - A4 - A#4 - A4 - G4 - F#4 -',
  'G4 - F#4 - D#4 - - - F#4 - D#4 - D4 - C4 -',
  'D4 - - - - - . . A4 A#4 A4 G4 F#4 D#4 D4 -',
];
// Under the flute the lute keeps the beat.
const PLUCKS = [
  'D4 . A3 D4 . A3 D4 . F#4 . D4 A3 . A3 D4 .',
  'D4 . A3 D4 . A3 D4 . G4 . F#4 D#4 . D4 A3 .',
  'C4 . G3 C4 . G3 C4 . D#4 . C4 G3 . G3 C4 .',
  'D4 . A3 D4 . A3 D4 . F#4 . D#4 D4 . A3 D4 .',
  'G4 . D4 G4 . D4 G4 . A#4 . G4 D4 . D4 G4 .',
  'G4 . D4 G4 . D4 G4 . A4 . G4 D4 . D4 G4 .',
  'D#4 . A#3 D#4 . A#3 D#4 . G4 . D#4 A#3 . A#3 D#4 .',
  'D4 . A3 D4 . A3 D4 . F#4 . D#4 D4 C4 D4 A3 .',
];

/** @type {Record<string, Tune>} */
const TUNES = {
  // The title: a drone and a slow call.
  dawn: {
    beats: 72,
    loop: true,
    parts: [
      {
        play: 'ney',
        volume: 84,
        bars: [
          'D4 - - - - - D#4 - F#4 - - - D#4 - D4 -',
          'D4 - - - - - - - . . . . A3 - C4 -',
          'D4 - - - G4 - - - F#4 - D#4 - F#4 - - -',
          'D4 - - - - - - - - - - - . . . .',
        ],
      },
      {
        play: 'bass',
        volume: 60,
        bars: [
          'D2 - - - - - - - - - - - A2 - - -',
          'D2 - - - - - - - - - - - . . . .',
          'G2 - - - - - - - D#2 - - - - - - -',
          'D2 - - - - - - - - - - - . . . .',
        ],
      },
      {
        play: 'oud',
        volume: 50,
        pan: -5,
        bars: [
          REST,
          '. . . . . . . . D4 F#4 A4 - - - . .',
          REST,
          '. . . . A4 G4 F#4 D#4 D4 - - - . . . .',
        ],
      },
    ],
  },
  // The race: the lute leads, then the flute.
  trail: {
    beats: 116,
    loop: true,
    parts: [
      { play: 'oud', volume: 84, pan: -3, bars: [...MELODY, ...PLUCKS] },
      { play: 'ney', volume: 96, pan: 4, bars: [...MELODY.map(() => REST), ...MELODY] },
      { play: 'bass', volume: 68, bars: [...BASS, ...BASS] },
      { play: 'dum', volume: 96, bars: Array(16).fill(DUM) },
      {
        play: 'tek',
        volume: 84,
        pan: 3,
        bars: Array.from({ length: 16 }, (_, i) => (i % 4 === 3 ? TURN : TEK)),
      },
      { play: 'riq', volume: 70, bars: Array(16).fill(RIQ) },
    ],
  },
  // Home before dark, and not.
  home: {
    beats: 116,
    loop: false,
    parts: [
      {
        play: 'ney',
        volume: 104,
        bars: [
          'A4 - A#4 - C5 - D5 - - - - - - - - -',
          'C5 - A#4 - A4 - F#4 - G4 - A4 - D5 - - -',
          'D5 - - - - - - - . . . . . . . .',
        ],
      },
      {
        play: 'oud',
        volume: 80,
        pan: -4,
        bars: [
          'D4 F#4 A4 D5 - - A4 - F#4 - A4 - D5 - - -',
          'G4 - D4 - D4 - A3 - D#4 - C4 - D4 - F#4 -',
          'A4 - D5 - - - - - . . . . . . . .',
        ],
      },
      {
        play: 'bass',
        volume: 90,
        bars: [BASS[0], on('G2', 'D2'), 'D2 - - - - - - - . . . . . . . .'],
      },
      { play: 'dum', volume: 100, bars: [DUM, DUM, 'x . . . . . . . . . . . . . . .'] },
      { play: 'tek', volume: 80, bars: [TEK, TURN] },
    ],
  },
  dusk: {
    beats: 80,
    loop: false,
    parts: [
      {
        play: 'ney',
        volume: 96,
        bars: ['A4 - - - G4 - F#4 - D#4 - - - - - D4 -', 'D4 - - - - - - - - - . . . . . .'],
      },
      {
        play: 'bass',
        volume: 84,
        bars: ['D2 - - - - - - - D#2 - - - - - - -', 'D2 - - - - - - - - - . . . . . .'],
      },
    ],
  },
};

export { TUNES };
