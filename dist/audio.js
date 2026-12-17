// @rosie-engine/quad/audio (experimental): the quad console's sound unit, in an entry of its
// own so games without sound do not bundle it. QuadSound is the command model (32 slots of
// samples or FM, 512 KiB of sound memory, part of the game's output), SoundWave, SoundPatch
// and SoundEnvelope what it plays, SoundSequencer its music, and SoundMixer the integer mixer
// that makes 44.1 kHz stereo samples of the state. SoundPcmSource streams them to a browser.
export * from './audio/SoundWave.js';
export * from './audio/SoundEnvelope.js';
export * from './audio/SoundLfo.js';
export * from './audio/SoundPatch.js';
export * from './audio/QuadSound.js';
export * from './audio/SoundSequencer.js';
export * from './audio/SoundMixer.js';
export * from './audio/SoundPcmSource.js';
