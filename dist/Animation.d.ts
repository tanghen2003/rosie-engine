declare function advanceAnimation(frame: number, timer: number, duration: number, length: number): {
    shown: number;
    frame: number;
    timer: number;
};
declare function blinkVisibility(countdown: number, phase: number, hidden?: boolean, mask?: number): {
    countdown: number;
    visible: boolean;
};
declare function meterSegments(value: number, segments: number, unitsPerSegment: number): number[];
export { advanceAnimation, blinkVisibility, meterSegments };
