// Least-recently-used cache with a fixed entry limit.
// `get` and `set` mark an entry as most recently used; inserting past the limit
// evicts the least recently used entry and reports it to `onEvict`.
class LruCache {
    constructor(limit, onEvict) {
        this.limit = limit;
        this.onEvict = onEvict;
        this.map = new Map();
        if (!Number.isInteger(limit) || limit < 1)
            throw new RangeError('invalid LRU limit');
    }
    get size() {
        return this.map.size;
    }
    get capacity() {
        return this.limit;
    }
    has(key) {
        return this.map.has(key);
    }
    get(key) {
        if (!this.map.has(key))
            return undefined;
        const value = this.map.get(key);
        this.map.delete(key);
        this.map.set(key, value);
        return value;
    }
    set(key, value) {
        this.map.delete(key);
        this.map.set(key, value);
        this.trim();
    }
    delete(key) {
        return this.map.delete(key);
    }
    clear() {
        this.map.clear();
    }
    resize(limit) {
        if (!Number.isInteger(limit) || limit < 1)
            throw new RangeError('invalid LRU limit');
        this.limit = limit;
        this.trim();
    }
    keys() {
        return [...this.map.keys()];
    }
    trim() {
        while (this.map.size > this.limit) {
            const [key, value] = this.map.entries().next().value;
            this.map.delete(key);
            this.onEvict?.(key, value);
        }
    }
}
export { LruCache };
