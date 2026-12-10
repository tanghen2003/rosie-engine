// All graphics of Lumen Spire, drawn here as text. Every tile is original.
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

// Palettes (NES colour numbers). The backdrop 0x0f shows wherever a pixel is colour 0.
const PALETTES = {
  backdrop: 0x0f,
  background: [
    [0x0c, 0x11, 0x31], // 0: the tower (moonlit stone)
    null, // 1: unused
    [0x0f, 0x16, 0x30], // 2: HUD and banners
    [0x0c, 0x03, 0x0f], // 3: the rising darkness (colour 3 is an opaque black)
  ],
  sprites: [
    [0x0f, 0x16, 0x38], // 0: the climber (outline, cloak, face and lantern)
    [0x06, 0x27, 0x38], // 1: embers
    [0x0c, 0x2c, 0x30], // 2: wisps
  ],
} as const;

// Background tile numbers.
const BG = {
  blank: 0,
  brick: 1,
  brickWorn: 2,
  wall: 3,
  ledgeLeft: 4,
  ledge: 5,
  ledgeRight: 6,
  hudFill: 8,
  hudRule: 9,
  mist: 10,
  dark: 11,
  font: 32, // glyph i is tile 32 + i, in FONT_CHARS order
} as const;

// Sprite tile numbers (pattern table 1).
const SPR = {
  idle: 0, // top, bottom = +1
  run1: 2,
  run2: 4,
  jump: 6,
  ember: 8, // 2 frames
  wisp: 10, // 2 frames
  spark: 12,
} as const;

const BRICK_BOTTOM = ['11111111', '.......1', '.......1', '.......1'];
const BG_TILES: Record<number, string[]> = {
  [BG.brick]: ['11111111', '...1....', '...1....', '...1....', ...BRICK_BOTTOM],
  [BG.brickWorn]: [
    '11111111',
    '...1....',
    '...1.2..',
    '...1..2.',
    '11.11111',
    '.......1',
    '..2....1',
    '.......1',
  ],
  [BG.wall]: [
    '33333332',
    '32222221',
    '32222221',
    '32212221',
    '32222221',
    '32222121',
    '32222221',
    '21111111',
  ],
  [BG.ledgeLeft]: ['.3333333', '32222222', '32212221', '.1111111', ...BRICK_BOTTOM],
  [BG.ledge]: ['33333333', '22222222', '22122212', '11111111', ...BRICK_BOTTOM],
  [BG.ledgeRight]: ['3333333.', '22222223', '2212221.', '1111111.', ...BRICK_BOTTOM],
  [BG.hudFill]: Array(8).fill('11111111'),
  [BG.mist]: [
    '........',
    '..1.....',
    '......1.',
    '.2..1...',
    '2.2.2.2.',
    '.2323232',
    '23232323',
    '33333333',
  ],
  [BG.dark]: Array(8).fill('33333333'),
  [BG.hudRule]: [
    '11111111',
    '11111111',
    '11111111',
    '11111111',
    '11111111',
    '22222222',
    '11111111',
    '11111111',
  ],
};

// Climber: 8x16, facing right, lantern held out in front. Rows 0-7 top tile, 8-15 bottom.
const BODY = [
  '..1111..',
  '.122221.',
  '12222221',
  '12233321',
  '12231321',
  '.1233331',
  '..12221.',
  '.1222211',
  '12222213',
  '12222131',
  '12221333',
  '.1221131',
  '.122221.',
];
const PLAYER_FRAMES: Record<number, string[]> = {
  [SPR.idle]: [...BODY, '..1221..', '..1..1..', '.11..11.'],
  [SPR.run1]: [...BODY, '.12..21.', '.1....1.', '11.....1'],
  [SPR.run2]: [...BODY, '..1221..', '...11...', '..111...'],
  [SPR.jump]: [...BODY.slice(0, 12), '.1222211', '.122..21', '.11...11', '........'],
};
const SPRITE_TILES: Record<number, string[]> = {
  [SPR.ember]: [
    '...1....',
    '..121...',
    '..1221..',
    '.12321..',
    '.123321.',
    '.123321.',
    '..1221..',
    '...11...',
  ],
  [SPR.ember + 1]: [
    '....1...',
    '...121..',
    '..1221..',
    '..12321.',
    '.123321.',
    '.123321.',
    '..1221..',
    '...11...',
  ],
  [SPR.wisp]: [
    '..1111..',
    '.122221.',
    '12322321',
    '12322321',
    '12222221',
    '12222221',
    '12121221',
    '1.1.1.1.',
  ],
  [SPR.wisp + 1]: [
    '..1111..',
    '.122221.',
    '12322321',
    '12322321',
    '12222221',
    '12222221',
    '12212121',
    '.1.1.1.1',
  ],
  [SPR.spark]: [
    '3......3',
    '.2....2.',
    '..1..1..',
    '........',
    '........',
    '..1..1..',
    '.2....2.',
    '3......3',
  ],
};
for (const [tile, rows] of Object.entries(PLAYER_FRAMES)) {
  SPRITE_TILES[Number(tile)] = rows.slice(0, 8);
  SPRITE_TILES[Number(tile) + 1] = rows.slice(8, 16);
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

export { Rgb, SYSTEM_PALETTE, PALETTES, TILES, BG, SPR, textTiles, FONT_CHARS };
