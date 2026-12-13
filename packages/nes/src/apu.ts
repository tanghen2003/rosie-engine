// @rosie-engine/nes/apu: the NES sound chip's waveforms, in an entry of its own so games that
// play recorded audio (ChipAudioSink, or their own AudioSink) do not bundle it.
//
// NesApuSynth plays scores (register writes per video frame) for the console's sound
// commands (VirtualApu's music, effect and muted channels) as PCM. Apu2A03 is the chip it
// runs: pulse, triangle, noise and DMC channels, frame counter and mixer. scoreFromNotes
// writes a score from notes. NesApuPcm streams it to a host as a PcmSource.
export { Apu2A03, ApuState, ApuTarget } from './Apu2A03.js';
export { ApuRegion } from './ApuTables.js';
export { PulseState, TriangleState, NoiseState } from './ApuChannels.js';
export { DmcState, DMC_MEMORY } from './ApuDmc.js';
export {
  ApuRegisterWrite,
  NesApuScore,
  NesApuBank,
  NesApuSynthOptions,
  NesApuSynth,
} from './NesApuSynth.js';
export { ApuNote, ApuNoteChannel, notePeriod, scoreFromNotes } from './ApuNotes.js';
export { NesApuPcmOptions, NesApuPcm } from './NesApuPcm.js';
