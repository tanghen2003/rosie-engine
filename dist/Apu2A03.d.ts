import { ApuRegion } from './ApuTables.js';
import { PulseState, TriangleState, NoiseState } from './ApuChannels.js';
import { DmcState } from './ApuDmc.js';
type ApuTarget = 'pulse1' | 'pulse2' | 'triangle' | 'noise' | 'dmc' | 'status' | 'frameCounter';
type ApuState = {
    pulse1: PulseState;
    pulse2: PulseState;
    triangle: TriangleState;
    noise: NoiseState;
    dmc: DmcState;
    frameMode: 4 | 5;
    frameCycle: number;
    frameStep: number;
};
declare class Apu2A03 {
    state: ApuState;
    private readonly noisePeriods;
    private readonly dmcRates;
    readonly memory: Uint8Array;
    constructor(region?: ApuRegion, memory?: Uint8Array);
    write(target: ApuTarget, reg: number, value: number): void;
    private writeStatus;
    level(mute?: number): number;
    run(cycles: number, mute?: number): number;
    private advance;
    private quarterFrame;
    private halfFrame;
}
export { ApuTarget, ApuState, Apu2A03 };
