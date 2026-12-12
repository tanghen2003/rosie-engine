// All graphics of Firefly Night, drawn here as text. Every tile is original.
// Pixel characters: '.' = 0 (transparent), '1'..'3' = colours 1..3 of the tile's palette.

type Rgb = readonly [number, number, number];

// The NES 2C02 colour set (a common RGB approximation of the 64 hardware colours).
const HEX =
  '7C7C7C 0000FC 0000BC 4428BC 940084 A80020 A81000 881400 503000 007800 006800 005800 004058 000000 000000 000000 ' +
  'BCBCBC 0078F8 0058F8 6844FC D800CC E40058 F83800 E45C10 AC7C00 00B800 00A800 00A844 008888 000000 000000 000000 ' +
  'F8F8F8 3CBCFC 6888FC 9878F8 F878F8 F85898 F87858 FCA044 F8B800 B8F818 58D854 58F898 00E8D8 787878 000000 000000 ' +
  'FCFCFC A4E4FC B8B8F8 D8B8F8 F8B8F8 F8A4C0 F0D0B0 FCE0A8 F8D878 D8F878 B8F8B8 B8F8D8 00FCFC F8D8F8 000000 000000';
const SYSTEM_PALETTE: Rgb[] = HEX.split(' ').map((h) => {
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
});

// Palettes (NES colour numbers). The backdrop 0x0f is the night sky.
const PALETTES = {
  backdrop: 0x0f,
  background: [
    [0x09, 0x19, 0x07], // 0: ground (dark grass, grass, soil)
    [0x0a, 0x1a, 0x2a], // 1: bushes
    [0x0f, 0x00, 0x30], // 2: sky, stars and text (black fill, grey, white)
    [0x0f, 0x0c, 0x30], // 3: the jar's light (dim, bright, star); GLOW swaps the colours
  ],
  sprites: [
    [0x12, 0x37, 0x17], // 0: the child (clothes, skin and jar, hair and shoes)
    [0x18, 0x28, 0x38], // 1: fireflies and sparks (body, glow, bright glow)
    [0x00, 0x10, 0x27], // 2: moths (wing edge, wing, eyes)
  ],
} as const;

// The jar's light, by fireflies caught: the sky's 16x16 attribute blocks within `bright`
// blocks of the child (Chebyshev distance) use the bright colour, those within `dim` the dim
// one, all with background palette 3, whose colours are `colors`. Brighter is a palette
// swap; wider is more blocks with palette 3. The steps are whole 16x16 blocks, because that
// is the size of an NES attribute area.
const GLOW = [
  { from: 1, bright: 0, dim: 1, colors: [0x0f, 0x0c, 0x30] },
  { from: 20, bright: 1, dim: 2, colors: [0x0f, 0x0c, 0x30] }, // wider: more blocks
  { from: 60, bright: 1, dim: 2, colors: [0x0c, 0x1c, 0x30] }, // brighter: new colours
  { from: 120, bright: 1, dim: 3, colors: [0x0c, 0x1c, 0x3c] },
] as const;

// Background tile numbers (pattern table 0).
const BG = {
  sky: 0,
  star: 1,
  starDim: 2,
  grass: 3,
  soil: 4,
  bushTopLeft: 5,
  bushTopRight: 6,
  bushBottomLeft: 7,
  bushBottomRight: 8,
  glowDim: 9, // sky lit by the jar, with palette 3: colour 1 ...
  glowBright: 10, // ... or colour 2, nearer the jar
  glowDimStar: 11,
  glowBrightStar: 12,
  font: 32, // glyph i is tile 32 + i, in FONT_CHARS order
} as const;

// Sprite tile numbers (pattern table 1). Each child frame is four tiles: top-left,
// top-right, bottom-left, bottom-right.
const SPR = {
  idle: 0,
  run1: 4,
  run2: 8,
  jump: 12,
  fly: 16, // 2 frames: bright, dim
  spark: 18,
  moth: 20, // 2 frames (wings up, wings down), each a left and a right tile
} as const;

const glowStar = (fill: string) => [
  fill.repeat(8),
  fill.repeat(8),
  `${fill.repeat(3)}3${fill.repeat(4)}`,
  `${fill.repeat(2)}333${fill.repeat(3)}`,
  `${fill.repeat(3)}3${fill.repeat(4)}`,
  fill.repeat(8),
  fill.repeat(8),
  fill.repeat(8),
];

const BG_TILES: Record<number, string[]> = {
  [BG.sky]: Array(8).fill('........'),
  [BG.glowDim]: Array(8).fill('11111111'),
  [BG.glowBright]: Array(8).fill('22222222'),
  [BG.glowDimStar]: glowStar('1'),
  [BG.glowBrightStar]: glowStar('2'),
  [BG.star]: [
    '........',
    '........',
    '...3....',
    '..323...',
    '...3....',
    '........',
    '........',
    '........',
  ],
  [BG.starDim]: [
    '........',
    '........',
    '........',
    '....2...',
    '........',
    '........',
    '........',
    '........',
  ],
  [BG.grass]: [
    '1...1..1',
    '21.121.2',
    '22122212',
    '22222222',
    '23222322',
    '33233333',
    '33333333',
    '33333333',
  ],
  [BG.soil]: [
    '33333333',
    '33313333',
    '33333333',
    '33333133',
    '31333333',
    '33333333',
    '33331333',
    '33333333',
  ],
  [BG.bushTopLeft]: [
    '........',
    '....111.',
    '...12221',
    '..122222',
    '.1222322',
    '12222222',
    '12322222',
    '12222222',
  ],
  [BG.bushTopRight]: [
    '........',
    '.111....',
    '12221...',
    '222221..',
    '2222221.',
    '22322221',
    '22222221',
    '22222321',
  ],
  [BG.bushBottomLeft]: [
    '12222222',
    '12222322',
    '12222222',
    '12232222',
    '12222222',
    '11222222',
    '11122222',
    '11111111',
  ],
  [BG.bushBottomRight]: [
    '22222221',
    '23222221',
    '22222221',
    '22222321',
    '22222221',
    '22222211',
    '22222111',
    '11111111',
  ],
};

// The child: 16x16, facing right, a glass jar held out in front. Rows 0-11 are shared;
// the frames differ in the legs.
const CHILD_TOP = [
  '....33333.......',
  '...3333333......',
  '...3322222......',
  '...3212212......',
  '....222222......',
  '.....2222.......',
  '....111111..222.',
  '...1111111.2...2',
  '...111111122...2',
  '...1111111.2...2',
  '...1111111.2...2',
  '....11111...222.',
];
const CHILD_FRAMES: Record<number, string[]> = {
  [SPR.idle]: [
    ...CHILD_TOP,
    '....11.11.......',
    '....11.11.......',
    '....33.33.......',
    '...333.333......',
  ],
  [SPR.run1]: [
    ...CHILD_TOP,
    '...11...11......',
    '..11.....11.....',
    '..33......33....',
    '................',
  ],
  [SPR.run2]: [
    ...CHILD_TOP,
    '....1111........',
    '.....11.........',
    '.....33.........',
    '.....333........',
  ],
  [SPR.jump]: [
    ...CHILD_TOP,
    '...11..11.......',
    '..11....11......',
    '..33.....33.....',
    '................',
  ],
};

const SPRITE_TILES: Record<number, string[]> = {
  [SPR.fly]: [
    '........',
    '...22...',
    '..2332..',
    '.233332.',
    '.233332.',
    '..2332..',
    '...22...',
    '........',
  ],
  [SPR.fly + 1]: [
    '........',
    '........',
    '...22...',
    '..2312..',
    '..2132..',
    '...22...',
    '........',
    '........',
  ],
  [SPR.spark]: [
    '........',
    '...3....',
    '...2....',
    '.32.23..',
    '...2....',
    '...3....',
    '........',
    '........',
  ],
};
// The moth: 16x8, wings up and wings down.
const MOTH_FRAMES = [
  [
    '..11........11..',
    '.1221......1221.',
    '.12221....12221.',
    '..122213312221..',
    '....11233211....',
    '......2332......',
    '......1331......',
    '.......11.......',
  ],
  [
    '................',
    '................',
    '......1331......',
    '..111123321111..',
    '.12222133122221.',
    '.122221..122221.',
    '..1221....1221..',
    '...11......11...',
  ],
];
MOTH_FRAMES.forEach((rows, i) => {
  SPRITE_TILES[SPR.moth + i * 2] = rows.map((r) => r.slice(0, 8));
  SPRITE_TILES[SPR.moth + i * 2 + 1] = rows.map((r) => r.slice(8));
});

// Splits each 16x16 child frame into its four 8x8 tiles.
for (const [first, rows] of Object.entries(CHILD_FRAMES)) {
  const quarter = (y: number, x: number) => rows.slice(y, y + 8).map((r) => r.slice(x, x + 8));
  [quarter(0, 0), quarter(0, 8), quarter(8, 0), quarter(8, 8)].forEach(
    (tile, i) => (SPRITE_TILES[Number(first) + i] = tile),
  );
}

// 3x5 font drawn with double-width pixels (6x5). Each glyph sits on a filled tile
// (colour 1) with a colour-2 drop shadow.
const FONT_CHARS = ' 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-:!.';
const FONT = [
  '... ... ... ... ...',
  '333 3.3 3.3 3.3 333',
  '.3. 33. .3. .3. 333',
  '333 ..3 333 3.. 333',
  '333 ..3 .33 ..3 333',
  '3.3 3.3 333 ..3 ..3',
  '333 3.. 333 ..3 333',
  '333 3.. 333 3.3 333',
  '333 ..3 ..3 .3. .3.',
  '333 3.3 333 3.3 333',
  '333 3.3 333 ..3 333',
  '.3. 3.3 333 3.3 3.3',
  '33. 3.3 33. 3.3 33.',
  '.33 3.. 3.. 3.. .33',
  '33. 3.3 3.3 3.3 33.',
  '333 3.. 33. 3.. 333',
  '333 3.. 33. 3.. 3..',
  '.33 3.. 3.3 3.3 .33',
  '3.3 3.3 333 3.3 3.3',
  '333 .3. .3. .3. 333',
  '..3 ..3 ..3 3.3 .3.',
  '3.3 3.3 33. 3.3 3.3',
  '3.. 3.. 3.. 3.. 333',
  '3.3 333 333 3.3 3.3',
  '33. 3.3 3.3 3.3 3.3',
  '.3. 3.3 3.3 3.3 .3.',
  '33. 3.3 33. 3.. 3..',
  '.3. 3.3 3.3 33. .33',
  '33. 3.3 33. 3.3 3.3',
  '.33 3.. .3. ..3 33.',
  '333 .3. .3. .3. .3.',
  '3.3 3.3 3.3 3.3 .33',
  '3.3 3.3 3.3 .3. .3.',
  '3.3 3.3 333 333 3.3',
  '3.3 3.3 .3. 3.3 3.3',
  '3.3 3.3 .3. .3. .3.',
  '333 ..3 .3. 3.. 333',
  '... ... 333 ... ...',
  '... .3. ... .3. ...',
  '.3. .3. .3. ... .3.',
  '... ... ... ... .3.',
];
function glyphTile(spec: string): string[] {
  const g = spec.split(' ');
  const px = Array.from({ length: 8 }, () => Array<string>(8).fill('1'));
  g.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c !== '3') return;
      for (const dx of [0, 1]) {
        px[y + 2]![x * 2 + dx] = '3';
        if (px[y + 3]![x * 2 + dx + 1] !== '3') px[y + 3]![x * 2 + dx + 1] = '2';
      }
    }),
  );
  return px.map((r) => r.join(''));
}
FONT.forEach((spec, i) => (BG_TILES[BG.font + i] = glyphTile(spec)));

// Every drawn tile by pattern table: 0 = background, 1 = sprites.
const TILES = { background: BG_TILES, sprites: SPRITE_TILES } as const;

function textTiles(text: string): number[] {
  return [...text.toUpperCase()].map((ch) => {
    const i = FONT_CHARS.indexOf(ch);
    return BG.font + (i < 0 ? 0 : i);
  });
}

export { Rgb, SYSTEM_PALETTE, PALETTES, GLOW, TILES, BG, SPR, textTiles, FONT_CHARS };
