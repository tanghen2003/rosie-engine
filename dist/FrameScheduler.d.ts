type ScheduledFrameKind = 'logic' | 'extra' | 'wait' | 'lag';
type FrameSchedulerHooks = {
    logic: () => boolean;
    wait: () => void;
    publish: (busy: boolean) => void;
};
declare class FrameScheduler {
    private readonly period;
    private counted;
    private pendingWait;
    constructor(period?: number);
    reset(): void;
    get phase(): number;
    get waiting(): boolean;
    runFrame(hooks: FrameSchedulerHooks, lag?: boolean): ScheduledFrameKind;
}
export { FrameScheduler, FrameSchedulerHooks, ScheduledFrameKind };
