import { FrameInput } from './FrameInput.js';
import { InputTape } from './GameHarness.js';
declare const TAPE_FORMAT = "retro-engine-tape";
declare const TAPE_VERSION = 2;
declare const GENERIC_TAPE_VERSION = 3;
declare const AXIS_TAPE_VERSION = 4;
declare const DEFAULT_MAX_TAPE_FRAMES = 10000000;
type DecodeTapeOptions<Input = FrameInput, Start = number> = {
    maxFrames?: number;
    input?: (value: unknown) => Input;
    start?: (value: unknown) => Start;
};
type EncodedFrame = [number, number] | [number, number, number[]] | {
    h: number;
    e?: number[];
    c?: string[];
    a?: number[];
};
type TapeFileV2 = {
    format: typeof TAPE_FORMAT;
    version: 2 | 4;
    seed: number;
    frames: EncodedFrame[];
};
type TapeFileV3<Input = unknown, Start = unknown> = {
    format: typeof TAPE_FORMAT;
    version: 3;
    seed: Start;
    frames: [number, Input][];
};
declare function encodeTape(tape: InputTape<FrameInput>): TapeFileV2;
declare function encodeTape<Input, Start>(tape: InputTape<Input, Start>): TapeFileV2 | TapeFileV3<Input, Start>;
declare function decodeTape(data: unknown, options?: DecodeTapeOptions): InputTape<FrameInput>;
declare function decodeTape<Input, Start = number>(data: unknown, options: DecodeTapeOptions<Input, Start>): InputTape<Input, Start>;
export { TAPE_FORMAT, TAPE_VERSION, GENERIC_TAPE_VERSION, AXIS_TAPE_VERSION, DEFAULT_MAX_TAPE_FRAMES, DecodeTapeOptions, EncodedFrame, TapeFileV2, TapeFileV3, encodeTape, decodeTape, };
