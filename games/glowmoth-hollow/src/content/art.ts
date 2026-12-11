// Pixel art as text: one string per row, one character per pixel. '.' is transparent; every
// other character is a colour in KEY, given as an NES colour number (the game draws with
// STYLE_NES_LOOSE, so its pictures keep to the NES palette).
const KEY: Readonly<Record<string, number>> = {
  k: 0x0f, // black
  w: 0x30, // white
  c: 0x37, // cream
  y: 0x28, // yellow
  o: 0x27, // orange
  p: 0x33, // pale violet
  u: 0x23, // violet
  v: 0x13, // deep violet
  V: 0x03, // darker violet
  W: 0x01, // night blue
  r: 0x16, // red
  R: 0x27, // red highlight
  g: 0x1a, // green
  G: 0x2a, // light green
  b: 0x08, // dark earth
  B: 0x18, // earth
  n: 0x00, // grey
  N: 0x10, // light grey
  s: 0x2d, // dark grey
  t: 0x1c, // teal
  T: 0x2c, // cyan
  q: 0x0c, // deep teal
};

// The moth: 16x16, facing right. Wings up, wings down, and folded (falling).
const MOTH = [
  [
    '................',
    '.kkk........kkk.',
    'kpppk......kpppk',
    'kppupk....kpuppk',
    'kpuuupkkkkpuuupk',
    '.kpuupkwwkpuupk.',
    '..kppkwwwkkppk..',
    '...kkkwwwwkkk...',
    '.....kwwwwk.....',
    '.....kyyyyk.....',
    '....kyyccyyk....',
    '....kyyccyyk....',
    '.....kyyyyk.....',
    '......kkkk......',
    '......k..k......',
    '................',
  ],
  [
    '................',
    '................',
    '................',
    '.......kkk......',
    '......kwwwk.....',
    '......kwwkk.....',
    '..kkk.kwwwk.kkk.',
    '.kpppkkwwwkkpppk',
    'kppuupkyykpuuppk',
    'kpuuupyccykpuuuk',
    'kpuupkyyccyykpuk',
    '.kppk.kyyyyk.kk.',
    '..kk...kyyk.....',
    '........kk......',
    '.......k..k.....',
    '................',
  ],
  [
    '................',
    '................',
    '......kkkk......',
    '.....kwwwwk.....',
    '.....kwwkwk.....',
    '....kpkwwkpk....',
    '...kpukwwkupk...',
    '...kpukyykupk...',
    '...kpkyccykpk...',
    '...kpkyccykpk...',
    '....kkyyyykk....',
    '.....kyyyyk.....',
    '......kkkk......',
    '......k..k......',
    '................',
    '................',
  ],
];

// A beetle: 16x8, walking (two frames) and flattened.
const BEETLE = [
  [
    '................',
    '.....kkkkkk.....',
    '...kkrrRrrrkk...',
    '..krrRRrrrrrrk..',
    '.krrrrrrrrrrrrk.',
    'kwkkkkkkkkkkkkk.',
    '.kk.k.k..k.k.k..',
    '................',
  ],
  [
    '................',
    '.....kkkkkk.....',
    '...kkrrRrrrkk...',
    '..krrRRrrrrrrk..',
    '.krrrrrrrrrrrrk.',
    'kwkkkkkkkkkkkkk.',
    '..k.k.k..k.k.k..',
    '................',
  ],
  [
    '................',
    '................',
    '................',
    '................',
    '....kkkkkkkk....',
    '..kkrrRRrrrrkk..',
    '.kkkkkkkkkkkkkk.',
    '................',
  ],
];

// A glowseed: 8x8, two frames of its glow.
const SEED = [
  ['...yy...', '..yccy..', '.ycwwcy.', '.ycwwcy.', '..yccy..', '...yy...', '...gg...', '....g...'],
  ['...oo...', '..oyyo..', '.oyccyo.', '.oyccyo.', '..oyyo..', '...oo...', '...gg...', '....g...'],
];

// A checkpoint lantern: 8x16, unlit and lit.
const LANTERN = [
  [
    '...kk...',
    '..k..k..',
    '.kkkkkk.',
    '.kssssk.',
    '.ksnnsk.',
    '.ksnnsk.',
    '.kssssk.',
    '.kkkkkk.',
    '...ks...',
    '...ks...',
    '...ks...',
    '...ks...',
    '...ks...',
    '...ks...',
    '..kkkk..',
    '.kssssk.',
  ],
  [
    '...kk...',
    '..k..k..',
    '.kkkkkk.',
    '.kyyyyk.',
    '.kycwyk.',
    '.kywcyk.',
    '.kyyyyk.',
    '.kkkkkk.',
    '...ks...',
    '...ks...',
    '...ks...',
    '...ks...',
    '...ks...',
    '...ks...',
    '..kkkk..',
    '.kssssk.',
  ],
];

// The way out: 16x24, a round arch of light.
const DOOR = [
  '....kkkkkkkk....',
  '..kkNNNNNNNNkk..',
  '.kNNkkkkkkkkNNk.',
  '.kNkccccccccckNk',
  'kNkcccwwwwccckNk',
  'kNkccwwwwwwcckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkcwwwwwwwwckNk',
  'kNkkkkkkkkkkkkNk',
  'kkkkkkkkkkkkkkkk',
];

// Level tiles, 8x8, numbered from 1 in this order: moss top, rock, brick, spikes.
const TILES = [
  ['gGgGGgGg', 'GgggGggG', 'bkbBbbkb', 'bbbbBbbb', 'bBkbbbbb', 'bbbbbkbB', 'Bbbbbbbb', 'kbbBbbbb'],
  ['bbkbBbbb', 'bBbbbbkb', 'bbbbbBbb', 'kbBbbbbb', 'bbbbkbbB', 'bBbbbbbb', 'bbbkbBbb', 'Bbbbbbbk'],
  ['NNNNNNNk', 'Nnnnnnnk', 'Nnnnnnnk', 'kkkkkkkk', 'NNNkNNNN', 'nnnkNnnn', 'nnnkNnnn', 'kkkkkkkk'],
  ['........', '...w....', '..wN....', '..wN..w.', '.wNNn.wN', '.wNNnwNN', 'wNNNnNNN', 'kkkkkkkk'],
];

// Background tiles (two parallax layers), numbered from 1: crystal tip, crystal body,
// stalactite top, stalactite tip.
const BACK_TILES = [
  ['........', '...u....', '...uv...', '..uuv...', '..uvv...', '.uuvvV..', '.uvvvV..', '.uvvVV..'],
  ['.uvvVV..', 'uuvvVVV.', 'uvvvVVV.', 'uvvVVVV.', 'uvvVVVV.', 'uuvVVVV.', 'uvvVVVVW', 'VVVVVVVW'],
  ['qtTttttq', 'qtTtttq.', '.qtTttq.', '.qtTtq..', '..qTtq..', '..qttq..', '..qtq...', '...tq...'],
  ['...tq...', '...q....', '...q....', '........', '........', '........', '........', '........'],
];

export { KEY, MOTH, BEETLE, SEED, LANTERN, DOOR, TILES, BACK_TILES };
