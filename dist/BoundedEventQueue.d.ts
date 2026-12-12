type EventFlushOrder = 'oldest-first' | 'newest-first';
type BoundedEventQueueOptions = {
    capacity: number;
    order?: EventFlushOrder;
    deferralWrap?: number;
};
declare class BoundedEventQueue<T> {
    private readonly pending;
    private deferred;
    readonly capacity: number;
    readonly order: EventFlushOrder;
    readonly deferralWrap: number;
    constructor(options: BoundedEventQueueOptions);
    get size(): number;
    get deferredBoundaries(): number;
    push(event: T): boolean;
    clear(): void;
    flush(deliver: (event: T) => void): void;
    onBoundary(busy: boolean, deliver: (event: T) => void): boolean;
    resumeDeferred(deliver: (event: T) => void): boolean;
}
export { BoundedEventQueue, BoundedEventQueueOptions, EventFlushOrder };
