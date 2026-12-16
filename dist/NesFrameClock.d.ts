declare const NES_NTSC_FRAME_MS: number;
declare const NES_PAL_FRAME_MS: number;
type NesFrameStep<S, I> = (previous: S, input: I) => S;
declare class NesFrameClock<S, I> {
    private readonly initial;
    private readonly step;
    videoFrames: number;
    normalFrames: number;
    busyFrames: number;
    audioBoundaries: number;
    state: S;
    stateUncertain: boolean;
    constructor(initial: S, step: NesFrameStep<S, I>);
    reset(preserveState?: boolean): void;
    publish(busy: boolean, input: I | null, audioServiced?: boolean): void;
}
declare const NES_NTSC_CPU_CYCLES_PER_FRAME = 29780.5;
export { NES_NTSC_CPU_CYCLES_PER_FRAME, NES_NTSC_FRAME_MS, NES_PAL_FRAME_MS, NesFrameClock, NesFrameStep, };
