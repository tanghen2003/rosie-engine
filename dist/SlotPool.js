// Returned from a visitor to stop the visit. Anything else (including `false`) continues,
// so a helper's boolean result returned from a visitor cannot end the loop by accident.
const STOP_VISIT = Symbol('stop visit');
// Visit indices, not a snapshot of occupied objects. A handler may retire or
// replace a later slot; its current occupant is resolved only when reached.
// Legacy rule, kept for existing code: this low-level visitor also stops when `visit`
// returns `false`. Prefer ObjectTable.forEachActive / SlotPool.visit with STOP_VISIT.
function visitSlotRange(capacity, first, last, visit) {
    if (!Number.isInteger(first) ||
        !Number.isInteger(last) ||
        first < 0 ||
        first >= capacity ||
        last < 0 ||
        last >= capacity)
        throw RangeError(`slot range ${first}..${last} (capacity ${capacity})`);
    const step = first <= last ? 1 : -1;
    for (let slot = first;; slot += step) {
        const r = visit(slot);
        if (r === false || r === STOP_VISIT || slot === last)
            return;
    }
}
class SlotPool {
    constructor(capacity, allowed) {
        this.capacity = capacity;
        this.allowed = allowed;
        if (!Number.isInteger(capacity) || capacity < 1)
            throw RangeError('slot pool capacity');
        this.records = Array(capacity).fill(undefined);
    }
    get size() {
        return this.records.filter(Boolean).length;
    }
    get(slot, owner) {
        const r = this.records[slot];
        return r && (owner === undefined || r.owner === owner)
            ? r
            : undefined;
    }
    entries(owner) {
        return this.records.filter((r) => !!r && (owner === undefined || r.owner === owner));
    }
    // The caller chooses traversal order and owner filters.
    // Return STOP_VISIT from the handler to stop.
    visit(first, last, handler) {
        visitSlotRange(this.capacity, first, last, (slot) => {
            const record = this.records[slot];
            if (record && handler(record) === STOP_VISIT)
                return STOP_VISIT;
            return undefined;
        });
    }
    visitOwner(owner, first, last, handler) {
        this.visit(first, last, (r) => {
            if (r.owner === owner)
                return handler(r);
        });
    }
    slotOf(owner, value) {
        return this.records.findIndex((r) => r?.owner === owner && r.value === value);
    }
    claim(slot, owner, value, replace) {
        if (!Number.isInteger(slot) || slot < 0 || slot >= this.capacity || !this.allowed(slot, owner))
            throw Error(`slot ${slot} is not allowed for owner ${owner}`);
        const old = this.records[slot];
        if (old && old.owner !== owner && old.owner !== replace)
            return false;
        this.records[slot] = { slot, owner, value };
        return true;
    }
    allocateRange(owner, value, first, last) {
        if (!Number.isInteger(first) ||
            !Number.isInteger(last) ||
            first < 0 ||
            last < 0 ||
            first >= this.capacity ||
            last >= this.capacity)
            throw RangeError('slot range');
        const step = first <= last ? 1 : -1;
        for (let i = first;; i += step) {
            if (!this.records[i]) {
                this.claim(i, owner, value);
                return i;
            }
            if (i === last)
                return -1;
        }
    }
    release(slot, owner) {
        if (this.records[slot]?.owner !== owner)
            return false;
        this.records[slot] = undefined;
        return true;
    }
    clearOwner(owner) {
        for (const r of this.entries(owner))
            this.release(r.slot, owner);
    }
    retain(owner, values) {
        for (const r of this.entries(owner))
            if (!values.includes(r.value))
                this.release(r.slot, owner);
    }
    clear() {
        this.records.fill(undefined);
    }
}
export { STOP_VISIT, visitSlotRange, SlotPool };
