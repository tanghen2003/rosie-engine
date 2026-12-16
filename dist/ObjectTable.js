// Fixed-capacity object table stored as one typed array per field (structure of arrays).
//
// Objects are slots, not class instances: state is plain numbers, so a table can be
// snapshotted, hashed and restored without custom code, and behaviour lives in
// functions keyed by a type field (`behaviors[type](table, slot, ctx)`).
//
// - `spawn` takes the first free slot in a range (either direction), zeroing every field.
// - `forEachActive` visits occupied slots in caller-chosen order (see visitSlotRange).
// - Fields hold integers of the declared width; writes wrap like the typed array does.
import { STOP_VISIT, visitSlotRange } from './SlotPool.js';
const CONSTRUCTORS = {
    u8: Uint8Array,
    i8: Int8Array,
    u16: Uint16Array,
    i16: Int16Array,
    u32: Uint32Array,
    i32: Int32Array,
    f64: Float64Array,
};
class ObjectTable {
    constructor(capacity, schema) {
        this.capacity = capacity;
        this.schema = schema;
        if (!Number.isInteger(capacity) || capacity < 1)
            throw new RangeError('table capacity');
        this.names = Object.keys(schema);
        if (!this.names.length)
            throw new RangeError('table schema is empty');
        const fields = {};
        for (const name of this.names) {
            const type = schema[name];
            if (!type || !(type in CONSTRUCTORS))
                throw new RangeError(`field type of ${name}`);
            fields[name] = new CONSTRUCTORS[type](capacity);
        }
        this.fields = fields;
        this.active = new Uint8Array(capacity);
    }
    get count() {
        let n = 0;
        for (let i = 0; i < this.capacity; i++)
            n += this.active[i];
        return n;
    }
    isActive(slot) {
        return this.active[slot] === 1;
    }
    // First free slot from `first` toward `last` (inclusive), or -1 when the range is full.
    spawn(first = 0, last = this.capacity - 1, init) {
        let found = -1;
        visitSlotRange(this.capacity, first, last, (slot) => {
            if (this.active[slot])
                return true;
            found = slot;
            return false;
        });
        if (found >= 0)
            this.occupy(found, init);
        return found;
    }
    // Occupies a specific slot, replacing whatever was there.
    place(slot, init) {
        this.check(slot);
        this.occupy(slot, init);
    }
    despawn(slot) {
        this.check(slot);
        const was = this.active[slot] === 1;
        this.active[slot] = 0;
        return was;
    }
    clear() {
        this.active.fill(0);
        for (const name of this.names)
            this.fields[name].fill(0);
    }
    get(slot) {
        this.check(slot);
        const row = {};
        for (const name of this.names)
            row[name] = this.fields[name][slot];
        return row;
    }
    set(slot, values) {
        this.check(slot);
        for (const name of Object.keys(values)) {
            if (!(name in this.schema))
                throw new RangeError(`unknown field ${name}`);
            this.fields[name][slot] = values[name];
        }
    }
    // Visits occupied slots from `first` to `last` (either direction). Return STOP_VISIT
    // from `visit` to stop; any other value, `false` included, continues.
    forEachActive(first, last, visit) {
        visitSlotRange(this.capacity, first, last, (slot) => {
            if (this.active[slot] && visit(slot) === STOP_VISIT)
                return STOP_VISIT;
            return undefined;
        });
    }
    snapshot() {
        const fields = {};
        for (const name of this.names)
            fields[name] = Array.from(this.fields[name]);
        return { capacity: this.capacity, active: Array.from(this.active), fields };
    }
    restore(s) {
        if (s.capacity !== this.capacity || s.active.length !== this.capacity)
            throw new RangeError('table snapshot capacity');
        for (const name of this.names) {
            const values = s.fields[name];
            if (!values || values.length !== this.capacity)
                throw new RangeError(`table snapshot field ${name}`);
        }
        this.active.set(s.active);
        for (const name of this.names)
            this.fields[name].set(s.fields[name]);
    }
    occupy(slot, init) {
        for (const name of this.names)
            this.fields[name][slot] = 0;
        this.active[slot] = 1;
        if (init)
            this.set(slot, init);
    }
    check(slot) {
        if (!Number.isInteger(slot) || slot < 0 || slot >= this.capacity)
            throw new RangeError('table slot');
    }
}
function defineObjectTable(capacity, schema) {
    return new ObjectTable(capacity, schema);
}
export { ObjectTable, defineObjectTable };
