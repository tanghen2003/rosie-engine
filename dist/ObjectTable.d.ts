import { VisitResult } from './SlotPool.js';
type FieldType = 'u8' | 'i8' | 'u16' | 'i16' | 'u32' | 'i32' | 'f64';
type TableSchema = Readonly<Record<string, FieldType>>;
type ArrayFor<T extends FieldType> = T extends 'u8' ? Uint8Array : T extends 'i8' ? Int8Array : T extends 'u16' ? Uint16Array : T extends 'i16' ? Int16Array : T extends 'u32' ? Uint32Array : T extends 'i32' ? Int32Array : Float64Array;
type Columns<S extends TableSchema> = {
    readonly [K in keyof S]: ArrayFor<S[K]>;
};
type Row<S extends TableSchema> = {
    [K in keyof S]: number;
};
type TableSnapshot = {
    capacity: number;
    active: number[];
    fields: Record<string, number[]>;
};
declare class ObjectTable<S extends TableSchema> {
    readonly capacity: number;
    readonly schema: S;
    readonly fields: Columns<S>;
    readonly active: Uint8Array;
    private readonly names;
    constructor(capacity: number, schema: S);
    get count(): number;
    isActive(slot: number): boolean;
    spawn(first?: number, last?: number, init?: Partial<Row<S>>): number;
    place(slot: number, init?: Partial<Row<S>>): void;
    despawn(slot: number): boolean;
    clear(): void;
    get(slot: number): Row<S>;
    set(slot: number, values: Partial<Row<S>>): void;
    forEachActive(first: number, last: number, visit: (slot: number) => VisitResult): void;
    snapshot(): TableSnapshot;
    restore(s: TableSnapshot): void;
    private occupy;
    private check;
}
declare function defineObjectTable<S extends TableSchema>(capacity: number, schema: S): ObjectTable<S>;
export { FieldType, TableSchema, Row, TableSnapshot, ObjectTable, defineObjectTable };
