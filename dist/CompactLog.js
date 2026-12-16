// Compact per-frame logs for long sessions.
//
// InputLog stores any input values losslessly. Numbers, and objects whose only key is an
// integer `held` (the usual FrameInput), take 5 bytes per frame in typed arrays; any other
// value (a frame with edges or commands, or a custom input type) is kept as a copy in a
// side table. Reading returns a fresh value equal to what was pushed.
//
// HashLog stores 16-hex-digit state hashes (stateHash's format) as two 32-bit words:
// 8 bytes per frame instead of a string. Other strings are kept as they are.
function grow(a, need, make) {
    if (need <= a.length)
        return a;
    const b = make(Math.max(need, a.length * 2, 64));
    b.set(a);
    return b;
}
const isHeldOnly = (v) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v))
        return false;
    const keys = Object.keys(v);
    const held = v.held;
    return (keys.length === 1 &&
        keys[0] === 'held' &&
        Number.isInteger(held) &&
        held >= -0x80000000 &&
        held <= 0x7fffffff);
};
class InputLog {
    constructor() {
        this.kinds = new Uint8Array(0);
        this.values = new Int32Array(0);
        this.others = new Map();
        this.n = 0;
    }
    get length() {
        return this.n;
    }
    push(input) {
        const i = this.n;
        this.kinds = grow(this.kinds, i + 1, (n) => new Uint8Array(n));
        this.values = grow(this.values, i + 1, (n) => new Int32Array(n));
        if (typeof input === 'number' &&
            Number.isInteger(input) &&
            input >= -0x80000000 &&
            input <= 0x7fffffff &&
            !Object.is(input, -0)) {
            this.kinds[i] = 0 /* Kind.Number */;
            this.values[i] = input;
        }
        else if (isHeldOnly(input)) {
            this.kinds[i] = 1 /* Kind.Held */;
            this.values[i] = input.held;
        }
        else {
            this.kinds[i] = 2 /* Kind.Other */;
            this.others.set(i, structuredClone(input));
        }
        this.n++;
    }
    at(index) {
        if (!(index >= 0 && index < this.n))
            return undefined;
        const kind = this.kinds[index];
        if (kind === 0 /* Kind.Number */)
            return this.values[index];
        if (kind === 1 /* Kind.Held */)
            return { held: this.values[index] };
        return structuredClone(this.others.get(index));
    }
    // Keeps the first `length` entries and drops the rest (for rewinding a session).
    truncate(length) {
        if (!(Number.isInteger(length) && length >= 0 && length <= this.n))
            throw new RangeError('truncate length');
        for (const i of this.others.keys())
            if (i >= length)
                this.others.delete(i);
        this.n = length;
    }
    toArray() {
        return Array.from({ length: this.n }, (_, i) => this.at(i));
    }
    // Approximate bytes held, for diagnostics.
    get byteLength() {
        return this.kinds.byteLength + this.values.byteLength + this.others.size * 64;
    }
}
const HASH = /^[0-9a-f]{16}$/;
class HashLog {
    constructor() {
        this.words = new Uint32Array(0);
        this.others = new Map();
        this.n = 0;
    }
    get length() {
        return this.n;
    }
    push(hash) {
        const i = this.n;
        this.words = grow(this.words, (i + 1) * 2, (n) => new Uint32Array(n));
        if (HASH.test(hash)) {
            this.words[i * 2] = parseInt(hash.slice(0, 8), 16);
            this.words[i * 2 + 1] = parseInt(hash.slice(8), 16);
        }
        else
            this.others.set(i, hash);
        this.n++;
    }
    at(index) {
        if (!(index >= 0 && index < this.n))
            return undefined;
        const other = this.others.get(index);
        if (other !== undefined)
            return other;
        const hex = (w) => w.toString(16).padStart(8, '0');
        return hex(this.words[index * 2]) + hex(this.words[index * 2 + 1]);
    }
    // Keeps the first `length` hashes and drops the rest (for rewinding a session).
    truncate(length) {
        if (!(Number.isInteger(length) && length >= 0 && length <= this.n))
            throw new RangeError('truncate length');
        for (const i of this.others.keys())
            if (i >= length)
                this.others.delete(i);
        this.n = length;
    }
    get byteLength() {
        return this.words.byteLength + this.others.size * 64;
    }
}
export { InputLog, HashLog };
