import { AudioCommandState, RasterOutput, SnapshottableOutput } from '@rosie-engine/core';
import { Stage } from './Stage.js';
type SoundUnit = AudioCommandState & {
    snapshot(): unknown;
    restore(data: unknown): void;
};
declare class StageOutput<A extends SoundUnit> implements RasterOutput, SnapshottableOutput {
    readonly stage: Stage;
    readonly audio: A;
    constructor(stage: Stage, audio: A);
    get width(): number;
    get height(): number;
    render(): Uint8ClampedArray;
    snapshot(): {
        version: number;
        audio: unknown;
    };
    restore(data: unknown): void;
}
export { StageOutput, SoundUnit };
