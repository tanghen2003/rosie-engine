// @ts-check
// Saffron Run's instruments and effects for the quad console's sound unit. Most are FM: a
// sine whose phase another slot moves. `sand` is a wave of soft noise made in code
// (present/sound.mjs); it runs all the time under the skiff.
/** @typedef {import('@rosie-engine/quad/audio').SoundPatch} SoundPatch */

const wave = 'sine';

/** @type {Record<string, SoundPatch>} */
const PATCHES = {
  // --- the band ---
  // A plucked lute: bright when struck, dark as it rings.
  oud: [
    { wave, ratio: 3, level: 14, out: 0, envelope: { decay: 5000, level: 8, fade: 60000 } },
    {
      wave,
      by: 0,
      depth: 9,
      out: 6,
      effect: 4,
      envelope: { attack: 60, fade: 90000, release: 14000 },
    },
  ],
  // A reed flute: breath, and a vibrato.
  ney: [
    {
      wave,
      by: 0,
      depth: 7,
      out: 5,
      effect: 4,
      envelope: { attack: 3000, decay: 8000, level: 1, release: 9000 },
      lfo: { rate: 20, pitch: 2, level: 2 },
    },
    {
      wave: 'sand',
      fixed: true,
      level: 40,
      out: 4,
      envelope: { attack: 2000, decay: 6000, level: 5, release: 6000 },
    },
  ],
  bass: [
    { wave, level: 10, out: 0, envelope: { decay: 7000, level: 7 } },
    { wave, by: 0, depth: 9, out: 6, envelope: { attack: 80, fade: 120000, release: 5000 } },
  ],
  // Hand drums: the deep stroke, the rim, and the shaker.
  dum: [
    { wave, ratio: 1.5, level: 4, out: 0, envelope: { fade: 9000 } },
    { wave, by: 0, depth: 9, out: 6, envelope: { fade: 26000 } },
  ],
  tek: [
    { wave, ratio: 2.75, level: 0, out: 0, envelope: { fade: 6000 } },
    { wave, by: 0, depth: 10, out: 5, effect: 3, envelope: { fade: 14000 } },
    { wave: 'noise', level: 12, out: 5, envelope: { fade: 8000 } },
  ],
  riq: [{ wave: 'noise', level: 10, out: 5, pan: 4, envelope: { attack: 120, fade: 7000 } }],

  // --- what happens ---
  gate: [
    { wave, ratio: 3.5, level: 16, out: 0, envelope: { fade: 50000 } },
    { wave, by: 0, depth: 9, out: 5, effect: 5, envelope: { attack: 40, fade: 130000 } },
  ],
  count: [{ wave, by: 0, depth: 8, out: 5, effect: 3, envelope: { attack: 60, fade: 26000 } }],
  bump: [
    { wave, ratio: 0.5, out: 0, envelope: { fade: 12000 } },
    { wave, by: 0, depth: 10, out: 6, envelope: { fade: 30000 } },
    { wave: 'sand', fixed: true, out: 6, envelope: { fade: 24000 } },
  ],
  // A dust devil's whirl: pitch and level swing fast.
  whirl: [
    {
      wave: 'sand',
      out: 7,
      effect: 4,
      envelope: { attack: 4000, decay: 24000, level: 2, fade: 60000 },
      lfo: { rate: 21, pitch: 7, level: 6 },
    },
  ],
  // The runner on the sand, and the wind in the sail: they sound as long as they last.
  glide: [{ wave: 'sand', out: 6, envelope: { attack: 4000, release: 8000 } }],
  wind: [
    {
      wave: 'sand',
      out: 6,
      effect: 4,
      envelope: { attack: 12000, release: 20000 },
      lfo: { rate: 12, pitch: 5, level: 4 },
    },
  ],
};

export { PATCHES };
