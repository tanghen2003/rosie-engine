type InputEdge = {
    button: number;
    down: boolean;
};
type FrameInput = {
    held: number;
    edges?: InputEdge[];
    commands?: string[];
    axes?: number[];
};
declare const AXIS_MIN = -128;
declare const AXIS_MAX = 127;
declare function validateFrameInput(input: FrameInput): FrameInput;
declare function frameEdgeMasks(input: FrameInput): {
    pressed: number;
    released: number;
};
declare function frameAxis(input: FrameInput | number, index: number): number;
declare function framesFromHeldMasks(masks: readonly number[], initial?: number): FrameInput[];
declare function heldMasks(frames: readonly FrameInput[]): number[];
export { InputEdge, FrameInput, AXIS_MIN, AXIS_MAX, validateFrameInput, frameAxis, frameEdgeMasks, framesFromHeldMasks, heldMasks, };
