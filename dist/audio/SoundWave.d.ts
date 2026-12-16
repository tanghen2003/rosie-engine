type SoundLoop = 'normal' | 'reverse' | 'alternate';
type SoundWave = {
    data: Int16Array | Int8Array;
    root?: number;
    loop?: SoundLoop;
    start?: number;
    end?: number;
};
declare const STEP_BITS = 18;
declare function slotStep(up: number): number;
declare function waveAt(w: Required<Omit<SoundWave, 'loop'>> & Pick<SoundWave, 'loop'>, i: number): number;
declare function checkWave(name: string, w: SoundWave): {
    loop?: SoundLoop | undefined;
    data: Int16Array<ArrayBufferLike> | Int8Array<ArrayBufferLike>;
    root: number;
    start: number;
    end: number;
};
declare function sineWave(): SoundWave;
export { SoundWave, SoundLoop, STEP_BITS, checkWave, sineWave, slotStep, waveAt };
