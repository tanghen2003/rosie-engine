// The one stage of Cinder Tide, as a script in stage frames (the stage clock stops while a
// boss is on screen). Each wave: [frame, kind, path, y in pixels, count, frames between,
// item dropped by the last one ('P' power, 'B' bomb, or '')].
// Paths: wave (a sine flight), line (straight), swoop (in, stop, fire, out), rise (a
// diagonal from the bottom or top half), sail (barges on the sea).

/** @type {[number, string, string, number, number, number, string][]} */
const WAVES = [
  [60, 'dart', 'wave', 70, 5, 14, ''],
  [210, 'dart', 'wave', 170, 5, 14, ''],
  [360, 'moth', 'swoop', 60, 3, 28, ''],
  [440, 'kite', 'line', 110, 1, 0, 'P'],
  [560, 'dart', 'rise', 200, 6, 12, ''],
  [660, 'barge', 'sail', 196, 2, 80, ''],
  [780, 'moth', 'swoop', 170, 3, 28, ''],
  [900, 'dart', 'wave', 100, 8, 10, ''],
  [1040, 'kite', 'line', 70, 1, 0, 'P'],
  [1060, 'dart', 'rise', 40, 6, 12, ''],
  [1180, 'barge', 'sail', 214, 3, 60, ''],
  [1220, 'moth', 'swoop', 110, 4, 24, ''],
  [1380, 'dart', 'wave', 60, 6, 10, ''],
  [1390, 'dart', 'wave', 180, 6, 10, ''],
  // The mid-boss comes at SPINDLE_AT.
  [1620, 'kite', 'line', 150, 1, 0, 'B'],
  [1700, 'dart', 'rise', 210, 8, 10, ''],
  [1820, 'moth', 'swoop', 50, 3, 24, ''],
  [1840, 'moth', 'swoop', 190, 3, 24, ''],
  [1980, 'barge', 'sail', 200, 3, 60, ''],
  [2040, 'dart', 'wave', 120, 10, 9, ''],
  [2200, 'kite', 'line', 90, 1, 0, 'P'],
  [2260, 'dart', 'rise', 30, 6, 10, ''],
  [2300, 'dart', 'rise', 214, 6, 10, ''],
  [2440, 'moth', 'swoop', 120, 5, 20, ''],
  [2600, 'barge', 'sail', 208, 4, 50, ''],
  [2640, 'dart', 'wave', 70, 8, 10, ''],
  [2760, 'dart', 'wave', 170, 8, 10, ''],
  [2900, 'kite', 'line', 130, 1, 0, 'B'],
  [2960, 'moth', 'swoop', 80, 4, 20, ''],
  [3000, 'moth', 'swoop', 160, 4, 20, ''],
  [3140, 'barge', 'sail', 196, 3, 50, ''],
  [3180, 'dart', 'rise', 214, 8, 9, ''],
  [3200, 'dart', 'rise', 30, 8, 9, ''],
  [3340, 'kite', 'line', 60, 1, 0, 'P'],
  [3360, 'kite', 'line', 170, 1, 0, ''],
  [3480, 'moth', 'swoop', 40, 4, 18, ''],
  [3500, 'moth', 'swoop', 200, 4, 18, ''],
  [3640, 'dart', 'wave', 90, 12, 8, ''],
  [3660, 'dart', 'wave', 160, 12, 8, ''],
  [3800, 'barge', 'sail', 210, 4, 40, ''],
  [3840, 'moth', 'swoop', 120, 6, 16, ''],
  [3980, 'kite', 'line', 120, 1, 0, 'B'],
];

const SPINDLE_AT = 1560;
const WARDEN_AT = 4260;

export { WAVES, SPINDLE_AT, WARDEN_AT };
