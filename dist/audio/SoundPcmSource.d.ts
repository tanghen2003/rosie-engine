import type { PcmSource } from '@rosie-engine/core';
import { QuadSound } from './QuadSound.js';
declare class SoundPcmSource implements PcmSource {
    readonly delay: number;
    readonly sampleRate = 44100;
    private readonly mixer;
    private readonly waiting;
    private heard;
    private taken;
    private clock;
    private filling;
    private shifts;
    private samples;
    private used;
    private muted;
    constructor(sound: QuadSound, delay?: number);
    hear(sound?: QuadSound): void;
    seekMusic(): void;
    startSfx(): void;
    setMutedChannels(mask: number): void;
    render(left: Int16Array, right: Int16Array, count: number): void;
    private next;
    private placed;
}
export { SoundPcmSource };
