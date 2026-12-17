type NesOamEntry = {
    x: number;
    y: number;
    tile: number;
    attr: number;
    slot: number;
};
declare class NesOamBuffer {
    private pending;
    private visible;
    private dirty;
    commits: number;
    get entries(): readonly NesOamEntry[];
    reset(): void;
    queue(entries: readonly NesOamEntry[]): void;
    publish(busy: boolean): boolean;
    bytes(): Uint8Array;
}
export { NesOamEntry, NesOamBuffer };
