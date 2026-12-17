type CycleBudgetSnapshot = {
    remaining: number | null;
    fractionalPhase: number;
    lags: number;
};
declare class CycleBudget {
    readonly frameCycles: number;
    readonly reserveCycles: number;
    private remaining;
    private fractionalPhase;
    private lags;
    constructor(frameCycles: number, reserveCycles?: number);
    get lagCount(): number;
    get pendingCycles(): number | null;
    reset(): void;
    snapshot(): CycleBudgetSnapshot;
    restore(s: CycleBudgetSnapshot): void;
    shouldLag(estimatedCycles: number): boolean;
}
type WorkloadWeights<K extends string> = {
    readonly base: number;
} & Readonly<Record<K, number>>;
declare function estimateWorkload<K extends string>(weights: WorkloadWeights<K>, counts: Readonly<Record<K, number | boolean>>): number;
export { CycleBudget, CycleBudgetSnapshot, WorkloadWeights, estimateWorkload };
