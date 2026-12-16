import { RasterOutput, SnapshottableOutput } from '@rosie-engine/core';
import { PlaneUnit } from './PlaneUnit.js';
import { PlaneSnapshot } from './PlaneState.js';
import { ProcessorSnapshot, QuadProcessor } from './QuadProcessor.js';
declare const QUAD_SNAPSHOT_VERSION = 1;
type QuadConsoleOptions = {
    width?: number;
    height?: number;
    maxCommands?: number;
    keepPictures?: boolean;
    sound?: SnapshottableOutput;
};
type QuadConsoleSnapshot = {
    version: number;
    sprites: ProcessorSnapshot;
    planes: PlaneSnapshot;
    sound?: unknown;
};
declare class QuadConsole implements RasterOutput, SnapshottableOutput {
    readonly width: number;
    readonly height: number;
    readonly keepPictures: boolean;
    readonly sprites: QuadProcessor;
    readonly planes: PlaneUnit;
    private readonly soundUnit;
    readonly frame: Uint8ClampedArray;
    constructor(o?: QuadConsoleOptions);
    begin(erase?: number): void;
    end(): void;
    render(): Uint8ClampedArray;
    snapshot(): QuadConsoleSnapshot;
    restore(data: unknown): void;
}
export { QuadConsole, QuadConsoleOptions, QuadConsoleSnapshot, QUAD_SNAPSHOT_VERSION };
