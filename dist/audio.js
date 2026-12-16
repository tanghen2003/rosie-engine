// @rosie-engine/poly/audio (experimental): sound in the style of the 32-bit consoles, in an
// entry of its own so games without it do not bundle it. VirtualSpu is the command model
// (24 voices, 512 KiB of sound memory, part of the game state), BlockAdpcm the compressed
// sample format, SpuEnvelope the volume envelopes and SpuMixer the integer mixer that
// renders a frame of 44.1 kHz stereo samples from the state. SpuSequencer plays sequenced
// music (SpuSong, read from SEQ files by readSeq) on the unit's voices, with banks of tones
// (SpuBank, read from VAB files by readVab).
export * from './audio/BlockAdpcm.js';
export * from './audio/SpuEnvelope.js';
export * from './audio/VirtualSpu.js';
export * from './audio/SpuReverb.js';
export * from './audio/SpuMixer.js';
export * from './audio/SpuPcmSource.js';
export * from './audio/SpuSong.js';
export * from './audio/SpuSequencer.js';
export * from './audio/SpuSeqFile.js';
export * from './audio/SpuVabFile.js';
