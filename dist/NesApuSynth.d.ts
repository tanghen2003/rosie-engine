import { AudioCommandState } from '@rosie-engine/core';
import { ApuTarget } from './Apu2A03.js';
import { ApuRegion } from './ApuTables.js';
type ApuRegisterWrite = {
    frame: number;
    target: ApuTarget;
    reg?: number;
    value: number;
};
type NesApuScore = {
    frames: number;
    loop?: number;
    writes: readonly ApuRegisterWrite[];
};
type NesApuBank = {
    songs?: Readonly<Record<string, NesApuScore>>;
    sfx?: Readonly<Record<string, NesApuScore>>;
    dmcMemory?: Uint8Array;
};
type NesApuSynthOptions = {
    region?: ApuRegion;
    fps?: number;
    samplesPerFrame?: number;
};
declare class NesApuSynth {
    private readonly bank;
    readonly fps: number;
    readonly samplesPerFrame: number;
    readonly sampleRate: number;
    private readonly region;
    private readonly streams;
    constructor(bank: NesApuBank, options?: NesApuSynthOptions);
    renderMusic(track: string, fromFrame: number, frames: number, mutedMask?: number): Int16Array;
    renderSfx(id: string, fromFrame: number, frames: number): Int16Array;
    sfxFrames(id: string): number;
    frame(state: AudioCommandState): Int16Array;
    private buffer;
    private stream;
}
export { ApuRegisterWrite, NesApuScore, NesApuBank, NesApuSynthOptions, NesApuSynth };
