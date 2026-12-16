import { VirtualSpu } from './VirtualSpu.js';
type MixerOptions = {
    interpolation?: 'nearest' | 'linear';
};
declare class SpuMixer {
    readonly spu: VirtualSpu;
    readonly interpolation: 'nearest' | 'linear';
    private readonly decoded;
    private readonly out;
    private readonly left;
    private readonly right;
    private readonly send;
    private reverb;
    private lastFrame;
    private lastChanges;
    constructor(spu: VirtualSpu, o?: MixerOptions);
    mix(): Int16Array;
    reset(): void;
    private updateReverb;
    private addVoice;
    private finish;
    private pcm;
}
export { SpuMixer, MixerOptions };
