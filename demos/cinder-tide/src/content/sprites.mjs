// Cinder Tide's hand-drawn sprites: rows of characters, each character a color from the
// sprite's key (a space is transparent), padded to the sprite's size. Original designs:
// the Wren glider, the brass dart drones, the moth flyers, the kite carriers, the salt
// barges, the power and bomb capsules, and the shots.

/**
 * A sprite as texels and colors.
 * @param {number} w @param {number} h @param {string} key characters for colors 1, 2, ...
 * @param {number[][]} colors @param {string[]} rows @param {'all' | undefined} [semi]
 */
function art(w, h, key, colors, rows, semi) {
  const texels = new Uint8Array(w * h);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length && x < w; x++) texels[y * w + x] = key.indexOf(row[x]) + 1;
  });
  return { w, h, texels, colors, semi };
}

// The Wren: a swept-wing glider facing right, amber canopy, engine flame at the back.
const WREN = art(
  32,
  16,
  'abcdgefhw',
  [
    [16, 20, 40],
    [120, 200, 214],
    [60, 118, 150],
    [250, 196, 72],
    [255, 248, 200],
    [255, 120, 40],
    [255, 236, 160],
    [222, 250, 250],
    [232, 80, 70],
  ],
  [
    '',
    '   aaa',
    '   ahca',
    '   ahcca',
    '    acccaa',
    '  aa abbbbbaaa',
    ' aefaabhhhbbbbaaaa',
    'aeffcabbbbbbdddbbbaaa',
    ' aefaacbbbbbdggdbbbbbaa',
    '  aa acccbbbbddbbbbbbbba',
    '     aacccccbbbbbbbaaaa',
    '    acwwcaaaaaaaa',
    '   acwwca',
    '   accca',
    '   aaa',
  ],
);

// A brass drone with a red eye and side fins.
const DART = art(
  16,
  16,
  'abcefg',
  [
    [40, 16, 40],
    [180, 120, 60],
    [232, 182, 92],
    [220, 40, 60],
    [255, 124, 100],
    [255, 240, 220],
  ],
  [
    '',
    '',
    '      aaa',
    '    aabbba',
    '   abbccbba',
    '  abcceeccba',
    ' aabceffecbaa',
    'aaabcefgfecbaaa',
    ' aabceffecbaa',
    '  abcceeccba',
    '   abbccbba',
    '    aabbba',
    '      aaa',
  ],
);

// A moth flyer: four grey wings round a lantern body.
const MOTH = art(
  16,
  16,
  'abcdef',
  [
    [20, 30, 40],
    [90, 110, 130],
    [150, 170, 190],
    [255, 170, 40],
    [255, 220, 120],
    [255, 255, 230],
  ],
  [
    '',
    '',
    'aa            aa',
    'abaa        aaba',
    ' abbaa    aabba',
    ' acbbbaaaabbbca',
    '  accbbddbbcca',
    '   aacdeedcaa',
    '    adeffeda',
    '   aacdeedcaa',
    '  accbbddbbcca',
    ' acbbbaaaabbbca',
    ' abbaa    aabba',
    'abaa        aaba',
    'aa            aa',
  ],
);

// A kite carrier: a patched canvas envelope with a cargo pod hung below.
const KITE = art(
  32,
  16,
  'abcdhef',
  [
    [30, 20, 20],
    [120, 60, 40],
    [200, 110, 60],
    [140, 70, 40],
    [250, 200, 140],
    [70, 70, 90],
    [250, 220, 90],
  ],
  [
    '',
    '        aaaaaaaaaaaa',
    '      aabbbbbbbbbbbbaa',
    '    aabbcccccccccccbbbaa',
    '   abbcchhhhcccccccccbba',
    '  abbcchhcccccccccccccbba',
    '  abccccccccccccccccccdba',
    '  abbccccccccccccccccdbba',
    '   abbddccccccccccdddbba',
    '    aabbdddddddddddbbaa',
    '      aaabbbbbbbbbaaa',
    '         a  a  a  a',
    '         aeeeeeeeea',
    '         aeffeeffea',
    '          aaaaaaaa',
  ],
);

// A salt barge: a low hull with lit portholes and a turret facing left.
const BARGE = art(
  32,
  16,
  'abchdef',
  [
    [24, 20, 28],
    [110, 100, 96],
    [150, 140, 130],
    [220, 210, 190],
    [70, 66, 70],
    [120, 40, 36],
    [255, 200, 80],
  ],
  [
    '',
    '',
    '             aaaa',
    '            abbbba',
    ' aaaaaaaaaaabcccccba',
    ' addddddddabcchhccba',
    '  aaaaaaaaabccccccba',
    '         aabbbbbbbbaa',
    '  aaaaaaaabbbbbbbbbbbaaaaaa',
    ' abbbbbbbbbbbbbbbbbbbbbbbbbba',
    'aeeeeeeeeeeeeeeeeeeeeeeeeeeeea',
    ' aeffeeffeeffeeffeeffeeffeeea',
    '  aeeeeeeeeeeeeeeeeeeeeeeeea',
    '   aaaaaaaaaaaaaaaaaaaaaaaa',
  ],
);

const CAPSULE_TOP = ['', '    aaaaaaa', '   abbbbbbba', '  abhhbbbbbba'];
const CAPSULE_END = ['  abbbbbbbbca', '   abbbbbbca', '    aaaaaaa'];
const capsule = (/** @type {number[][]} */ colors, /** @type {string[]} */ letter) =>
  art(16, 16, 'abchw', colors, [...CAPSULE_TOP, ...letter, ...CAPSULE_END]);

// Power capsule (orange, P) and bomb capsule (blue, B).
const ITEM_P = capsule(
  [
    [60, 20, 10],
    [240, 130, 40],
    [170, 80, 30],
    [255, 220, 150],
    [255, 255, 240],
  ],
  [
    '  abhwwwwbbba',
    '  abbwbbbwbba',
    '  abbwbbbwbba',
    '  abbwwwwbbba',
    '  abbwbbbbbba',
    '  abbwbbbbbba',
    '  abbwbbbbbba',
  ],
);
const ITEM_B = capsule(
  [
    [10, 20, 60],
    [60, 130, 240],
    [30, 70, 170],
    [170, 220, 255],
    [255, 255, 240],
  ],
  [
    '  abhwwwwbbba',
    '  abbwbbbwbba',
    '  abbwwwwbbba',
    '  abbwbbbwbba',
    '  abbwbbbwbba',
    '  abbwwwwbbba',
    '  abbbbbbbbba',
  ],
);

const ORB_ROWS = [
  '  aaaa',
  ' abbbba',
  'abccccba',
  'abcddcba',
  'abcddcba',
  'abccccba',
  ' abbbba',
  '  aaaa',
];
// Enemy bullets: a pink orb and a cyan orb.
const ORB_PINK = art(
  8,
  8,
  'abcd',
  [
    [120, 20, 60],
    [240, 60, 120],
    [255, 170, 200],
    [255, 255, 255],
  ],
  ORB_ROWS,
);
const ORB_CYAN = art(
  8,
  8,
  'abcd',
  [
    [20, 60, 120],
    [40, 170, 240],
    [170, 240, 255],
    [255, 255, 255],
  ],
  ORB_ROWS,
);

// The glider's shot: a hot streak, every texel semi-transparent (drawn added).
const SHOT = art(
  16,
  4,
  'abcd',
  [
    [160, 70, 20],
    [255, 160, 60],
    [255, 230, 150],
    [255, 255, 255],
  ],
  ['  aabbbbbbbccc', 'aabbccccccddddc', 'aabbccccccddddc', '  aabbbbbbbccc'],
  'all',
);

export { WREN, DART, MOTH, KITE, BARGE, ITEM_P, ITEM_B, ORB_PINK, ORB_CYAN, SHOT };
