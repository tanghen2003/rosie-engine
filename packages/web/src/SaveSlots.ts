// Named save slots in Web Storage (localStorage by default) for plain data such as
// ReplaySession.saveState(). Each slot is one JSON entry under `prefix + name`, with the
// time it was saved, so a page can list its saves. Storage can be missing (private modes,
// sandboxed frames) or full: save() then returns false instead of throwing, and a slot that
// no longer parses is reported as missing.
//
// Long sessions make large saves (the whole input tape); pass `encode`/`decode` (for
// example with encodeTape) to store them more compactly.
type SlotStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
type SaveSlotInfo = { name: string; savedAt: number; bytes: number };
type SaveSlotsOptions<T> = {
  prefix: string;
  storage?: SlotStorage | null;
  encode?: (value: T) => unknown;
  decode?: (data: unknown) => T;
  now?: () => number;
};

const defaultStorage = (): SlotStorage | null => {
  try {
    return (globalThis as { localStorage?: SlotStorage }).localStorage ?? null;
  } catch {
    return null; // reading localStorage itself throws where storage is blocked
  }
};

class SaveSlots<T> {
  private readonly storage: SlotStorage | null;
  private readonly now: () => number;
  constructor(private readonly o: SaveSlotsOptions<T>) {
    if (!o.prefix) throw new RangeError('SaveSlots needs a prefix');
    this.storage = o.storage === undefined ? defaultStorage() : o.storage;
    this.now = o.now ?? (() => Date.now());
  }

  // Whether saves can be kept at all on this page.
  get available(): boolean {
    return this.storage !== null;
  }

  save(name: string, value: T): boolean {
    if (!this.storage) return false;
    const data = this.o.encode ? this.o.encode(value) : value;
    try {
      this.storage.setItem(this.o.prefix + name, JSON.stringify({ savedAt: this.now(), data }));
      return true;
    } catch {
      return false; // quota exceeded or storage refused
    }
  }

  load(name: string): T | null {
    const raw = this.read(name);
    if (!raw) return null;
    return this.o.decode ? this.o.decode(raw.data) : (raw.data as T);
  }

  remove(name: string): void {
    try {
      this.storage?.removeItem(this.o.prefix + name);
    } catch {
      /* storage refused: nothing to remove */
    }
  }

  // The slots with this prefix, newest first.
  list(): SaveSlotInfo[] {
    const s = this.storage;
    if (!s) return [];
    const out: SaveSlotInfo[] = [];
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (key === null || !key.startsWith(this.o.prefix)) continue;
      const name = key.slice(this.o.prefix.length);
      const raw = this.read(name);
      if (raw) out.push({ name, savedAt: raw.savedAt, bytes: raw.bytes });
    }
    return out.sort((a, b) => b.savedAt - a.savedAt || a.name.localeCompare(b.name));
  }

  private read(name: string): { savedAt: number; data: unknown; bytes: number } | null {
    try {
      const text = this.storage?.getItem(this.o.prefix + name);
      if (!text) return null;
      const parsed = JSON.parse(text) as { savedAt?: unknown; data?: unknown };
      if (typeof parsed.savedAt !== 'number' || !('data' in parsed)) return null;
      return { savedAt: parsed.savedAt, data: parsed.data, bytes: text.length * 2 };
    } catch {
      return null;
    }
  }
}

export { SaveSlots, SaveSlotsOptions, SaveSlotInfo, SlotStorage };
