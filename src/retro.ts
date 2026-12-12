// @rosie-engine/core/retro: helpers that model how retro hardware and original games
// behave (fixed-point camera travel with 16-bit wrap, CPU-time slowdown and lag frames,
// masked terrain overrides from original data, one sound-effect voice that takes over
// music channels). Hardware-independent, but only useful when matching that behaviour.
//
// They are also exported from the main entry for compatibility throughout 1.x; import
// them from here. The main entry is planned to drop them in 2.0.
export * from './CycleBudget.js';
export * from './FrameScheduler.js';
export * from './MaskedTileLookup.js';
export * from './ScrollCamera.js';
export * from './SoundArbiter.js';
