// @rosie-engine/nes/apu: the NES sound chip's waveforms, in an entry of its own so games that
// play recorded audio (ChipAudioSink, or their own AudioSink) do not bundle it.
//
// NesApuSynth plays scores (register writes per video frame) for the console's sound
// commands (VirtualApu's music, effect and muted channels) as PCM. Apu2A03 is the chip it
// runs: pulse, triangle, noise and DMC channels, frame counter and mixer. scoreFromNotes
// writes a score from notes. NesApuPcm streams it to a host as a PcmSource.
export { Apu2A03 } from './Apu2A03.js';
export { DMC_MEMORY } from './ApuDmc.js';
export { NesApuSynth, } from './NesApuSynth.js';
export { notePeriod, scoreFromNotes } from './ApuNotes.js';
export { NesApuPcm } from './NesApuPcm.js';
