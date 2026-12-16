type LoopPoints = {
    start: number;
    end: number;
};
declare function resolveLoop(loop: LoopPoints | undefined, duration: number): LoopPoints;
declare function loopResumeOffset(position: number, loop: LoopPoints): number;
declare class PlaybackPosition {
    private position;
    private startedAt;
    get playing(): boolean;
    start(now: number, offset?: number): void;
    pause(now: number): number;
    reset(): void;
    current(now: number): number;
}
export { LoopPoints, resolveLoop, loopResumeOffset, PlaybackPosition };
