// Least-recently-used cache with a fixed entry limit.
// `get` and `set` mark an entry as most recently used; inserting past the limit
// evicts the least recently used entry and reports it to `onEvict`.
class LruCache<K, V> {
  private readonly map = new Map<K, V>();
  constructor(
    private limit: number,
    private readonly onEvict?: (key: K, value: V) => void,
  ) {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError('invalid LRU limit');
  }
  get size() {
    return this.map.size;
  }
  get capacity() {
    return this.limit;
  }
  has(key: K) {
    return this.map.has(key);
  }
  get(key: K): V | undefined {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key)!;
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }
  set(key: K, value: V) {
    this.map.delete(key);
    this.map.set(key, value);
    this.trim();
  }
  delete(key: K) {
    return this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
  resize(limit: number) {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError('invalid LRU limit');
    this.limit = limit;
    this.trim();
  }
  keys() {
    return [...this.map.keys()];
  }
  private trim() {
    while (this.map.size > this.limit) {
      const [key, value] = this.map.entries().next().value!;
      this.map.delete(key);
      this.onEvict?.(key, value);
    }
  }
}
export { LruCache };
