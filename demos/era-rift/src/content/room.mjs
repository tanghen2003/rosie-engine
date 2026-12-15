// @ts-check
// The room every era draws: 16 x 14 blocks of 16 pixels ('#' is solid), and the numbers of
// the rules. Speeds are in 1/256 pixel a frame.
const W = 256,
  H = 224,
  BLOCK = 16;

const ROOM = [
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
  '................',
  '......####......',
  '................',
  '.###........###.',
  '................',
  '................',
  '################',
  '################',
];

// The player's hit box round the foot point: 5 pixels to each side, 22 up.
const PLAYER = { half: 5, tall: 22, run: 384, jump: 1300, cut: 400, gravity: 64, fall: 1280 };
const HURT = { frames: 70, stun: 18, push: 448, hop: 640 };
const FOE = { radius: 13, x: 128, y: 62, spanX: 84, spanY: 14 };

// The SNES band is BAND pixels wide: the NES is left of it, the 32-bit picture right.
// The state's `rift` is the band's right edge; at the ends one era fills the picture.
const BAND = 80;
const RIFT = { start: 168, speed: 2, min: -8, max: W + BAND + 8 };

export { W, H, BLOCK, ROOM, PLAYER, HURT, FOE, BAND, RIFT };
