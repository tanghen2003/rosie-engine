declare class FixedFrameClock {
    private readonly stepMs;
    private readonly debitBeforeStep;
    private last;
    private accumulator;
    constructor(stepMs: number, debitBeforeStep?: boolean);
    advance(now: number, step: () => void): void;
}
export { FixedFrameClock };
