import { NesApuScore } from './NesApuSynth.js';
import { ApuRegion } from './ApuTables.js';
type ApuNoteChannel = 'pulse1' | 'pulse2' | 'triangle' | 'noise';
type ApuNote = {
    channel: ApuNoteChannel;
    frame: number;
    frames: number;
    pitch: number;
    volume?: number;
    duty?: number;
};
declare function notePeriod(n: number, channel: 'pulse1' | 'pulse2' | 'triangle', region?: ApuRegion): number;
declare function scoreFromNotes(notes: readonly ApuNote[], o: {
    frames: number;
    loop?: number;
    region?: ApuRegion;
}): NesApuScore;
export { ApuNote, ApuNoteChannel, notePeriod, scoreFromNotes };
