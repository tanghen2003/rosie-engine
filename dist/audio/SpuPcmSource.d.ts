import type { PcmSource } from '@rosie-engine/core';
import { MixerOptions } from './SpuMixer.js';
import { VirtualSpu } from './VirtualSpu.js';
declare class SpuPcmSource implements PcmSource {
    readonly live: VirtualSpu;
    readonly sampleRate = 44100;
    private readonly copy;
    private readonly mixer;
    private frame;
    private used;
    private muted;
    private seen;
    private shifts;
    constructor(live: VirtualSpu, o?: MixerOptions);
    seekMusic(): void;
    startSfx(): void;
    setMutedChannels(mask: number): void;
    render(left: Int16Array, right: Int16Array, count: number): void;
    private next;
    private mixAudible;
    private sync;
}
export { SpuPcmSource };
