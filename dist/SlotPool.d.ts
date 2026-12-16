type SlotRecord<Owner extends string, T = unknown> = {
    slot: number;
    owner: Owner;
    value: T;
};
declare const STOP_VISIT: unique symbol;
type VisitResult = void | typeof STOP_VISIT;
declare function visitSlotRange(capacity: number, first: number, last: number, visit: (slot: number) => boolean | VisitResult): void;
declare class SlotPool<Owner extends string> {
    readonly capacity: number;
    private readonly allowed;
    private readonly records;
    constructor(capacity: number, allowed: (slot: number, owner: Owner) => boolean);
    get size(): number;
    get<T = unknown>(slot: number, owner?: Owner): SlotRecord<Owner, T> | undefined;
    entries<T = unknown>(owner?: Owner): SlotRecord<Owner, T>[];
    visit(first: number, last: number, handler: (record: SlotRecord<Owner>) => VisitResult): void;
    visitOwner<T>(owner: Owner, first: number, last: number, handler: (record: SlotRecord<Owner, T>) => VisitResult): void;
    slotOf(owner: Owner, value: unknown): number;
    claim(slot: number, owner: Owner, value: unknown, replace?: Owner): boolean;
    allocateRange(owner: Owner, value: unknown, first: number, last: number): number;
    release(slot: number, owner: Owner): boolean;
    clearOwner(owner: Owner): void;
    retain(owner: Owner, values: readonly unknown[]): void;
    clear(): void;
}
export { SlotRecord, STOP_VISIT, VisitResult, visitSlotRange, SlotPool };
