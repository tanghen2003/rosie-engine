import { SpuReverbSettings } from './VirtualSpu.js';
declare class SpuReverb {
    readonly settings: Readonly<SpuReverbSettings>;
    private readonly lines;
    private readonly pos;
    private saved;
    constructor(settings: Readonly<SpuReverbSettings>);
    step(x: number): number;
    clear(): void;
    mark(): void;
    rewind(): void;
}
export { SpuReverb };
