// 32-entry palette RAM with a main-thread shadow and an NMI-visible copy.
//
// - Entries 0..15 are background, 16..31 are sprites.
// - Background index 0 (the backdrop) reads entry 16, because the two entries are mirrored
//   and a full upload writes the sprite entry last. (PPU hardware: palette address
//   0x3F10 mirrors 0x3F00.)
// - Sprite pixel index 0 is transparent; nonzero sprite colors are not mirrored.
// - Color values are indices into a system palette supplied by the caller.
type Rgb = readonly [number, number, number] | readonly number[];

/** @deprecated Legacy, kept for existing games; use setPalettes / setBackgroundPalette / setSpritePalette / writePaletteEntries on VirtualPpu. */
class NesPaletteRam {
  readonly shadow: Uint8Array;
  readonly visible: Uint8Array;
  uploads = 0;

  constructor(initial: ArrayLike<number> = new Uint8Array(32)) {
    if (initial.length !== 32) throw new RangeError('palette size');
    this.shadow = Uint8Array.from(initial);
    this.visible = this.shadow.slice();
  }

  // Copies shadow to visible on a non-lag frame. Returns whether it uploaded.
  publish(lag = false): boolean {
    if (lag) return false;
    this.visible.set(this.shadow);
    this.uploads++;
    return true;
  }

  // System-palette index for a background pixel (0..15, 0 is the backdrop).
  backgroundColor(index: number): number {
    return this.visible[index || 16]! & 63;
  }

  // System-palette index for a nonzero sprite pixel.
  spriteColor(attr: number, index: number): number {
    return this.visible[16 + (attr & 3) * 4 + index]! & 63;
  }

  // Stable key of everything that affects background colors.
  backgroundKey(): string {
    return [this.visible[16], ...this.visible.slice(0, 16)].join(',');
  }

  backgroundRGBA(indices: ArrayLike<number>, system: readonly Rgb[], out: Uint8ClampedArray): void {
    const colors = Array.from({ length: 16 }, (_, i) => system[this.backgroundColor(i)]);
    for (let i = 0; i < indices.length; i++) {
      const c = colors[indices[i]!]!,
        p = i * 4;
      out[p] = c[0];
      out[p + 1] = c[1];
      out[p + 2] = c[2];
      out[p + 3] = 255;
    }
  }
}

// Cycles background palette frames. Each wait() advances a delay counter; when it
// exceeds `delay`, the counter resets, the frame index advances and the frame is
// copied into the shadow at `offset`.
class PaletteCycler {
  readonly frames: Uint8Array[];
  index = 0;
  delayCounter = 0;

  constructor(
    frames: readonly ArrayLike<number>[],
    private readonly delay: number,
    private readonly offset = 0,
  ) {
    this.frames = frames.map((f) => Uint8Array.from(f));
  }

  // 0 before the first advance, then 1 + current frame index.
  get variant(): number {
    return this.advanced ? this.index + 1 : 0;
  }
  private advanced = false;

  wait(shadow: Uint8Array, frozen = false): boolean {
    if (frozen || !this.delay || !this.frames.length) return false;
    if (++this.delayCounter <= this.delay) return false;
    this.delayCounter = 0;
    this.index = (this.index + 1) % this.frames.length;
    shadow.set(this.frames[this.index]!, this.offset);
    this.advanced = true;
    return true;
  }

  // Writes one entry into the shadow and every frame, so cycling keeps it.
  setEverywhere(shadow: Uint8Array, entry: number, value: number): void {
    shadow[entry] = value;
    for (const f of this.frames) if (entry - this.offset >= 0) f[entry - this.offset] = value;
  }
}

export { Rgb, NesPaletteRam, PaletteCycler };
