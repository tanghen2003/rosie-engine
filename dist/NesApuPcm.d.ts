import type { PcmSource } from '@rosie-engine/core';
import { NesApuSynth } from './NesApuSynth.js';
type NesApuPcmOptions = {
    dcBlock?: boolean;
};
declare class NesApuPcm implements PcmSource {
    private readonly synth;
    readonly sampleRate: number;
    private readonly perFrame;
    private readonly dcBlock;
    private track;
    private musicAt;
    private sfx;
    private sfxAt;
    private sfxEnd;
    private muted;
    private musicFrame;
    private musicKey;
    private sfxFrame;
    private sfxKey;
    private lastIn;
    private lastOut;
    constructor(synth: NesApuSynth, options?: NesApuPcmOptions);
    seekMusic(track: string | null, frame: number): void;
    startSfx(id: string | null, framesLeft: number): void;
    setMutedChannels(mask: number): void;
    render(left: Int16Array, right: Int16Array, count: number): void;
    private musicSample;
    private sfxSample;
    private highPass;
}
export { NesApuPcmOptions, NesApuPcm };
