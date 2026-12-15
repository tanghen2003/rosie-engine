// @ts-check
// The planes' colors. Each list is one palette of 16; its first is transparent.

/** @type {(number[] | null)[]} */
const SAND = [
  null,
  [226, 170, 104], // sand, light to dark
  [214, 156, 92],
  [200, 142, 82],
  [184, 126, 74],
  [240, 190, 124], // a crest
  [196, 152, 116], // the trail: packed earth, light to dark
  [180, 136, 104],
  [160, 116, 92],
  [136, 96, 80], // ruts
  [232, 216, 184], // edge stones
  [124, 92, 84],
];
/** @type {(number[] | null)[]} */
const ROCK = [
  null,
  [208, 124, 92], // far tableland: haze, light, shade
  [184, 100, 80],
  [156, 80, 76],
  [232, 168, 124],
  [132, 68, 72],
];
/** @type {(number[] | null)[]} */
const SKY = [
  null,
  [255, 244, 224], // cloud, light to dark
  [248, 216, 192],
  [228, 180, 172],
  [255, 240, 176], // sun
  [255, 212, 120],
  [255, 180, 96],
];
/** @type {(number[] | null)[]} */
const INK = [
  null,
  [252, 244, 224], // letters and their shadow
  [44, 20, 40],
  [255, 200, 72], // bars: full, its dark edge, empty
  [196, 112, 48],
  [84, 48, 72],
  [112, 224, 216],
  [40, 136, 152],
];
// The dust devil's 15 colors go round, so they start and end alike.
const DUST = Array.from({ length: 15 }, (_, i) => {
  const t = Math.abs(i - 7);
  return [136 + t * 17, 88 + t * 18, 60 + t * 16];
});

// The sky from top to horizon, when a run starts and at its end.
const DAY = [
  [64, 120, 192],
  [148, 184, 208],
  [248, 220, 168],
];
const DUSK = [
  [44, 32, 92],
  [148, 64, 112],
  [252, 136, 80],
];

export { SAND, ROCK, SKY, INK, DUST, DAY, DUSK };
