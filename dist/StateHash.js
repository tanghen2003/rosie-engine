// Deterministic hash of plain data: objects (keys sorted), arrays, typed arrays,
// numbers, strings, booleans and null. Equal data gives equal hashes regardless of key
// insertion order or typed-array type. Not cryptographic; meant for replay checks.
//
// Rejected: functions, symbols, bigint, undefined object values, class instances other
// than typed arrays and plain objects, and cycles. That rejection is the point: state
// that hashes is state that can be snapshotted.
function canonical(value, path, seen) {
    if (value === null)
        return 'n';
    switch (typeof value) {
        case 'number':
            if (Number.isNaN(value))
                return 'NaN';
            return Object.is(value, -0) ? '0' : String(value);
        case 'string':
            return JSON.stringify(value);
        case 'boolean':
            return value ? 't' : 'f';
        case 'object':
            break;
        default:
            throw new TypeError(`unhashable ${typeof value} at ${path || '<root>'}`);
    }
    const obj = value;
    if (seen.has(obj))
        throw new TypeError(`cycle at ${path || '<root>'}`);
    if (ArrayBuffer.isView(obj) && !(obj instanceof DataView))
        return `[${Array.from(obj).join(',')}]`;
    seen.add(obj);
    let text;
    if (Array.isArray(obj)) {
        text = `[${obj.map((v, i) => canonical(v, `${path}[${i}]`, seen)).join(',')}]`;
    }
    else {
        const proto = Object.getPrototypeOf(obj);
        if (proto !== Object.prototype && proto !== null)
            throw new TypeError(`non-plain object at ${path || '<root>'}`);
        const record = obj;
        text = `{${Object.keys(record)
            .sort()
            .map((k) => {
            if (record[k] === undefined)
                throw new TypeError(`undefined at ${path}.${k}`);
            return `${JSON.stringify(k)}:${canonical(record[k], `${path}.${k}`, seen)}`;
        })
            .join(',')}}`;
    }
    seen.delete(obj);
    return text;
}
function canonicalString(value) {
    return canonical(value, '', new Set());
}
// Two independent 32-bit FNV-1a lanes → 16 hex digits.
function stateHash(value) {
    const text = canonicalString(value);
    let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193);
        b = Math.imul(b ^ c, 0x01000193) ^ (b >>> 13);
    }
    return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
export { canonicalString, stateHash };
