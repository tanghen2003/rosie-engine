// @ts-check
// The harbour at night: one area, one character per cell (64 world units). Row 0 is the
// far (north) side of the screen; the dock and the water are near the camera.
//   #  concrete wall          C  shipping container     b  crate stack
//   .  concrete floor         ,  dock planks            ~  water
//   S  start (on the dock)    E  exit gate (in the north wall)

const MAP = [
  '#####################E##',
  '#.bb.......#.......CC..#',
  '#.bb.......#.......CC..#',
  '#..........#...........#',
  '#...CC.....#....bb.....#',
  '#...CC..b..#....bb.....#',
  '#.......b..............#',
  '#..........#.....CC....#',
  '####..######.....CC....#',
  'C,,,,,,,,,,,,,,,,,,,,,,C',
  'C,bb,,,,,,CC,,,,,,,bb,,C',
  'C,S,,,,,,,CC,,,,,,,,,,,C',
  '~~~~~~~~~~~~~~~~~~~~~~~~',
  '~~~~~~~~~~~~~~~~~~~~~~~~',
];

// What each character is. Heights are world units above the floor; water lies below it.
/** @typedef {{ look: string, solid?: boolean, height?: number, start?: boolean, exit?: boolean }} TileKind */
/** @type {Record<string, TileKind>} */
const TILES = {
  '#': { look: 'wall', solid: true, height: 128 },
  C: { look: 'container', solid: true, height: 144 },
  b: { look: 'crate', solid: true, height: 56 },
  '~': { look: 'water', solid: true },
  '.': { look: 'concrete' },
  ',': { look: 'planks' },
  S: { look: 'planks', start: true },
  E: { look: 'exit', exit: true },
};

export { MAP, TILES };
