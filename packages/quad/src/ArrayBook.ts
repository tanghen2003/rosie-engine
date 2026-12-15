// Remembers the arrays a console works with (texels, color tables, maps, cells) so that a
// snapshot can hold what is in them and put it back. The arrays stay the game's own: it may
// write into them at any time (color cycling, a changed map), and nothing has to be told.
// - An array is named after what was in it when it was first seen, so the same game names it
//   the same in another session. Arrays with the same contents are numbered as they come.
// - Contents are kept in blocks, as strings (a code unit for 8 or 16 bits), which copy
//   quickly and go into JSON. A block that has not changed since the last snapshot is the
//   same string, so it takes no more room.
// Arrays nobody else uses are let go. Make an array once and write into it: one made anew
// every frame is a new name every frame.

type BookArray = Uint8Array | Uint16Array | Uint32Array;
// `bits` is 8, 16 or 32. An empty block is all zeros.
type SavedArray = { name: string; bits: number; length: number; blocks: string[] };

const BLOCK = 1024;

class ArrayBook {
  private readonly names = new WeakMap<BookArray, string>();
  private readonly arrays = new Map<string, WeakRef<BookArray>>();
  private readonly counts = new Map<string, number>();
  // What each array's last snapshot held, as its blocks and as elements.
  private readonly saved = new WeakMap<BookArray, { blocks: string[]; copy: BookArray }>();
  // Arrays a snapshot brought that this session's game has not shown yet.
  private readonly waiting = new Map<string, BookArray>();

  // The array's name, given now if it is new. A new one that a snapshot was waiting for
  // gets the contents the snapshot had.
  add(a: BookArray): string {
    const known = this.names.get(a);
    if (known !== undefined) return known;
    const base = `${a.BYTES_PER_ELEMENT * 8}x${a.length}-${hash(a)}`,
      n = this.counts.get(base) ?? 0,
      name = `${base}-${n}`;
    this.counts.set(base, n + 1);
    this.names.set(a, name);
    this.arrays.set(name, new WeakRef(a));
    const w = this.waiting.get(name);
    if (w) {
      a.set(w);
      this.waiting.delete(name);
    }
    return name;
  }

  // The name of an array that was added, or undefined.
  nameOf(a: BookArray): string | undefined {
    return this.names.get(a);
  }

  // The array with a name: the game's own, or one that waits for it.
  get(name: string): BookArray {
    const a = this.arrays.get(name)?.deref() ?? this.waiting.get(name);
    if (!a) throw new RangeError(`quad snapshot without array ${name}`);
    return a;
  }

  // What is in arrays, each name once. Where a snapshot's array still stands in for the
  // game's own, the game's is the one kept.
  save(arrays: Iterable<BookArray>): SavedArray[] {
    const named = new Map<string, BookArray>();
    for (const a of arrays) {
      const name = this.add(a);
      named.set(name, this.arrays.get(name)?.deref() ?? a);
    }
    return [...named].map(([name, a]) => ({
      name,
      bits: a.BYTES_PER_ELEMENT * 8,
      length: a.length,
      blocks: this.blocksOf(a),
    }));
  }

  // The array as blocks: last time's where nothing changed.
  private blocksOf(a: BookArray): string[] {
    const last = this.saved.get(a),
      copy = last?.copy ?? a.slice(),
      blocks = last ? last.blocks.slice() : [];
    for (let from = 0, i = 0; from < a.length; from += BLOCK, i++) {
      const to = Math.min(a.length, from + BLOCK);
      if (last && same(a, copy, from, to)) continue;
      blocks[i] = pack(a, from, to);
      copy.set(a.subarray(from, to), from);
    }
    this.saved.set(a, { blocks, copy });
    return blocks.slice();
  }

  // Puts saved contents back into the arrays they came from. Those this session has not
  // seen wait for the game to show them.
  load(list: readonly SavedArray[]): void {
    for (const s of list) check(s);
    for (const s of list) {
      let a = this.arrays.get(s.name)?.deref() ?? this.waiting.get(s.name);
      if (a && (a.BYTES_PER_ELEMENT * 8 !== s.bits || a.length !== s.length))
        throw new RangeError(`quad snapshot array ${s.name}`);
      if (!a) {
        a = make(s.bits, s.length);
        this.waiting.set(s.name, a);
        this.names.set(a, s.name);
      }
      s.blocks.forEach((b, i) => unpack(b, a, i * BLOCK, Math.min(s.length, (i + 1) * BLOCK)));
      this.saved.set(a, { blocks: s.blocks.slice(), copy: a.slice() });
    }
  }
}

// The array's elements as a string: one code unit each, or two for 32 bits (low first).
function pack(a: BookArray, from = 0, to = a.length): string {
  const wide = a.BYTES_PER_ELEMENT === 4,
    units: number[] = [];
  let any = 0,
    out = '';
  for (let i = from; i < to; i++) {
    const v = a[i]!;
    any |= v;
    units.push(v & 0xffff);
    if (wide) units.push(v >>> 16);
    // As many arguments as any engine takes in one call.
    if (units.length >= 2 * BLOCK) out += String.fromCharCode(...units.splice(0));
  }
  return any ? out + String.fromCharCode(...units) : '';
}

// Writes a packed string into a[from .. to - 1].
function unpack(s: string, a: BookArray, from = 0, to = a.length): void {
  if (!s) return void a.fill(0, from, to);
  const wide = a.BYTES_PER_ELEMENT === 4;
  if (s.length !== (to - from) * (wide ? 2 : 1))
    throw new RangeError(`quad snapshot block of ${s.length} for ${to - from}`);
  for (let i = from, k = 0; i < to; i++)
    a[i] = wide ? s.charCodeAt(k++) + s.charCodeAt(k++) * 65536 : s.charCodeAt(k++);
}

// Whether two arrays of a kind hold the same from `from` to `to` - 1, four bytes at a time
// where they can be read that way.
function same(a: BookArray, b: BookArray, from: number, to: number): boolean {
  const size = a.BYTES_PER_ELEMENT,
    count = ((to - from) * size) / 4;
  let differ = 0;
  if (size < 4 && Number.isInteger(count) && (a.byteOffset + from * size) % 4 === 0) {
    const x = new Int32Array(a.buffer, a.byteOffset + from * size, count),
      y = new Int32Array(b.buffer, b.byteOffset + from * size, count);
    for (let i = 0; i < count; i++) differ |= x[i]! ^ y[i]!;
  } else for (let i = from; i < to; i++) differ |= a[i]! ^ b[i]!;
  return !differ;
}

// FNV-1a over the elements, as eight hexadecimal digits.
function hash(a: BookArray): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a[i]!, 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

function make(bits: number, length: number): BookArray {
  return bits === 8
    ? new Uint8Array(length)
    : bits === 16
      ? new Uint16Array(length)
      : new Uint32Array(length);
}

function check(s: SavedArray): void {
  const ok =
    typeof s.name === 'string' &&
    [8, 16, 32].includes(s.bits) &&
    Number.isInteger(s.length) &&
    s.length >= 0 &&
    Array.isArray(s.blocks) &&
    s.blocks.length === Math.ceil(s.length / BLOCK) &&
    s.blocks.every((b) => typeof b === 'string');
  if (!ok) throw new RangeError(`quad snapshot array ${String(s.name)}`);
}

export { ArrayBook, BookArray, SavedArray, pack, unpack };
