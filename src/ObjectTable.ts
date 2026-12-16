// Fixed-capacity object table stored as one typed array per field (structure of arrays).
//
// Objects are slots, not class instances: state is plain numbers, so a table can be
// snapshotted, hashed and restored without custom code, and behaviour lives in
// functions keyed by a type field (`behaviors[type](table, slot, ctx)`).
//
// - `spawn` takes the first free slot in a range (either direction), zeroing every field.
// - `forEachActive` visits occupied slots in caller-chosen order (see visitSlotRange).
// - Fields hold integers of the declared width; writes wrap like the typed array does.
import { STOP_VISIT, VisitResult, visitSlotRange } from './SlotPool.js';

type FieldType = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f64';
type TableSchema = Readonly<Record<string, FieldType>>;
type ArrayFor<T extends FieldType> = T extends 'u8'
  ? Uint8Array
  : T extends 'i8'
    ? Int8Array
    : T extends 'u16'
      ? Uint16Array
      : T extends 'i16'
        ? Int16Array
        : T extends 'u32'
          ? Uint32Array
          : T extends 'i32'
            ? Int32Array
            : Float64Array;
type Columns<S extends TableSchema> = { readonly [K in keyof S]: ArrayFor<S[K]> };
type Row<S extends TableSchema> = { [K in keyof S]: number };
type TableSnapshot = { capacity: number; active: number[]; fields: Record<string, number[]> };

const CONSTRUCTORS = {
  u8: Uint8Array,
  i8: Int8Array,
  u16: Uint16Array,
  i16: Int16Array,
  u32: Uint32Array,
  i32: Int32Array,
  f64: Float64Array,
} as const;

class ObjectTable<S extends TableSchema> {
  readonly fields: Columns<S>;
  readonly active: Uint8Array;
  private readonly names: (keyof S & string)[];

  constructor(
    readonly capacity: number,
    readonly schema: S,
  ) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError('table capacity');
    this.names = Object.keys(schema) as (keyof S & string)[];
    if (!this.names.length) throw new RangeError('table schema is empty');
    const fields: Record<string, ArrayLike<number>> = {};
    for (const name of this.names) {
      const type = schema[name];
      if (!type || !(type in CONSTRUCTORS)) throw new RangeError(`field type of ${name}`);
      fields[name] = new CONSTRUCTORS[type](capacity);
    }
    this.fields = fields as Columns<S>;
    this.active = new Uint8Array(capacity);
  }

  get count(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) n += this.active[i]!;
    return n;
  }

  isActive(slot: number): boolean {
    return this.active[slot] === 1;
  }

  // First free slot from `first` toward `last` (inclusive), or -1 when the range is full.
  spawn(first = 0, last = this.capacity - 1, init?: Partial<Row<S>>): number {
    let found = -1;
    visitSlotRange(this.capacity, first, last, (slot) => {
      if (this.active[slot]) return true;
      found = slot;
      return false;
    });
    if (found >= 0) this.occupy(found, init);
    return found;
  }

  // Occupies a specific slot, replacing whatever was there.
  place(slot: number, init?: Partial<Row<S>>): void {
    this.check(slot);
    this.occupy(slot, init);
  }

  despawn(slot: number): boolean {
    this.check(slot);
    const was = this.active[slot] === 1;
    this.active[slot] = 0;
    return was;
  }

  clear(): void {
    this.active.fill(0);
    for (const name of this.names) (this.fields[name] as unknown as Uint8Array).fill(0);
  }

  get(slot: number): Row<S> {
    this.check(slot);
    const row = {} as Row<S>;
    for (const name of this.names) row[name] = this.fields[name][slot]!;
    return row;
  }

  set(slot: number, values: Partial<Row<S>>): void {
    this.check(slot);
    for (const name of Object.keys(values) as (keyof S & string)[]) {
      if (!(name in this.schema)) throw new RangeError(`unknown field ${name}`);
      this.fields[name][slot] = values[name]!;
    }
  }

  // Visits occupied slots from `first` to `last` (either direction). Return STOP_VISIT
  // from `visit` to stop; any other value, `false` included, continues.
  forEachActive(first: number, last: number, visit: (slot: number) => VisitResult): void {
    visitSlotRange(this.capacity, first, last, (slot) => {
      if (this.active[slot] && visit(slot) === STOP_VISIT) return STOP_VISIT;
      return undefined;
    });
  }

  snapshot(): TableSnapshot {
    const fields: Record<string, number[]> = {};
    for (const name of this.names) fields[name] = Array.from(this.fields[name]);
    return { capacity: this.capacity, active: Array.from(this.active), fields };
  }

  restore(s: TableSnapshot): void {
    if (s.capacity !== this.capacity || s.active.length !== this.capacity)
      throw new RangeError('table snapshot capacity');
    for (const name of this.names) {
      const values = s.fields[name];
      if (!values || values.length !== this.capacity)
        throw new RangeError(`table snapshot field ${name}`);
    }
    this.active.set(s.active);
    for (const name of this.names)
      (this.fields[name] as unknown as Float64Array).set(s.fields[name]!);
  }

  private occupy(slot: number, init?: Partial<Row<S>>) {
    for (const name of this.names) this.fields[name][slot] = 0;
    this.active[slot] = 1;
    if (init) this.set(slot, init);
  }

  private check(slot: number) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.capacity)
      throw new RangeError('table slot');
  }
}

function defineObjectTable<S extends TableSchema>(capacity: number, schema: S): ObjectTable<S> {
  return new ObjectTable(capacity, schema);
}

export { FieldType, TableSchema, Row, TableSnapshot, ObjectTable, defineObjectTable };
