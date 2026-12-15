// @ts-check
// The shared drawings, as material letters: each 2D era gives every letter one of its own
// colors (3 a sprite on the NES, up to 15 on the SNES). '.' is empty.
// K outline, D H h suit (dark, plain, light), S face, V eyes, W badge, B b boots and gloves.
const BODY = [
  '................',
  '.....KKKKKK.....',
  '....KHHHHhhK....',
  '...KHHHHHHhhK...',
  '...KHHHHHHHhK...',
  '...KDHHKKKKKK...',
  '...KDHKSSVSVK...',
  '...KDHKSSVSVK...',
  '...KDHKSSSSSK...',
  '....KDDKKKKK....',
  '...KKKDDHHKK....',
  '..KHHKHHHhKHK...',
  '..KHDKHHWhKHhK..',
  '..KHDKHHHHKHhK..',
  '..KDDKDHHHKDHK..',
  '..KBBKDDHHKBbK..',
  '...KKKBBBBBKK...',
  '....KBBBBBBK....',
];
const LEGS = {
  stand: [
    '....KDHKKDHK....',
    '....KDHKKDHK....',
    '....KDHKKDHK....',
    '...KBBBKKBBBK...',
    '...KBBbKKBBbK...',
    '...KKKKKKKKKK...',
  ],
  stride: [
    '....KDHKKDHK....',
    '...KDHK..KDHK...',
    '..KBDHK..KDHHK..',
    '..KBBK....KBBBK.',
    '..KBBK....KBBbK.',
    '...KK.....KKKKK.',
  ],
  pass: [
    '....KDDHHHK.....',
    '.....KDHHK......',
    '.....KDHHK......',
    '....KBBBBBK.....',
    '....KBBBBbK.....',
    '....KKKKKKK.....',
  ],
  jump: [
    '...KDHHKKDHHK...',
    '...KDHK..KDHK...',
    '..KBBK...KDHK...',
    '..KBBK..KBBBK...',
    '...KK...KBBbK...',
    '........KKKKK...',
  ],
};
const POSES = Object.values(LEGS).map((legs) => [...BODY, ...legs]);
const POSE = { stand: 0, stride: 1, pass: 2, jump: 3 };

// The foe, 32 x 32: 0 empty, 1..12 the ball from dark rim to highlight, 13 eye, 14 pupil.
function foePixel(/** @type {number} */ x, /** @type {number} */ y) {
  const dx = 2 * x - 31,
    dy = 2 * y - 31;
  if (dx * dx + dy * dy > 900) return 0;
  const eye = dx * dx + dy * dy * 2;
  if (eye < 40) return 14;
  if (eye < 220) return 13;
  if (dx * dx + dy * dy > 760) return 1;
  const lx = dx + 12,
    ly = dy + 16;
  return Math.max(2, 12 - Math.floor((lx * lx + ly * ly) / 170));
}

// A stud that circles the foe, 8 x 8, in the foe's shades.
const STUD = [
  '..1111..',
  '.1cc771.',
  '1cc77741',
  '1c777741',
  '17777441',
  '17774441',
  '.144441.',
  '..1111..',
].map((r) => [...r].map((c) => (c === '.' ? 0 : parseInt(c, 16))));

// What stands behind the room at a pixel: sky, star, moon, or a far or near hill (with
// its lit edge). The slopes repeat, so the pictures cut into few different tiles.
const STARS = new Set(['20,22', '52,60', '77,18', '108,43', '123,9', '186,20', '213,70', '240,33']);
const tri = (/** @type {number} */ x, /** @type {number} */ period) =>
  Math.abs((((x % period) + period) % period) - period / 2);
function backdrop(/** @type {number} */ x, /** @type {number} */ y) {
  const near = 136 + (tri(x + 24, 128) >> 1),
    far = 96 + tri(x, 96);
  if (y >= near) return y < near + 2 ? 'nearEdge' : 'near';
  if (y >= far) return y < far + 2 ? 'farEdge' : 'far';
  const mx = x - 148,
    my = y - 34;
  if (mx * mx + my * my < 170) return 'moon';
  return STARS.has(`${x},${y}`) ? 'star' : 'sky';
}

export { POSES, POSE, foePixel, STUD, backdrop };
