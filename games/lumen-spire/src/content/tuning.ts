// Every number that shapes how Lumen Spire plays, in one place.
// Units: px = pixels; sub = 1/256 px; velocities in sub per frame, accelerations in sub per
// frame squared. Changing a value changes the game, so the golden test will report it.

export const SUB = 256;

export const SCREEN = {
  viewTop: 16, // scanlines 0-15 are the HUD
  viewHeight: 224, // playfield scanlines
  darkLine: 208, // once scrolling starts, scanlines from here down are the darkness
  bannerTop: 96,
  bannerBottom: 136,
};

export const PLAYER = {
  width: 8,
  height: 16,
  gravity: 80,
  jumpSpeed: 1400, // ~47 px apex
  jumpCut: 480, // releasing jump early caps upward speed here
  stompBounce: 1150,
  maxFall: 1600,
  runMax: 400,
  runAccel: { air: 32, ground: 48 },
  runFriction: { air: 12, ground: 56 },
  coyoteFrames: 6, // jump still allowed this long after walking off a ledge
  jumpBufferFrames: 6, // a jump pressed this long before landing still happens
  startX: 124, // px
};

export const CAMERA = {
  startOffset: -208, // px: the floor sits near the bottom of the view
  scrollFromHeight: 3, // tiles climbed before the darkness starts rising
  baseSpeed: 40, // sub/frame
  pixelsPerSpeedStep: 50, // +1 sub/frame per this many px of best height
  maxSpeed: 224,
  followOffset: 104, // px: keep the player's feet this far below the top of the view
  easeShift: 3, // catch up by 1/8 of the distance per frame
};

export const TOWER = {
  tile: 8,
  columns: 32,
  wallLeft: 2, // columns 0-1 and 30-31 are walls
  wallRight: 29,
  rowsPerPlatform: 5, // 40 px between ledges, below the jump height
  controlEvery: 4, // ledge positions are interpolated between control points
  controlRange: 20,
  controlMin: 3,
  // [below platform row, main ledge width]
  mainWidth: [
    [10, 6],
    [40, 5],
    [90, 4],
    [Infinity, 3],
  ] as const,
  // [below platform row, extra ledges]; past the last entry: 0 or 1 by hash
  extras: [
    [20, 2],
    [60, 1],
  ] as const,
  extraStartRange: 26, // extra ledges start in columns wallLeft .. wallLeft + 25
  extraMinWidth: 2,
  extraWidthRange: 4,
  cacheRows: 512,
};

export const OBJECTS = {
  capacity: 32,
  spawnAheadPx: 48,
  despawnBelowPx: 16,
  emberEvery: 3, // about one platform row in three
  emberLift: 12, // px above the ledge
  wispFromRow: 5,
  wispChance: (p: number) => Math.min(55, 8 + p), // percent
  wispSpeed: (p: number) => 96 + Math.min(p, 100) * 2,
  wispLift: 26, // px above the ledge
  wispBobHalf: 6, // px
  stompWindow: 4, // px: feet this close to a wisp's top count as landing on it
  sparkFrames: 16,
  size: 8,
};

export const SCORE = { ember: 25, stomp: 50 };

export const FALL = { frames: 60, pop: 900 };
